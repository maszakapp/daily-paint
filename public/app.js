// หน้าเว็บ: วาด / ร้านภาพ / คลังภาพ / รายได้ / ผู้ดูแล
(() => {
const $ = id => document.getElementById(id);
const W = 256;
const t = (k, v) => I18N.t(k, v);
const L = () => I18N.locale();
const themeOf = c => (I18N.lang === 'en' && c.theme_en) ? c.theme_en : c.theme;
const baht = s => '฿' + (s / 100).toLocaleString(I18N.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
  $('authBtn').textContent = me ? t('auth.logout') + ' (' + me.display_name + ')' : t('auth.login');
  stats();
}

// ---------- เข้าสู่ระบบ ----------
let regMode = false;
$('authBtn').onclick = () => { if (me) { setAuth(null); toast(t('auth.loggedOut')); route(); } else $('authD').showModal(); };
$('aSwitch').onclick = () => {
  regMode = !regMode; $('authF').classList.toggle('register', regMode);
  for (const id of ['authT', 'aGo']) $(id).dataset.i18n = regMode ? 'auth.register' : 'auth.login';
  $('aSwitch').dataset.i18n = regMode ? 'auth.toLogin' : 'auth.toReg';
  I18N.apply($('authD'));
  $('aPass').autocomplete = regMode ? 'new-password' : 'current-password';
};
$('authF').onsubmit = async e => {
  e.preventDefault();
  try {
    const d = await api(regMode ? '/auth/register' : '/auth/login', { method: 'POST', body: { email: $('aEmail').value, password: $('aPass').value, display_name: $('aName').value } });
    setAuth(d); $('authD').close(); $('aPass').value = ''; toast(t('auth.welcome', d.user.display_name)); route();
  } catch (er) { toast(er.message, true); }
};
const needLogin = () => { if (!me) { $('authD').showModal(); return true; } return false; };

// ---------- เส้นทางหน้า ----------
const views = { paint: showPaint, shop: showShop, library: showLibrary, earnings: showEarnings, admin: showAdmin };
function route() {
  const r = (location.hash.slice(1) || 'paint');
  const name = views[r] ? r : 'paint';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + name));
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.r === name));
  views[name]();
}
addEventListener('hashchange', route);

// ================= หน้าวาด =================
const cv = $('cv'), cx = cv.getContext('2d'), img = cx.createImageData(W, W);
let canvas = null;              // ข้อมูลแคนวาสจากเซิร์ฟเวอร์
let server = new Map();         // ตำแหน่ง -> {c, p}
let pending = new Map();        // ตำแหน่ง -> สี (0-7) หรือ -1 = ลบ
let undoS = [], redoS = [], stroke = null;
let tool = 'brush', size = 1, color = 0, zoom = 0, grid = false, mineOnly = false;
const ZS = [0, 2, 4, 8, 16, 24];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

