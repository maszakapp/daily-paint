// ราคาดอลลาร์สำหรับเว็บภาษาอังกฤษ
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { usdCents, toOrderSatang } from '../src/currency.js';

test('แปลงราคาบาทเป็นดอลลาร์ ปัดขึ้นเป็น .49 หรือ .99', () => {
  assert.equal(usdCents(7900, 34), 249);
  assert.equal(usdCents(14900, 34), 449);
  assert.equal(usdCents(49900, 34), 1499);
  assert.equal(usdCents(9900, 34), 299);
  assert.equal(usdCents(10200, 34), 299); // พอดี $3.00 ปัดเป็น 2.99
  assert.equal(usdCents(null, 34), null);
});

test('ยอดดอลลาร์จาก PayPal แปลงกลับเป็นสตางค์ตามสัดส่วนราคาออเดอร์', () => {
  const o = { currency: 'USD', amount_satang: 7900, amount_minor: 249 };
  assert.equal(toOrderSatang(o, 249), 7900);
  assert.equal(toOrderSatang(o, 0), 0);
  assert.equal(toOrderSatang({ currency: 'THB', amount_satang: 7900 }, 7900), 7900);
});

test('หน้าเว็บ: ภาษาอังกฤษแสดงดอลลาร์ ส่ง USD ทาง PayPal และบัตรผ่าน Stripe', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /const usdMode = \(\) => I18N\.lang === 'en'/);
  assert.match(app, /buy\(\{ method: 'paypal', currency: usdMode\(\) \? 'USD' : 'THB' \}\)/);
  // บัตรผ่าน Stripe ส่ง USD ในภาษาอังกฤษ ส่วนบัตรผ่าน Omise (token) ไม่ส่งสกุลเงิน
  assert.match(app, /buy\(\{ method, currency: method === 'card' && usdMode\(\) \? 'USD' : 'THB' \}\)/);
  assert.doesNotMatch(app, /method: 'card', token[^)]*currency/);
  // ภาษาอังกฤษซ่อนพร้อมเพย์ (เก็บเป็นบาท) และบัตรผ่าน Omise เหลือ PayPal กับบัตรผ่าน Stripe ที่เก็บเป็นดอลลาร์
  assert.match(app, /\$\('mPP'\)\.hidden = !c\.promptpay \|\| usdMode\(\)/);
  assert.match(app, /\$\('mCard'\)\.hidden = !c\.card \|\| \(usdMode\(\) && c\.card_gateway !== 'stripe'\)/);
});
