// ทดสอบการแก้ช่องโหว่ (ใช้ PostgreSQL จริง + Omise จำลอง เหมือน e2e.test.js)
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;
const WH_SECRET = Buffer.from('sec-test-webhook-secret').toString('base64');

test('ช่องโหว่ที่แก้แล้วต้องไม่กลับมา', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  process.env.DATABASE_URL = DB;
  process.env.AUTO_CLOSE = 'on'; // เทสต์นี้ปิดวันด้วยงานเที่ยงคืนแบบเดิม
  process.env.REVENUE_SHARE = 'on'; // เทสต์นี้ตรวจการแบ่งรายได้
  process.env.OMISE_WEBHOOK_SECRET = WH_SECRET;
  process.env.OMISE_SECRET_KEY = 'skey_live_fake';
  process.env.JWT_SECRET = 'sec-test-secret';
  process.env.MIN_PAYOUT_SATANG = '100';
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-sec-'));

  // Omise จำลอง: นับจำนวนครั้งที่ถูกเรียก
  const charges = new Map();
  let omiseCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.omise.co')) return realFetch(url, opts);
    omiseCalls++;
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
  const schema = await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  const { createApp } = await import('../src/app.js');
  const { tick, reconcilePending, cleanupJunkCanvases } = await import('../src/jobs.js');
  const { grantAdmin } = await import('../src/admin.js');
  const { dayKey } = await import('../src/day.js');
  const sharp = (await import('sharp')).default;
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token, raw, headers } = {}) => {
    const r = await realFetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  // แต่ละคนสมัครจาก IP ต่างกัน (การสมัครจำกัด 10 ครั้งต่อชั่วโมงต่อ IP)
  let ipN = 0;
  const reg = async email => (await call('/api/auth/register', { method: 'POST', headers: { 'X-Forwarded-For': `192.0.2.${++ipN}` }, body: { email, password: 'password123' } })).data;
  const signWebhook = obj => {
    const raw = JSON.stringify(obj), ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', Buffer.from(WH_SECRET, 'base64')).update(`${ts}.${raw}`).digest('hex');
    return { raw, headers: { 'Omise-Signature': sig, 'Omise-Signature-Timestamp': ts } };
  };
  const balance = async tok => (await call('/api/me/earnings', { token: tok })).data.balance_satang;

  try {
    await t.test('สมัครพร้อมกันหลายคนไม่มีใครได้เป็นผู้ดูแล และชื่อไม่เปิดเผยอีเมล', async () => {
      const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => reg(`race${i}@x.th`)));
      assert.ok(rs.every(r => r.user.role === 'buyer'));
      assert.ok(rs.every(r => /^artist-\d{5}$/.test(r.user.display_name)));
      const x = await reg('<img/src=x/onerror=alert(1)>@x.co');
      assert.doesNotMatch(x.user.display_name, /</);
    });

    const admin = await reg('admin@x.th');
    await grantAdmin('admin@x.th');
    const adminTok = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@x.th', password: 'password123' } })).data.token;
    let a = await reg('a@x.th');
    const b = await reg('b@x.th'), buyer = await reg('buy@x.th');
    for (const u of [a, b]) assert.equal((await call(`/api/admin/users/${u.user.id}`, { method: 'PATCH', token: adminTok, body: { role: 'painter' } })).status, 200);
    assert.equal(admin.user.role, 'buyer');

    await t.test('รหัสเชื่อม Aseprite แลกเป็นโทเคนล็อกอินไม่ได้', async () => {
      const ase = (await call('/api/me/ase-token', { method: 'POST', token: a.token })).data.token;
      const me = await call('/api/me', { token: ase });
      assert.equal(me.status, 403);
      assert.equal(me.data.token, undefined);
      assert.equal((await call('/api/aseprite/me', { token: ase })).status, 200); // ใช้งานปกติยังได้
      assert.equal((await call('/api/me', { token: a.token })).data.token, undefined); // /me ไม่ออกโทเคนใหม่
    });

    await t.test('เปลี่ยนรหัสผ่านแล้วโทเคนเก่าใช้ไม่ได้', async () => {
      const old = a.token;
      const r = await call('/api/me/password', { method: 'POST', token: old, body: { current: 'password123', next: 'newpassword456' } });
      assert.equal(r.status, 200);
      assert.equal((await call('/api/me', { token: old })).status, 401);
      assert.equal((await call('/api/me', { token: r.data.token })).status, 200);
      a = { ...a, token: r.data.token };
      // โทเคนที่ไม่มีเลขรุ่น (ออกก่อนแก้) ใช้ไม่ได้
      const jwt = (await import('jsonwebtoken')).default;
      const legacy = jwt.sign({ sub: a.user.id, role: 'painter' }, 'sec-test-secret', { expiresIn: '1h' });
      assert.equal((await call('/api/me', { token: legacy })).status, 401);
    });

    await t.test('เปลี่ยนเลข PromptPay ต้องใส่รหัสผ่านและเลขต้องถูกรูปแบบ', async () => {
      assert.equal((await call('/api/me', { method: 'PATCH', token: a.token, body: { promptpay_id: '0999999999' } })).status, 403);
      assert.equal((await call('/api/me', { method: 'PATCH', token: a.token, body: { promptpay_id: '0999999999', password: 'wrong-pass' } })).status, 403);
      assert.equal((await call('/api/me', { method: 'PATCH', token: a.token, body: { promptpay_id: '12345', password: 'newpassword456' } })).status, 400);
      const ok = await call('/api/me', { method: 'PATCH', token: a.token, body: { promptpay_id: '081-234-5678', password: 'newpassword456' } });
      assert.equal(ok.status, 200);
      assert.equal(ok.data.user.promptpay_id, '0812345678');
      // ส่งเลขเดิมซ้ำ (เช่นเปลี่ยนแค่ชื่อ) ไม่ต้องใส่รหัสผ่าน
      assert.equal((await call('/api/me', { method: 'PATCH', token: a.token, body: { promptpay_id: '0812345678' } })).status, 200);
    });

    await t.test('ใส่รหัสผิดจาก IP อื่นไม่ทำให้เจ้าของบัญชีถูกล็อก', async () => {
      const attacker = { 'X-Forwarded-For': '203.0.113.9' }, owner = { 'X-Forwarded-For': '198.51.100.7' };
      for (let i = 0; i < 6; i++) await call('/api/auth/login', { method: 'POST', headers: attacker, body: { email: 'b@x.th', password: 'wrong' } });
      assert.equal((await call('/api/auth/login', { method: 'POST', headers: attacker, body: { email: 'b@x.th', password: 'password123' } })).status, 429);
      assert.equal((await call('/api/auth/login', { method: 'POST', headers: owner, body: { email: 'b@x.th', password: 'password123' } })).status, 200);
    });

    await t.test('สร้างแคนวาสย้อนหลังไม่ได้ และวันที่ผิดรูปไม่ทำเซิร์ฟเวอร์ขัดข้อง', async () => {
      const before = (await pool.query('SELECT COUNT(*)::int n FROM canvases')).rows[0].n;
      for (const d of ['2001-01-01', '1970-01-01', '2026-01-01']) assert.equal((await call('/api/aseprite/day?date=' + d)).status, 400);
      assert.equal((await call('/api/aseprite/day?date=2026-02-31')).status, 400);
      assert.equal((await call('/api/canvases/2026-02-31/preview.png')).status, 400);
      assert.equal((await pool.query('SELECT COUNT(*)::int n FROM canvases')).rows[0].n, before);
      // แคนวาสขยะที่มีอยู่แล้ว: ไม่ขึ้นหน้าร้าน และงานเริ่มต้นลบทิ้ง
      await pool.query(`INSERT INTO canvases (day, theme, palette, price_satang, status) VALUES ('2001-01-01','x','{#000000}',4900,'closed')`);
      assert.ok(!(await call('/api/canvases')).data.some(c => c.day === '2001-01-01'));
      assert.equal(await cleanupJunkCanvases(), 1);
      // ผู้ดูแลแก้ได้เฉพาะแคนวาสที่มีอยู่ (ไม่สร้างแคนวาสใหม่ตามวันที่) และราคาต้องอยู่ในช่วง
      assert.equal((await call('/api/admin/canvases/2030-01-01', { method: 'PATCH', token: adminTok, body: { theme: 'x' } })).status, 404);
      assert.equal((await pool.query(`SELECT 1 FROM canvases WHERE day='2030-01-01'`)).rowCount, 0);
      assert.equal((await call(`/api/admin/canvases/${dayKey()}`, { method: 'PATCH', token: adminTok, body: { price_satang: 1e12 } })).status, 400);
    });

    await t.test('แคนวาสไม่เปลี่ยน ตอบ 304 ไม่ต้องโหลดทั้งแผ่น', async () => {
      const r1 = await call('/api/canvas/today');
      const etag = r1.headers.get('etag');
      assert.ok(etag);
      assert.equal((await call('/api/canvas/today', { headers: { 'If-None-Match': etag } })).status, 304);
      assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: [[0, 0, 1]], day: dayKey() } })).status, 200);
      assert.equal((await call('/api/canvas/today', { headers: { 'If-None-Match': etag } })).status, 200);
      // ส่งวันที่ผิด (เช่น กดบันทึกข้ามเที่ยงคืน) ถูกปฏิเสธ
      assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: [[1, 0, 1]], day: '2026-12-18' } })).status, 409);
    });

    // วาด แล้วปิดวัน
    await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: Array.from({ length: 30 }, (_, i) => [i, 3, 2]), day: dayKey() } });
    await call('/api/canvas/today/pixels', { method: 'POST', token: b.token, body: { set: Array.from({ length: 20 }, (_, i) => [i, 9, 3]), day: dayKey() } });
    const day = dayKey();
    assert.equal((await call(`/api/canvases/${day}/live.png`)).status, 200); // ระหว่างวาดยังดูได้
    await tick(Date.now() + 864e5);

    await t.test('ภาพที่ขายเอาไปฟรีไม่ได้', async () => {
      assert.equal((await call(`/api/canvases/${day}/live.png`)).status, 404);
      const prev = await call(`/api/canvases/${day}/preview.png`);
      assert.equal(prev.status, 200);
      const { renderCanvas } = await import('../src/render.js');
      const px = (await pool.query('SELECT x,y,color FROM pixels WHERE day=$1', [day])).rows;
      const pal = (await pool.query('SELECT palette FROM canvases WHERE day=$1', [day])).rows[0].palette;
      const clean = await sharp(await renderCanvas(px, pal, 512)).raw().toBuffer();
      const got = await sharp(prev.data).removeAlpha().raw().toBuffer();
      let diff = 0;
      for (let i = 0; i < clean.length; i++) if (clean[i] !== got[i]) diff++;
      assert.ok(diff / clean.length > 0.05, `ภาพตัวอย่างต้องมีลายน้ำ (ต่าง ${diff})`);
    });

    await t.test('ออเดอร์ที่จ่ายแล้วแต่ webhook ไม่มา ระบบเช็กเองโดยไม่ต้องเปิดหน้าเว็บ', async () => {
      const buy = (await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token })).data;
      const ch = [...charges.values()].find(c => c.metadata.order_id === buy.order_id);
      Object.assign(ch, { status: 'successful', paid: true, net: 4767 });
      assert.equal(await reconcilePending(Date.now() + 30e3), 0); // ยังใหม่เกินไป
      assert.ok(await reconcilePending(Date.now() + 120e3) >= 1);
      assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [buy.order_id])).rows[0].status, 'paid');
      // ออเดอร์ที่ไม่มีเลข charge ค้างเกิน 1 ชั่วโมง → ล้มเหลว
      const stuck = (await pool.query(`INSERT INTO orders (day, buyer_id, amount_satang, created_at) VALUES ($1,$2,4900, now() - interval '2 hours') RETURNING id`, [day, buyer.user.id])).rows[0].id;
      await reconcilePending();
      assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [stuck])).rows[0].status, 'failed');
    });

    await t.test('ถามสถานะออเดอร์ถี่ๆ ไม่ทำให้ยิง Omise ถี่ตาม', async () => {
      const buy = (await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token })).data;
      await pool.query(`UPDATE orders SET created_at = now() - interval '1 minute' WHERE id=$1`, [buy.order_id]);
      const c0 = omiseCalls;
      await Promise.all(Array.from({ length: 50 }, () => call('/api/orders/' + buy.order_id, { token: buyer.token })));
      assert.ok(omiseCalls - c0 <= 1, `เรียก Omise ${omiseCalls - c0} ครั้ง`);
    });

    await t.test('webhook มาก่อนบันทึกเลข charge ก็ยังนับว่าจ่ายแล้ว', async () => {
      const buy = (await call(`/api/canvases/${day}/buy`, { method: 'POST', token: buyer.token })).data;
      const ch = [...charges.values()].find(c => c.metadata.order_id === buy.order_id);
      await pool.query('UPDATE orders SET omise_charge_id=NULL WHERE id=$1', [buy.order_id]);
      Object.assign(ch, { status: 'successful', paid: true, net: 4767 });
      const w = signWebhook({ object: 'event', id: 'evnt_early', key: 'charge.complete', data: { id: ch.id } });
      assert.equal((await call('/api/webhooks/omise', { method: 'POST', raw: w.raw, headers: w.headers })).status, 200);
      assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [buy.order_id])).rows[0].status, 'paid');
    });

    await t.test('คืนเงินแล้วหักรายได้นักวาดและผู้ซื้อดาวน์โหลดไม่ได้', async () => {
      const lib = (await call('/api/me/library', { token: buyer.token })).data;
      const order = (await pool.query(`SELECT * FROM orders WHERE id=$1`, [lib[0].id])).rows[0];
      const ch = charges.get(order.omise_charge_id);
      const balA = await balance(a.token), balB = await balance(b.token);
      const sum0 = (await call('/api/admin/summary', { token: adminTok })).data;
      Object.assign(ch, { refunded_amount: ch.amount, refunded: true });
      const w = signWebhook({ object: 'event', id: 'evnt_refund_1', key: 'refund.create', data: { object: 'refund', id: 'rfnd_1', charge: ch.id } });
      assert.equal((await call('/api/webhooks/omise', { method: 'POST', raw: w.raw, headers: w.headers })).status, 200);
      // ส่งซ้ำด้วยเลขเหตุการณ์ใหม่ ต้องไม่หักซ้ำ
      const w2 = signWebhook({ object: 'event', id: 'evnt_refund_2', key: 'refund.create', data: { object: 'refund', id: 'rfnd_1', charge: ch.id } });
      await call('/api/webhooks/omise', { method: 'POST', raw: w2.raw, headers: w2.headers });
      const earned = (await pool.query(`SELECT painter_id, amount_satang FROM ledger WHERE order_id=$1 AND kind='earning'`, [order.id])).rows;
      const ea = earned.find(e => e.painter_id === a.user.id).amount_satang, eb = earned.find(e => e.painter_id === b.user.id).amount_satang;
      assert.equal(await balance(a.token), balA - ea);
      assert.equal(await balance(b.token), balB - eb);
      const sum1 = (await call('/api/admin/summary', { token: adminTok })).data;
      assert.equal(sum1.refunded - sum0.refunded, order.amount_satang);
      assert.ok(!(await call('/api/me/library', { token: buyer.token })).data.some(x => x.id === order.id));
      assert.equal((await call(lib.find(x => x.id === order.id).download_url.replace(/^https?:\/\/[^/]+/, ''))).status, 404);
    });

    await t.test('ถอนเงินพร้อมกันหลายคำขอ ผ่านได้ครั้งเดียว', async () => {
      const bal = await balance(a.token);
      const rs = await Promise.all(Array.from({ length: 5 }, () => call('/api/me/payouts', { method: 'POST', token: a.token, body: { amount_satang: bal } })));
      assert.equal(rs.filter(r => r.status === 200).length, 1);
      assert.equal(await balance(a.token), 0);
    });

    await t.test('เปิดเซิร์ฟเวอร์ซ้ำไม่สร้างข้อจำกัดของตารางพิกเซลใหม่', async () => {
      const oid = async () => (await pool.query(`SELECT oid FROM pg_constraint WHERE conname='pixels_color_check'`)).rows[0].oid;
      const o1 = await oid();
      await pool.query(schema);
      assert.equal(await oid(), o1);
    });
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
