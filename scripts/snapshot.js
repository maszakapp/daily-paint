// รันงานถ่ายภาพด้วยมือ: npm run snapshot
// (ปกติเซิร์ฟเวอร์ทำเองทุกเที่ยงคืน ใช้สคริปต์นี้ตอนเซิร์ฟเวอร์ดับหรืออยากตรวจ)
import { tick } from '../src/jobs.js';
import { pool } from '../src/db.js';

await tick();
console.log('ตรวจและถ่ายภาพแคนวาสที่หมดเวลาแล้วเรียบร้อย');
await pool.end();
