import express from 'express';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import { q, tx } from './db.js';
import { config } from './config.js';
import { signToken, requireAuth, optionalAuth, requireRole, signDownload, verifyDownload, allowAse, hashAseToken } from './auth.js';
import crypto from 'node:crypto';
import { dayKey, dayStartMs, addDays, dayNumber } from './day.js';
import { ensureCanvas, previewKey, currentDay, finishCanvas } from './jobs.js';
import { randomPalette, randomTheme, cleanPalette } from './random.js';
import { fetchLospec, lospecUrl } from './lospec.js';
import { createPromptPayCharge, createCardCharge, retrieveCharge, verifyWebhookSignature } from './omise.js';
import { paypalEnabled, createPaypalOrder, syncPaypalOrder, verifyPaypalWebhook, orderForPaypalEvent } from './paypal.js';
import { stripeEnabled, createStripeSession, syncStripeOrder, verifyStripeSignature, orderForStripeEvent } from './stripe.js';
import { applyCharge } from './payments.js';
import * as storage from './storage.js';
import { renderLive, renderCanvas, renderPreview, renderMock, bgIndex } from './render.js';
import { usdCents } from './currency.js';
import { recordSave, replayData, ERASE } from './replay.js';
import { rateLimit, loginLocked, loginFailed, loginOk } from './security.js';
import { START_DAY } from './config.js';
import { isProfane } from './chat.js';

export const api = express.Router();
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
// รูปแบบ YYYY-MM-DD และต้องเป็นวันที่มีจริง (เช่น 2026-02-31 ไม่ผ่าน)
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;
// วันที่ผู้ดูแลแก้ได้ / ระบบสร้างแคนวาสให้ได้: วันนี้กับพรุ่งนี้เท่านั้น
// ผู้ดูแลแก้ธีม/ราคาได้เฉพาะแคนวาสที่ยังเปิดอยู่ (หรือของวันนี้/พรุ่งนี้ ที่สร้างไว้ล่วงหน้า)
const isTodayOrTomorrow = d => d === dayKey() || d === addDays(dayKey(), 1);
// สร้างแคนวาสตามวันที่ได้เฉพาะโหมดปิดอัตโนมัติแบบเดิม (ปกติสร้างตอนผู้ดูแลกดจบแคนวาส)
const mayCreate = d => config.autoClose && isTodayOrTomorrow(d);
const editableDay = async d => mayCreate(d) || (await q(`SELECT 1 FROM canvases WHERE day=$1 AND status='open'`, [d])).rowCount > 0;

// ราคาตอนนี้: ราคาเปิดตัวใน launchHours ชั่วโมงแรกหลังจบแคนวาส แล้วเป็นราคาปกติ
const launchEndsMs = cv => cv.launch_price_satang && cv.locked_at ? new Date(cv.locked_at).getTime() + config.launchHours * 3600e3 : 0;
const priceNow = (cv, now = Date.now()) => (now < launchEndsMs(cv) ? cv.launch_price_satang : cv.price_satang);
// สิทธิ์เชิงพาณิชย์: ราคาเดียว (ว่าง = ค่าเริ่มต้นจาก COMMERCIAL_PRICE_SATANG)
const commercialPrice = cv => cv.commercial_price_satang ?? config.commercialPriceSatang;
const LICENCES = ['personal', 'commercial'];
const saleOpen = cv => cv && cv.status === 'on_sale' && !(cv.sale_ends_at && new Date(cv.sale_ends_at) < new Date());
const bkkDate = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
const MAX_PRICE_SATANG = 10_000_000; // 100,000 บาท
const publicUser = u => ({ id: u.id, email: u.email, display_name: u.display_name, role: u.role, promptpay_id: u.promptpay_id, avatar_ver: u.avatar ? u.avatar_ver : 0,
  has_password: u.password_set !== false, google: !!u.google_sub,
  name_next_change: u.name_changed_at ? new Date(new Date(u.name_changed_at).getTime() + NAME_DAYS * 864e5).toISOString() : null });
const NAME_DAYS = 30;

// หมายเหตุ: การสมัครไม่ให้สิทธิ์ผู้ดูแลอีกแล้ว (ไม่มีการยืนยันอีเมล ใครก็สมัครด้วยอีเมลใดก็ได้)
// ตั้งผู้ดูแลด้วย `npm run admin:grant -- อีเมล` จากเครื่องที่เข้าฐานข้อมูลได้ หรือให้ผู้ดูแลเดิมตั้งให้

// ---------- บัญชีผู้ใช้ ----------
api.post('/auth/register', rateLimit({ name: 'register', max: 10, windowMs: 3600e3 }), wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'อีเมลไม่ถูกต้อง');
  if (typeof password !== 'string' || password.length < 8) return bad(res, 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
  // ชื่อเริ่มต้นแบบสุ่ม (ไม่เอาส่วนหน้าของอีเมลมาแสดงต่อสาธารณะ) เปลี่ยนเองได้ในหน้าตั้งค่า
  const name = `artist-${crypto.randomInt(10000, 100000)}`;
  const hash = await bcrypt.hash(password, 10);
  try {
    const { rows } = await q(
      `INSERT INTO users (email, password_hash, display_name, role) VALUES (lower($1),$2,$3,'buyer') RETURNING *`,
      [email, hash, name],
    );
    res.json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
  } catch (e) {
    if (e.code === '23505') return bad(res, 'อีเมลนี้มีบัญชีแล้ว', 409);
    throw e;
  }
}));

api.post('/auth/login', rateLimit({ name: 'login', max: 20, windowMs: 15 * 60e3 }), wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const key = String(email || '').trim().toLowerCase();
  // ใส่รหัสผิด 5 ครั้งใน 15 นาทีจาก IP เดียว → ล็อกเฉพาะ IP นั้น (คนอื่นจงใจล็อกบัญชีเราไม่ได้)
  if (loginLocked(key, req.ip)) return bad(res, 'ใส่รหัสผิดหลายครั้ง รอ 15 นาทีแล้วลองใหม่', 429);
  const u = (await q(`SELECT * FROM users WHERE email=$1`, [key])).rows[0];
  if (!u || u.password_set === false || !(await bcrypt.compare(String(password || ''), u.password_hash))) {
    loginFailed(key, req.ip);
    return bad(res, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', 401);
  }
  loginOk(key, req.ip);
  res.json({ token: signToken(u), user: publicUser(u) });
}));

// รหัสเชื่อม Aseprite ใช้ที่นี่ไม่ได้ และไม่ออกโทเคนใหม่ (สิทธิ์อ่านจากฐานข้อมูลทุกครั้งอยู่แล้ว)
api.get('/me', requireAuth, wrap(async (req, res) => {
  const u = (await q(`SELECT * FROM users WHERE id=$1`, [req.user.id])).rows[0];
  if (!u) return bad(res, 'ไม่พบผู้ใช้', 404);
  res.json({ user: publicUser(u) });
}));

api.patch('/me', requireAuth, rateLimit({ name: 'patchme', max: 20, windowMs: 3600e3, by: 'user' }), wrap(async (req, res) => {
  const { display_name, promptpay_id, password } = req.body || {};
  let u = (await q(`SELECT * FROM users WHERE id=$1`, [req.user.id])).rows[0];
  const pp = promptpay_id ? String(promptpay_id).replace(/\D/g, '').slice(0, 15) : null;
  // เปลี่ยนเลขรับเงินต้องใส่รหัสผ่าน (โทเคนหลุดไปอย่างเดียวเปลี่ยนไม่ได้)
  if (pp && pp !== u.promptpay_id) {
    if (!/^(\d{10}|\d{13}|\d{15})$/.test(pp)) return bad(res, 'เลข PromptPay ต้องเป็นเบอร์โทร 10 หลัก หรือเลขบัตร 13 หลัก');
    if (u.password_set === false) return bad(res, 'ตั้งรหัสผ่านในหน้าตั้งค่าก่อนเปลี่ยนเลข PromptPay', 403);
    if (!(await bcrypt.compare(String(password || ''), u.password_hash))) return bad(res, 'ใส่รหัสผ่านให้ถูกต้องก่อนเปลี่ยนเลข PromptPay', 403);
  }
  const name = display_name != null ? String(display_name).trim().replace(/\s+/g, ' ').slice(0, 40) : null;
  if (name !== null && name !== u.display_name) {
    if (!name) return bad(res, 'ชื่อห้ามว่าง');
    if (await isProfane(name)) return bad(res, 'ชื่อนี้มีคำไม่สุภาพ');
    // เปลี่ยนชื่อได้ 30 วันครั้ง (ผู้ดูแลเปลี่ยนให้ได้เสมอผ่านฐานข้อมูล)
    if (u.name_changed_at && Date.now() - new Date(u.name_changed_at) < NAME_DAYS * 864e5) return bad(res, 'เปลี่ยนชื่อได้ 30 วันครั้ง', 409);
    u = (await q(`UPDATE users SET display_name=$2, name_changed_at=now() WHERE id=$1 RETURNING *`, [u.id, name])).rows[0];
  }
  if (pp && pp !== u.promptpay_id) u = (await q(`UPDATE users SET promptpay_id=$2 WHERE id=$1 RETURNING *`, [u.id, pp])).rows[0];
  res.json({ user: publicUser(u) });
}));

