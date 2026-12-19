// PayPal (Orders API v2) ฝั่งเซิร์ฟเวอร์: สร้างออเดอร์ → ผู้ซื้อยืนยันที่ PayPal → เซิร์ฟเวอร์ capture
// สถานะจริงอ่านจาก PayPal เสมอ (ไม่เชื่อข้อมูลจากหน้าเว็บหรือจาก body ของ webhook)
import { config } from './config.js';
import { q, tx } from './db.js';
import { settlePaid, settleRefund } from './payments.js';
import { toOrderSatang } from './currency.js';

// สกุลและยอด (หน่วยย่อย) ที่เก็บจริงของออเดอร์: บาทเป็นค่าเริ่มต้น ดอลลาร์สำหรับเว็บภาษาอังกฤษ
const ccy = o => o.currency || 'THB';
const minorOf = o => (ccy(o) === 'THB' ? o.amount_satang : o.amount_minor);

export const paypalEnabled = () => !!(config.paypalClientId && config.paypalClientSecret);
export const paypalApi = () => (config.paypalMode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
const APPROVE_HOSTS = ['www.paypal.com', 'www.sandbox.paypal.com'];

let cached = null; // { token, until }
async function accessToken() {
  if (cached && cached.until > Date.now()) return cached.token;
  const r = await fetch(paypalApi() + '/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${config.paypalClientId}:${config.paypalClientSecret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.access_token) throw Object.assign(new Error(`PayPal auth: ${r.status}`), { paypal: b });
  cached = { token: b.access_token, until: Date.now() + Math.max(60, (b.expires_in || 300) - 60) * 1000 };
  return cached.token;
}
export const resetPaypalToken = () => { cached = null; };

async function call(method, path, body, headers = {}) {
  const r = await fetch(paypalApi() + path, {
    method,
    headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`PayPal ${method} ${path}: ${r.status} ${b.name || ''}`), { paypal: b, status: r.status });
  return b;
}

// เงินบาทแบบข้อความ "49.00" ↔ สตางค์
export const toValue = satang => (satang / 100).toFixed(2);
export function toSatang(v) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v ?? ''));
  return m ? Number(m[1]) * 100 + Number((m[2] || '0').padEnd(2, '0')) : NaN;
}

// สร้างออเดอร์ที่ PayPal แล้วคืนลิงก์ให้ผู้ซื้อไปยืนยัน
export async function createPaypalOrder(order, publicUrl) {
  const ret = `${publicUrl}/api/payments/paypal/return?order=${order.id}`;
  const pp = await call('POST', '/v2/checkout/orders', {
    intent: 'CAPTURE',
    purchase_units: [{
      custom_id: order.id, invoice_id: order.id, description: `Daily Paint ${order.day}`,
      amount: { currency_code: ccy(order), value: toValue(minorOf(order)) },
    }],
    payment_source: { paypal: { experience_context: {
      brand_name: 'Daily Paint', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
      return_url: ret, cancel_url: `${ret}&cancel=1`,
    } } },
  }, { 'PayPal-Request-Id': `create-${order.id}` });
  const link = (pp.links || []).find(l => l.rel === 'payer-action' || l.rel === 'approve')?.href;
  let url;
  try { url = new URL(link); } catch { url = null; }
  if (!url || url.protocol !== 'https:' || !APPROVE_HOSTS.includes(url.hostname)) throw new Error('PayPal: unexpected approve link');
  return { paypalOrderId: pp.id, approveUrl: url.toString() };
}

