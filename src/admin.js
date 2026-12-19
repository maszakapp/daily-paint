import { q } from './db.js';

// ตั้งบัญชีให้เป็นผู้ดูแล (ใช้จากสคริปต์ที่รันบนเครื่องที่เข้าฐานข้อมูลได้เท่านั้น ไม่มีทางเรียกจากหน้าเว็บ)
export async function grantAdmin(email) {
  const { rows } = await q(`UPDATE users SET role='admin' WHERE email=lower($1) RETURNING id, email, role`, [String(email || '').trim()]);
  return rows[0] || null;
}
