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

async function get(path, params) {
  const u = new URL(base() + path);
  for (const [k, v] of Object.entries({ api_key: key(), ...params })) u.searchParams.set(k, v);
  const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`GIPHY ${r.status}`);
  return r.json();
}

// ค้นหา (q ว่าง = GIF ยอดนิยม)
export async function searchGifs(q, lang = 'th') {
  const p = { limit: '24', rating: 'g' };
  const d = q ? await get('/search', { ...p, q: q.slice(0, 50), lang: lang === 'en' ? 'en' : 'th' }) : await get('/trending', p);
  return (d.data || []).map(pick).filter(Boolean);
}

// ดึงข้อมูล GIF ที่ผู้ใช้เลือกจาก GIPHY เอง (ไม่เชื่อลิงก์ที่หน้าเว็บส่งมา) และต้องเป็นระดับ G
export async function getGif(id) {
  if (!/^[A-Za-z0-9]{3,40}$/.test(String(id || ''))) return null;
  const d = await get(`/${id}`, {});
  if (!d?.data || String(d.data.rating || '').toLowerCase() !== 'g') return null;
  return pick(d.data);
}
