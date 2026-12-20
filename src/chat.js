// ห้องแชทรวม: ทุกคนอ่านได้ คนที่เข้าสู่ระบบแล้วส่งข้อความ อิโมจิ และ GIF ได้
// - ข้อความใหม่ส่งถึงหน้าเว็บทันทีผ่าน Server-Sent Events (/api/chat/stream) ถ้าหลุด หน้าเว็บดึงที่ขาดไปเองด้วย ?after=
// - กรองคำหยาบไทย/อังกฤษ (src/profanity.js) ก่อนบันทึก ข้อความที่มีคำหยาบถูกปฏิเสธทั้งข้อความ
// - กันสแปม: จำกัดความถี่ต่อคน, ห้ามส่งข้อความเดิมซ้ำใน 1 นาที, ยาวไม่เกิน 500 ตัว/8 บรรทัด, อัปโหลด GIF ชั่วโมงละ 10 รูป
// - ผู้ดูแล: ลบข้อความใดก็ได้, ปิดเสียงคน (10 นาที–ถาวร) พร้อมลบข้อความทั้งหมดของคนนั้นได้, เพิ่มคำห้าม/คำยกเว้นเอง
// (ตัวนับและรายชื่อคนที่เปิดหน้าแชทอยู่เก็บในหน่วยความจำ: พอสำหรับเซิร์ฟเวอร์ตัวเดียว)
import express from 'express';
import sharp from 'sharp';
import { q } from './db.js';
import { requireAuth, optionalAuth, requireRole } from './auth.js';
import { rateLimit, hit } from './security.js';
import { hasProfanity, setCustomWords, customWords, cleanList } from './profanity.js';
import { giphyEnabled, searchGifs, getGif, GiphyLimit } from './giphy.js';

export const chat = express.Router();
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

export const MAX_LEN = 500, MAX_LINES = 8;
const PAGE = 50;
const FOREVER = '9999-12-31T00:00:00Z';

// ---------- คำห้าม/คำยกเว้นที่ผู้ดูแลเพิ่ม (เก็บใน app_settings) ----------
let wordsLoaded = false;
export async function loadWords(force = false) {
  if (wordsLoaded && !force) return;
  const r = (await q(`SELECT value FROM app_settings WHERE key='chat_words'`)).rows[0];
  try { setCustomWords(r ? JSON.parse(r.value) : {}); } catch { setCustomWords({}); }
  wordsLoaded = true;
}
export async function isProfane(text) { await loadWords(); return hasProfanity(text); }

// ---------- ส่งข้อความสดถึงหน้าเว็บ ----------
const clients = new Set();
const perIp = new Map();
const MAX_CLIENTS = 2000, MAX_PER_IP = 6;
function broadcast(event, data) {
  const s = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(s);
}
export const chatClients = () => clients.size;

chat.get('/chat/stream', (req, res) => {
  const n = perIp.get(req.ip) || 0;
  if (clients.size >= MAX_CLIENTS || n >= MAX_PER_IP) return bad(res, 'ทำรายการถี่เกินไป รอสักครู่แล้วลองใหม่', 429);
  perIp.set(req.ip, n + 1);
  res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25e3);
  req.on('close', () => {
    clearInterval(ping); clients.delete(res);
    const m = (perIp.get(req.ip) || 1) - 1;
    if (m > 0) perIp.set(req.ip, m); else perIp.delete(req.ip);
  });
});

// ---------- อ่านข้อความ ----------
const SELECT = `SELECT m.id, m.body, m.gif, m.created_at, u.id AS uid, u.display_name, u.role,
  CASE WHEN u.avatar IS NULL THEN 0 ELSE u.avatar_ver END AS av FROM chat_messages m JOIN users u ON u.id=m.user_id`;