async function loadCanvas() {
  try {
    const d = await api('/canvas/today');
    const firstDay = !canvas || canvas.day !== d.day;
    canvas = d;
    server = new Map(d.pixels.map(([n, p]) => [n >> 3, { c: n & 7, p }]));
    if (firstDay) { pending = new Map(); undoS = []; redoS = []; renderPal(); }
    $('dayNo').textContent = 'DAY ' + d.number;
    applyDayColors(d.palette);
    $('themeH').removeAttribute('data-i18n'); $('themeH').textContent = themeOf(d);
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
function draw() {
  if (!canvas) return;
  const rgb = canvas.palette.map(hex), d = img.data;
  for (let i = 0; i < W * W; i++) {
    const c = colorAt(i), show = c !== null && (!mineOnly || ownerAt(i) === me?.id);
    const q = show ? rgb[c] : [255, 255, 255];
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
  const n = usedCount(), lim = canvas.limit || 10000;
  $('used').textContent = n.toLocaleString(); $('limit').textContent = lim.toLocaleString();
  const m = $('meter');
  if (!m.children.length) m.innerHTML = '<i></i>'.repeat(100);
  const filled = Math.min(100, Math.ceil(n / lim * 100));
  [...m.children].forEach((c, k) => c.classList.toggle('f', k < filled));
  const ch = pending.size;
  $('pendingTx').textContent = ch ? t('paint.pending', ch.toLocaleString()) : t('paint.noChanges');
  const canPaint = me && (me.role === 'painter' || me.role === 'admin') && canvas.status === 'open';
  $('save').disabled = !ch || !canPaint;
  $('save').textContent = !me ? t('paint.loginToPaint') : !canPaint ? t('paint.needPainter') : t('paint.save');
  renderPainters();
}
function renderPainters() {
  const cnt = new Map();
  for (const [i] of server) { const o = ownerAt(i); if (o != null) cnt.set(o, (cnt.get(o) || 0) + 1); }
  for (const [i, c] of pending) if (c >= 0 && !server.has(i)) cnt.set(me.id, (cnt.get(me.id) || 0) + 1);
  const rows = [...cnt].sort((a, b) => b[1] - a[1]), tot = rows.reduce((s, r) => s + r[1], 0) || 1;
  const nm = id => id === me?.id ? t('paint.you') : (canvas.painters?.[id] || t('paint.painter'));
  const col = k => `var(--p${[2, 4, 6, 3, 5, 1, 7, 0][k % 8]})`;
  $('painters').innerHTML = rows.length
    ? `<span class="lbl">${esc(t('paint.painters'))}</span><div class="stack">${rows.map(([, n], k) => `<span style="flex:${n};background:${col(k)}"></span>`).join('')}</div>`
      + rows.map(([id, n], k) => `<div class="row"><span class="dot" style="background:${col(k)}"></span><span class="n">${esc(nm(id))}</span><span class="lbl">${n.toLocaleString()} · ${(n / tot * 100).toFixed(1)}%</span></div>`).join('')
    : `<span class="lbl">${esc(t('paint.nobody'))}</span>`;
}
function renderPal() {
  $('pal').innerHTML = canvas.palette.map((h, i) => `<button role="radio" aria-checked="${i === color}" aria-label="${esc(t('paint.color', i + 1))}" title="${esc(t('paint.colorT', i + 1))}" data-c="${i}" class="${i === color ? 'on' : ''}" style="background:${esc(h)}"></button>`).join('');
}
function setColor(i) { color = i; renderPal(); if (tool !== 'brush') setTool('brush'); }
$('pal').onclick = e => { const b = e.target.closest('button'); if (b) setColor(+b.dataset.c); };
function setTool(t) { tool = t; document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t)); $('stage').classList.toggle('panning', t === 'move'); }
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
document.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { size = +b.dataset.size; document.querySelectorAll('[data-size]').forEach(x => x.classList.toggle('on', x === b)); });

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

