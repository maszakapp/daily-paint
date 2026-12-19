// สวิตช์แบ่งรายได้ในเว็บ (REVENUE_SHARE) ค่าเริ่มต้นปิด: เงินเข้าเว็บทั้งหมด ไม่มีหน้ารายได้และการถอน
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;

test('ปิดการแบ่งรายได้ในเว็บ (ค่าเริ่มต้น)', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  delete process.env.REVENUE_SHARE;
  Object.assign(process.env, { DATABASE_URL: DB, AUTO_CLOSE: 'on', JWT_SECRET: 'share-test-secret', OMISE_SECRET_KEY: 'skey_live_x', MIN_PAYOUT_SATANG: '100' });
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-share-'));
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const { applyCharge } = await import('../src/payments.js');
  const { config } = await import('../src/config.js');
  const { dayKey } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.22.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  // จ่ายสำเร็จ 1 ออเดอร์ (ไม่ผ่าน Omise จริง)
  const sell = async (day, buyer, n) => {
    const o = (await pool.query(`INSERT INTO orders (day, buyer_id, amount_satang, provider, gateway, omise_charge_id) VALUES ($1,$2,4900,'promptpay','omise',$3) RETURNING *`, [day, buyer, 'chrg_' + n])).rows[0];
    await applyCharge({ id: 'chrg_' + n, status: 'successful', paid: true, amount: 4900, currency: 'thb', net: 4767, metadata: { order_id: o.id } });
    return (await pool.query(`SELECT * FROM orders WHERE id=$1`, [o.id])).rows[0];
  };
  try {
    assert.equal(config.revenueShare, false);
    const painter = await reg('p@x.th'), buyer = await reg('b@x.th');
    await pool.query(`UPDATE users SET role='painter', promptpay_id='0812345678' WHERE id=$1`, [painter.user.id]);
    await call('/api/canvas/today/pixels', { method: 'POST', token: painter.token, body: { set: [[0, 0, 1], [1, 0, 2]], day: dayKey() } });
    const day = dayKey();
    await tick(Date.now() + 864e5);

    await t.test('ปิดอยู่: ขายได้ปกติ แต่เงินเข้าเว็บทั้งหมด ไม่มีรายได้นักวาด', async () => {
      assert.deepEqual((await call('/api/config')).data, { revenue_share: false, painter_share_percent: 90 });
      const o = await sell(day, buyer.user.id, 1);
      assert.deepEqual([o.status, o.edition_no], ['paid', 1]);
      assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM ledger`)).rows[0].n, 0);
      assert.equal((await pool.query(`SELECT amount_satang FROM platform_revenue WHERE order_id=$1`, [o.id])).rows[0].amount_satang, 4767);
      // ยังนับสัดส่วนพิกเซลไว้ตอนปิดวัน (เปิดใช้วันหลังได้โดยข้อมูลไม่หาย)
      assert.equal((await pool.query(`SELECT pixel_count FROM contributions WHERE day=$1`, [day])).rows[0].pixel_count, 2);
    });

    await t.test('ปิดอยู่: หน้ารายได้และการถอนเงินถูกปฏิเสธที่เซิร์ฟเวอร์', async () => {
      assert.equal((await call('/api/me/earnings', { token: painter.token })).status, 404);
      assert.equal((await call('/api/me/payouts', { method: 'POST', token: painter.token, body: { amount_satang: 100 } })).status, 404);
      assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM payouts`)).rows[0].n, 0);
    });

    await t.test('เปิดแล้ว: ออเดอร์ใหม่แบ่ง 90% ให้นักวาด ออเดอร์เก่าไม่แบ่งย้อนหลัง', async () => {
      config.revenueShare = true;
      assert.equal((await call('/api/config')).data.revenue_share, true);
      const o = await sell(day, buyer.user.id, 2);
      assert.equal(o.edition_no, 2);
      const e = (await call('/api/me/earnings', { token: painter.token })).data;
      assert.equal(e.balance_satang, Math.floor(4767 * 0.9));
      assert.equal(e.history.length, 1);
      assert.equal((await call('/api/me/payouts', { method: 'POST', token: painter.token, body: { amount_satang: 100 } })).status, 200);
      config.revenueShare = false;
    });
  } finally {
    server.close();
    await pool.end();
  }
});