const shape = r => ({ id: Number(r.id), user: { id: r.uid, name: r.display_name, role: r.role, avatar_ver: r.av }, body: r.body, gif: r.gif || null, at: r.created_at });
const isId = v => /^\d{1,15}$/.test(String(v ?? ''));
const mutedUntil = u => (u?.chat_muted_until && new Date(u.chat_muted_until) > new Date() ? new Date(u.chat_muted_until).toISOString() : null);

chat.get('/chat/config', (req, res) => res.set('Cache-Control', 'no-store').json({ giphy: giphyEnabled(), max_len: MAX_LEN }));

chat.get('/chat/messages', optionalAuth, rateLimit({ name: 'chatread', max: 120, windowMs: 60e3 }), wrap(async (req, res) => {
  const { after, before } = req.query;
  let rows, hasMore = false;
  if (isId(after)) {
    rows = (await q(`${SELECT} WHERE m.deleted_at IS NULL AND m.id > $1 ORDER BY m.id LIMIT 200`, [after])).rows;
  } else {
    const cond = isId(before) ? 'AND m.id < $2' : '';
    rows = (await q(`${SELECT} WHERE m.deleted_at IS NULL ${cond} ORDER BY m.id DESC LIMIT $1`, isId(before) ? [PAGE + 1, before] : [PAGE + 1])).rows;
    hasMore = rows.length > PAGE;
    rows = rows.slice(0, PAGE).reverse();
  }
  let me = null;
  if (req.user) {
    const u = (await q(`SELECT chat_muted_until FROM users WHERE id=$1`, [req.user.id])).rows[0];
    me = { muted_until: mutedUntil(u) };
  }
  res.set('Cache-Control', 'no-store').json({ messages: rows.map(shape), has_more: hasMore, me });
}));

// รูป GIF ที่อัปโหลด (แปลงเป็น WebP แบบเคลื่อนไหวแล้ว)
chat.get('/chat/media/:id.webp', wrap(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return bad(res, 'ไม่พบไฟล์', 404);
  const r = (await q(`SELECT data FROM chat_media WHERE id=$1`, [req.params.id])).rows[0];
  if (!r) return bad(res, 'ไม่พบไฟล์', 404);
  res.type('image/webp').set('Cache-Control', 'public, max-age=31536000, immutable').send(r.data);
}));

// ---------- ค้นหา GIF ----------
const giphyFail = (res, e) => (e instanceof GiphyLimit
  ? bad(res, 'ค้นหา GIF ครบโควตาของชั่วโมงนี้แล้ว ลองใหม่ภายหลัง หรืออัปโหลดไฟล์ GIF แทน', 503)
  : bad(res, 'ค้นหา GIF ไม่สำเร็จ ลองใหม่อีกครั้ง', 502));
chat.get('/chat/gifs', requireAuth, rateLimit({ name: 'gifsearch', max: 30, windowMs: 60e3, by: 'user' }), wrap(async (req, res) => {
  if (!giphyEnabled()) return bad(res, 'ยังไม่ได้เปิดการค้นหา GIF', 404);
  const term = String(req.query.q || '').trim().slice(0, 50);
  if (term && await isProfane(term)) return res.json({ gifs: [] });
  try { res.json({ gifs: await searchGifs(term, req.query.lang) }); }
  catch (e) { console.error('giphy', e.message); giphyFail(res, e); }
}));

