// ตั้งผู้ดูแล: npm run admin:grant -- you@example.com
// (สมัครบัญชีบนเว็บก่อน แล้วรันคำสั่งนี้บนเครื่องที่มี DATABASE_URL เช่น Railway shell)
import { grantAdmin } from '../src/admin.js';
import { pool } from '../src/db.js';

const email = process.argv[2];
if (!email) { console.error('ใส่อีเมล: npm run admin:grant -- you@example.com'); process.exit(1); }
const u = await grantAdmin(email);
console.log(u ? `✅ ${u.email} เป็นผู้ดูแลแล้ว` : `❌ ไม่พบบัญชี ${email} — สมัครบนเว็บก่อน`);
await pool.end();
process.exit(u ? 0 : 1);
