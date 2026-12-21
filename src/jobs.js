// งานอัตโนมัติ: เปิดแคนวาสใหม่, ถ่ายภาพตอนเที่ยงคืน, ปิดการขาย
// ทุกงานรันซ้ำได้ปลอดภัย (ถ้าทำไปแล้วจะไม่ทำซ้ำ) และรันย้อนหลังได้ถ้าเซิร์ฟเวอร์ดับตอนเที่ยงคืน
import cron from 'node-cron';
import { q, tx } from './db.js';
import { config, START_DAY } from './config.js';
import { dayKey, addDays } from './day.js';
import { randomPalette, randomTheme } from './random.js';
import { renderCanvas, renderPreview } from './render.js';
import { retrieveCharge } from './omise.js';
import { applyCharge } from './payments.js';
import { paypalEnabled, syncPaypalOrder } from './paypal.js';
import { stripeEnabled, syncStripeOrder } from './stripe.js';
import * as storage from './storage.js';
import { seedReplayBaselines, compactDayHistory } from './replay.js';

// ชื่อไฟล์ภาพตัวอย่างแบบมีลายน้ำ (ไฟล์ชื่ออื่นคือแบบเก่า จะถูกสร้างใหม่ด้วยลายน้ำปัจจุบัน)
export const previewKey = day => `canvases/${day}/preview-wm3.png`;

// สร้างแคนวาสของวันนั้นถ้ายังไม่มี: สุ่มธีม (ไม่ซ้ำ 14 วันล่าสุด) และสุ่มจานสี
// สร้างล่วงหน้า 1 วัน ผู้ดูแลจึงเห็นและแก้ธีม/จานสีของพรุ่งนี้ได้
export async function ensureCanvas(day) {
  const exists = (await q(`SELECT 1 FROM canvases WHERE day=$1`, [day])).rowCount;
  if (exists) return;
  const recent = (await q(`SELECT theme FROM canvases WHERE day >= $1::date - 14 ORDER BY day DESC`, [day])).rows.map(r => r.theme);
  const { theme, theme_en } = randomTheme(recent);
  await q(
    `INSERT INTO canvases (day, theme, theme_en, palette, price_satang, launch_price_satang) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (day) DO NOTHING`,
    [day, theme, theme_en, randomPalette(), config.priceSatang, config.launchPriceSatang || null],
  );
}

