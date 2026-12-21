// โหมดเล่นย้อน: บันทึกทุกครั้งที่กดบันทึก และไม่เปิดเผยภาพละเอียดของวันที่ปิดแล้วให้คนที่ยังไม่ได้ซื้อ
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DB = process.env.TEST_DATABASE_URL;
const triples = b => Array.from({ length: b.length / 3 }, (_, i) => [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]);

// replay.js โหลด db.js ซึ่งอ่าน DATABASE_URL ตอนโหลด จึงต้องตั้งค่าก่อน import
if (DB) process.env.DATABASE_URL = DB;
  process.env.AUTO_CLOSE = 'on'; // เทสต์นี้ปิดวันด้วยงานเที่ยงคืนแบบเดิม
process.env.JWT_SECRET = 'replay-test-secret';
process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-replay-'));
const { coarsen, encodeOps, ERASE, seedReplayBaselines, compactSaves } = await import('../src/replay.js');

test('ประวัติยาวเกินถูกย่อ แต่ภาพตอนจบเหมือนเดิม', () => {
  // 400 ครั้ง ครั้งละ 1,000 จุด วาดทับที่เดิมซ้ำๆ = 400,000 จุด เกินเพดาน 150,000
  const saves = Array.from({ length: 400 }, (_, k) => encodeOps(Array.from({ length: 1000 }, (_, i) => [i % 256, (i >> 8) + (k % 4) * 4, k % 8])));
  const out = compactSaves(saves);
  const total = b => b.reduce((s, x) => s + x.length / 3, 0);
  assert.ok(total(out) <= 150000, `ย่อแล้วเหลือ ${total(out)}`);
  const final = bufs => { const m = new Map(); for (const b of bufs) for (let i = 0; i < b.length; i += 3) m.set(b[i + 1] * 256 + b[i], b[i + 2]); return [...m].sort((a, b) => a[0] - b[0]).join(); };
  assert.equal(final(out), final(saves));
  // ประวัติสั้นไม่ถูกแตะ
  const small = saves.slice(0, 5);
  assert.equal(compactSaves(small), small);
});

test('แบบหยาบ: ช่อง 4×4 ขึ้นสีเมื่อวาดครบ 4 จุด และหายเมื่อถูกลบ', () => {
  const ops = encodeOps([[0, 0, 2], [1, 0, 2], [2, 0, 2], [3, 0, 2], [5, 5, 1], [0, 0, ERASE]]);
  assert.deepEqual(triples(coarsen(ops)), [[0, 0, 2], [0, 0, ERASE]]);
  // สีที่มีมากที่สุดในช่องชนะ
  const mix = encodeOps([[8, 8, 1], [9, 8, 3], [10, 8, 3], [11, 8, 3]]);
  assert.deepEqual(triples(coarsen(mix)), [[2, 2, 3]]);
});

