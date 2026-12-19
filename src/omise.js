import crypto from 'node:crypto';
import { config } from './config.js';

const API = 'https://api.omise.co';

async function call(method, path, form) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: 'Basic ' + Buffer.from(config.omiseSecretKey + ':').toString('base64'),
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const body = await res.json();
  if (!res.ok || body.object === 'error') {
    const err = new Error(`Omise: ${body.message || res.status}`);
    err.omise = body;
    throw err;
  }
  return body;
}

// สร้าง charge แบบ PromptPay (สร้าง source และ charge ในคำขอเดียวจากฝั่งเซิร์ฟเวอร์)
export function createPromptPayCharge({ amountSatang, orderId, day }) {
  return call('POST', '/charges', {
    amount: String(amountSatang),
    currency: 'THB',
    'source[type]': 'promptpay',
    description: `Daily paint ${day}`,
    'metadata[order_id]': orderId,
  });
}

// จ่ายด้วยบัตร: token มาจาก Omise.js ในเบราว์เซอร์ (เลขบัตรไม่ผ่านเซิร์ฟเวอร์เรา)
// ถ้าธนาคารต้องยืนยัน 3-D Secure charge จะมี authorize_uri ให้พาผู้ซื้อไป แล้ว Omise ส่งกลับมาที่ return_uri
export function createCardCharge({ amountSatang, orderId, day, token, returnUri }) {
  return call('POST', '/charges', {
    amount: String(amountSatang),
    currency: 'THB',
    card: token,
    return_uri: returnUri,
    description: `Daily paint ${day}`,
    'metadata[order_id]': orderId,
  });
}

export const retrieveCharge = id => call('GET', `/charges/${encodeURIComponent(id)}`);

// ตรวจลายเซ็น webhook ตามเอกสาร Omise:
// HMAC-SHA256( key = base64decode(secret), msg = timestamp + "." + rawBody ) แล้วเทียบแบบ hex
export function verifyWebhookSignature(rawBody, signatureHeader, timestampHeader, secret = config.omiseWebhookSecret, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || !signatureHeader || !timestampHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > toleranceSec) return false;
  const expected = crypto
    .createHmac('sha256', Buffer.from(secret, 'base64'))
    .update(`${timestampHeader}.`)
    .update(rawBody)
    .digest();
  // ช่วงเปลี่ยน secret จะมี 2 ลายเซ็นคั่นด้วย ,
  return String(signatureHeader).split(',').some(s => {
    const got = Buffer.from(s.trim(), 'hex');
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
}
