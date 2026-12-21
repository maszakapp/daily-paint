// จานสีจาก Lospec (lospec.com/palette-list): ผู้ดูแลวางลิงก์จานสีที่เลือกเอง แล้วเซิร์ฟเวอร์ดึงจานสีชุดนั้นชุดเดียว
// ผ่านที่อยู่ JSON ที่ Lospec เปิดไว้ให้โปรแกรมใช้ (lospec.com/palettes/api): /palette-list/{slug}.json
// ไม่ดึงรายการจานสีทั้งหมดมาสุ่ม เพราะข้อกำหนดของ Lospec ห้ามไล่เก็บข้อมูลจากเว็บ (scrape/crawl)
import { cleanPalette, MIN_COLORS, MAX_COLORS } from './random.js';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// รับลิงก์ lospec.com/palette-list/ชื่อ หรือชื่อจานสี (slug) คืน slug หรือ null
export function lospecSlug(input) {
  let s = String(input || '').trim();
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?lospec\.com\/palette-list\/([^/?#\s]+?)(?:\.(?:json|csv|hex|gpl|pal|png|txt|ase))?\/?(?:[?#].*)?$/i);
  if (m) s = m[1];
  s = s.toLowerCase();
  return s.length <= 100 && SLUG.test(s) ? s : null;
}

export const lospecUrl = slug => `https://lospec.com/palette-list/${slug}`;

// ดึงจานสีหนึ่งชุด คืน { slug, name, author, palette } หรือ { error, status }
export async function fetchLospec(input) {
  const slug = lospecSlug(input);
  if (!slug) return { error: 'ลิงก์จานสี Lospec ไม่ถูกต้อง (เช่น https://lospec.com/palette-list/sweetie-16)', status: 400 };
  let r;
  try {
    r = await fetch(`${lospecUrl(slug)}.json`, { headers: { Accept: 'application/json', 'User-Agent': 'DailyPaint' }, signal: AbortSignal.timeout(8000) });
  } catch {
    return { error: 'ติดต่อ Lospec ไม่ได้ ลองใหม่อีกครั้ง', status: 502 };
  }
  if (r.status === 404) return { error: 'ไม่พบจานสีนี้บน Lospec', status: 404 };
  if (!r.ok) return { error: 'Lospec ตอบกลับผิดพลาด ลองใหม่อีกครั้ง', status: 502 };
  const d = await r.json().catch(() => null);
  const colors = Array.isArray(d?.colors) ? d.colors.map(c => '#' + String(c).replace(/^#/, '')) : null;
  if (!colors) return { error: 'อ่านจานสีจาก Lospec ไม่ได้', status: 502 };
  if (colors.length < MIN_COLORS || colors.length > MAX_COLORS)
    return { error: `จานสีนี้มี ${colors.length} สี ใช้ได้ ${MIN_COLORS}–${MAX_COLORS} สี`, status: 400 };
  const palette = cleanPalette(colors);
  if (!palette) return { error: 'จานสีนี้มีสีซ้ำหรือรูปแบบสีไม่ถูกต้อง', status: 400 };
  const text = v => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80) : '');
  return { slug, name: text(d.name) || slug, author: text(d.author), palette };
}
