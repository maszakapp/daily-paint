// ทดสอบเข้าสู่ระบบด้วย Google (Google จำลอง) — รัน: TEST_DATABASE_URL=postgres://... npm test (ฐานข้อมูลจะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;
const CLIENT_ID = 'test-client.apps.googleusercontent.com';

test('เข้าสู่ระบบด้วย Google', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  process.env.DATABASE_URL = DB;
  process.env.REVENUE_SHARE = 'on'; // เทสต์นี้ตรวจการแบ่งรายได้
  process.env.OMISE_SECRET_KEY = 'skey_live_fake';
  process.env.JWT_SECRET = 'google-test-secret';
  process.env.MIN_PAYOUT_SATANG = '100';
  process.env.PUBLIC_URL = 'https://paint.example';
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  process.env.GOOGLE_CLIENT_SECRET = 'test-secret-value';
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-g-'));

  // Google จำลอง: token endpoint ตรวจ PKCE แล้วคืน id_token ตามบัญชีที่ตั้งไว้ใน next
  const codes = new Map(); // code -> { challenge, claims }
  let next = null;
  const realFetch = globalThis.fetch;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url) !== 'https://oauth2.googleapis.com/token') return realFetch(url, opts);
    const f = new URLSearchParams(opts.body);
    const c = codes.get(f.get('code'));
    const want = c && crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url');
    if (!c || want !== c.challenge || f.get('client_id') !== CLIENT_ID || f.get('redirect_uri') !== 'https://paint.example/api/auth/google/callback')
      return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    codes.delete(f.get('code'));
    return new Response(JSON.stringify({ id_token: `${b64({ alg: 'RS256' })}.${b64(c.claims)}.sig` }), { status: 200 });
  };

  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { grantAdmin } = await import('../src/admin.js');
  const { config } = await import('../src/config.js');
  const jwt = (await import('jsonwebtoken')).default;
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token, headers } = {}) => {
    const r = await realFetch(base + p, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, data: ct.includes('json') ? await r.json() : await r.text() };
  };

  // เล่นทั้งขั้นตอน: กดปุ่ม → Google ตอบกลับ → ได้ # กลับมาที่หน้าเว็บ
  const googleLogin = async (claims, { tamperState = false, tamperNonce = false } = {}) => {
    const s = await call('/api/auth/google/start');
    assert.equal(s.status, 302);
    const loc = new URL(s.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    const p = loc.searchParams;
    assert.equal(p.get('client_id'), CLIENT_ID);
    assert.equal(p.get('code_challenge_method'), 'S256');
    assert.equal(p.get('redirect_uri'), 'https://paint.example/api/auth/google/callback');
    const cookie = s.headers.get('set-cookie').split(';')[0];
    assert.match(s.headers.get('set-cookie'), /HttpOnly/);
    const code = 'code_' + crypto.randomBytes(6).toString('hex');
    codes.set(code, { challenge: p.get('code_challenge'), claims: {
      iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600,
      nonce: tamperNonce ? 'other' : p.get('nonce'), email_verified: true, ...claims } });
    const cb = await call(`/api/auth/google/callback?state=${tamperState ? 'x' + p.get('state') : p.get('state')}&code=${code}`, { headers: { Cookie: cookie } });
    assert.equal(cb.status, 302);
    return new URLSearchParams(new URL(cb.headers.get('location'), base).hash.slice(1));
  };

  try {
    await t.test('ไม่ตั้งค่า Google = ไม่แสดงปุ่ม', async () => {
      assert.equal((await call('/api/auth/config')).data.google, true);
      const saved = config.googleClientId;
      config.googleClientId = '';
      assert.equal((await call('/api/auth/config')).data.google, false);
      assert.equal((await call('/api/auth/google/start')).status, 404);
      config.googleClientId = saved;
    });

    await t.test('บัญชีใหม่จาก Google เป็นผู้ซื้อ ไม่มีรหัสผ่าน', async () => {
      const h = await googleLogin({ sub: 'g-new-1', email: 'New@Gmail.com' });
      const tok = h.get('login');
      assert.ok(tok);
      const me = (await call('/api/me', { token: tok })).data.user;
      assert.equal(me.role, 'buyer');
      assert.equal(me.email, 'new@gmail.com');
      assert.equal(me.has_password, false);
      assert.equal(me.google, true);
      // รหัสผ่านอะไรก็ล็อกอินไม่ได้
      assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'new@gmail.com', password: 'whatever123' } })).status, 401);
      // ล็อกอินซ้ำได้บัญชีเดิม
      const again = await googleLogin({ sub: 'g-new-1', email: 'new@gmail.com' });
      assert.equal((await call('/api/me', { token: again.get('login') })).data.user.id, me.id);
    });

    await t.test('ตั้งรหัสผ่านครั้งแรกได้เฉพาะหลังเพิ่งล็อกอินด้วย Google', async () => {
      const h = await googleLogin({ sub: 'g-pw', email: 'pw@gmail.com' });
      const me = (await call('/api/me', { token: h.get('login') })).data.user;
      const u = (await pool.query('SELECT token_ver FROM users WHERE id=$1', [me.id])).rows[0];
      const stale = jwt.sign({ sub: me.id, tv: u.token_ver, amr: 'google', iat: Math.floor(Date.now() / 1000) - 3600 }, 'google-test-secret');
      assert.equal((await call('/api/me/password', { method: 'POST', token: stale, body: { next: 'brandnew123' } })).status, 403);
      const r = await call('/api/me/password', { method: 'POST', token: h.get('login'), body: { next: 'brandnew123' } });
      assert.equal(r.status, 200);
      assert.equal(r.data.user.has_password, true);
      assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'pw@gmail.com', password: 'brandnew123' } })).status, 200);
      // ยังไม่มีรหัสผ่าน → เปลี่ยน PromptPay ไม่ได้
      const h2 = await googleLogin({ sub: 'g-nopw', email: 'nopw@gmail.com' });
      assert.equal((await call('/api/me', { method: 'PATCH', token: h2.get('login'), body: { promptpay_id: '0812345678' } })).status, 403);
    });

    await t.test('ผูกกับบัญชีรหัสผ่านเดิม: ตัดทุกอย่างที่คนเดิมอาจตั้งไว้', async () => {
      // มีคนสมัครด้วยอีเมลนี้ไว้ก่อน (อาจไม่ใช่เจ้าของจริง) ตั้ง PromptPay, รหัส Aseprite และขอถอนเงิน
      const reg = (await call('/api/auth/register', { method: 'POST', body: { email: 'owner@gmail.com', password: 'squatter123' } })).data;
      await pool.query(`UPDATE users SET role='painter' WHERE id=$1`, [reg.user.id]);
      await call('/api/me', { method: 'PATCH', token: reg.token, body: { promptpay_id: '0899999999', password: 'squatter123' } });
      const ase = (await call('/api/me/ase-token', { method: 'POST', token: reg.token })).data.token;
      await pool.query(`INSERT INTO ledger (painter_id, amount_satang, kind) VALUES ($1, 500, 'earning')`, [reg.user.id]);
      assert.equal((await call('/api/me/payouts', { method: 'POST', token: reg.token, body: { amount_satang: 500 } })).status, 200);

      const h = await googleLogin({ sub: 'g-owner', email: 'owner@gmail.com' });
      assert.equal(h.get('linked'), '1');
      const tok = h.get('login');
      const me = (await call('/api/me', { token: tok })).data.user;
      assert.equal(me.id, reg.user.id);
      assert.equal(me.role, 'painter'); // สิทธิ์เดิมคงอยู่
      assert.equal(me.promptpay_id, null);
      assert.equal(me.has_password, false);
      assert.equal((await call('/api/me', { token: reg.token })).status, 401); // โทเคนเก่าใช้ไม่ได้
      assert.equal((await call('/api/aseprite/me', { token: ase })).status, 401); // รหัส Aseprite ถูกลบ
      assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'owner@gmail.com', password: 'squatter123' } })).status, 401);
      const e = (await call('/api/me/earnings', { token: tok })).data;
      assert.equal(e.balance_satang, 500); // คำขอถอนถูกยกเลิก เงินคืนเข้าบัญชี
      assert.equal(e.payouts[0].status, 'rejected');
    });

    await t.test('Google ไม่ให้สิทธิ์ผู้ดูแล แต่ผู้ดูแลเดิมยังเป็นผู้ดูแล', async () => {
      await call('/api/auth/register', { method: 'POST', body: { email: 'boss@gmail.com', password: 'password123' } });
      await grantAdmin('boss@gmail.com');
      const h = await googleLogin({ sub: 'g-boss', email: 'boss@gmail.com' });
      assert.equal((await call('/api/me', { token: h.get('login') })).data.user.role, 'admin');
      const n = await googleLogin({ sub: 'g-x', email: 'x@gmail.com' });
      assert.equal((await call('/api/me', { token: n.get('login') })).data.user.role, 'buyer');
    });

    await t.test('ปฏิเสธเมื่อ state/nonce/aud ผิด, อีเมลไม่ยืนยัน, หรือไม่มีคุกกี้', async () => {
      assert.equal((await googleLogin({ sub: 'g-s', email: 's@gmail.com' }, { tamperState: true })).get('autherr'), 'state');
      assert.equal((await googleLogin({ sub: 'g-n', email: 'n@gmail.com' }, { tamperNonce: true })).get('autherr'), 'google');
      assert.equal((await googleLogin({ sub: 'g-a', email: 'a@gmail.com', aud: 'someone-else' })).get('autherr'), 'google');
      assert.equal((await googleLogin({ sub: 'g-i', email: 'i@gmail.com', iss: 'https://evil.example' })).get('autherr'), 'google');
      assert.equal((await googleLogin({ sub: 'g-u', email: 'u@gmail.com', email_verified: false })).get('autherr'), 'unverified');
      const noCookie = await call('/api/auth/google/callback?state=abc&code=def');
      assert.match(noCookie.headers.get('location'), /autherr=expired/);
      // ไม่มีบัญชีไหนถูกสร้างจากคำขอที่ถูกปฏิเสธ
      assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM users WHERE google_sub IN ('g-s','g-n','g-a','g-i','g-u')`)).rows[0].n, 0);
      // อีเมลที่ผูกกับ Google บัญชีอื่นแล้ว
      assert.equal((await googleLogin({ sub: 'g-other', email: 'owner@gmail.com' })).get('autherr'), 'conflict');
    });
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    await pool.end();
  }
});
