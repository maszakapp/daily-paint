// แชท: กรองคำหยาบไทย/อังกฤษ, ส่ง/ลบ/ปิดเสียง, กันสแปม, GIF (อัปโหลด + GIPHY), ส่งข้อความสด
// รัน: TEST_DATABASE_URL=postgres://... npm test   (ฐานข้อมูลนี้จะถูกล้าง!)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import sharp from 'sharp';
import { hasProfanity, setCustomWords } from '../src/profanity.js';

test('ตัวกรองคำหยาบ: จับคำหยาบและคำเลี่ยง', () => {
  const bad = [
    'fuck you', 'FUUUCK', 'f u c k', 'f.u.c.k', 'f-u-c-k', 'sh1t', 'a$$', 'you ass', 'ass!', 'f*ck', 'bullshit', 'mother fucker',
    'fυck', 'ｆｕｃｋ', 'f\u200Buck', 's h i t', 'dick', 'tits', 'wtf', 'Bitch', 'b!tch',
    'ควย', 'ค ว ย', 'ค.ว.ย', 'ควยยยย', 'ค่วย', 'ฅวย', 'ค\u200Bวย', 'เหี้ย', 'เหี่ย', 'เหี๊ย', 'ไอ้เหี้ยมาก', 'เชี่ยไรวะ', 'มึง',
    'กูไม่สน', 'กูดี', 'แม่งเอ๊ย', 'สัส', 'ศัส', 'สัดๆ', 'หีบ้า', 'ไอ้ควาย', 'เย็ดแม่', 'ฉิบหาย', 'ส้นตีน', 'ตอแหล',
  ];
  for (const s of bad) assert.equal(hasProfanity(s), true, `ควรจับ: ${s}`);
});

test('ตัวกรองคำหยาบ: ไม่จับคำปกติที่บังเอิญมีคำหยาบซ้อน', () => {
  const ok = [
    'hello', 'a bit chilly', 'push it', 'this hit', 'Scunthorpe', 'class', 'assassin', 'assess', 'grape', 'therapist', 'cocktail', 'peacock',
    'dickens', 'titan', 'cumulative', 'I have 3 kids', 'bass', 'Mississippi', 'shiitake', 'Hancock', 'analysis', 'sushi', 'I hit it',
    'หีบห่อ', 'แม่งาน', 'แม่งอนพ่อ', 'กู้เงิน', 'กูเกิล', 'เกาะกูด', 'สัดส่วน', 'ดอกไม้เหี่ยว', 'โหดเหี้ยม', 'เชียร์', 'เชียงใหม่',
    'ควาย', 'ห่างไกล', 'ห่าน', 'สวัสดีครับ', 'ทุ่งนาสวยมาก', 'สัตว์น่ารัก', 'รูปนี้สวยสุดๆ 😍', 'ขอบคุณค่ะ 🙏', 'ข้าวแกงกะหรี่', 'เข้าเวร', 'ตีนเป็ด',
  ];
  for (const s of ok) assert.equal(hasProfanity(s), false, `ไม่ควรจับ: ${s}`);
});

test('ตัวกรองคำหยาบ: ผู้ดูแลเพิ่มคำห้ามและคำยกเว้นได้', () => {
  assert.equal(hasProfanity('โคตรเจ๋ง'), false);
  setCustomWords({ block: ['โคตร', 'noob'], allow: ['กูรูเพ้นท์'] });
  assert.equal(hasProfanity('โคตรเจ๋ง'), true);
  assert.equal(hasProfanity('you noob'), true);
  assert.equal(hasProfanity('noobish'), false); // คำอังกฤษที่เพิ่มต้องเป็นคำเดี่ยว
  setCustomWords({});
  assert.equal(hasProfanity('โคตรเจ๋ง'), false);
});

const DB = process.env.TEST_DATABASE_URL;