// ---------- ส่งข้อความ ----------
// ตัดอักขระควบคุม/กลับทิศ (ยกเว้นขึ้นบรรทัดใหม่) ไม่ให้เว้นบรรทัดว่างเกิน 1 บรรทัด
export function cleanBody(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const lastBody = new Map(); // ผู้ใช้ -> {text, at} กันส่งซ้ำ

async function uploadGif(dataUrl, userId) {
  const m = String(dataUrl).match(/^data:image\/(gif|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return { error: 'ส่งได้เฉพาะไฟล์ GIF' };
  const input = Buffer.from(m[2], 'base64');
  if (input.length > 2 * 1024 * 1024) return { error: 'ไฟล์ GIF ใหญ่เกินไป (สูงสุด 2 MB)' };
  let out, info;
  try {
    const meta = await sharp(input, { animated: true }).metadata();
    const frames = meta.pages || 1, fh = meta.pageHeight || meta.height;
    if (frames > 150 || meta.width * fh > 1200 * 1200) return { error: 'ไฟล์ GIF ใหญ่เกินไป (สูงสุด 2 MB)' };
    ({ data: out, info } = await sharp(input, { animated: true, limitInputPixels: 1200 * 1200 * 150 })
      .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75, effort: 2 }).toBuffer({ resolveWithObject: true }));
  } catch { return { error: 'ไฟล์รูปไม่ถูกต้อง' }; }
  if (out.length > 1.5 * 1024 * 1024) return { error: 'ไฟล์ GIF ใหญ่เกินไป (สูงสุด 2 MB)' };
  const h = info.pageHeight || info.height;
  const id = (await q(`INSERT INTO chat_media (user_id, data, w, h) VALUES ($1,$2,$3,$4) RETURNING id`, [userId, out, info.width, h])).rows[0].id;
  return { gif: { src: 'upload', id, url: `/api/chat/media/${id}.webp`, w: info.width, h } };
}

chat.post('/chat/messages', requireAuth, wrap(async (req, res) => {
  const u = (await q(`SELECT id, chat_muted_until FROM users WHERE id=$1`, [req.user.id])).rows[0];
  const muted = mutedUntil(u);
  if (muted) return res.status(403).json({ error: 'คุณถูกปิดการส่งข้อความในแชทชั่วคราว', muted_until: muted });

  const body = cleanBody(req.body?.body);
  const { giphy_id: giphyId, upload } = req.body || {};
  if (!body && !giphyId && !upload) return bad(res, 'พิมพ์ข้อความหรือเลือก GIF ก่อนส่ง');
  if ([...body].length > MAX_LEN) return bad(res, `ข้อความยาวเกิน ${MAX_LEN} ตัวอักษร`);
  if (body.split('\n').length > MAX_LINES) return bad(res, `ข้อความยาวเกิน ${MAX_LINES} บรรทัด`);

  // จำกัดความถี่: 5 ข้อความต่อ 10 วินาที และ 40 ข้อความต่อ 10 นาที
  const wait = hit(`chat:u${req.user.id}`, 5, 10e3) || hit(`chat10:u${req.user.id}`, 40, 10 * 60e3);
  if (wait) return res.set('Retry-After', String(wait)).status(429).json({ error: 'ส่งข้อความถี่เกินไป รอสักครู่แล้วลองใหม่' });

  if (body && await isProfane(body)) return bad(res, 'ข้อความมีคำไม่สุภาพ แก้แล้วส่งใหม่');
  const prev = lastBody.get(req.user.id);
  const norm = body.toLowerCase().replace(/\s+/g, ' ');
  if (body && !giphyId && !upload && prev && prev.text === norm && Date.now() - prev.at < 60e3) return bad(res, 'ส่งข้อความเดิมซ้ำ รอสักครู่', 409);

  let gif = null;
  if (giphyId) {
    if (!giphyEnabled()) return bad(res, 'ยังไม่ได้เปิดการค้นหา GIF', 404);
    let g;
    try { g = await getGif(giphyId); } catch (e) { console.error('giphy', e.message); return giphyFail(res, e); }
    if (!g) return bad(res, 'ใช้ GIF นี้ไม่ได้');
    gif = { src: 'giphy', id: g.id, url: g.url, w: g.w, h: g.h };
  } else if (upload) {
    if (hit(`chatgif:u${req.user.id}`, 10, 3600e3)) return bad(res, 'อัปโหลด GIF ได้ชั่วโมงละ 10 รูป', 429);
    const r = await uploadGif(upload, req.user.id);
    if (r.error) return bad(res, r.error);
    gif = r.gif;
  }

  const id = (await q(`INSERT INTO chat_messages (user_id, body, gif) VALUES ($1,$2,$3) RETURNING id`, [req.user.id, body, gif])).rows[0].id;
  lastBody.set(req.user.id, { text: norm, at: Date.now() });
  const msg = shape((await q(`${SELECT} WHERE m.id=$1`, [id])).rows[0]);
  broadcast('msg', msg);
  res.json({ message: msg });
}));

// ---------- ลบข้อความ (ของตัวเอง หรือผู้ดูแลลบได้ทุกข้อความ) ----------
async function removeMessages(where, params, by) {
  const rows = (await q(`UPDATE chat_messages SET deleted_at=now(), deleted_by=$1 WHERE deleted_at IS NULL AND ${where} RETURNING id, gif`, [by, ...params])).rows;
  const media = rows.map(r => r.gif?.src === 'upload' && r.gif.id).filter(Boolean);
  if (media.length) await q(`DELETE FROM chat_media WHERE id = ANY($1::uuid[])`, [media]);
  if (rows.length) broadcast('del', { ids: rows.map(r => Number(r.id)) });
  return rows.length;
}

chat.delete('/chat/messages/:id', requireAuth, rateLimit({ name: 'chatdel', max: 60, windowMs: 60e3, by: 'user' }), wrap(async (req, res) => {
  if (!isId(req.params.id)) return bad(res, 'ไม่พบข้อความ', 404);
  const m = (await q(`SELECT user_id FROM chat_messages WHERE id=$1 AND deleted_at IS NULL`, [req.params.id])).rows[0];
  if (!m) return bad(res, 'ไม่พบข้อความ', 404);
  if (m.user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'ไม่มีสิทธิ์ทำรายการนี้', 403);
  await removeMessages('id=$2', [req.params.id], req.user.id);
  res.json({ ok: true });
}));

// ---------- ผู้ดูแล ----------
const admin = [requireAuth, requireRole('admin')];

chat.get('/admin/chat', ...admin, wrap(async (req, res) => {
  await loadWords();
  const muted = (await q(`SELECT id, display_name, chat_muted_until FROM users WHERE chat_muted_until > now() ORDER BY chat_muted_until`)).rows
    .map(r => ({ id: r.id, name: r.display_name, until: new Date(r.chat_muted_until).toISOString() }));
  res.json({ ...customWords(), muted });
}));

// ปิดเสียง: minutes > 0 = กี่นาที, -1 = ถาวร, 0 = ยกเลิก; purge = ลบข้อความทั้งหมดของคนนี้ด้วย
chat.post('/admin/chat/mute', ...admin, wrap(async (req, res) => {
  const uid = Number(req.body?.user_id), minutes = Number(req.body?.minutes);
  if (!Number.isInteger(uid) || !Number.isInteger(minutes) || minutes < -1 || minutes > 525600) return bad(res, 'คำสั่งไม่ถูกต้อง');
  const target = (await q(`SELECT id, role FROM users WHERE id=$1`, [uid])).rows[0];
  if (!target) return bad(res, 'ไม่พบผู้ใช้', 404);
  if (target.role === 'admin' && minutes !== 0) return bad(res, 'ปิดเสียงผู้ดูแลไม่ได้', 409);
  const until = minutes === 0 ? null : minutes === -1 ? FOREVER : new Date(Date.now() + minutes * 60e3).toISOString();
  await q(`UPDATE users SET chat_muted_until=$2 WHERE id=$1`, [uid, until]);
  const removed = req.body?.purge ? await removeMessages('user_id=$2', [uid], req.user.id) : 0;
  res.json({ muted_until: until, removed });
}));

chat.put('/admin/chat/words', ...admin, wrap(async (req, res) => {
  const words = { block: cleanList(req.body?.block), allow: cleanList(req.body?.allow) };
  await q(`INSERT INTO app_settings (key, value) VALUES ('chat_words',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [JSON.stringify(words)]);
  await loadWords(true);
  res.json(customWords());
}));
