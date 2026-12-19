// ภาพในร้านที่ยังไม่ได้ซื้อ: แสดงบน canvas ไม่ใช่ <img> และมีกันคลิกขวา กดค้าง ลาก พิมพ์ และเบลอเมื่อสลับหน้าจอ
// (ตรวจจากไฟล์หน้าเว็บ เพราะเทสต์ไม่ได้เปิดเบราว์เซอร์จริง)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = f => fs.readFile(new URL('../public/' + f, import.meta.url), 'utf8');

test('ภาพในร้านกันเซฟง่ายๆ ไว้', async () => {
  const app = await read('app.js'), css = await read('style.css');
  const shop = app.slice(app.indexOf('async function showShop'), app.indexOf('function protImg'));
  assert.ok(shop.includes('protImg(c)'));
  assert.ok(!/<img[^>]*preview_url/.test(shop), 'ร้านต้องไม่ใช้ <img> กับภาพตัวอย่าง');
  assert.match(app, /\['contextmenu', 'dragstart', 'selectstart'\]/);
  assert.match(app, /'pagehide'/);
  assert.ok(!/data-src/.test(shop + app.slice(app.indexOf('function protImg'), app.indexOf('async function paintProt'))), 'ไม่มีที่อยู่ภาพใน HTML');
  assert.match(app, /visibilitychange/);
  assert.match(app, /PrintScreen/);
  assert.match(css, /canvas\.prot\{[^}]*-webkit-touch-callout:none[^}]*user-select:none/);
  assert.match(css, /body\.shield canvas\.prot\{filter:blur/);
  assert.match(css, /@media print\{canvas\.prot\{visibility:hidden\}\}/);
  // หน้าวาดและคลังภาพของคนที่ซื้อแล้วไม่ถูกแตะ
  // (ยกเว้นตัวดูภาพจำลอง 3D ของร้าน ซึ่งกันเซฟเหมือนภาพในร้าน)
  assert.ok(!/class="[^"]*prot/.test((await read('index.html')).replace('<canvas id="m3dCv" class="prot"', '')));
  const lib = app.slice(app.indexOf("const L = $('libL')"));
  assert.match(lib, /<img src="\$\{esc\(x\.preview_url\)\}"/);
});
