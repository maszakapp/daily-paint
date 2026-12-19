// สิทธิ์การใช้ภาพ 2 แบบ: ใช้ส่วนตัว (ราคาเปิดตัว/ปกติ) และเชิงพาณิชย์ (ราคาเดียว) — รัน: TEST_DATABASE_URL=postgres://... npm test (ฐานข้อมูลจะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('สิทธิ์ใช้ส่วนตัวและเชิงพาณิชย์', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  Object.assign(process.env, {
    DATABASE_URL: DB, AUTO_CLOSE: 'on', JWT_SECRET: 'licence-secret', PUBLIC_URL: 'https://paint.example',
    OMISE_SECRET_KEY: 'skey_live_x', OMISE_PUBLIC_KEY: 'pkey_live_x',
    STRIPE_SECRET_KEY: '', STRIPE_PUBLISHABLE_KEY: '', PAYPAL_CLIENT_ID: '', PAYPAL_CLIENT_SECRET: '',
  });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-lic-'));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).startsWith('https://api.omise.co/charges') && opts.method === 'POST') {
      const f = new URLSearchParams(opts.body);
      return new Response(JSON.stringify({ object: 'charge', id: 'chrg_' + crypto.randomBytes(3).toString('hex'), status: 'pending', amount: +f.get('amount'), currency: 'thb', metadata: { order_id: f.get('metadata[order_id]') }, source: { scannable_code: { image: { download_uri: 'https://example.test/qr.png' } } } }));
    }
    return realFetch(url, opts);
  };
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const { grantAdmin } = await import('../src/admin.js');
  const { dayKey } = await import('../src/day.js');
  const { applyCharge } = await import('../src/payments.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await realFetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.22.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  const pay = async o => applyCharge({ id: o.omise_charge_id, object: 'charge', status: 'successful', paid: true, amount: o.amount_satang, currency: 'thb', net: o.amount_satang - 100, metadata: { order_id: o.id } });
  try {
    const painter = await reg('p@x.th'), buyer = await reg('b@x.th');
    await reg('admin@x.th'); await grantAdmin('admin@x.th');
    const admin = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@x.th', password: 'password123' } })).data;
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [painter.user.id]);
    await pool.query(`UPDATE users SET display_name='Nok' WHERE id=$1`, [buyer.user.id]);
    const day = dayKey();
    await call('/api/canvas/today/pixels', { method: 'POST', token: painter.token, body: { set: [[0, 0, 1]], day } });

    await t.test('ผู้ดูแลตั้งราคาเชิงพาณิชย์ของแคนวาสได้ ค่าเริ่มต้น 499 บาท', async () => {
      let c = (await call(`/api/admin/canvases/${day}`, { token: admin.token })).data;
      assert.equal(c.commercial_price_satang, 49900);
      assert.equal((await call(`/api/admin/canvases/${day}`, { method: 'PATCH', token: admin.token, body: { commercial_price_satang: 59900 } })).status, 200);
      c = (await call(`/api/admin/canvases/${day}`, { token: admin.token })).data;
      assert.equal(c.commercial_price_satang, 59900);
      await call(`/api/admin/canvases/${day}`, { method: 'PATCH', token: admin.token, body: { commercial_price_satang: 49900 } });
    });

    await tick(Date.now() + 864e5);
    const cv = (await call('/api/canvases')).data.find(c => c.day === day);

    await t.test('ภาพจำลอง: mock.png ไม่มีลายน้ำ ขนาดเล็ก 128 ภาพหลักในร้านยังมีลายน้ำ 512', async () => {
      const sharp = (await import('sharp')).default;
      const r = await realFetch(`${base}/api/canvases/${day}/mock.png`);
      assert.equal(r.status, 200);
      const m = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
      assert.deepEqual([m.width, m.height], [128, 128]);
      const p = await sharp(Buffer.from(await (await realFetch(`${base}/api/canvases/${day}/preview.png`)).arrayBuffer())).metadata();
      assert.equal(p.width, 512);
      // แคนวาสที่ยังวาดอยู่ไม่มี mock.png
      const { currentDay } = await import('../src/jobs.js');
      assert.equal((await realFetch(`${base}/api/canvases/${await currentDay()}/mock.png`)).status, 404);
    });

    await t.test('ซื้อแบบใช้ส่วนตัวได้ราคาเปิดตัว แบบเชิงพาณิชย์ได้ 499 บาท สิทธิ์ผิดถูกปฏิเสธ', async () => {
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'promptpay', licence: 'resale' } })).status, 400);
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'promptpay', licence: 'commercial', amount_satang: 100 } })).status, 200);
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'promptpay' } })).status, 200);
      const rows = (await pool.query(`SELECT licence, amount_satang FROM orders WHERE buyer_id=$1 ORDER BY licence`, [buyer.user.id])).rows;
      assert.deepEqual(rows.map(r => [r.licence, r.amount_satang]), [['commercial', 49900], ['personal', cv.price_satang]]);
    });

    await t.test('คลังภาพบอกสิทธิ์ ชื่อผู้ซื้อ เลขออเดอร์ และมีหน้าใบอนุญาต', async () => {
      for (const o of (await pool.query(`SELECT * FROM orders WHERE buyer_id=$1 ORDER BY id`, [buyer.user.id])).rows) await pay(o);
      const lib = (await call('/api/me/library', { token: buyer.token })).data;
      assert.equal(lib.length, 2);
      const com = lib.find(r => r.licence === 'commercial'), per = lib.find(r => r.licence === 'personal');
      assert.ok(com && per);
      assert.equal(com.buyer_name, 'Nok');
      const page = (await call(new URL(com.licence_url).pathname + new URL(com.licence_url).search)).data;
      assert.match(page, /Commercial licence/);
      assert.match(page, /Nok/);
      assert.match(page, new RegExp(`#${com.order_id ?? com.id}`));
      const page2 = (await call(new URL(per.licence_url).pathname + new URL(per.licence_url).search)).data;
      assert.match(page2, /Personal licence/);
      assert.equal((await call('/api/licence?token=nope')).status, 401);
    });

    await t.test('ชื่อผู้ซื้อในหน้าใบอนุญาตถูก escape', async () => {
      await pool.query(`UPDATE users SET display_name='<script>x</script>' WHERE id=$1`, [buyer.user.id]);
      const com = (await call('/api/me/library', { token: buyer.token })).data.find(r => r.licence === 'commercial');
      const page = (await call(new URL(com.licence_url).pathname + new URL(com.licence_url).search)).data;
      assert.ok(!page.includes('<script>x'));
    });
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
