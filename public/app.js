// หน้าเว็บ: วาด / ร้านภาพ / คลังภาพ / รายได้ / ผู้ดูแล
(() => {
const $ = id => document.getElementById(id);
const W = 256;
const t = (k, v) => I18N.t(k, v);
const L = () => I18N.locale();
// วันที่แบบสั้น เช่น 19 ธ.ค. (วันที่ YYYY-MM-DD ตามเวลาไทยจากเซิร์ฟเวอร์)
const fmtDay = d => new Date(d + 'T00:00:00Z').toLocaleDateString(L(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
// ---- รูปโปรไฟล์: รูปที่อัปโหลด หรือรูปพิกเซลอัตโนมัติจากรหัสผู้ใช้ ----
const avCache = new Map();
function identicon(id) {
  if (avCache.has(id)) return avCache.get(id);
  let h = 2166136261 >>> 0;
  for (const ch of 'dp' + id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const rnd = () => { h ^= h << 13; h >>>= 0; h ^= h >> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  const hue = Math.floor(rnd() * 360), c = document.createElement('canvas'); c.width = c.height = 7;
  const x = c.getContext('2d');
  x.fillStyle = `hsl(${hue} 70% 92%)`; x.fillRect(0, 0, 7, 7);
  x.fillStyle = `hsl(${hue} 65% 42%)`;
  for (let yy = 0; yy < 5; yy++) for (let xx = 0; xx < 3; xx++) if (rnd() < 0.5) { x.fillRect(1 + xx, 1 + yy, 1, 1); x.fillRect(5 - xx, 1 + yy, 1, 1); }
  const url = c.toDataURL(); avCache.set(id, url); return url;
}
const avatarURL = (id, ver) => (ver ? `/api/avatars/${encodeURIComponent(id)}.png?v=${encodeURIComponent(ver)}` : identicon(id));
const themeOf = c => (I18N.lang === 'en' && c.theme_en) ? c.theme_en : c.theme;
const baht = s => '฿' + (s / 100).toLocaleString(I18N.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// ราคาภาพ: เว็บภาษาอังกฤษแสดงเป็นดอลลาร์ (ถ้ามีราคาดอลลาร์) ภาษาไทยแสดงเป็นบาท
const usdMode = () => I18N.lang === 'en';
const money = (satang, cents) => (usdMode() && Number.isFinite(cents) ? '$' + (cents / 100).toFixed(2) : baht(satang));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// ---------- API ----------
let token = localStorage.getItem('token'), me = null;
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && !path.startsWith('/auth')) { setAuth(null); }
  if (!res.ok) throw new Error(I18N.err(data.error) || t('err'));
  return data;
}
let tt;
function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => t.style.display = 'none', 5000); }

function setAuth(data) {
  if (data) { token = data.token || token; me = data.user; localStorage.setItem('token', token); }
  else { token = null; me = null; localStorage.removeItem('token'); }
  document.body.className = me ? me.role : '';
  $('authBtn').textContent = me ? t('auth.logout') : t('auth.login');
  $('authBtn').dataset.i18n = me ? 'auth.logout' : 'auth.login';
  $('meChip').hidden = !me;
  if (me) { $('meAv').src = avatarURL(me.id, me.avatar_ver); $('meName').textContent = me.display_name; }
  stats();
  chatAuthUI();
  if (canvas) loadCanvas(); // สิทธิ์เปลี่ยน: เลือกเลเยอร์ที่แก้ได้ใหม่ (ทีม = แคนวาสหลัก, คนอื่น = เลเยอร์แขก)
}

// ---------- เข้าสู่ระบบ ----------
let regMode = false;
function setRegMode(on) {
  regMode = on; $('authF').classList.toggle('register', regMode);
  $('tabLogin').classList.toggle('on', !on); $('tabReg').classList.toggle('on', on);
  $('tabLogin').setAttribute('aria-selected', String(!on)); $('tabReg').setAttribute('aria-selected', String(on));
  $('aGo').dataset.i18n = on ? 'auth.register' : 'auth.login'; $('aGo').textContent = t($('aGo').dataset.i18n);
  $('aPass').autocomplete = on ? 'new-password' : 'current-password';
}
// เปิดหน้าต่างทุกครั้งให้เริ่มที่ "เข้าสู่ระบบ"
$('authBtn').onclick = () => { if (me) { setAuth(null); toast(t('auth.loggedOut')); route(); } else { setRegMode(false); $('authD').showModal(); } };
$('tabLogin').onclick = () => setRegMode(false);
$('tabReg').onclick = () => setRegMode(true);
$('aEye').onclick = () => { const show = $('aPass').type === 'password'; $('aPass').type = show ? 'text' : 'password'; $('aEye').classList.toggle('on', show); };
$('authF').onsubmit = async e => {
  e.preventDefault();
  try {
    const d = await api(regMode ? '/auth/register' : '/auth/login', { method: 'POST', body: { email: $('aEmail').value, password: $('aPass').value } });
    setAuth(d); $('authD').close(); $('aPass').value = ''; $('aPass').type = 'password'; $('aEye').classList.remove('on'); toast(t('auth.welcome', d.user.display_name)); route();
  } catch (er) { toast(er.message, true); }
};
const needLogin = () => { if (!me) { setRegMode(false); $('authD').showModal(); return true; } return false; };

// ---------- เส้นทางหน้า ----------
// ตั้งค่าของเว็บ: ปิดการแบ่งรายได้ = ซ่อนหน้ารายได้และข้อความ 90%
let siteCfg = { revenue_share: false };
async function loadSiteConfig() {
  try { siteCfg = await api('/config'); } catch {}
  document.documentElement.classList.toggle('noshare', !siteCfg.revenue_share);
  $('shopLead').dataset.i18n = siteCfg.revenue_share ? 'shop.lead' : 'shop.leadNoShare';
  $('shopLead').textContent = t($('shopLead').dataset.i18n);
}
const views = { paint: showPaint, shop: showShop, chat: showChat, library: showLibrary, earnings: showEarnings, admin: showAdmin, settings: showSettings };
function route() {
  const r = (location.hash.slice(1) || 'paint');
  const name = views[r] && !(r === 'earnings' && !siteCfg.revenue_share) ? r : 'paint';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + name));
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.r === name));
  document.querySelector('nav a.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  moveChat(name);
  if (name !== 'chat' && name !== 'paint') stopChat();
  if (name !== 'paint') closeChat();
  views[name]();
  if (name === 'paint') showChat();
}
addEventListener('hashchange', route);

// ================= หน้าวาด =================
const cv = $('cv'), cx = cv.getContext('2d'), img = cx.createImageData(W, W);
let canvas = null;              // ข้อมูลแคนวาสจากเซิร์ฟเวอร์
let server = new Map();         // เลเยอร์ที่ฉันแก้ได้: ตำแหน่ง -> {c, p} (ทีม = แคนวาสหลัก, แขก = เลเยอร์แขก)
let other = new Map();          // อีกเลเยอร์หนึ่ง (แก้ไม่ได้)
// เลเยอร์แขก: คนนอกทีมวาดเล่นบนเลเยอร์แยกทับแคนวาสหลัก ไม่อยู่ในภาพที่ขาย ทุกคนซ่อน/แสดงได้
let guestMode = false, showGuest = localStorage.getItem('showGuest') !== '0';
// ซ่อน/แสดงเลเยอร์แขก (จำไว้ในเครื่อง)
$('showGuest').checked = showGuest;
$('showGuest').onchange = e => { showGuest = e.target.checked; localStorage.setItem('showGuest', showGuest ? '1' : '0'); draw(); };
const isTeam = () => !!me && (me.role === 'painter' || me.role === 'admin');
let pending = new Map();        // ตำแหน่ง -> สี (0-7) หรือ -1 = ลบ
let undoS = [], redoS = [], stroke = null;
let tool = 'brush', size = 1, color = 0, zoom = 0, grid = false, mineOnly = false;
const ZS = [0, 2, 4, 8, 16, 24];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// สีพื้นหลัง = สีที่สว่างที่สุดในจานสี (สูตรเดียวกับ src/render.js)
function bgIndex(palette) {
  let best = 0, bl = -1;
  palette.forEach((h, i) => { const [r, g, b] = hex(h), l = 299 * r + 587 * g + 114 * b; if (l > bl) { bl = l; best = i; } });
  return best;
}

async function loadCanvas() {
  try {
    const d = await api('/canvas/today');
    const firstDay = !canvas || canvas.day !== d.day;
    // เปลี่ยนเลเยอร์ที่แก้ได้เมื่อสิทธิ์เปลี่ยน (เช่น เข้าสู่ระบบ) งานที่ยังไม่บันทึกของเลเยอร์เดิมทิ้งไป
    const gm = !!me && !isTeam(), modeChanged = gm !== guestMode;
    guestMode = gm;
    canvas = d;
    const main = new Map(d.pixels.map(([n, p]) => [n >> 4, { c: n & 15, p }]));
    const guest = new Map((d.guest || []).map(([n, p]) => [n >> 4, { c: n & 15, p }]));
    server = guestMode ? guest : main; other = guestMode ? main : guest;
    if (modeChanged && !firstDay) { pending = new Map(); undoS = []; redoS = []; }
    $('guestNote').hidden = !guestMode;
    $('guestN').textContent = guest.size ? guest.size.toLocaleString() : '';
    if (firstDay) { if (canvas && pending.size) toast(t('paint.dayChanged'), true); pending = new Map(); undoS = []; redoS = []; sel = null; renderPal(); }
    $('dayNo').textContent = 'DAY ' + d.number;
    $('startedOn').textContent = d.started_on ? t('paint.started', fmtDay(d.started_on)) : '';
    applyDayColors(d.palette);
    $('themeH').removeAttribute('data-i18n'); $('themeH').textContent = themeOf(d);
    $('replayToday').hidden = !d.has_replay;
    draw();
  } catch (e) { toast(t('paint.loadFail', e.message), true); }
}

function ownerAt(i) {
  const pd = pending.get(i);
  if (pd !== undefined) return pd === -1 ? null : me?.id;
  return server.get(i)?.p ?? null;
}
function colorAt(i) {
  const pd = pending.get(i);
  if (pd !== undefined) return pd === -1 ? null : pd;
  return server.get(i)?.c ?? null;
}
// สีและเจ้าของที่เห็นจริง: เลเยอร์แขกทับแคนวาสหลัก (ถ้าแสดงอยู่ ส่วนแขกเองเห็นเลเยอร์ของตัวเองเสมอ)
function layers(i) {
  const c = colorAt(i), mine = c !== null && (!mineOnly || ownerAt(i) === me?.id) ? c : null, o = other.get(i);
  return guestMode ? { main: o ? o.c : null, mainP: o?.p, guest: mine, guestP: ownerAt(i) }
                   : { main: mine, mainP: ownerAt(i), guest: o ? o.c : null, guestP: o?.p };
}
const guestVisible = () => guestMode || showGuest;
function shownOwner(i) {
  const l = layers(i);
  return guestVisible() && l.guest !== null ? l.guestP : (l.main !== null ? l.mainP : null);
}
function draw() {
  if (!canvas) return;
  // ช่องว่าง (และพิกเซลที่ลบแล้ว) แสดงเป็นสีพื้นหลังของวัน = สีที่สว่างที่สุดในจานสี
  const rgb = canvas.palette.map(hex), d = img.data, bg = rgb[canvas.bg ?? bgIndex(canvas.palette)], gv = guestVisible();
  for (let i = 0; i < W * W; i++) {
    const l = layers(i), c = gv && l.guest !== null ? l.guest : l.main;
    const q = c !== null ? rgb[c] : bg;
    d[i * 4] = q[0]; d[i * 4 + 1] = q[1]; d[i * 4 + 2] = q[2]; d[i * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  stats();
}
function usedCount() {
  if (!me) return 0;
  let n = 0;
  for (const [i, v] of server) if (v.p === me.id && !pending.has(i)) n++;
  for (const [, c] of pending) if (c >= 0) n++;
  return n;
}
function stats() {
  if (!canvas) return;
  // ไม่มีโควตา: แถบแสดงสัดส่วนพิกเซลของฉันเทียบกับพิกเซลทั้งหมดบนแคนวาส (ส่วนแบ่งรายได้ถ้าปิดวันตอนนี้)
  const n = usedCount();
  let total = 0;
  for (const [i] of server) if (!pending.has(i)) total++;
  for (const [, c] of pending) if (c >= 0) total++;
  $('used').textContent = n.toLocaleString();
  const m = $('meter');
  if (!m.firstChild) m.innerHTML = '<i></i>';
  m.firstChild.style.width = (n && total ? Math.max(1, Math.min(100, n / total * 100)) : 0) + '%';
  m.title = total ? t('paint.share', (n / total * 100).toFixed(1)) : '';
  const ch = pending.size;
  $('pendingTx').textContent = ch ? t('paint.pending', ch.toLocaleString()) : t('paint.noChanges');
  const canPaint = !!me && canvas.status === 'open';
  $('save').disabled = !ch || !canPaint;
  $('save').textContent = !me ? t('paint.loginToPaint') : guestMode ? t('guest.save') : t('paint.save');
  $('pxLbl').textContent = t(guestMode ? 'guest.px' : 'paint.pxToday');
  renderPainters();
}
function renderPainters() {
  const cnt = new Map();
  // รายชื่อนักวาดนับเฉพาะแคนวาสหลัก (ไม่นับเลเยอร์แขก)
  if (guestMode) for (const [, v] of other) cnt.set(v.p, (cnt.get(v.p) || 0) + 1);
  else {
    for (const [i] of server) { const o = ownerAt(i); if (o != null) cnt.set(o, (cnt.get(o) || 0) + 1); }
    for (const [i, c] of pending) if (c >= 0 && !server.has(i)) cnt.set(me.id, (cnt.get(me.id) || 0) + 1);
  }
  const rows = [...cnt].sort((a, b) => b[1] - a[1]), tot = rows.reduce((s, r) => s + r[1], 0) || 1;
  const nm = id => id === me?.id ? t('paint.you') : (canvas.painters?.[id] || t('paint.painter'));
  const col = k => `var(--p${[2, 4, 6, 3, 5, 1, 7, 0][k % 8]})`;
  $('painters').innerHTML = rows.length
    ? `<span class="lbl">${esc(t('paint.painters'))}</span><div class="stack">${rows.map(([, n], k) => `<span style="flex:${n};background:${col(k)}"></span>`).join('')}</div>`
      + rows.map(([id, n], k) => `<div class="row"><img class="av" alt="" style="--c:${col(k)}" src="${esc(avatarURL(id, canvas.avatars?.[id] ?? (id === me?.id ? me.avatar_ver : 0)))}"><span class="n">${esc(nm(id))}</span><span class="lbl">${n.toLocaleString()} · ${(n / tot * 100).toFixed(1)}%</span></div>`).join('')
    : `<span class="lbl">${esc(t('paint.nobody'))}</span>`;
}
// ลิงก์ดาวน์โหลดจานสีของวัน (.hex Lospec, .gpl GIMP/Aseprite/Krita, .png แถบสี)
function palLinks(day) {
  const b = `/api/canvases/${encodeURIComponent(day)}/palette.`;
  return `<span>${esc(t('palx.title'))}</span> <a href="${b}hex" download>.hex</a> · <a href="${b}gpl" download>.gpl</a> · <a href="${b}png?scale=32" download>.png</a>`;
}
function renderPal() {
  $('palExport').innerHTML = palLinks(canvas.day) + (canvas.palette_src ? `<br><span>${palCredit(canvas.palette_src)}</span>` : '');
  $('pal').dataset.n = canvas.palette.length;
  // สีเยอะ (เกิน 10): แบ่งเป็น 2 แถวเท่าๆ กันเสมอ จะได้ไม่มีแถวที่สองเหลือ 1–2 ช่อง
  $('pal').style.setProperty('--cols', canvas.palette.length > 10 ? Math.ceil(canvas.palette.length / 2) : canvas.palette.length);
  $('pal').innerHTML = canvas.palette.map((h, i) => `<button role="radio" aria-checked="${i === color}" aria-label="${esc(t('paint.color', i + 1))}" title="${esc(t('paint.colorT', i + 1))}" data-c="${i}" class="${i === color ? 'on' : ''}" style="background:${esc(h)}"></button>`).join('');
}
function setColor(i) { color = i; renderPal(); if (tool !== 'brush') setTool('brush'); }
$('pal').onclick = e => { const b = e.target.closest('button'); if (b) setColor(+b.dataset.c); };
function setTool(name) { tool = name; document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === name)); $('stage').classList.toggle('panning', name === 'move'); if (name !== 'stamp' && typeof op !== 'undefined' && op && op.kind === 'stamp') { rewind(); stroke = null; op = null; stampData = null; draw(); }
  cv.style.cursor = name === 'select' ? 'cell' : name === 'pick' ? 'copy' : name === 'stamp' ? 'copy' : ''; if (typeof syncOpts === 'function') syncOpts(); }
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
document.querySelectorAll('[data-size]').forEach(b => b.onclick = () => sizeTo(+b.dataset.size));

