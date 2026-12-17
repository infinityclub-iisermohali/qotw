import {
  auth, db, makeProvider, signInWithPopup, signOut, onAuthStateChanged,
  collection, doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, query, where, onSnapshot,
  serverTimestamp, Timestamp, increment, writeBatch,
} from './firebase.js';
import {
  computePoints, toMs, fmtDate, fmtCountdown, starsEl, h, renderMath, statementBlock,
  compressImage, toast, openModal,
} from './common.js';

const root = document.getElementById('root');
const S = { user: null, tab: 'problems', problems: [], priv: {}, unsubs: [], g: { pid: '', subs: [], unsub: null, filter: 'pending', q: '', cache: new Map() } };
const DAY = 864e5;
const winOf = (p) => p.windowMs || (toMs(p.closesAt) - toMs(p.openedAt));

// ------------------------------------------------------------------ auth gate
onAuthStateChanged(auth, async (user) => {
  S.unsubs.forEach((u) => u()); S.unsubs = [];
  if (!user) { renderLogin(); return; }
  let ok = false;
  try { ok = (await getDoc(doc(db, 'admins', user.email.toLowerCase()))).exists(); } catch { ok = false; }
  if (!ok) { await signOut(auth); renderLogin('This account does not have access.'); return; }
  S.user = user;
  startShell();
});

function renderLogin(msg) {
  root.replaceChildren(h('div', { class: 'admin-login' }, h('div', { class: 'box' },
    h('h2', {}, 'Console'),
    h('p', { class: 'muted' }, 'Authorised accounts only.'),
    h('button', {
      class: 'btn primary big', onclick: async () => {
        try { await signInWithPopup(auth, makeProvider(null)); } catch (e) { if (e.code !== 'auth/popup-closed-by-user') toast(e.message, 'bad'); }
      },
    }, 'Sign in with Google'),
    h('p', { style: 'color:var(--bad);min-height:1.4em;margin-top:14px' }, msg || ''))));
}

// ------------------------------------------------------------------ shell
function startShell() {
  S.unsubs.push(
    onSnapshot(collection(db, 'problems'), (s) => {
      S.problems = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.week || 0) - (a.week || 0));
      if (S.tab === 'problems') renderProblems();
      if (S.tab === 'grading') refreshGradingSelect();
    }, console.error),
    onSnapshot(collection(db, 'problem_private'), (s) => { S.priv = Object.fromEntries(s.docs.map((d) => [d.id, d.data()])); }, console.error),
  );
  const tabs = h('div', { class: 'tabs' }, [['problems', 'Problems'], ['grading', 'Grading'], ['announce', 'Announcement']].map(([k, label]) =>
    h('button', { class: S.tab === k ? 'active' : '', dataset: { tab: k }, onclick: () => setTab(k) }, label)));
  root.replaceChildren(h('div', { class: 'admin-wrap' },
    h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:18px' },
      h('h1', { style: 'margin:0' }, 'QOTW console'),
      h('div', { class: 'row' }, h('span', { class: 'muted' }, S.user.email), h('button', { class: 'btn small', onclick: () => signOut(auth) }, 'Sign out'))),
    tabs, h('div', { id: 'panel' })));
  setTab(S.tab);
}

function setTab(k) {
  S.tab = k;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === k));
  ({ problems: renderProblems, grading: renderGrading, announce: renderAnnounce })[k]();
}
const panel = () => document.getElementById('panel');

