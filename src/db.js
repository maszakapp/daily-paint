import pg from 'pg';
import { config } from './config.js';

// DATE ให้คืนค่าเป็นข้อความ YYYY-MM-DD ไม่แปลงเป็น Date (กันเพี้ยนเขตเวลา)
pg.types.setTypeParser(1082, v => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export const q = (text, params) => pool.query(text, params);

// รันหลายคำสั่งในทรานแซกชันเดียว ถ้าพังจะย้อนกลับทั้งหมด
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
