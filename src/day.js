import { PALETTES, DEFAULT_THEMES, START_DAY } from './config.js';

const BKK = 7 * 3600e3;

// วันที่ตามเวลาไทย รูปแบบ YYYY-MM-DD
export const dayKey = (ms = Date.now()) => new Date(ms + BKK).toISOString().slice(0, 10);
export const addDays = (key, n) => new Date(Date.parse(key) + n * 864e5).toISOString().slice(0, 10);
// เที่ยงคืนเวลาไทยของวันนั้น (เวลาเริ่มวัน)
export const dayStartMs = key => Date.parse(key) - BKK;
export const dayNumber = key => Math.round((Date.parse(key) - Date.parse(START_DAY)) / 864e5) + 1;

const mod = (a, n) => ((a % n) + n) % n;
export const paletteFor = key => PALETTES[mod(dayNumber(key) - 1, PALETTES.length)];
export const defaultThemeFor = key => DEFAULT_THEMES[mod(dayNumber(key) - 1, DEFAULT_THEMES.length)];
