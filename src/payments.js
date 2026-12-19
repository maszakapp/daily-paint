// จัดการผลการจ่ายเงิน: ใช้ทั้งจาก webhook และจากการเช็กสถานะ (กันกรณี webhook ไม่มา)
import { tx } from './db.js';
import { config } from './config.js';
import { splitRevenue } from './split.js';

// charge = ข้อมูล charge ที่ดึงจาก Omise API โดยตรง (ห้ามเชื่อข้อมูลจากหน้าเว็บ)
export async function applyCharge(charge) {
  const orderId = charge?.metadata?.order_id;
  if (!charge?.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(orderId || ''))) return null;
  return tx(async c => {
    const { rows } = await c.query(`SELECT * FROM orders WHERE id=$1 FOR UPDATE`, [String(orderId)]);
    let order = rows[0];
    if (!order) return null;
    // webhook มาถึงก่อนบันทึกเลข charge ลงออเดอร์: charge นี้ดึงจาก Omise ด้วยคีย์ของเราและมีเลขออเดอร์ที่เราใส่เอง จึงผูกได้
    if (!order.omise_charge_id) {
      order = (await c.query(`UPDATE orders SET omise_charge_id=$2 WHERE id=$1 RETURNING *`, [order.id, charge.id])).rows[0];
    }
    if (order.omise_charge_id !== charge.id) return null;
    await c.query(`UPDATE orders SET checked_at=now() WHERE id=$1`, [order.id]);
    if (order.status === 'paid') return settleRefund(c, order, chargeRefunded(charge, order));

    if (charge.status === 'successful' && charge.paid && charge.amount === order.amount_satang && charge.currency?.toUpperCase() === 'THB') {
      const net = Number.isFinite(charge.net) ? charge.net : order.amount_satang;
      const paid = await settlePaid(c, order, { net, fee: order.amount_satang - net });
      // ถ้าจ่ายแล้วคืนเงินไปก่อนเราเห็น ให้หักคืนในรอบเดียวกัน
      return settleRefund(c, paid, chargeRefunded(charge, order));
    }
    if (charge.status === 'failed' || charge.status === 'expired') {
      const upd = await c.query(`UPDATE orders SET status=$2 WHERE id=$1 AND status='pending' RETURNING *`, [order.id, charge.status]);
      return upd.rows[0] || order;
    }
    return order; // ยังรอจ่าย
  });
}

const chargeRefunded = (charge, order) => Math.min(order.amount_satang, Math.max(0, Math.floor(Number(charge.refunded_amount) || 0)));

// ทำให้ออเดอร์เป็น "จ่ายแล้ว": แจกเลขฉบับ บันทึกยอดสุทธิ/ค่าธรรมเนียม แบ่งรายได้ (ใช้กับทุกช่องทางจ่าย)
// ต้องเรียกในทรานแซกชันที่ล็อกแถวออเดอร์ไว้แล้ว (SELECT ... FOR UPDATE)
export async function settlePaid(c, order, { net, fee }) {
  if (order.status === 'paid') return order;
  // ออเดอร์โหมดทดสอบ (เงินทดสอบ ไม่ใช่เงินจริง): จ่ายแล้วเพื่อให้ลองดาวน์โหลดได้ แต่ไม่แจกเลขฉบับ ไม่นับรายได้
  if (order.test_mode)
    return (await c.query(
      `UPDATE orders SET status='paid', paid_at=now(), net_satang=$2, fee_satang=$3 WHERE id=$1 RETURNING *`,
      [order.id, net, Math.max(0, fee)])).rows[0];
  // ล็อกแคนวาสของวันนั้นเพื่อแจกเลขฉบับต่อกันไม่ชน
  await c.query(`SELECT 1 FROM canvases WHERE day=$1 FOR UPDATE`, [order.day]);
  const ed = (await c.query(`SELECT COALESCE(MAX(edition_no),0)+1 AS n FROM orders WHERE day=$1`, [order.day])).rows[0].n;
  const upd = (await c.query(
    `UPDATE orders SET status='paid', paid_at=now(), edition_no=$2, net_satang=$3, fee_satang=$4 WHERE id=$1 RETURNING *`,
    [order.id, ed, net, Math.max(0, fee)])).rows[0];
  // แบ่งรายได้ตามสัดส่วนพิกเซลที่บันทึกไว้ตอนถ่ายภาพ (เฉพาะเมื่อเปิด REVENUE_SHARE; ปิดอยู่ = เข้าเว็บทั้งหมด)
  const contrib = config.revenueShare ? (await c.query(`SELECT painter_id, pixel_count FROM contributions WHERE day=$1`, [order.day])).rows : [];
  const { shares, platform } = splitRevenue(net, contrib, config.painterSharePercent);
  for (const s of shares)
    await c.query(
      `INSERT INTO ledger (painter_id, amount_satang, kind, order_id) VALUES ($1,$2,'earning',$3) ON CONFLICT DO NOTHING`,
      [s.painter_id, s.amount, order.id]);
  await c.query(`INSERT INTO platform_revenue (order_id, amount_satang) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [order.id, platform]);
  return upd;
}

// คืนเงิน (ทุกช่องทาง): refunded = ยอดที่คืนไปแล้วทั้งหมด (สตางค์) หักรายได้นักวาดและแพลตฟอร์มตามสัดส่วน
// คืนบางส่วนได้ เห็นซ้ำไม่หักซ้ำ
export async function settleRefund(c, order, refundedSatang) {
  const refunded = Math.min(order.amount_satang, Math.max(0, Math.floor(refundedSatang)));
  if (order.status !== 'paid' || refunded <= order.refunded_satang) return order;
  if (order.test_mode) return (await c.query(`UPDATE orders SET refunded_satang=$2 WHERE id=$1 RETURNING *`, [order.id, refunded])).rows[0];
  const earnings = (await c.query(
    `SELECT painter_id, COALESCE(SUM(amount_satang) FILTER (WHERE kind='earning'), 0)::int AS earned,
            COALESCE(-SUM(amount_satang) FILTER (WHERE kind='refund'), 0)::int AS taken
       FROM ledger WHERE order_id=$1 GROUP BY painter_id`, [order.id])).rows;
  for (const e of earnings) {
    const take = Math.floor((e.earned * refunded) / order.amount_satang) - e.taken;
    if (take > 0)
      await c.query(`INSERT INTO ledger (painter_id, amount_satang, kind, order_id) VALUES ($1,$2,'refund',$3)`, [e.painter_id, -take, order.id]);
  }
  await c.query(`UPDATE platform_revenue SET reversed_satang = FLOOR(amount_satang::bigint * $2 / $3) WHERE order_id=$1`,
    [order.id, refunded, order.amount_satang]);
  return (await c.query(`UPDATE orders SET refunded_satang=$2 WHERE id=$1 RETURNING *`, [order.id, refunded])).rows[0];
}
