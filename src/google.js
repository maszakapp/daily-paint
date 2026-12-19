// เข้าสู่ระบบด้วย Google (OAuth 2.0 / OpenID Connect แบบ authorization code + PKCE ฝั่งเซิร์ฟเวอร์)
// ต้องตั้ง GOOGLE_CLIENT_ID และ GOOGLE_CLIENT_SECRET; ถ้าไม่ได้ตั้ง ปุ่มจะไม่แสดงและเส้นทางนี้ตอบ 404
import express from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { q, tx } from './db.js';
import { signToken } from './auth.js';
import { rateLimit } from './security.js';

export const googleEnabled = () => !!(config.googleClientId && config.googleClientSecret);
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const COOKIE = 'dp_google';
const COOKIE_PATH = '/api/auth/google';
export const redirectUri = () => `${config.publicUrl}/api/auth/google/callback`;

const b64url = buf => Buffer.from(buf).toString('base64url');
const readCookie = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
};
const cookieAttrs = req => `Path=${COOKIE_PATH}; HttpOnly; SameSite=Lax${req.secure || config.publicUrl.startsWith('https://') ? '; Secure' : ''}`;
const clearCookie = (req, res) => res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieAttrs(req)}`);
// กลับไปหน้าเว็บ: ส่งโทเคนทาง # (ไม่ถูกส่งไปเซิร์ฟเวอร์และไม่อยู่ใน Referer) หน้าเว็บจะลบออกจากแถบที่อยู่ทันที
const back = (res, hash) => res.redirect(302, `/#${hash}`);
const fail = (req, res, code) => { clearCookie(req, res); return back(res, `autherr=${encodeURIComponent(code)}`); };

export const googleAuth = express.Router();

// หน้าเว็บถามว่าเปิดปุ่ม Google ไหม
googleAuth.get('/api/auth/config', (req, res) => res.json({ google: googleEnabled() }));

// 1) เริ่ม: สร้าง state, nonce, PKCE verifier เก็บในคุกกี้ที่เซ็นแล้ว (อายุ 10 นาที) แล้วส่งไป Google
googleAuth.get('/api/auth/google/start', rateLimit({ name: 'gstart', max: 30, windowMs: 15 * 60e3 }), (req, res) => {
  if (!googleEnabled()) return res.status(404).end();
  const state = b64url(crypto.randomBytes(24)), nonce = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const signed = jwt.sign({ kind: 'google', state, nonce, verifier }, config.jwtSecret, { expiresIn: '10m' });
  res.append('Set-Cookie', `${COOKIE}=${encodeURIComponent(signed)}; Max-Age=600; ${cookieAttrs(req)}`);
  const u = new URL(GOOGLE_AUTH_URL);
  u.search = new URLSearchParams({
    client_id: config.googleClientId, redirect_uri: redirectUri(), response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  res.set('Cache-Control', 'no-store').redirect(302, u.toString());
});

// 2) Google ส่งกลับมาพร้อม code: ตรวจ state, แลก code (พร้อม PKCE verifier) ที่ token endpoint ของ Google โดยตรง
googleAuth.get('/api/auth/google/callback', rateLimit({ name: 'gcb', max: 30, windowMs: 15 * 60e3 }), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    if (!googleEnabled()) return res.status(404).end();
    let saved;
    try {
      saved = jwt.verify(readCookie(req, COOKIE) || '', config.jwtSecret);
      if (saved.kind !== 'google') throw new Error('kind');
    } catch { return fail(req, res, 'expired'); }
    const state = String(req.query.state || '');
    const a = Buffer.from(state), b = Buffer.from(saved.state);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return fail(req, res, 'state');
    if (req.query.error) return fail(req, res, 'cancelled');
    const code = String(req.query.code || '');
    if (!code) return fail(req, res, 'state');

    const tr = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: config.googleClientId, client_secret: config.googleClientSecret,
        redirect_uri: redirectUri(), grant_type: 'authorization_code', code_verifier: saved.verifier,
      }).toString(),
    });
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !tok.id_token) { console.error('[google] token exchange failed', tr.status, tok.error); return fail(req, res, 'google'); }

    // id_token มาจาก token endpoint ของ Google โดยตรงผ่าน TLS จึงตรวจ iss/aud/exp/nonce ได้โดยไม่ต้องตรวจลายเซ็น (OIDC Core 3.1.3.7)
    let idt;
    try { idt = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString('utf8')); } catch { return fail(req, res, 'google'); }
    const now = Math.floor(Date.now() / 1000);
    const audOk = Array.isArray(idt.aud) ? idt.aud.includes(config.googleClientId) : idt.aud === config.googleClientId;
    if (!ISSUERS.includes(idt.iss) || !audOk || !(idt.exp > now) || idt.nonce !== saved.nonce || typeof idt.sub !== 'string' || !idt.sub)
      return fail(req, res, 'google');
    if (idt.email_verified !== true || typeof idt.email !== 'string') return fail(req, res, 'unverified');

    const out = await signInWithGoogle({ sub: idt.sub, email: idt.email.toLowerCase() });
    if (out.error) return fail(req, res, out.error);
    clearCookie(req, res);
    return back(res, `login=${encodeURIComponent(signToken(out.user, { amr: 'google' }))}${out.linked ? '&linked=1' : ''}`);
  } catch (e) { next(e); }
});

