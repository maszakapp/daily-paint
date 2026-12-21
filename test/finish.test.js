// ผู้ดูแลกดจบแคนวาส: ล็อก เปิดขาย เริ่มแผ่นถัดไป + ราคาเปิดตัว 24 ชม. แล้วเป็นราคาปกติ
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('จบแคนวาสและราคาเปิดตัว', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async () => {
  delete process.env.AUTO_CLOSE;
  Object.assign(process.env, { DATABASE_URL: DB, JWT_SECRET: 'finish-test-secret' });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-finish-'));
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const { addDays } = await import('../src/day.js');
  const { START_DAY } = await import('../src/config.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  try {
    const adm = (await call('/api/auth/register', { method: 'POST', body: { email: 'a@x.th', password: 'password123' } })).data;
    const pnt = (await call('/api/auth/register', { method: 'POST', body: { email: 'p@x.th', password: 'password123' } })).data;
    await pool.query(`UPDATE users SET role='admin' WHERE id=$1`, [adm.user.id]);
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [pnt.user.id]);

    const d1 = (await call('/api/canvas/today')).data;
    assert.equal(d1.number, 1);
    // ราคาเริ่มต้น: เปิดตัว 79 บาท แล้ว 149 บาท
    assert.deepEqual([d1.launch_price_satang, d1.regular_price_satang], [7900, 14900]);
    assert.equal(d1.day, START_DAY);
    assert.match(d1.started_on, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: pnt.token, body: { set: [[5, 5, 1], [6, 5, 2]], day: d1.day } })).status, 200);

    // คนที่ไม่ใช่ผู้ดูแลกดจบไม่ได้, ต้องใส่ธีม, จบได้เฉพาะแผ่นที่กำลังวาด
    assert.equal((await call(`/api/admin/canvases/${d1.day}/finish`, { method: 'POST', token: pnt.token, body: { theme: 'x' } })).status, 403);
    assert.equal((await call(`/api/admin/canvases/${d1.day}/finish`, { method: 'POST', token: adm.token, body: { theme: ' ' } })).status, 400);
    assert.equal((await call(`/api/admin/canvases/${addDays(d1.day, 5)}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ป่า' } })).status, 409);
    // ราคาไม่ถูกต้อง
    assert.equal((await call(`/api/admin/canvases/${d1.day}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ป่า', price_satang: 100 } })).status, 400);

    // เลเยอร์แขกของ DAY 1 ถูกลบเมื่อจบแคนวาส
    const g = (await call('/api/auth/register', { method: 'POST', body: { email: 'g@x.th', password: 'password123' } })).data;
    assert.equal((await call('/api/canvas/today/guest-pixels', { method: 'POST', token: g.token, body: { set: [[9, 9, 1]], day: d1.day } })).status, 200);

    // ปุ่มสุ่มธีมและจานสีของแคนวาสถัดไป: เฉพาะผู้ดูแล, ธีมไม่ซ้ำแผ่นล่าสุด, จานสี 4–16 สี
    assert.equal((await call('/api/admin/random-next', { token: pnt.token })).status, 403);
    assert.equal((await call('/api/admin/random-next')).status, 401);
    const sizes = new Set();
    for (let k = 0; k < 40; k++) {
      const r = await call('/api/admin/random-next', { token: adm.token });
      assert.equal(r.status, 200);
      assert.ok(r.data.theme && r.data.theme_en);
      assert.notEqual(r.data.theme, d1.theme);
      assert.ok(r.data.palette.length >= 4 && r.data.palette.length <= 16);
      sizes.add(r.data.palette.length);
    }
    assert.ok(sizes.size >= 4, 'จำนวนสีไม่ตายตัว');
    // จานสีที่ส่งมาไม่ถูกต้อง
    for (const bad of [['#000000', '#ffffff', '#ff0000'], Array(5).fill('#123456'), ['#000000', '#ffffff', '#ff0000', 'red'], 'x', Array.from({ length: 17 }, (_, i) => '#0000' + i.toString(16).padStart(2, '0'))])
      assert.equal((await call(`/api/admin/canvases/${d1.day}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ป่า', palette: bad } })).status, 400);
    assert.equal((await call('/api/canvas/today')).data.number, 1); // ยังไม่จบ

    const nextPal = ['#1A1C2C', '#5d275d', '#ef7d57', '#ffcd75'];
    const fin = await call(`/api/admin/canvases/${d1.day}/finish`, { method: 'POST', token: adm.token,
      body: { theme: 'ป่า', theme_en: 'Forest', price_satang: 14900, launch_price_satang: 7900, palette: nextPal } });
    assert.equal(fin.status, 200, JSON.stringify(fin.data));
    assert.equal(fin.data.finished.status, 'on_sale');
    assert.equal(fin.data.finished.price_satang, 7900); // ราคาเปิดตัว
    assert.equal(fin.data.finished.regular_price_satang, 14900);
    assert.ok(fin.data.finished.launch_ends_at);
    assert.equal(fin.data.finished.sale_ends_at, null); // ขายต่อไปเรื่อยๆ
    assert.equal(fin.data.next.number, 2);
    assert.equal(fin.data.next.theme, 'ป่า');
    assert.equal(fin.data.next.theme_en, 'Forest');
    assert.deepEqual(fin.data.next.palette, nextPal.map(h => h.toLowerCase())); // จานสี 4 สีที่ผู้ดูแลสุ่มไว้
    assert.notDeepEqual(fin.data.finished.palette, fin.data.next.palette); // จานสีของแผ่นที่จบไม่เปลี่ยน
    assert.equal(fin.data.next.status, 'open');
    assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM guest_pixels`)).rows[0].n, 0);

    // แคนวาสปัจจุบันเปลี่ยนเป็น DAY 2 และงานที่ส่งมาด้วยวันของ DAY 1 ถูกปฏิเสธ
    const d2 = (await call('/api/canvas/today')).data;
    assert.equal(d2.number, 2);
    assert.equal(d2.pixels.length, 0);
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: pnt.token, body: { set: [[1, 1, 1]], day: d1.day } })).status, 409);
    const ase = await fetch(base + '/api/aseprite/day').then(r => r.text());
    assert.equal(ase.split('\n')[1], '2');
    // กดจบซ้ำที่ DAY 1 ไม่ได้
    assert.equal((await call(`/api/admin/canvases/${d1.day}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ทะเล' } })).status, 409);

    // ร้านภาพ: ราคาเปิดตัว และหลัง 24 ชม. เป็นราคาปกติ ส่วนการขายยังเปิดอยู่
    let shop = (await call('/api/canvases')).data;
    assert.equal(shop.length, 1);
    assert.equal(shop[0].price_satang, 7900);
    await pool.query(`UPDATE canvases SET locked_at = now() - interval '25 hours' WHERE day=$1`, [d1.day]);
    await tick(Date.now() + 30 * 864e5);
    shop = (await call('/api/canvases')).data;
    assert.equal(shop[0].status, 'on_sale');
    assert.equal(shop[0].price_satang, 14900);
    assert.equal(shop[0].launch_ends_at, null);
    // DAY 2 ยังเปิดอยู่หลังผ่านไปหลายวัน
    assert.equal((await call('/api/canvas/today')).data.number, 2);

    // แก้ราคาของภาพที่ขายอยู่ได้ แต่แก้ธีมไม่ได้
    const p = await call(`/api/admin/canvases/${d1.day}`, { method: 'PATCH', token: adm.token, body: { price_satang: 12900, launch_price_satang: null } });
    assert.equal(p.status, 200);
    assert.equal(p.data.price_satang, 12900);
    assert.equal(p.data.launch_price_satang, null);
    assert.equal((await call(`/api/admin/canvases/${d1.day}`, { method: 'PATCH', token: adm.token, body: { theme: 'ใหม่' } })).status, 409);

    // จานสีของแผ่นที่จบแล้วและแผ่นปัจจุบันดาวน์โหลดได้ ส่วนแผ่นที่ยังไม่มีไม่ได้
    assert.equal((await fetch(`${base}/api/canvases/${d1.day}/palette.hex`)).status, 200);
    assert.equal((await fetch(`${base}/api/canvases/${d2.day}/palette.hex`)).status, 200);
    assert.equal((await fetch(`${base}/api/canvases/${addDays(d2.day, 1)}/palette.hex`)).status, 404);

    // แผ่นถัดไปที่สร้างไว้ล่วงหน้าแล้ว (ยังไม่มีคนวาด) ถูกนำมาใช้ ไม่ข้ามเลข
    await pool.query(`INSERT INTO canvases (day, theme, palette, price_satang) VALUES ($1,'เก่า',$2,9900)`, [addDays(d2.day, 1), ['#000000', '#ffffff']]);
    const f2 = await call(`/api/admin/canvases/${d2.day}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ทะเล' } });
    assert.equal(f2.status, 200);
    assert.equal(f2.data.finished.status, 'closed'); // ไม่มีใครวาด จึงไม่เปิดขาย
    assert.equal(f2.data.next.number, 3);
    assert.equal(f2.data.next.theme, 'ทะเล');
    assert.ok(f2.data.next.palette.length >= 4 && f2.data.next.palette.length <= 16); // ไม่ส่งจานสีมา: สุ่มใหม่ 4–16 สี
    assert.equal(f2.data.next.palette_src, null);

    // จานสีจาก Lospec: ดึงชุดเดียวจากลิงก์ที่ผู้ดูแลวาง (จำลองเซิร์ฟเวอร์ Lospec)
    const realFetch = globalThis.fetch, asked = [];
    globalThis.fetch = async (url, opts) => {
      if (!String(url).startsWith('https://lospec.com/')) return realFetch(url, opts);
      asked.push(String(url));
      const slug = String(url).match(/palette-list\/(.+)\.json$/)[1];
      if (slug === 'tiny-4') return Response.json({ name: 'Tiny 4', author: 'someone', colors: ['0f0f1b', '565a75', 'c6b7be', 'fafbf6'] });
      if (slug === 'big-32') return Response.json({ name: 'Big', author: 'x', colors: Array.from({ length: 32 }, (_, i) => (i * 4000).toString(16).padStart(6, '0')) });
      return Response.json({ error: 'file not found' }, { status: 404 });
    };
    try {
      assert.equal((await call('/api/admin/lospec?p=tiny-4', { token: pnt.token })).status, 403);
      const lp = await call('/api/admin/lospec?p=' + encodeURIComponent('https://lospec.com/palette-list/tiny-4'), { token: adm.token });
      assert.equal(lp.status, 200, JSON.stringify(lp.data));
      assert.deepEqual([lp.data.name, lp.data.author, lp.data.palette], ['Tiny 4', 'someone', ['#0f0f1b', '#565a75', '#c6b7be', '#fafbf6']]);
      assert.equal((await call('/api/admin/lospec?p=nope', { token: adm.token })).status, 404);
      assert.equal((await call('/api/admin/lospec?p=big-32', { token: adm.token })).status, 400); // เกิน 16 สี
      assert.equal((await call('/api/admin/lospec?p=' + encodeURIComponent('https://evil.example/palette-list/x'), { token: adm.token })).status, 400);
      const d3 = f2.data.next.day;
      assert.equal((await call(`/api/admin/canvases/${d3}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ฝน', lospec: 'big-32' } })).status, 400);
      const f3 = await call(`/api/admin/canvases/${d3}/finish`, { method: 'POST', token: adm.token, body: { theme: 'ฝน', lospec: 'tiny-4', palette: ['#000000', '#111111', '#222222', '#333333'] } });
      assert.equal(f3.status, 200, JSON.stringify(f3.data));
      assert.deepEqual(f3.data.next.palette, ['#0f0f1b', '#565a75', '#c6b7be', '#fafbf6']); // ใช้จานสีจาก Lospec ที่เซิร์ฟเวอร์ดึงเอง
      assert.deepEqual(f3.data.next.palette_src, { name: 'Tiny 4', author: 'someone', url: 'https://lospec.com/palette-list/tiny-4' });
      assert.ok(asked.every(u => /^https:\/\/lospec\.com\/palette-list\/[a-z0-9-]+\.json$/.test(u)));
      assert.equal((await call('/api/canvas/today')).data.palette_src.name, 'Tiny 4');
    } finally { globalThis.fetch = realFetch; }

    // ฐานข้อมูลเดิมที่ยังไม่มีราคาเปิดตัว: แคนวาสที่เปิดอยู่เปลี่ยนเป็น 99/149 บาท ส่วนภาพที่ขายแล้วไม่เปลี่ยน
    await pool.query(`ALTER TABLE canvases DROP COLUMN launch_price_satang`);
    await pool.query(`UPDATE canvases SET price_satang=4900`);
    await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    const rows = (await pool.query(`SELECT status, price_satang, launch_price_satang FROM canvases ORDER BY day`)).rows;
    for (const r of rows) assert.deepEqual([r.price_satang, r.launch_price_satang], r.status === 'open' ? [14900, 7900] : [4900, null]);
    // ฐานข้อมูลที่เคยตั้งราคาเปิดตัว 99 บาทไว้แล้ว: แคนวาสที่เปิดอยู่เปลี่ยนเป็น 79 บาทครั้งเดียว
    await pool.query(`UPDATE canvases SET launch_price_satang=9900 WHERE status='open'`);
    await pool.query(`DELETE FROM app_settings WHERE key='migration:launch_79'`);
    await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    assert.equal((await pool.query(`SELECT launch_price_satang FROM canvases WHERE status='open' LIMIT 1`)).rows[0].launch_price_satang, 7900);
    await pool.query(`UPDATE canvases SET launch_price_satang=9900 WHERE status='open'`); // ผู้ดูแลตั้ง 99 เองภายหลัง
    await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    assert.equal((await pool.query(`SELECT launch_price_satang FROM canvases WHERE status='open' LIMIT 1`)).rows[0].launch_price_satang, 9900);
    // รันซ้ำแล้วไม่เปลี่ยนราคาที่ผู้ดูแลตั้งไว้
    await pool.query(`UPDATE canvases SET price_satang=20000 WHERE status='open'`);
    await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    assert.equal((await pool.query(`SELECT price_satang FROM canvases WHERE status='open' LIMIT 1`)).rows[0].price_satang, 20000);
  } finally {
    server.close();
    await pool.end();
  }
});
