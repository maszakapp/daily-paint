// ทดสอบจ่ายด้วยบัตร (Omise) และ PayPal ด้วยผู้ให้บริการจำลอง — รัน: TEST_DATABASE_URL=postgres://... npm test (ฐานข้อมูลจะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('จ่ายด้วยบัตรและ PayPal', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  Object.assign(process.env, {
    DATABASE_URL: DB, AUTO_CLOSE: 'on', REVENUE_SHARE: 'on', JWT_SECRET: 'pay-test-secret', MIN_PAYOUT_SATANG: '100',
    PUBLIC_URL: 'https://paint.example', OMISE_SECRET_KEY: 'skey_live_fake', OMISE_PUBLIC_KEY: 'pkey_live_fake',
    OMISE_WEBHOOK_SECRET: Buffer.from('x').toString('base64'),
    PAYPAL_CLIENT_ID: 'pp-client', PAYPAL_CLIENT_SECRET: 'pp-secret', PAYPAL_MODE: 'live', PAYPAL_WEBHOOK_ID: 'WH-TEST',
  });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-pay-'));

  // ---- Omise จำลอง ----
  const charges = new Map();
  let cardMode = 'ok'; // ok | 3ds | declined
  // ---- PayPal จำลอง ----
  const ppOrders = new Map(); // id -> order object
  const ppCalls = { capture: 0, verify: 0 };
  let verifyResult = 'SUCCESS';
  const realFetch = globalThis.fetch;
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.origin === 'https://api.omise.co') {
      if (opts.method === 'POST' && u.pathname === '/charges') {
        const f = new URLSearchParams(opts.body);
        const base = { object: 'charge', id: 'chrg_test_' + crypto.randomBytes(4).toString('hex'), amount: +f.get('amount'), currency: 'thb', metadata: { order_id: f.get('metadata[order_id]') }, refunded_amount: 0 };
        let ch;
        if (f.get('card')) {
          ch = cardMode === 'ok' ? { ...base, status: 'successful', paid: true, net: +f.get('amount') - 180 }
            : cardMode === '3ds' ? { ...base, status: 'pending', paid: false, authorize_uri: 'https://api.omise.co/payments/paym_test/authorize', return_uri: f.get('return_uri') }
            : { ...base, status: 'failed', paid: false, failure_code: 'insufficient_fund' };
        } else ch = { ...base, status: 'pending', paid: false, source: { scannable_code: { image: { download_uri: 'https://example.test/qr.png' } } } };
        charges.set(ch.id, ch);
        return json(ch);
      }
      const m = u.pathname.match(/^\/charges\/(.+)$/);
      if (m && charges.has(m[1])) return json(charges.get(m[1]));
      return json({ object: 'error', message: 'not found' }, 404);
    }
    if (u.origin === 'https://api-m.paypal.com') {
      if (u.pathname === '/v1/oauth2/token') return json({ access_token: 'A21-test', expires_in: 3600 });
      const auth = (opts.headers || {}).Authorization;
      if (auth !== 'Bearer A21-test') return json({ name: 'AUTHENTICATION_FAILURE' }, 401);
      if (u.pathname === '/v1/notifications/verify-webhook-signature') { ppCalls.verify++; return json({ verification_status: verifyResult }); }
      if (opts.method === 'POST' && u.pathname === '/v2/checkout/orders') {
        const b = JSON.parse(opts.body);
        const id = 'PPO' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const o = { id, status: 'CREATED', purchase_units: [{ custom_id: b.purchase_units[0].custom_id, amount: b.purchase_units[0].amount, payments: {} }],
          links: [{ rel: 'payer-action', href: `https://www.paypal.com/checkoutnow?token=${id}` }] };
        ppOrders.set(id, o);
        return json(o, 201);
      }
      const cap = u.pathname.match(/^\/v2\/checkout\/orders\/([A-Z0-9]+)\/capture$/);
      if (cap) {
        const o = ppOrders.get(cap[1]);
        if (!o || o.status !== 'APPROVED') return json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_NOT_APPROVED' }] }, 422);
        ppCalls.capture++;
        const v = o.purchase_units[0].amount.value;
        o.status = 'COMPLETED';
        const cc = o.purchase_units[0].amount.currency_code, fee = cc === 'THB' ? '2.30' : '0.20';
        o.purchase_units[0].payments.captures = [{ id: 'CAP' + o.id, status: 'COMPLETED', amount: { currency_code: cc, value: v },
          seller_receivable_breakdown: { gross_amount: { currency_code: cc, value: v }, paypal_fee: { currency_code: cc, value: fee }, net_amount: { currency_code: cc, value: (Number(v) - Number(fee)).toFixed(2) } } }];
        return json(o, 201);
      }
      const get = u.pathname.match(/^\/v2\/checkout\/orders\/([A-Z0-9]+)$/);
      if (get && ppOrders.has(get[1])) return json(ppOrders.get(get[1]));
      return json({ name: 'RESOURCE_NOT_FOUND' }, 404);
    }
    return realFetch(url, opts);
  };

  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick, reconcilePending } = await import('../src/jobs.js');
  const { config } = await import('../src/config.js');
  const { dayKey } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token, raw, headers } = {}) => {
    const r = await realFetch(base + p, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.19.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, data: ct.includes('json') ? await r.json() : await r.text() };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  const balance = async tok => (await call('/api/me/earnings', { token: tok })).data.balance_satang;
  const ledgerFor = async (orderId) => (await pool.query(`SELECT painter_id, amount_satang, kind FROM ledger WHERE order_id=$1 ORDER BY id`, [orderId])).rows;
  const ppWebhook = ev => call('/api/webhooks/paypal', { method: 'POST', raw: JSON.stringify(ev), headers: {
    'paypal-auth-algo': 'SHA256withRSA', 'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT', 'paypal-transmission-id': crypto.randomUUID(),
    'paypal-transmission-sig': 'sig', 'paypal-transmission-time': new Date().toISOString() } });

  try {
    // นักวาด 1 คน วาดแล้วปิดวันให้เปิดขาย
    const painter = await reg('painter@x.th'), buyer = await reg('buyer@x.th');
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [painter.user.id]);
    await call('/api/canvas/today/pixels', { method: 'POST', token: painter.token, body: { set: [[1, 1, 1], [2, 2, 2]], day: dayKey() } });
    const day = dayKey();
    await tick(Date.now() + 864e5);
    // ราคาตอนนี้ = ราคาเปิดตัว (ช่วงแรกหลังจบแคนวาส)
    const price = (await pool.query(`SELECT COALESCE(launch_price_satang, price_satang) AS p FROM canvases WHERE day=$1`, [day])).rows[0].p;

    await t.test('บอกหน้าเว็บว่าเปิดช่องทางไหนบ้าง และปิดเมื่อไม่ได้ตั้งค่า', async () => {
      const c = (await call('/api/payments/config')).data;
      assert.deepEqual([c.promptpay, c.card, c.paypal, c.omise_public_key], [true, true, true, 'pkey_live_fake']);
      const save = { ...config };
      Object.assign(config, { omisePublicKey: '', paypalClientId: '' });
      const off = (await call('/api/payments/config')).data;
      assert.deepEqual([off.card, off.paypal, off.omise_public_key], [false, false, null]);
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'card', token: 'tokn_test_1' } })).status, 400);
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'paypal' } })).status, 400);
      Object.assign(config, save);
    });

    await t.test('บัตร: ตัดสำเร็จทันที แบ่งรายได้จากยอดสุทธิ และบันทึกค่าธรรมเนียม', async () => {
      cardMode = 'ok';
      const before = await balance(painter.token);
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'card', token: 'tokn_test_ok', amount_satang: 1 } });
      assert.equal(r.status, 200);
      assert.equal(r.data.status, 'paid');
      const o = (await pool.query(`SELECT * FROM orders WHERE id=$1`, [r.data.order_id])).rows[0];
      assert.deepEqual([o.provider, o.amount_satang, o.net_satang, o.fee_satang], ['card', price, price - 180, 180]); // ราคาไม่เชื่อจากหน้าเว็บ
      assert.equal(await balance(painter.token), before + Math.floor((price - 180) * 0.9));
      // ซื้อด้วย token แปลกๆ ไม่ได้
      assert.equal((await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'card', token: '4242424242424242' } })).status, 400);
    });

    await t.test('บัตร: บัตรถูกปฏิเสธ → ออเดอร์ล้มเหลว ไม่มีรายได้', async () => {
      cardMode = 'declined';
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'card', token: 'tokn_test_no' } });
      assert.equal(r.status, 402);
      const o = (await pool.query(`SELECT status FROM orders WHERE provider='card' ORDER BY created_at DESC LIMIT 1`)).rows[0];
      assert.equal(o.status, 'failed');
    });

    await t.test('บัตร: 3-D Secure → พาไปธนาคาร แล้วกลับมาเช็กกับ Omise ก่อนนับว่าจ่ายแล้ว', async () => {
      cardMode = '3ds';
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'card', token: 'tokn_test_3ds' } });
      assert.equal(r.data.status, 'pending');
      assert.match(r.data.authorize_uri, /^https:\/\/api\.omise\.co\//);
      const ch = [...charges.values()].find(c => c.metadata.order_id === r.data.order_id);
      assert.equal(ch.return_uri, `https://paint.example/api/payments/omise/return?order=${r.data.order_id}`);
      // กลับมาก่อนยืนยันสำเร็จ: ยังไม่จ่าย
      let back = await call(`/api/payments/omise/return?order=${r.data.order_id}`);
      assert.equal(back.headers.get('location'), `/#paid=${r.data.order_id}`);
      assert.equal((await pool.query(`SELECT status FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].status, 'pending');
      Object.assign(ch, { status: 'successful', paid: true, net: ch.amount - 180 });
      back = await call(`/api/payments/omise/return?order=${r.data.order_id}`);
      assert.equal((await pool.query(`SELECT status FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].status, 'paid');
      assert.equal((await call('/api/payments/omise/return?order=not-a-uuid')).headers.get('location'), '/#shop');
    });

    let ppOrderOurs, ppId;
    await t.test('PayPal: สร้างออเดอร์ → ผู้ซื้อยืนยัน → กลับมาแล้ว capture ครั้งเดียว', async () => {
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'paypal' } });
      assert.equal(r.status, 200);
      assert.match(r.data.approve_url, /^https:\/\/www\.paypal\.com\//);
      ppOrderOurs = r.data.order_id;
      ppId = (await pool.query(`SELECT paypal_order_id FROM orders WHERE id=$1`, [ppOrderOurs])).rows[0].paypal_order_id;
      assert.equal(ppOrders.get(ppId).purchase_units[0].amount.value, (price / 100).toFixed(2));
      assert.equal(ppOrders.get(ppId).purchase_units[0].amount.currency_code, 'THB');
      // token ไม่ตรง: ไม่ capture
      ppOrders.get(ppId).status = 'APPROVED';
      await call(`/api/payments/paypal/return?order=${ppOrderOurs}&token=WRONG`);
      assert.equal(ppCalls.capture, 0);
      const before = await balance(painter.token);
      const back = await call(`/api/payments/paypal/return?order=${ppOrderOurs}&token=${ppId}&PayerID=X`);
      assert.equal(back.headers.get('location'), `/#paid=${ppOrderOurs}`);
      const o = (await pool.query(`SELECT * FROM orders WHERE id=$1`, [ppOrderOurs])).rows[0];
      assert.deepEqual([o.status, o.provider, o.fee_satang, o.net_satang], ['paid', 'paypal', 230, price - 230]);
      assert.equal(await balance(painter.token), before + Math.floor((price - 230) * 0.9));
      // กลับมาซ้ำ / ถามสถานะซ้ำ ไม่ capture ซ้ำ ไม่แบ่งเงินซ้ำ
      await call(`/api/payments/paypal/return?order=${ppOrderOurs}&token=${ppId}`);
      assert.equal(ppCalls.capture, 1);
      assert.equal((await ledgerFor(ppOrderOurs)).filter(l => l.kind === 'earning').length, 1);
    });

    await t.test('PayPal webhook: ลายเซ็นไม่ผ่านถูกปฏิเสธ, คืนเงินหักรายได้ และเห็นซ้ำไม่หักซ้ำ', async () => {
      const capId = 'CAP' + ppId;
      verifyResult = 'FAILURE';
      assert.equal((await ppWebhook({ id: 'WH-EV-0', event_type: 'PAYMENT.CAPTURE.REFUNDED', resource: { links: [{ rel: 'up', href: `https://api.sandbox.paypal.com/v2/payments/captures/${capId}` }] } })).status, 401);
      verifyResult = 'SUCCESS';
      const before = await balance(painter.token);
      const earned = (await ledgerFor(ppOrderOurs)).find(l => l.kind === 'earning').amount_satang;
      const o = ppOrders.get(ppId);
      o.purchase_units[0].payments.captures[0].status = 'REFUNDED';
      o.purchase_units[0].payments.refunds = [{ id: 'R1', status: 'COMPLETED', amount: { currency_code: 'THB', value: (price / 100).toFixed(2) } }];
      const ev = { id: 'WH-EV-1', event_type: 'PAYMENT.CAPTURE.REFUNDED', resource: { id: 'R1', links: [{ rel: 'up', href: `https://api.sandbox.paypal.com/v2/payments/captures/${capId}` }] } };
      assert.equal((await ppWebhook(ev)).status, 200);
      assert.equal(await balance(painter.token), before - earned);
      assert.equal((await ppWebhook({ ...ev, id: 'WH-EV-2' })).status, 200);
      assert.equal(await balance(painter.token), before - earned);
      assert.equal((await pool.query(`SELECT refunded_satang FROM orders WHERE id=$1`, [ppOrderOurs])).rows[0].refunded_satang, price);
    });

    await t.test('PayPal ดอลลาร์ (เว็บภาษาอังกฤษ): เก็บ USD ตามราคาดอลลาร์ รายได้ยังนับเป็นบาท', async () => {
      const { usdCents } = await import('../src/currency.js');
      const usBuyer = await reg('usbuyer@x.th');
      const cv = (await call('/api/canvases')).data.find(c => c.day === day);
      assert.equal(cv.price_usd_cents, usdCents(cv.price_satang));
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: usBuyer.token, body: { method: 'paypal', currency: 'USD' } });
      assert.equal(r.status, 200);
      assert.deepEqual([r.data.currency, r.data.amount_minor], ['USD', usdCents(r.data.amount_satang)]);
      const id = (await pool.query(`SELECT paypal_order_id FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].paypal_order_id;
      const amt = ppOrders.get(id).purchase_units[0].amount;
      assert.deepEqual([amt.currency_code, amt.value], ['USD', (r.data.amount_minor / 100).toFixed(2)]);
      ppOrders.get(id).status = 'APPROVED';
      await call(`/api/payments/paypal/return?order=${r.data.order_id}&token=${id}&PayerID=X`);
      const o = (await pool.query(`SELECT * FROM orders WHERE id=$1`, [r.data.order_id])).rows[0];
      assert.equal(o.status, 'paid');
      const fee = Math.round(20 * o.amount_satang / o.amount_minor);
      assert.deepEqual([o.currency, o.fee_satang, o.net_satang], ['USD', fee, o.amount_satang - fee]);
      // พร้อมเพย์ขอ USD มาก็ยังเก็บเป็นบาท
      const pp = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: usBuyer.token, body: { method: 'promptpay', currency: 'USD' } });
      const po = (await pool.query(`SELECT currency, amount_minor FROM orders WHERE id=$1`, [pp.data.order_id])).rows[0];
      assert.deepEqual([po.currency, po.amount_minor], ['THB', null]);
    });

    await t.test('PayPal: ยืนยันแล้วแต่ไม่กลับมาที่เว็บ → รอบเช็กอัตโนมัติ capture ให้', async () => {
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'paypal' } });
      const id = (await pool.query(`SELECT paypal_order_id FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].paypal_order_id;
      ppOrders.get(id).status = 'APPROVED';
      await pool.query(`UPDATE orders SET created_at = now() - interval '5 minutes' WHERE id=$1`, [r.data.order_id]);
      await reconcilePending();
      assert.equal((await pool.query(`SELECT status FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].status, 'paid');
      // ยกเลิกที่ PayPal → ออเดอร์ล้มเหลว
      const r2 = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'paypal' } });
      await call(`/api/payments/paypal/return?order=${r2.data.order_id}&cancel=1`);
      assert.equal((await pool.query(`SELECT status FROM orders WHERE id=$1`, [r2.data.order_id])).rows[0].status, 'failed');
    });

    await t.test('PayPal: ยอดเงินจาก PayPal ไม่ตรงกับราคา → ไม่นับว่าจ่ายแล้ว', async () => {
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'paypal' } });
      const id = (await pool.query(`SELECT paypal_order_id FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].paypal_order_id;
      const o = ppOrders.get(id);
      o.purchase_units[0].amount.value = '1.00';
      o.status = 'APPROVED';
      await call(`/api/payments/paypal/return?order=${r.data.order_id}&token=${id}`);
      assert.equal((await pool.query(`SELECT status FROM orders WHERE id=$1`, [r.data.order_id])).rows[0].status, 'pending');
      assert.equal(o.status, 'APPROVED', 'ต้องไม่ตัดเงินเมื่อยอดไม่ตรง');
    });

    await t.test('หน้านโยบายความเป็นส่วนตัวพูดถึงบัตรและ PayPal', async () => {
      const html = (await call('/privacy')).data;
      assert.match(html, /PayPal/);
      assert.match(html, /token/);
    });
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