// วาด
function cell(e) { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) * W / r.width), Math.floor((e.clientY - r.top) * W / r.height)]; }
let limitWarn = 0;
function change(i, next) {
  const prev = pending.has(i) ? pending.get(i) : undefined;
  if (prev === next) return;
  stroke.push([i, prev]);
  if (next === undefined) pending.delete(i); else pending.set(i, next);
}
function paintAt(x, y, erase) {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = y * W + x;
  if (erase) {
    const pd = pending.get(i);
    if (pd !== undefined && pd >= 0) { change(i, server.get(i)?.p === me.id ? -1 : undefined); return; }
    if (server.get(i)?.p === me.id && pd === undefined) change(i, -1);
    return;
  }
  const cur = colorAt(i), mine = ownerAt(i) === me.id;
  if (cur === color && mine) return;
  const lim = canvas.limit || 10000;
  const adds = !mine || cur === null;
  if (adds && usedCount() >= lim) { if (Date.now() - limitWarn > 3000) { limitWarn = Date.now(); toast(t('paint.quota'), true); } return; }
  // ถ้าเปลี่ยนกลับเป็นสีเดิมของตัวเองบนเซิร์ฟเวอร์ ก็ไม่ต้องส่ง
  const sv = server.get(i);
  change(i, sv && sv.p === me.id && sv.c === color ? undefined : color);
}
function dab(x, y, er) { const o = Math.floor((size - 1) / 2); for (let j = 0; j < size; j++) for (let k = 0; k < size; k++) paintAt(x - o + k, y - o + j, er); }
function line(x0, y0, x1, y1, er) { const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy; for (;;) { dab(x0, y0, er); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } }
let last = null, erasing = false, panning = null, spaceDown = false;
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  if (tool === 'move' || spaceDown || e.button === 1) { const st = $('stage'); panning = { x: e.clientX, y: e.clientY, l: st.scrollLeft, t: st.scrollTop }; cv.setPointerCapture(e.pointerId); return; }
  if (!canvas) return;
  const [x, y] = cell(e);
  if (tool === 'pick') { const c = colorAt(y * W + x); if (c !== null) setColor(c); return; }
  if (needLogin()) return;
  if (me.role !== 'painter' && me.role !== 'admin') { toast(t('paint.notPainter'), true); return; }
  if (canvas.status !== 'open') { toast(t('paint.closed'), true); return; }
  e.preventDefault(); cv.setPointerCapture(e.pointerId);
  erasing = tool === 'erase' || e.button === 2; stroke = []; last = [x, y]; dab(x, y, erasing); draw();
});
cv.addEventListener('pointermove', e => {
  const [x, y] = cell(e);
  if (panning) { const st = $('stage'); st.scrollLeft = panning.l - (e.clientX - panning.x); st.scrollTop = panning.t - (e.clientY - panning.y); return; }
  if (x >= 0 && y >= 0 && x < W && y < W) {
    const o = ownerAt(y * W + x);
    $('hover').textContent = `x ${x}, y ${y}` + (o != null ? ' · ' + t('paint.by') + ' ' + (o === me?.id ? t('paint.you') : (canvas?.painters?.[o] || t('paint.painter'))) : '');
  }
  if (!stroke) return; line(...last, x, y, erasing); last = [x, y]; draw();
});
const up = () => { panning = null; if (!stroke) return; if (stroke.length) { undoS.push(stroke); redoS = []; } stroke = null; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
function apply(st, from, to) {
  const s = from.pop(); if (!s) return;
  const back = [];
  for (let k = s.length - 1; k >= 0; k--) { const [i, v] = s[k]; back.push([i, pending.has(i) ? pending.get(i) : undefined]); if (v === undefined) pending.delete(i); else pending.set(i, v); }
  to.push(back); draw();
}
$('undo').onclick = () => apply(null, undoS, redoS);
$('redo').onclick = () => apply(null, redoS, undoS);
$('clearPending').onclick = () => { if (!pending.size) return; undoS.push([...pending].map(([i, v]) => [i, v])); pending = new Map(); redoS = []; draw(); };
addEventListener('keydown', e => {
  if (!$('v-paint').classList.contains('on') || e.target.matches('input,select,textarea')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? $('redo').click() : $('undo').click(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); $('redo').click(); return; }
  if (e.ctrlKey || e.metaKey) return;
  if (k === ' ') { spaceDown = true; $('stage').classList.add('panning'); e.preventDefault(); }
  else if (k === 'b') setTool('brush'); else if (k === 'e') setTool('erase'); else if (k === 'i') setTool('pick');
  else if (k === 'g') $('gridB').click(); else if (k === '+' || k === '=') zoomBy(1); else if (k === '-') zoomBy(-1);
  else if (/^[1-8]$/.test(k)) setColor(+k - 1);
});
addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; $('stage').classList.toggle('panning', tool === 'move'); } });