// อ่านสถานะจาก PayPal แล้วอัปเดตออเดอร์ของเรา (ใช้ทั้งตอนผู้ซื้อกลับมา, webhook และรอบเช็กอัตโนมัติ)
// - ผู้ซื้อยืนยันแล้ว (APPROVED) → capture (PayPal-Request-Id กันตัดเงินซ้ำ)
// - capture สำเร็จ → จ่ายแล้ว + แบ่งรายได้ ด้วยยอดสุทธิ/ค่าธรรมเนียมจาก PayPal
// - มีคืนเงินหรือถูกเรียกเงินคืน → หักรายได้ตามสัดส่วน
export async function syncPaypalOrder(orderId, { capture = true } = {}) {
  const o = (await q(`SELECT * FROM orders WHERE id=$1`, [orderId])).rows[0];
  if (!o || o.provider !== 'paypal' || !o.paypal_order_id) return o || null;
  let pp = await call('GET', `/v2/checkout/orders/${encodeURIComponent(o.paypal_order_id)}`);
  // capture เฉพาะเมื่อยอดและสกุลเงินที่ผู้ซื้อยืนยันตรงกับราคาของเรา
  const amt0 = (pp.purchase_units || [])[0]?.amount;
  const sameAmount = amt0?.currency_code === ccy(o) && toSatang(amt0?.value) === minorOf(o);
  if (pp.status === 'APPROVED' && capture && o.status === 'pending' && sameAmount) {
    try {
      pp = await call('POST', `/v2/checkout/orders/${encodeURIComponent(o.paypal_order_id)}/capture`, {}, { 'PayPal-Request-Id': `capture-${o.id}` });
    } catch (e) {
      if (e.paypal?.details?.some?.(d => d.issue === 'ORDER_ALREADY_CAPTURED')) pp = await call('GET', `/v2/checkout/orders/${encodeURIComponent(o.paypal_order_id)}`);
      else throw e;
    }
  }
  return tx(async c => {
    const order = (await c.query(`SELECT * FROM orders WHERE id=$1 FOR UPDATE`, [o.id])).rows[0];
    await c.query(`UPDATE orders SET checked_at=now() WHERE id=$1`, [order.id]);
    const unit = (pp.purchase_units || [])[0] || {};
    if (pp.id !== order.paypal_order_id || (unit.custom_id && unit.custom_id !== order.id)) return order;
    const caps = unit.payments?.captures || [];
    const cap = caps.find(x => ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSED'].includes(x.status));
    if (cap) {
      const amt = toSatang(cap.amount?.value);
      if (cap.amount?.currency_code !== ccy(order) || amt !== minorOf(order)) {
        console.error('[paypal] amount mismatch', order.id, cap.amount);
        return order;
      }
      const b = cap.seller_receivable_breakdown || {};
      // ค่าธรรมเนียม/ยอดสุทธิ เป็นสกุลของออเดอร์ แปลงเป็นสตางค์ตามสัดส่วนราคา (ระบบรายได้นับเป็นบาท)
      const fee = toOrderSatang(order, toSatang(b.paypal_fee?.value));
      const net = toOrderSatang(order, toSatang(b.net_amount?.value));
      let cur = order;
      if (order.status !== 'paid') {
        await c.query(`UPDATE orders SET paypal_capture_id=$2 WHERE id=$1`, [order.id, cap.id]);
        cur = await settlePaid(c, { ...order, paypal_capture_id: cap.id }, {
          net: Number.isFinite(net) ? net : order.amount_satang - (Number.isFinite(fee) ? fee : 0),
          fee: Number.isFinite(fee) ? fee : 0,
        });
      }
      // ยอดคืนเงิน: รวม refund ที่สำเร็จ; ถ้าถูกเรียกเงินคืน (REVERSED) ถือว่าคืนทั้งหมด
      const refunded = cap.status === 'REVERSED' ? order.amount_satang
        : Math.min(order.amount_satang, toOrderSatang(order, (unit.payments?.refunds || []).filter(r => r.status === 'COMPLETED' && r.amount?.currency_code === ccy(order))
          .reduce((s, r) => s + (toSatang(r.amount.value) || 0), 0)));
      return settleRefund(c, cur, refunded);
    }
    const declined = caps.length && caps.every(x => ['DECLINED', 'FAILED'].includes(x.status));
    if (order.status === 'pending' && (pp.status === 'VOIDED' || declined)) {
      return (await c.query(`UPDATE orders SET status='failed' WHERE id=$1 RETURNING *`, [order.id])).rows[0];
    }
    return order;
  });
}

// ตรวจลายเซ็น webhook ผ่าน API ของ PayPal (ต้องตั้ง PAYPAL_WEBHOOK_ID)
export async function verifyPaypalWebhook(headers, event) {
  if (!paypalEnabled() || !config.paypalWebhookId) return false;
  const h = k => headers[k] || headers[k.toLowerCase()];
  const need = ['paypal-auth-algo', 'paypal-cert-url', 'paypal-transmission-id', 'paypal-transmission-sig', 'paypal-transmission-time'];
  if (need.some(k => !h(k))) return false;
  const r = await call('POST', '/v1/notifications/verify-webhook-signature', {
    auth_algo: h('paypal-auth-algo'), cert_url: h('paypal-cert-url'), transmission_id: h('paypal-transmission-id'),
    transmission_sig: h('paypal-transmission-sig'), transmission_time: h('paypal-transmission-time'),
    webhook_id: config.paypalWebhookId, webhook_event: event,
  });
  return r.verification_status === 'SUCCESS';
}

// หาออเดอร์ของเราจาก event ของ PayPal (CHECKOUT.ORDER.*, PAYMENT.CAPTURE.*)
export async function orderForPaypalEvent(ev) {
  const r = ev?.resource || {};
  const ppOrderId = ev?.event_type?.startsWith('CHECKOUT.ORDER') ? r.id : r.supplementary_data?.related_ids?.order_id;
  if (typeof ppOrderId === 'string' && ppOrderId) {
    const o = (await q(`SELECT id FROM orders WHERE paypal_order_id=$1`, [ppOrderId])).rows[0];
    if (o) return o.id;
  }
  // refund: ลิงก์ rel=up ชี้ไปที่ capture
  const capId = ev?.event_type?.startsWith('PAYMENT.CAPTURE') && !String(ev.event_type).includes('REFUND') && !String(ev.event_type).includes('REVERS')
    ? r.id : (r.links || []).find(l => l.rel === 'up')?.href?.match(/\/captures\/([A-Za-z0-9]+)/)?.[1];
  if (capId) {
    const o = (await q(`SELECT id FROM orders WHERE paypal_capture_id=$1`, [capId])).rows[0];
    if (o) return o.id;
  }
  const custom = r.custom_id;
  if (typeof custom === 'string' && /^[0-9a-f-]{36}$/i.test(custom)) {
    const o = (await q(`SELECT id FROM orders WHERE id=$1 AND provider='paypal'`, [custom])).rows[0];
    if (o) return o.id;
  }
  return null;
}
