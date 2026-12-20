// ตัวกรองคำหยาบ ภาษาไทย + อังกฤษ (ใช้กับแชทและชื่อที่แสดง)
//
// วิธีคิด:
// - ทำข้อความให้เป็นรูปมาตรฐานก่อน: ตัวพิมพ์เล็ก, ตัดอักขระล่องหน, แปลงตัวที่หน้าตาคล้ายกัน
//   (ตัวอักษรรัสเซีย/กรีก, ฅ→ค, ศ/ษ→ส), ตัดจุด/ขีด/ช่องว่างที่แทรกระหว่างตัวอักษรไทย
// - ภาษาไทยไม่เว้นวรรคระหว่างคำ จึงหาแบบ "มีอยู่ตรงไหนก็ได้" แล้วยกเว้นคำปกติที่บังเอิญมีคำหยาบซ้อนอยู่
//   (เช่น หีบ, แม่งาน, กู้, กูเกิล, สัดส่วน) โดยคำยกเว้นต้องจบคำจริง (ตัวถัดไปไม่ใช่สระ/วรรณยุกต์ที่ต้องเกาะตัวหน้า)
// - วรรณยุกต์: คำในรายการที่ไม่มีวรรณยุกต์ ข้อความจะเติมวรรณยุกต์มาก็ยังจับได้ (ค่วย)
//   คำที่มีวรรณยุกต์ ใช้วรรณยุกต์ตัวไหนก็ได้ (เหี้ย/เหี่ย/เหี๊ย) แต่ต้องมี (เชี่ย ไม่จับ เชียร์/เชียงใหม่)
// - ตัวอักษรซ้ำ (fuuuck, ควยยย) จับได้ทุกคำ
// - อังกฤษ: คำที่ไม่มีคำปกติซ้อน (fuck, shit) หาตรงไหนก็ได้ คำสั้นที่ซ้อนในคำปกติบ่อย (ass, dick, cum)
//   ต้องเป็นคำเดี่ยว ตัวอักษรที่เว้นวรรคทีละตัว (f u c k, s.h.i.t) จับได้ แต่ไม่จับคำที่บังเอิญต่อกันข้ามคำ (push it)
// - เลขแทนตัวอักษร (sh1t, a$$, f@ck) และ * แทนตัวอักษร (f*ck) จับได้
// ผู้ดูแลเพิ่มคำที่ห้ามและคำยกเว้นเองได้ในหน้าผู้ดูแล

// ---------- รายการคำ ----------
// ไทย: หาตรงไหนก็ได้
export const THAI_WORDS = [
  'ควย', 'เหี้ย', 'เชี่ย', 'เชี้ย', 'เชร็ด', 'เชรด', 'เย็ด', 'หี', 'แตด', 'สัส', 'สัด', 'มึง', 'กู', 'แม่ง', 'พ่อง',
  'ระยำ', 'จัญไร', 'ชิบหาย', 'ฉิบหาย', 'ตอแหล', 'สถุน', 'เงี่ยน', 'ดอกทอง', 'อีดอก', 'อีร่าน', 'อีกะหรี่', 'ส้นตีน',
  'ไอ้สัตว์', 'อีสัตว์', 'ไอ้ควาย', 'อีควาย', 'ไอ้เวร', 'อีเวร', 'ตายห่า', 'ไอ้ห่า', 'อีห่า', 'ห่าราก', 'ชาติหมา',
];
// ไทย: คำปกติที่มีคำข้างบนซ้อนอยู่
export const THAI_ALLOW = [
  'หีบ', 'แม่งาน', 'แม่งู', 'กู้', 'กูเกิล', 'กูเกิ้ล', 'กูรู', 'กูด', 'สัดส่วน', 'แม่งอน', 'แม่งาม', 'แม่งง', 'เหี่ยว', 'โหดเหี้ยม', 'เหี้ยมโหด', 'ดอกทองกวาว',
];
// อังกฤษ: หาตรงไหนก็ได้ (ซ้อนในคำอื่นก็นับ)
export const EN_STEMS = [
  'fuck', 'fck', 'motherf', 'shit', 'bitch', 'cunt', 'bastard', 'asshole', 'dumbass', 'jackass', 'smartass', 'dickhead',
  'cocksuck', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'wanker', 'bollock', 'twat', 'pussy', 'dildo', 'porn', 'retard',
  'douchebag',
];
// อังกฤษ: ต้องเป็นคำเดี่ยว
export const EN_WORDS = ['ass', 'arse', 'dick', 'dicks', 'cock', 'cocks', 'cum', 'tit', 'tits', 'piss', 'prick', 'wtf', 'stfu', 'rape', 'fag', 'fags', 'wank', 'kuy', 'kuay', 'hia'];
export const EN_ALLOW = ['scunthorpe', 'shiitake', 'shitake', 'pussycat', 'retardant'];

