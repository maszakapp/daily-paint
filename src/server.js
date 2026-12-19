import fs from 'node:fs/promises';
import { config } from './config.js';
import { createApp } from './app.js';
import { startJobs } from './jobs.js';
import { pool } from './db.js';

if (!config.databaseUrl) {
  console.error('❌ ยังไม่ได้ตั้งค่า DATABASE_URL — เพิ่มฐานข้อมูล PostgreSQL แล้วใส่ DATABASE_URL ใน Variables');
  console.error('❌ DATABASE_URL is not set — add a PostgreSQL database and set DATABASE_URL in Variables');
  process.exit(1);
}

// สร้าง/อัปเกรดตารางอัตโนมัติทุกครั้งที่เปิดเซิร์ฟเวอร์ (คำสั่งทั้งหมดรันซ้ำได้)
const schema = await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
try {
  await pool.query(schema);
} catch (e) {
  console.error('❌ เชื่อมต่อฐานข้อมูลไม่ได้ / Cannot connect to the database:', e.message);
  process.exit(1);
}

createApp().listen(config.port, () => {
  console.log(`เซิร์ฟเวอร์ทำงานที่ ${config.publicUrl} (พอร์ต ${config.port})`);
  startJobs();
});