// ล็อกแคนวาส, สร้างไฟล์ภาพ, บันทึกสัดส่วนผลงาน, เปิดขาย
// force = ผู้ดูแลกดจบแคนวาสเอง (ไม่ต้องรอหมดวัน)
export async function snapshotDay(day, now = Date.now(), { force = false } = {}) {
  if (!force && day >= dayKey(now)) throw new Error(`ยังไม่หมดวัน ${day}`);
  // ล็อกก่อนเพื่อไม่ให้ใครวาดเพิ่มระหว่างสร้างภาพ
  const locked = await tx(async c => {
    const { rows } = await c.query(`SELECT * FROM canvases WHERE day=$1 FOR UPDATE`, [day]);
    const cv = rows[0];
    if (!cv || cv.status !== 'open') return null;
    const px = (await c.query(`SELECT x,y,color,painter_id FROM pixels WHERE day=$1`, [day])).rows;
    const counts = new Map();
    for (const p of px) counts.set(p.painter_id, (counts.get(p.painter_id) || 0) + 1);
    for (const [pid, n] of counts)
      await c.query(`INSERT INTO contributions (day,painter_id,pixel_count) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [day, pid, n]);
    // ขายต่อไปเรื่อยๆ (ไม่มีเวลาปิดขาย) ยกเว้นโหมดปิดอัตโนมัติแบบเดิม
    const saleEnds = config.autoClose ? new Date(now + config.saleHours * 3600e3) : null;
    // ไม่มีใครวาดเลย → ปิดทันที ไม่เปิดขาย
    const status = px.length ? 'on_sale' : 'closed';
    await c.query(
      `UPDATE canvases SET status=$2, locked_at=$5, sale_ends_at=$3, pixel_count=$4 WHERE day=$1`,
      [day, status, saleEnds, px.length, new Date(now)],
    );
    return { cv, px };
  });
  if (!locked) return false;
  const { cv, px } = locked;
  const full = await renderCanvas(px, cv.palette, 2048);
  const preview = await renderPreview(px, cv.palette, 512);
  const imageKey = await storage.put(`canvases/${day}/full.png`, full);
  const pKey = await storage.put(previewKey(day), preview);
  await q(`UPDATE canvases SET image_key=$2, preview_key=$3 WHERE day=$1`, [day, imageKey, pKey]);
  // จบแคนวาสแล้ว (ผู้ดูแลกดจบ หรือปิดวันในโหมด AUTO_CLOSE): ย่อประวัติเล่นย้อน และลบเลเยอร์แขก (ไม่ใช่ส่วนของภาพที่ขาย)
  await tx(c => compactDayHistory(c, day)).catch(e => console.error('[jobs] compact replay', e));
  await q(`DELETE FROM guest_pixels WHERE day=$1`, [day]).catch(e => console.error('[jobs] guest layer', e));
  return true;
}

// สร้างไฟล์ภาพที่ยังไม่มี (เช่น เซิร์ฟเวอร์ดับระหว่างสร้าง)
async function repairImages() {
  const { rows } = await q(`SELECT day FROM canvases WHERE status<>'open' AND image_key IS NULL AND pixel_count>0`);
  for (const { day } of rows) {
    const cv = (await q(`SELECT palette FROM canvases WHERE day=$1`, [day])).rows[0];
    const px = (await q(`SELECT x,y,color FROM pixels WHERE day=$1`, [day])).rows;
    const imageKey = await storage.put(`canvases/${day}/full.png`, await renderCanvas(px, cv.palette, 2048));
    const pKey = await storage.put(previewKey(day), await renderPreview(px, cv.palette, 512));
    await q(`UPDATE canvases SET image_key=$2, preview_key=$3 WHERE day=$1`, [day, imageKey, pKey]);
  }
}

export async function closeSales(now = Date.now()) {
  await q(`UPDATE canvases SET status='closed' WHERE status='on_sale' AND sale_ends_at < $1`, [new Date(now)]);
}

// เช็กออเดอร์ที่ยังรอจ่ายกับ Omise เป็นระยะ (กันกรณี webhook ไม่มา และผู้ซื้อปิดหน้าเว็บไปแล้ว)
// - เช็กออเดอร์ละไม่เกิน 1 ครั้งต่อ 2 นาที และไม่เกิน 20 ออเดอร์ต่อรอบ เพื่อไม่ยิง Omise ถี่
// - ออเดอร์ที่ไม่มีเลข charge (สร้าง charge ไม่สำเร็จ/เซิร์ฟเวอร์ดับ) เกิน 1 ชั่วโมง ถือว่าล้มเหลว
export async function reconcilePending(now = Date.now()) {
  const t = new Date(now);
  await q(`UPDATE orders SET status='failed' WHERE status='pending' AND omise_charge_id IS NULL AND paypal_order_id IS NULL AND stripe_session_id IS NULL AND created_at < $1::timestamptz - interval '1 hour'`, [t]);
  const { rows } = await q(
    `SELECT id, omise_charge_id FROM orders
      WHERE status='pending' AND omise_charge_id IS NOT NULL AND created_at < $1::timestamptz - interval '1 minute'
        AND created_at > $1::timestamptz - interval '7 days'
        AND (checked_at IS NULL OR checked_at < $1::timestamptz - interval '2 minutes')
      ORDER BY checked_at NULLS FIRST, created_at LIMIT 20`, [t]);
  for (const o of rows) {
    await q(`UPDATE orders SET checked_at=$2 WHERE id=$1`, [o.id, t]);
    try { await applyCharge(await retrieveCharge(o.omise_charge_id)); } catch (e) { console.error('[reconcile]', o.id, e.omise?.message || e.message); }
  }
  // PayPal: ผู้ซื้อยืนยันแล้วแต่ปิดหน้าไปก่อนกลับมา → capture ให้; ไม่ยืนยันภายใน 1 วัน → หมดอายุ
  let pp = [];
  if (paypalEnabled()) {
    pp = (await q(
      `SELECT id FROM orders
        WHERE status='pending' AND provider='paypal' AND paypal_order_id IS NOT NULL
          AND created_at < $1::timestamptz - interval '1 minute' AND created_at > $1::timestamptz - interval '3 days'
          AND (checked_at IS NULL OR checked_at < $1::timestamptz - interval '2 minutes')
        ORDER BY checked_at NULLS FIRST, created_at LIMIT 20`, [t])).rows;
    for (const o of pp) {
      await q(`UPDATE orders SET checked_at=$2 WHERE id=$1`, [o.id, t]);
      try { await syncPaypalOrder(o.id); } catch (e) { console.error('[reconcile paypal]', o.id, e.paypal?.name || e.message); }
    }
    await q(`UPDATE orders SET status='expired' WHERE status='pending' AND provider='paypal' AND created_at < $1::timestamptz - interval '1 day'
               AND checked_at > created_at`, [t]);
  }
  // Stripe: เช็ก session ที่ยังรอจ่าย (PromptPay จ่ายช้า, ผู้ซื้อไม่กลับมาที่เว็บ, หมดอายุ)
  let st = [];
  if (stripeEnabled()) {
    st = (await q(
      `SELECT id FROM orders
        WHERE status='pending' AND gateway='stripe' AND stripe_session_id IS NOT NULL
          AND created_at < $1::timestamptz - interval '1 minute' AND created_at > $1::timestamptz - interval '3 days'
          AND (checked_at IS NULL OR checked_at < $1::timestamptz - interval '2 minutes')
        ORDER BY checked_at NULLS FIRST, created_at LIMIT 20`, [t])).rows;
    for (const o of st) {
      await q(`UPDATE orders SET checked_at=$2 WHERE id=$1`, [o.id, t]);
      try { await syncStripeOrder(o.id); } catch (e) { console.error('[reconcile stripe]', o.id, e.stripe?.code || e.message); }
    }
  }
  return rows.length + pp.length + st.length;
}

// ลบแคนวาสว่างที่ไม่ควรมี (วันก่อนเปิดเว็บ) ซึ่งเคยถูกสร้างได้จากที่อยู่ /api/aseprite/day
export async function cleanupJunkCanvases() {
  const { rowCount } = await q(
    `DELETE FROM canvases c WHERE c.day < $1 AND c.pixel_count = 0
        AND NOT EXISTS (SELECT 1 FROM pixels p WHERE p.day=c.day)
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.day=c.day)
        AND NOT EXISTS (SELECT 1 FROM contributions x WHERE x.day=c.day)`, [START_DAY]);
  return rowCount;
}

// แคนวาสปัจจุบัน = แคนวาสที่ยังเปิดอยู่ที่เก่าที่สุด (วาดต่อได้หลายวัน ไม่ปิดเองตอนเที่ยงคืน)
// ถ้าไม่มีแคนวาสเปิดอยู่เลย สร้างแผ่นถัดไปให้
export async function currentDay(now = Date.now()) {
  const r = (await q(`SELECT MIN(day)::text AS d FROM canvases WHERE status='open' AND day >= $1`, [START_DAY])).rows[0].d;
  if (r) return r;
  const day = config.autoClose ? dayKey(now) : await nextKey();
  await ensureCanvas(day);
  return day;
}

// แคนวาสแต่ละแผ่นใช้วันที่เรียงกันเป็นรหัส (แผ่นที่ N = START_DAY + N - 1) เลข DAY จึงเรียงต่อกันเสมอ
async function nextKey() {
  const m = (await q(`SELECT MAX(day)::text AS d FROM canvases WHERE day >= $1`, [START_DAY])).rows[0].d;
  return m ? addDays(m, 1) : START_DAY;
}

// ผู้ดูแลกดจบแคนวาส: เตรียมแผ่นถัดไป (ธีมที่ผู้ดูแลใส่ + จานสีที่ผู้ดูแลสุ่มไว้ หรือสุ่มใหม่) แล้วล็อกแผ่นนี้และเปิดขาย
// prices: { price_satang, launch_price_satang } ของแผ่นที่จบ (ไม่ส่ง = ใช้ค่าเดิม, launch null = ไม่มีราคาเปิดตัว)
// palette: จานสีของแผ่นถัดไปที่ผู้ดูแลเห็นในหน้าผู้ดูแล (ตรวจแล้ว) ไม่ส่ง = สุ่มใหม่
// source: { slug, name, author } ถ้าจานสีมาจาก Lospec (ไว้ให้เครดิตคนสร้างจานสี)
export async function finishCanvas(day, { theme, theme_en, price_satang, launch_price_satang, palette, source } = {}, now = Date.now()) {
  if (day !== await currentDay(now)) return { error: 'จบได้เฉพาะแคนวาสที่กำลังวาดอยู่', status: 409 };
  // แผ่นถัดไป: ใช้แผ่นที่สร้างไว้ล่วงหน้าแล้วถ้ามี ไม่งั้นสร้างใหม่
  let next = (await q(`SELECT MIN(day)::text AS d FROM canvases WHERE status='open' AND day > $1`, [day])).rows[0].d;
  if (!next) { next = await nextKey(); await ensureCanvas(next); }
  await q(
    `UPDATE canvases SET theme=$2, theme_en=$3, started_at=$4, rev=rev+1,
        palette = CASE WHEN EXISTS (SELECT 1 FROM pixels WHERE day=$1) THEN palette ELSE $5::text[] END,
        palette_slug = CASE WHEN EXISTS (SELECT 1 FROM pixels WHERE day=$1) THEN palette_slug ELSE $6 END,
        palette_name = CASE WHEN EXISTS (SELECT 1 FROM pixels WHERE day=$1) THEN palette_name ELSE $7 END,
        palette_author = CASE WHEN EXISTS (SELECT 1 FROM pixels WHERE day=$1) THEN palette_author ELSE $8 END
      WHERE day=$1`,
    [next, theme, theme_en || null, new Date(now), palette || randomPalette(),
      palette && source ? source.slug : null, palette && source ? source.name : null, palette && source ? source.author || null : null]);
  if (price_satang != null || launch_price_satang !== undefined)
    await q(`UPDATE canvases SET price_satang=COALESCE($2,price_satang),
               launch_price_satang = CASE WHEN $4 THEN $3 ELSE launch_price_satang END WHERE day=$1`,
      [day, price_satang ?? null, launch_price_satang ?? null, launch_price_satang !== undefined]);
  await snapshotDay(day, now, { force: true });
  return { finished: day, next };
}

// งานหลักที่รันทุกนาที: ทำทุกอย่างให้ตรงกับเวลาปัจจุบัน
// ไม่ปิดแคนวาสเองตอนเที่ยงคืนแล้ว (ปิดตั้งแต่ AUTO_CLOSE=on เท่านั้น)
export async function tick(now = Date.now()) {
  await currentDay(now);
  if (config.autoClose) {
    const today = dayKey(now);
    await ensureCanvas(today);
    await ensureCanvas(addDays(today, 1));
    const { rows } = await q(`SELECT day FROM canvases WHERE status='open' AND day < $1 ORDER BY day`, [today]);
    for (const { day } of rows) await snapshotDay(day, now);
  }
  await repairImages();
  await closeSales(now);
  await reconcilePending(now);
}

export function startJobs() {
  let running = false;
  cleanupJunkCanvases().catch(e => console.error('[jobs]', e));
  seedReplayBaselines().catch(e => console.error('[jobs] replay baseline', e));
  const run = async () => {
    if (running) return;
    running = true;
    try { await tick(); } catch (e) { console.error('[jobs]', e); } finally { running = false; }
  };
  run();
  // ทุกนาที (ตรงเที่ยงคืนเวลาไทยจะถ่ายภาพภายใน 1 นาที)
  cron.schedule('* * * * *', run, { timezone: 'Asia/Bangkok' });
}
