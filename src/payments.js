// จัดการผลการจ่ายเงิน: ใช้ทั้งจาก webhook และจากการเช็กสถานะ (กันกรณี webhook ไม่มา)
import { tx } from './db.js';
import { config } from './config.js';
import { splitRevenue } from './split.js';

// charge = ข้อมูล charge ที่ดึงจาก Omise API โดยตรง (ห้ามเชื่อข้อมูลจากหน้าเว็บ)
export async function applyCharge(charge) {
  const orderId = charge?.metadata?.order_id;
  if (!orderId) return null;
  return tx(async c => {
    const { rows } = await c.query(`SELECT * FROM orders WHERE id=$1 FOR UPDATE`, [orderId]);
    const order = rows[0];
    if (!order || order.omise_charge_id !== charge.id) return null;
    if (order.status === 'paid') return order; // ทำไปแล้ว

    if (charge.status === 'successful' && charge.paid && charge.amount === order.amount_satang && charge.currency?.toUpperCase() === 'THB') {
      // ล็อกแคนวาสของวันนั้นเพื่อแจกเลขฉบับต่อกันไม่ชน
      await c.query(`SELECT 1 FROM canvases WHERE day=$1 FOR UPDATE`, [order.day]);
      const ed = (await c.query(`SELECT COALESCE(MAX(edition_no),0)+1 AS n FROM orders WHERE day=$1`, [order.day])).rows[0].n;
      const net = Number.isFinite(charge.net) ? charge.net : order.amount_satang;
      const upd = await c.query(
        `UPDATE orders SET status='paid', paid_at=now(), edition_no=$2, net_satang=$3 WHERE id=$1 RETURNING *`,
        [order.id, ed, net],
      );
      // แบ่งรายได้ตามสัดส่วนพิกเซลที่บันทึกไว้ตอนถ่ายภาพ
      const contrib = (await c.query(`SELECT painter_id, pixel_count FROM contributions WHERE day=$1`, [order.day])).rows;
      const { shares, platform } = splitRevenue(net, contrib, config.painterSharePercent);
      for (const s of shares)
        await c.query(
          `INSERT INTO ledger (painter_id, amount_satang, kind, order_id) VALUES ($1,$2,'earning',$3) ON CONFLICT DO NOTHING`,
          [s.painter_id, s.amount, order.id],
        );
      await c.query(`INSERT INTO platform_revenue (order_id, amount_satang) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [order.id, platform]);
      return upd.rows[0];
    }
    if (charge.status === 'failed' || charge.status === 'expired') {
      const upd = await c.query(`UPDATE orders SET status=$2 WHERE id=$1 AND status='pending' RETURNING *`, [order.id, charge.status]);
      return upd.rows[0] || order;
    }
    return order; // ยังรอจ่าย
  });
}