// ------------------------------------------------------------------ problems tab
function renderProblems() {
  const nextWeek = (S.problems.reduce((m, p) => Math.max(m, p.week || 0), 0)) + 1;
  panel().replaceChildren(
    h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:14px' },
      h('h3', { style: 'margin:0' }, 'All problems'),
      h('button', { class: 'btn primary', onclick: () => editProblem(null, nextWeek) }, '+ New problem')),
    S.problems.length ? h('div', { class: 'card', style: 'padding:8px 12px;overflow-x:auto' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Wk', 'Title', 'Difficulty', 'Status', 'Solves', 'Closes', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, S.problems.map(problemRow)))) : h('div', { class: 'card empty' }, 'No problems yet. Create the first one.'));
}

function problemRow(p) {
  const acts = [h('button', { class: 'btn small', onclick: () => editProblem(p) }, 'Edit')];
  if (p.status === 'draft') {
    acts.push(h('button', { class: 'btn small good', onclick: () => goLive(p) }, 'Go live'));
    acts.push(h('button', { class: 'btn small danger', onclick: () => delProblem(p) }, 'Delete'));
  } else if (p.status === 'live') {
    acts.push(h('button', { class: 'btn small', onclick: () => extend(p) }, '+24h'));
    acts.push(h('button', { class: 'btn small primary', onclick: () => closeAndReveal(p) }, 'Close & reveal'));
  } else {
    acts.push(h('button', { class: 'btn small', onclick: () => closeAndReveal(p) }, 'Solution'));
  }
  return h('tr', {},
    h('td', { class: 'mono' }, p.week), h('td', {}, p.title || '(untitled)'), h('td', {}, starsEl(p.stars)),
    h('td', {}, h('span', { class: 'status ' + p.status }, p.status)),
    h('td', { class: 'mono' }, p.solveCount || 0),
    h('td', { class: 'muted' }, p.status === 'live' ? h('span', { class: 'mono' }, fmtCountdown(toMs(p.closesAt) - Date.now())) : (p.closedAt ? fmtDate(toMs(p.closedAt)) : '—')),
    h('td', {}, h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, acts)));
}

async function delProblem(p) {
  if (!confirm(`Delete draft "${p.title || p.week}"?`)) return;
  try { await deleteDoc(doc(db, 'problems', p.id)); await deleteDoc(doc(db, 'problem_private', p.id)); toast('Deleted', 'good'); }
  catch (e) { toast(e.message, 'bad'); }
}

function goLive(p) {
  const days = h('input', { type: 'number', min: 0.01, step: 0.5, value: 7 });
  const close = openModal(h('div', {},
    h('h3', {}, `Publish week ${p.week}`),
    h('p', { class: 'muted' }, 'Members see it immediately and the timer starts now.'),
    h('label', {}, 'Open for (days)'), days,
    h('div', { class: 'row', style: 'margin-top:16px' }, h('button', {
      class: 'btn primary', onclick: async () => {
        const d = Number(days.value); if (!(d > 0)) return;
        const now = Date.now();
        try {
          await updateDoc(doc(db, 'problems', p.id), { status: 'live', openedAt: Timestamp.fromMillis(now), closesAt: Timestamp.fromMillis(now + d * DAY), windowMs: d * DAY });
          close(); toast('Live!', 'good');
        } catch (e) { toast(e.message, 'bad'); }
      },
    }, 'Go live'))));
}

async function extend(p) {
  try { await updateDoc(doc(db, 'problems', p.id), { closesAt: Timestamp.fromMillis(toMs(p.closesAt) + DAY) }); toast('Extended by 24h', 'good'); }
  catch (e) { toast(e.message, 'bad'); }
}

function closeAndReveal(p) {
  const priv = S.priv[p.id] || {};
  const final = h('input', { type: 'text', value: p.finalAnswer || '', placeholder: 'Official final answer' });
  const sol = h('textarea', { rows: 10, value: p.solution || '', placeholder: 'Full solution (LaTeX with $…$ works)' });
  const src = h('input', { type: 'text', value: p.source || priv.source || '', placeholder: 'e.g. Adapted from AoPS / Codeforces 1234C' });
  const prev = h('div', { class: 'preview' });
  let t; const upd = () => { clearTimeout(t); t = setTimeout(() => { prev.replaceChildren(h('div', { class: 'sol', style: 'margin:0' }, sol.value)); renderMath(prev); }, 250); };
  sol.addEventListener('input', upd); upd();
  const live = p.status === 'live';
  const close = openModal(h('div', {},
    h('h3', {}, live ? `Close week ${p.week} and reveal` : `Solution for week ${p.week}`),
    live ? h('p', { class: 'muted' }, 'Submissions stop and the question moves to the archive. Grading stays open afterwards.') : null,
    h('label', {}, 'Final answer'), final,
    h('label', {}, 'Solution'), sol,
    h('label', {}, 'Preview'), prev,
    h('label', {}, 'Source / credit (shown publicly once closed)'), src,
    h('div', { class: 'row', style: 'margin-top:16px' }, h('button', {
      class: 'btn primary', onclick: async () => {
        const data = { status: 'closed', finalAnswer: final.value.trim(), solution: sol.value.trim(), source: src.value.trim() };
        if (live) data.closedAt = serverTimestamp();
        try { await updateDoc(doc(db, 'problems', p.id), data); close(); toast('Saved', 'good'); } catch (e) { toast(e.message, 'bad'); }
      },
    }, live ? 'Close & publish' : 'Save'))), { wide: true });
}

// ---------- problem editor
function editProblem(p, nextWeek) {
  const isNew = !p;
  p = p || { week: nextWeek, stars: 2, answerType: 'integer', tags: [], statement: '', imageData: '', title: '' };
  const priv = S.priv[p.id] || {};
  let imageData = p.imageData || '';

  const title = h('input', { type: 'text', value: p.title || '', placeholder: 'Optional title (avoid giving hints)' });
  const week = h('input', { type: 'number', min: 1, value: p.week });
  const stars = h('select', {}, [1, 2, 3, 4].map((n) => h('option', { value: n }, '★'.repeat(n) + ' (' + n + ')')));
  stars.value = p.stars;
  const type = h('select', {}, h('option', { value: 'integer' }, 'Numerical answer'), h('option', { value: 'subjective' }, 'Proof / free-form'));
  type.value = p.answerType || 'integer';
  const tags = h('input', { type: 'text', value: (p.tags || []).join(', '), placeholder: 'number theory, combinatorics' });
  const stmt = h('textarea', { rows: 12, value: p.statement || '', placeholder: 'Type the problem. LaTeX in $…$ or $$…$$. You can also paste a screenshot here.' });
  const file = h('input', { type: 'file', accept: 'image/*' });
  const imgBox = h('div');
  const source = h('input', { type: 'text', value: priv.source || p.source || '', placeholder: 'Where it came from (revealed only when the problem is closed)' });
  const notes = h('textarea', { rows: 3, value: priv.notes || '', placeholder: 'Your own answer / grading notes. Never shown to members.' });
  const prev = h('div', { class: 'preview' });

  const drawImg = () => {
    imgBox.replaceChildren(imageData ? h('div', {}, h('img', { class: 'img-prev', src: imageData, alt: '' }),
      h('button', { class: 'btn small danger', style: 'margin-top:8px', onclick: () => { imageData = ''; drawImg(); upd(); } }, 'Remove image')) : null);
  };
  const setImage = async (f) => {
    try { imageData = await compressImage(f); drawImg(); upd(); } catch (e) { toast(e.message, 'bad'); }
  };
  file.addEventListener('change', () => file.files[0] && setImage(file.files[0]));
  stmt.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); setImage(item.getAsFile()); }
  });
  let t;
  function upd() {
    clearTimeout(t);
    t = setTimeout(() => {
      prev.replaceChildren(h('h3', {}, title.value || `Week ${week.value}`), h('div', { style: 'margin-bottom:6px' }, starsEl(+stars.value)),
        statementBlock({ statement: stmt.value, imageData }));
    }, 250);
  }
  [title, week, stars, stmt].forEach((el) => el.addEventListener('input', upd));
  drawImg(); upd();

  const save = async () => {
    if (!stmt.value.trim() && !imageData) { toast('Add a statement or an image', 'bad'); return; }
    const data = {
      title: title.value.trim(), week: Number(week.value) || 1, stars: Number(stars.value), answerType: type.value,
      tags: tags.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 6), statement: stmt.value.trim(), imageData,
    };
    try {
      let id = p.id;
      if (isNew) {
        const r = await addDoc(collection(db, 'problems'), { ...data, status: 'draft', solveCount: 0, createdAt: serverTimestamp() });
        id = r.id;
      } else { await updateDoc(doc(db, 'problems', id), data); }
      await setDoc(doc(db, 'problem_private', id), { source: source.value.trim(), notes: notes.value.trim() }, { merge: true });
      close(); toast(isNew ? 'Saved as draft' : 'Saved', 'good');
    } catch (e) { console.error(e); toast(e.code || e.message, 'bad'); }
  };

  const close = openModal(h('div', {},
    h('h3', {}, isNew ? 'New problem' : `Edit week ${p.week}`),
    !isNew && p.status !== 'draft' ? h('p', { class: 'muted' }, 'This problem is already visible to members. Edits go live immediately (fine for typo fixes).') : null,
    h('div', { class: 'two' },
      h('div', {},
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', {}, 'Title'), title), h('div', { style: 'width:90px' }, h('label', {}, 'Week'), week)),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', {}, 'Difficulty'), stars), h('div', { class: 'grow' }, h('label', {}, 'Answer type'), type)),
        h('label', {}, 'Tags (comma separated)'), tags,
        h('label', {}, 'Statement (LaTeX)'), stmt,
        h('label', {}, 'Or upload / paste an image'), file, imgBox,
        h('label', {}, 'Source (admin only until closed)'), source,
        h('label', {}, 'Private notes'), notes),
      h('div', {}, h('label', {}, 'Live preview'), prev)),
    h('div', { class: 'row', style: 'margin-top:18px' }, h('button', { class: 'btn primary', onclick: save }, isNew ? 'Save draft' : 'Save changes'))), { wide: true });
}