// ---------- ตั้งค่าบัญชี: รูปโปรไฟล์ / รหัสผ่าน ----------
api.post('/me/avatar', requireAuth, rateLimit({ name: 'avatar', max: 20, windowMs: 3600e3, by: 'user' }), wrap(async (req, res) => {
  const m = String(req.body?.image || '').match(/^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return bad(res, 'ไฟล์รูปไม่ถูกต้อง');
  const input = Buffer.from(m[2], 'base64');
  if (input.length > 1.5 * 1024 * 1024) return bad(res, 'รูปใหญ่เกินไป (สูงสุด 1.5 MB)');
  let png;
  try {
    // ย่อเป็น 128x128 แบบคมชัด (เหมาะกับพิกเซลอาร์ต) และตัดข้อมูลอื่นในไฟล์ทิ้ง
    png = await sharp(input, { animated: false, limitInputPixels: 4096 * 4096 })
      .resize(128, 128, { fit: 'cover', kernel: 'nearest' }).png().toBuffer();
  } catch { return bad(res, 'ไฟล์รูปไม่ถูกต้อง'); }
  const u = (await q(`UPDATE users SET avatar=$2, avatar_ver=avatar_ver+1 WHERE id=$1 RETURNING *`, [req.user.id, png])).rows[0];
  res.json({ user: publicUser(u) });
}));

api.delete('/me/avatar', requireAuth, wrap(async (req, res) => {
  const u = (await q(`UPDATE users SET avatar=NULL, avatar_ver=avatar_ver+1 WHERE id=$1 RETURNING *`, [req.user.id])).rows[0];
  res.json({ user: publicUser(u) });
}));

api.get('/avatars/:id.png', wrap(async (req, res) => {
  const u = (await q(`SELECT avatar FROM users WHERE id=$1`, [Number(req.params.id) || 0])).rows[0];
  if (!u?.avatar) return res.status(404).end();
  res.type('png').set('Cache-Control', 'public, max-age=31536000, immutable').send(u.avatar);
}));

api.post('/me/password', requireAuth, rateLimit({ name: 'passwd', max: 10, windowMs: 3600e3, by: 'user' }), wrap(async (req, res) => {
  const { current, next } = req.body || {};
  if (typeof next !== 'string' || next.length < 8) return bad(res, 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
  const u = (await q(`SELECT * FROM users WHERE id=$1`, [req.user.id])).rows[0];
  if (u.password_set === false) {
    // ตั้งรหัสผ่านครั้งแรก (บัญชีจาก Google): ต้องเพิ่งล็อกอินด้วย Google ภายใน 15 นาที แทนการใส่รหัสเดิม
    if (req.user.amr !== 'google' || !(Date.now() / 1000 - req.user.iat < 15 * 60)) return bad(res, 'เข้าสู่ระบบด้วย Google อีกครั้งก่อนตั้งรหัสผ่าน', 403);
  } else if (!(await bcrypt.compare(String(current || ''), u.password_hash))) return bad(res, 'รหัสผ่านปัจจุบันไม่ถูกต้อง', 400);
  // เพิ่มรุ่นโทเคน: ทุกเครื่องที่ล็อกอินไว้ต้องล็อกอินใหม่ ส่วนเครื่องนี้ได้โทเคนใหม่กลับไป
  const nu = (await q(`UPDATE users SET password_hash=$2, password_set=true, token_ver=token_ver+1 WHERE id=$1 RETURNING *`, [u.id, await bcrypt.hash(next, 10)])).rows[0];
  res.json({ ok: true, token: signToken(nu), user: publicUser(nu) });
}));

// ---------- รหัสเชื่อม Aseprite ----------
api.post('/me/ase-token', requireAuth, rateLimit({ name: 'asetok', max: 10, windowMs: 3600e3, by: 'user' }), wrap(async (req, res) => {
  const token = 'dp_' + crypto.randomBytes(24).toString('base64url');
  await q(`INSERT INTO ase_tokens (user_id, token_hash) VALUES ($1,$2)`, [req.user.id, hashAseToken(token)]);
  res.json({ token }); // แสดงครั้งเดียว ระบบเก็บแค่ค่า hash
}));
api.get('/me/ase-token', requireAuth, wrap(async (req, res) => {
  const { rows } = await q(`SELECT COUNT(*)::int AS n, MAX(last_used) AS last_used FROM ase_tokens WHERE user_id=$1`, [req.user.id]);
  res.json(rows[0]);
}));
api.delete('/me/ase-token', requireAuth, wrap(async (req, res) => {
  await q(`DELETE FROM ase_tokens WHERE user_id=$1`, [req.user.id]);
  res.json({ ok: true });
}));
// บัญชี + พิกเซลของฉันบนแคนวาสวันนี้ (สคริปต์ Aseprite ใช้แสดงก่อนส่ง) ตอบเป็นข้อความ: วันที่, ชื่อ, สิทธิ์, พิกเซลของฉัน, เพดาน
// ไม่มีโควตาแล้ว: บรรทัดที่ 5 ส่งขนาดแคนวาส (65,536) ไว้ให้สคริปต์รุ่นเก่าที่ยังอ่านค่านี้ ไม่ขึ้นเตือนผิดๆ
api.get('/aseprite/me', allowAse, requireAuth, wrap(async (req, res) => {
  const day = await currentDay();
  const u = (await q(`SELECT display_name, role FROM users WHERE id=$1`, [req.user.id])).rows[0];
  const used = (await q(`SELECT COUNT(*)::int AS n FROM pixels WHERE day=$1 AND painter_id=$2`, [day, req.user.id])).rows[0].n;
  res.type('text/plain; charset=utf-8').send([day, u.display_name, u.role, used, 256 * 256].join('\n') + '\n');
}));

// ---------- แคนวาส ----------
async function canvasPayload(day, withPixels) {
  const cv = (await q(`SELECT * FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cv) return null;
  const out = {
    day: cv.day, number: dayNumber(cv.day), theme: cv.theme, theme_en: cv.theme_en, palette: cv.palette, bg: bgIndex(cv.palette), status: cv.status,
    // วันที่เริ่มวาด (เวลาไทย) และวันที่จบแคนวาส
    started_on: bkkDate(cv.started_at ? new Date(cv.started_at).getTime() : dayStartMs(cv.day)),
    finished_on: cv.locked_at ? bkkDate(new Date(cv.locked_at).getTime()) : null,
    // ไม่มีเวลาปิด: แคนวาสวาดต่อได้หลายวันจนผู้ดูแลกดจบ (ends_at มีเฉพาะเมื่อเปิด AUTO_CLOSE)
    ends_at: config.autoClose ? new Date(dayStartMs(addDays(cv.day, 1))).toISOString() : null,
    // price_satang = ราคาที่จ่ายตอนนี้, regular = ราคาปกติ, launch = ราคาเปิดตัวถึงเวลา launch_ends_at
    price_satang: priceNow(cv), regular_price_satang: cv.price_satang, launch_price_satang: cv.launch_price_satang, launch_hours: config.launchHours,
    commercial_price_satang: commercialPrice(cv),
    // ราคาดอลลาร์สำหรับเว็บภาษาอังกฤษ (เซ็นต์) จ่ายเป็นดอลลาร์ได้ผ่าน PayPal
    price_usd_cents: usdCents(priceNow(cv)), regular_usd_cents: usdCents(cv.price_satang), commercial_usd_cents: usdCents(commercialPrice(cv)),
    launch_ends_at: launchEndsMs(cv) > Date.now() ? new Date(launchEndsMs(cv)).toISOString() : null,
    sale_ends_at: cv.sale_ends_at, pixel_count: cv.pixel_count,
    preview_url: cv.preview_key ? `${config.publicUrl}/api/canvases/${cv.day}/preview.png?v=wm3` : null,
    // จานสีจาก Lospec: ชื่อจานสี คนสร้าง และลิงก์ (ไม่มี = ระบบสุ่มเอง)
    palette_src: cv.palette_slug ? { name: cv.palette_name, author: cv.palette_author, url: lospecUrl(cv.palette_slug) } : null,
    has_replay: (await q(`SELECT EXISTS (SELECT 1 FROM pixel_saves WHERE day=$1) AS e`, [day])).rows[0].e,
  };
  if (withPixels) {
    const { rows } = await q(
      `SELECT p.x,p.y,p.color,p.painter_id FROM pixels p WHERE p.day=$1`, [day]);
    // ส่งแบบย่อ: ตำแหน่ง*16+สี และรหัสนักวาด เพื่อลดขนาดข้อมูล
    out.pixels = rows.map(r => [(r.y * 256 + r.x) * 16 + r.color, r.painter_id]);
    // เลเยอร์ของแขก (คนนอกทีม) แยกจากแคนวาสหลัก
    const gs = (await q(`SELECT x,y,color,user_id FROM guest_pixels WHERE day=$1`, [day])).rows;
    out.guest = gs.map(r => [(r.y * 256 + r.x) * 16 + r.color, r.user_id]);
    const ids = [...new Set([...rows.map(r => r.painter_id), ...gs.map(r => r.user_id)])];
    const us = ids.length ? (await q(`SELECT id, display_name, avatar_ver, avatar IS NOT NULL AS has FROM users WHERE id = ANY($1)`, [ids])).rows : [];
    out.painters = Object.fromEntries(us.map(u => [u.id, u.display_name]));
    out.avatars = Object.fromEntries(us.filter(u => u.has).map(u => [u.id, u.avatar_ver]));
  }
  return out;
}

// หน้าเว็บถามทุก 5 วินาที: ถ้าแคนวาสไม่เปลี่ยน ตอบ 304 โดยไม่โหลดพิกเซลทั้งแผ่น
api.get('/canvas/today', rateLimit({ name: 'today', max: 600, windowMs: 60e3 }), wrap(async (req, res) => {
  const day = await currentDay();
  const cv = (await q(`SELECT rev, status FROM canvases WHERE day=$1`, [day])).rows[0];
  const etag = `"${day}-${cv.rev}-${cv.status}"`;
  res.set({ ETag: etag, 'Cache-Control': 'no-cache' });
  if (req.get('If-None-Match') === etag) return res.status(304).end();
  res.json(await canvasPayload(day, true));
}));

// วาด/ลบพิกเซล (เฉพาะนักวาด) — สิทธิ์ตรวจที่เซิร์ฟเวอร์
// ตรวจข้อมูลพิกเซลที่ส่งมา (ใช้ทั้งแคนวาสหลักและเลเยอร์แขก) คืน { set, erase, day } หรือ { error, status }
async function readPixelBody(req) {
  const set = Array.isArray(req.body?.set) ? req.body.set : [];
  const erase = Array.isArray(req.body?.erase) ? req.body.erase : [];
  if (set.length + erase.length > 20000) return { error: 'ส่งพิกเซลมากเกินไปในครั้งเดียว' };
  const okXY = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 256 && y < 256;
  for (const p of set) if (!Array.isArray(p) || !okXY(p[0], p[1]) || !Number.isInteger(p[2]) || p[2] < 0 || p[2] > 15) return { error: 'ข้อมูลพิกเซลไม่ถูกต้อง' };
  for (const p of erase) if (!Array.isArray(p) || !okXY(p[0], p[1])) return { error: 'ข้อมูลพิกเซลไม่ถูกต้อง' };
  const day = await currentDay();
  // ถ้าส่งวันที่มาด้วย (เช่น จากสคริปต์ Aseprite) ต้องเป็นวันนี้ เพราะสีอ้างอิงจานสีของวันนั้น
  if (req.body?.day !== undefined && req.body.day !== day) return { error: 'จานสีไม่ตรงกับแคนวาสวันนี้ โหลดจานสีของวันนี้ใหม่ก่อนส่ง', status: 409 };
  return { set, erase, day };
}

// เลเยอร์ของแขก: ใครล็อกอินก็วาดเล่นได้ (ทับกันได้ ลบได้เฉพาะของตัวเอง) ไม่นับในภาพที่ขาย
api.post('/canvas/today/guest-pixels', requireAuth, rateLimit({ name: 'guest', max: 60, windowMs: 60e3, by: 'user' }), wrap(async (req, res) => {
  const b = await readPixelBody(req);
  if (b.error) return bad(res, b.error, b.status);
  const { set, erase, day } = b;
  const result = await tx(async c => {
    const cv = (await c.query(`SELECT status, palette FROM canvases WHERE day=$1 FOR UPDATE`, [day])).rows[0];
    if (cv.status !== 'open') return { error: 'แคนวาสวันนี้ปิดแล้ว' };
    if (set.some(p => p[2] >= cv.palette.length)) return { error: `วันนี้มีสี 0–${cv.palette.length - 1} เท่านั้น` };
    if (erase.length)
      await c.query(
        `DELETE FROM guest_pixels g USING unnest($2::smallint[], $3::smallint[]) AS t(x,y)
          WHERE g.day=$1 AND g.x=t.x AND g.y=t.y AND g.user_id=$4`,
        [day, erase.map(p => p[0]), erase.map(p => p[1]), req.user.id]);
    const uniq = new Map(set.map(([x, y, col]) => [y * 256 + x, col]));
    if (uniq.size) {
      const xs = [], ys = [], cs = [];
      for (const [i, col] of uniq) { xs.push(i % 256); ys.push(i >> 8); cs.push(col); }
      await c.query(
        `INSERT INTO guest_pixels (day,x,y,color,user_id)
         SELECT $1, t.x, t.y, t.c, $5 FROM unnest($2::smallint[], $3::smallint[], $4::smallint[]) AS t(x,y,c)
         ON CONFLICT (day,x,y) DO UPDATE SET color=EXCLUDED.color, user_id=EXCLUDED.user_id, updated_at=now()`,
        [day, xs, ys, cs, req.user.id]);
    }
    const used = (await c.query(`SELECT COUNT(*)::int AS n FROM guest_pixels WHERE day=$1 AND user_id=$2`, [day, req.user.id])).rows[0].n;
    await c.query(`UPDATE canvases SET rev=rev+1 WHERE day=$1`, [day]);
    return { used };
  });
  if (result.error) return bad(res, result.error, 409);
  res.json({ used: result.used });
}));

api.post('/canvas/today/pixels', allowAse, requireAuth, requireRole('painter', 'admin'), rateLimit({ name: 'paint', max: 60, windowMs: 60e3, by: 'user' }), wrap(async (req, res) => {
  const b = await readPixelBody(req);
  if (b.error) return bad(res, b.error, b.status);
  const { set, erase, day } = b;
  const result = await tx(async c => {
    const cv = (await c.query(`SELECT status, palette FROM canvases WHERE day=$1 FOR UPDATE`, [day])).rows[0];
    if (cv.status !== 'open') return { error: 'แคนวาสวันนี้ปิดแล้ว' };
    if (set.some(p => p[2] >= cv.palette.length)) return { error: `วันนี้มีสี 0–${cv.palette.length - 1} เท่านั้น` };
    // ลบได้เฉพาะพิกเซลของตัวเอง (ส่งเป็นชุดเดียว เร็วกว่าทีละช่อง)
    const ops = []; // สำหรับเล่นย้อน: เก็บเฉพาะที่เปลี่ยนจริง ตามลำดับ
    if (erase.length) {
      const del = await c.query(
        `DELETE FROM pixels p USING unnest($2::smallint[], $3::smallint[]) AS t(x,y)
          WHERE p.day=$1 AND p.x=t.x AND p.y=t.y AND p.painter_id=$4 RETURNING p.x, p.y`,
        [day, erase.map(p => p[0]), erase.map(p => p[1]), req.user.id]);
      for (const r of del.rows) ops.push([r.x, r.y, ERASE]);
    }
    // ตำแหน่งซ้ำในชุดเดียวกัน ให้ใช้สีหลังสุด
    const uniq = new Map(set.map(([x, y, col]) => [y * 256 + x, col]));
    if (uniq.size) {
      const xs = [], ys = [], cs = [];
      for (const [i, col] of uniq) { xs.push(i % 256); ys.push(i >> 8); cs.push(col); }
      await c.query(
        `INSERT INTO pixels (day,x,y,color,painter_id)
         SELECT $1, t.x, t.y, t.c, $5 FROM unnest($2::smallint[], $3::smallint[], $4::smallint[]) AS t(x,y,c)
         ON CONFLICT (day,x,y) DO UPDATE SET color=EXCLUDED.color, painter_id=EXCLUDED.painter_id, updated_at=now()`,
        [day, xs, ys, cs, req.user.id]);
      for (let k = 0; k < xs.length; k++) ops.push([xs[k], ys[k], cs[k]]);
    }
    await recordSave(c, day, req.user.id, ops);
    // ไม่จำกัดจำนวนพิกเซลต่อวัน แต่ยังนับว่าแต่ละคนมีพิกเซลบนแคนวาสเท่าไหร่ (ตัวเลขเดียวกับที่ใช้แบ่งรายได้ตอนปิดวัน)
    const used = (await c.query(`SELECT COUNT(*)::int AS n FROM pixels WHERE day=$1 AND painter_id=$2`, [day, req.user.id])).rows[0].n;
    await c.query(`UPDATE canvases SET rev=rev+1 WHERE day=$1`, [day]);
    return { used };
  });
  if (result.error) return bad(res, result.error, 409);
  res.json({ used: result.used });
}));

// แกลเลอรี/ร้านค้า: ภาพที่ปิดแล้ว
api.get('/canvases', wrap(async (req, res) => {
  const { rows } = await q(`SELECT day FROM canvases WHERE status<>'open' AND day >= $1 ORDER BY day DESC LIMIT 60`, [START_DAY]);
  const list = [];
  for (const r of rows) {
    const p = await canvasPayload(r.day, false);
    p.sold = (await q(`SELECT COUNT(*)::int AS n FROM orders WHERE day=$1 AND status='paid' AND NOT test_mode`, [r.day])).rows[0].n;
    p.contributors = (await q(
      `SELECT u.id, u.display_name, c.pixel_count, CASE WHEN u.avatar IS NULL THEN 0 ELSE u.avatar_ver END AS avatar_ver
         FROM contributions c JOIN users u ON u.id=c.painter_id WHERE c.day=$1 ORDER BY c.pixel_count DESC`, [r.day])).rows;
    list.push(p);
  }
  res.json(list);
}));

api.get('/canvases/:day/preview.png', wrap(async (req, res) => {
  if (!isDay(req.params.day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const buf = await canvasImage(req.params.day, 'preview');
  if (!buf) return bad(res, 'ยังไม่มีภาพ', 404);
  res.type('png').set('Cache-Control', 'public, max-age=86400').send(buf);
}));

// ภาพเล็กไม่มีลายน้ำสำหรับภาพจำลองสินค้า (ภาพเต็ม 256 พิกเซล) เฉพาะแคนวาสที่จบแล้ว
const mockCache = new Map();
api.get('/canvases/:day/mock.png', wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const cv = (await q(`SELECT palette, status, rev FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cv || cv.status === 'open') return bad(res, 'ยังไม่มีภาพ', 404);
  const ck = `${day}:${cv.rev}`;
  let buf = mockCache.get(ck);
  if (!buf) {
    const px = (await q(`SELECT x,y,color FROM pixels WHERE day=$1`, [day])).rows;
    buf = await renderMock(px, cv.palette);
    if (mockCache.size > 50) mockCache.clear();
    mockCache.set(ck, buf);
  }
  res.type('png').set('Cache-Control', 'public, max-age=86400').send(buf);
}));

// ---------- เล่นย้อนการวาด ----------
// วันที่ยังวาดอยู่: ทุกคนดูแบบละเอียดได้ (แคนวาสเปิดให้ทุกคนเห็นอยู่แล้ว)
// วันที่ปิดแล้ว: ละเอียดเฉพาะคนที่ซื้อภาพนั้นและผู้ดูแล คนอื่นได้แบบหยาบ 64×64 (ไม่เปิดเผยภาพที่ขาย)
// ไม่บอกว่าใครวาดอะไร (เหมือนหน้าร้านที่บอกแค่รายชื่อและจำนวนพิกเซล)
api.get('/canvases/:day/replay', optionalAuth, rateLimit({ name: 'replay', max: 30, windowMs: 60e3 }), wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const cv = (await q(`SELECT status, palette FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cv) return bad(res, 'ไม่มีแคนวาสของวันนั้น', 404);
  let full = cv.status === 'open' || req.user?.role === 'admin';
  if (!full && req.user) full = (await q(
    `SELECT 1 FROM orders WHERE day=$1 AND buyer_id=$2 AND status='paid' AND refunded_satang < amount_satang LIMIT 1`, [day, req.user.id])).rowCount > 0;
  const data = await replayData(day); // ย่อและเก็บไว้แล้ว คำนวณใหม่เฉพาะเมื่อมีการบันทึกเพิ่ม
  const ops = full ? data.full : data.coarse;
  if (!ops.length) return bad(res, 'วันนี้ไม่มีประวัติการวาดให้เล่นย้อน', 404);
  res.set('Cache-Control', 'private, no-store').json({
    day, palette: cv.palette, bg: bgIndex(cv.palette), mode: full ? 'full' : 'coarse', size: full ? 256 : 64, count: ops.length / 3, ops: ops.toString('base64'),
  });
}));

// ---------- สคริปต์ Aseprite ----------
// ข้อมูลของวันเป็นข้อความธรรมดา (สคริปต์ Lua อ่านง่าย): วันที่, เลข DAY, ธีม, สี 8 บรรทัด
api.get('/aseprite/day', wrap(async (req, res) => {
  let day = await currentDay();
  if (req.query.n !== undefined) {
    const n = Number(req.query.n);
    if (!Number.isInteger(n) || n < 1 || n > 100000) return bad(res, 'วันที่ไม่ถูกต้อง');
    day = addDays(START_DAY, n - 1);
  } else if (req.query.date !== undefined) {
    if (!isDay(String(req.query.date))) return bad(res, 'วันที่ไม่ถูกต้อง');
    day = String(req.query.date);
  }
  if (day < START_DAY) return bad(res, 'วันที่ไม่ถูกต้อง');
  if (day > addDays(dayKey(), 1)) return bad(res, 'ยังไม่ถึงวันนั้น', 404);
  // สร้างแคนวาสให้เฉพาะวันนี้/พรุ่งนี้ วันที่ผ่านไปแล้วอ่านอย่างเดียว
  if (mayCreate(day)) await ensureCanvas(day);
  const cv = (await q(`SELECT * FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cv) return bad(res, 'ไม่มีแคนวาสของวันนั้น', 404);
  res.type('text/plain; charset=utf-8').send([cv.day, dayNumber(cv.day), cv.theme_en ? `${cv.theme} / ${cv.theme_en}` : cv.theme, ...cv.palette].join('\n') + '\n');
}));