// ซูม
function fitZ() {
  const pad = innerWidth > 1060 ? 44 : 28;
  const h = innerWidth > 1060 ? innerHeight - 210 - pad : Infinity;
  return Math.max(1, Math.min(($('stage').clientWidth - pad) / W, h / W));
}
// สีของทั้งเว็บมาจากจานสีของวันนั้น
function applyDayColors(pal) {
  const rgb = pal.map(hex), root = document.documentElement.style;
  pal.forEach((h, i) => root.setProperty('--p' + i, h));
  const hsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; return { s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l }; };
  // สีเน้น = สีที่สดที่สุดและไม่มืด/สว่างเกินไป
  let best = 0, score = -1;
  rgb.forEach((c, i) => { const { s, l } = hsl(c); const sc = s * (1 - Math.abs(l - 0.52) * 1.6); if (sc > score) { score = sc; best = i; } });
  const [r, g, b] = rgb[best], lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  root.setProperty('--acc', pal[best]);
  root.setProperty('--acc-ink', lum > 150 ? '#141416' : '#ffffff');
}
function applyZoom() {
  const z = ZS[zoom] || fitZ();
  $('inner').style.width = $('inner').style.height = W * z + 'px';
  cv.style.width = cv.style.height = W * z + 'px';
  $('zLbl').textContent = zoom ? z + 'x' : 'fit';
  $('grid').style.display = grid && z >= 4 ? 'block' : 'none';
  $('grid').style.backgroundSize = `${z}px ${z}px`;
}
function zoomBy(d, ev) {
  const st = $('stage'), r = st.getBoundingClientRect();
  const ax = ev ? ev.clientX - r.left : st.clientWidth / 2, ay = ev ? ev.clientY - r.top : st.clientHeight / 2;
  const before = ZS[zoom] || fitZ(), fx = (st.scrollLeft + ax) / before, fy = (st.scrollTop + ay) / before;
  zoom = Math.max(0, Math.min(ZS.length - 1, zoom + d)); applyZoom();
  const after = ZS[zoom] || fitZ(); st.scrollLeft = fx * after - ax; st.scrollTop = fy * after - ay;
}
$('zIn').onclick = () => zoomBy(1); $('zOut').onclick = () => zoomBy(-1);
$('gridB').onclick = () => { grid = !grid; $('gridB').classList.toggle('on', grid); if (grid && zoom < 2) zoom = 2; applyZoom(); };
$('stage').addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1, e); } }, { passive: false });
new ResizeObserver(() => { if (!zoom) applyZoom(); }).observe($('stage'));

// ================= เครื่องมือวาด (แบบ Aseprite) =================
// stroke = Map(ตำแหน่ง -> ค่าเดิมใน pending ก่อนเริ่มการกระทำนี้) ใช้ทั้งย้อนกลับและพรีวิวรูปทรง
let pixelPerfect = true, shapeFill = false, symX = false, symY = false;
let used = 0, usedStart = 0;
let op = null;            // การกระทำที่กำลังทำ: {kind, x0, y0, ...}
let sel = null;           // พื้นที่ที่เลือก {x0,y0,x1,y1} (รวมขอบ)
function cell(e) { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) * W / r.width), Math.floor((e.clientY - r.top) * W / r.height)]; }
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < W;
const isMine = i => { const pd = pending.get(i); return pd !== undefined ? pd >= 0 : server.get(i)?.p === me?.id; };
function change(i, next) {
  const prev = pending.has(i) ? pending.get(i) : undefined;
  if (prev === next) return;
  const before = isMine(i);
  if (!stroke.has(i)) stroke.set(i, prev);
  if (next === undefined) pending.delete(i); else pending.set(i, next);
  used += isMine(i) - before;
}
// ย้อนการกระทำปัจจุบันทั้งหมด (ใช้ตอนพรีวิวรูปทรง/ย้ายพื้นที่)
function rewind() {
  for (const [i, v] of stroke) { if (v === undefined) pending.delete(i); else pending.set(i, v); }
  stroke.clear(); used = usedStart;
}
function paintAt(x, y, erase, col = color) {
  if (!inside(x, y)) return;
  const i = y * W + x;
  if (erase) {
    const pd = pending.get(i);
    if (pd !== undefined && pd >= 0) { change(i, server.get(i)?.p === me.id ? -1 : undefined); return; }
    if (server.get(i)?.p === me.id && pd === undefined) change(i, -1);
    return;
  }
  const cur = colorAt(i), mine = isMine(i);
  if (cur === col && mine) return;
  const sv = server.get(i);
  change(i, sv && sv.p === me.id && sv.c === col ? undefined : col);
}
// จุดสะท้อนตามโหมดสมมาตร
function mirrors(x, y) {
  const pts = [[x, y]];
  if (symX) pts.push([W - 1 - x, y]);
  if (symY) pts.push([x, W - 1 - y]);
  if (symX && symY) pts.push([W - 1 - x, W - 1 - y]);
  return pts;
}
const plot = (x, y, er, col) => { for (const [a, b] of mirrors(x, y)) paintAt(a, b, er, col); };
function dab(x, y, er) { const o = Math.floor((size - 1) / 2); for (let j = 0; j < size; j++) for (let k = 0; k < size; k++) plot(x - o + k, y - o + j, er); }
function linePts(x0, y0, x1, y1, fn) { const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy; for (;;) { fn(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } }

// ดินสอ Pixel-perfect: ตัดพิกเซลมุม L ที่เกินออก (เหมือน Aseprite)
function brushPoint(x, y) {
  const path = op.path, lp = path[path.length - 1];
  if (lp && lp[0] === x && lp[1] === y) return;
  const pp = pixelPerfect && size === 1 && !op.erase;
  // จำค่าของจุดนี้ก่อนวาด เพื่อคืนค่าได้ถ้าเป็นมุมเกิน
  const before = pp ? mirrors(x, y).filter(([a, b]) => inside(a, b)).map(([a, b]) => { const i = b * W + a; return [i, pending.has(i) ? pending.get(i) : undefined, stroke.has(i)]; }) : null;
  dab(x, y, op.erase);
  path.push([x, y, before]);
  if (pp && path.length >= 3) {
    const [a, b, c] = path.slice(-3);
    const orth = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) === 1;
    if (orth(a, b) && orth(b, c) && Math.abs(a[0] - c[0]) === 1 && Math.abs(a[1] - c[1]) === 1) {
      for (const [i, v, had] of b[2]) {
        const was = isMine(i);
        if (v === undefined) pending.delete(i); else pending.set(i, v);
        used += isMine(i) - was;
        if (!had) stroke.delete(i);
      }
      path.splice(path.length - 2, 1);
    }
  }
}

// รูปทรง
function constrain(x0, y0, x1, y1, kind) {
  let dx = x1 - x0, dy = y1 - y0;
  if (kind === 'line') {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax > ay * 2) dy = 0; else if (ay > ax * 2) dx = 0; else { const m = Math.max(ax, ay); dx = Math.sign(dx) * m; dy = Math.sign(dy) * m; }
  } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = (Math.sign(dx) || 1) * m; dy = (Math.sign(dy) || 1) * m; }
  return [x0 + dx, y0 + dy];
}
function drawShape(kind, x0, y0, x1, y1) {
  if (kind === 'line') { linePts(x0, y0, x1, y1, (x, y) => dab(x, y, false)); return; }
  const l = Math.min(x0, x1), r = Math.max(x0, x1), tp = Math.min(y0, y1), b = Math.max(y0, y1);
  if (kind === 'rect') {
    if (shapeFill) { for (let y = tp; y <= b; y++) for (let x = l; x <= r; x++) plot(x, y, false); return; }
    for (let x = l; x <= r; x++) { dab(x, tp, false); dab(x, b, false); }
    for (let y = tp; y <= b; y++) { dab(l, y, false); dab(r, y, false); }
    return;
  }
  // วงรี: เลือกพิกเซลที่จุดกึ่งกลางอยู่ในวงรี; เส้นขอบ = พิกเซลในวงรีที่ติดกับข้างนอก
  const cx = (l + r + 1) / 2, cy = (tp + b + 1) / 2, rx = (r - l + 1) / 2, ry = (b - tp + 1) / 2;
  const inE = (x, y) => x >= l && x <= r && y >= tp && y <= b && ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0001;
  for (let y = tp; y <= b; y++) for (let x = l; x <= r; x++) {
    if (!inE(x, y)) continue;
    if (shapeFill) plot(x, y, false);
    else if (!inE(x - 1, y) || !inE(x + 1, y) || !inE(x, y - 1) || !inE(x, y + 1)) dab(x, y, false);
  }
}

// ถังเทสี: เติมพื้นที่ติดกันที่สีเดียวกัน (4 ทิศ)
function bucket(x, y) {
  const start = y * W + x, target = colorAt(start);
  if (target === color) return;
  const seen = new Uint8Array(W * W), q = [start]; seen[start] = 1;
  while (q.length) {
    const i = q.pop(), px = i % W, py = i >> 8;
    plot(px, py, false);
    for (const [nx, ny] of [[px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]]) {
      if (!inside(nx, ny)) continue;
      const n = ny * W + nx;
      if (!seen[n] && colorAt(n) === target) { seen[n] = 1; q.push(n); }
    }
  }
}

// เลือกพื้นที่ + ย้ายเฉพาะพิกเซลของตัวเอง
const normSel = (x0, y0, x1, y1) => ({ x0: Math.max(0, Math.min(x0, x1)), y0: Math.max(0, Math.min(y0, y1)), x1: Math.min(W - 1, Math.max(x0, x1)), y1: Math.min(W - 1, Math.max(y0, y1)) });
const inSel = (x, y) => sel && x >= sel.x0 && x <= sel.x1 && y >= sel.y0 && y <= sel.y1;
function showSel() {
  const el = $('sel');
  if (!sel) { el.style.display = 'none'; return; }
  Object.assign(el.style, { display: 'block', left: sel.x0 / W * 100 + '%', top: sel.y0 / W * 100 + '%', width: (sel.x1 - sel.x0 + 1) / W * 100 + '%', height: (sel.y1 - sel.y0 + 1) / W * 100 + '%' });
}
function moveSelection(dx, dy) {
  rewind();
  for (const [x, y] of op.items) paintAt(x, y, true);
  for (const [x, y, c] of op.items) paintAt(x + dx, y + dy, false, c);
  sel = { x0: op.sel.x0 + dx, y0: op.sel.y0 + dy, x1: op.sel.x1 + dx, y1: op.sel.y1 + dy };
}
function eraseSelection() {
  if (!sel || !canEdit()) return;
  begin();
  for (let y = sel.y0; y <= sel.y1; y++) for (let x = sel.x0; x <= sel.x1; x++) paintAt(x, y, true);
  commit(); draw();
}

// ---- เริ่ม/จบการกระทำ (หนึ่งการกระทำ = ย้อนกลับได้ครั้งเดียว)
function begin() { stroke = new Map(); used = usedCount(); usedStart = used; }
function commit() { if (stroke && stroke.size) { undoS.push([...stroke]); redoS = []; } stroke = null; op = null; }
function canEdit(quiet) {
  if (!canvas) return false;
  if (!me) { if (!quiet) needLogin(); return false; }
  if (canvas.status !== 'open') { if (!quiet) toast(t('paint.closed'), true); return false; }
  return true;
}

