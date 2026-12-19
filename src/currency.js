// ราคาดอลลาร์สำหรับเว็บภาษาอังกฤษ: แปลงจากราคาบาทด้วยอัตรา config.usdRate แล้วปัดขึ้นเป็น .49 หรือ .99
// ระบบรายได้ยังนับเป็นบาท (amount_satang) ส่วนดอลลาร์ที่เก็บจริงอยู่ใน orders.amount_minor
import { config } from './config.js';

export function usdCents(satang, rate = config.usdRate) {
  if (satang == null || !(rate > 0)) return null;
  const c = Math.ceil(satang / rate);
  if (c % 100 === 0) return Math.max(99, c - 1);
  const base = Math.floor(c / 100) * 100;
  return c <= base + 49 ? base + 49 : base + 99;
}

// แปลงยอดสกุลของออเดอร์ (เช่น เซ็นต์) กลับเป็นสตางค์ตามสัดส่วนราคาของออเดอร์นั้น
export function toOrderSatang(order, minor) {
  if (!Number.isFinite(minor)) return NaN;
  if ((order.currency || 'THB') === 'THB' || !order.amount_minor) return minor;
  return Math.round(minor * order.amount_satang / order.amount_minor);
}
