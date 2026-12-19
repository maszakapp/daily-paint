import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { q } from './db.js';
import crypto from 'node:crypto';

export const hashAseToken = t => crypto.createHash('sha256').update(t).digest('hex');

// tv = รุ่นของโทเคน (users.token_ver) เปลี่ยนรหัสผ่านแล้วเลขเพิ่ม โทเคนเก่าใช้ไม่ได้ทันที
// amr = วิธีล็อกอิน ('google' ถ้ามาจาก Google) ใช้ตรวจว่าเพิ่งล็อกอินด้วย Google ก่อนตั้งรหัสผ่านครั้งแรก
export const signToken = (user, extra = {}) =>
  jwt.sign({ sub: user.id, tv: user.token_ver ?? 0, ...extra }, config.jwtSecret, { expiresIn: '30d' });

// รหัสเชื่อม Aseprite (dp_...) ใช้ได้เฉพาะเส้นทางที่ใส่ allowAse เท่านั้น
export const allowAse = (req, res, next) => { req.allowAse = true; next(); };

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'ต้องเข้าสู่ระบบก่อน' });
  if (token.startsWith('dp_')) {
    if (!req.allowAse) return res.status(403).json({ error: 'รหัสเชื่อม Aseprite ใช้กับรายการนี้ไม่ได้' });
    return q(`UPDATE ase_tokens t SET last_used=now() FROM users u WHERE t.token_hash=$1 AND u.id=t.user_id RETURNING u.id, u.role`, [hashAseToken(token)])
      .then(({ rows }) => {
        if (!rows[0]) return res.status(401).json({ error: 'รหัสเชื่อม Aseprite ไม่ถูกต้องหรือถูกยกเลิกแล้ว' });
        req.user = { id: rows[0].id, role: rows[0].role, viaAse: true };
        next();
      }, next);
  }
  try {
    const p = jwt.verify(token, config.jwtSecret);
    if (p.kind) throw new Error('wrong token kind'); // กันเอาลิงก์ดาวน์โหลดมาใช้เป็นโทเคนล็อกอิน
    // อ่านสิทธิ์ล่าสุดจากฐานข้อมูลทุกครั้ง (ผู้ดูแลเปลี่ยนสิทธิ์แล้วมีผลทันที)
    q(`SELECT id, role, token_ver FROM users WHERE id=$1`, [Number(p.sub)]).then(({ rows }) => {
      if (!rows[0]) return res.status(401).json({ error: 'ไม่พบบัญชีนี้แล้ว' });
      // โทเคนรุ่นเก่า (ก่อนเปลี่ยนรหัสผ่าน หรือออกก่อนมีระบบนี้) ใช้ไม่ได้
      if (p.tv !== rows[0].token_ver) return res.status(401).json({ error: 'โทเคนไม่ถูกต้องหรือหมดอายุ' });
      req.user = { id: rows[0].id, role: rows[0].role, amr: p.amr || 'password', iat: p.iat };
      next();
    }, next);
  } catch {
    res.status(401).json({ error: 'โทเคนไม่ถูกต้องหรือหมดอายุ' });
  }
}

// ไม่บังคับล็อกอิน: ถ้ามีโทเคนที่ใช้ได้ ใส่ req.user ให้ ถ้าไม่มีหรือใช้ไม่ได้ ไปต่อแบบไม่ล็อกอิน
export function optionalAuth(req, res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ') || h.slice(7).startsWith('dp_')) return next();
  let p;
  try { p = jwt.verify(h.slice(7), config.jwtSecret); if (p.kind) return next(); } catch { return next(); }
  q(`SELECT id, role, token_ver FROM users WHERE id=$1`, [Number(p.sub)]).then(({ rows }) => {
    if (rows[0] && p.tv === rows[0].token_ver) req.user = { id: rows[0].id, role: rows[0].role };
    next();
  }, next);
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'ไม่มีสิทธิ์ทำรายการนี้' });

// ลิงก์ดาวน์โหลดแบบมีอายุ (ใช้ส่งทางอีเมลหรือเปิดในเบราว์เซอร์)
export const signDownload = (orderId, minutes = 15) =>
  jwt.sign({ kind: 'dl', oid: orderId }, config.jwtSecret, { expiresIn: `${minutes}m` });

export function verifyDownload(token) {
  const p = jwt.verify(token, config.jwtSecret);
  if (p.kind !== 'dl') throw new Error('not a download token');
  return p.oid;
}
