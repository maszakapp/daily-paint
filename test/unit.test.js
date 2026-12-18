import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { splitRevenue } from '../src/split.js';
import { verifyWebhookSignature } from '../src/omise.js';
import { dayKey, addDays, dayNumber } from '../src/day.js';

test('แบ่งเงิน 90% ตามสัดส่วนพิกเซล ไม่จ่ายเกินยอด', () => {
  const r = splitRevenue(4767, [{ painter_id: 1, pixel_count: 5000 }, { painter_id: 2, pixel_count: 3000 }, { painter_id: 3, pixel_count: 2000 }], 90);
  const paid = r.shares.reduce((s, x) => s + x.amount, 0);
  assert.equal(paid + r.platform, 4767);
  assert.deepEqual(r.shares.map(s => s.amount), [2145, 1287, 858]);
  assert.ok(r.platform >= Math.floor(4767 * 0.1));
});

test('ไม่มีนักวาด เงินเข้าแพลตฟอร์มทั้งหมด', () => {
  assert.deepEqual(splitRevenue(1000, [], 90), { shares: [], platform: 1000 });
});

test('ตรวจลายเซ็น webhook ของ Omise', () => {
  const secret = Buffer.from('super-secret-key').toString('base64');
  const body = Buffer.from('{"object":"event","id":"evnt_1"}');
  const ts = '1766000000';
  const sig = crypto.createHmac('sha256', Buffer.from(secret, 'base64')).update(`${ts}.${body}`).digest('hex');
  const now = 1766000010;
  assert.equal(verifyWebhookSignature(body, sig, ts, secret, 300, now), true);
  assert.equal(verifyWebhookSignature(body, `deadbeef,${sig}`, ts, secret, 300, now), true, 'รองรับช่วงเปลี่ยน secret');
  assert.equal(verifyWebhookSignature(Buffer.from('{"tampered":1}'), sig, ts, secret, 300, now), false);
  assert.equal(verifyWebhookSignature(body, sig, ts, secret, 300, now + 3600), false, 'เก่าเกินไป');
  assert.equal(verifyWebhookSignature(body, '', ts, secret, 300, now), false);
});

test('วันที่ตามเวลาไทย', () => {
  assert.equal(dayKey(Date.parse('2026-12-19T16:59:00Z')), '2026-12-19');
  assert.equal(dayKey(Date.parse('2026-12-19T17:00:00Z')), '2026-12-20'); // เที่ยงคืนไทย
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(dayNumber('2026-12-19'), 1);
});
