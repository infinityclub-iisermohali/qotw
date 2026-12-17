// Shared helpers used by both the member portal and the admin portal.

// ------------------------------------------------------------------
//  SCORING  (tune these numbers; everything else reads from here)
//  points = round( BASE[stars] * timeFactor * credit ) + bonus
//  timeFactor decays smoothly from 1.0 (the moment it opens) to FLOOR (at the deadline)
// ------------------------------------------------------------------
export const BASE = { 1: 100, 2: 200, 3: 350, 4: 500 };
export const FLOOR = 0.5;

export function timeFactor(elapsedMs, windowMs) {
  if (!windowMs || windowMs <= 0) return 1;
  const x = Math.min(1, Math.max(0, elapsedMs / windowMs));
  return FLOOR + (1 - FLOOR) * Math.pow(1 - x, 2);
}

export function computePoints({ stars, elapsedMs, windowMs, creditPct = 100, bonus = 0 }) {
  if (!(creditPct > 0)) return 0;
  const base = BASE[stars] || BASE[1];
  const core = Math.round(base * timeFactor(elapsedMs, windowMs) * (creditPct / 100));
  return core + (Number(bonus) || 0);
}

// ------------------------------------------------------------------
//  small utilities
// ------------------------------------------------------------------
export const toMs = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : (typeof ts === 'number' ? ts : 0));
const pad = (n) => String(n).padStart(2, '0');

export function fmtCountdown(ms) {
  if (ms <= 0) return 'Closed';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hh = Math.floor((s % 86400) / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${d > 0 ? d + 'd ' : ''}${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function fmtDate(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function starsEl(n) {
  n = Math.max(0, Math.min(4, Number(n) || 0));
  return h('span', { class: 'stars', title: `${n} of 4 stars` }, '★'.repeat(n), h('span', { class: 'off' }, '★'.repeat(4 - n)));
}

// tiny DOM builder: never uses innerHTML for user content
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && k !== 'list') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// ------------------------------------------------------------------
//  LaTeX (KaTeX auto-render). Text is inserted as plain text, then typeset.
// ------------------------------------------------------------------
export async function renderMath(el) {
  for (let i = 0; i < 60 && !window.renderMathInElement; i++) await new Promise((r) => setTimeout(r, 100));
  if (!window.renderMathInElement) return;
  window.renderMathInElement(el, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false },
      { left: '$', right: '$', display: false },
    ],
    throwOnError: false,
  });
}

export function statementBlock(p) {
  const wrap = h('div', { class: 'statement-wrap' });
  if (p.statement) wrap.append(h('div', { class: 'statement' }, p.statement));
  if (p.imageData && String(p.imageData).startsWith('data:image/')) {
    wrap.append(h('img', { class: 'problem-img', src: p.imageData, alt: 'Problem statement' }));
  }
  renderMath(wrap);
  return wrap;
}

// Shrinks an uploaded/pasted image so it fits comfortably inside a Firestore document (<1 MiB).
export async function compressImage(file, maxW = 1600) {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, maxW / bmp.width);
  for (let attempt = 0; attempt < 5; attempt++) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    let q = 0.9;
    let url = c.toDataURL('image/jpeg', q);
    while (url.length > 700000 && q > 0.45) { q -= 0.1; url = c.toDataURL('image/jpeg', q); }
    if (url.length <= 800000) return url;
    scale *= 0.75;
  }
  throw new Error('Image is too large even after compression');
}

// ------------------------------------------------------------------
//  UI bits: toast, modal, confetti
// ------------------------------------------------------------------
export function toast(msg, kind = '') {
  const root = document.getElementById('toasts');
  if (!root) return;
  const t = h('div', { class: 'toast ' + kind }, msg);
  root.append(t);
  setTimeout(() => t.classList.add('out'), 3600);
  setTimeout(() => t.remove(), 4100);
}

export function openModal(content, { wide = false } = {}) {
  const root = document.getElementById('modal-root');
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() { back.remove(); document.removeEventListener('keydown', onKey); }
  const box = h('div', { class: 'modal' + (wide ? ' wide' : '') },
    h('button', { class: 'modal-x', 'aria-label': 'Close', onclick: close }, '✕'), content);
  const back = h('div', { class: 'modal-back' }, box);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  root.append(back);
  return close;
}

export function confetti() {
  const c = document.createElement('canvas');
  c.className = 'confetti';
  c.width = innerWidth; c.height = innerHeight;
  document.body.append(c);
  const ctx = c.getContext('2d');
  const colors = ['#f4c25b', '#ff9f43', '#8b7cff', '#4ade80', '#60a5fa', '#fb7185'];
  const ps = Array.from({ length: 140 }, () => ({
    x: c.width / 2 + (Math.random() - 0.5) * 200, y: c.height * 0.35,
    vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 14 - 4,
    s: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
    col: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  (function frame(t) {
    const age = t - t0;
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(0, 1 - age / 2800);
      ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
      ctx.restore();
    }
    if (age < 2800) requestAnimationFrame(frame); else c.remove();
  })(t0);
}
