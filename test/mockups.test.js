// ภาพจำลองสินค้าในร้าน: ใช้ภาพตัวอย่างมีลายน้ำบน canvas และหน้าข้อกำหนดมีสิทธิ์ใช้เชิงพาณิชย์
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = f => fs.readFile(new URL('../' + f, import.meta.url), 'utf8');

test('ภาพจำลองสินค้าและสิทธิ์การใช้', async () => {
  const app = await read('public/app.js'), i18n = await read('public/i18n.js'), terms = await read('src/legal/terms.html');
  const mock = app.slice(app.indexOf('const MOCKS'), app.indexOf('function drawMock'));
  for (const m of ['mug', 'tee', 'poster', 'phone', 'tote']) {
    assert.match(app, new RegExp(`'${m}'`));
    assert.match(i18n, new RegExp(`'mock\\.${m}'`));
  }
  // ภาพจำลองเป็น canvas กันเซฟแบบเดียวกับภาพในร้าน ไม่มี <img> หรือที่อยู่ไฟล์เต็ม
  assert.match(mock, /class="prot mock"/);
  assert.ok(!/<img|full\.png|\/download/.test(mock));
  // ภาพหลักใช้ภาพตัวอย่างมีลายน้ำ ภาพจำลองใช้ภาพเล็ก mock.png
  assert.match(app, /\/api\/canvases\/\$\{encodeURIComponent\(day\)\}\/\$\{kind\}\.png/);
  assert.match(app, /loadBmp\(day, el\.dataset\.mock \? 'mock' : 'preview'\)/);
  // แถวภาพจำลองเลื่อนแนวนอนได้: ปัดบนภาพได้บนมือถือ, ปุ่มลูกศรและลากเมาส์บนคอม, ไกด์เลื่อนโชว์แป๊บเดียว
  const css = await read('public/style.css');
  assert.match(css, /\.gal \.mocks canvas\.prot\{touch-action:pan-x pan-y pinch-zoom\}/);
  assert.match(css, /\.mocks\{[^}]*overflow-x:auto/);
  assert.match(css, /@media \(hover:none\)\{\.mscroll\{display:none\}\}/);
  assert.match(mock, /class="mscroll prev"/);
  assert.match(mock, /class="mscroll next"/);
  assert.match(mock, /class="mhint"/);
  assert.match(app, /drawProtected\(L\);\n\s*initMockRows\(L\);/);
  assert.match(app, /setTimeout\(hide, 2800\)/);
  for (const k of ['mock.more', 'mock.swipe', 'mock.prev', 'mock.next']) assert.match(i18n, new RegExp(`'${k.replace('.', '\\.')}': \\['[^']+', '[^']+'\\]`));
  // ข้อกำหนด: ไทยและอังกฤษ
  assert.match(terms, /id="licence"/);
  assert.match(terms, /เชิงพาณิชย์/);
  assert.match(terms, /NFT/);
  assert.match(terms, /<b>ใช้ส่วนตัว:<\/b>/);
  assert.match(terms, /<b>Personal use:<\/b>/);
  assert.match(terms, /<b>Commercial use:<\/b>/);
  assert.match(terms, /non-exclusive licence/);
  assert.match(terms, /keep the copyright/);
  assert.match(terms, /may not claim that you made the picture/);
});
