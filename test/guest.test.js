// เลเยอร์แขก: คนนอกทีมวาดเล่นได้ ไม่ไปปนกับแคนวาสหลัก ภาพที่ขาย หรือเล่นย้อน
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('เลเยอร์แขก', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  Object.assign(process.env, { DATABASE_URL: DB, JWT_SECRET: 'guest-test-secret', AUTO_CLOSE: 'on' }); // ปิดวันแบบเดิมเพื่อทดสอบการล้างเลเยอร์แขก
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-guest-'));
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const { grantAdmin } = await import('../src/admin.js');
  const { dayKey } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.23.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  const day = dayKey();
  try {
    await reg('admin@x.th'); await grantAdmin('admin@x.th');
    const admin = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@x.th', password: 'password123' } })).data;
    const painter = await reg('p@x.th'), g1 = await reg('g1@x.th'), g2 = await reg('g2@x.th');
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [painter.user.id]);
    await call('/api/canvas/today/pixels', { method: 'POST', token: painter.token, body: { set: [[0, 0, 1]], day } });

    await t.test('คนนอกทีมวาดบนแคนวาสหลักไม่ได้ แต่วาดบนเลเยอร์แขกได้', async () => {
      assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: g1.token, body: { set: [[5, 5, 2]], day } })).status, 403);
      assert.deepEqual((await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g1.token, body: { set: [[0, 0, 3], [5, 5, 2]], day } })).data, { used: 2 });
      assert.equal((await call('/api/canvas/today/guest-pixels', { method: 'POST', body: { set: [[1, 1, 1]] } })).status, 401); // ต้องล็อกอิน
      const today = (await call('/api/canvas/today')).data;
      assert.deepEqual(today.pixels, [[1, painter.user.id]]); // แคนวาสหลักไม่เปลี่ยน
      assert.deepEqual(today.guest.sort((a, b) => a[0] - b[0]), [[3, g1.user.id], [(5 * 256 + 5) * 16 + 2, g1.user.id]]);
      assert.ok(today.painters[g1.user.id]); // ชื่อแขกไว้แสดงตอนชี้
    });

    await t.test('แขกวาดทับกันได้ ลบได้เฉพาะของตัวเอง และใช้กติกาเดียวกับแคนวาสหลัก', async () => {
      await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g2.token, body: { set: [[5, 5, 1]], erase: [[0, 0]], day } });
      const rows = (await pool.query(`SELECT x,y,color,user_id FROM guest_pixels ORDER BY x`)).rows;
      assert.deepEqual(rows.map(r => [r.x, r.y, r.color, r.user_id]), [[0, 0, 3, g1.user.id], [5, 5, 1, g2.user.id]]);
      assert.equal((await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g1.token, body: { set: Array.from({ length: 20001 }, (_, i) => [i % 256, (i >> 8) % 256, 1]) } })).status, 400);
      // สีเกินจานสี (จานสีสุ่มได้ 4–16 สี จึงใช้เลขถัดจากสีสุดท้าย)
      const n = (await call('/api/canvas/today')).data.palette.length;
      if (n < 16) assert.equal((await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g1.token, body: { set: [[1, 1, n]], day } })).status, 409);
      assert.equal((await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g1.token, body: { set: [[1, 1, 1]], day: '2020-01-01' } })).status, 409);
    });

    await t.test('ผู้ดูแลล้างเลเยอร์แขกได้ทีละคนหรือทั้งหมด', async () => {
      assert.equal((await call(`/api/admin/canvases/${day}/guest?user=${g1.user.id}`, { method: 'DELETE', token: g1.token })).status, 403);
      assert.deepEqual((await call(`/api/admin/canvases/${day}/guest?user=${g1.user.id}`, { method: 'DELETE', token: admin.token })).data, { removed: 1 });
      assert.deepEqual((await pool.query(`SELECT user_id FROM guest_pixels`)).rows.map(r => r.user_id), [g2.user.id]);
      await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g1.token, body: { set: [[9, 9, 1]], day } });
      assert.deepEqual((await call(`/api/admin/canvases/${day}/guest`, { method: 'DELETE', token: admin.token })).data, { removed: 2 });
      assert.deepEqual((await call('/api/canvas/today')).data.guest, []);
    });

    await t.test('ภาพที่ขาย เล่นย้อน และรายชื่อนักวาดไม่รวมเลเยอร์แขก และเลเยอร์แขกถูกลบเมื่อปิดวัน', async () => {
      await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g1.token, body: { set: [[100, 100, 2]], day } });
      const rp = (await call(`/api/canvases/${day}/replay`)).data;
      assert.equal(rp.count, 1); // มีแค่การบันทึกของนักวาด
      await tick(Date.now() + 864e5);
      const cv = (await pool.query(`SELECT pixel_count FROM canvases WHERE day=$1`, [day])).rows[0];
      assert.equal(cv.pixel_count, 1);
      assert.deepEqual((await pool.query(`SELECT painter_id FROM contributions WHERE day=$1`, [day])).rows.map(r => r.painter_id), [painter.user.id]);
      assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM guest_pixels WHERE day=$1`, [day])).rows[0].n, 0);
    });
  } finally {
    server.close();
    await pool.end();
  }
});