// ส่งออกจานสีของวัน (ไม่ต้องล็อกอิน) ไปใช้ในโปรแกรมอื่น
// .hex = แบบ Lospec บรรทัดละสี, .gpl = GIMP/Aseprite/Krita, .png = แถบสี N×1 (ขยายได้ด้วย ?scale=)
// เฉพาะวันนี้และวันที่ผ่านมา (จานสีของพรุ่งนี้ผู้ดูแลยังสุ่มใหม่ได้)
api.get('/canvases/:day/palette.:ext', rateLimit({ name: 'palette', max: 60, windowMs: 60e3 }), wrap(async (req, res) => {
  const { day, ext } = req.params;
  if (!isDay(day) || !['hex', 'gpl', 'png'].includes(ext)) return bad(res, 'ไม่พบไฟล์', 404);
  if (day < START_DAY || day > (config.autoClose ? dayKey() : await currentDay())) return bad(res, 'ไม่มีแคนวาสของวันนั้น', 404);
  const cv = (await q(`SELECT day, theme, theme_en, palette FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cv) return bad(res, 'ไม่มีแคนวาสของวันนั้น', 404);
  const n = dayNumber(cv.day), name = `dailypaint-day-${n}`;
  const rgb = cv.palette.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  res.set('Cache-Control', 'public, max-age=300').attachment(`${name}.${ext}`);
  if (ext === 'hex') return res.type('text/plain; charset=utf-8').send(cv.palette.map(h => h.slice(1).toLowerCase()).join('\n') + '\n');
  if (ext === 'gpl') {
    // ชื่อธีมใช้แค่ตัวอักษรที่ไม่ทำให้ไฟล์เสีย (ไม่มีขึ้นบรรทัดใหม่)
    const title = `Daily Paint DAY ${n}${cv.theme_en ? ' - ' + cv.theme_en.replace(/[\r\n]/g, ' ') : ''}`;
    const lines = ['GIMP Palette', `Name: ${title}`, `Columns: ${rgb.length}`, '#',
      ...rgb.map(([r, g, b], i) => `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${cv.palette[i].toLowerCase()}`)];
    return res.type('text/plain; charset=utf-8').send(lines.join('\n') + '\n');
  }
  const scale = Math.min(64, Math.max(1, Math.floor(Number(req.query.scale)) || 1));
  const raw = Buffer.alloc(rgb.length * 3);
  rgb.forEach(([r, g, b], i) => raw.set([r, g, b], i * 3));
  const png = await sharp(raw, { raw: { width: rgb.length, height: 1, channels: 3 } })
    .resize(rgb.length * scale, scale, { kernel: 'nearest' }).png().toBuffer();
  res.type('png').send(png);
}));

// ภาพแคนวาสที่กำลังวาด 1:1 พื้นโปร่งใส (เฉพาะแคนวาสที่ยังเปิดอยู่ วันที่ปิดแล้วเป็นภาพที่ขาย ต้องซื้อ)
api.get('/canvases/:day/live.png', rateLimit({ name: 'live', max: 60, windowMs: 60e3 }), wrap(async (req, res) => {
  if (!isDay(req.params.day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const cv = (await q(`SELECT palette, status FROM canvases WHERE day=$1`, [req.params.day])).rows[0];
  if (!cv || cv.status !== 'open') return bad(res, 'ยังไม่มีภาพ', 404);
  const px = (await q(`SELECT x,y,color FROM pixels WHERE day=$1`, [req.params.day])).rows;
  res.type('png').set('Cache-Control', 'no-store').send(await renderLive(px, cv.palette));
}));

// อ่านไฟล์ภาพ ถ้าหาย (เช่น ดิสก์ของโฮสต์ถูกล้างตอน deploy ใหม่) ให้สร้างใหม่จากพิกเซลในฐานข้อมูล
async function canvasImage(day, kind) {
  const cv = (await q(`SELECT palette, image_key, preview_key, status FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cv || cv.status === 'open') return null;
  const key = kind === 'full' ? cv.image_key : cv.preview_key;
  // ภาพตัวอย่างแบบเก่า (ไม่มีลายน้ำ) ให้สร้างใหม่
  const usable = key && (kind === 'full' || key === previewKey(day));
  if (usable) { try { return await storage.get(key); } catch {} }
  const px = (await q(`SELECT x,y,color FROM pixels WHERE day=$1`, [day])).rows;
  const buf = kind === 'full' ? await renderCanvas(px, cv.palette, 2048) : await renderPreview(px, cv.palette, 512);
  const k = await storage.put(kind === 'full' ? `canvases/${day}/full.png` : previewKey(day), buf);
  await q(`UPDATE canvases SET ${kind === 'full' ? 'image_key' : 'preview_key'}=$2 WHERE day=$1`, [day, k]);
  return buf;
}

// ---------- ร้านค้า ----------
// ช่องทางจ่ายที่เปิดอยู่ (ตามค่าที่ตั้งไว้บนเซิร์ฟเวอร์) หน้าเว็บใช้ซ่อน/แสดงตัวเลือก
// แต่ละช่องทางใช้ผู้ให้บริการไหน: ตามที่ตั้งใน CARD_PROVIDER / PROMPTPAY_PROVIDER ถ้าตัวนั้นพร้อม ไม่อย่างนั้นใช้ตัวที่พร้อม
// (ถ้ามีทั้ง Omise และ Stripe หน้าเว็บจะแสดงบัตรและ PromptPay อย่างละปุ่มเดียว ไม่ซ้ำ)
const pick = (pref, avail, order) => (avail[pref] ? pref : order.find(g => avail[g]) || null);
// คีย์โหมดทดสอบ: จ่ายแล้วไม่มีเงินจริงเข้า → ซ่อนจากผู้ซื้อทั่วไป ให้เห็นเฉพาะผู้ดูแล (ไว้ลองระบบ)
// พอเปลี่ยนเป็นคีย์ live ก็แสดงให้ทุกคนเอง
export const testMode = {
  omise: () => config.omiseSecretKey.startsWith('skey_test_') || config.omisePublicKey.startsWith('pkey_test_'),
  stripe: () => config.stripeSecretKey.startsWith('sk_test_') || config.stripePublishableKey.startsWith('pk_test_'),
  paypal: () => config.paypalMode !== 'live',
};
export function gateways(isAdmin = false) {
  const ok = (enabled, g) => enabled && (isAdmin || !testMode[g]());
  const stripe = ok(stripeEnabled(), 'stripe');
  return {
    card: pick(config.cardProvider, { stripe, omise: ok(!!(config.omiseSecretKey && config.omisePublicKey), 'omise') }, ['stripe', 'omise']),
    promptpay: pick(config.promptpayProvider, { omise: ok(!!config.omiseSecretKey, 'omise'), stripe }, ['omise', 'stripe']),
    paypal: ok(paypalEnabled(), 'paypal') ? 'paypal' : null,
  };
}
const isAdminReq = req => req.user?.role === 'admin';
const methods = (isAdmin = false) => { const g = gateways(isAdmin); return { promptpay: !!g.promptpay, card: !!g.card, paypal: !!g.paypal }; };
api.get('/payments/config', optionalAuth, (req, res) => {
  const admin = isAdminReq(req), g = gateways(admin);
  res.set('Cache-Control', 'no-store').json({
    ...methods(admin), card_gateway: g.card, promptpay_gateway: g.promptpay, omise_public_key: g.card === 'omise' ? config.omisePublicKey : null,
    // ผู้ดูแลเห็นว่าช่องไหนยังเป็นโหมดทดสอบ
    test: admin ? { card: !!g.card && testMode[g.card](), promptpay: !!g.promptpay && testMode[g.promptpay](), paypal: !!g.paypal && testMode.paypal() } : undefined,
  });
});

// ลิงก์ 3-D Secure ต้องเป็น https บนโดเมนของ Omise เท่านั้น (กันพาผู้ซื้อไปที่อื่น)
const okAuthorizeUri = u => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'omise.co' || x.hostname.endsWith('.omise.co')); } catch { return false; } };

