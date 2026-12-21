// สุ่มจานสีและธีมประจำวัน
import { PALETTES, THEMES } from './config.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

// สร้างจานสี 8 สีที่เข้ากัน: เลือกโทนหลักแบบสุ่ม แล้วไล่ความสว่างจากเข้มไปสว่าง
// มีสีเข้มไว้ตัดเส้น และสีสว่างไว้ทำไฮไลต์เสมอ
export function generatePalette(n = 8) {
  const base = rnd(0, 360);
  const schemes = {
    analogous: [0, 25, -25, 50],
    complementary: [0, 180, 15, 195],
    triadic: [0, 120, 240, 20],
    split: [0, 150, 210, 30],
  };
  const hues = pick(Object.values(schemes));
  // ไล่ความสว่างจากเข้ม (12) ถึงสว่าง (94) ตามจำนวนสี
  const lights = Array.from({ length: n }, (_, i) => 12 + (82 * i) / (n - 1));
  const out = lights.map((l, i) => {
    const h = base + hues[i % hues.length] + rnd(-8, 8);
    const s = l < 20 || l > 88 ? rnd(25, 45) : rnd(50, 85);
    return hslToHex(h, s, Math.min(96, Math.max(8, l + rnd(-2, 2))));
  });
  return [...new Set(out)].length === n ? out : generatePalette(n);
}

// จำนวนสีต่อวัน: สุ่มได้ตั้งแต่ 4 ถึง 16 สี (บางวัน 4 บางวัน 6 บางวัน 12)
export const MIN_COLORS = 4, MAX_COLORS = 16;

// สุ่มจำนวนสี 4–16 ทุกวัน; ถ้าได้ 8 สี ครึ่งหนึ่งใช้จานสีคัดสรร
export function randomPalette() {
  const n = MIN_COLORS + Math.floor(Math.random() * (MAX_COLORS - MIN_COLORS + 1));
  if (n === 8 && Math.random() < 0.5) return [...pick(PALETTES)];
  return generatePalette(n);
}

// ตรวจจานสีที่ผู้ดูแลส่งมา (จากปุ่มสุ่ม): 4–16 สี รูปแบบ #rrggbb ไม่ซ้ำกัน คืนค่าเป็นตัวพิมพ์เล็ก หรือ null ถ้าไม่ถูกต้อง
export function cleanPalette(p) {
  if (!Array.isArray(p) || p.length < MIN_COLORS || p.length > MAX_COLORS) return null;
  if (!p.every(h => typeof h === 'string' && /^#[0-9a-fA-F]{6}$/.test(h))) return null;
  const out = p.map(h => h.toLowerCase());
  return new Set(out).size === out.length ? out : null;
}

// สุ่มธีมที่ไม่ซ้ำกับธีมที่ใช้ไปเมื่อเร็วๆ นี้
export function randomTheme(recentThemes = []) {
  const used = new Set(recentThemes);
  const fresh = THEMES.filter(([th]) => !used.has(th));
  const [th, en] = pick(fresh.length ? fresh : THEMES);
  return { theme: th, theme_en: en };
}
