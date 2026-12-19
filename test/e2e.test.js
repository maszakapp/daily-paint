// ทดสอบทั้งระบบกับ PostgreSQL จริง (Omise จำลอง)
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;
const WH_SECRET = Buffer.from('test-webhook-secret').toString('base64');

test('วาด → ถ่ายภาพ → ซื้อ → จ่าย → แบ่งเงิน → ดาวน์โหลด → ถอนเงิน', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async () => {
  process.env.DATABASE_URL = DB;
  process.env.AUTO_CLOSE = 'on'; // เทสต์นี้ปิดวันด้วยงานเที่ยงคืนแบบเดิม
  process.env.REVENUE_SHARE = 'on'; // เทสต์นี้ตรวจการแบ่งรายได้
  process.env.OMISE_WEBHOOK_SECRET = WH_SECRET;
  process.env.OMISE_SECRET_KEY = 'skey_live_fake';
  process.env.JWT_SECRET = 'test-secret';
  process.env.MIN_PAYOUT_SATANG = '100';
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-'));

  // Omise จำลอง
  const charges = new Map();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.omise.co')) return realFetch(url, opts);
    const u = new URL(url);
    if (opts.method === 'POST' && u.pathname === '/charges') {
      const f = new URLSearchParams(opts.body);
      const ch = { object: 'charge', id: 'chrg_test_' + crypto.randomBytes(4).toString('hex'), amount: +f.get('amount'), currency: 'thb', status: 'pending', paid: false,
        metadata: { order_id: f.get('metadata[order_id]') }, source: { scannable_code: { image: { download_uri: 'https://example.test/qr.png' } } } };
      charges.set(ch.id, ch);
      return new Response(JSON.stringify(ch), { status: 200 });
    }
    const m = u.pathname.match(/^\/charges\/(.+)$/);
    if (m && charges.has(m[1])) return new Response(JSON.stringify(charges.get(m[1])), { status: 200 });
    return new Response(JSON.stringify({ object: 'error', message: 'not found' }), { status: 404 });
  };

  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token, raw, headers } = {}) => {
    const r = await realFetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), ct };
  };

  try {
    const reg = async (email, name) => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123', display_name: name } })).data;
    const admin = await reg('admin@x.th', 'แอดมิน');
    const a = await reg('a@x.th', 'เอ'), b = await reg('b@x.th', 'บี'), buyer = await reg('buy@x.th', 'ผู้ซื้อ');
    // สมัครแล้วไม่มีใครเป็นผู้ดูแล ต้องตั้งผ่านสคริปต์
    assert.equal(admin.user.role, 'buyer');
    const { grantAdmin } = await import('../src/admin.js');
    assert.equal((await grantAdmin('ADMIN@x.th')).role, 'admin');
    assert.equal(a.user.role, 'buyer');

    // ผู้ซื้อวาดไม่ได้
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: buyer.token, body: { set: [[0, 0, 1]] } })).status, 403);
    for (const u of [a, b]) assert.equal((await call(`/api/admin/users/${u.user.id}`, { method: 'PATCH', token: admin.token, body: { role: 'painter' } })).status, 200);

    // A วาด 30, B วาด 20 (ทับของ A 5 จุด)
    const setA = Array.from({ length: 30 }, (_, i) => [i, 0, 2]);
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: setA } })).data.used, 30);
    const setB = Array.from({ length: 20 }, (_, i) => [i + 25, 0, 5]);
    assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: b.token, body: { set: setB } })).data.used, 20);
    // B ลบพิกเซลของ A ไม่ได้
    await call('/api/canvas/today/pixels', { method: 'POST', token: b.token, body: { erase: [[0, 0]] } });
    // ไม่มีโควตาต่อวัน: วาดเพิ่มได้ และตัวนับคือพิกเซลของฉันที่ยังอยู่บนแคนวาส (A ถูก B ทับไป 5 จุด)
    const more = await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: Array.from({ length: 30 }, (_, i) => [i, 5, 1]) } });
    assert.equal(more.status, 200);
    assert.deepEqual(more.data, { used: 55 });
    const today = (await call('/api/canvas/today')).data;
    assert.equal(today.pixels.length, 75);
    assert.equal(today.limit, undefined);

    // ธีมสุ่มมีทั้งไทยและอังกฤษ; สุ่มจานสีใหม่ได้เฉพาะก่อนมีคนวาด
    assert.ok(today.theme && today.theme_en);
    assert.ok(today.palette.length >= 8 && today.palette.length <= 16);
    assert.equal((await call(`/api/admin/canvases/${today.day}/reroll`, { method: 'POST', token: admin.token })).status, 409);
    const tm = new Date(Date.parse(today.day) + 864e5).toISOString().slice(0, 10);
    const rr = await call(`/api/admin/canvases/${tm}/reroll`, { method: 'POST', token: admin.token });
    assert.equal(rr.status, 200);
    assert.ok(rr.data.palette.length >= 8 && rr.data.palette.length <= 16);
    assert.equal((await call(`/api/admin/canvases/${tm}/reroll`, { method: 'POST', token: a.token })).status, 403);
    const th = await call(`/api/admin/canvases/${tm}`, { method: 'PATCH', token: admin.token, body: { theme: 'แมวอวกาศ', theme_en: 'Space cats' } });
    assert.deepEqual([th.data.theme, th.data.theme_en], ['แมวอวกาศ', 'Space cats']);

    // เวลาผ่านไป 1 วัน → ถ่ายภาพและเปิดขาย
    await tick(Date.now() + 864e5);
    const list = (await call('/api/canvases')).data;
    assert.equal(list[0].status, 'on_sale');
    assert.deepEqual(list[0].contributors.map(c => [c.id, c.pixel_count]), [[a.user.id, 55], [b.user.id, 20]]);
    const prev = await call(list[0].preview_url.replace(/^https?:\/\/[^/]+/, ''));
    assert.equal(prev.ct, 'image/png');

    // ซื้อ
    const buy = (await call(`/api/canvases/${today.day}/buy`, { method: 'POST', token: buyer.token })).data;
    assert.ok(buy.qr_image);
    const ch = [...charges.values()][0];

    // webhook ปลอม (ลายเซ็นผิด) ต้องถูกปฏิเสธ
    const evBody = JSON.stringify({ object: 'event', id: 'evnt_test_1', key: 'charge.complete', data: { id: ch.id } });
    assert.equal((await call('/api/webhooks/omise', { method: 'POST', raw: evBody, headers: { 'Omise-Signature': 'ab', 'Omise-Signature-Timestamp': String(Math.floor(Date.now() / 1000)) } })).status, 401);

    // ลูกค้าจ่ายสำเร็จ → Omise ส่ง webhook จริง (ส่งซ้ำ 2 ครั้ง)
    Object.assign(ch, { status: 'successful', paid: true, net: 4767 });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', Buffer.from(WH_SECRET, 'base64')).update(`${ts}.${evBody}`).digest('hex');
    for (let k = 0; k < 2; k++)
      assert.equal((await call('/api/webhooks/omise', { method: 'POST', raw: evBody, headers: { 'Omise-Signature': sig, 'Omise-Signature-Timestamp': ts } })).status, 200);

    const ord = (await call('/api/orders/' + buy.order_id, { token: buyer.token })).data;
    assert.equal(ord.status, 'paid');
    assert.equal(ord.edition_no, 1);

    // เงินแบ่ง 90% ของ 4767 = 4290 ตามสัดส่วน 55:20
    const ea = (await call('/api/me/earnings', { token: a.token })).data, eb = (await call('/api/me/earnings', { token: b.token })).data;
    assert.equal(ea.balance_satang, 3146);
    assert.equal(eb.balance_satang, 1144);
    const sum = (await call('/api/admin/summary', { token: admin.token })).data;
    assert.equal(sum.platform + ea.balance_satang + eb.balance_satang, 4767);

    // ผู้ซื้อได้ภาพ
    const lib = (await call('/api/me/library', { token: buyer.token })).data;
    assert.equal(lib.length, 1);
    const dl = await call(lib[0].download_url.replace(/^https?:\/\/[^/]+/, ''));
    assert.equal(dl.ct, 'image/png');
    assert.ok(dl.data.length > 1000);
    const sharp = (await import('sharp')).default;
    const meta = await sharp(dl.data).metadata();
    assert.equal(meta.width, 2048);
    // โทเคนดาวน์โหลดใช้ล็อกอินไม่ได้
    const dlTok = new URL(lib[0].download_url).searchParams.get('token');
    assert.equal((await call('/api/me', { token: dlTok })).status, 401);
    // คนอื่นดูออเดอร์ไม่ได้
    assert.equal((await call('/api/orders/' + buy.order_id, { token: a.token })).status, 404);

    // ชื่อเริ่มต้นสุ่ม (ไม่เปิดเผยอีเมล); เปลี่ยนได้ครั้งเดียวใน 30 วัน
    assert.match(a.user.display_name, /^artist-\d{5}$/);
    assert.equal((await call('/api/me', { method: 'PATCH', token: a.token, body: { display_name: 'มายด์' } })).data.user.display_name, 'มายด์');
    assert.equal((await call('/api/me', { method: 'PATCH', token: a.token, body: { display_name: 'อีกชื่อ' } })).status, 409);

    // รหัสเชื่อม Aseprite: ใช้วาด/ดูจำนวนพิกเซลได้ แต่ทำรายการอื่นไม่ได้ และยกเลิกได้
    const tok = (await call('/api/me/ase-token', { method: 'POST', token: a.token })).data.token;
    assert.match(tok, /^dp_/);
    const meTxt = (await call('/api/aseprite/me', { token: tok })).data.toString().split('\n');
    assert.equal(meTxt[2], 'painter');
    assert.equal(meTxt[4], '65536'); // ไม่มีโควตา: สคริปต์รุ่นเก่าที่ยังอ่านบรรทัดนี้จะไม่ขึ้นเตือนผิดๆ
    assert.equal((await call('/api/me/payouts', { method: 'POST', token: tok, body: { amount_satang: 100 } })).status, 403);
    assert.equal((await call('/api/me/ase-token', { method: 'POST', token: tok })).status, 403);
    await call('/api/me/ase-token', { method: 'DELETE', token: a.token });
    assert.equal((await call('/api/aseprite/me', { token: tok })).status, 401);

    // ถอนเงิน: ต้องตั้ง PromptPay ก่อน, ถอนเกินยอดไม่ได้, ปฏิเสธแล้วยอดคืน
    assert.equal((await call('/api/me/payouts', { method: 'POST', token: a.token, body: { amount_satang: 2000 } })).status, 409);
    await call('/api/me', { method: 'PATCH', token: a.token, body: { promptpay_id: '081-234-5678', password: 'password123' } });
    assert.equal((await call('/api/me/payouts', { method: 'POST', token: a.token, body: { amount_satang: 99999 } })).status, 409);
    const po = (await call('/api/me/payouts', { method: 'POST', token: a.token, body: { amount_satang: 2000 } })).data;
    assert.equal((await call('/api/me/earnings', { token: a.token })).data.balance_satang, 1146);
    await call(`/api/admin/payouts/${po.id}/rejected`, { method: 'POST', token: admin.token });
    assert.equal((await call('/api/me/earnings', { token: a.token })).data.balance_satang, 3146);
    assert.equal((await call(`/api/admin/payouts/${po.id}/paid`, { method: 'POST', token: admin.token })).status, 409);
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