api.post('/canvases/:day/buy', requireAuth, rateLimit({ name: 'buy', max: 10, windowMs: 10 * 60e3, by: 'user' }), wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const method = req.body?.method === undefined ? 'promptpay' : String(req.body.method);
  if (!['promptpay', 'card', 'paypal'].includes(method) || !methods(isAdminReq(req))[method]) return bad(res, 'ช่องทางจ่ายนี้ยังไม่เปิดใช้');
  const gateway = gateways(isAdminReq(req))[method];
  const token = method === 'card' && gateway === 'omise' ? String(req.body?.token || '') : null;
  if (token !== null && !/^tokn_[A-Za-z0-9_]+$/.test(token)) return bad(res, 'ข้อมูลบัตรไม่ถูกต้อง');
  const licence = req.body?.licence === undefined ? 'personal' : String(req.body.licence);
  if (!LICENCES.includes(licence)) return bad(res, 'เลือกสิทธิ์การใช้ภาพไม่ถูกต้อง');
  const cv = (await q(`SELECT * FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!saleOpen(cv)) return bad(res, 'ภาพนี้ไม่ได้เปิดขายแล้ว', 409);
  // ราคามาจากฐานข้อมูลเสมอ ไม่รับจากหน้าเว็บ
  const amount = licence === 'commercial' ? commercialPrice(cv) : priceNow(cv);
  // ดอลลาร์ได้ทาง PayPal และบัตรผ่าน Stripe (บัตรผ่าน Omise และพร้อมเพย์เก็บเป็นบาท)
  const usdOk = method === 'paypal' || (method === 'card' && gateway === 'stripe');
  const currency = req.body?.currency === 'USD' && usdOk ? 'USD' : 'THB';
  const minor = currency === 'USD' ? usdCents(amount) : null;
  const order = (await q(
    `INSERT INTO orders (day, buyer_id, amount_satang, provider, gateway, test_mode, licence, currency, amount_minor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [day, req.user.id, amount, method, gateway, !!testMode[gateway]?.(), licence, currency, minor])).rows[0];
  const failed = async (e, msg = 'สร้างรายการชำระเงินไม่สำเร็จ ลองใหม่อีกครั้ง') => {
    await q(`UPDATE orders SET status='failed' WHERE id=$1`, [order.id]);
    console.error(e?.omise || e?.paypal || e);
    return bad(res, msg, 502);
  };

  // Stripe (บัตร หรือ PromptPay): พาผู้ซื้อไปหน้าจ่ายของ Stripe
  if (gateway === 'stripe') {
    let s;
    try { s = await createStripeSession(order, method, config.publicUrl); } catch (e) { return failed(e); }
    await q(`UPDATE orders SET stripe_session_id=$2 WHERE id=$1`, [order.id, s.sessionId]);
    return res.json({ order_id: order.id, amount_satang: order.amount_satang, currency: order.currency, amount_minor: order.amount_minor, checkout_url: s.url });
  }

  if (method === 'paypal') {
    let pp;
    try { pp = await createPaypalOrder(order, config.publicUrl); } catch (e) { return failed(e); }
    await q(`UPDATE orders SET paypal_order_id=$2 WHERE id=$1`, [order.id, pp.paypalOrderId]);
    return res.json({ order_id: order.id, amount_satang: order.amount_satang, currency: order.currency, amount_minor: order.amount_minor, approve_url: pp.approveUrl });
  }

  if (method === 'card') {
    let charge;
    try {
      charge = await createCardCharge({ amountSatang: order.amount_satang, orderId: order.id, day, token,
        returnUri: `${config.publicUrl}/api/payments/omise/return?order=${order.id}` });
    } catch (e) { return failed(e, 'ตัดบัตรไม่สำเร็จ ตรวจข้อมูลบัตรแล้วลองใหม่'); }
    await q(`UPDATE orders SET omise_charge_id=$2 WHERE id=$1`, [order.id, charge.id]);
    const o = (await applyCharge(charge)) || order;
    if (o.status === 'paid') return res.json({ order_id: order.id, status: 'paid', edition_no: o.edition_no });
    if (o.status === 'failed' || charge.status === 'failed') return bad(res, 'บัตรถูกปฏิเสธ ลองบัตรอื่นหรือช่องทางอื่น', 402);
    if (charge.authorize_uri && okAuthorizeUri(charge.authorize_uri)) return res.json({ order_id: order.id, status: 'pending', authorize_uri: charge.authorize_uri });
    return res.json({ order_id: order.id, status: o.status });
  }

  let charge;
  try {
    charge = await createPromptPayCharge({ amountSatang: order.amount_satang, orderId: order.id, day });
  } catch (e) { return failed(e); }
  await q(`UPDATE orders SET omise_charge_id=$2 WHERE id=$1`, [order.id, charge.id]);
  res.json({
    order_id: order.id,
    amount_satang: order.amount_satang,
    qr_image: charge.source?.scannable_code?.image?.download_uri || null,
    expires_at: charge.expires_at || null,
  });
}));

