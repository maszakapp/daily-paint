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
// ทำแถบตัวหนังสือทึบพาดเฉียงทั้งภาพ บังพิกเซลบางส่วนจริง (ลบออกแล้วได้ภาพเต็มคืนไม่ได้)
function watermarkSvg(size) {
  const step = Math.round(size / 4), fs = Math.round(size / 16), rows = [];
  for (let k = -4; k <= 8; k++) {
    const y = k * step;
    // เส้นเฉียงวาดได้เสมอ แม้เครื่องเซิร์ฟเวอร์ไม่มีฟอนต์
    rows.push(`<rect x="${-size}" y="${y + Math.round(step / 2)}" width="${size * 3}" height="${Math.max(2, Math.round(fs / 4))}" fill="#ffffff" fill-opacity="0.6"/>`);
    rows.push(`<text x="${-size}" y="${y}" font-size="${fs}" font-family="sans-serif" font-weight="700" fill="#ffffff" fill-opacity="0.82" stroke="#000000" stroke-opacity="0.55" stroke-width="${Math.max(1, Math.round(fs / 14))}">${'DAILY PAINT · PREVIEW · '.repeat(8)}</text>`);
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g transform="rotate(-30 ${size / 2} ${size / 2})">${rows.join('')}</g></svg>`);
}

// ภาพเล็กไม่มีลายน้ำ สำหรับวางในภาพจำลองสินค้าเท่านั้น: ย่อจาก 256 เหลือ 128 แบบเฉลี่ยสี
// พิกเซลถูกผสมกัน ขยายกลับเป็นภาพคมชัดที่ขายไม่ได้ (ภาพ 256 แบบคมชัดคือภาพเต็มที่ขาย จึงไม่ส่งขนาดนั้น)
export const MOCK_SIZE = 128;
export async function renderMock(pixels, palette) {
  const base = await renderCanvas(pixels, palette, W);
  return sharp(base).resize(MOCK_SIZE, MOCK_SIZE, { kernel: 'lanczos3' }).png().toBuffer();
}

// ภาพตัวอย่างสำหรับหน้าร้าน (มีลายน้ำ)
export async function renderPreview(pixels, palette, size = 512) {
  const base = await renderCanvas(pixels, palette, size);
  return sharp(base).composite([{ input: watermarkSvg(size), top: 0, left: 0 }]).png().toBuffer();
}
