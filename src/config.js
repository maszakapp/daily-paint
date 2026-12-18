import 'dotenv/config';

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const config = {
  port: num(process.env.PORT, 3000),
  publicUrl: (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  omiseSecretKey: process.env.OMISE_SECRET_KEY,
  omiseWebhookSecret: process.env.OMISE_WEBHOOK_SECRET,
  dailyPixelLimit: num(process.env.DAILY_PIXEL_LIMIT, 10000),
  priceSatang: num(process.env.PRICE_SATANG, 4900),
  saleHours: num(process.env.SALE_HOURS, 24),
  painterSharePercent: num(process.env.PAINTER_SHARE_PERCENT, 90),
  minPayoutSatang: num(process.env.MIN_PAYOUT_SATANG, 10000),
  storageDir: process.env.STORAGE_DIR || './storage',
};

if (!config.jwtSecret || config.jwtSecret === 'change-me') {
  if (process.env.NODE_ENV === 'production') throw new Error('ต้องตั้ง JWT_SECRET ก่อนรันจริง');
  config.jwtSecret = config.jwtSecret || 'dev-only-secret';
}

// จานสี 8 สี หมุนวนรายวัน (ชุดเดียวกับหน้าเว็บ)
export const PALETTES = [
  ['#1a1c2c','#5d275d','#b13e53','#ef7d57','#ffcd75','#a7f070','#38b764','#257179'],
  ['#29366f','#3b5dc9','#41a6f6','#73eff7','#f4f4f4','#94b0c2','#566c86','#333c57'],
  ['#2b0f54','#ab1f65','#ff4f69','#fff7f8','#ff8142','#ffda45','#3368dc','#49e7ec'],
  ['#0d2b45','#203c56','#544e68','#8d697a','#d08159','#ffaa5e','#ffd4a3','#ffecd6'],
  ['#000000','#ffffff','#ff004d','#ffa300','#ffec27','#00e436','#29adff','#ff77a8'],
  ['#264653','#2a9d8f','#8ab17d','#e9c46a','#f4a261','#e76f51','#fefae0','#1d3557'],
  ['#1b1b3a','#693668','#a74482','#f84aa7','#ff3562','#fcbf49','#eae2b7','#003049'],
  ['#2e222f','#625565','#966c6c','#ab947a','#d6c6a8','#7f708a','#9babb2','#c7dcd0'],
];
export const DEFAULT_THEMES = ['ทะเลยามเย็น','เมืองแห่งอนาคต','สัตว์เลี้ยงตัวโปรด','อวกาศ','ตลาดน้ำ','ป่าเวทมนตร์','ขนมไทย','หุ่นยนต์','ฤดูหนาว','ดนตรี'];
export const START_DAY = '2026-12-19';
