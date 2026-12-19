import fs from 'node:fs/promises';
import { config } from './config.js';
import { createApp } from './app.js';
import { startJobs } from './jobs.js';
import { pool } from './db.js';

// สร้าง/อัปเกรดตารางอัตโนมัติทุกครั้งที่เปิดเซิร์ฟเวอร์ (คำสั่งทั้งหมดรันซ้ำได้)
const schema = await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
await pool.query(schema);

createApp().listen(config.port, () => {
  console.log(`เซิร์ฟเวอร์ทำงานที่ ${config.publicUrl} (พอร์ต ${config.port})`);
  startJobs();
});