// ผู้ซื้อกลับมาจาก 3-D Secure / PayPal: เช็กสถานะกับผู้ให้บริการโดยตรง แล้วพากลับหน้าเว็บ
// (ไม่ต้องล็อกอิน เพราะไม่ได้เชื่อข้อมูลจากที่อยู่ และไม่บอกอะไรนอกจากเลขออเดอร์ที่ผู้ซื้อมีอยู่แล้ว)
const isUuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
api.get('/payments/omise/return', rateLimit({ name: 'payret', max: 30, windowMs: 60e3 }), wrap(async (req, res) => {
  const id = String(req.query.order || '');
  if (!isUuid(id)) return res.redirect(302, '/#shop');
  const o = (await q(`SELECT omise_charge_id FROM orders WHERE id=$1 AND provider='card' AND gateway IS DISTINCT FROM 'stripe'`, [id])).rows[0];
  if (o?.omise_charge_id) { try { await applyCharge(await retrieveCharge(o.omise_charge_id)); } catch (e) { console.error(e.omise || e); } }
  res.redirect(302, `/#paid=${id}`);
}));
api.get('/payments/stripe/return', rateLimit({ name: 'payret', max: 30, windowMs: 60e3 }), wrap(async (req, res) => {
  const id = String(req.query.order || '');
  if (!isUuid(id)) return res.redirect(302, '/#shop');
  const o = (await q(`SELECT stripe_session_id FROM orders WHERE id=$1 AND gateway='stripe'`, [id])).rows[0];
  if (!o) return res.redirect(302, '/#shop');
  if (req.query.cancel) {
    await q(`UPDATE orders SET status='failed' WHERE id=$1 AND status='pending'`, [id]);
    return res.redirect(302, `/#paid=${id}`);
  }
  // Stripe ใส่เลข session มาใน session_id: ต้องตรงกับที่เราเก็บไว้
  if (String(req.query.session_id || '') === o.stripe_session_id) {
    try { await syncStripeOrder(id); } catch (e) { console.error('[stripe]', e.stripe?.code || e.message); }
  }
  res.redirect(302, `/#paid=${id}`);
}));
api.get('/payments/paypal/return', rateLimit({ name: 'payret', max: 30, windowMs: 60e3 }), wrap(async (req, res) => {
  const id = String(req.query.order || '');
  if (!isUuid(id)) return res.redirect(302, '/#shop');
  const o = (await q(`SELECT paypal_order_id FROM orders WHERE id=$1 AND provider='paypal'`, [id])).rows[0];
  if (!o) return res.redirect(302, '/#shop');
  if (req.query.cancel) {
    await q(`UPDATE orders SET status='failed' WHERE id=$1 AND status='pending'`, [id]);
    return res.redirect(302, `/#paid=${id}`);
  }
  // PayPal ส่งเลขออเดอร์ของเขามาใน token: ต้องตรงกับที่เราเก็บไว้
  if (String(req.query.token || '') === o.paypal_order_id) {
    try { await syncPaypalOrder(id); } catch (e) { console.error('[paypal]', e.paypal || e.message); }
  }
  res.redirect(302, `/#paid=${id}`);
}));