// ------------------------------------------------------------------ grading tab
function renderGrading() {
  const sel = h('select', { id: 'g-pid' });
  const filt = h('select', {}, h('option', { value: 'pending' }, 'Needs grading'), h('option', { value: 'all' }, 'All submissions'));
  filt.value = S.g.filter;
  const q = h('input', { type: 'text', placeholder: 'Filter by name, email or answer', value: S.g.q });
  sel.addEventListener('change', () => loadSubs(sel.value));
  filt.addEventListener('change', () => { S.g.filter = filt.value; drawSubs(); });
  q.addEventListener('input', () => { S.g.q = q.value; drawSubs(); });
  panel().replaceChildren(
    h('div', { class: 'row', style: 'margin-bottom:14px' },
      h('div', { class: 'grow' }, sel), h('div', { style: 'width:200px' }, filt), h('div', { class: 'grow' }, q)),
    h('div', { id: 'g-head' }), h('div', { id: 'g-dist' }), h('div', { id: 'g-list' }));
  refreshGradingSelect();
}

function refreshGradingSelect() {
  const sel = document.getElementById('g-pid'); if (!sel) return;
  const list = S.problems.filter((p) => p.status !== 'draft');
  sel.replaceChildren(h('option', { value: '' }, 'Select a problem…'),
    list.map((p) => h('option', { value: p.id }, `Week ${p.week} · ${p.title || '(untitled)'} · ${p.status}`)));
  if (!S.g.pid && list.length) S.g.pid = (list.find((p) => p.status === 'live') || list[0]).id;
  sel.value = S.g.pid;
  if (S.g.pid && !S.g.unsub) loadSubs(S.g.pid); else drawSubs();
}

