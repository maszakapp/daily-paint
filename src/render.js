import sharp from 'sharp';

const W = 256;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// วาดพิกเซลลงภาพ RGB 256x256 (พื้นขาว) แล้วขยายแบบคมชัด (nearest) เป็น PNG
export async function renderCanvas(pixels, palette, size = 2048) {
  const raw = Buffer.alloc(W * W * 3, 255);
  const rgb = palette.map(hex);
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
