// หน้านโยบายความเป็นส่วนตัวและข้อกำหนด: เปิดได้โดยไม่ต้องล็อกอิน และใส่ค่ากติกาจริง (ไม่ต้องใช้ฐานข้อมูล)
import test from 'node:test';
import assert from 'node:assert/strict';

test('หน้า /privacy และ /terms', async () => {
  process.env.CONTACT_EMAIL = 'hello@example.test';
  process.env.PAINTER_SHARE_PERCENT = '90';
  process.env.MIN_PAYOUT_SATANG = '10000';
  delete process.env.REVENUE_SHARE;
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
    // ค่าเริ่มต้น: ปิดการแบ่งรายได้ในเว็บ ไม่สัญญา 90% และไม่พูดถึงการถอนเงิน
    let terms = await (await fetch(base + '/terms')).text();
    assert.doesNotMatch(terms, /90%|<!--/);
    assert.match(terms, /เงินจากการขายภาพเข้าเว็บทั้งหมด/);
    // นโยบายคืนเงิน (TH/EN): ไฟล์ดิจิทัลคืนไม่ได้ ยกเว้นไฟล์เสียหรือดาวน์โหลดไม่ได้ภายใน 7 วัน
    assert.match(terms, /<h3 id="refund">นโยบายคืนเงิน<\/h3>/);
    assert.match(terms, /<h3 id="refund-en">Refund policy<\/h3>/);
    assert.match(terms, /ไฟล์เสีย เปิดไม่ได้ หรือดาวน์โหลดไม่ได้/);
    assert.match(terms, /broken, won't open or can't be downloaded/);
    assert.match(terms, /all money from picture sales goes to the site/);
    assert.doesNotMatch(terms, /แบ่งรายได้ให้คุณตามข้อ 5|sharing the revenue with you/);
    assert.match(terms, /ตอนนี้เว็บไม่ได้แบ่งรายได้จากการขายให้นักวาด/);
    assert.match(terms, /the site doesn't share sales revenue with painters \(see section 5\)/);
    const privacy = await (await fetch(base + '/privacy')).text();
    assert.doesNotMatch(privacy, /PromptPay สำหรับรับเงิน|payout requests|<!--/);
    // เปิดการแบ่งรายได้: กลับมาแสดงส่วนแบ่ง 90% และการถอนขั้นต่ำ
    const { config } = await import('../src/config.js');
    config.revenueShare = true;
    terms = await (await fetch(base + '/terms')).text();
    assert.match(terms, /90%/);
    assert.match(terms, /100 THB/);
    assert.doesNotMatch(terms, /เงินจากการขายภาพเข้าเว็บทั้งหมด|ไม่ได้แบ่งรายได้จากการขายให้นักวาด|<!--/);
    assert.match(terms, /แบ่งรายได้ให้คุณตามข้อ 5/);
    assert.match(terms, /sharing the revenue with you as described in section 5\./);
    assert.match(await (await fetch(base + '/privacy')).text(), /PromptPay สำหรับรับเงิน/);
    config.revenueShare = false;
    // หน้าเว็บหลักมีลิงก์ไปทั้งสองหน้า
    const home = await (await fetch(base + '/')).text();
    assert.match(home, /href="\/privacy"/);
    assert.match(home, /href="\/terms"/);
    // หน้าจ่ายเงินแสดงนโยบายคืนเงินเหนือปุ่มจ่าย พร้อมลิงก์ไปหัวข้อในข้อกำหนด
    assert.match(home, /id="refundLink" href="\/terms#refund"/);
    assert.ok(home.indexOf('data-i18n="pay.refund"') < home.indexOf('id="mPayPal"'));
  } finally {
    server.close();
    await pool.end();
  }
});