// หน้าเว็บถามสถานะเป็นระยะ; ถ้ายังรอจ่าย จะเช็กกับ Omise โดยตรงด้วย (กันกรณี webhook ไม่มา)
api.get('/orders/:id', requireAuth, rateLimit({ name: 'order', max: 60, windowMs: 60e3, by: 'user' }), wrap(async (req, res) => {
  let o = (await q(`SELECT * FROM orders WHERE id::text=$1 AND buyer_id=$2`, [req.params.id, req.user.id])).rows[0];
  if (!o) return bad(res, 'ไม่พบคำสั่งซื้อ', 404);
  // เช็กกับ Omise ไม่เกิน 1 ครั้งต่อ 10 วินาทีต่อออเดอร์ (จองช่วงเวลาไว้ก่อน กันคำขอพร้อมกันยิงซ้ำ)
  const claim = o.status === 'pending' && (o.omise_charge_id || o.paypal_order_id || o.stripe_session_id) && Date.now() - new Date(o.created_at) > 5000
    && (await q(`UPDATE orders SET checked_at=now() WHERE id=$1 AND (checked_at IS NULL OR checked_at < now() - interval '10 seconds') RETURNING id`, [o.id])).rowCount;
  if (claim) {
    try {
      o = (o.gateway === 'stripe' ? await syncStripeOrder(o.id)
        : o.provider === 'paypal' ? await syncPaypalOrder(o.id)
        : await applyCharge(await retrieveCharge(o.omise_charge_id))) || o;
    } catch (e) { console.error(e.omise || e.paypal || e); }
  }
  res.json({ id: o.id, day: o.day, status: o.status, edition_no: o.edition_no, test_mode: o.test_mode });
}));

