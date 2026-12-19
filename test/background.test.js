// พื้นหลังแคนวาส = สีที่สว่างที่สุดในจานสีของวัน (ไม่ใช่สีขาว) ทั้งบนเซิร์ฟเวอร์และหน้าเว็บ
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { bgIndex, renderCanvas, renderPreview } from '../src/render.js';
import { generatePalette } from '../src/random.js';

const PAL = ['#1b2a4a', '#2a9d8f', '#e9c46a', '#fdf0d5', '#f4a261', '#e76f51', '#264653', '#8ab17d'];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

test('เลือกสีที่สว่างที่สุด ถ้าเท่ากันใช้สีแรก', () => {
  assert.equal(bgIndex(PAL), 3); // #fdf0d5 ครีม
  assert.equal(bgIndex(['#000000', '#ffffff', '#ffffff']), 1);
  // จานสีที่ระบบสุ่ม (ไล่จากเข้มไปสว่าง) ได้สีสุดท้าย
  for (let k = 0; k < 20; k++) { const p = generatePalette(); assert.equal(p[bgIndex(p)], p.reduce((a, h) => { const [r, g, b] = hex(h), [R, G, B] = hex(a); return 299 * r + 587 * g + 114 * b > 299 * R + 587 * G + 114 * B ? h : a; })); }
});

test('ไฟล์ภาพที่ขาย: ช่องว่างเป็นสีพื้นหลังของวัน ไม่ใช่สีขาว', async () => {
  const png = await renderCanvas([{ x: 0, y: 0, color: 1 }], PAL, 256);
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  assert.deepEqual(at(0, 0), hex(PAL[1]));
  assert.deepEqual(at(200, 200), hex(PAL[3]));
  // ภาพตัวอย่าง (มีลายน้ำ) มุมที่ลายน้ำไม่ทับก็เป็นสีพื้นหลัง
  const prev = await sharp(await renderPreview([], PAL, 512)).removeAlpha().raw().toBuffer();
  const count = new Map();
  for (let i = 0; i < prev.length; i += 3) { const k = prev.slice(i, i + 3).join(); count.set(k, (count.get(k) || 0) + 1); }
  assert.equal([...count].sort((a, b) => b[1] - a[1])[0][0], hex(PAL[3]).join());
});

test('หน้าเว็บใช้สูตรเดียวกับเซิร์ฟเวอร์', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function bgIndex'), src.indexOf('}\n', src.indexOf('function bgIndex')) + 2);
  const clientBg = new Function('hex', fn + 'return bgIndex;')(hex);
  for (let k = 0; k < 50; k++) { const p = generatePalette(); assert.equal(clientBg(p), bgIndex(p)); }
  assert.equal(clientBg(PAL), 3);
  assert.doesNotMatch(src, /\[255, 255, 255\]/); // ไม่มีพื้นขาวตายตัวในหน้าวาดและตัวเล่นย้อน
});
