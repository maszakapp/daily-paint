import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { api, webhook } from './routes.js';
import { securityHeaders } from './security.js';
import { googleAuth } from './google.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);

  // webhook ต้องมาก่อน express.json() เพราะต้องใช้ body ดิบตรวจลายเซ็น
  app.use(webhook);

  app.use((req, res, next) => {
    const o = req.headers.origin;
    if (o && config.corsOrigins.includes(o)) {
      res.set({ 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS', Vary: 'Origin' });
      if (req.method === 'OPTIONS') return res.status(204).end();
    }
    next();
  });
  app.use(express.json({ limit: '3mb' }));
  app.use(googleAuth);
  app.use('/api', api);

  // สคริปต์ Aseprite (ใส่ที่อยู่เซิร์ฟเวอร์ให้อัตโนมัติ)
  const luaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'aseprite', 'daily-paint.lua');
  app.get('/daily-paint.lua', async (req, res, next) => {
    try {
      const lua = (await fs.readFile(luaPath, 'utf8')).replace('{{PUBLIC_URL}}', config.publicUrl);
      res.type('text/plain; charset=utf-8').attachment('daily-paint.lua').send(lua);
    } catch (e) { next(e); }
  });

  // หน้านโยบายความเป็นส่วนตัวและข้อกำหนด (เปิดได้โดยไม่ต้องล็อกอิน; ใส่ค่ากติกาปัจจุบันลงไป)
  const legalDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'legal');
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const legal = (file, title) => async (req, res, next) => {
    try {
      const [shell, body] = await Promise.all([fs.readFile(path.join(legalDir, 'page.html'), 'utf8'), fs.readFile(path.join(legalDir, file), 'utf8')]);
      const vals = {
        TITLE: title, CONTACT: config.contactEmail,
        SALE_HOURS: config.saleHours, PAINTER_SHARE: config.painterSharePercent, MIN_PAYOUT: (config.minPayoutSatang / 100).toLocaleString('en-US'),
      };
      // ส่วนที่ขึ้นกับการแบ่งรายได้: <!--share-->...<!--/share--> แสดงเมื่อเปิด, <!--noshare-->...<!--/noshare--> เมื่อปิด
      const cut = (s, tag) => s.replace(new RegExp(`<!--${tag}-->[\\s\\S]*?<!--/${tag}-->`, 'g'), '');
      const shaped = cut(body, config.revenueShare ? 'noshare' : 'share').replace(/<!--\/?(no)?share-->/g, '');
      const html = shell.replace('{{BODY}}', shaped).replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vals ? esc(vals[k]) : m));
      res.type('html').set('Cache-Control', 'public, max-age=300').send(html);
    } catch (e) { next(e); }
  };
  app.get('/privacy', legal('privacy.html', 'นโยบายความเป็นส่วนตัว / Privacy Policy'));
  app.get('/terms', legal('terms.html', 'ข้อกำหนดการใช้งาน / Terms of Use'));

  // หน้าเว็บ (โฟลเดอร์ public)
  const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  app.use(express.static(pub));

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'เซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง' });
  });
  return app;
}
