// ทดสอบ Stripe Checkout ด้วย Stripe จำลอง — รัน: TEST_DATABASE_URL=postgres://... npm test (ฐานข้อมูลจะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;
const WHSEC = 'whsec_test_secret';

test('Stripe Checkout', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  Object.assign(process.env, {
    DATABASE_URL: DB, AUTO_CLOSE: 'on', REVENUE_SHARE: 'on', JWT_SECRET: 'stripe-test-secret', MIN_PAYOUT_SATANG: '100',
    PUBLIC_URL: 'https://paint.example', OMISE_SECRET_KEY: 'skey_live_fake', OMISE_PUBLIC_KEY: 'pkey_live_fake',
    STRIPE_SECRET_KEY: 'sk_live_fake', STRIPE_PUBLISHABLE_KEY: 'pk_live_fake', STRIPE_WEBHOOK_SECRET: WHSEC,
    PAYPAL_CLIENT_ID: '', PAYPAL_CLIENT_SECRET: '',
  });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-stripe-'));

  // ---- Stripe จำลอง: session → payment_intent → charge → balance_transaction ----
  const sessions = new Map();
  const created = [];
  const realFetch = globalThis.fetch;
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  const view = s => ({ ...s, payment_intent: s.pi ? { ...s.pi, latest_charge: s.charge ? { ...s.charge, balance_transaction: s.bt || null } : null } : null });
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.origin === 'https://api.stripe.com') {
      if ((opts.headers || {}).Authorization !== 'Bearer sk_live_fake') return json({ error: { code: 'auth' } }, 401);
      if (opts.method === 'POST' && u.pathname === '/v1/checkout/sessions') {
        const f = new URLSearchParams(opts.body);
        const id = 'cs_test_' + crypto.randomBytes(4).toString('hex');
        const s = { id, object: 'checkout.session', status: 'open', payment_status: 'unpaid', currency: f.get('line_items[0][price_data][currency]'),
          amount_total: +f.get('line_items[0][price_data][unit_amount]'), client_reference_id: f.get('client_reference_id'),
          metadata: { order_id: f.get('metadata[order_id]') }, url: `https://checkout.stripe.com/c/pay/${id}`, pi: null };
        sessions.set(id, s);
        created.push({ form: f, idem: opts.headers['Idempotency-Key'] });
        return json(view(s));
      }
      const m = u.pathname.match(/^\/v1\/checkout\/sessions\/(cs_test_[a-f0-9]+)$/);
      if (m && sessions.has(m[1])) return json(view(sessions.get(m[1])));
      return json({ error: { code: 'resource_missing' } }, 404);
    }
    if (u.origin === 'https://api.omise.co') return json({ object: 'error' }, 404);
    return realFetch(url, opts);
  };
  // ทำให้ session จ่ายสำเร็จ (ยอด, ค่าธรรมเนียม)
  const pay = (s, { amount = s.amount_total, fee = 400 } = {}) => {
    Object.assign(s, { status: 'complete', payment_status: 'paid' });
    s.pi = { id: 'pi_' + s.id, status: 'succeeded', amount_received: amount, metadata: s.metadata };
    s.charge = { id: 'ch_' + s.id, payment_intent: s.pi.id, amount_refunded: 0, disputed: false };
    s.bt = { currency: 'thb', fee, net: amount - fee };
  };
  const sign = (raw, ts = Math.floor(Date.now() / 1000), secret = WHSEC) =>
    `t=${ts},v1=${crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex')}`;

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
    const r = await realFetch(base + p, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.20.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, data: ct.includes('json') ? await r.json() : await r.text() };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  const balance = async tok => (await call('/api/me/earnings', { token: tok })).data.balance_satang;
  const status = async id => (await pool.query(`SELECT status FROM orders WHERE id=$1`, [id])).rows[0].status;
  const sessionOf = async id => sessions.get((await pool.query(`SELECT stripe_session_id FROM orders WHERE id=$1`, [id])).rows[0].stripe_session_id);
  const hook = async ev => { const raw = JSON.stringify(ev); return call('/api/webhooks/stripe', { method: 'POST', raw, headers: { 'Stripe-Signature': sign(raw) } }); };

  try {
    const painter = await reg('p@x.th'), buyer = await reg('b@x.th');
    await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [painter.user.id]);
    await call('/api/canvas/today/pixels', { method: 'POST', token: painter.token, body: { set: [[3, 3, 1]], day: dayKey() } });
    const day = dayKey();
    await tick(Date.now() + 864e5);
    // ราคาตอนนี้ = ราคาเปิดตัว (ช่วงแรกหลังจบแคนวาส)
    const price = (await pool.query(`SELECT COALESCE(launch_price_satang, price_satang) AS p FROM canvases WHERE day=$1`, [day])).rows[0].p;
    const buy = method => call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method } });

    await t.test('มีทั้ง Omise และ Stripe: บัตรใช้ Stripe, PromptPay ใช้ Omise (เปลี่ยนได้ด้วยค่าตั้ง)', async () => {
      let c = (await call('/api/payments/config')).data;
      assert.deepEqual([c.card, c.promptpay, c.card_gateway, c.promptpay_gateway, c.omise_public_key], [true, true, 'stripe', 'omise', null]);
      const save = { ...config };
      config.cardProvider = 'omise';
      c = (await call('/api/payments/config')).data;
      assert.deepEqual([c.card_gateway, c.omise_public_key], ['omise', 'pkey_live_fake']);
      Object.assign(config, { omiseSecretKey: '', omisePublicKey: '' });
      c = (await call('/api/payments/config')).data;
      assert.deepEqual([c.card_gateway, c.promptpay_gateway], ['stripe', 'stripe']); // เหลือ Stripe ตัวเดียว
      Object.assign(config, { stripeSecretKey: '' });
      c = (await call('/api/payments/config')).data;
      assert.deepEqual([c.card, c.promptpay], [false, false]);
      Object.assign(config, save);
    });

    let cardOrder;
    await t.test('บัตรผ่าน Stripe: ไปหน้าจ่ายของ Stripe แล้วกลับมาเช็กก่อนนับว่าจ่ายแล้ว', async () => {
      const r = await buy('card');
      assert.equal(r.status, 200);
      assert.match(r.data.checkout_url, /^https:\/\/checkout\.stripe\.com\//);
      cardOrder = r.data.order_id;
      const c = created.at(-1);
      assert.equal(c.form.get('payment_method_types[0]'), 'card');
      assert.equal(c.form.get('line_items[0][price_data][currency]'), 'thb');
      assert.equal(+c.form.get('line_items[0][price_data][unit_amount]'), price);
      assert.equal(c.idem, `checkout-${cardOrder}`);
      const o = (await pool.query(`SELECT provider, gateway FROM orders WHERE id=$1`, [cardOrder])).rows[0];
      assert.deepEqual([o.provider, o.gateway], ['card', 'stripe']);
      const s = await sessionOf(cardOrder);
      // กลับมาก่อนจ่าย / session_id ไม่ตรง → ยังไม่จ่าย
      await call(`/api/payments/stripe/return?order=${cardOrder}&session_id=${s.id}`);
      assert.equal(await status(cardOrder), 'pending');
      pay(s);
      await call(`/api/payments/stripe/return?order=${cardOrder}&session_id=cs_test_wrong`);
      assert.equal(await status(cardOrder), 'pending');
      const before = await balance(painter.token);
      const back = await call(`/api/payments/stripe/return?order=${cardOrder}&session_id=${s.id}`);
      assert.equal(back.headers.get('location'), `/#paid=${cardOrder}`);
      const p = (await pool.query(`SELECT status, fee_satang, net_satang FROM orders WHERE id=$1`, [cardOrder])).rows[0];
      assert.deepEqual([p.status, p.fee_satang, p.net_satang], ['paid', 400, price - 400]);
      assert.equal(await balance(painter.token), before + Math.floor((price - 400) * 0.9));
    });

    await t.test('PromptPay ผ่าน Stripe: จ่ายช้า แล้ว webhook มายืนยัน', async () => {
      config.promptpayProvider = 'stripe';
      const r = await buy('promptpay');
      assert.equal(created.at(-1).form.get('payment_method_types[0]'), 'promptpay');
      const s = await sessionOf(r.data.order_id);
      Object.assign(s, { status: 'complete', payment_status: 'unpaid' });
      s.pi = { id: 'pi_' + s.id, status: 'requires_action', amount_received: 0, metadata: s.metadata };
      assert.equal((await hook({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: s.id } } })).status, 200);
      assert.equal(await status(r.data.order_id), 'pending'); // ผู้ซื้อยังไม่ได้สแกนจ่าย
      pay(s);
      assert.equal((await hook({ id: 'evt_2', object: 'event', type: 'checkout.session.async_payment_succeeded', data: { object: { id: s.id } } })).status, 200);
      assert.equal(await status(r.data.order_id), 'paid');
      config.promptpayProvider = 'omise';
    });

    await t.test('webhook ลายเซ็นผิดหรือเก่าเกินไปถูกปฏิเสธ', async () => {
      const raw = JSON.stringify({ id: 'evt_bad', object: 'event', type: 'charge.refunded', data: { object: {} } });
      assert.equal((await call('/api/webhooks/stripe', { method: 'POST', raw, headers: { 'Stripe-Signature': sign(raw, undefined, 'whsec_other') } })).status, 400);
      assert.equal((await call('/api/webhooks/stripe', { method: 'POST', raw, headers: { 'Stripe-Signature': sign(raw, Math.floor(Date.now() / 1000) - 3600) } })).status, 400);
      assert.equal((await call('/api/webhooks/stripe', { method: 'POST', raw })).status, 400);
    });

    await t.test('คืนเงินบางส่วน แล้วข้อพิพาท: หักรายได้ตามสัดส่วน เห็นซ้ำไม่หักซ้ำ', async () => {
      const s = await sessionOf(cardOrder);
      const earned = (await pool.query(`SELECT amount_satang FROM ledger WHERE order_id=$1 AND kind='earning'`, [cardOrder])).rows[0].amount_satang;
      const before = await balance(painter.token);
      s.charge.amount_refunded = Math.floor(price / 2);
      const ev = { id: 'evt_r1', object: 'event', type: 'charge.refunded', data: { object: { id: s.charge.id, payment_intent: s.pi.id } } };
      assert.equal((await hook(ev)).status, 200);
      const half = Math.floor((earned * Math.floor(price / 2)) / price);
      assert.equal(await balance(painter.token), before - half);
      await hook({ ...ev, id: 'evt_r2' });
      assert.equal(await balance(painter.token), before - half);
      s.charge.disputed = true;
      await hook({ id: 'evt_d1', object: 'event', type: 'charge.dispute.created', data: { object: { id: 'dp_1', charge: s.charge.id, payment_intent: s.pi.id } } });
      assert.equal(await balance(painter.token), before - earned);
      assert.equal((await pool.query(`SELECT refunded_satang FROM orders WHERE id=$1`, [cardOrder])).rows[0].refunded_satang, price);
    });

    await t.test('บัตรผ่าน Stripe เป็นดอลลาร์ (เว็บภาษาอังกฤษ): ยอดเซ็นต์ตรงราคา ค่าธรรมเนียมและคืนเงินเทียบเป็นบาท', async () => {
      const { usdCents } = await import('../src/currency.js');
      const cents = usdCents(price);
      const r = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'card', currency: 'USD' } });
      assert.equal(r.status, 200);
      assert.deepEqual([r.data.currency, r.data.amount_minor], ['USD', cents]);
      const f = created.at(-1).form;
      assert.deepEqual([f.get('line_items[0][price_data][currency]'), +f.get('line_items[0][price_data][unit_amount]'), f.get('payment_method_types[0]')], ['usd', cents, 'card']);
      const id = r.data.order_id;
      const s = await sessionOf(id);
      // จ่ายยอดดอลลาร์ผิด → ไม่นับ
      pay(s, { amount: cents - 1 });
      await call(`/api/payments/stripe/return?order=${id}&session_id=${s.id}`);
      assert.equal(await status(id), 'pending');
      // จ่ายถูก: Stripe แปลงเป็นบาทเข้าบัญชี (ยอด 8466 สตางค์ ค่าธรรมเนียม 1572)
      pay(s);
      s.bt = { currency: 'thb', amount: 8466, fee: 1572, net: 8466 - 1572 };
      await call(`/api/payments/stripe/return?order=${id}&session_id=${s.id}`);
      const fee = Math.round(price * 1572 / 8466);
      let o = (await pool.query(`SELECT status, currency, amount_minor, fee_satang, net_satang FROM orders WHERE id=$1`, [id])).rows[0];
      assert.deepEqual([o.status, o.currency, o.amount_minor, o.fee_satang, o.net_satang], ['paid', 'USD', cents, fee, price - fee]);
      // คืนเงินครึ่งหนึ่ง (เป็นเซ็นต์) → หักเป็นสตางค์ตามสัดส่วน
      s.charge.amount_refunded = Math.floor(cents / 2);
      await hook({ id: 'evt_usd_r', object: 'event', type: 'charge.refunded', data: { object: { id: s.charge.id, payment_intent: s.pi.id } } });
      o = (await pool.query(`SELECT refunded_satang FROM orders WHERE id=$1`, [id])).rows[0];
      assert.equal(o.refunded_satang, Math.round(Math.floor(cents / 2) * price / cents));
    });

    await t.test('ขอดอลลาร์กับพร้อมเพย์ → เก็บเป็นบาท', async () => {
      // พร้อมเพย์ผ่าน Omise (Omise จำลองตอบผิดพลาด แต่ออเดอร์ถูกสร้างก่อนแล้ว)
      await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'promptpay', currency: 'USD' } });
      const o1 = (await pool.query(`SELECT currency, gateway FROM orders ORDER BY created_at DESC LIMIT 1`)).rows[0];
      assert.deepEqual([o1.currency, o1.gateway], ['THB', 'omise']);
      config.promptpayProvider = 'stripe';
      const r2 = await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token, body: { method: 'promptpay', currency: 'USD' } });
      assert.equal(r2.status, 200);
      assert.deepEqual([created.at(-1).form.get('line_items[0][price_data][currency]'), created.at(-1).form.get('payment_method_types[0]')], ['thb', 'promptpay']);
      config.promptpayProvider = 'omise';
    });

    await t.test('ยอดจาก Stripe ไม่ตรงกับราคา → ไม่นับว่าจ่ายแล้ว; session หมดอายุ → ออเดอร์หมดอายุ', async () => {
      const r = await buy('card');
      const s = await sessionOf(r.data.order_id);
      pay(s, { amount: 100 });
      s.amount_total = 100;
      await call(`/api/payments/stripe/return?order=${r.data.order_id}&session_id=${s.id}`);
      assert.equal(await status(r.data.order_id), 'pending');
      const r2 = await buy('card');
      const s2 = await sessionOf(r2.data.order_id);
      s2.status = 'expired';
      await pool.query(`UPDATE orders SET created_at = now() - interval '5 minutes' WHERE id=$1`, [r2.data.order_id]);
      await reconcilePending();
      assert.equal(await status(r2.data.order_id), 'expired');
      // ยกเลิกที่หน้าจ่าย
      const r3 = await buy('card');
      await call(`/api/payments/stripe/return?order=${r3.data.order_id}&cancel=1`);
      assert.equal(await status(r3.data.order_id), 'failed');
    });
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