let panning = null, spaceDown = false;
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  if (tool === 'move' || spaceDown || e.button === 1) { const st = $('stage'); panning = { x: e.clientX, y: e.clientY, l: st.scrollLeft, t: st.scrollTop }; cv.setPointerCapture(e.pointerId); return; }
  if (!canvas) return;
  const [x, y] = cell(e);
  // ดูดสี (หรือกด Alt ค้างตอนวาด แบบ Aseprite)
  if (tool === 'pick' || (e.altKey && tool !== 'select')) { const c = colorAt(y * W + x); if (c !== null) { color = c; renderPal(); } return; }
  if (!canEdit()) return;
  e.preventDefault(); cv.setPointerCapture(e.pointerId);
  if (tool === 'stamp') {
    if (!stampData) { setTool('brush'); return; }
    if (!op) { begin(); op = { kind: 'stamp' }; }
    op.down = true; stampAt(x, y); draw(); return;
  }
  const erase = tool === 'erase' || e.button === 2;
  if (tool === 'select') {
    if (sel && inSel(x, y) && e.button === 0) {
      const items = [];
      for (let yy = sel.y0; yy <= sel.y1; yy++) for (let xx = sel.x0; xx <= sel.x1; xx++) { const i = yy * W + xx; if (isMine(i) && colorAt(i) !== null) items.push([xx, yy, colorAt(i)]); }
      begin(); op = { kind: 'moveSel', x0: x, y0: y, items, sel: { ...sel } };
    } else { sel = null; op = { kind: 'newSel', x0: x, y0: y }; stroke = new Map(); }
    showSel(); return;
  }
  begin();
  if (tool === 'fill') { if (erase) dab(x, y, true); else bucket(x, y); commit(); draw(); return; }
  if (['line', 'rect', 'ellipse'].includes(tool) && !erase) { op = { kind: tool, x0: x, y0: y }; drawShape(tool, x, y, x, y); draw(); return; }
  op = { kind: 'brush', erase, path: [] }; brushPoint(x, y); draw();
});
cv.addEventListener('pointermove', e => {
  let [x, y] = cell(e);
  if (panning) { const st = $('stage'); st.scrollLeft = panning.l - (e.clientX - panning.x); st.scrollTop = panning.t - (e.clientY - panning.y); return; }
  if (inside(x, y)) {
    const o = shownOwner(y * W + x);
    $('hover').textContent = `x ${x}, y ${y}` + (o != null ? ' · ' + t('paint.by') + ' ' + (o === me?.id ? t('paint.you') : (canvas?.painters?.[o] || t('paint.painter'))) : '');
  }
  if (!op || op.kind === 'stamp') return;
  if (op.kind === 'brush') { const lp = op.path[op.path.length - 1] || [x, y]; linePts(lp[0], lp[1], x, y, brushPoint); }
  else if (op.kind === 'newSel') { sel = normSel(op.x0, op.y0, x, y); showSel(); return; }
  else if (op.kind === 'moveSel') { moveSelection(x - op.x0, y - op.y0); showSel(); }
  else { if (e.shiftKey) [x, y] = constrain(op.x0, op.y0, x, y, op.kind); rewind(); drawShape(op.kind, op.x0, op.y0, x, y); }
  draw();
});
const up = () => {
  panning = null;
  if (!op) return;
  if (op.kind === 'stamp') { if (!op.down) return; const n = stroke ? stroke.size : 0; commit(); stampData = null; setTool('brush'); draw(); toast(t('stamp.placed', n.toLocaleString())); return; }
  if (op.kind === 'newSel') { op = null; stroke = null; if (sel && sel.x0 === sel.x1 && sel.y0 === sel.y1) sel = null; showSel(); return; }
  commit(); draw();
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
function apply(from, to) {
  const s = from.pop(); if (!s) return;
  const back = [];
  for (let k = s.length - 1; k >= 0; k--) { const [i, v] = s[k]; back.push([i, pending.has(i) ? pending.get(i) : undefined]); if (v === undefined) pending.delete(i); else pending.set(i, v); }
  to.push(back); draw();
}
$('undo').onclick = () => apply(undoS, redoS);
$('redo').onclick = () => apply(redoS, undoS);
$('clearPending').onclick = () => { if (!pending.size) return; undoS.push([...pending].map(([i, v]) => [i, v])); pending = new Map(); redoS = []; draw(); };

// ตัวเลือกในแถบล่าง
function syncOpts() {
  $('ppB').classList.toggle('on', pixelPerfect); $('fillB').classList.toggle('on', shapeFill);
  $('symXB').classList.toggle('on', symX); $('symYB').classList.toggle('on', symY);
  $('axisX').style.display = symX ? 'block' : 'none'; $('axisY').style.display = symY ? 'block' : 'none';
  $('ppB').hidden = tool !== 'brush'; $('fillB').hidden = !['rect', 'ellipse'].includes(tool);
}
$('ppB').onclick = () => { pixelPerfect = !pixelPerfect; syncOpts(); };
$('fillB').onclick = () => { shapeFill = !shapeFill; syncOpts(); };
$('symXB').onclick = () => { symX = !symX; syncOpts(); };
$('symYB').onclick = () => { symY = !symY; syncOpts(); };
const sizeTo = n => { size = Math.max(1, Math.min(4, n)); document.querySelectorAll('[data-size]').forEach(x => x.classList.toggle('on', +x.dataset.size === size)); };

// คีย์ลัดแบบ Aseprite
addEventListener('keydown', e => {
  if (!$('v-paint').classList.contains('on') || e.target.matches('input,select,textarea') || e.target.closest('.chat, #chatModD')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? $('redo').click() : $('undo').click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); $('redo').click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "'") { e.preventDefault(); $('gridB').click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); sel = null; showSel(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const keys = { b: 'brush', e: 'erase', i: 'pick', l: 'line', g: 'fill', m: 'select', h: 'move' };
  if (k === ' ') { spaceDown = true; $('stage').classList.add('panning'); e.preventDefault(); }
  else if (keys[k]) setTool(keys[k]);
  else if (k === 'u') setTool(e.shiftKey ? 'ellipse' : 'rect');
  else if (k === '[') sizeTo(size - 1); else if (k === ']') sizeTo(size + 1);
  else if (k === '+' || k === '=') zoomBy(1); else if (k === '-') zoomBy(-1);
  else if (k === 'escape') { sel = null; showSel(); cancelStamp(); }
  else if (k === 'delete' || k === 'backspace') { if (sel) { e.preventDefault(); eraseSelection(); } }
  else if (/^[0-9]$/.test(k)) { const c = k === '0' ? 9 : +k - 1; if (canvas && c < canvas.palette.length) setColor(c); }
});
addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; $('stage').classList.toggle('panning', tool === 'move'); } });

// ---- ภาพอ้างอิง: รูปทั่วไป หรือไฟล์ .aseprite / .ase
async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}
// อ่านเฟรมแรกของไฟล์ Aseprite แล้วรวมเลเยอร์ที่มองเห็นเป็นภาพเดียว
async function aseToCanvas(buf) {
  const dv = new DataView(buf), u8 = o => dv.getUint8(o), u16 = o => dv.getUint16(o, true), u32 = o => dv.getUint32(o, true), i16 = o => dv.getInt16(o, true);
  if (u16(4) !== 0xA5E0) throw new Error('not aseprite');
  const w = u16(8), h = u16(10), depth = u16(12), transIdx = u8(28);
  const fstart = 128;
  if (u16(fstart + 4) !== 0xF1FA) throw new Error('bad frame');
  const nChunks = u32(fstart + 12) || u16(fstart + 6);
  const layers = [], cels = [], pal = [];
  let q = fstart + 16;
  for (let k = 0; k < nChunks && q < buf.byteLength; k++) {
    const sz = u32(q), type = u16(q + 4), d = q + 6;
    if (type === 0x2004) layers.push({ visible: !!(u16(d) & 1), kind: u16(d + 2), opacity: u8(d + 12) });
    else if (type === 0x2019) {
      const n = u32(d), from = u32(d + 4); let r = d + 20;
      for (let j = from; j < from + n; j++) { const f = u16(r); pal[j] = [u8(r + 2), u8(r + 3), u8(r + 4), u8(r + 5)]; r += 6; if (f & 1) r += 2 + u16(r); }
    } else if ((type === 0x0004 || type === 0x0011) && !pal.length) {
      let r = d + 2, idx = 0; const packets = u16(d);
      for (let p = 0; p < packets; p++) { idx += u8(r); let n = u8(r + 1) || 256; r += 2; const m = type === 0x0011 ? 4 : 1; while (n--) { pal[idx++] = [u8(r) * m, u8(r + 1) * m, u8(r + 2) * m, 255]; r += 3; } }
    } else if (type === 0x2005) {
      const ct = u16(d + 7);
      if (ct === 0 || ct === 2) {
        let px = new Uint8Array(buf, d + 20, sz - 26);
        if (ct === 2) px = await inflate(px);
        cels.push({ li: u16(d), x: i16(d + 2), y: i16(d + 4), op: u8(d + 6), cw: u16(d + 16), ch: u16(d + 18), px });
      }
    }
    q += sz;
  }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const ox = out.getContext('2d');
  cels.sort((a, b) => a.li - b.li);
  for (const c of cels) {
    const L = layers[c.li]; if (L && (!L.visible || L.kind === 1)) continue;
    const tmp = document.createElement('canvas'); tmp.width = c.cw; tmp.height = c.ch;
    const tx = tmp.getContext('2d'), im = tx.createImageData(c.cw, c.ch), o = im.data, n = c.cw * c.ch;
    for (let i = 0; i < n; i++) {
      if (depth === 32) { o[i * 4] = c.px[i * 4]; o[i * 4 + 1] = c.px[i * 4 + 1]; o[i * 4 + 2] = c.px[i * 4 + 2]; o[i * 4 + 3] = c.px[i * 4 + 3]; }
      else if (depth === 16) { const v = c.px[i * 2]; o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v; o[i * 4 + 3] = c.px[i * 2 + 1]; }
      else { const ix = c.px[i], col = pal[ix] || [0, 0, 0, 0]; o[i * 4] = col[0]; o[i * 4 + 1] = col[1]; o[i * 4 + 2] = col[2]; o[i * 4 + 3] = ix === transIdx ? 0 : col[3]; }
    }
    tx.putImageData(im, 0, 0);
    ox.globalAlpha = (c.op / 255) * ((L?.opacity ?? 255) / 255);
    ox.drawImage(tmp, c.x, c.y);
  }
  return out;
}
let ovSize = null;
function placeOverlay() {
  const o = $('ovImg');
  if ($('ovReal').checked && ovSize) Object.assign(o.style, { width: ovSize[0] / W * 100 + '%', height: ovSize[1] / W * 100 + '%', objectFit: 'fill' });
  else Object.assign(o.style, { width: '100%', height: '100%', objectFit: 'contain' });
}
$('ovFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const o = $('ovImg');
  try {
    if (/\.(aseprite|ase)$/i.test(f.name)) {
      const c = await aseToCanvas(await f.arrayBuffer());
      ovSize = [c.width, c.height]; o.src = c.toDataURL();
    } else {
      o.src = URL.createObjectURL(f);
      await o.decode().catch(() => {}); ovSize = [o.naturalWidth, o.naturalHeight];
    }
    o.style.display = $('ovOn').checked ? 'block' : 'none'; o.style.opacity = $('ovOp').value / 100; placeOverlay();
  } catch (er) { console.error(er); toast(t('ov.bad'), true); }
};
$('ovOp').oninput = e => $('ovImg').style.opacity = e.target.value / 100;
$('ovOn').onchange = e => { if ($('ovImg').src) $('ovImg').style.display = e.target.checked ? 'block' : 'none'; };
$('ovReal').onchange = placeOverlay;
$('mineOnly').onchange = e => { mineOnly = e.target.checked; draw(); };