// ---------- ทำข้อความให้เป็นรูปมาตรฐาน ----------
const LOOKALIKE = {
  // รัสเซีย / กรีก ที่หน้าตาเหมือนอังกฤษ
  'а': 'a', 'е': 'e', 'о': 'o', 'с': 'c', 'р': 'p', 'х': 'x', 'у': 'y', 'і': 'i', 'к': 'k', 'м': 'm', 'т': 't', 'н': 'h', 'в': 'b', 'ѕ': 's',
  'α': 'a', 'ε': 'e', 'ο': 'o', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'τ': 't', 'ρ': 'p', 'υ': 'u', 'μ': 'u',
  // ไทยที่ใช้แทนกัน
  'ฅ': 'ค', 'ฃ': 'ข', 'ศ': 'ส', 'ษ': 'ส',
};
const LEET = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '+': 't', '8': 'b', '9': 'g' };
const INVISIBLE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const THAI = '\u0E01-\u0E4E';
const TONES = '\u0E48-\u0E4B';
// สระหลัง/บน/ล่าง วรรณยุกต์ และเครื่องหมายที่ต้องเกาะตัวหน้า (ขึ้นต้นพยางค์ไม่ได้)
const THAI_TRAIL = '\u0E30-\u0E3A\u0E45\u0E47-\u0E4E';

function normalize(s, leet) {
  let t = String(s || '').normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
  t = t.replace(INVISIBLE, '');
  let out = '';
  for (const ch of t) {
    let c = LOOKALIKE[ch] || ch;
    if (leet && LEET[c]) c = LEET[c];
    if (c === '#' || c === '%') c = '*';
    out += /[a-z*]/.test(c) || (c >= '\u0E01' && c <= '\u0E4E') ? c : ' ';
  }
  // ตัดช่องว่าง/เครื่องหมายที่แทรกระหว่างตัวอักษรไทย (ภาษาไทยไม่เว้นวรรคในคำอยู่แล้ว)
  out = out.replace(new RegExp(`([${THAI}]) +(?=[${THAI}])`, 'g'), '$1');
  return ` ${out.replace(/ +/g, ' ').trim()} `;
}

const esc = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isThai = w => new RegExp(`[${THAI}]`).test(w);
const prep = w => normalize(w, false).trim();

function thaiPattern(w) {
  const cs = [...w];
  let p = '';
  cs.forEach((c, i) => {
    if (new RegExp(`[${TONES}]`).test(c)) { p += `[${TONES}]+`; return; }
    p += `${esc(c)}+`;
    if (!new RegExp(`[${TONES}]`).test(cs[i + 1] || '')) p += `[${TONES}]*`;
  });
  return p;
}
// ตัวอักษรอังกฤษ: ซ้ำได้, ตัวที่ 2 เป็นต้นไปใช้ * แทนได้
const enLetters = w => [...w].map((c, i) => (i === 0 ? `${esc(c)}+` : `(?:${esc(c)}|\\*)+`)).join('');
// เว้นวรรคทีละตัว (f u c k, s.h.i.t) ต้องเป็นตัวเดี่ยวทุกตัว จะได้ไม่จับคำที่ต่อกันข้ามคำ (a bit chilly)
const enSpaced = w => `(?<![a-z*])${[...w].map((c, i) => (i === 0 ? esc(c) : `(?:${esc(c)}|\\*)`)).join(' ')}(?![a-z*])`;

function build(block, allow) {
  const thai = [], stems = [], words = [];
  for (const raw of block) {
    const w = prep(raw).replace(/ /g, '');
    if (!w || w.length < 2) continue;
    if (isThai(w)) thai.push(w);
    else if (/^[a-z]+$/.test(w)) (raw.__stem ? stems : words).push(w);
  }
  const parts = [];
  if (thai.length) parts.push(...thai.map(thaiPattern));
  for (const w of stems) parts.push(enLetters(w), enSpaced(w));
  for (const w of words) parts.push(`(?<![a-z*])${enLetters(w)}(?![a-z*])`, enSpaced(w));
  const re = parts.length ? new RegExp(parts.join('|'), 'u') : null;

  const allowParts = [];
  for (const raw of allow) {
    const w = prep(raw).replace(/ /g, '');
    if (!w) continue;
    allowParts.push(isThai(w) ? `${esc(w)}(?![${THAI_TRAIL}])` : esc(w));
  }
  const allowRe = allowParts.length ? new RegExp(allowParts.join('|'), 'gu') : null;
  return { re, allowRe };
}

const stem = w => Object.assign(new String(w), { __stem: true });
let custom = { block: [], allow: [] };
let compiled = null;
const compile = () => (compiled ??= build(
  [...THAI_WORDS, ...EN_STEMS.map(stem), ...EN_WORDS, ...custom.block],
  [...THAI_ALLOW, ...EN_ALLOW, ...custom.allow],
));

// คำที่ผู้ดูแลเพิ่มเอง (คำอังกฤษที่เพิ่มต้องเป็นคำเดี่ยว เพื่อไม่ไปจับคำปกติ)
export const cleanList = list => [...new Set((Array.isArray(list) ? list : String(list || '').split(/[\n,]/))
  .map(w => String(w).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 500);
export function setCustomWords({ block = [], allow = [] } = {}) {
  custom = { block: cleanList(block), allow: cleanList(allow) };
  compiled = null;
}
export const customWords = () => ({ ...custom });

// true = มีคำหยาบ
export function hasProfanity(text) {
  const { re, allowRe } = compile();
  if (!re) return false;
  for (const leet of [false, true]) {
    let s = normalize(text, leet);
    if (allowRe) s = s.replace(allowRe, ' ');
    if (re.test(s)) return true;
  }
  return false;
}