test('เล่นย้อนการวาด', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { tick } = await import('../src/jobs.js');
  const { grantAdmin } = await import('../src/admin.js');
  const { dayKey } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token, headers } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: (r.headers.get('content-type') || '').includes('json') ? await r.json() : null };
  };
  let ipN = 0;
  const reg = async email => (await call('/api/auth/register', { method: 'POST', headers: { 'X-Forwarded-For': `198.51.100.${++ipN}` }, body: { email, password: 'password123' } })).data;
  const decode = r => triples(Buffer.from(r.data.ops, 'base64'));

  try {
    await reg('admin@x.th'); await grantAdmin('admin@x.th');
    const adminTok = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@x.th', password: 'password123' } })).data.token;
    const a = await reg('a@x.th'), buyer = await reg('buy@x.th');
    assert.equal((await call(`/api/admin/users/${a.user.id}`, { method: 'PATCH', token: adminTok, body: { role: 'painter' } })).status, 200);
    const day = dayKey();

    await t.test('ยังไม่มีประวัติ: ไม่มีปุ่มเล่นย้อน', async () => {
      assert.equal((await call('/api/canvas/today')).data.has_replay, false);
      assert.equal((await call(`/api/canvases/${day}/replay`)).status, 404);
      assert.equal((await call('/api/canvases/2026-02-30/replay')).status, 400);
      assert.equal((await call('/api/canvases/2020-01-01/replay')).status, 404);
    });

    await t.test('พิกเซลที่วาดไว้ก่อนเริ่มบันทึกเป็นจุดเริ่มต้นหนึ่งก้อน และไม่ซ้ำ', async () => {
      await pool.query(`INSERT INTO pixels (day,x,y,color,painter_id) VALUES ($1,10,10,1,$2),($1,11,10,1,$2)`, [day, a.user.id]);
      assert.equal(await seedReplayBaselines(), 1);
      assert.equal(await seedReplayBaselines(), 0);
      const r = await call(`/api/canvases/${day}/replay`);
      assert.equal(r.data.mode, 'full');
      assert.deepEqual(decode(r).map(o => o.join()).sort(), ['10,10,1', '11,10,1']);
    });

    await t.test('ทุกครั้งที่กดบันทึกถูกเก็บตามลำดับ รวมการลบ และไม่บอกว่าใครวาด', async () => {
      assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: [[0, 0, 2], [1, 0, 2], [2, 0, 2], [3, 0, 2]], day } })).status, 200);
      assert.equal((await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { erase: [[3, 0]], day } })).status, 200);
      const r = await call(`/api/canvases/${day}/replay`); // ไม่ล็อกอิน: วันนี้ดูละเอียดได้
      assert.equal(r.status, 200);
      assert.deepEqual(decode(r).slice(2), [[0, 0, 2], [1, 0, 2], [2, 0, 2], [3, 0, 2], [3, 0, ERASE]]);
      assert.deepEqual(Object.keys(r.data).sort(), ['bg', 'count', 'day', 'mode', 'ops', 'palette', 'size']);
      const today = (await call('/api/canvas/today')).data;
      assert.equal(r.data.bg, today.bg);
      assert.ok(Number.isInteger(today.bg) && today.bg >= 0 && today.bg < today.palette.length);
      assert.equal((await call('/api/canvas/today')).data.has_replay, true);
    });

    await t.test('บันทึกที่ถูกปฏิเสธไม่ถูกเก็บในประวัติ', async () => {
      const before = (await pool.query('SELECT COUNT(*)::int AS n FROM pixel_saves')).rows[0].n;
      const pal = (await call('/api/canvas/today')).data.palette.length;
      const r = await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: [[0, 20, 1], [1, 20, pal]], day } });
      assert.equal(r.status, pal < 16 ? 409 : 400); // สีเกินจานสี (จานสี 16 สีแล้วเลข 16 ผิดรูปแบบตั้งแต่ต้น)
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM pixel_saves')).rows[0].n, before);
    });

    // วาดเพิ่มให้มีภาพ แล้วปิดวัน
    await call('/api/canvas/today/pixels', { method: 'POST', token: a.token, body: { set: Array.from({ length: 16 }, (_, i) => [40 + (i % 4), 40 + Math.floor(i / 4), 3]), day } });
    await tick(Date.now() + 864e5);

    await t.test('วันที่ปิดแล้ว: คนที่ยังไม่ซื้อได้แบบหยาบ 64×64 เท่านั้น', async () => {
      for (const token of [undefined, buyer.token]) {
        const r = await call(`/api/canvases/${day}/replay`, { token });
        assert.equal(r.status, 200);
        assert.equal(r.data.mode, 'coarse');
        assert.equal(r.data.size, 64);
        assert.ok(decode(r).every(([x, y]) => x < 64 && y < 64));
        assert.ok(decode(r).some(o => o.join() === '10,10,3')); // ช่องของพิกเซล 40–43 ขึ้นเป็นสีเดียว
      }
      assert.ok((await call('/api/canvases')).data.find(c => c.day === day).has_replay);
    });

    await t.test('คนที่ซื้อแล้วและผู้ดูแลได้แบบละเอียด คืนเงินแล้วกลับเป็นแบบหยาบ', async () => {
      const o = (await pool.query(`INSERT INTO orders (day,buyer_id,amount_satang,status,edition_no,paid_at) VALUES ($1,$2,4900,'paid',1,now()) RETURNING id`, [day, buyer.user.id])).rows[0];
      assert.equal((await call(`/api/canvases/${day}/replay`, { token: buyer.token })).data.mode, 'full');
      assert.equal((await call(`/api/canvases/${day}/replay`, { token: adminTok })).data.mode, 'full');
      assert.ok((await call('/api/me/library', { token: buyer.token })).data[0].has_replay);
      await pool.query(`UPDATE orders SET refunded_satang=amount_satang WHERE id=$1`, [o.id]);
      assert.equal((await call(`/api/canvases/${day}/replay`, { token: buyer.token })).data.mode, 'coarse');
      // โทเคนที่ใช้ไม่ได้ ถือว่าไม่ได้ล็อกอิน ไม่ใช่ข้อผิดพลาด
      assert.equal((await call(`/api/canvases/${day}/replay`, { token: 'nonsense' })).data.mode, 'coarse');
    });
  } finally {
    server.close();
    await pool.end();
  }
});
