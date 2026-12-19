// หน้าเว็บต้องเริ่มทำงานได้: ตัวแปรของเลเยอร์แขกต้องประกาศก่อนถูกใช้ตอนโหลดหน้า
// (เคยใช้ showGuest ก่อนประกาศ ทำให้หน้าเว็บว่างทั้งหน้า)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('showGuest ประกาศก่อนใช้', async () => {
  const app = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const decl = app.indexOf("let guestMode = false, showGuest");
  assert.ok(decl > 0);
  const top = app.split('\n').filter(l => !/^\s/.test(l)); // เฉพาะโค้ดระดับบนสุดที่รันตอนโหลด
  const firstUse = top.findIndex(l => /\bshowGuest\b/.test(l));
  assert.match(top[firstUse], /^let guestMode = false, showGuest/);
});
