// สร้างตารางทั้งหมด: npm run db:init
import fs from 'node:fs/promises';
import { pool } from '../src/db.js';

const sql = await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
await pool.query(sql);
console.log('สร้างตารางเรียบร้อย');
await pool.end();
