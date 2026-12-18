// แบ่งยอดเงินหนึ่งออเดอร์ให้นักวาดตามจำนวนพิกเซล
// - ปัดลงเป็นสตางค์ทุกคน ไม่มีทางจ่ายเกินยอดจริง
// - เศษสตางค์ที่เหลือจากการปัดเข้าแพลตฟอร์ม
export function splitRevenue(netSatang, contributions, painterSharePercent = 90) {
  const net = Math.max(0, Math.floor(netSatang));
  const pool = Math.floor((net * painterSharePercent) / 100);
  const total = contributions.reduce((s, c) => s + c.pixel_count, 0);
  const shares = [];
  if (total > 0) {
    for (const c of contributions) {
      const amount = Math.floor((pool * c.pixel_count) / total);
      if (amount > 0) shares.push({ painter_id: c.painter_id, amount });
    }
  }
  const paid = shares.reduce((s, x) => s + x.amount, 0);
  return { shares, platform: net - paid };
}