// ภาพอ้างอิง
$('ovFile').onchange = e => { const f = e.target.files[0]; if (!f) return; const o = $('ovImg'); o.src = URL.createObjectURL(f); o.style.display = $('ovOn').checked ? 'block' : 'none'; o.style.opacity = $('ovOp').value / 100; };
$('ovOp').oninput = e => $('ovImg').style.opacity = e.target.value / 100;
$('ovOn').onchange = e => { if ($('ovImg').src) $('ovImg').style.display = e.target.checked ? 'block' : 'none'; };
$('mineOnly').onchange = e => { mineOnly = e.target.checked; draw(); };

// บันทึก
$('save').onclick = async () => {
  const set = [], erase = [];
  for (const [i, c] of pending) (c >= 0 ? set : erase).push(c >= 0 ? [i % W, i >> 8, c] : [i % W, i >> 8]);
  $('save').disabled = true; $('save').textContent = t('paint.saving');
  try {
    const r = await api('/canvas/today/pixels', { method: 'POST', body: { set, erase } });
    pending = new Map(); undoS = []; redoS = [];
    await loadCanvas(); toast(t('paint.saved'));
  } catch (e) { toast(e.message, true); stats(); }
};
addEventListener('beforeunload', e => { if (pending.size) { e.preventDefault(); e.returnValue = ''; } });

