// เล่นย้อนการวาด: เก็บทุกครั้งที่กดบันทึกเป็นรายการคำสั่งแบบย่อ (3 ไบต์ต่อพิกเซล: x, y, สี; สี 255 = ลบ)
// เก็บตามลำดับที่เกิดจริง (บันทึกในทรานแซกชันเดียวกับการวาด ซึ่งล็อกแถวแคนวาสไว้ จึงเรียงตาม id ได้)
import { q } from './db.js';

export const ERASE = 255;
const W = 256;

export function encodeOps(ops) {
  const buf = Buffer.alloc(ops.length * 3);
  ops.forEach(([x, y, c], i) => { buf[i * 3] = x; buf[i * 3 + 1] = y; buf[i * 3 + 2] = c; });
  return buf;
}

// บันทึกหนึ่งครั้งที่กดบันทึก (เรียกภายในทรานแซกชันของการวาด)
export async function recordSave(c, day, painterId, ops, kind = 'save') {
  if (!ops.length) return;
  await c.query(`INSERT INTO pixel_saves (day, painter_id, kind, ops) VALUES ($1,$2,$3,$4)`, [day, painterId, kind, encodeOps(ops)]);
}

// วันที่เปิดอยู่ซึ่งมีพิกเซลแต่ยังไม่มีประวัติ (วาดไว้ก่อนเริ่มบันทึก): เก็บภาพ ณ ตอนนี้เป็นจุดเริ่มต้นหนึ่งก้อน
// วันที่ปิดไปแล้วก่อนเริ่มบันทึก เล่นย้อนไม่ได้
export async function seedReplayBaselines() {
  const { rows } = await q(
    `SELECT c.day FROM canvases c WHERE c.status='open'
        AND EXISTS (SELECT 1 FROM pixels p WHERE p.day=c.day)
        AND NOT EXISTS (SELECT 1 FROM pixel_saves s WHERE s.day=c.day)`);
  for (const { day } of rows) {
    const px = (await q(`SELECT x,y,color FROM pixels WHERE day=$1 ORDER BY updated_at, y, x`, [day])).rows;
    // ใส่เฉพาะถ้ายังไม่มีใครบันทึกระหว่างนี้
    await q(`INSERT INTO pixel_saves (day, painter_id, kind, ops)
             SELECT $1, NULL, 'baseline', $2 WHERE NOT EXISTS (SELECT 1 FROM pixel_saves WHERE day=$1)`,
      [day, encodeOps(px.map(p => [p.x, p.y, p.color]))]);
  }
  return rows.length;
}

export async function loadOps(day) {
  const { rows } = await q(`SELECT ops FROM pixel_saves WHERE day=$1 ORDER BY id`, [day]);
  return Buffer.concat(rows.map(r => r.ops));
}

// แบบหยาบ 64×64 (ช่องละ 4×4 พิกเซล): ช่องหนึ่งแสดงสีที่มีมากที่สุดในช่องนั้น ถ้าวาดไว้อย่างน้อย 4 จุด
// เห็นว่าภาพค่อยๆ เกิดขึ้นอย่างไร แต่ไม่ได้ภาพละเอียดที่ขาย
export const COARSE = 4;
export function coarsen(full) {
  const grid = new Int16Array(W * W).fill(-1);
  const G = W / COARSE;
  const counts = new Uint8Array(G * G * 16);
  const shown = new Int16Array(G * G).fill(-1);
  const out = [];
  const blockColor = b => {
    let best = -1, bn = 0, total = 0;
    for (let k = 0; k < 16; k++) { const n = counts[b * 16 + k]; total += n; if (n > bn) { bn = n; best = k; } }
    return total >= 4 ? best : -1;
  };
  for (let i = 0; i + 2 < full.length; i += 3) {
    const x = full[i], y = full[i + 1], c = full[i + 2];
    const idx = y * W + x, b = Math.floor(y / COARSE) * G + Math.floor(x / COARSE);
    const old = grid[idx];
    if (old >= 0) counts[b * 16 + old]--;
    const nc = c === ERASE ? -1 : c;
    if (nc >= 0) counts[b * 16 + nc]++;
    grid[idx] = nc;
    const bc = blockColor(b);
    if (bc !== shown[b]) { shown[b] = bc; out.push([b % G, Math.floor(b / G), bc < 0 ? ERASE : bc]); }
  }
  return encodeOps(out);
}
