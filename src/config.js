import 'dotenv/config';

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const config = {
  port: num(process.env.PORT, 3000),
  // PUBLIC_URL ถ้าไม่ได้ตั้ง ใช้โดเมนที่ Railway ให้มา (RAILWAY_PUBLIC_DOMAIN)
  publicUrl: (process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${process.env.PORT || 3000}`)).replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  omiseSecretKey: process.env.OMISE_SECRET_KEY,
  omiseWebhookSecret: process.env.OMISE_WEBHOOK_SECRET,
  // ราคาปกติ และราคาเปิดตัวใน launchHours ชั่วโมงแรกหลังจบแคนวาส (ผู้ดูแลแก้ได้ทีละแคนวาส)
  priceSatang: num(process.env.PRICE_SATANG, 14900),
  launchPriceSatang: num(process.env.LAUNCH_PRICE_SATANG, 7900),
  launchHours: num(process.env.LAUNCH_HOURS, 24),
  // ราคาดอลลาร์สำหรับเว็บภาษาอังกฤษ: บาทต่อ 1 ดอลลาร์ (ปัดราคาขึ้นเป็น .49 หรือ .99)
  usdRate: num(process.env.USD_RATE, 34),
  // ราคาสิทธิ์เชิงพาณิชย์ (ไม่มีราคาเปิดตัว) ผู้ดูแลแก้ได้ทีละแคนวาส
  commercialPriceSatang: num(process.env.COMMERCIAL_PRICE_SATANG, 49900),
  // ใช้เฉพาะเมื่อ AUTO_CLOSE=on: ปิดการขายหลังกี่ชั่วโมง
  saleHours: num(process.env.SALE_HOURS, 24),
  painterSharePercent: num(process.env.PAINTER_SHARE_PERCENT, 90),
  // แบ่งรายได้ให้นักวาดในเว็บ (ค่าเริ่มต้นปิด: เงินเข้าเจ้าของเว็บทั้งหมด ทีมแบ่งกันเองนอกระบบ)
  // เปิด: REVENUE_SHARE=on — ออเดอร์ที่จ่ายก่อนเปิดจะไม่ถูกแบ่งย้อนหลัง
  revenueShare: /^(1|true|on|yes)$/i.test(String(process.env.REVENUE_SHARE || '').trim()),
  // ปิดแคนวาสเองตอนเที่ยงคืนแบบเดิม (ค่าเริ่มต้นปิด: แคนวาสวาดต่อได้หลายวัน)
  autoClose: /^(1|true|on|yes)$/i.test(String(process.env.AUTO_CLOSE || '').trim()),
  minPayoutSatang: num(process.env.MIN_PAYOUT_SATANG, 10000),
  storageDir: process.env.STORAGE_DIR || './storage',
  // จ่ายด้วยบัตรผ่าน Omise ต้องมี public key (pkey_...) ด้วย; ไม่ตั้ง = ไม่แสดงตัวเลือกบัตร
  omisePublicKey: (process.env.OMISE_PUBLIC_KEY || '').trim(),
  // PayPal (ไม่ตั้ง = ไม่แสดงตัวเลือก PayPal) PAYPAL_MODE = sandbox หรือ live
  paypalClientId: (process.env.PAYPAL_CLIENT_ID || '').trim(),
  paypalClientSecret: (process.env.PAYPAL_CLIENT_SECRET || '').trim(),
  paypalMode: (process.env.PAYPAL_MODE || 'sandbox').trim() === 'live' ? 'live' : 'sandbox',
  paypalWebhookId: (process.env.PAYPAL_WEBHOOK_ID || '').trim(),
  // Stripe Checkout (ไม่ตั้ง = ไม่ใช้ Stripe)
  stripeSecretKey: (process.env.STRIPE_SECRET_KEY || '').trim(),
  stripePublishableKey: (process.env.STRIPE_PUBLISHABLE_KEY || '').trim(),
  stripeWebhookSecret: (process.env.STRIPE_WEBHOOK_SECRET || '').trim(),
  // ถ้ามีทั้ง Omise และ Stripe ให้แต่ละช่องทางใช้ผู้ให้บริการไหน (ค่าเริ่มต้น: บัตร = stripe, PromptPay = omise)
  cardProvider: (process.env.CARD_PROVIDER || 'stripe').trim().toLowerCase(),
  promptpayProvider: (process.env.PROMPTPAY_PROVIDER || 'omise').trim().toLowerCase(),
  // อีเมลติดต่อที่แสดงในหน้านโยบายความเป็นส่วนตัวและข้อกำหนด
  contactEmail: (process.env.CONTACT_EMAIL || 'maszakapp@gmail.com').trim(),
  // เข้าสู่ระบบด้วย Google (ไม่ตั้ง = ไม่แสดงปุ่ม)
  googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
};

// ถ้าไม่ได้ตั้ง JWT_SECRET เซิร์ฟเวอร์จะสร้างรหัสสุ่มเองแล้วเก็บในฐานข้อมูล (ดู server.js)
if (config.jwtSecret === 'change-me') config.jwtSecret = undefined;

// จานสีคัดสรร 8 สี (ระบบสุ่มเลือกจากชุดนี้ หรือสร้างจานสีใหม่)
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
// ธีม [ไทย, English] — ระบบสุ่มวันละหนึ่งธีม ไม่ซ้ำกับ 14 วันล่าสุด
export const THEMES = [
  ['ทะเลยามเย็น','Sunset sea'],['เมืองแห่งอนาคต','Future city'],['สัตว์เลี้ยงตัวโปรด','Favorite pet'],['อวกาศ','Outer space'],
  ['ตลาดน้ำ','Floating market'],['ป่าเวทมนตร์','Magic forest'],['ขนมไทย','Thai desserts'],['หุ่นยนต์','Robots'],
  ['ฤดูหนาว','Winter'],['ดนตรี','Music'],['ใต้ทะเลลึก','Deep sea'],['ปราสาท','Castle'],['ไดโนเสาร์','Dinosaurs'],
  ['ผลไม้','Fruit'],['รถไฟ','Trains'],['ร้านกาแฟ','Coffee shop'],['ภูเขาไฟ','Volcano'],['สวนดอกไม้','Flower garden'],
  ['ยานอวกาศ','Spaceship'],['เกมเก่า','Retro games'],['ฝนตก','Rainy day'],['แมว','Cats'],['มังกร','Dragons'],
  ['ทะเลทราย','Desert'],['ขั้วโลกเหนือ','North Pole'],['ตึกระฟ้า','Skyscrapers'],['งานวัด','Temple fair'],['สตรีทฟู้ด','Street food'],
  ['เรือโจรสลัด','Pirate ship'],['ผีน่ารัก','Cute ghosts'],['สวนสนุก','Theme park'],['ป่าเขตร้อน','Rainforest'],
  ['ห้องนอนของฉัน','My bedroom'],['ซูเปอร์ฮีโร่','Superheroes'],['ทุ่งนา','Rice fields'],['ดวงจันทร์','The moon'],
  ['พายุ','Storm'],['หนังสือนิทาน','Storybook'],['ตู้ปลา','Aquarium'],['ขนมหวาน','Candy land'],
];
export const START_DAY = '2026-12-19';