function loadSubs(pid) {
  if (S.g.unsub) { S.g.unsub(); S.g.unsub = null; }
  S.g.pid = pid; S.g.subs = []; S.g.cache = new Map();
  if (!pid) { drawSubs(); return; }
  S.g.unsub = onSnapshot(query(collection(db, 'submissions'), where('pid', '==', pid)), (s) => {
    S.g.subs = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toMs(a.submittedAt) - toMs(b.submittedAt));
    drawSubs();
  }, (e) => toast(e.message, 'bad'));
  S.unsubs.push(() => S.g.unsub && S.g.unsub());
}

const norm = (a) => String(a || '').trim().toLowerCase().replace(/\s+/g, '');

function drawSubs() {
  const list = document.getElementById('g-list'); if (!list) return;
  const p = S.problems.find((x) => x.id === S.g.pid);
  const head = document.getElementById('g-head'), dist = document.getElementById('g-dist');
  if (!p) { head.replaceChildren(); dist.replaceChildren(); list.replaceChildren(h('div', { class: 'card empty' }, 'Pick a problem to grade.')); return; }

  const priv = S.priv[p.id] || {};
  const subs = S.g.subs;
  const pending = subs.filter((s) => s.status === 'pending').length;
  head.replaceChildren(h('div', { class: 'card' },
    h('div', { class: 'row' }, starsEl(p.stars), h('b', {}, p.title || `Week ${p.week}`), h('span', { class: 'chip' }, `${subs.length} submissions`), h('span', { class: 'chip gold' }, `${pending} pending`)),
    priv.notes ? h('p', { class: 'muted', style: 'white-space:pre-wrap;margin:10px 0 0' }, 'Your notes: ' + priv.notes) : null));

  // answer distribution + bulk actions (numerical problems)
  if (p.answerType === 'integer' && subs.length) {
    const groups = new Map();
    subs.forEach((s) => { const k = norm(s.answer); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
    const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
    dist.replaceChildren(h('div', { class: 'muted', style: 'font-size:.8rem' }, 'Answer groups. Grade everyone who gave the same answer at once.'),
      h('div', { class: 'chips' }, sorted.map(([k, arr]) => h('div', { class: 'dist' },
        h('code', {}, arr[0].answer.trim().slice(0, 40)), h('span', { class: 'muted' }, `× ${arr.length}`),
        h('button', { class: 'btn small good', onclick: () => bulk(p, arr, 100) }, '✓ all'),
        h('button', { class: 'btn small danger', onclick: () => bulk(p, arr, 0) }, '✗ all')))));
  } else dist.replaceChildren();

  const needle = S.g.q.trim().toLowerCase();
  const shown = subs.filter((s) => (S.g.filter === 'all' || s.status === 'pending')
    && (!needle || (s.name + ' ' + s.email + ' ' + s.answer).toLowerCase().includes(needle)));
  const els = shown.map((s) => {
    const sig = [s.status, s.awardedPoints, s.answer, s.explanation, toMs(s.submittedAt), s.feedback, p.openedAt && toMs(p.openedAt)].join('|');
    const c = S.g.cache.get(s.id);
    if (c && c.sig === sig) return c.el;
    const el = gradeCard(p, s); S.g.cache.set(s.id, { sig, el }); return el;
  });
  list.replaceChildren(...(els.length ? els : [h('div', { class: 'card empty' }, 'Nothing to show.')]));
}

function gradeCard(p, s) {
  const bonus = h('input', { type: 'number', class: 'mini', value: s.bonus || 0, title: 'Bonus points' });
  const fb = h('input', { type: 'text', class: 'fb', placeholder: 'Feedback shown to the student (optional)', value: s.feedback || '' });
  const proj = h('span', { class: 'muted mono', style: 'font-size:.8rem' });
  const elapsed = toMs(s.submittedAt) - toMs(p.openedAt);
  const pts = (pct) => computePoints({ stars: p.stars, elapsedMs: elapsed, windowMs: winOf(p), creditPct: pct, bonus: Number(bonus.value) || 0 });
  const upd = () => { proj.textContent = `full = ${pts(100)} pts`; };
  bonus.addEventListener('input', upd); upd();
  const go = (pct, extra = {}) => gradeSubs(p, [{ sub: s, creditPct: pct, bonus: Number(bonus.value) || 0, feedback: fb.value.trim(), ...extra }]);
  const ex = h('div', { class: 'expl' }, s.explanation || '');
  renderMath(ex);
  const pctInto = winOf(p) ? Math.round((elapsed / winOf(p)) * 100) : 0;
  return h('div', { class: 'gcard ' + s.status },
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('div', {}, h('b', {}, s.name), h('span', { class: 'muted' }, ` · ${s.email}`)),
      h('div', { class: 'row' }, h('span', { class: 'muted', style: 'font-size:.8rem' }, `${fmtDate(toMs(s.submittedAt))} · ${pctInto}% into window`),
        h('span', { class: 'status ' + s.status }, s.status === 'pending' ? 'pending' : `${s.status} · ${s.awardedPoints} pts`))),
    h('div', {}, h('span', { class: 'ans' }, s.answer)),
    s.explanation ? ex : null,
    h('div', { class: 'ctl' },
      h('button', { class: 'btn small good', onclick: () => go(100) }, '✓ 100%'),
      [75, 50, 25].map((n) => h('button', { class: 'btn small', onclick: () => go(n) }, n + '%')),
      h('button', { class: 'btn small danger', onclick: () => go(0) }, '✗'),
      h('button', { class: 'btn small ghost', title: 'Undo grading, back to pending', onclick: () => go(0, { reset: true }) }, '↺'),
      h('span', { class: 'lbl', style: 'margin:0 0 0 8px' }, 'bonus'), bonus, fb, proj));
}

function bulk(p, subs, pct) {
  if (!confirm(`Mark ${subs.length} submission(s) as ${pct ? 'CORRECT' : 'INCORRECT'}?`)) return;
  gradeSubs(p, subs.map((sub) => ({ sub, creditPct: pct, bonus: 0, feedback: '' })));
}

async function gradeSubs(p, items) {
  const pRef = doc(db, 'problems', p.id);
  try {
    for (let i = 0; i < items.length; i += 150) {
      const batch = writeBatch(db); let dSolve = 0;
      for (const it of items.slice(i, i + 150)) {
        const s = it.sub; const pct = it.reset ? 0 : it.creditPct;
        const status = it.reset ? 'pending' : pct >= 100 ? 'correct' : pct > 0 ? 'partial' : 'incorrect';
        const bonus = it.reset ? 0 : (it.bonus || 0);
        const newPts = it.reset ? 0 : computePoints({ stars: p.stars, elapsedMs: toMs(s.submittedAt) - toMs(p.openedAt), windowMs: winOf(p), creditPct: pct, bonus });
        const wasSolver = s.status === 'correct' || s.status === 'partial';
        const isSolver = status === 'correct' || status === 'partial';
        const dp = newPts - (s.awardedPoints || 0); const ds = (isSolver ? 1 : 0) - (wasSolver ? 1 : 0);
        batch.update(doc(db, 'submissions', s.id), { status, creditPct: pct, bonus, awardedPoints: newPts, feedback: it.feedback || '', gradedAt: serverTimestamp() });
        if (dp || ds) batch.update(doc(db, 'users', s.uid), { points: increment(dp), solved: increment(ds) });
        dSolve += ds;
      }
      if (dSolve) batch.update(pRef, { solveCount: increment(dSolve) });
      await batch.commit();
    }
    toast(items.length > 1 ? `Graded ${items.length} submissions` : 'Graded', 'good');
  } catch (e) { console.error(e); toast('Grading failed: ' + (e.code || e.message), 'bad'); }
}

// ------------------------------------------------------------------ announcement tab
async function renderAnnounce() {
  const text = h('textarea', { rows: 3, placeholder: 'e.g. Week 5 drops Monday 8 pm. Solutions to Week 4 are up in the archive.' });
  const active = h('input', { type: 'checkbox', id: 'ann-active' });
  try {
    const d = await getDoc(doc(db, 'config', 'announcement'));
    if (d.exists()) { text.value = d.data().text || ''; active.checked = !!d.data().active; }
  } catch { /* empty */ }
  panel().replaceChildren(h('div', { class: 'card' },
    h('h3', {}, 'Site-wide banner'),
    h('p', { class: 'muted' }, 'Shown at the top of every page of the member portal.'),
    text,
    h('div', { class: 'row', style: 'margin-top:12px' },
      h('label', { style: 'margin:0;display:flex;gap:8px;align-items:center', for: 'ann-active' }, active, 'Show banner'),
      h('button', {
        class: 'btn primary', onclick: async () => {
          try { await setDoc(doc(db, 'config', 'announcement'), { text: text.value.trim(), active: active.checked, updatedAt: serverTimestamp() }); toast('Saved', 'good'); }
          catch (e) { toast(e.message, 'bad'); }
        },
      }, 'Save'))));
}
