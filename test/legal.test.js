// หน้านโยบายความเป็นส่วนตัวและข้อกำหนด: เปิดได้โดยไม่ต้องล็อกอิน และใส่ค่ากติกาจริง (ไม่ต้องใช้ฐานข้อมูล)
import test from 'node:test';
import assert from 'node:assert/strict';

test('หน้า /privacy และ /terms', async () => {
  process.env.CONTACT_EMAIL = 'hello@example.test';
  process.env.PAINTER_SHARE_PERCENT = '90';
  process.env.MIN_PAYOUT_SATANG = '10000';
  const { createApp } = await import('../src/app.js');
  const { pool } = await import('../src/db.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const p of ['/privacy', '/terms']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type'), /text\/html/);
      const html = await r.text();
      assert.doesNotMatch(html, /\{\{\w+\}\}/, 'ต้องไม่เหลือช่องว่างที่ยังไม่ได้ใส่ค่า');
      assert.match(html, /hello@example\.test/);
      assert.match(html, /id="th"/);
      assert.match(html, /id="en"/);
    }
    const terms = await (await fetch(base + '/terms')).text();
    assert.match(terms, /90%/);
    assert.match(terms, /100 THB/);
    // หน้าเว็บหลักมีลิงก์ไปทั้งสองหน้า
    const home = await (await fetch(base + '/')).text();
    assert.match(home, /href="\/privacy"/);
    assert.match(home, /href="\/terms"/);
  } finally {
    server.close();
    await pool.end();
  }
});