// ---- วางโค้ดจากสคริปต์ Aseprite: DP1;วันที่;x;y;w;h;ข้อมูล run-length ([จำนวน]ตัวอักษร: a-p = สี 0-15, . = ว่าง)
function decodeDP(text) {
  const m = String(text).trim().replace(/\s+/g, '').match(/^DP1;(\d{4}-\d{2}-\d{2});(\d+);(\d+);(\d+);(\d+);([0-9a-p.]+)$/);
  if (!m) return null;
  const [, date, x0, y0, w, h] = m.map((v, i) => (i >= 2 && i <= 5 ? +v : v));
  if (w < 1 || h < 1 || x0 + w > W || y0 + h > W) return null;
  const cells = [], re = /(\d*)([a-p.])/g; let r, k = 0;
  while ((r = re.exec(m[6]))) {
    const n = r[1] ? +r[1] : 1, ch = r[2];
    if (n < 1 || k + n > w * h) return null;
    if (ch !== '.' && ch.charCodeAt(0) - 97 >= canvas.palette.length) return null;
    if (ch !== '.') for (let j = 0; j < n; j++) cells.push([x0 + (k + j) % w, y0 + Math.floor((k + j) / w), ch.charCodeAt(0) - 97]);
    k += n;
  }
  return k === w * h ? { date, cells } : null;
}
// รูปแบบ JSON แบบ BasePaint: [{"point":{"x":5,"y":67},"color":1}, ...] (ไฟล์ที่ Export จาก Aseprite)
// คืน { cells, skipped, outside } หรือ { error: คีย์ข้อความ, n: ลำดับจุดที่ผิด }
// แยกเป็นฟังก์ชันล้วน (ไม่แตะหน้าเว็บ) เพื่อทดสอบได้
function decodePointsWith(text, paletteLen) {
  let arr;
  try { arr = JSON.parse(String(text).replace(/^\uFEFF/, '').trim()); } catch { return { error: 'code.badJson' }; }
  // ไฟล์รุ่นใหม่จากสคริปต์: {"day":"YYYY-MM-DD","pixels":[...]} (เลขสีอ้างอิงจานสีของวันนั้น) รุ่นเก่า/อื่นเป็น [...]
  let date = null;
  if (arr && !Array.isArray(arr) && typeof arr === 'object') {
    date = typeof arr.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(arr.day) ? arr.day : null;
    arr = arr.pixels;
  }
  if (!Array.isArray(arr)) return { error: 'code.badJson' };
  if (!arr.length) return { error: 'code.empty' };
  if (arr.length > W * W) return { error: 'code.tooMany' };
  const seen = new Map(); let skipped = 0, outside = 0;
  for (let k = 0; k < arr.length; k++) {
    const p = arr[k], x = p?.point?.x, y = p?.point?.y, c = p?.color;
    if (![x, y, c].every(Number.isInteger) || c < 0) return { error: 'code.badItem', n: k + 1 };
    if (x < 0 || y < 0 || x >= W || y >= W) { outside++; continue; }
    if (c >= paletteLen) { skipped++; continue; }
    seen.set(y * W + x, [x, y, c]); // ตำแหน่งซ้ำ ใช้อันหลังสุด
  }
  return { date, cells: [...seen.values()], skipped, outside };
}
const decodePoints = text => decodePointsWith(text, canvas.palette.length);
$('codeBtn').onclick = () => { if (canEdit()) { $('codeIn').value = ''; $('codeD').showModal(); setTimeout(() => $('codeIn').focus(), 50); } };
// วางโค้ด/ไฟล์ลงแคนวาสเป็นพิกเซลที่ยังไม่บันทึก ให้ตรวจดูแล้วกดบันทึกเอง
function placeCode(raw) {
  const d = /^[[{]/.test(raw.replace(/^\uFEFF/, '').trim()) ? decodePoints(raw) : decodeDP(raw);
  if (!d) { toast(t('code.bad'), true); return; }
  if (d.error) { toast(t(d.error, d.n), true); return; }
  if (d.date && d.date !== canvas.day) { toast(t('code.wrongDay', { a: d.date, b: canvas.day }), true); return; }
  const warn = [];
  if (d.skipped) warn.push(t('code.skipped', { n: d.skipped.toLocaleString(), m: canvas.palette.length - 1 }));
  if (d.outside) warn.push(t('code.outside', d.outside.toLocaleString()));
  if (!d.cells.length) { toast(warn.join(' ') || t('code.bad'), true); return; }
  $('codeD').close();
  begin();
  for (const [x, y, c] of d.cells) paintAt(x, y, false, c);
  const n = stroke.size; commit(); draw();
  toast([t('code.placed', n.toLocaleString()), ...warn].join(' '), warn.length > 0);
}
$('codeF').onsubmit = e => { e.preventDefault(); placeCode($('codeIn').value); };
$('codeFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !canvas) return;
  if (f.size > 8 * 1024 * 1024) { toast(t('code.tooBig'), true); return; }
  placeCode(await f.text());
};

// ---- วางภาพลงแคนวาส (เช่น ภาพที่วาดใน Aseprite): แปลงสีเป็นจานสีของวันนี้ แล้วคลิกวาง
let stampData = null;
function nearest(r, g, b) {
  const rgb = canvas.palette.map(hex); let best = 0, bd = Infinity;
  rgb.forEach(([R, G, B], i) => { const d = 2 * (r - R) ** 2 + 4 * (g - G) ** 2 + 3 * (b - B) ** 2; if (d < bd) { bd = d; best = i; } });
  return best;
}
function prepareStamp(src) {
  let w = src.width, h = src.height;
  const k = Math.min(1, W / Math.max(w, h));
  if (k < 1) toast(t('stamp.big'));
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, items = [], cache = new Map();
  for (let i = 0; i < w * h; i++) {
    if (d[i * 4 + 3] < 128) continue;
    const key = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
    if (!cache.has(key)) cache.set(key, nearest(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]));
    items.push([i % w, Math.floor(i / w), cache.get(key)]);
  }
  return { w, h, items };
}
function stampAt(x, y) {
  rewind();
  const ox = x - Math.floor(stampData.w / 2), oy = y - Math.floor(stampData.h / 2);
  for (const [dx, dy, c] of stampData.items) plot(ox + dx, oy + dy, false, c);
}
function cancelStamp() { if (op && op.kind === 'stamp') { rewind(); stroke = null; op = null; draw(); } stampData = null; if (tool === 'stamp') setTool('brush'); }
$('stampBtn').onclick = () => { if (canEdit()) $('stampFile').click(); };
$('stampFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !canvas) return;
  try {
    let src;
    if (/\.(aseprite|ase)$/i.test(f.name)) src = await aseToCanvas(await f.arrayBuffer());
    else { src = new Image(); src.src = URL.createObjectURL(f); await src.decode(); }
    stampData = prepareStamp(src);
    if (!stampData.items.length) { stampData = null; toast(t('ov.bad'), true); return; }
    setTool('stamp'); toast(t('stamp.ready'));
  } catch (er) { console.error(er); toast(t('ov.bad'), true); }
};
// พรีวิวตอนชี้เมาส์ / ลากบนจอสัมผัส แล้วปล่อยหรือคลิกเพื่อวาง
cv.addEventListener('pointermove', e => {
  if (tool !== 'stamp' || !stampData || panning) return;
  const [x, y] = cell(e);
  if (!op) { begin(); op = { kind: 'stamp', down: false }; }
  if (op.kind === 'stamp') { stampAt(x, y); draw(); }
});
cv.addEventListener('pointerleave', () => { if (op && op.kind === 'stamp' && !op.down) { rewind(); stroke = null; op = null; draw(); } });



// บันทึก
// เซิร์ฟเวอร์รับได้ครั้งละไม่เกิน 20,000 จุด: งานใหญ่ (เช่น ไฟล์จาก Aseprite) ส่งเป็นหลายชุดต่อกัน
const SAVE_CHUNK = 20000;
$('save').onclick = async () => {
  const items = [...pending];
  $('save').disabled = true; $('save').textContent = t('paint.saving');
  let sent = 0;
  const url = guestMode ? '/canvas/today/guest-pixels' : '/canvas/today/pixels';
  try {
    for (let k = 0; k < items.length; k += SAVE_CHUNK) {
      const chunk = items.slice(k, k + SAVE_CHUNK), set = [], erase = [];
      for (const [i, c] of chunk) (c >= 0 ? set : erase).push(c >= 0 ? [i % W, i >> 8, c] : [i % W, i >> 8]);
      // ส่งวันที่ไปด้วย: ถ้าข้ามเที่ยงคืนแล้ว เซิร์ฟเวอร์จะปฏิเสธ ไม่เอาสีของเมื่อวานไปลงแคนวาสวันใหม่
      await api(url, { method: 'POST', body: { set, erase, day: canvas.day } });
      // ชุดที่ส่งแล้วไม่ต้องส่งซ้ำ แต่ถ้าวาดทับจุดนั้นระหว่างที่กำลังส่ง เก็บสีใหม่ไว้บันทึกรอบหน้า
      for (const [i, c] of chunk) if (pending.get(i) === c) pending.delete(i);
      sent = Math.min(items.length, k + SAVE_CHUNK);
    }
    undoS = []; redoS = [];
    await loadCanvas(); toast(t('paint.saved'));
  } catch (e) {
    if (sent) { undoS = []; redoS = []; await loadCanvas(); }
    toast(sent ? t('paint.savedPart', { a: sent.toLocaleString(), b: items.length.toLocaleString() }) + ' ' + e.message : e.message, true); stats();
  }
};
addEventListener('beforeunload', e => { if (pending.size) { e.preventDefault(); e.returnValue = ''; } });

// นับถอยหลัง + โหลดงานคนอื่นทุก 5 วินาที
setInterval(() => {
  if (!canvas) return;
  // ไม่มีเวลาปิด (แคนวาสวาดต่อได้หลายวัน): ซ่อนนาฬิกานับถอยหลัง
  $('cdBox').hidden = !canvas.ends_at;
  if (!canvas.ends_at) return;
  const s = Math.max(0, Math.floor((Date.parse(canvas.ends_at) - Date.now()) / 1000));
  const txt = [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
  if ($('cd').dataset.v !== txt) { $('cd').dataset.v = txt; $('cd').innerHTML = [...txt].map(ch => ch === ':' ? '<i>:</i>' : `<b>${ch}</b>`).join(''); }
  if (s === 0 && !document.hidden) loadCanvas();
}, 1000);
setInterval(() => { if ($('v-paint').classList.contains('on') && !document.hidden && !op) loadCanvas(); }, 5000);
function showPaint() { loadCanvas().then(applyZoom); }

// ================= ร้านภาพ =================
let shopData = {};
async function showShop() {
  const L = $('shopL'); L.innerHTML = '<p class="empty">' + t('loading') + '</p>';
  try {
    const list = await api('/canvases');
    shopData = Object.fromEntries(list.map(c => [c.day, c]));
    if (!list.length) { L.innerHTML = '<p class="empty">' + t('shop.empty') + '</p>'; return; }
    let featured = false;
    L.innerHTML = list.map(c => {
      const onSale = c.status === 'on_sale';
      const feat = onSale && !featured; if (feat) featured = true;
      const who = (c.contributors || []).map(x => esc(x.display_name)).join(', ');
      const avs = (c.contributors || []).map(x => `<img class="av" alt="" src="${esc(avatarURL(x.id, x.avatar_ver))}">`).join('');
      if (feat) return `<div class="card feature">${protImg(c)}
        <div><span class="tag">DAY ${c.number} · ${esc(t('shop.onSale'))}</span><h4>${esc(themeOf(c))}</h4>
        <div class="meta mute" style="margin:0 0 6px"><span>${t('shop.px', c.pixel_count.toLocaleString())}</span><span>${t('shop.sold', c.sold)}</span></div>
        <div class="who mute" style="margin:0 0 18px">${avs}<span>${t('shop.by')} ${who || '–'}</span></div>
        <button class="big" data-buy="${esc(c.day)}" data-price="${Number(c.price_satang)}" data-cprice="${Number(c.commercial_price_satang)}" data-uprice="${Number(c.price_usd_cents)}" data-ucprice="${Number(c.commercial_usd_cents)}">${t('shop.buy', money(c.price_satang, c.price_usd_cents))}</button>${launchTag(c, 'margin-top:10px')}${licLine(c)}${replayBtn(c)}<div class="palx lbl">${palLinks(c.day)}</div></div>${mockRow(c)}</div>`;
      return `<div class="card">${protImg(c)}
        <h4>DAY ${c.number} · ${esc(themeOf(c))}</h4>
        <div class="meta mute"><span>${t('shop.px', c.pixel_count.toLocaleString())}</span><span>${t('shop.sold', c.sold)}</span></div>
        <div class="who mute">${avs}<span>${t('shop.by')} ${who || '–'}</span></div>
        ${replayBtn(c)}
        <div class="palx lbl">${palLinks(c.day)}</div>
        ${onSale ? `<button class="big" data-buy="${esc(c.day)}" data-price="${Number(c.price_satang)}" data-cprice="${Number(c.commercial_price_satang)}" data-uprice="${Number(c.price_usd_cents)}" data-ucprice="${Number(c.commercial_usd_cents)}">${t('shop.buy', money(c.price_satang, c.price_usd_cents))}</button>${launchTag(c)}${licLine(c)}` : '<div class="mute">' + t('shop.closed') + '</div>'}${mockRow(c)}</div>`;
    }).join('');
    drawProtected(L);
    initMockRows(L);
  } catch (e) { L.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

// ===== กันเซฟภาพในร้าน (ทำได้แค่ทำให้ยากขึ้น เบราว์เซอร์กันการแคปหน้าจอไม่ได้จริง) =====
// ภาพที่ยังไม่ได้ซื้อแสดงบน <canvas> ไม่ใช่ <img> จึงไม่มีเมนู "บันทึกรูปภาพ" ให้กด
// ภาพนี้เป็นภาพตัวอย่าง 512 พิกเซลที่มีลายน้ำอยู่แล้ว ไฟล์ 2048 ได้เฉพาะคนที่ซื้อ
// ที่อยู่ภาพไม่อยู่ในหน้าเว็บ (เก็บแค่รหัสแคนวาส แล้วโหลดผ่านสคริปต์)
function protImg(c) {
  return `<canvas class="prot" width="512" height="512" role="img" aria-label="DAY ${Number(c.number)} · ${esc(themeOf(c))}" ${c.preview_url ? `data-day="${esc(c.day)}"` : ''}></canvas>`;
}
const protIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { protIO.unobserve(e.target); paintProt(e.target); }
}), { rootMargin: '200px' }) : null;
function drawProtected(root) {
  root.querySelectorAll('canvas.prot[data-day]').forEach(el => (protIO ? protIO.observe(el) : paintProt(el)));
}
// โหลดภาพครั้งเดียวต่อแคนวาส: ภาพตัวอย่างมีลายน้ำ (ภาพหลักในร้าน) และภาพเต็ม 256 ไม่มีลายน้ำ (ภาพจำลองสินค้า)
// เปลี่ยนเลขนี้เมื่อเปลี่ยนลายน้ำ เบราว์เซอร์ที่เก็บภาพเก่าไว้ (แคช 1 วัน) จะโหลดภาพใหม่
const PREVIEW_VER = 'wm3', MOCK_VER = 'full1';
const bmpCache = new Map();
const loadBmp = (day, kind) => {
  const k = kind + ':' + day;
  if (!bmpCache.has(k)) bmpCache.set(k, fetch(`/api/canvases/${encodeURIComponent(day)}/${kind}.png?v=${kind === 'preview' ? PREVIEW_VER : MOCK_VER}`).then(r => r.blob()).then(b => createImageBitmap(b)));
  return bmpCache.get(k);
};
async function paintProt(el) {
  const day = el.dataset.day; if (!day) return;
  try {
    const bmp = await loadBmp(day, el.dataset.mock ? 'mock' : 'preview');
    const g = el.getContext('2d'); g.imageSmoothingEnabled = false;
    if (el.dataset.mock) {
      // ภาพจำลอง 3D ถ้าเครื่องรองรับ ไม่งั้น (หรือโหลดไม่สำเร็จ) ใช้ภาพวาดแบนแบบเดิม
      const m3 = await load3d();
      let ok = false;
      if (m3) try { await m3.paintStill(el, el.dataset.mock, bmp); ok = true; } catch (e) { console.warn('3D mockup', e); }
      if (!ok) drawMock(g, el.dataset.mock, bmp, el.width, el.height);
      else { el.classList.add('m3d'); el.dataset.mday = day; el.title = t('mock.open', t('mock.' + el.dataset.mock)); }
    } else g.drawImage(bmp, 0, 0, el.width, el.height);
    el.removeAttribute('data-day');
  } catch { /* โหลดไม่ได้ก็เว้นว่างไว้ */ }
}

// ===== ภาพจำลองสินค้า 3D (public/mock3d.js + three.js ในเว็บเอง) โหลดเฉพาะเมื่อภาพจำลองเลื่อนเข้ามาในจอ =====
let m3Promise = null;
const load3d = () => (m3Promise ??= import('/mock3d.js').then(m => (m.webglOK() ? m : null)).catch(() => null));
let m3Close = null, m3Day = null;
async function show3d(day, kind) {
  const m3 = await load3d(); if (!m3) return;
  const bmp = await loadBmp(day, 'mock');
  m3Day = day;
  $('m3dTabs').innerHTML = MOCKS.map(k => `<button type="button" role="tab" data-m3="${k}" aria-selected="${k === kind}">${esc(t('mock.' + k))}</button>`).join('');
  if (!$('m3dD').open) $('m3dD').showModal();
  $('m3dTabs').querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  m3Close?.();
  // ตัวดูใหม่ทุกครั้งต้องใช้ canvas ใหม่ (WebGL ผูกกับ canvas เดิมไม่ได้หลังปิด)
  const old = $('m3dCv'), cv = old.cloneNode(false); old.replaceWith(cv);
  cv.setAttribute('aria-label', t('mock.' + kind));
  m3Close = await m3.openViewer(cv, kind, bmp);
}
document.addEventListener('click', e => {
  const c = e.target.closest?.('canvas.m3d');
  if (c) return show3d(c.dataset.mday, c.dataset.mock);
  const b = e.target.closest?.('[data-m3]');
  if (b && m3Day) show3d(m3Day, b.dataset.m3);
});
$('m3dD').addEventListener('close', () => { m3Close?.(); m3Close = null; });

// ===== ภาพจำลองสินค้า: วาดรูปทรงเองบน canvas แล้ววางภาพเต็ม 256 ไม่มีลายน้ำลงไป =====
const MOCKS = ['mug', 'tee', 'poster', 'phone', 'tote', 'sticker', 'phonecase', 'cushion', 'puzzle', 'mousepad', 'keychain', 'desktop'];
function mockRow(c) {
  if (!c.preview_url) return '';
  return `<div class="mockwrap"><div class="mocks" role="list" aria-label="${esc(t('mock.title'))}">${MOCKS.map(m =>
    `<figure role="listitem"><canvas class="prot mock" width="240" height="240" data-day="${esc(c.day)}" data-mock="${m}" role="img" aria-label="${esc(t('mock.' + m))}"></canvas><figcaption>${esc(t('mock.' + m))}</figcaption></figure>`).join('')}</div>`
    + `<button type="button" class="mscroll prev" data-mscroll="-1" aria-label="${esc(t('mock.prev'))}" hidden>‹</button>`
    + `<button type="button" class="mscroll next" data-mscroll="1" aria-label="${esc(t('mock.next'))}" hidden>›</button>`
    + `<div class="mhint" aria-hidden="true"></div></div><p class="lbl mocknote">${esc(t('mock.note'))}</p>`;
}
// แถวภาพจำลองเลื่อนแนวนอน: มือถือปัด, คอมใช้ปุ่มลูกศร ลากด้วยเมาส์ หรือ Shift+ล้อเมาส์
// ขอบที่ยังมีภาพต่อจะจางลง และไกด์ "เลื่อนดูเพิ่ม" โชว์แป๊บเดียวครั้งแรกที่แถวเลื่อนเข้ามาในจอ
let mockHinted = false;
const mockHintIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  mockHintIO.unobserve(e.target);
  if (!mockHinted && mockRowCanScroll(e.target)) { mockHinted = true; showMockHint(e.target); }
}), { threshold: 0.6 }) : null;
const mockRowCanScroll = w => { const r = w.querySelector('.mocks'); return r.scrollWidth > r.clientWidth + 4; };
function mockEdges(w) {
  const r = w.querySelector('.mocks'), max = r.scrollWidth - r.clientWidth;
  const l = r.scrollLeft > 4, rt = r.scrollLeft < max - 4;
  w.classList.toggle('more-l', l); w.classList.toggle('more-r', rt);
  w.querySelector('.prev').hidden = !l; w.querySelector('.next').hidden = !rt;
}
function showMockHint(w) {
  const h = w.querySelector('.mhint'), r = w.querySelector('.mocks');
  h.innerHTML = `${esc(t(matchMedia('(hover: none)').matches ? 'mock.swipe' : 'mock.more'))} <i>→</i>`;
  h.classList.add('show');
  let done = false;
  const hide = () => { if (done) return; done = true; h.classList.remove('show'); };
  setTimeout(hide, 2800);
  // ขยับแถวไปทางขวานิดหนึ่งแล้วกลับ ให้เห็นว่ามีภาพต่อ (ไม่ขยับถ้าผู้ใช้ตั้งให้ลดการเคลื่อนไหว)
  if (r.scrollLeft < 5 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    r.scrollBy({ left: 56, behavior: 'smooth' });
    setTimeout(() => r.scrollTo({ left: 0, behavior: 'smooth' }), 650);
  }
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) w.addEventListener(ev, hide, { once: true, passive: true });
  w.addEventListener('click', hide, { once: true });
}
function initMockRows(root) {
  root.querySelectorAll('.mockwrap:not([data-ok])').forEach(w => {
    w.dataset.ok = '1';
    const r = w.querySelector('.mocks');
    r.addEventListener('scroll', () => mockEdges(w), { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(() => mockEdges(w)).observe(r);
    mockEdges(w);
    w.querySelectorAll('[data-mscroll]').forEach(b => b.addEventListener('click', () =>
      r.scrollBy({ left: Number(b.dataset.mscroll) * Math.max(120, r.clientWidth * 0.8), behavior: 'smooth' })));
    // ลากด้วยเมาส์ (นิ้วบนมือถือเลื่อนเองอยู่แล้ว) ถ้าลากเกิน 5px จะไม่นับเป็นการคลิกเปิดภาพ 3D
    let sx = 0, sl = 0, down = false, moved = false;
    r.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      down = true; moved = false; sx = e.clientX; sl = r.scrollLeft;
    });
    r.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - sx;
      if (!moved && Math.abs(dx) > 5) { moved = true; r.classList.add('dragging'); r.setPointerCapture?.(e.pointerId); }
      if (moved) r.scrollLeft = sl - dx;
    });
    const up = () => {
      if (!down) return; down = false;
      if (!moved) return;
      r.classList.remove('dragging');
      // ปล่อยเมาส์แล้วให้แถวเข้าที่ตามช่องเหมือนเดิม
      r.scrollBy({ left: 0, behavior: 'smooth' });
    };
    r.addEventListener('pointerup', up); r.addEventListener('pointercancel', up);
    r.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    if (mockHintIO) mockHintIO.observe(w);
  });
}
const licLine = c => `<div class="lic mute">${esc(t('shop.licence', money(c.commercial_price_satang, c.commercial_usd_cents)))} <a href="/terms#licence">${esc(t('shop.licenceMore'))}</a></div>`;
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function art(g, bmp, x, y, w, h, crop = false) {
  // crop = ตัดให้เต็มกรอบ (มือถือ) ไม่งั้นวางทั้งภาพตรงกลาง
  // ภาพ 256 เป็นพิกเซลอาร์ต ขยายแบบคมชัด
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.imageSmoothingEnabled = false;
  if (crop) { const s = Math.max(w, h); g.drawImage(bmp, x + (w - s) / 2, y + (h - s) / 2, s, s); }
  else { const s = Math.min(w, h); g.drawImage(bmp, x + (w - s) / 2, y + (h - s) / 2, s, s); }
  g.restore();
}
function drawMock(g, kind, bmp, W, H) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#efece6'; g.fillRect(0, 0, W, H);
  g.lineJoin = 'round';
  if (kind === 'mug') {
    g.strokeStyle = '#d9d4cb'; g.lineWidth = 16; g.beginPath(); g.arc(178, 122, 30, -Math.PI / 2, Math.PI / 2); g.stroke();
    g.fillStyle = '#ffffff'; rrect(g, 48, 58, 128, 140, 14); g.fill();
    g.fillStyle = '#e8e4dd'; g.beginPath(); g.ellipse(112, 60, 64, 9, 0, 0, Math.PI * 2); g.fill();
    art(g, bmp, 68, 84, 88, 88);
    g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(150, 66, 26, 128);
  } else if (kind === 'tee') {
    g.fillStyle = '#ffffff'; g.strokeStyle = '#d9d4cb'; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(86, 36); g.quadraticCurveTo(120, 56, 154, 36); g.lineTo(206, 62); g.lineTo(190, 104); g.lineTo(168, 94);
    g.lineTo(168, 210); g.lineTo(72, 210); g.lineTo(72, 94); g.lineTo(50, 104); g.lineTo(34, 62); g.closePath();
    g.fill(); g.stroke();
    art(g, bmp, 88, 76, 64, 64);
  } else if (kind === 'poster') {
    g.fillStyle = '#dfe6e3'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(58, 34, 132, 168);
    g.fillStyle = '#2b2b2b'; g.fillRect(52, 28, 132, 168);
    g.fillStyle = '#fbfaf7'; g.fillRect(60, 36, 116, 152);
    art(g, bmp, 72, 56, 92, 92);
    g.fillStyle = '#c9c2b6'; g.fillRect(0, 212, W, 28);
  } else if (kind === 'phone') {
    g.fillStyle = '#1b1b1d'; rrect(g, 72, 14, 96, 212, 18); g.fill();
    g.save(); rrect(g, 78, 20, 84, 200, 13); g.clip(); art(g, bmp, 78, 20, 84, 200, true); g.restore();
    g.fillStyle = '#1b1b1d'; rrect(g, 106, 26, 28, 8, 4); g.fill();
    // นาฬิกาหน้าจอล็อก: วันที่ตัวเล็ก และเวลาตัวใหญ่ มีเงาให้อ่านง่ายบนภาพ
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 5;
    g.font = '600 6px system-ui, sans-serif'; g.fillText('Sunday 20 December', 120, 46);
    g.font = '700 26px system-ui, sans-serif'; g.fillText('9:41', 120, 72); g.shadowBlur = 0;
  } else if (kind === 'sticker') {
    g.save(); g.translate(120, 120); g.rotate(-0.08);
    g.shadowColor = 'rgba(0,0,0,.18)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
    g.fillStyle = '#fff'; rrect(g, -78, -78, 156, 156, 18); g.fill(); g.shadowColor = 'transparent';
    g.save(); rrect(g, -68, -68, 136, 136, 10); g.clip(); art(g, bmp, -68, -68, 136, 136); g.restore();
    g.restore();
  } else if (kind === 'phonecase') {
    g.fillStyle = 'rgba(0,0,0,.12)'; rrect(g, 76, 18, 96, 212, 18); g.fill();
    g.fillStyle = '#1d1e22'; rrect(g, 72, 14, 96, 212, 18); g.fill();
    g.save(); rrect(g, 75, 17, 90, 206, 15); g.clip(); art(g, bmp, 75, 17, 90, 206, true); g.restore();
    g.fillStyle = '#1d1e22'; rrect(g, 80, 22, 38, 38, 9); g.fill();
    g.fillStyle = '#0c0c10'; for (const [x, y] of [[90, 32], [108, 32], [90, 50]]) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); }
  } else if (kind === 'cushion') {
    g.fillStyle = 'rgba(0,0,0,.14)'; g.beginPath(); g.ellipse(124, 210, 84, 10, 0, 0, Math.PI * 2); g.fill();
    g.save(); g.beginPath(); g.moveTo(40, 40); g.quadraticCurveTo(120, 52, 200, 40); g.quadraticCurveTo(188, 120, 200, 200); g.quadraticCurveTo(120, 188, 40, 200); g.quadraticCurveTo(52, 120, 40, 40); g.clip();
    art(g, bmp, 40, 40, 160, 160);
    const sh = g.createRadialGradient(110, 105, 20, 120, 120, 120); sh.addColorStop(0, 'rgba(255,255,255,.12)'); sh.addColorStop(1, 'rgba(0,0,0,.22)');
    g.fillStyle = sh; g.fillRect(40, 40, 160, 160); g.restore();
  } else if (kind === 'puzzle') {
    g.fillStyle = '#d9cfbd'; g.fillRect(36, 36, 168, 168);
    art(g, bmp, 40, 40, 160, 160);
    const c = 160 / 6;
    g.fillStyle = '#b8ad98'; g.fillRect(40 + 4 * c, 40 + 4 * c, c, c);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.beginPath();
    for (let k = 1; k < 6; k++) { g.moveTo(40 + k * c, 40); g.lineTo(40 + k * c, 200); g.moveTo(40, 40 + k * c); g.lineTo(200, 40 + k * c); }
    g.stroke();
    g.save(); g.translate(206, 214); g.rotate(0.35); g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 4;
    g.drawImage(bmp, bmp.width * 4 / 6, bmp.height * 4 / 6, bmp.width / 6, bmp.height / 6, -c / 2, -c / 2, c, c); g.restore();
  } else if (kind === 'mousepad') {
    g.fillStyle = 'rgba(0,0,0,.14)'; rrect(g, 30, 50, 186, 150, 14); g.fill();
    g.fillStyle = '#18181b'; rrect(g, 26, 44, 186, 150, 14); g.fill();
    g.save(); rrect(g, 29, 47, 180, 144, 12); g.clip(); art(g, bmp, 29, 47, 180, 144, true); g.restore();
  } else if (kind === 'keychain') {
    g.strokeStyle = '#b9bcc3'; g.lineWidth = 5; g.beginPath(); g.arc(120, 40, 22, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.moveTo(120, 62); g.lineTo(120, 82); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.55)'; g.strokeStyle = 'rgba(0,0,0,.15)'; g.lineWidth = 1.5;
    rrect(g, 58, 80, 124, 140, 14); g.fill(); g.stroke();
    g.fillStyle = '#efece6'; g.beginPath(); g.arc(120, 90, 5, 0, Math.PI * 2); g.fill();
    art(g, bmp, 66, 100, 108, 108);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(60, 82); g.lineTo(110, 82); g.lineTo(60, 160); g.fill();
  } else if (kind === 'desktop') {
    g.fillStyle = '#c8cad0'; g.fillRect(108, 160, 24, 34); g.fillRect(80, 192, 80, 8);
    g.fillStyle = '#1b1c20'; rrect(g, 20, 48, 200, 120, 8); g.fill();
    g.save(); rrect(g, 25, 53, 190, 110, 4); g.clip(); art(g, bmp, 25, 53, 190, 110, true); g.restore();
  } else if (kind === 'tote') {
    g.strokeStyle = '#cdbf9f'; g.lineWidth = 8; g.beginPath(); g.arc(98, 74, 22, Math.PI, 0); g.stroke(); g.beginPath(); g.arc(142, 74, 22, Math.PI, 0); g.stroke();
    g.fillStyle = '#e9dfc7'; g.fillRect(52, 72, 136, 150);
    g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(52, 72, 136, 8);
    art(g, bmp, 76, 100, 88, 88);
  }
}
// คลิกขวา ลากภาพ เลือกข้อความ และกดค้างบนมือถือ (Android เปิดเมนูผ่าน contextmenu, iOS ปิดด้วย CSS)
for (const ev of ['contextmenu', 'dragstart', 'selectstart']) document.addEventListener(ev, e => { if (e.target.closest?.('.prot')) e.preventDefault(); });
// กดค้างนานบนภาพ (iOS ที่ยังขึ้นแว่นขยาย/เมนู): ยกเลิกการกดค้างเมื่อเกิน 400 มิลลิวินาที แต่ยังเลื่อนหน้าได้
let lpT;
document.addEventListener('touchstart', e => { if (e.target.closest?.('.prot')) { clearTimeout(lpT); lpT = setTimeout(() => shield(true, 800), 400); } }, { passive: true });
for (const ev of ['touchend', 'touchmove', 'touchcancel']) document.addEventListener(ev, () => clearTimeout(lpT), { passive: true });
// เบลอภาพเมื่อหน้าเว็บไม่ได้อยู่ข้างหน้า (สลับแอป, เปิดเครื่องมือแคปบางตัว) หรือกดปุ่ม PrintScreen
let shieldT;
const shield = (on, ms) => { clearTimeout(shieldT); document.body.classList.toggle('shield', on); if (on && ms) shieldT = setTimeout(() => shield(false), ms); };
addEventListener('blur', () => shield(true));
addEventListener('focus', () => shield(false));
// สลับแอปบนมือถือ: เบลอก่อนเบราว์เซอร์ถ่ายภาพหน้าจอย่อสำหรับหน้าสลับแอป
document.addEventListener('visibilitychange', () => shield(document.hidden));
addEventListener('pagehide', () => shield(true));
addEventListener('pageshow', () => shield(document.hidden));
addEventListener('keyup', e => { if (e.key === 'PrintScreen') shield(true, 1500); });
addEventListener('keydown', e => { if (e.key === 'PrintScreen') shield(true, 1500); });

