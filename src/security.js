// ความปลอดภัยพื้นฐาน: จำกัดความถี่การเรียก + header ป้องกันในเบราว์เซอร์
// (เก็บตัวนับในหน่วยความจำ: พอสำหรับเซิร์ฟเวอร์ตัวเดียว)

const buckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
}, 60_000).unref();

// คืนค่า true ถ้ายังไม่เกิน; นับครั้งเพิ่มทุกครั้งที่เรียก
export function hit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n++;
  return b.n <= max ? 0 : Math.ceil((b.reset - now) / 1000);
}
export const clear = key => buckets.delete(key);

// middleware: จำกัดตาม IP หรือผู้ใช้
export const rateLimit = ({ name, max, windowMs, by = 'ip' }) => (req, res, next) => {
  const who = by === 'user' && req.user ? `u${req.user.id}` : req.ip;
  const wait = hit(`${name}:${who}`, max, windowMs);
  if (!wait) return next();
  res.set('Retry-After', String(wait)).status(429).json({ error: 'ทำรายการถี่เกินไป รอสักครู่แล้วลองใหม่' });
};

// header ความปลอดภัย
export function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://api.omise.co https://*.omise.co",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

// นับการใส่รหัสผิดต่อบัญชี (รวมทุก IP): เกิน max ครั้งใน windowMs → ล็อกชั่วคราว
const fails = new Map();
export function loginLocked(email, max = 5) {
  const f = fails.get(email);
  return !!f && f.until > Date.now() && f.n >= max;
}
export function loginFailed(email, windowMs = 15 * 60e3) {
  const now = Date.now(), f = fails.get(email);
  if (!f || f.until < now) fails.set(email, { n: 1, until: now + windowMs });
  else { f.n++; f.until = now + windowMs; }
}
export const loginOk = email => fails.delete(email);
