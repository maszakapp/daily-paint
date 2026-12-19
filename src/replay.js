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

// ย่อประวัติให้เบา: ถ้ารวมกันเกิน limit จุด ให้รวมการบันทึกที่ต่อกันเป็นกลุ่ม แต่ละกลุ่มเก็บแค่สีสุดท้ายของแต่ละช่อง
// ภาพตอนจบของทุกกลุ่มยังตรงกับของจริง (แค่ขั้นตอนระหว่างกลางหยาบลง) คืนรายการ Buffer ทีละกลุ่ม
export const REPLAY_LIMIT = 150000;
export function compactSaves(saves, limit = REPLAY_LIMIT) {
  const total = saves.reduce((s, b) => s + b.length / 3, 0);
  if (total <= limit) return saves;
  let group = 2, out = saves;
  while (group < saves.length * 2) {
    out = [];
    for (let k = 0; k < saves.length; k += group) {
      const last = new Map(); // ตำแหน่ง -> สี เรียงตามครั้งล่าสุดที่เปลี่ยน
      for (const b of saves.slice(k, k + group))
        for (let i = 0; i + 2 < b.length; i += 3) { const key = b[i + 1] * W + b[i]; last.delete(key); last.set(key, b[i + 2]); }
      out.push(encodeOps([...last].map(([key, c]) => [key % W, Math.floor(key / W), c])));
    }
    if (out.reduce((s, b) => s + b.length / 3, 0) <= limit || out.length === 1) break;
    group *= 2;
  }
  return out;
}

// ประวัติที่ย่อแล้วของวันนั้น เก็บไว้ในหน่วยความจำ คำนวณใหม่เมื่อมีการบันทึกเพิ่ม
const cache = new Map(); // day -> { last, full, coarse }
export async function replayData(day) {
  const last = (await q(`SELECT COALESCE(MAX(id),0)::text AS m FROM pixel_saves WHERE day=$1`, [day])).rows[0].m;
  const hit = cache.get(day);
  if (hit && hit.last === last) return hit;
  const { rows } = await q(`SELECT ops FROM pixel_saves WHERE day=$1 ORDER BY id`, [day]);
  const full = Buffer.concat(compactSaves(rows.map(r => r.ops)));
  const item = { last, full, coarse: coarsen(full) };
  if (cache.size > 60) cache.clear();
  cache.set(day, item);
  return item;
}

// ปิดวันแล้ว: เขียนประวัติของวันนั้นใหม่แบบย่อ (ไม่มีใครบันทึกเพิ่มได้แล้ว) และลบเลเยอร์แขกของวันที่ผ่านไป
export async function compactDayHistory(c, day) {
  const { rows } = await c.query(`SELECT ops FROM pixel_saves WHERE day=$1 ORDER BY id`, [day]);
  const saves = rows.map(r => r.ops), groups = compactSaves(saves);
  if (groups === saves) return rows.length; // เล็กพออยู่แล้ว
  await c.query(`DELETE FROM pixel_saves WHERE day=$1`, [day]);
  for (const g of groups) await c.query(`INSERT INTO pixel_saves (day, painter_id, kind, ops) VALUES ($1, NULL, 'compact', $2)`, [day, g]);
  return groups.length;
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
