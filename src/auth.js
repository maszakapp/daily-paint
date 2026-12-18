import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { q } from './db.js';

export const signToken = user =>
  jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: '30d' });

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'ต้องเข้าสู่ระบบก่อน' });
  try {
    const p = jwt.verify(token, config.jwtSecret);
    if (p.kind) throw new Error('wrong token kind'); // กันเอาลิงก์ดาวน์โหลดมาใช้เป็นโทเคนล็อกอิน
    // อ่านสิทธิ์ล่าสุดจากฐานข้อมูลทุกครั้ง (ผู้ดูแลเปลี่ยนสิทธิ์แล้วมีผลทันที)
    q(`SELECT id, role FROM users WHERE id=$1`, [Number(p.sub)]).then(({ rows }) => {
      if (!rows[0]) return res.status(401).json({ error: 'ไม่พบบัญชีนี้แล้ว' });
      req.user = { id: rows[0].id, role: rows[0].role };
      next();
    }, next);
  } catch {
    res.status(401).json({ error: 'โทเคนไม่ถูกต้องหรือหมดอายุ' });
  }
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
