// ค้นหา GIF ผ่าน GIPHY (ไม่บังคับ: ไม่ตั้ง GIPHY_API_KEY = ไม่มีช่องค้นหา ส่ง GIF ได้ด้วยการอัปโหลดไฟล์อย่างเดียว)
// คีย์อยู่ที่เซิร์ฟเวอร์เท่านั้น หน้าเว็บค้นหาผ่าน /api/chat/gifs
// ใช้เฉพาะ GIF ระดับ G (เหมาะกับทุกวัย) และตรวจซ้ำกับ GIPHY ทุกครั้งก่อนบันทึกลงแชท

const key = () => (process.env.GIPHY_API_KEY || '').trim();
const base = () => (process.env.GIPHY_API_BASE || 'https://api.giphy.com/v1/gifs').replace(/\/$/, '');
export const giphyEnabled = () => !!key();

// รับเฉพาะลิงก์รูปของ GIPHY (กันลิงก์ไปเว็บอื่น)
export const okGiphyUrl = u => {
  try { const x = new URL(u); return x.protocol === 'https:' && /^(media\d?|i)\.giphy\.com$/.test(x.hostname); } catch { return false; }
};
const pick = g => {
  const im = g?.images?.fixed_width || g?.images?.downsized;
  const url = im?.webp || im?.url;
  const w = Number(im?.width), h = Number(im?.height);
  if (!g?.id || !okGiphyUrl(url) || !(w > 0 && h > 0)) return null;
  return { id: String(g.id), url, w, h };
};

// คีย์ทดลอง (beta) ของ GIPHY เรียกได้ชั่วโมงละ 100 ครั้ง จึงจำผลค้นหาไว้ และจำ GIF ที่เคยค้นเจอ
// ตอนส่ง GIF ที่เพิ่งค้นเจอจะไม่ต้องถาม GIPHY ซ้ำ
const SEARCH_TTL = 15 * 60e3, GIF_TTL = 6 * 3600e3, MAX_CACHE = 1000;
const searchCache = new Map(), gifCache = new Map();
const remember = (map, k, v, ttl) => {
  if (map.size >= MAX_CACHE) map.delete(map.keys().next().value);
  map.set(k, { v, until: Date.now() + ttl });
};
const recall = (map, k) => { const e = map.get(k); if (e && e.until > Date.now()) return e.v; map.delete(k); return undefined; };
export const clearGiphyCache = () => { searchCache.clear(); gifCache.clear(); };

// GIPHY ตอบ 429 = ครบโควตาของชั่วโมงนี้
export class GiphyLimit extends Error {}
async function get(path, params) {
  const u = new URL(base() + path);
  for (const [k, v] of Object.entries({ api_key: key(), ...params })) u.searchParams.set(k, v);
  const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
  if (r.status === 429) throw new GiphyLimit('GIPHY 429');
  if (!r.ok) throw new Error(`GIPHY ${r.status}`);
  return r.json();
}

// ค้นหา (q ว่าง = GIF ยอดนิยม)
export async function searchGifs(q, lang = 'th') {
  const term = String(q || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 50);
  const l = lang === 'en' ? 'en' : 'th';
  const ck = `${l}|${term}`;
  const hit = recall(searchCache, ck);
  if (hit) return hit;
  const p = { limit: '24', rating: 'g' };
  const d = term ? await get('/search', { ...p, q: term, lang: l }) : await get('/trending', p);
  // ผลค้นหาใช้ rating=g อยู่แล้ว จึงจำไว้เป็น GIF ที่ส่งได้
  const gifs = (d.data || []).filter(g => String(g.rating || 'g').toLowerCase() === 'g').map(pick).filter(Boolean);
  remember(searchCache, ck, gifs, SEARCH_TTL);
  for (const g of gifs) remember(gifCache, g.id, g, GIF_TTL);
  return gifs;
}

// ดึงข้อมูล GIF ที่ผู้ใช้เลือกจาก GIPHY เอง (ไม่เชื่อลิงก์ที่หน้าเว็บส่งมา) และต้องเป็นระดับ G
export async function getGif(id) {
  if (!/^[A-Za-z0-9]{3,40}$/.test(String(id || ''))) return null;
  const known = recall(gifCache, id);
  if (known) return known;
  const d = await get(`/${id}`, {});
  if (!d?.data || String(d.data.rating || '').toLowerCase() !== 'g') return null;
  const g = pick(d.data);
  if (g) remember(gifCache, g.id, g, GIF_TTL);
  return g;
}
