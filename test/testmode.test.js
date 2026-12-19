// คีย์โหมดทดสอบ: ผู้ซื้อทั่วไปไม่เห็นและซื้อไม่ได้ ผู้ดูแลยังลองได้ — รัน: TEST_DATABASE_URL=postgres://... npm test (ฐานข้อมูลจะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('ซ่อนช่องทางจ่ายที่ยังเป็นโหมดทดสอบ', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  Object.assign(process.env, {
    DATABASE_URL: DB, AUTO_CLOSE: 'on', REVENUE_SHARE: 'on', JWT_SECRET: 'testmode-secret', PUBLIC_URL: 'https://paint.example',
    OMISE_SECRET_KEY: 'skey_test_x', OMISE_PUBLIC_KEY: 'pkey_test_x',
    STRIPE_SECRET_KEY: '', STRIPE_PUBLISHABLE_KEY: '', PAYPAL_CLIENT_ID: 'pp', PAYPAL_CLIENT_SECRET: 'pp', PAYPAL_MODE: 'live',
  });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-tm-'));
  const realFetch = globalThis.fetch;
  let omiseCharges = 0;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).startsWith('https://api.omise.co/charges') && opts.method === 'POST') {
      omiseCharges++;
      const f = new URLSearchParams(opts.body);
      return new Response(JSON.stringify({ object: 'charge', id: 'chrg_test_' + crypto.randomBytes(3).toString('hex'), status: 'pending', amount: +f.get('amount'), currency: 'thb', metadata: { order_id: f.get('metadata[order_id]') }, source: { scannable_code: { image: { download_uri: 'https://example.test/qr.png' } } } }));
    }
    return realFetch(url, opts);
  };
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const { grantAdmin } = await import('../src/admin.js');
  const { config } = await import('../src/config.js');
  const { dayKey } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await realFetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.21.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  try {
    const painter = await reg('p@x.th'), buyer = await reg('b@x.th');
    await reg('admin@x.th'); await grantAdmin('admin@x.th');
    const admin = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@x.th', password: 'password123' } })).data;
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [painter.user.id]);
    await call('/api/canvas/today/pixels', { method: 'POST', token: painter.token, body: { set: [[0, 0, 1]], day: dayKey() } });
    const day = dayKey();
    await tick(Date.now() + 864e5);

    await t.test('ผู้ซื้อ: ไม่เห็น Omise โหมดทดสอบ แต่เห็น PayPal live และซื้อทาง Omise ไม่ได้', async () => {
      const c = (await call('/api/payments/config', { token: buyer.token })).data;
      assert.deepEqual([c.card, c.promptpay, c.paypal, c.test], [false, false, true, undefined]);
      assert.equal((await call('/api/payments/config')).data.promptpay, false); // ไม่ล็อกอินก็ไม่เห็น
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'promptpay' } })).status, 400);
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token })).status, 400); // ค่าเริ่มต้นคือ PromptPay
      assert.equal(omiseCharges, 0);
    });

    await t.test('ผู้ดูแล: เห็นและลองจ่ายโหมดทดสอบได้ พร้อมป้ายบอกว่าเป็นโหมดทดสอบ', async () => {
      const c = (await call('/api/payments/config', { token: admin.token })).data;
      assert.deepEqual([c.card, c.promptpay, c.test.card, c.test.promptpay, c.test.paypal], [true, true, true, true, false]);
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: admin.token, body: { method: 'promptpay' } });
      assert.equal(r.status, 200);
      assert.equal(omiseCharges, 1);
    });

    await t.test('ออเดอร์ทดสอบที่จ่ายแล้ว: ไม่นับยอดขาย ไม่ได้เลขฉบับ ไม่ใส่รายได้ แต่ดาวน์โหลดได้', async () => {
      const { applyCharge } = await import('../src/payments.js');
      const o = (await pool.query(`SELECT * FROM orders WHERE buyer_id=$1`, [admin.user.id])).rows[0];
      assert.equal(o.test_mode, true);
      await applyCharge({ id: o.omise_charge_id, object: 'charge', status: 'successful', paid: true, amount: o.amount_satang, currency: 'thb', net: o.amount_satang - 100, metadata: { order_id: o.id } });
      const paid = (await pool.query(`SELECT * FROM orders WHERE id=$1`, [o.id])).rows[0];
      assert.deepEqual([paid.status, paid.edition_no], ['paid', null]);
      assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM ledger`)).rows[0].n, 0);
      assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM platform_revenue`)).rows[0].n, 0);
      assert.equal((await call('/api/canvases')).data.find(c => c.day === day).sold, 0);
      const sum = (await call('/api/admin/summary', { token: admin.token })).data;
      assert.deepEqual([sum.sold, sum.gross], [0, 0]);
      assert.equal((await call(`/api/orders/${o.id}`, { token: admin.token })).data.test_mode, true);
      const lib = (await call('/api/me/library', { token: admin.token })).data;
      assert.deepEqual([lib.length, lib[0].test_mode, lib[0].edition_total], [1, true, 0]);
      // คืนเงินออเดอร์ทดสอบได้ ไม่สร้างรายการหักรายได้
      await applyCharge({ id: o.omise_charge_id, object: 'charge', status: 'successful', paid: true, amount: o.amount_satang, currency: 'thb', refunded_amount: o.amount_satang, metadata: { order_id: o.id } });
      assert.equal((await pool.query(`SELECT refunded_satang FROM orders WHERE id=$1`, [o.id])).rows[0].refunded_satang, o.amount_satang);
      assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM ledger`)).rows[0].n, 0);
    });

    await t.test('เปลี่ยนเป็นคีย์ live แล้วผู้ซื้อเห็นเอง; ไม่มีช่องทาง live เลย = ปิดหมด', async () => {
      const save = { ...config };
      Object.assign(config, { omiseSecretKey: 'skey_live_x', omisePublicKey: 'pkey_live_x' });
      let c = (await call('/api/payments/config', { token: buyer.token })).data;
      assert.deepEqual([c.card, c.promptpay], [true, true]);
      Object.assign(config, save, { stripeSecretKey: 'sk_test_x', stripePublishableKey: 'pk_test_x', paypalMode: 'sandbox' });
      c = (await call('/api/payments/config', { token: buyer.token })).data;
      assert.deepEqual([c.card, c.promptpay, c.paypal], [false, false, false]);
      c = (await call('/api/payments/config', { token: admin.token })).data;
      assert.deepEqual([c.card_gateway, c.promptpay_gateway, c.paypal], ['stripe', 'omise', true]);
      Object.assign(config, save);
    });
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
