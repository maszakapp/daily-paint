import sharp from 'sharp';

const W = 256;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// สีพื้นหลังของแคนวาส = สีที่สว่างที่สุดในจานสีของวันนั้น (ช่องว่างแสดงสีนี้ ไม่ใช่สีขาว)
// สูตรเดียวกับ public/app.js และสคริปต์ Aseprite (DP.bgIndex) ถ้าสว่างเท่ากันใช้สีที่มาก่อน
export function bgIndex(palette) {
  let best = 0, bl = -1;
  palette.forEach((h, i) => { const [r, g, b] = hex(h), l = 299 * r + 587 * g + 114 * b; if (l > bl) { bl = l; best = i; } });
  return best;
}

// วาดพิกเซลลงภาพ RGB 256x256 บนสีพื้นหลังของวัน แล้วขยายแบบคมชัด (nearest) เป็น PNG
// พื้นหลังไม่ใช่พิกเซลของใคร จึงไม่นับในส่วนแบ่งรายได้
export async function renderCanvas(pixels, palette, size = 2048) {
  const rgb = palette.map(hex), bg = rgb[bgIndex(palette)];
  const raw = Buffer.alloc(W * W * 3);
  for (let i = 0; i < W * W; i++) { raw[i * 3] = bg[0]; raw[i * 3 + 1] = bg[1]; raw[i * 3 + 2] = bg[2]; }
  for (const p of pixels) {
    const c = rgb[p.color];
    if (!c) continue;
    const i = (p.y * W + p.x) * 3;
    raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
  }
  return sharp(raw, { raw: { width: W, height: W, channels: 3 } })
    .resize(size, size, { kernel: 'nearest' })
    .png()
    .toBuffer();
}

// ภาพ 1:1 ขนาด 256x256 พื้นโปร่งใส (ใช้เป็นเลเยอร์อ้างอิงในสคริปต์ Aseprite)
export function renderLive(pixels, palette) {
  const raw = Buffer.alloc(W * W * 4, 0);
  const rgb = palette.map(hex);
  for (const p of pixels) {
    const c = rgb[p.color];
    if (!c) continue;
    const i = (p.y * W + p.x) * 4;
    raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = 255;
  }
  return sharp(raw, { raw: { width: W, height: W, channels: 4 } }).png().toBuffer();
}

// ลายน้ำสำหรับภาพตัวอย่าง: ภาพตัวอย่างขยายจาก 256 แบบคมชัด ถ้าไม่มีลายน้ำจะได้ภาพเดียวกับไฟล์ที่ขาย
// ตัวอักษรวาดเป็นพิกเซลเอง (เครื่องเซิร์ฟเวอร์ไม่มีฟอนต์ ข้อความ SVG จึงกลายเป็นกล่องสี่เหลี่ยม)
// ทำเป็นแถวข้อความ "DAILY PAINT" พาดเฉียงห่างๆ สีขาวจาง (30%) มีเงาจางมาก ไม่มีแถบทึบ
const GLYPHS = {
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  '·': ['00000', '00000', '00000', '00100', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
export const WM_TEXT = 'DAILY PAINT · ';
// path ของข้อความหนึ่งชุด หน่วยละ 1 (ตัวละ 5x7 เว้น 1)
function textPath(text) {
  let d = '';
  [...text].forEach((ch, n) => (GLYPHS[ch] || GLYPHS[' ']).forEach((row, y) => {
    for (let x = 0; x < 5; x++) if (row[x] === '1') d += `M${n * 6 + x} ${y}h1v1h-1z`;
  }));
  return d;
}
export function watermarkSvg(size) {
  const u = size / 128, cols = WM_TEXT.length * 6, step = Math.round(size / 3), rows = [];
  for (let k = -2; k <= 4; k++) for (let j = -2; j <= 2; j++) {
    const x = j * cols * u + (k % 2 ? cols * u / 2 : 0);
    rows.push(`<use xlink:href="#w" x="${x / u}" y="${(k * step) / u}"/>`);
  }
  const uses = rows.join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}">` +
    `<defs><path id="w" d="${textPath(WM_TEXT)}"/></defs>` +
    `<g transform="rotate(-30 ${size / 2} ${size / 2}) scale(${u})">` +
    `<g transform="translate(0.5 0.5)" fill="#000000" fill-opacity="0.1">${uses}</g>` +
    `<g fill="#ffffff" fill-opacity="0.3">${uses}</g></g></svg>`);
}

// ภาพเล็กไม่มีลายน้ำ สำหรับวางในภาพจำลองสินค้าเท่านั้น: ย่อจาก 256 เหลือ 128 แบบเลือกพิกเซล (คมเป็นพิกเซลอาร์ต)
// เหลือแค่หนึ่งในสี่ของพิกเซล ขยายกลับเป็นภาพเต็มที่ขายไม่ได้ (ภาพ 256 แบบคมชัดคือภาพเต็มที่ขาย จึงไม่ส่งขนาดนั้น)
export const MOCK_SIZE = 128;
export async function renderMock(pixels, palette) {
  const base = await renderCanvas(pixels, palette, W);
  return sharp(base).resize(MOCK_SIZE, MOCK_SIZE, { kernel: 'nearest' }).png().toBuffer();
}

// ภาพตัวอย่างสำหรับหน้าร้าน (มีลายน้ำ)
export async function renderPreview(pixels, palette, size = 512) {
  const base = await renderCanvas(pixels, palette, size);
  return sharp(base).composite([{ input: watermarkSvg(size), top: 0, left: 0 }]).png().toBuffer();
}
