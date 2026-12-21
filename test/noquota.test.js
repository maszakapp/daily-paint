// ไม่มีโควตาพิกเซลต่อวัน: วาดได้เกิน 10,000 จุด แต่ยังนับพิกเซลของแต่ละคนบนแคนวาส และยังจำกัดขนาดต่อครั้ง
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('วาดได้ไม่จำกัด แต่ยังนับพิกเซลของแต่ละคน', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async () => {
  process.env.DATABASE_URL = DB;
  process.env.JWT_SECRET = 'noquota-test-secret';
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-noquota-'));
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { grantAdmin } = await import('../src/admin.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token, headers } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  let ipN = 0;
  const reg = async email => (await call('/api/auth/register', { method: 'POST', headers: { 'X-Forwarded-For': `203.0.113.${++ipN}` }, body: { email, password: 'password123' } })).data;
  // พิกเซลที่ n ถึง n+count-1 ของแคนวาส (เรียงทีละแถว)
  const block = (from, count, col) => Array.from({ length: count }, (_, k) => [(from + k) % 256, Math.floor((from + k) / 256), col]);
  try {
    await reg('admin@x.th'); await grantAdmin('admin@x.th');
    const adminTok = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@x.th', password: 'password123' } })).data.token;
    const a = await reg('a@x.th'), b = await reg('b@x.th');
    for (const u of [a, b]) assert.equal((await call(`/api/admin/users/${u.user.id}`, { method: 'PATCH', token: adminTok, body: { role: 'painter' } })).status, 200);

    // คนเดียววาดเกิน 10,000 จุด (โควตาเดิม) ได้
    assert.deepEqual((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: block(0, 20000, 1) } })).data, { used: 20000 });
    assert.deepEqual((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: block(20000, 20000, 2) } })).data, { used: 40000 });
    // ต่อครั้งยังส่งได้ไม่เกิน 20,000 จุด
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: block(40000, 20001, 3) } })).status, 400);
    // ถูกคนอื่นวาดทับ ตัวนับลดลง (ตัวเลขเดียวกับที่ใช้แบ่งรายได้)
    assert.deepEqual((await call('/api/canvas/today/pixels', { method: 'POST', token: b.token, body: { set: block(0, 1000, 3) } })).data, { used: 1000 });
    assert.deepEqual((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: [] } })).data, { used: 39000 });
  } finally {
    server.close();
    await pool.end();
  }
});