// หา/ผูก/สร้างบัญชีจากบัญชี Google ที่ยืนยันอีเมลแล้ว
// - เคยผูกแล้ว → เข้าบัญชีนั้น
// - มีบัญชีอีเมลเดียวกันที่สมัครด้วยรหัสผ่าน → ผูกเข้าด้วยกัน แต่เพราะการสมัครด้วยรหัสผ่านไม่เคยยืนยันอีเมล
//   บัญชีนั้นอาจเป็นของคนอื่นที่สมัครด้วยอีเมลเราไว้ก่อน จึงตัดทุกอย่างที่คนเดิมอาจตั้งไว้: ล็อกอินเก่าทุกเครื่อง,
//   รหัสผ่าน, รหัสเชื่อม Aseprite, เลข PromptPay และคำขอถอนเงินที่ยังไม่โอน (คืนยอดเข้าบัญชี)
// - ไม่มี → สร้างบัญชีใหม่เป็นผู้ซื้อ (Google ไม่ให้สิทธิ์ผู้ดูแลหรือนักวาด)
export async function signInWithGoogle({ sub, email }) {
  return tx(async c => {
    const bySub = (await c.query(`SELECT * FROM users WHERE google_sub=$1 FOR UPDATE`, [sub])).rows[0];
    if (bySub) return { user: bySub, linked: false };
    const byEmail = (await c.query(`SELECT * FROM users WHERE email=$1 FOR UPDATE`, [email])).rows[0];
    if (byEmail) {
      if (byEmail.google_sub) return { error: 'conflict' }; // อีเมลนี้ผูกกับบัญชี Google อื่นไว้แล้ว
      const unusable = '!google-link:' + crypto.randomBytes(16).toString('hex'); // ไม่ใช่ bcrypt hash จึงไม่มีรหัสไหนตรง
      const user = (await c.query(
        `UPDATE users SET google_sub=$2, token_ver=token_ver+1, password_hash=$3, password_set=false, promptpay_id=NULL
          WHERE id=$1 RETURNING *`, [byEmail.id, sub, unusable])).rows[0];
      await c.query(`DELETE FROM ase_tokens WHERE user_id=$1`, [user.id]);
      const pend = (await c.query(
        `UPDATE payouts SET status='rejected', decided_at=now(), note='ยกเลิกอัตโนมัติเมื่อผูกบัญชี Google'
          WHERE painter_id=$1 AND status='requested' RETURNING id, amount_satang`, [user.id])).rows;
      for (const p of pend)
        await c.query(`INSERT INTO ledger (painter_id, amount_satang, kind, payout_id) VALUES ($1,$2,'payout_reversal',$3)`, [user.id, p.amount_satang, p.id]);
      return { user, linked: true };
    }
    const unusable = '!google:' + crypto.randomBytes(16).toString('hex');
    const user = (await c.query(
      `INSERT INTO users (email, password_hash, display_name, role, google_sub, password_set)
       VALUES ($1,$2,$3,'buyer',$4,false) RETURNING *`,
      [email, unusable, `artist-${crypto.randomInt(10000, 100000)}`, sub])).rows[0];
    return { user, linked: false };
  });
}