api.get('/me/library', requireAuth, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT o.id, o.day, o.edition_no, o.paid_at, o.licence, u.display_name AS buyer_name, c.theme, c.theme_en,
            o.test_mode, (SELECT COUNT(*)::int FROM orders o2 WHERE o2.day=o.day AND o2.status='paid' AND NOT o2.test_mode) AS edition_total,
            EXISTS (SELECT 1 FROM pixel_saves s WHERE s.day=o.day) AS has_replay
       FROM orders o JOIN canvases c ON c.day=o.day JOIN users u ON u.id=o.buyer_id
      WHERE o.buyer_id=$1 AND o.status='paid' AND o.refunded_satang < o.amount_satang ORDER BY o.paid_at DESC`, [req.user.id]);
  res.json(rows.map(r => ({
    ...r, number: dayNumber(r.day),
    preview_url: `${config.publicUrl}/api/canvases/${r.day}/preview.png?v=wm3`,
    download_url: `${config.publicUrl}/api/download?token=${signDownload(r.id)}`,
    licence_url: `${config.publicUrl}/api/licence?token=${signDownload(r.id, 60 * 24 * 30)}`,
  })));
}));

// ใบอนุญาตใช้ภาพ (หน้าเว็บพิมพ์ได้): ชื่อผู้ซื้อ เลขออเดอร์ ประเภทสิทธิ์ ภาพ และวันที่
api.get('/licence', wrap(async (req, res) => {
  let oid;
  try { oid = verifyDownload(String(req.query.token || '')); } catch { return bad(res, 'ลิงก์หมดอายุ กลับไปที่คลังภาพแล้วเปิดใบอนุญาตใหม่', 401); }
  const o = (await q(
    `SELECT o.id, o.day, o.edition_no, o.paid_at, o.licence, o.test_mode, u.display_name, c.theme, c.theme_en
       FROM orders o JOIN users u ON u.id=o.buyer_id JOIN canvases c ON c.day=o.day
      WHERE o.id::text=$1 AND o.status='paid' AND o.refunded_satang < o.amount_satang`, [String(oid)])).rows[0];
  if (!o) return bad(res, 'ไม่พบออเดอร์นี้', 404);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const com = o.licence === 'commercial';
  const date = new Date(o.paid_at).toISOString().slice(0, 10);
  const scope = com
    ? ['ใช้ส่วนตัวและเชิงพาณิชย์ได้ รวมถึงพิมพ์ลงสินค้าเพื่อขาย (ไม่ผูกขาด)', 'Personal and commercial use, including printing on products you sell (non-exclusive)']
    : ['ใช้ส่วนตัวเท่านั้น พิมพ์ลงของใช้ของตัวเองได้ แต่ห้ามนำไปขาย', 'Personal use only. You may print it for yourself, but not on anything you sell'];
  res.type('html').set('Cache-Control', 'no-store').send(`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Daily Paint licence #${o.id}</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 20px;color:#1b1b1d}h1{font-size:26px;margin:0 0 4px}dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 18px}dt{color:#666}.muted{color:#666;font-size:14px}</style></head><body>
<h1>${com ? 'ใบอนุญาตใช้ภาพเชิงพาณิชย์ / Commercial licence' : 'ใบอนุญาตใช้ภาพส่วนตัว / Personal licence'}</h1>
<p class="muted">Daily Paint${o.test_mode ? ' · ออเดอร์ทดสอบ / test order' : ''}</p>
<dl>
<dt>ผู้ซื้อ / Buyer</dt><dd>${esc(o.display_name)}</dd>
<dt>เลขออเดอร์ / Order</dt><dd>#${o.id}</dd>
<dt>ภาพ / Picture</dt><dd>DAY ${dayNumber(o.day)} · ${esc(o.theme)}${o.theme_en ? ' / ' + esc(o.theme_en) : ''}${o.edition_no ? ` · ฉบับที่ / edition ${o.edition_no}` : ''}</dd>
<dt>วันที่ซื้อ / Date</dt><dd>${date}</dd>
<dt>สิทธิ์ / Licence</dt><dd>${esc(scope[0])}<br>${esc(scope[1])}</dd>
</dl>
<p class="muted">ลิขสิทธิ์ของภาพเป็นของ Daily Paint และนักวาด ห้ามขายต่อหรือแจกตัวไฟล์ภาพ ห้ามทำเป็น NFT และห้ามอ้างว่าเป็นผู้วาด<br>
Daily Paint and its painters keep the copyright. You may not resell or share the image file, make it into an NFT, or claim you made it.<br>
<a href="${esc(config.publicUrl)}/terms#licence">ข้อกำหนดการใช้งาน / Terms of Use</a></p>
</body></html>`);
}));

// ดาวน์โหลดภาพเต็ม (ลิงก์มีอายุ 15 นาที)
api.get('/download', wrap(async (req, res) => {
  let oid;
  try { oid = verifyDownload(String(req.query.token || '')); } catch { return bad(res, 'ลิงก์หมดอายุ กลับไปที่คลังภาพแล้วกดดาวน์โหลดใหม่', 401); }
  const o = (await q(`SELECT * FROM orders WHERE id::text=$1 AND status='paid' AND refunded_satang < amount_satang`, [String(oid)])).rows[0];
  const buf = o && await canvasImage(o.day, 'full');
  if (!buf) return bad(res, 'ไม่พบไฟล์', 404);
  res.type('png').attachment(`daily-paint-day${dayNumber(o.day)}-no${o.edition_no}.png`).send(buf);
}));

// ---------- รายได้นักวาด ----------
// ตั้งค่าที่หน้าเว็บต้องรู้ (ไม่ต้องล็อกอิน)
api.get('/config', (req, res) => res.set('Cache-Control', 'no-store').json({ revenue_share: config.revenueShare, painter_share_percent: config.painterSharePercent }));
// ปิดการแบ่งรายได้ในเว็บอยู่: ไม่มีหน้ารายได้และไม่รับคำขอถอน (ข้อมูลเดิมยังอยู่ เปิดกลับได้)
const shareOn = (req, res, next) => (config.revenueShare ? next() : bad(res, 'ตอนนี้ไม่ได้เปิดระบบแบ่งรายได้ในเว็บ', 404));
api.get('/me/earnings', shareOn, requireAuth, requireRole('painter', 'admin'), wrap(async (req, res) => {
  const bal = (await q(`SELECT COALESCE(SUM(amount_satang),0)::int AS b FROM ledger WHERE painter_id=$1`, [req.user.id])).rows[0].b;
  const hist = (await q(
    `SELECT l.amount_satang, l.kind, l.created_at, o.day FROM ledger l LEFT JOIN orders o ON o.id=l.order_id
      WHERE l.painter_id=$1 ORDER BY l.created_at DESC LIMIT 100`, [req.user.id])).rows;
  const payouts = (await q(`SELECT id, amount_satang, status, created_at, decided_at FROM payouts WHERE painter_id=$1 ORDER BY id DESC`, [req.user.id])).rows;
  res.json({ balance_satang: bal, min_payout_satang: config.minPayoutSatang, history: hist, payouts });
}));

api.post('/me/payouts', shareOn, requireAuth, requireRole('painter', 'admin'), rateLimit({ name: 'payout', max: 5, windowMs: 3600e3, by: 'user' }), wrap(async (req, res) => {
  const amount = Math.floor(Number(req.body?.amount_satang));
  if (!Number.isFinite(amount) || amount < config.minPayoutSatang) return bad(res, `ถอนขั้นต่ำ ${config.minPayoutSatang / 100} บาท`);
  const out = await tx(async c => {
    const u = (await c.query(`SELECT * FROM users WHERE id=$1 FOR UPDATE`, [req.user.id])).rows[0];
    if (!u.promptpay_id) return { error: 'ตั้งค่าเบอร์ PromptPay ก่อนถอนเงิน' };
    const bal = (await c.query(`SELECT COALESCE(SUM(amount_satang),0)::int AS b FROM ledger WHERE painter_id=$1`, [u.id])).rows[0].b;
    if (amount > bal) return { error: 'ยอดเงินไม่พอ' };
    const p = (await c.query(`INSERT INTO payouts (painter_id, amount_satang, promptpay_id) VALUES ($1,$2,$3) RETURNING *`, [u.id, amount, u.promptpay_id])).rows[0];
    // หักยอดทันทีเพื่อกันถอนซ้ำ ถ้าผู้ดูแลปฏิเสธจะคืนให้
    await c.query(`INSERT INTO ledger (painter_id, amount_satang, kind, payout_id) VALUES ($1,$2,'payout',$3)`, [u.id, -amount, p.id]);
    return { payout: p };
  });
  if (out.error) return bad(res, out.error, 409);
  res.json(out.payout);
}));

// ---------- ผู้ดูแล ----------
const admin = [requireAuth, requireRole('admin')];

api.get('/admin/users', ...admin, wrap(async (req, res) => {
  res.json((await q(`SELECT id,email,display_name,role,promptpay_id,created_at, CASE WHEN avatar IS NULL THEN 0 ELSE avatar_ver END AS avatar_ver FROM users ORDER BY id`)).rows);
}));

api.patch('/admin/users/:id', ...admin, wrap(async (req, res) => {
  const role = req.body?.role;
  if (!['buyer', 'painter', 'admin'].includes(role)) return bad(res, 'สิทธิ์ไม่ถูกต้อง');
  const u = (await q(`UPDATE users SET role=$2 WHERE id=$1 RETURNING *`, [Number(req.params.id), role])).rows[0];
  if (!u) return bad(res, 'ไม่พบผู้ใช้', 404);
  res.json(publicUser(u));
}));

// ตรวจราคาจากหน้าผู้ดูแล (บาทเป็นสตางค์) คืน undefined = ไม่ส่งมา, null = ไม่มี (ใช้กับราคาเปิดตัว)
function readPrice(v, { allowNone = false } = {}) {
  if (v === undefined) return undefined;
  if (allowNone && (v === null || v === '' || v === 0)) return null;
  const n = Math.floor(Number(v));
  if (!(n >= 2000)) return { error: 'ราคาต่ำสุด 20 บาท' };
  if (!(n <= MAX_PRICE_SATANG)) return { error: 'ราคาสูงสุด 100,000 บาท' };
  return n;
}

// ตั้งธีม/ราคา: ธีมแก้ได้เฉพาะแคนวาสที่ยังเปิดอยู่ ราคาปกติและราคาเปิดตัวแก้ได้ทั้งตอนวาดและตอนขาย
api.patch('/admin/canvases/:day', ...admin, wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  if (mayCreate(day)) await ensureCanvas(day);
  const cur = (await q(`SELECT status FROM canvases WHERE day=$1`, [day])).rows[0];
  if (!cur) return bad(res, 'ไม่มีแคนวาสของวันนั้น', 404);
  const theme = req.body?.theme ? String(req.body.theme).trim().slice(0, 60) : null;
  const themeEn = typeof req.body?.theme_en === 'string' ? req.body.theme_en.trim().slice(0, 60) : null;
  if ((theme || themeEn !== null) && cur.status !== 'open') return bad(res, 'แก้ธีมได้เฉพาะแคนวาสที่ยังเปิดอยู่', 409);
  const price = readPrice(req.body?.price_satang ?? undefined);
  const launch = readPrice(req.body?.launch_price_satang, { allowNone: true });
  const comm = readPrice(req.body?.commercial_price_satang ?? undefined);
  for (const p of [price, launch, comm]) if (p && p.error) return bad(res, p.error);
  const cv = (await q(
    `UPDATE canvases SET theme=COALESCE($2,theme), price_satang=COALESCE($3,price_satang), theme_en=COALESCE($4,theme_en),
        launch_price_satang = CASE WHEN $6 THEN $5 ELSE launch_price_satang END,
        commercial_price_satang = COALESCE($7, commercial_price_satang), rev=rev+1
      WHERE day=$1 AND status<>'closed' RETURNING day`,
    [day, theme, price ?? null, themeEn === null ? null : (themeEn || null), launch ?? null, launch !== undefined, comm ?? null])).rows[0];
  if (!cv) return bad(res, 'แคนวาสนี้ปิดการขายไปแล้ว', 409);
  res.json(await canvasPayload(day, false));
}));

// จบแคนวาสที่กำลังวาด: ล็อก เปิดขาย แล้วเริ่มแผ่นถัดไปด้วยธีมที่ผู้ดูแลใส่และจานสีสุ่มใหม่
api.post('/admin/canvases/:day/finish', ...admin, wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const theme = String(req.body?.theme || '').trim().slice(0, 60);
  if (!theme) return bad(res, 'ใส่ธีมของแคนวาสถัดไปก่อน');
  const themeEn = String(req.body?.theme_en || '').trim().slice(0, 60);
  const price = readPrice(req.body?.price_satang ?? undefined);
  const launch = readPrice(req.body?.launch_price_satang, { allowNone: true });
  const comm = readPrice(req.body?.commercial_price_satang ?? undefined);
  for (const p of [price, launch, comm]) if (p && p.error) return bad(res, p.error);
  // จานสีของแผ่นถัดไปจากปุ่มสุ่มในหน้าผู้ดูแล (ไม่ส่ง = สุ่มให้ตอนจบ)
  // หรือจาก Lospec: ส่งลิงก์/slug มา เซิร์ฟเวอร์ดึงเองเพื่อให้ชื่อจานสีและคนสร้างที่ให้เครดิตถูกต้อง
  let palette, source;
  if (req.body?.lospec) {
    const lp = await fetchLospec(req.body.lospec);
    if (lp.error) return bad(res, lp.error, lp.status);
    ({ palette } = lp); source = lp;
  } else if (req.body?.palette !== undefined && req.body?.palette !== null) {
    palette = cleanPalette(req.body.palette);
    if (!palette) return bad(res, 'จานสีไม่ถูกต้อง (4–16 สี รูปแบบ #rrggbb ไม่ซ้ำกัน)');
  }
  if (comm != null) await q(`UPDATE canvases SET commercial_price_satang=$2 WHERE day=$1 AND status='open'`, [day, comm]);
  const r = await finishCanvas(day, { theme, theme_en: themeEn, price_satang: price, launch_price_satang: launch, palette, source });
  if (r.error) return bad(res, r.error, r.status);
  res.json({ finished: await canvasPayload(r.finished, false), next: await canvasPayload(r.next, false) });
}));

// ปุ่มสุ่มของแคนวาสถัดไป (เฉพาะผู้ดูแล): สุ่มธีมที่ไม่ซ้ำกับ 14 แผ่นล่าสุด และจานสี 4–16 สี
// แค่เสนอ ยังไม่บันทึกอะไร ผู้ดูแลกดสุ่มใหม่ได้เรื่อยๆ แล้วส่งค่าที่เลือกมากับปุ่มจบแคนวาส
api.get('/admin/random-next', ...admin, wrap(async (req, res) => {
  const recent = (await q(`SELECT theme FROM canvases ORDER BY day DESC LIMIT 14`)).rows.map(r => r.theme);
  res.set('Cache-Control', 'no-store').json({ ...randomTheme(recent), palette: randomPalette() });
}));

// ดูจานสีจาก Lospec ก่อนใช้กับแคนวาสถัดไป (เฉพาะผู้ดูแล): ?p=ลิงก์จานสี หรือ slug
api.get('/admin/lospec', ...admin, rateLimit({ name: 'lospec', max: 30, windowMs: 60e3, by: 'user' }), wrap(async (req, res) => {
  const r = await fetchLospec(req.query.p);
  if (r.error) return bad(res, r.error, r.status);
  res.set('Cache-Control', 'no-store').json({ ...r, url: lospecUrl(r.slug) });
}));

// ล้างเลเยอร์ของแขก ทั้งหมด หรือเฉพาะคนเดียว (?user=รหัส)
api.delete('/admin/canvases/:day/guest', ...admin, wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  const user = req.query.user !== undefined ? Number(req.query.user) : null;
  if (user !== null && !Number.isInteger(user)) return bad(res, 'ผู้ใช้ไม่ถูกต้อง');
  const r = await q(`DELETE FROM guest_pixels WHERE day=$1 AND ($2::int IS NULL OR user_id=$2)`, [day, user]);
  await q(`UPDATE canvases SET rev=rev+1 WHERE day=$1`, [day]);
  res.json({ removed: r.rowCount });
}));

api.get('/admin/canvases/:day', ...admin, wrap(async (req, res) => {
  if (!isDay(req.params.day)) return bad(res, 'วันที่ไม่ถูกต้อง');
  if (mayCreate(req.params.day)) await ensureCanvas(req.params.day);
  const cv = await canvasPayload(req.params.day, false);
  if (!cv) return bad(res, 'ไม่มีแคนวาสของวันนั้น', 404);
  res.json(cv);
}));

// สุ่มจานสีใหม่ (ได้เฉพาะก่อนมีคนวาด เพราะพิกเซลเก็บเป็นลำดับสี)
api.post('/admin/canvases/:day/reroll', ...admin, wrap(async (req, res) => {
  const day = req.params.day;
  if (!isDay(day) || !(await editableDay(day))) return bad(res, 'แก้ได้เฉพาะแคนวาสที่ยังเปิดอยู่');
  await ensureCanvas(day);
  const r = await q(
    `UPDATE canvases SET palette=$2, rev=rev+1 WHERE day=$1 AND status='open' AND NOT EXISTS (SELECT 1 FROM pixels WHERE day=$1)`,
    [day, randomPalette()]);
  if (!r.rowCount) return bad(res, 'เปลี่ยนจานสีได้เฉพาะแคนวาสที่ยังไม่มีใครวาด', 409);
  res.json(await canvasPayload(day, false));
}));

api.get('/admin/payouts', ...admin, wrap(async (req, res) => {
  res.json((await q(
    `SELECT p.*, u.display_name, u.email FROM payouts p JOIN users u ON u.id=p.painter_id ORDER BY (p.status='requested') DESC, p.id DESC LIMIT 200`)).rows);
}));

api.post('/admin/payouts/:id/:action', ...admin, wrap(async (req, res) => {
  const { action } = req.params;
  if (!['paid', 'rejected'].includes(action)) return bad(res, 'คำสั่งไม่ถูกต้อง');
  const out = await tx(async c => {
    const p = (await c.query(`SELECT * FROM payouts WHERE id=$1 FOR UPDATE`, [Number(req.params.id)])).rows[0];
    if (!p || p.status !== 'requested') return null;
    await c.query(`UPDATE payouts SET status=$2, decided_at=now(), note=$3 WHERE id=$1`, [p.id, action, req.body?.note ? String(req.body.note).slice(0, 200) : null]);
    if (action === 'rejected')
      await c.query(`INSERT INTO ledger (painter_id, amount_satang, kind, payout_id) VALUES ($1,$2,'payout_reversal',$3)`, [p.painter_id, p.amount_satang, p.id]);
    return { ...p, status: action };
  });
  if (!out) return bad(res, 'รายการนี้ดำเนินการไปแล้ว', 409);
  res.json(out);
}));

api.get('/admin/summary', ...admin, wrap(async (req, res) => {
  const s = (await q(`SELECT
      (SELECT COALESCE(SUM(amount_satang - refunded_satang),0)::int FROM orders WHERE status='paid' AND NOT test_mode) AS gross,
      (SELECT COALESCE(SUM(net_satang),0)::int FROM orders WHERE status='paid' AND NOT test_mode) AS net,
      (SELECT COALESCE(SUM(amount_satang - reversed_satang),0)::int FROM platform_revenue) AS platform,
      (SELECT COALESCE(SUM(refunded_satang),0)::int FROM orders WHERE status='paid' AND NOT test_mode) AS refunded,
      (SELECT COUNT(*)::int FROM orders WHERE status='paid' AND NOT test_mode) AS sold`)).rows[0];
  res.json(s);
}));

// ---------- Webhook จาก Omise (ต้องได้ body ดิบ) ----------
export const webhook = express.Router();
webhook.post('/api/webhooks/omise', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
  const raw = req.body instanceof Buffer ? req.body : Buffer.from('');
  if (!verifyWebhookSignature(raw, req.get('Omise-Signature'), req.get('Omise-Signature-Timestamp'))) return res.status(401).end();
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).end(); }
  if (ev?.object !== 'event' || !ev.id) return res.status(200).end();
  const fresh = (await q(`INSERT INTO webhook_events (id, type) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [ev.id, String(ev.key || '')])).rowCount;
  const key = String(ev.key || '');
  // charge.* → data คือ charge; refund.* → data คือ refund ที่ชี้ไปยัง charge
  const chargeId = key.startsWith('charge.') ? ev.data?.id
    : key.startsWith('refund.') ? (typeof ev.data?.charge === 'string' ? ev.data.charge : ev.data?.charge?.id) : null;
  if (fresh && typeof chargeId === 'string' && /^chrg_[A-Za-z0-9_]+$/.test(chargeId)) {
    try {
      // ดึง charge จาก Omise อีกครั้งเพื่อยืนยันสถานะจริง (รวมยอดที่คืนเงินแล้ว)
      await applyCharge(await retrieveCharge(chargeId));
    } catch (e) {
      await q(`DELETE FROM webhook_events WHERE id=$1`, [ev.id]); // ให้ประมวลผลใหม่ได้ถ้าส่งมาซ้ำ
      throw e;
    }
  }
  res.status(200).end();
}));

