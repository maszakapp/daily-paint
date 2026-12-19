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
export function generatePalette() {
  const base = rnd(0, 360);
  const schemes = {
    analogous: [0, 25, -25, 50],
    complementary: [0, 180, 15, 195],
    triadic: [0, 120, 240, 20],
    split: [0, 150, 210, 30],
  };
  const hues = pick(Object.values(schemes));
  const lights = [14, 26, 38, 50, 60, 70, 80, 92];
  const out = lights.map((l, i) => {
    const h = base + hues[i % hues.length] + rnd(-8, 8);
    const s = l < 20 || l > 88 ? rnd(25, 45) : rnd(50, 85);
    return hslToHex(h, s, l + rnd(-3, 3));
  });
  return [...new Set(out)].length === 8 ? out : generatePalette();
}

// ครึ่งหนึ่งใช้จานสีคัดสรร ครึ่งหนึ่งสร้างใหม่
export const randomPalette = () => (Math.random() < 0.5 ? [...pick(PALETTES)] : generatePalette());

// สุ่มธีมที่ไม่ซ้ำกับธีมที่ใช้ไปเมื่อเร็วๆ นี้
export function randomTheme(recentThemes = []) {
  const used = new Set(recentThemes);
  const fresh = THEMES.filter(([th]) => !used.has(th));
  const [th, en] = pick(fresh.length ? fresh : THEMES);
  return { theme: th, theme_en: en };
}