// ราคาเปิดตัว: นับถอยหลังจนเป็นราคาปกติ (ขายต่อไปเรื่อยๆ ไม่มีเวลาปิดขาย)
function launchTag(c, style = '') {
  if (c.launch_ends_at) return `<div class="mute" style="${style}" data-end="${esc(c.launch_ends_at)}" data-reg="${Number(c.regular_price_satang)}" data-ureg="${Number(c.regular_usd_cents)}"></div>`;
  if (c.sale_ends_at) return `<div class="mute" style="${style}" data-end="${esc(c.sale_ends_at)}"></div>`;
  return '';
}
setInterval(() => document.querySelectorAll('[data-end]').forEach(el => {
  const s = Math.max(0, Math.floor((Date.parse(el.dataset.end) - Date.now()) / 1000));
  const hms = [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
  if (s === 0 && el.dataset.reg && !el.dataset.done) { el.dataset.done = 1; if ($('v-shop').classList.contains('on')) showShop(); return; }
  el.textContent = el.dataset.reg ? t('shop.launch', { t: hms, n: money(+el.dataset.reg, +el.dataset.ureg) }) : t('shop.endsIn', hms);
}), 1000);
let poll;
// ---- ซื้อภาพ: เลือกช่องทางจ่าย (PromptPay / บัตร / PayPal) ----
let payCfg = null, buyDay = null;
// ถามทุกครั้งที่กดซื้อ (ผู้ดูแลเห็นช่องโหมดทดสอบ ผู้ซื้อทั่วไปไม่เห็น และค่าเปลี่ยนได้หลังล็อกอิน)
async function payConfig(fresh) { if (!payCfg || fresh) payCfg = await api('/payments/config'); return payCfg; }
// ติดตามสถานะออเดอร์จนจ่ายเสร็จหรือไม่สำเร็จ แล้วแสดงปุ่มดาวน์โหลด
function watchOrder(orderId) {
  clearInterval(poll);
  const check = async () => {
    if (!$('payD').open) { clearInterval(poll); return; }
    try {
      const st = await api('/orders/' + orderId);
      if (st.status === 'paid') {
        clearInterval(poll); $('qr').hidden = true;
        $('payT').textContent = t('pay.ok');
        $('paySt').textContent = st.test_mode ? t('pay.gotTest') : t('pay.got', st.edition_no);
        const lib = await api('/me/library'); const it = lib.find(x => x.id === orderId);
        if (it) { $('payDl').href = it.download_url; $('payDl').hidden = false; }
      } else if (st.status !== 'pending') { clearInterval(poll); $('paySt').textContent = t('pay.fail'); }
    } catch {}
  };
  check(); poll = setInterval(check, 3000);
}
function showWaiting(title) {
  $('qr').hidden = true; $('payDl').hidden = true;
  $('payT').textContent = title; $('paySt').textContent = t('pay.wait');
  if (!$('payD').open) $('payD').showModal();
}
$('shopL').onclick = async e => {
  const r = e.target.closest('[data-replay]'); if (r) return openReplay(r.dataset.replay, +r.dataset.n);
  const b = e.target.closest('[data-buy]'); if (!b || needLogin()) return;
  b.disabled = true;
  try {
    const c = await payConfig(true);
    buyDay = b.dataset.buy;
    // ราคาตามสิทธิ์: ใช้ส่วนตัว (ราคาตอนนี้) หรือเชิงพาณิชย์ เริ่มที่ใช้ส่วนตัวทุกครั้ง
    buyPrices = { personal: +b.dataset.price, commercial: +b.dataset.cprice };
    $('licPP').textContent = money(buyPrices.personal, +b.dataset.uprice); $('licCP').textContent = money(buyPrices.commercial, +b.dataset.ucprice);
    document.querySelector('input[name="lic"][value="personal"]').checked = true;
    // เว็บภาษาอังกฤษแสดงแต่ราคาดอลลาร์: จ่ายได้ทาง PayPal และบัตรผ่าน Stripe (บัตรผ่าน Omise และพร้อมเพย์เก็บเป็นบาท)
    $('mPP').hidden = !c.promptpay || usdMode(); $('mCard').hidden = !c.card || (usdMode() && c.card_gateway !== 'stripe'); $('mPayPal').hidden = !c.paypal;
    // บอกผู้ซื้อว่าจ่ายผ่านใคร (Stripe มี Apple Pay / Google Pay ด้วย)
    $('mCardDesc').textContent = t(c.card_gateway === 'stripe' ? 'pay.mCarddS' : 'pay.mCardd');
    $('mPPDesc').textContent = t(c.promptpay_gateway === 'stripe' ? 'pay.mPPdS' : 'pay.mPPd');
    // ผู้ดูแลเท่านั้นที่เห็นช่องโหมดทดสอบ: บอกไว้ว่าไม่ใช่เงินจริง
    if (c.test?.card) $('mCardDesc').textContent += ' · ' + t('pay.test');
    if (c.test?.promptpay) $('mPPDesc').textContent += ' · ' + t('pay.test');
    $('mPayPalDesc').textContent = t('pay.mPayPald') + (c.test?.paypal ? ' · ' + t('pay.test') : '');
    if (!c.promptpay && !c.card && !c.paypal) { toast(t('pay.none'), true); return; }
    $('refundLink').href = '/terms#' + (I18N.lang === 'en' ? 'refund-en' : 'refund'); // นโยบายคืนเงินตามภาษา
    // ภาพที่จะซื้อ ภาพจำลองสินค้า 3 แบบ และราคาเปิดตัวที่นับถอยหลัง
    const cv = shopData[buyDay];
    $('buyHero').innerHTML = cv ? `${protImg(cv)}<div class="buyinfo"><span class="tag">DAY ${Number(cv.number)}</span><h4>${esc(themeOf(cv))}</h4>
      <div class="buymini">${['mug', 'tee', 'poster'].map(m => `<canvas class="prot mock" width="240" height="240" data-day="${esc(cv.day)}" data-mock="${m}" role="img" aria-label="${esc(t('mock.' + m))}"></canvas>`).join('')}</div></div>` : '';
    $('buyLaunch').innerHTML = cv ? launchTag(cv) : '';
    $('buyLaunch').firstElementChild?.classList.add('launchchip');
    drawProtected($('buyHero'));
    $('methD').showModal();
  } catch (er) { toast(er.message, true); } finally { b.disabled = false; }
};
let buyPrices = {};
const licPicked = () => document.querySelector('input[name="lic"]:checked')?.value || 'personal';
const buy = body => api(`/canvases/${buyDay}/buy`, { method: 'POST', body: { ...body, licence: licPicked() } });
// Stripe: ไปจ่ายที่หน้าของ Stripe แล้วกลับมาที่ #paid=...
const goStripe = async method => { const o = await buy({ method, currency: method === 'card' && usdMode() ? 'USD' : 'THB' }); location.href = o.checkout_url; };
$('mPP').onclick = async () => {
  $('methD').close();
  try {
    if ((await payConfig()).promptpay_gateway === 'stripe') { await goStripe('promptpay'); return; }
    const o = await buy({ method: 'promptpay' });
    $('qr').src = o.qr_image || ''; $('qr').hidden = !o.qr_image;
    $('payT').textContent = t('pay.scan', baht(o.amount_satang));
    $('paySt').textContent = t('pay.wait'); $('payDl').hidden = true;
    $('payD').showModal();
    watchOrder(o.order_id);
  } catch (er) { toast(er.message, true); }
};
// บัตร: ฟอร์มบัตรของ Omise เปิดเป็นหน้าต่างของ Omise เอง เลขบัตรส่งตรงไป Omise แล้วเราได้แค่ token
function loadOmise() {
  if (window.OmiseCard) return Promise.resolve();
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.omise.co/omise.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
}
$('mCard').onclick = async () => {
  $('methD').close();
  try {
    const c = await payConfig();
    if (c.card_gateway === 'stripe') { await goStripe('card'); return; }
    await loadOmise();
    OmiseCard.configure({ publicKey: c.omise_public_key });
    OmiseCard.open({
      amount: Number(buyPrices[licPicked()]) || 0, currency: 'THB', frameLabel: 'Daily Paint', submitLabel: t('pay.cardGo'),
      defaultPaymentMethod: 'credit_card', otherPaymentMethods: [], locale: I18N.lang === 'en' ? 'en' : 'th',
      onCreateTokenSuccess: async token => {
        try {
          const o = await buy({ method: 'card', token });
          if (o.authorize_uri) { location.href = o.authorize_uri; return; } // ธนาคารขอยืนยัน 3-D Secure
          showWaiting(t('pay.card')); watchOrder(o.order_id);
        } catch (er) { toast(er.message, true); }
      },
    });
  } catch (er) { console.error(er); toast(t('pay.cardFail'), true); }
};
$('mPayPal').onclick = async () => {
  $('methD').close();
  try { const o = await buy({ method: 'paypal', currency: usdMode() ? 'USD' : 'THB' }); location.href = o.approve_url; } catch (er) { toast(er.message, true); }
};

// ================= คลังภาพ =================
async function showLibrary() {
  const L = $('libL');
  if (!me) { L.innerHTML = '<p class="empty">' + t('lib.login') + '</p>'; return; }
  try {
    const list = await api('/me/library');
    L.innerHTML = list.length ? list.map(x => `<div class="card"><img src="${esc(x.preview_url)}" alt="DAY ${x.number}" loading="lazy">
      <h4>DAY ${x.number} · ${esc(themeOf(x))}</h4><div class="mute" style="margin-bottom:8px">${x.test_mode ? t('lib.test') : t('lib.edition', { a: x.edition_no, b: x.edition_total })}</div>
      <div class="libmeta lbl">${esc(t(x.licence === 'commercial' ? 'lic.commercial' : 'lic.personal'))} · ${esc(t('lib.order', x.id))} · ${esc(x.buyer_name)}</div>
      <a class="btn big" href="${esc(x.download_url)}">${t('pay.download')}</a><a class="ghost lic-b" href="${esc(x.licence_url)}" target="_blank" rel="noopener">${t('lib.licence')}</a>${replayBtn(x)}</div>`).join('')
      : '<p class="empty">' + t('lib.empty') + ' <a href="#shop" style="color:#fff">' + t('nav.shop') + '</a></p>';
  } catch (e) { L.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

$('libL').onclick = e => { const r = e.target.closest('[data-replay]'); if (r) openReplay(r.dataset.replay, +r.dataset.n); };

// ================= เล่นย้อนการวาด =================
// เล่นตามลำดับที่บันทึกจริง ราว 8 วินาทีที่ความเร็ว 1× ไม่ว่าจะมีกี่พิกเซล
const REPLAY_MS = 8000;
function replayBtn(c) { return c.has_replay ? `<button type="button" class="ghost replay-b" data-replay="${esc(c.day)}" data-n="${Number(c.number)}">${t('replay.btn')}</button>` : ''; }
const RP = { ops: null, size: 256, rgb: [], bg: null, pos: 0, playing: false, timer: 0, img: null };
// เติมภาพเล่นย้อนด้วยสีพื้นหลังของวัน
function replayBlank(n) {
  const im = $('replayCv').getContext('2d').createImageData(n, n);
  for (let i = 0; i < n * n; i++) im.data.set([RP.bg[0], RP.bg[1], RP.bg[2], 255], i * 4);
  return im;
}
function replayDrawTo(target) {
  const cvs = $('replayCv'), g = cvs.getContext('2d'), n = RP.size, o = RP.ops;
  if (target < RP.pos) { RP.img = replayBlank(n); RP.pos = 0; }
  const d = RP.img.data;
  for (let k = RP.pos; k < target; k++) {
    const x = o[k * 3], y = o[k * 3 + 1], c = o[k * 3 + 2], q = c === 255 ? RP.bg : RP.rgb[c] || RP.bg, i = (y * n + x) * 4;
    d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2]; d[i + 3] = 255;
  }
  RP.pos = target; g.putImageData(RP.img, 0, 0);
  const total = o.length / 3;
  $('replayPos').value = target; $('replayPct').textContent = Math.round(target / total * 100) + '%';
}
function replaySetPlaying(on) {
  RP.playing = on; cancelAnimationFrame(RP.timer);
  $('replayPlay').textContent = t(on ? 'replay.pause' : 'replay.play');
  if (!on) return;
  const total = RP.ops.length / 3;
  if (RP.pos >= total) replayDrawTo(0);
  let last = performance.now();
  const step = now => {
    if (!RP.playing || !$('replayD').open) return replaySetPlaying(false);
    const per = total / REPLAY_MS * Number($('replaySpeed').value); // ops ต่อมิลลิวินาที
    const next = Math.min(total, RP.pos + Math.max(1, Math.round((now - last) * per)));
    last = now; replayDrawTo(next);
    if (next >= total) return replaySetPlaying(false);
    RP.timer = requestAnimationFrame(step);
  };
  RP.timer = requestAnimationFrame(step);
}
async function openReplay(day, number) {
  try {
    const r = await api(`/canvases/${encodeURIComponent(day)}/replay`);
    const bin = atob(r.ops); RP.ops = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) RP.ops[i] = bin.charCodeAt(i);
    RP.size = r.size; RP.rgb = r.palette.map(hex); RP.bg = RP.rgb[r.bg ?? bgIndex(r.palette)]; RP.pos = 0;
    const cvs = $('replayCv'); cvs.width = cvs.height = r.size;
    RP.img = replayBlank(r.size);
    $('replayT').textContent = t('replay.title', number);
    $('replayNote').hidden = r.mode !== 'coarse';
    $('replayPos').max = r.count; replayDrawTo(0);
    $('replayD').showModal(); replaySetPlaying(true);
  } catch (e) { toast(e.message, true); }
}
$('replayPlay').onclick = () => replaySetPlaying(!RP.playing);
$('replayPos').oninput = e => { replaySetPlaying(false); replayDrawTo(+e.target.value); };
$('replayD').addEventListener('close', () => replaySetPlaying(false));
$('replayToday').onclick = () => canvas && openReplay(canvas.day, canvas.number);

// ================= รายได้ =================
const kindTx = k => t('k.' + k);
const stTx = k => t('s.' + k);
async function showEarnings() {
  if (!me) { $('hist').innerHTML = ''; $('bal').textContent = '–'; needLogin(); return; }
  try {
    const d = await api('/me/earnings');
    $('bal').textContent = baht(d.balance_satang);
    $('minTx').textContent = t('earn.min', baht(d.min_payout_satang));
    $('ppIn').value = me.promptpay_id || '';
    $('hist').innerHTML = [
      ...d.payouts.filter(p => p.status === 'requested').map(p => `<li><span>${t('earn.req', stTx(p.status))}</span><b>${baht(p.amount_satang)}</b></li>`),
      ...d.history.map(h => `<li><span>${kindTx(h.kind)}${h.day ? ' · ' + esc(h.day) : ''}<br><span class="mute">${new Date(h.created_at).toLocaleString(L())}</span></span><b class="${h.amount_satang >= 0 ? 'pos' : 'neg'}">${h.amount_satang >= 0 ? '+' : ''}${baht(h.amount_satang)}</b></li>`),
    ].join('') || '<li class="mute">' + t('earn.none') + '</li>';
  } catch (e) { toast(e.message, true); }
}
$('ppF').onsubmit = async e => { e.preventDefault(); try { const d = await api('/me', { method: 'PATCH', body: { promptpay_id: $('ppIn').value, password: $('ppPw').value } }); me = d.user; $('ppPw').value = ''; toast(t('earn.ppSaved')); } catch (er) { toast(er.message, true); } };
$('wdF').onsubmit = async e => { e.preventDefault(); try { await api('/me/payouts', { method: 'POST', body: { amount_satang: Math.round(+$('wdIn').value * 100) } }); $('wdIn').value = ''; toast(t('earn.sent')); showEarnings(); } catch (er) { toast(er.message, true); } };

// ================= ผู้ดูแล =================
const roleTx = () => ({ buyer: t('r.buyer'), painter: t('r.painter'), admin: t('r.admin') });
async function showAdmin() {
  if (me?.role !== 'admin') return;
  try {
    const [s, users, pays, today] = await Promise.all([api('/admin/summary'), api('/admin/users'), api('/admin/payouts'), api('/canvas/today')]);
    $('sum').innerHTML = `<div><b>${s.sold}</b><span class="mute">${t('adm.sold')}</span></div><div><b>${baht(s.gross)}</b><span class="mute">${t('adm.gross')}</span></div><div><b>${baht(s.net)}</b><span class="mute">${t('adm.net')}</span></div><div><b>${baht(s.platform)}</b><span class="mute">${t('adm.platform')}</span></div>`;
    $('users').innerHTML = users.map(u => `<li><span class="u"><img class="av" alt="" src="${esc(avatarURL(u.id, u.avatar_ver))}"><span>${esc(u.display_name)}<br><span class="mute">${esc(u.email)}</span></span></span><select data-u="${u.id}">${Object.entries(roleTx()).map(([k, v]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${v}</option>`).join('')}</select></li>`).join('');
    $('pays').innerHTML = pays.length ? pays.map(p => `<li><span>${esc(p.display_name)} · PromptPay ${esc(p.promptpay_id)}<br><span class="mute">${new Date(p.created_at).toLocaleString(L())} · ${stTx(p.status)}</span></span><b>${baht(p.amount_satang)}</b>${p.status === 'requested' ? `<span><button data-p="${p.id}" data-a="paid">${t('adm.paidBtn')}</button> <button data-p="${p.id}" data-a="rejected">${t('adm.reject')}</button></span>` : ''}</li>`).join('') : '<li class="mute">' + t('adm.noReq') + '</li>';
    // แคนวาสที่กำลังวาด (แก้ธีมและราคาได้) และภาพที่ขายอยู่ (แก้ราคาได้)
    const sale = (await api('/canvases')).filter(c => c.status === 'on_sale');
    $('thDay').innerHTML = `<option value="${today.day}">${t('adm.cur', today.number)}</option>` +
      sale.map(c => `<option value="${esc(c.day)}">${t('adm.sale', c.number)}</option>`).join('');
    fillThemeForm(today);
    // เลเยอร์แขกของวันนี้: จำนวนจุดของแต่ละคน และปุ่มล้าง
    const gc = new Map();
    for (const [, u] of today.guest || []) gc.set(u, (gc.get(u) || 0) + 1);
    $('admGuest').innerHTML = gc.size
      ? [...gc].sort((a, b) => b[1] - a[1]).map(([u, n]) => `<li><span>${esc(today.painters?.[u] || '#' + u)}</span><b>${n.toLocaleString()}</b><button data-gu="${u}">${t('guest.clearOne')}</button></li>`).join('')
      : '<li class="mute">' + t('guest.empty') + '</li>';
    $('admGuestAll').dataset.day = today.day;
    admCur = today;
    $('finHint').textContent = t('adm.finishHint', today.number);
    if (!nxPalette) rollNext('palette'); else showNextPal();
    showChatAdmin();
  } catch (e) { toast(e.message, true); }
}
async function clearGuest(user) {
  try {
    const r = await api(`/admin/canvases/${$('admGuestAll').dataset.day}/guest` + (user ? `?user=${encodeURIComponent(user)}` : ''), { method: 'DELETE' });
    toast(t('guest.cleared', r.removed.toLocaleString())); showAdmin(); loadCanvas();
  } catch (e) { toast(e.message, true); }
}
$('admGuestAll').onclick = () => clearGuest(null);
$('admGuest').onclick = e => { const b = e.target.closest('[data-gu]'); if (b) clearGuest(b.dataset.gu); };
$('users').onchange = async e => { const s = e.target.closest('[data-u]'); if (!s) return; try { await api('/admin/users/' + s.dataset.u, { method: 'PATCH', body: { role: s.value } }); toast(t('adm.roleOk')); } catch (er) { toast(er.message, true); } };
$('pays').onclick = async e => { const b = e.target.closest('[data-p]'); if (!b) return; try { await api(`/admin/payouts/${b.dataset.p}/${b.dataset.a}`, { method: 'POST' }); toast(t('adm.updated')); showAdmin(); } catch (er) { toast(er.message, true); } };
let admCur = null;
function fillThemeForm(c) {
  $('thIn').value = c.theme; $('thEnIn').value = c.theme_en || ''; $('prIn').value = c.regular_price_satang / 100;
  $('lpIn').value = c.launch_price_satang ? c.launch_price_satang / 100 : '';
  $('cpIn').value = c.commercial_price_satang / 100;
  $('lpHint').textContent = t('adm.launchHint', c.launch_hours);
  // ภาพที่ขายอยู่แก้ได้แค่ราคา
  const open = c.status === 'open';
  $('thIn').disabled = $('thEnIn').disabled = $('reroll').disabled = !open;
  $('admPal').innerHTML = palSwatches(c.palette);
}
function palSwatches(p) { return p.map(h => `<span style="aspect-ratio:1;background:${esc(h)};border:2px solid var(--line)" title="${esc(h)}"></span>`).join(''); }
// แคนวาสถัดไป: ปุ่มสุ่มธีมและจานสี (จำนวนสีสุ่ม 4–16) จานสีที่เห็นคือจานสีที่ใช้ตอนกดจบ
// nxLospec = จานสีที่มาจาก Lospec ({ slug, name, author }) ส่ง slug ไปตอนจบ ให้เซิร์ฟเวอร์ดึงและให้เครดิตเอง
let nxPalette = null, nxLospec = null;
function showNextPal() {
  $('nxPalN').innerHTML = nxPalette ? esc(t('adm.nextPal', nxPalette.length)) + (nxLospec ? ' · ' + palCredit(nxLospec) : '') : '';
  $('nxPal').innerHTML = nxPalette ? palSwatches(nxPalette) : '';
}
// เครดิตจานสีจาก Lospec: ชื่อจานสี คนสร้าง และลิงก์ไปหน้าจานสี
function palCredit(src) {
  const name = `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.name)}</a>`;
  return src.author ? t('pal.by', { name, author: esc(src.author) }) : t('pal.from', { name });
}
$('nxLs').onclick = async () => {
  const p = $('nxLsIn').value.trim();
  if (!p) return toast(t('adm.lospecNeed'), true);
  try { const r = await api('/admin/lospec?p=' + encodeURIComponent(p)); nxPalette = r.palette; nxLospec = r; showNextPal(); } catch (er) { toast(er.message, true); }
};
async function rollNext(what) {
  try {
    const r = await api('/admin/random-next');
    if (what !== 'palette') { $('nxIn').value = r.theme; $('nxEnIn').value = r.theme_en || ''; }
    if (what !== 'theme') { nxPalette = r.palette; nxLospec = null; showNextPal(); }
  } catch (er) { toast(er.message, true); }
}
$('nxTheme').onclick = () => rollNext('theme');
$('nxRoll').onclick = () => rollNext('palette');
$('thDay').onchange = async () => { try { fillThemeForm(await api('/admin/canvases/' + $('thDay').value)); } catch (er) { toast(er.message, true); } };
$('reroll').onclick = async () => { try { fillThemeForm(await api('/admin/canvases/' + $('thDay').value + '/reroll', { method: 'POST' })); toast(t('adm.rerollOk')); } catch (er) { toast(er.message, true); } };
const lpVal = () => ($('lpIn').value.trim() ? Math.round(+$('lpIn').value * 100) : null);
$('thF').onsubmit = async e => {
  e.preventDefault();
  const body = { price_satang: Math.round(+$('prIn').value * 100), launch_price_satang: lpVal(), commercial_price_satang: Math.round(+$('cpIn').value * 100) };
  if (!$('thIn').disabled) Object.assign(body, { theme: $('thIn').value, theme_en: $('thEnIn').value });
  try { fillThemeForm(await api('/admin/canvases/' + $('thDay').value, { method: 'PATCH', body })); toast(t('adm.themeOk')); } catch (er) { toast(er.message, true); }
};
// จบแคนวาส: ใช้ราคาในฟอร์มด้านบนเป็นราคาของภาพที่จบ (ถ้าเลือกแคนวาสที่กำลังวาดอยู่)
$('finF').onsubmit = async e => {
  e.preventDefault();
  if (!admCur || !confirm(t('adm.finishConfirm', admCur.number))) return;
  const body = { theme: $('nxIn').value, theme_en: $('nxEnIn').value, ...(nxLospec ? { lospec: nxLospec.slug } : { palette: nxPalette }) };
  if ($('thDay').value === admCur.day) Object.assign(body, { price_satang: Math.round(+$('prIn').value * 100), launch_price_satang: lpVal(), commercial_price_satang: Math.round(+$('cpIn').value * 100) });
  try {
    const r = await api(`/admin/canvases/${admCur.day}/finish`, { method: 'POST', body });
    toast(t('adm.finishOk', { a: r.finished.number, b: r.next.number }));
    $('nxIn').value = $('nxEnIn').value = '';
    nxPalette = nxLospec = null; $('nxLsIn').value = '';
    showAdmin();
  } catch (er) { toast(er.message, true); }
};

// สลับภาษา
document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => I18N.set(b.dataset.lang));
addEventListener('langchange', () => { if (canvas) { $('themeH').textContent = themeOf(canvas); renderPal(); } route(); });
I18N.apply();

// ================= ตั้งค่า =================
function showSettings() {
  if (!me) { needLogin(); return; }
  $('setAv').src = avatarURL(me.id, me.avatar_ver);
  $('nameIn').value = me.display_name; $('setEmail').textContent = me.email;
  aseStatus();
  const next = me.name_next_change && new Date(me.name_next_change) > new Date() ? new Date(me.name_next_change) : null;
  $('nameIn').disabled = !!next; $('nameF').querySelector('button').disabled = !!next;
  $('nameRule').textContent = next ? t('set.nameNext', next.toLocaleDateString(L(), { day: 'numeric', month: 'long', year: 'numeric' })) : t('set.nameRule');
  // บัญชีที่ยังไม่มีรหัสผ่าน (จาก Google): ไม่ต้องใส่รหัสเดิม
  const noPw = me.has_password === false;
  $('pwNone').hidden = !noPw; $('pwCurL').hidden = noPw; $('pwCur').required = !noPw;
}
async function aseStatus() {
  if (!me || (me.role !== 'painter' && me.role !== 'admin')) return;
  try { const r = await api('/me/ase-token'); $('aseStatus').textContent = r.n ? t('ase.statusN', r.n) : t('ase.statusNone'); } catch {}
}
$('aseNew').onclick = async () => {
  try { const r = await api('/me/ase-token', { method: 'POST' }); $('aseTok').value = r.token; $('aseShow').hidden = false; aseStatus(); } catch (er) { toast(er.message, true); }
};
$('aseCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('aseTok').value); toast(t('ase.copied')); } catch { $('aseTok').select(); }
};
$('aseRevoke').onclick = async () => {
  try { await api('/me/ase-token', { method: 'DELETE' }); $('aseShow').hidden = true; $('aseTok').value = ''; toast(t('ase.revoked')); aseStatus(); } catch (er) { toast(er.message, true); }
};
function applyMe(u) { me = u; setAuth({ user: u }); showSettings(); }
$('nameF').onsubmit = async e => { e.preventDefault(); try { applyMe((await api('/me', { method: 'PATCH', body: { display_name: $('nameIn').value } })).user); toast(t('set.saved')); } catch (er) { toast(er.message, true); } };
$('avUp').onclick = () => $('avFile').click();
$('avFile').onchange = e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.size > 1.5 * 1024 * 1024) { toast(t('set.avBig'), true); return; }
  const r = new FileReader();
  r.onload = async () => { try { applyMe((await api('/me/avatar', { method: 'POST', body: { image: r.result } })).user); toast(t('set.avOk')); } catch (er) { toast(er.message, true); } };
  r.readAsDataURL(f);
};
$('avDel').onclick = async () => { try { applyMe((await api('/me/avatar', { method: 'DELETE' })).user); toast(t('set.avOk')); } catch (er) { toast(er.message, true); } };
$('pwF').onsubmit = async e => {
  e.preventDefault();
  try { const d = await api('/me/password', { method: 'POST', body: { current: $('pwCur').value, next: $('pwNew').value } }); if (d.token) setAuth(d); $('pwCur').value = $('pwNew').value = ''; toast(t('set.pwOk')); }
  catch (er) { toast(er.message, true); }
};

// ปุ่มปิดหน้าต่าง (แทน onclick ในหน้าเว็บ เพื่อให้ผ่านนโยบายความปลอดภัย CSP)
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

// ================= แชท =================
// ข้อความใหม่มาแบบสดผ่าน EventSource ถ้าหลุดจะดึงข้อความที่ขาดไปเอง (?after=) และดึงซ้ำทุก 5 วินาทีจนกว่าจะต่อติด
const EMOJI = ('😀😃😄😁😆😅🤣😂🙂😉😊😇🥰😍🤩😘😋😛😜🤪😎🤓🥳😏😌😴🤔🤗🤭🤫😐🙄😬😮😲🥺😢😭😤😡🤯😱😳🥶🥵🤧😷' +
  '👍👎👏🙌🙏👋✌️🤞🤟👌💪👀🫶❤️🧡💛💚💙💜🖤🤍💔💯✨🔥⭐🌟💥🎉🎊' +
  '🎨🖌️🖍️✏️🖼️🌈☀️🌙⛅❄️🌸🌻🌾🍀🌳🐉🐲🐱🐶🐰🐼🐸🦊🐻🐔🐮🐷🦄🍕🍔🍟🍜🍣🍰🍩🍪☕🧋🍺🎮👾🏆🎁💤').match(/\p{Extended_Pictographic}\uFE0F?/gu);
let chatMsgs = new Map(), chatLast = 0, chatFirst = 0, chatLoaded = false, chatES = null, chatPoll = null;
let chatCfg = { giphy: false, max_len: 500 }, chatMutedUntil = null, chatPanelKind = null, chatBusy = false, chatModMsg = null;
const curRoute = () => location.hash.slice(1) || 'paint';
const chatOpen = () => curRoute() === 'chat' || curRoute() === 'paint';
// หน้าแรก: จอกว้างแชทอยู่ข้างแคนวาส จอแคบแชทอยู่ต่อจากช่องข้อมูลแคนวาส
// ถ้าแชทยังไม่อยู่ในจอ ปุ่มแชทลอยจะนับข้อความใหม่ไว้ และกดแล้วเลื่อนไปที่แชท
const chatNarrow = matchMedia('(max-width: 1239px)');
let chatInView = false;
const chatSeen = () => curRoute() !== 'paint' || !chatNarrow.matches || chatInView;
let chatUnread = 0;
function setBadge() { $('chatBadge').hidden = !chatUnread; $('chatBadge').textContent = chatUnread > 99 ? '99+' : String(chatUnread); }
function moveChat(name) {
  const card = document.querySelector('.chat'), home = name === 'paint' ? $('pchat') : $('v-chat');
  if (card.parentElement !== home) home.appendChild(card);
}
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([e]) => {
    chatInView = e.isIntersecting;
    $('chatFab').classList.toggle('seen', chatInView);
    if (chatInView && chatUnread) { chatUnread = 0; setBadge(); }
  }, { threshold: 0.25 }).observe($('pchat'));
}
function closeChat() { closePanel(); }
$('chatFab').onclick = () => { $('pchat').scrollIntoView({ behavior: 'smooth', block: 'start' }); toBottom(); chatUnread = 0; setBadge(); };
const nearBottom = () => { const l = $('chatList'); return l.scrollHeight - l.scrollTop - l.clientHeight < 80; };
const toBottom = () => { const l = $('chatList'); l.scrollTop = l.scrollHeight; $('chatNew').hidden = true; };
const emojiOnly = s => /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\u200D|\s)+$/u.test(s) && [...s.matchAll(/\p{Extended_Pictographic}/gu)].length <= 6;
const dayOf = at => new Date(at).toLocaleDateString('en-CA');
function dayLabel(at) {
  const d = dayOf(at), now = new Date();
  if (d === dayOf(now)) return t('chat.today');
  if (d === dayOf(now.getTime() - 864e5)) return t('chat.yesterday');
  return new Date(at).toLocaleDateString(L(), { day: 'numeric', month: 'short', year: new Date(at).getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
function msgEl(m) {
  const el = document.createElement('div');
  const mine = me && m.user.id === me.id;
  el.className = 'cmsg' + (mine ? ' mine' : '');
  el.dataset.id = m.id; el.dataset.day = dayOf(m.at);
  const badge = m.user.role === 'admin' || m.user.role === 'painter' ? `<span class="crole ${m.user.role}">${t('chat.r.' + m.user.role)}</span>` : '';
  const when = new Date(m.at);
  const canMod = me && (mine || me.role === 'admin');
  const g = m.gif;
  // ขนาดรูปจริงไว้จองพื้นที่ (เลื่อนลงล่างสุดได้ถูกตำแหน่งแม้รูปยังโหลดไม่เสร็จ)
  const gw = g ? Math.min(240, g.w) : 0, gh = g ? Math.round(gw * g.h / g.w) : 0;
  el.innerHTML = `<img class="cav" alt="" loading="lazy" src="${esc(avatarURL(m.user.id, m.user.avatar_ver))}">
    <div class="cb"><div class="cmeta"><b>${esc(m.user.name)}</b>${badge}<time datetime="${esc(m.at)}" title="${esc(when.toLocaleString(L()))}">${when.toLocaleTimeString(L(), { hour: '2-digit', minute: '2-digit' })}</time>${canMod ? `<button type="button" class="cmore" data-mod="${m.id}" aria-label="${esc(t('chat.more'))}">⋯</button>` : ''}</div>
    ${m.body ? `<div class="ctext${emojiOnly(m.body) ? ' big' : ''}">${esc(m.body)}</div>` : ''}
    ${g ? `<img class="cgif" alt="GIF" loading="lazy" src="${esc(g.url)}" width="${gw}" height="${gh}">` : ''}</div>`;
  return el;
}
// ตัวคั่นวัน: ลบแล้วใส่ใหม่ทุกครั้ง (ไม่สร้างรูปใหม่ GIF จึงไม่เริ่มเล่นใหม่)
function fixDays() {
  const box = $('chatMsgs');
  box.querySelectorAll('.cday').forEach(d => d.remove());
  let prev = null;
  for (const el of [...box.children]) {
    if (el.dataset.day !== prev) { const d = document.createElement('div'); d.className = 'cday'; d.textContent = dayLabel(chatMsgs.get(+el.dataset.id).at); box.insertBefore(d, el); prev = el.dataset.day; }
  }
  $('chatEmpty').hidden = chatMsgs.size > 0;
}
function addMsgs(list, { prepend = false, quiet = false } = {}) {
  const box = $('chatMsgs'), l = $('chatList');
  const fresh = list.filter(m => !chatMsgs.has(m.id));
  if (!fresh.length) return;
  const stick = nearBottom(), h0 = l.scrollHeight;
  const frag = document.createDocumentFragment();
  for (const m of fresh) { chatMsgs.set(m.id, m); frag.appendChild(msgEl(m)); chatLast = Math.max(chatLast, m.id); chatFirst = chatFirst ? Math.min(chatFirst, m.id) : m.id; }
  if (prepend) box.prepend(frag);
  else {
    // ข้อความที่มาถึงไม่เรียงลำดับ (หลุดแล้วดึงซ้ำ): แทรกตามเลขข้อความ
    for (const el of [...frag.children]) {
      const after = [...box.querySelectorAll('.cmsg')].find(x => +x.dataset.id > +el.dataset.id);
      box.insertBefore(el, after || null);
    }
  }
  fixDays();
  if (prepend) l.scrollTop += l.scrollHeight - h0;
  else if (stick || fresh.some(m => me && m.user.id === me.id)) toBottom();
  else $('chatNew').hidden = false;
  if (!prepend && !quiet && !chatSeen()) { chatUnread += fresh.filter(m => !me || m.user.id !== me.id).length; setBadge(); }
}
function removeMsgs(ids) {
  for (const id of ids) { chatMsgs.delete(id); $('chatMsgs').querySelector(`.cmsg[data-id="${id}"]`)?.remove(); }
  fixDays();
}
function chatAuthUI() {
  if (!$('chatF')) return;
  const muted = chatMutedUntil && new Date(chatMutedUntil) > new Date();
  $('chatF').hidden = !me || muted;
  $('chatLogin').hidden = !!me;
  $('chatMuted').hidden = !(me && muted);
  if (me && muted) $('chatMuted').textContent = new Date(chatMutedUntil).getUTCFullYear() >= 9999 ? t('chat.mutedForever') : t('chat.mutedUntil', new Date(chatMutedUntil).toLocaleString(L(), { dateStyle: 'medium', timeStyle: 'short' }));
  if (!me || muted) closePanel();
}
async function chatCatchUp() {
  if (!chatLoaded) return;
  try { const d = await api('/chat/messages?after=' + chatLast); addMsgs(d.messages); } catch {}
}
function setLive(on) { $('chatLive').textContent = on ? '● ' + t('chat.live') : t('chat.reconnect'); $('chatLive').classList.toggle('on', on); }
function connectChat() {
  if (chatES || document.hidden || !chatOpen()) return;
  chatES = new EventSource('/api/chat/stream');
  chatES.onopen = () => { setLive(true); clearInterval(chatPoll); chatPoll = null; chatCatchUp(); };
  chatES.onerror = () => { setLive(false); if (!chatPoll) chatPoll = setInterval(chatCatchUp, 5000); };
  chatES.addEventListener('msg', e => { try { addMsgs([JSON.parse(e.data)]); } catch {} });
  chatES.addEventListener('del', e => { try { removeMsgs(JSON.parse(e.data).ids); } catch {} });
}
function stopChat() { chatES?.close(); chatES = null; clearInterval(chatPoll); chatPoll = null; }
document.addEventListener('visibilitychange', () => { if (document.hidden) stopChat(); else if (chatOpen()) connectChat(); });

async function showChat() {
  chatAuthUI();
  if (!chatLoaded) {
    try {
      const [d, cfg] = await Promise.all([api('/chat/messages'), api('/chat/config')]);
      chatCfg = cfg; chatLoaded = true;
      chatMutedUntil = d.me?.muted_until || null; chatAuthUI();
      $('chatOlder').hidden = !d.has_more;
      addMsgs(d.messages, { quiet: true }); fixDays(); toBottom();
    } catch (e) { toast(e.message, true); }
  } else {
    // เปลี่ยนภาษา/ล็อกอินใหม่: วาดข้อความเดิมใหม่ (ชื่อวัน เวลา ปุ่ม ⋯)
    const all = [...chatMsgs.values()]; chatMsgs = new Map(); $('chatMsgs').innerHTML = '';
    addMsgs(all, { quiet: true }); toBottom();
    if (me) api('/chat/messages?after=' + chatLast).then(d => { chatMutedUntil = d.me?.muted_until || null; chatAuthUI(); addMsgs(d.messages); }).catch(() => {});
  }
  connectChat();
}
$('chatOlder').onclick = async () => {
  try { const d = await api('/chat/messages?before=' + chatFirst); $('chatOlder').hidden = !d.has_more; addMsgs(d.messages, { prepend: true }); } catch (e) { toast(e.message, true); }
};
$('chatList').addEventListener('scroll', () => { if (nearBottom()) $('chatNew').hidden = true; });
$('chatNew').onclick = toBottom;
$('chatLogin').onclick = () => needLogin();

// ช่องพิมพ์: ขยายตามข้อความ, Enter = ส่ง, Shift+Enter = ขึ้นบรรทัดใหม่
const grow = () => { const i = $('chatIn'); i.style.height = 'auto'; i.style.height = Math.min(i.scrollHeight, 132) + 'px'; };
$('chatIn').addEventListener('input', grow);
$('chatIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $('chatF').requestSubmit(); } });
async function sendChat(extra = {}) {
  if (chatBusy) return;
  const body = $('chatIn').value;
  if (!body.trim() && !extra.giphy_id && !extra.upload) return;
  chatBusy = true; $('chatSend').disabled = true;
  try {
    const d = await api('/chat/messages', { method: 'POST', body: { body, ...extra } });
    $('chatIn').value = ''; grow(); addMsgs([d.message]); toBottom();
    if (extra.giphy_id || extra.upload) closePanel();
  } catch (e) {
    toast(e.message, true);
    if (/ปิดการส่งข้อความ/.test(e.message) || /can't send messages/.test(e.message)) { const d = await api('/chat/messages?after=' + chatLast).catch(() => null); chatMutedUntil = d?.me?.muted_until || null; chatAuthUI(); }
  } finally { chatBusy = false; $('chatSend').disabled = false; }
}
$('chatF').onsubmit = e => { e.preventDefault(); sendChat(); };

// แผงอิโมจิ / GIF
function closePanel() { chatPanelKind = null; $('chatPanel').hidden = true; $('chatPanel').innerHTML = ''; $('chatEmoji').classList.remove('on'); $('chatGif').classList.remove('on'); }
function insertText(s) {
  const i = $('chatIn'), a = i.selectionStart ?? i.value.length, b = i.selectionEnd ?? a;
  i.value = (i.value.slice(0, a) + s + i.value.slice(b)).slice(0, chatCfg.max_len);
  i.selectionStart = i.selectionEnd = Math.min(a + s.length, i.value.length); grow();
}
const recentEmoji = () => { try { return JSON.parse(localStorage.getItem('chatEmoji') || '[]').slice(0, 16); } catch { return []; } };
function openEmoji() {
  if (chatPanelKind === 'emoji') return closePanel();
  closePanel(); chatPanelKind = 'emoji'; $('chatEmoji').classList.add('on');
  const rec = recentEmoji();
  const grid = list => `<div class="emo">${list.map(e => `<button type="button" data-e="${esc(e)}">${esc(e)}</button>`).join('')}</div>`;
  $('chatPanel').innerHTML = (rec.length ? `<div class="lbl">${t('chat.recent')}</div>${grid(rec)}` : '') + `<div class="lbl">${t('chat.allEmoji')}</div>${grid(EMOJI)}`;
  $('chatPanel').hidden = false;
}
$('chatEmoji').onclick = openEmoji;
let gifTimer = null;
function openGif() {
  if (chatPanelKind === 'gif') return closePanel();
  closePanel(); chatPanelKind = 'gif'; $('chatGif').classList.add('on');
  $('chatPanel').innerHTML = (chatCfg.giphy
    ? `<input id="gifQ" type="search" enterkeyhint="search" placeholder="${esc(t('chat.gifSearch'))}" aria-label="${esc(t('chat.gifSearch'))}"><div id="gifRes" class="gifs"></div><div class="gif-foot"><button type="button" class="link" id="gifUp">${t('chat.gifUpload')}</button><a class="giphy-mark" href="https://giphy.com" target="_blank" rel="noopener">Powered by GIPHY</a></div>`
    : `<p class="lbl">${t('chat.gifUploadOnly')}</p><button type="button" id="gifUp">${t('chat.gifUpload')}</button>`);
  $('chatPanel').hidden = false;
  $('gifUp').onclick = () => $('chatFile').click();
  if (chatCfg.giphy) { $('gifQ').oninput = () => { clearTimeout(gifTimer); gifTimer = setTimeout(searchGif, 600); }; searchGif(); }
}
async function searchGif() {
  const box = $('gifRes'); if (!box) return;
  const q = $('gifQ').value.trim();
  box.innerHTML = `<p class="lbl">${t('chat.gifLoading')}</p>`;
  try {
    const d = await api(`/chat/gifs?lang=${I18N.lang}&q=${encodeURIComponent(q)}`);
    if ($('gifQ')?.value.trim() !== q) return;
    box.innerHTML = d.gifs.length ? d.gifs.map(g => `<button type="button" data-g="${esc(g.id)}"><img alt="GIF" loading="lazy" src="${esc(g.url)}" width="${g.w}" height="${g.h}"></button>`).join('') : `<p class="lbl">${t('chat.gifNone')}</p>`;
  } catch (e) { box.innerHTML = `<p class="lbl">${esc(e.message)}</p>`; }
}
$('chatGif').onclick = openGif;
$('chatPanel').onclick = e => {
  const em = e.target.closest('[data-e]');
  if (em) {
    insertText(em.dataset.e);
    const rec = [em.dataset.e, ...recentEmoji().filter(x => x !== em.dataset.e)].slice(0, 16);
    try { localStorage.setItem('chatEmoji', JSON.stringify(rec)); } catch {}
    return;
  }
  const g = e.target.closest('[data-g]');
  if (g) sendChat({ giphy_id: g.dataset.g });
};
$('chatFile').onchange = () => {
  const f = $('chatFile').files[0]; $('chatFile').value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { toast(t('chat.gifBig'), true); return; }
  const r = new FileReader();
  r.onload = () => { toast(t('chat.sending')); sendChat({ upload: r.result }); };
  r.readAsDataURL(f);
};

// ลบข้อความ / ปิดการส่งข้อความ (ผู้ดูแล)
$('chatMsgs').onclick = e => {
  const b = e.target.closest('[data-mod]'); if (!b) return;
  const m = chatMsgs.get(+b.dataset.mod); if (!m) return;
  chatModMsg = m;
  $('cmT').textContent = m.user.name;
  $('cmBody').textContent = m.body || 'GIF';
  $('cmAdm').hidden = !(me?.role === 'admin' && m.user.id !== me.id && m.user.role !== 'admin');
  $('cmPurge').checked = false;
  $('chatModD').showModal();
};
$('cmDel').onclick = async () => {
  try { await api('/chat/messages/' + chatModMsg.id, { method: 'DELETE' }); removeMsgs([chatModMsg.id]); toast(t('chat.deleted')); $('chatModD').close(); } catch (e) { toast(e.message, true); }
};
document.querySelector('.cm-mute').onclick = async e => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  try {
    await api('/admin/chat/mute', { method: 'POST', body: { user_id: chatModMsg.user.id, minutes: +b.dataset.m, purge: $('cmPurge').checked } });
    toast(t('chat.mutedOk', chatModMsg.user.name)); $('chatModD').close();
  } catch (er) { toast(er.message, true); }
};

// หน้าผู้ดูแล: รายชื่อคนที่ถูกปิด และรายการคำ
async function showChatAdmin() {
  try {
    const d = await api('/admin/chat');
    $('admMuted').innerHTML = d.muted.length ? d.muted.map(m => `<li><span>${esc(m.name)}<br><span class="mute">${new Date(m.until).getUTCFullYear() >= 9999 ? t('chat.forever') : new Date(m.until).toLocaleString(L())}</span></span><button type="button" data-unmute="${m.id}">${t('chat.unmute')}</button></li>`).join('') : `<li class="mute">${t('chat.noMuted')}</li>`;
    $('wBlock').value = d.block.join('\n'); $('wAllow').value = d.allow.join('\n');
  } catch (e) { toast(e.message, true); }
}
$('admMuted').onclick = async e => {
  const b = e.target.closest('[data-unmute]'); if (!b) return;
  try { await api('/admin/chat/mute', { method: 'POST', body: { user_id: +b.dataset.unmute, minutes: 0 } }); toast(t('chat.unmuted')); showChatAdmin(); } catch (er) { toast(er.message, true); }
};
$('wordsF').onsubmit = async e => {
  e.preventDefault();
  try { await api('/admin/chat/words', { method: 'PUT', body: { block: $('wBlock').value, allow: $('wAllow').value } }); toast(t('chat.wordsOk')); showChatAdmin(); } catch (er) { toast(er.message, true); }
};

// ---------- เริ่ม ----------
(async () => {
  // กลับมาจาก Google: รับโทเคนจาก # แล้วลบออกจากแถบที่อยู่ทันที
  const h = new URLSearchParams(location.hash.slice(1));
  let gLogin = false, gLinked = false;
  // กลับมาจาก 3-D Secure หรือ PayPal: เปิดหน้าต่างสถานะการจ่าย
  const paidId = /^[0-9a-f-]{36}$/i.test(h.get('paid') || '') ? h.get('paid') : null;
  if (paidId) history.replaceState(null, '', location.pathname + location.search + '#shop');
  if (h.has('login') || h.has('autherr')) {
    history.replaceState(null, '', location.pathname + location.search + '#paint');
    if (h.get('login')) { token = h.get('login'); localStorage.setItem('token', token); gLogin = true; gLinked = h.get('linked') === '1'; }
    else toast(t('autherr.' + h.get('autherr')) === 'autherr.' + h.get('autherr') ? t('err') : t('autherr.' + h.get('autherr')), true);
  }
  fetch('/api/auth/config').then(r => r.json()).then(c => { $('gBox').hidden = !c.google; }).catch(() => {});
  await loadSiteConfig();
  if (token) { try { setAuth(await api('/me')); } catch { setAuth(null); } }
  if (gLogin && me) toast(gLinked ? t('auth.linked') : t('auth.welcome', me.display_name));
  route();
  if (paidId && me) { showWaiting(t('pay.check')); watchOrder(paidId); }
  if (!canvas) loadCanvas(); // ให้สีของวันมีผลทุกหน้า
})();
})();
