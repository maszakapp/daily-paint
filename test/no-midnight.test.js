// แคนวาสไม่ปิดเองตอนเที่ยงคืน (ค่าเริ่มต้น): วาดต่อได้หลายวันด้วยจานสีเดิม
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('แคนวาสไม่ปิดเองตอนเที่ยงคืน', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async () => {
  delete process.env.AUTO_CLOSE;
  Object.assign(process.env, { DATABASE_URL: DB, JWT_SECRET: 'nomid-test-secret' });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-nomid-'));
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick, ensureCanvas } = await import('../src/jobs.js');
  const { dayKey, addDays } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null), text: r.headers.get('content-type')?.includes('text/plain') ? await r.text().catch(() => '') : '' };
  };
  try {
    const reg = (await call('/api/auth/register', { method: 'POST', body: { email: 'p@x.th', password: 'password123' } })).data;
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [reg.user.id]);
    const first = (await call('/api/canvas/today')).data;
    assert.equal(first.day, dayKey());
    assert.equal(first.ends_at, null); // ไม่มีเวลาปิด หน้าเว็บจึงไม่แสดงนับถอยหลัง
    await call('/api/canvas/today/pixels', { method: 'POST', token: reg.token, body: { set: [[1, 1, 1]], day: first.day } });
    // แคนวาสของวันถัดไปที่เคยสร้างล่วงหน้าก็ไม่แย่งที่ แคนวาสปัจจุบันคือที่เปิดอยู่เก่าที่สุด
    await ensureCanvas(addDays(dayKey(), 1));

    // ผ่านไป 3 วัน งานอัตโนมัติไม่ปิด DAY 1
    await tick(Date.now() + 3 * 864e5);
    const cv = (await pool.query(`SELECT status FROM canvases WHERE day=$1`, [first.day])).rows[0];
    assert.equal(cv.status, 'open');
    const now = (await call('/api/canvas/today')).data;
    assert.deepEqual([now.day, now.palette], [first.day, first.palette]); // แคนวาสเดิม จานสีเดิม
    assert.equal(now.pixels.length, 1);
    // บันทึกต่อได้ด้วยวันที่ของแคนวาส (สคริปต์ Aseprite ก็ได้วันที่เดียวกัน)
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: reg.token, body: { set: [[2, 2, 2]], day: first.day } })).status, 200);
    const me = await fetch(base + '/api/aseprite/me', { headers: { Authorization: 'Bearer ' + reg.token } }).then(r => r.text());
    assert.equal(me.split('\n')[0], first.day);
    const ad = await fetch(base + '/api/aseprite/day').then(r => r.text());
    assert.equal(ad.split('\n')[0], first.day);
  } finally {
    server.close();
    await pool.end();
  }
});
