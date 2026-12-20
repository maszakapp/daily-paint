// Stripe Checkout (หน้าจ่ายของ Stripe) ฝั่งเซิร์ฟเวอร์ ไม่ใช้ไลบรารีเพิ่ม เรียก REST API ตรง
// สถานะจริงอ่านจาก Stripe เสมอ (ไม่เชื่อข้อมูลจากหน้าเว็บหรือจาก body ของ webhook)
import crypto from 'node:crypto';
import { config } from './config.js';
import { q, tx } from './db.js';
import { settlePaid, settleRefund } from './payments.js';
import { toOrderSatang } from './currency.js';

const API = 'https://api.stripe.com';
export const stripeEnabled = () => !!(config.stripeSecretKey && config.stripePublishableKey);
// สกุลเงินของออเดอร์: บาท (ค่าเริ่มต้น) หรือดอลลาร์ (บัตรในเว็บภาษาอังกฤษ) ยอดที่ส่งให้ Stripe เป็นหน่วยย่อยของสกุลนั้น
const ccy = o => (o.currency || 'THB').toLowerCase();
const minorOf = o => (ccy(o) === 'thb' ? o.amount_satang : o.amount_minor);

// แปลง object ซ้อนเป็นฟอร์มแบบที่ Stripe ใช้: a[b][0][c]=x
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function call(method, path, body, headers = {}) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${config.stripeSecretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: body ? form(body).toString() : undefined,
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Stripe ${method} ${path}: ${r.status} ${b.error?.code || ''}`), { stripe: b.error || b, status: r.status });
  return b;
}

// สร้างหน้าจ่ายของ Stripe: method 'card' (รวม Apple Pay / Google Pay ถ้าเครื่องผู้ซื้อรองรับ) หรือ 'promptpay'
export async function createStripeSession(order, method, publicUrl) {
  // PromptPay รับแต่เงินบาท
  if (method === 'promptpay' && ccy(order) !== 'thb') throw new Error('Stripe: PromptPay is THB only');
  if (!(minorOf(order) > 0)) throw new Error('Stripe: no amount');
  const ret = `${publicUrl}/api/payments/stripe/return?order=${order.id}`;
  const s = await call('POST', '/v1/checkout/sessions', {
    mode: 'payment',
    client_reference_id: order.id,
    metadata: { order_id: order.id },
    payment_intent_data: { metadata: { order_id: order.id }, description: `Daily Paint ${order.day}` },
    payment_method_types: [method === 'promptpay' ? 'promptpay' : 'card'],
    line_items: [{ quantity: 1, price_data: { currency: ccy(order), unit_amount: minorOf(order), product_data: { name: `Daily Paint ${order.day}${order.licence === 'commercial' ? ' (commercial licence)' : ''}` } } }],
    success_url: `${ret}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${ret}&cancel=1`,
  }, { 'Idempotency-Key': `checkout-${order.id}` });
  let url;
  try { url = new URL(s.url); } catch { url = null; }
  if (!url || url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Stripe: unexpected checkout url');
  return { sessionId: s.id, url: url.toString() };
}

// อ่านสถานะจาก Stripe แล้วอัปเดตออเดอร์ (ใช้ตอนผู้ซื้อกลับมา, webhook และรอบเช็กอัตโนมัติ)
export async function syncStripeOrder(orderId) {
  const o = (await q(`SELECT * FROM orders WHERE id=$1`, [orderId])).rows[0];
  if (!o || o.gateway !== 'stripe' || !o.stripe_session_id) return o || null;
  const s = await call('GET', `/v1/checkout/sessions/${encodeURIComponent(o.stripe_session_id)}?expand[]=payment_intent.latest_charge.balance_transaction`);
  return tx(async c => {
    const order = (await c.query(`SELECT * FROM orders WHERE id=$1 FOR UPDATE`, [o.id])).rows[0];
    await c.query(`UPDATE orders SET checked_at=now() WHERE id=$1`, [order.id]);
    if (s.id !== order.stripe_session_id || s.client_reference_id !== order.id) return order;
    const pi = typeof s.payment_intent === 'object' ? s.payment_intent : null;
    const ch = pi && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
    if (pi?.id && pi.id !== order.stripe_payment_intent) await c.query(`UPDATE orders SET stripe_payment_intent=$2 WHERE id=$1`, [order.id, pi.id]);

    if (s.payment_status === 'paid' && pi?.status === 'succeeded') {
      const want = minorOf(order);
      if (s.currency !== ccy(order) || s.amount_total !== want || pi.amount_received !== want) {
        console.error('[stripe] amount mismatch', order.id, s.amount_total, s.currency);
        return order;
      }
      // ค่าธรรมเนียม/ยอดสุทธิจาก balance transaction (บัญชี Stripe ไทยรับเป็นเงินบาท)
      // ออเดอร์บาท: ใช้ตามจริง ออเดอร์ดอลลาร์: คิดค่าธรรมเนียมเป็นสัดส่วนของยอดที่เข้าจริง แล้วเทียบกับราคาบาทของออเดอร์
      // (แบบเดียวกับ PayPal ระบบรายได้นับจากราคาบาทเสมอ)
      const bt = ch && typeof ch.balance_transaction === 'object' ? ch.balance_transaction : null;
      const thbBt = bt?.currency === 'thb' && Number.isFinite(bt.fee);
      let fee = 0, net;
      if (ccy(order) === 'thb') {
        fee = thbBt ? bt.fee : 0;
        net = thbBt && Number.isFinite(bt.net) ? bt.net : order.amount_satang - fee;
      } else {
        if (thbBt && bt.amount > 0) fee = Math.min(order.amount_satang, Math.round(order.amount_satang * bt.fee / bt.amount));
        net = order.amount_satang - fee;
      }
      const cur = order.status === 'paid' ? order : await settlePaid(c, order, { net, fee });
      // คืนเงิน หรือถูกเปิดข้อพิพาท (dispute) → หักรายได้ (ข้อพิพาทถือว่าคืนทั้งหมด)
      // amount_refunded เป็นหน่วยของสกุลที่จ่าย แปลงกลับเป็นสตางค์ตามสัดส่วนราคา
      const back = toOrderSatang(order, Math.max(0, Number(ch?.amount_refunded) || 0));
      const refunded = ch?.disputed ? order.amount_satang : Math.min(order.amount_satang, Number.isFinite(back) ? back : 0);
      return settleRefund(c, cur, refunded);
    }
    if (order.status === 'pending') {
      const failed = s.status === 'expired' || (s.status === 'complete' && s.payment_status === 'unpaid' && ['canceled', 'requires_payment_method'].includes(pi?.status));
      if (failed) return (await c.query(`UPDATE orders SET status=$2 WHERE id=$1 RETURNING *`, [order.id, s.status === 'expired' ? 'expired' : 'failed'])).rows[0];
    }
    return order;
  });
}

// ตรวจลายเซ็น webhook: header Stripe-Signature "t=...,v1=..." = HMAC-SHA256(secret, `${t}.${body}`)
export function verifyStripeSignature(raw, header, secret = config.stripeWebhookSecret, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || !header) return false;
  const parts = String(header).split(',').map(p => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > toleranceSec || !sigs.length) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.`).update(raw).digest();
  return sigs.some(s => { const got = Buffer.from(s || '', 'hex'); return got.length === expected.length && crypto.timingSafeEqual(got, expected); });
}

// หาออเดอร์ของเราจาก event (checkout.session.*, payment_intent.*, charge.*, charge.dispute.*)
export async function orderForStripeEvent(ev) {
  const obj = ev?.data?.object || {};
  const type = String(ev?.type || '');
  const uuid = v => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  let row;
  if (type.startsWith('checkout.session.') && typeof obj.id === 'string')
    row = (await q(`SELECT id FROM orders WHERE stripe_session_id=$1`, [obj.id])).rows[0];
  const pi = type.startsWith('payment_intent.') ? obj.id : obj.payment_intent;
  if (!row && typeof pi === 'string')
    row = (await q(`SELECT id FROM orders WHERE stripe_payment_intent=$1`, [pi])).rows[0];
  const meta = uuid(obj.metadata?.order_id) || uuid(obj.client_reference_id);
  if (!row && meta) row = (await q(`SELECT id FROM orders WHERE id=$1 AND gateway='stripe'`, [meta])).rows[0];
  return row?.id || null;
}