// ---------- Webhook จาก PayPal ----------
// ตรวจลายเซ็นผ่าน API ของ PayPal แล้วอ่านสถานะจริงจาก PayPal อีกรอบ (capture สำเร็จ / คืนเงิน / ถูกเรียกเงินคืน)
webhook.post('/api/webhooks/paypal', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
  if (!paypalEnabled()) return res.status(404).end();
  let ev;
  try { ev = JSON.parse((req.body instanceof Buffer ? req.body : Buffer.from('')).toString('utf8')); } catch { return res.status(400).end(); }
  let ok = false;
  try { ok = await verifyPaypalWebhook(req.headers, ev); } catch (e) { console.error('[paypal webhook verify]', e.paypal || e.message); }
  if (!ok) return res.status(401).end();
  if (!ev?.id || typeof ev.event_type !== 'string') return res.status(200).end();
  const key = 'paypal:' + ev.id;
  const fresh = (await q(`INSERT INTO webhook_events (id, type) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [key, ev.event_type])).rowCount;
  if (fresh && /^(CHECKOUT\.ORDER\.|PAYMENT\.CAPTURE\.)/.test(ev.event_type)) {
    try {
      const id = await orderForPaypalEvent(ev);
      if (id) await syncPaypalOrder(id);
    } catch (e) {
      await q(`DELETE FROM webhook_events WHERE id=$1`, [key]); // ให้ PayPal ส่งซ้ำแล้วประมวลผลใหม่ได้
      throw e;
    }
  }
  res.status(200).end();
}));

// ---------- Webhook จาก Stripe ----------
// ตรวจลายเซ็นด้วย STRIPE_WEBHOOK_SECRET แล้วอ่านสถานะจริงจาก Stripe อีกรอบ
webhook.post('/api/webhooks/stripe', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
  if (!stripeEnabled()) return res.status(404).end();
  const raw = req.body instanceof Buffer ? req.body : Buffer.from('');
  if (!verifyStripeSignature(raw, req.get('Stripe-Signature'))) return res.status(400).end();
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).end(); }
  if (ev?.object !== 'event' || !ev.id) return res.status(200).end();
  const key = 'stripe:' + ev.id;
  const fresh = (await q(`INSERT INTO webhook_events (id, type) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [key, String(ev.type || '')])).rowCount;
  if (fresh && /^(checkout\.session\.|payment_intent\.|charge\.)/.test(String(ev.type || ''))) {
    try {
      const id = await orderForStripeEvent(ev);
      if (id) await syncStripeOrder(id);
    } catch (e) {
      await q(`DELETE FROM webhook_events WHERE id=$1`, [key]); // ให้ Stripe ส่งซ้ำแล้วประมวลผลใหม่ได้
      throw e;
    }
  }
  res.status(200).end();
}));