test('แชท', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async t => {
  // GIPHY ปลอม
  const gifs = {
    okgif1: { id: 'okgif1', rating: 'g', images: { fixed_width: { url: 'https://media1.giphy.com/media/okgif1/200w.gif', webp: 'https://media1.giphy.com/media/okgif1/200w.webp', width: '200', height: '150' } } },
    rgif: { id: 'rgif', rating: 'r', images: { fixed_width: { url: 'https://media1.giphy.com/media/rgif/200w.gif', width: '200', height: '150' } } },
    evil: { id: 'evil', rating: 'g', images: { fixed_width: { url: 'https://evil.example.com/x.gif', width: '200', height: '150' } } },
  };
  const seen = [];
  const mock = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); seen.push(u);
    res.setHeader('Content-Type', 'application/json');
    if (u.searchParams.get('api_key') !== 'test-giphy') { res.statusCode = 401; return res.end('{}'); }
    if (u.searchParams.get('q') === 'limit') { res.statusCode = 429; return res.end('{}'); }
    if (u.pathname === '/search' || u.pathname === '/trending') return res.end(JSON.stringify({ data: Object.values(gifs) }));
    const g = gifs[u.pathname.slice(1)];
    if (!g) { res.statusCode = 404; return res.end('{}'); }
    res.end(JSON.stringify({ data: g }));
  }).listen(0);

  Object.assign(process.env, { DATABASE_URL: DB, JWT_SECRET: 'chat-test-secret', GIPHY_API_KEY: '', GIPHY_API_BASE: `http://127.0.0.1:${mock.address().port}` });
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { grantAdmin } = await import('../src/admin.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let ip = 0;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.9.0.${++ip % 250}`, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})), headers: r.headers };
  };
  const reg = async email => (await call('/api/auth/register', { method: 'POST', body: { email, password: 'password123' } })).data;
  const send = (token, body) => call('/api/chat/messages', { method: 'POST', token, body });

  // ฟังข้อความสด
  const events = [];
  const ac = new AbortController();
  const stream = await fetch(base + '/api/chat/stream', { signal: ac.signal });
  assert.equal(stream.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  (async () => {
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const chunk of stream.body) {
        buf += dec.decode(chunk);
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = block.match(/^event: (.+)$/m), data = block.match(/^data: (.+)$/m);
          if (ev && data) events.push({ type: ev[1], data: JSON.parse(data[1]) });
        }
      }
    } catch {}
  })();
  const waitFor = async fn => { for (let i = 0; i < 50; i++) { const e = events.find(fn); if (e) return e; await new Promise(r => setTimeout(r, 20)); } assert.fail('ไม่ได้รับข้อความสด'); };

  try {
    await reg('admin@chat.th'); await grantAdmin('admin@chat.th');
    const admin = (await call('/api/auth/login', { method: 'POST', body: { email: 'admin@chat.th', password: 'password123' } })).data;
    const a = await reg('a@chat.th'), b = await reg('b@chat.th');

    await t.test('ทุกคนอ่านได้ แต่ต้องเข้าสู่ระบบก่อนส่ง', async () => {
      assert.equal((await send(null, { body: 'สวัสดี' })).status, 401);
      const r = await call('/api/chat/messages');
      assert.equal(r.status, 200);
      assert.deepEqual(r.data.messages, []);
      assert.equal(r.data.me, null);
    });

    await t.test('ส่งข้อความและอิโมจิได้ คนที่เปิดแชทอยู่ได้รับทันที', async () => {
      const r = await send(a.token, { body: '  สวัสดีครับ 👋😄\n\n\n\nยินดีที่ได้รู้จัก  ' });
      assert.equal(r.status, 200);
      assert.equal(r.data.message.body, 'สวัสดีครับ 👋😄\n\nยินดีที่ได้รู้จัก');
      assert.equal(r.data.message.user.id, a.user.id);
      assert.equal(r.data.message.user.name, a.user.display_name);
      const ev = await waitFor(e => e.type === 'msg' && e.data.id === r.data.message.id);
      assert.equal(ev.data.body, r.data.message.body);
      const list = (await call('/api/chat/messages', { token: a.token })).data;
      assert.equal(list.messages.length, 1);
      assert.deepEqual(list.me, { muted_until: null });
    });

    await t.test('ข้อความที่มีคำหยาบถูกปฏิเสธ ทั้งไทยและอังกฤษ', async () => {
      for (const body of ['ไอ้ค วย', 'f.u.c.k this', 'มึงอะ', 'sh1t']) {
        const r = await send(b.token, { body });
        assert.equal(r.status, 400, body);
        assert.equal(r.data.error, 'ข้อความมีคำไม่สุภาพ แก้แล้วส่งใหม่');
      }
      assert.equal((await send(b.token, { body: 'สีสัดส่วนสวยมาก แม่งานเก่ง' })).status, 200);
      const n = (await pool.query(`SELECT count(*)::int n FROM chat_messages WHERE user_id=$1`, [b.user.id])).rows[0].n;
      assert.equal(n, 1);
    });

    await t.test('ตั้งชื่อที่แสดงเป็นคำหยาบไม่ได้', async () => {
      const r = await call('/api/me', { method: 'PATCH', token: b.token, body: { display_name: 'ไอ้เหี้ย' } });
      assert.equal(r.status, 400);
      assert.equal(r.data.error, 'ชื่อนี้มีคำไม่สุภาพ');
    });

    await t.test('กันสแปม: ความยาว บรรทัด ข้อความซ้ำ และความถี่', async () => {
      const l = await reg('long@chat.th');
      assert.equal((await send(l.token, { body: 'ก'.repeat(501) })).status, 400);
      assert.equal((await send(l.token, { body: 'ก'.repeat(500) })).status, 200);
      assert.equal((await send(l.token, { body: Array(9).fill('x').join('\n') })).status, 400);
      assert.equal((await send(l.token, { body: '   ' })).status, 400);
      const c = await reg('c@chat.th');
      assert.equal((await send(c.token, { body: 'ซ้ำ' })).status, 200);
      assert.equal((await send(c.token, { body: ' ซ้ำ ' })).status, 409);
      const codes = [];
      for (let i = 0; i < 6; i++) codes.push((await send(c.token, { body: `ข้อความ ${i}` })).status);
      assert.deepEqual(codes.slice(0, 3), [200, 200, 200]);
      assert.equal(codes.at(-1), 429);
    });

    await t.test('ลบข้อความของตัวเองได้ ของคนอื่นไม่ได้ ผู้ดูแลลบได้ทุกข้อความ', async () => {
      const m1 = (await send(a.token, { body: 'ข้อความที่จะลบ' })).data.message;
      assert.equal((await call(`/api/chat/messages/${m1.id}`, { method: 'DELETE', token: b.token })).status, 403);
      assert.equal((await call(`/api/chat/messages/${m1.id}`, { method: 'DELETE', token: a.token })).status, 200);
      await waitFor(e => e.type === 'del' && e.data.ids.includes(m1.id));
      const m2 = (await send(a.token, { body: 'อีกข้อความ' })).data.message;
      assert.equal((await call(`/api/chat/messages/${m2.id}`, { method: 'DELETE', token: admin.token })).status, 200);
      const ids = (await call('/api/chat/messages')).data.messages.map(m => m.id);
      assert.ok(!ids.includes(m1.id) && !ids.includes(m2.id));
      assert.equal((await call(`/api/chat/messages/${m2.id}`, { method: 'DELETE', token: admin.token })).status, 404);
    });

    await t.test('ผู้ดูแลปิดเสียงคนได้ ลบข้อความทั้งหมดของคนนั้นได้ และยกเลิกได้', async () => {
      const spam = await reg('spam@chat.th');
      const s1 = (await send(spam.token, { body: 'สแปม 1' })).data.message;
      assert.equal((await call('/api/admin/chat/mute', { method: 'POST', token: a.token, body: { user_id: spam.user.id, minutes: 10 } })).status, 403);
      const r = await call('/api/admin/chat/mute', { method: 'POST', token: admin.token, body: { user_id: spam.user.id, minutes: 10, purge: true } });
      assert.equal(r.status, 200);
      assert.equal(r.data.removed, 1);
      await waitFor(e => e.type === 'del' && e.data.ids.includes(s1.id));
      const blocked = await send(spam.token, { body: 'ยังส่งได้ไหม' });
      assert.equal(blocked.status, 403);
      assert.ok(blocked.data.muted_until);
      assert.ok((await call('/api/chat/messages', { token: spam.token })).data.me.muted_until);
      const list = (await call('/api/admin/chat', { token: admin.token })).data;
      assert.deepEqual(list.muted.map(m => m.id), [spam.user.id]);
      // ถาวร
      await call('/api/admin/chat/mute', { method: 'POST', token: admin.token, body: { user_id: spam.user.id, minutes: -1 } });
      assert.equal((await pool.query(`SELECT chat_muted_until FROM users WHERE id=$1`, [spam.user.id])).rows[0].chat_muted_until.getUTCFullYear(), 9999);
      // ปิดเสียงผู้ดูแลไม่ได้
      assert.equal((await call('/api/admin/chat/mute', { method: 'POST', token: admin.token, body: { user_id: admin.user.id, minutes: 10 } })).status, 409);
      await call('/api/admin/chat/mute', { method: 'POST', token: admin.token, body: { user_id: spam.user.id, minutes: 0 } });
      assert.equal((await send(spam.token, { body: 'ขอโทษครับ' })).status, 200);
    });

    await t.test('ผู้ดูแลเพิ่มคำห้ามได้ มีผลทันที', async () => {
      const d = await reg('d@chat.th');
      assert.equal((await send(d.token, { body: 'โคตรสวย' })).status, 200);
      assert.equal((await call('/api/admin/chat/words', { method: 'PUT', token: d.token, body: { block: 'โคตร' } })).status, 403);
      const r = await call('/api/admin/chat/words', { method: 'PUT', token: admin.token, body: { block: 'โคตร\n noob ,', allow: '' } });
      assert.deepEqual(r.data, { block: ['โคตร', 'noob'], allow: [] });
      assert.equal((await send(d.token, { body: 'โคตรเจ๋ง' })).status, 400);
      await call('/api/admin/chat/words', { method: 'PUT', token: admin.token, body: { block: [], allow: [] } });
    });

    await t.test('อัปโหลด GIF: ย่อเป็น WebP และส่งพร้อมข้อความได้', async () => {
      const e = await reg('e@chat.th');
      const gifBuf = await sharp({ create: { width: 600, height: 400, channels: 4, background: '#ff5b2e' } }).gif().toBuffer();
      const r = await send(e.token, { body: '555', upload: 'data:image/gif;base64,' + gifBuf.toString('base64') });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      const g = r.data.message.gif;
      assert.equal(g.src, 'upload');
      assert.deepEqual([g.w, g.h], [320, 213]);
      const img = await fetch(base + g.url);
      assert.equal(img.headers.get('content-type'), 'image/webp');
      assert.equal((await sharp(Buffer.from(await img.arrayBuffer())).metadata()).width, 320);
      assert.equal((await send(e.token, { upload: 'data:image/png;base64,' + gifBuf.toString('base64') })).status, 400);
      assert.equal((await send(e.token, { upload: 'data:image/gif;base64,AAAA' })).status, 400);
      // ลบข้อความแล้วไฟล์ GIF หายไปด้วย
      await call(`/api/chat/messages/${r.data.message.id}`, { method: 'DELETE', token: e.token });
      assert.equal((await fetch(base + g.url)).status, 404);
    });

    await t.test('GIPHY: ปิดอยู่ถ้าไม่มีคีย์ เปิดแล้วค้นหาและส่งได้เฉพาะ GIF ระดับ G', async () => {
      const f = await reg('f@chat.th');
      assert.equal((await call('/api/chat/config')).data.giphy, false);
      assert.equal((await call('/api/chat/gifs?q=cat', { token: f.token })).status, 404);
      assert.equal((await send(f.token, { giphy_id: 'okgif1' })).status, 404);
      process.env.GIPHY_API_KEY = 'test-giphy';
      assert.equal((await call('/api/chat/config')).data.giphy, true);
      assert.equal((await call('/api/chat/gifs?q=cat')).status, 401);
      const s = await call('/api/chat/gifs?q=cat', { token: f.token });
      assert.deepEqual(s.data.gifs.map(g => g.id), ['okgif1']); // ระดับอื่นที่ไม่ใช่ G และลิงก์ที่ไม่ใช่ของ GIPHY ถูกตัดทิ้ง
      assert.equal(seen.at(-1).searchParams.get('rating'), 'g');
      // คีย์ทดลองของ GIPHY ได้ชั่วโมงละ 100 ครั้ง: ค้นคำเดิมซ้ำ และส่ง GIF ที่เพิ่งค้นเจอ ไม่ถาม GIPHY ซ้ำ
      const calls = seen.length;
      await call('/api/chat/gifs?q=' + encodeURIComponent('  CAT '), { token: f.token });
      const ok = await send(f.token, { giphy_id: 'okgif1' });
      assert.equal(seen.length, calls);
      assert.equal(ok.status, 200);
      assert.deepEqual(ok.data.message.gif, { src: 'giphy', id: 'okgif1', url: 'https://media1.giphy.com/media/okgif1/200w.webp', w: 200, h: 150 });
      assert.equal((await send(f.token, { giphy_id: 'rgif' })).status, 400);
      assert.equal((await send(f.token, { giphy_id: 'evil' })).status, 400);
      assert.equal((await send(f.token, { giphy_id: '../../x' })).status, 400);
      assert.deepEqual((await call('/api/chat/gifs?q=' + encodeURIComponent('ควย'), { token: f.token })).data.gifs, []);
      const lim = await call('/api/chat/gifs?q=limit', { token: f.token });
      assert.equal(lim.status, 503);
      assert.match(lim.data.error, /ครบโควตา/);
      process.env.GIPHY_API_KEY = '';
    });

    await t.test('ดึงข้อความเก่าทีละหน้า และดึงเฉพาะข้อความใหม่หลังหลุด', async () => {
      const all = (await pool.query(`SELECT id FROM chat_messages WHERE deleted_at IS NULL ORDER BY id`)).rows.map(r => Number(r.id));
      const newest = (await call('/api/chat/messages')).data;
      assert.equal(newest.messages.at(-1).id, all.at(-1));
      const after = (await call(`/api/chat/messages?after=${all.at(-3)}`)).data.messages.map(m => m.id);
      assert.deepEqual(after, all.slice(-2));
      const before = (await call(`/api/chat/messages?before=${all[2]}`)).data.messages.map(m => m.id);
      assert.deepEqual(before, all.slice(0, 2));
    });

    await t.test('รหัสเชื่อม Aseprite ใช้ส่งแชทไม่ได้', async () => {
      const r = await call('/api/me/ase-token', { method: 'POST', token: a.token });
      assert.equal((await send(r.data.token, { body: 'hi' })).status, 403);
    });
  } finally {
    ac.abort();
    server.closeAllConnections?.();
    server.close(); mock.close();
    await pool.end();
  }
});