// นับถอยหลัง + โหลดงานคนอื่นทุก 5 วินาที
setInterval(() => {
  if (!canvas) return;
  const s = Math.max(0, Math.floor((Date.parse(canvas.ends_at) - Date.now()) / 1000));
  const txt = [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
  if ($('cd').dataset.v !== txt) { $('cd').dataset.v = txt; $('cd').innerHTML = [...txt].map(ch => ch === ':' ? '<i>:</i>' : `<b>${ch}</b>`).join(''); }
  if (s === 0 && !document.hidden) loadCanvas();
}, 1000);
setInterval(() => { if ($('v-paint').classList.contains('on') && !document.hidden && !stroke) loadCanvas(); }, 5000);
function showPaint() { loadCanvas().then(applyZoom); }

// ================= ร้านภาพ =================
async function showShop() {
  const L = $('shopL'); L.innerHTML = '<p class="empty">' + t('loading') + '</p>';
  try {
    const list = await api('/canvases');
    if (!list.length) { L.innerHTML = '<p class="empty">' + t('shop.empty') + '</p>'; return; }
    let featured = false;
    L.innerHTML = list.map(c => {
      const onSale = c.status === 'on_sale';
      const feat = onSale && !featured; if (feat) featured = true;
      const who = (c.contributors || []).map(x => esc(x.display_name)).join(', ');
      if (feat) return `<div class="card feature"><img src="${esc(c.preview_url || '')}" alt="DAY ${c.number}">
        <div><span class="tag">DAY ${c.number} · ${esc(t('shop.onSale'))}</span><h4>${esc(themeOf(c))}</h4>
        <div class="meta mute" style="margin:0 0 6px"><span>${t('shop.px', c.pixel_count.toLocaleString())}</span><span>${t('shop.sold', c.sold)}</span></div>
        <div class="mute" style="margin:0 0 18px">${t('shop.by')} ${who || '–'}</div>
        <button class="big" data-buy="${esc(c.day)}">${t('shop.buy', baht(c.price_satang))}</button><div class="mute" style="margin-top:10px" data-end="${esc(c.sale_ends_at)}"></div></div></div>`;
      return `<div class="card"><img src="${esc(c.preview_url || '')}" alt="DAY ${c.number}" loading="lazy">
        <h4>DAY ${c.number} · ${esc(themeOf(c))}</h4>
        <div class="meta mute"><span>${t('shop.px', c.pixel_count.toLocaleString())}</span><span>${t('shop.sold', c.sold)}</span></div>
        <div class="mute" style="margin-bottom:8px">${t('shop.by')} ${who || '–'}</div>
        ${onSale ? `<button class="big" data-buy="${esc(c.day)}">${t('shop.buy', baht(c.price_satang))}</button><div class="mute" data-end="${esc(c.sale_ends_at)}"></div>` : '<div class="mute">' + t('shop.closed') + '</div>'}</div>`;
    }).join('');
  } catch (e) { L.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
setInterval(() => document.querySelectorAll('[data-end]').forEach(el => {
  const s = Math.max(0, Math.floor((Date.parse(el.dataset.end) - Date.now()) / 1000));
  el.textContent = t('shop.endsIn', [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':'));
}), 1000);
let poll;
$('shopL').onclick = async e => {
  const b = e.target.closest('[data-buy]'); if (!b || needLogin()) return;
  b.disabled = true;
  try {
    const o = await api(`/canvases/${b.dataset.buy}/buy`, { method: 'POST' });
    $('qr').src = o.qr_image || ''; $('qr').hidden = !o.qr_image;
    $('payT').textContent = t('pay.scan', baht(o.amount_satang));
    $('paySt').textContent = t('pay.wait'); $('payDl').hidden = true;
    $('payD').showModal();
    clearInterval(poll);
    poll = setInterval(async () => {
      if (!$('payD').open) { clearInterval(poll); return; }
      try {
        const st = await api('/orders/' + o.order_id);
        if (st.status === 'paid') {
          clearInterval(poll); $('qr').hidden = true;
          $('payT').textContent = t('pay.ok');
          $('paySt').textContent = t('pay.got', st.edition_no);
          const lib = await api('/me/library'); const it = lib.find(x => x.id === o.order_id);
          if (it) { $('payDl').href = it.download_url; $('payDl').hidden = false; }
        } else if (st.status !== 'pending') { clearInterval(poll); $('paySt').textContent = t('pay.fail'); }
      } catch {}
    }, 3000);
  } catch (er) { toast(er.message, true); }
  b.disabled = false;
};

// ================= คลังภาพ =================
async function showLibrary() {
  const L = $('libL');
  if (!me) { L.innerHTML = '<p class="empty">' + t('lib.login') + '</p>'; return; }
  try {
    const list = await api('/me/library');
    L.innerHTML = list.length ? list.map(x => `<div class="card"><img src="${esc(x.preview_url)}" alt="DAY ${x.number}" loading="lazy">
      <h4>DAY ${x.number} · ${esc(themeOf(x))}</h4><div class="mute" style="margin-bottom:8px">${t('lib.edition', { a: x.edition_no, b: x.edition_total })}</div>
      <a class="btn big" href="${esc(x.download_url)}">${t('pay.download')}</a></div>`).join('')
      : '<p class="empty">' + t('lib.empty') + ' <a href="#shop" style="color:#fff">' + t('nav.shop') + '</a></p>';
  } catch (e) { L.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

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
$('ppF').onsubmit = async e => { e.preventDefault(); try { const d = await api('/me', { method: 'PATCH', body: { promptpay_id: $('ppIn').value } }); me = d.user; toast(t('earn.ppSaved')); } catch (er) { toast(er.message, true); } };
$('wdF').onsubmit = async e => { e.preventDefault(); try { await api('/me/payouts', { method: 'POST', body: { amount_satang: Math.round(+$('wdIn').value * 100) } }); $('wdIn').value = ''; toast(t('earn.sent')); showEarnings(); } catch (er) { toast(er.message, true); } };

// ================= ผู้ดูแล =================
const roleTx = () => ({ buyer: t('r.buyer'), painter: t('r.painter'), admin: t('r.admin') });
async function showAdmin() {
  if (me?.role !== 'admin') return;
  try {
    const [s, users, pays, today] = await Promise.all([api('/admin/summary'), api('/admin/users'), api('/admin/payouts'), api('/canvas/today')]);
    $('sum').innerHTML = `<div><b>${s.sold}</b><span class="mute">${t('adm.sold')}</span></div><div><b>${baht(s.gross)}</b><span class="mute">${t('adm.gross')}</span></div><div><b>${baht(s.net)}</b><span class="mute">${t('adm.net')}</span></div><div><b>${baht(s.platform)}</b><span class="mute">${t('adm.platform')}</span></div>`;
    $('users').innerHTML = users.map(u => `<li><span>${esc(u.display_name)}<br><span class="mute">${esc(u.email)}</span></span><select data-u="${u.id}">${Object.entries(roleTx()).map(([k, v]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${v}</option>`).join('')}</select></li>`).join('');
    $('pays').innerHTML = pays.length ? pays.map(p => `<li><span>${esc(p.display_name)} · PromptPay ${esc(p.promptpay_id)}<br><span class="mute">${new Date(p.created_at).toLocaleString(L())} · ${stTx(p.status)}</span></span><b>${baht(p.amount_satang)}</b>${p.status === 'requested' ? `<span><button data-p="${p.id}" data-a="paid">${t('adm.paidBtn')}</button> <button data-p="${p.id}" data-a="rejected">${t('adm.reject')}</button></span>` : ''}</li>`).join('') : '<li class="mute">' + t('adm.noReq') + '</li>';
    const tm = new Date(Date.parse(today.day) + 864e5).toISOString().slice(0, 10);
    $('thDay').innerHTML = `<option value="${today.day}">${t('adm.today', today.day)}</option><option value="${tm}">${t('adm.tomorrow', tm)}</option>`;
    fillThemeForm(today);
  } catch (e) { toast(e.message, true); }
}
$('users').onchange = async e => { const s = e.target.closest('[data-u]'); if (!s) return; try { await api('/admin/users/' + s.dataset.u, { method: 'PATCH', body: { role: s.value } }); toast(t('adm.roleOk')); } catch (er) { toast(er.message, true); } };
$('pays').onclick = async e => { const b = e.target.closest('[data-p]'); if (!b) return; try { await api(`/admin/payouts/${b.dataset.p}/${b.dataset.a}`, { method: 'POST' }); toast(t('adm.updated')); showAdmin(); } catch (er) { toast(er.message, true); } };
function fillThemeForm(c) {
  $('thIn').value = c.theme; $('thEnIn').value = c.theme_en || ''; $('prIn').value = c.price_satang / 100;
  $('admPal').innerHTML = c.palette.map(h => `<span style="aspect-ratio:1;background:${esc(h)};border:2px solid var(--line)"></span>`).join('');
}
$('thDay').onchange = async () => { try { fillThemeForm(await api('/admin/canvases/' + $('thDay').value)); } catch (er) { toast(er.message, true); } };
$('reroll').onclick = async () => { try { fillThemeForm(await api('/admin/canvases/' + $('thDay').value + '/reroll', { method: 'POST' })); toast(t('adm.rerollOk')); } catch (er) { toast(er.message, true); } };
$('thF').onsubmit = async e => { e.preventDefault(); try { await api('/admin/canvases/' + $('thDay').value, { method: 'PATCH', body: { theme: $('thIn').value, theme_en: $('thEnIn').value, price_satang: Math.round(+$('prIn').value * 100) } }); toast(t('adm.themeOk')); } catch (er) { toast(er.message, true); } };

// สลับภาษา
document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => I18N.set(b.dataset.lang));
addEventListener('langchange', () => { $('authBtn').textContent = me ? t('auth.logout') + ' (' + me.display_name + ')' : t('auth.login'); if (canvas) { $('themeH').textContent = themeOf(canvas); renderPal(); } route(); });
I18N.apply();

// ---------- เริ่ม ----------
(async () => {
  if (token) { try { setAuth(await api('/me')); } catch { setAuth(null); } }
  route();
  if (!canvas) loadCanvas(); // ให้สีของวันมีผลทุกหน้า
})();
})();
