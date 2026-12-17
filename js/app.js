import {
  auth, db, makeProvider, ALLOWED_DOMAIN, signInWithPopup, signOut, onAuthStateChanged,
  collection, doc, getDoc, setDoc, updateDoc, query, where, orderBy, limit, onSnapshot, serverTimestamp,
} from './firebase.js';
import {
  BASE, FLOOR, timeFactor, computePoints, toMs, fmtCountdown, fmtDate, starsEl, h,
  renderMath, statementBlock, toast, openModal, confetti,
} from './common.js';

const $ = (s) => document.querySelector(s);
const NAV = ['current', 'leaderboard', 'archive', 'about'];
const state = {
  user: null, me: null, problems: [], subs: new Map(), board: [], view: 'current',
  filter: { stars: 0, q: '' }, drafts: {}, unsubs: [],
};

// ------------------------------------------------------------------ auth
const provider = makeProvider(ALLOWED_DOMAIN);

$('#login').addEventListener('click', async () => {
  $('#gate-err').textContent = '';
  try { await signInWithPopup(auth, provider); }
  catch (e) { if (e.code !== 'auth/popup-closed-by-user') $('#gate-err').textContent = e.message; }
});

onAuthStateChanged(auth, async (user) => {
  teardown();
  if (!user) { $('#gate').hidden = false; $('#app').hidden = true; return; }
  const mail = (user.email || '').toLowerCase();
  if (!mail.endsWith('@' + ALLOWED_DOMAIN)) {
    await signOut(auth);
    $('#gate-err').textContent = `Please use your @${ALLOWED_DOMAIN} account.`;
    return;
  }
  state.user = user;
  try { await ensureUserDoc(user); } catch (e) { console.error(e); $('#gate-err').textContent = 'Could not set up your profile: ' + (e.code || e.message); await signOut(auth); return; }
  $('#gate').hidden = true; $('#app').hidden = false;
  subscribe();
  route();
});

async function ensureUserDoc(user) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    const name = (user.displayName || user.email.split('@')[0]).slice(0, 40);
    await setDoc(ref, { name, photo: user.photoURL || '', points: 0, solved: 0, joinedAt: serverTimestamp() });
  }
}

function teardown() { state.unsubs.forEach((u) => u()); state.unsubs = []; state.problems = []; state.subs = new Map(); state.board = []; state.me = null; }

function subscribe() {
  const uid = state.user.uid;
  state.unsubs.push(
    onSnapshot(doc(db, 'config', 'announcement'), (s) => {
      const d = s.exists() ? s.data() : null;
      const b = $('#banner');
      b.hidden = !(d && d.active && d.text);
      b.textContent = d?.text || '';
    }, console.error),
    onSnapshot(query(collection(db, 'problems'), where('status', 'in', ['live', 'closed'])), (s) => {
      state.problems = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.week || 0) - (a.week || 0));
      renderView();
    }, console.error),
    onSnapshot(query(collection(db, 'submissions'), where('uid', '==', uid)), (s) => {
      s.docChanges().forEach((ch) => {
        if (ch.type !== 'modified') return;
        const d = ch.doc.data(); const prev = state.subs.get(d.pid);
        if (prev && prev.status === 'pending' && (d.status === 'correct' || d.status === 'partial')) {
          confetti(); toast(`+${d.awardedPoints} points!`, 'good');
        }
      });
      state.subs = new Map(s.docs.map((d) => [d.data().pid, { id: d.id, ...d.data() }]));
      renderView();
    }, console.error),
    onSnapshot(query(collection(db, 'users'), orderBy('points', 'desc'), limit(100)), (s) => {
      state.board = s.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.points - a.points) || (b.solved - a.solved) || a.name.localeCompare(b.name));
      renderChip();
      if (state.view === 'leaderboard') renderBoard();
    }, console.error),
    onSnapshot(doc(db, 'users', uid), (s) => { state.me = s.exists() ? { id: s.id, ...s.data() } : null; renderChip(); if (state.view === 'leaderboard') renderBoard(); }, console.error),
  );
}

// ------------------------------------------------------------------ header chip + routing
function myRank() {
  const me = state.me; if (!me) return null;
  const higher = state.board.filter((u) => u.points > me.points).length;
  if (state.board.length >= 100 && !state.board.some((u) => u.id === me.id) && higher >= 100) return '100+';
  return higher + 1;
}

function avatar(u) {
  if (u.photo) return h('img', { class: 'avatar', src: u.photo, alt: '', referrerPolicy: 'no-referrer' });
  return h('span', { class: 'avatar' }, (u.name || '?').trim()[0]?.toUpperCase() || '?');
}

function renderChip() {
  const chip = $('#chip'); if (!chip) return;
  const me = state.me || { name: state.user?.displayName || '', points: 0, photo: state.user?.photoURL || '' };
  chip.replaceChildren(
    h('span', { class: 'nm' }, me.name),
    h('span', { class: 'pts', title: 'Your rank and points' }, state.me ? `#${myRank()} · ${me.points}` : '…'),
    h('button', { class: 'btn small ghost', title: 'Edit display name', onclick: editName }, '✎'),
    h('button', { class: 'btn small ghost', onclick: () => signOut(auth) }, 'Sign out'),
  );
}

function editName() {
  const input = h('input', { type: 'text', maxLength: 40, value: state.me?.name || '' });
  const close = openModal(h('div', {},
    h('h3', {}, 'Display name'),
    h('p', { class: 'muted' }, 'This is what appears on the leaderboard. Pick any handle you like.'),
    input,
    h('div', { class: 'row', style: 'margin-top:16px' },
      h('button', {
        class: 'btn primary', onclick: async () => {
          const name = input.value.trim().slice(0, 40);
          if (!name) return;
          try { await updateDoc(doc(db, 'users', state.user.uid), { name }); close(); toast('Name updated', 'good'); }
          catch (e) { toast('Could not update: ' + (e.code || e.message), 'bad'); }
        },
      }, 'Save'))));
}

window.addEventListener('hashchange', route);
function route() {
  const v = (location.hash || '#current').slice(1);
  state.view = NAV.includes(v) ? v : 'current';
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('active', a.dataset.v === state.view));
  renderView();
  window.scrollTo(0, 0);
}

function renderView() {
  if (!state.user) return;
  ({ current: renderCurrent, leaderboard: renderBoard, archive: renderArchive, about: renderAbout })[state.view]();
}

// ------------------------------------------------------------------ current problem(s)
function renderCurrent() {
  const root = $('#view');
  const ae = document.activeElement;
  const focusKey = ae?.dataset?.draft; const s0 = ae?.selectionStart, s1 = ae?.selectionEnd;
  root.querySelectorAll('[data-draft]').forEach((el) => { state.drafts[el.dataset.draft] = el.value; });

  const live = state.problems.filter((p) => p.status === 'live');
  const nodes = [h('h1', {}, 'This week')];
  if (!live.length) {
    const last = state.problems.find((p) => p.status === 'closed');
    nodes.push(h('div', { class: 'card empty' },
      h('div', { class: 'inf' }, '∞'),
      h('h3', {}, 'No question is live right now'),
      h('p', {}, 'The next one drops soon. Meanwhile, the archive has plenty to chew on.'),
      h('div', { class: 'row', style: 'justify-content:center' },
        h('a', { class: 'btn', href: '#archive' }, 'Browse archive'),
        last ? h('button', { class: 'btn ghost', onclick: () => openProblem(last) }, `Revisit Week ${last.week}`) : null)));
  } else {
    live.forEach((p) => nodes.push(liveCard(p)));
  }
  root.replaceChildren(...nodes);
  tick();
  if (focusKey) {
    const el = root.querySelector(`[data-draft="${focusKey}"]`);
    if (el) { el.focus(); try { el.setSelectionRange(s0, s1); } catch { /* not a text control */ } }
  }
}

function liveCard(p) {
  const sub = state.subs.get(p.id);
  const closes = toMs(p.closesAt), opened = toMs(p.openedAt);
  const win = p.windowMs || (closes - opened);
  return h('article', { class: 'card problem' },
    h('div', { class: 'meta' },
      h('span', { class: 'chip gold' }, `Week ${p.week}`),
      starsEl(p.stars),
      h('span', { class: 'chip ghost' }, p.answerType === 'integer' ? 'Numerical answer' : 'Proof / free-form'),
      (p.tags || []).map((t) => h('span', { class: 'chip ghost' }, t))),
    h('h2', {}, p.title || `Question of the Week ${p.week}`),
    h('div', { class: 'timer-row' },
      h('div', {}, h('span', { class: 'lbl' }, 'Closes in'), h('span', { class: 'mono', dataset: { close: closes } }, '—')),
      h('div', {}, h('span', { class: 'lbl' }, 'Worth right now'), h('span', { class: 'mono', dataset: { est: 1, stars: p.stars, open: opened, win } }, '—'), ' pts')),
    statementBlock(p),
    submitArea(p, sub));
}

function resultPanel(sub) {
  const label = { correct: `Correct · +${sub.awardedPoints} pts`, partial: `Partial credit · +${sub.awardedPoints} pts`, incorrect: 'Not quite' }[sub.status];
  return h('div', {},
    h('span', { class: 'status ' + sub.status }, label),
    sub.feedback ? h('p', { class: 'muted', style: 'white-space:pre-wrap;margin-top:10px' }, 'Feedback: ' + sub.feedback) : null,
    h('p', { class: 'muted' }, 'Your answer: ', h('span', { class: 'mono' }, sub.answer)));
}

function submitArea(p, sub) {
  const box = h('div', { class: 'submit-box' });
  if (sub && sub.status !== 'pending') { box.append(resultPanel(sub)); return box; }
  const ka = 'a_' + p.id, ke = 'e_' + p.id;
  const ans = h('input', {
    type: 'text', maxLength: 500, dataset: { draft: ka }, value: state.drafts[ka] ?? sub?.answer ?? '',
    placeholder: p.answerType === 'integer' ? 'Your answer (an integer)' : 'Your final answer / conclusion',
  });
  const exp = h('textarea', {
    maxLength: 4000, dataset: { draft: ke }, value: state.drafts[ke] ?? sub?.explanation ?? '', rows: 6,
    placeholder: 'Your reasoning (optional for numerical answers, essential for proofs). LaTeX works: $x^2+1$',
  });
  const btn = h('button', { class: 'btn primary submit' }, sub ? 'Update submission' : 'Submit answer');
  btn.addEventListener('click', () => submit(p, ans.value, exp.value, btn));
  box.append(
    sub ? h('p', {}, h('span', { class: 'status pending' }, 'Submitted · awaiting review'),
      h('span', { class: 'muted' }, ` ${fmtDate(toMs(sub.submittedAt)) }. You can still edit until it is graded or the question closes.`)) : null,
    h('label', {}, 'Answer'), ans,
    h('label', {}, 'Reasoning'), exp,
    h('div', { class: 'row', style: 'margin-top:14px' }, btn,
      h('span', { class: 'muted' }, 'Points use your latest submission time.')));
  return box;
}

async function submit(p, answer, explanation, btn) {
  answer = answer.trim(); explanation = explanation.trim();
  if (!answer) { toast('Enter an answer first', 'bad'); return; }
  if (Date.now() >= toMs(p.closesAt)) { toast('This question has closed', 'bad'); return; }
  btn.disabled = true;
  try {
    const uid = state.user.uid;
    const ref = doc(db, 'submissions', `${p.id}_${uid}`);
    if (state.subs.has(p.id)) {
      await updateDoc(ref, { answer, explanation, submittedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        pid: p.id, uid, name: (state.me?.name || state.user.displayName || '').slice(0, 40),
        email: state.user.email.toLowerCase(), answer, explanation, submittedAt: serverTimestamp(),
        status: 'pending', awardedPoints: 0, creditPct: 0,
      });
    }
    toast('Submitted! You can edit until it is graded.', 'good');
  } catch (e) {
    console.error(e); toast('Could not submit: ' + (e.code || e.message), 'bad');
  } finally { btn.disabled = false; }
}

// 1-second ticker for countdowns and the live points estimate
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-close]').forEach((el) => {
    const left = Number(el.dataset.close) - now;
    el.textContent = fmtCountdown(left);
    el.classList.toggle('urgent', left > 0 && left < 3600e3);
    if (left <= 0) el.closest('article')?.querySelectorAll('[data-draft], button.submit').forEach((x) => { x.disabled = true; });
  });
  document.querySelectorAll('[data-est]').forEach((el) => {
    el.textContent = computePoints({ stars: +el.dataset.stars, elapsedMs: now - Number(el.dataset.open), windowMs: Number(el.dataset.win) });
  });
}
setInterval(tick, 1000);

// ------------------------------------------------------------------ leaderboard
function renderBoard() {
  const root = $('#view');
  const me = state.me;
  const rows = state.board;
  const podium = rows.slice(0, 3);
  const medal = ['🥇', '🥈', '🥉'];
  const order = podium.length === 3 ? [1, 0, 2] : podium.map((_, i) => i);
  const rank = (u) => 1 + rows.filter((x) => x.points > u.points).length;

  root.replaceChildren(
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('h1', {}, 'Leaderboard'),
      h('span', { class: 'muted' }, h('span', { class: 'live-dot' }), 'live')),
    me ? h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('span', { class: 'lbl' }, 'Your rank'), h('b', {}, '#' + myRank())),
      h('div', { class: 'stat' }, h('span', { class: 'lbl' }, 'Points'), h('b', {}, me.points)),
      h('div', { class: 'stat' }, h('span', { class: 'lbl' }, 'Solved'), h('b', {}, me.solved))) : null,
    podium.length ? h('div', { class: 'podium' }, order.map((i) => {
      const u = podium[i];
      return h('div', { class: 'pod p' + (i + 1) }, h('div', { class: 'medal' }, medal[i]), h('div', { class: 'nm' }, u.name), h('div', { class: 'pp' }, u.points + ' pts'));
    })) : null,
    h('div', { class: 'card', style: 'padding:8px 12px' },
      rows.length ? h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Member'), h('th', { class: 'num' }, 'Solved'), h('th', { class: 'num' }, 'Points'))),
        h('tbody', {}, rows.map((u) => h('tr', { class: u.id === state.user.uid ? 'me' : '' },
          h('td', { class: 'mono' }, rank(u)),
          h('td', {}, h('div', { class: 'who' }, avatar(u), u.name)),
          h('td', { class: 'num' }, u.solved),
          h('td', { class: 'num' }, u.points))))) : h('div', { class: 'empty' }, 'Nobody on the board yet.')));
}

// ------------------------------------------------------------------ archive
function renderArchive() {
  const root = $('#view');
  const f = state.filter;
  const closed = state.problems.filter((p) => p.status === 'closed');
  const shown = closed.filter((p) => (!f.stars || p.stars === f.stars)
    && (!f.q || (p.title + ' ' + (p.tags || []).join(' ') + ' ' + p.week).toLowerCase().includes(f.q.toLowerCase())));
  const search = h('input', { type: 'text', placeholder: 'Search title, tag, week…', value: f.q, id: 'arch-q' });
  search.addEventListener('input', () => { f.q = search.value; renderArchive(); const el = $('#arch-q'); el.focus(); el.setSelectionRange(f.q.length, f.q.length); });
  root.replaceChildren(
    h('h1', {}, 'Archive'),
    h('p', { class: 'muted' }, 'Every past question, with solutions once they are published.'),
    h('div', { class: 'filters' },
      search,
      [0, 1, 2, 3, 4].map((n) => h('button', { class: 'chip pill' + (f.stars === n ? ' on' : ''), onclick: () => { f.stars = n; renderArchive(); } }, n ? '★'.repeat(n) : 'All'))),
    shown.length ? h('div', { class: 'grid' }, shown.map((p) => {
      const sub = state.subs.get(p.id);
      return h('div', { class: 'tile', onclick: () => openProblem(p) },
        h('div', { class: 'meta' }, h('span', { class: 'chip gold' }, `Week ${p.week}`), starsEl(p.stars)),
        h('h3', {}, p.title || `Question ${p.week}`),
        h('div', { class: 'meta' },
          (p.tags || []).slice(0, 3).map((t) => h('span', { class: 'chip ghost' }, t)),
          h('span', { class: 'muted', style: 'font-size:.8rem' }, `${p.solveCount || 0} solved`),
          sub ? h('span', { class: 'status ' + sub.status }, sub.status) : null));
    })) : h('div', { class: 'card empty' }, closed.length ? 'Nothing matches that filter.' : 'No archived questions yet.'));
}

function openProblem(p) {
  const sub = state.subs.get(p.id);
  const node = h('div', {},
    h('div', { class: 'meta' }, h('span', { class: 'chip gold' }, `Week ${p.week}`), starsEl(p.stars), (p.tags || []).map((t) => h('span', { class: 'chip ghost' }, t))),
    h('h2', { style: 'margin-top:.3em' }, p.title || `Question ${p.week}`),
    statementBlock(p),
    sub ? h('p', {}, 'Your result: ', h('span', { class: 'status ' + sub.status }, sub.status === 'pending' ? 'pending review' : `${sub.status}${sub.awardedPoints ? ' · +' + sub.awardedPoints : ''}`)) : null,
    p.finalAnswer ? h('p', {}, h('span', { class: 'lbl' }, 'Answer'), h('b', { class: 'mono' }, p.finalAnswer)) : null,
    p.solution ? h('div', {}, h('span', { class: 'lbl' }, 'Solution'), h('div', { class: 'sol' }, p.solution)) : h('p', { class: 'muted' }, 'Solution not published yet.'),
    p.source ? h('p', { class: 'muted', style: 'margin-top:14px' }, 'Source / credit: ' + p.source) : null);
  openModal(node, { wide: true });
  renderMath(node);
}

// ------------------------------------------------------------------ scoring explainer
function renderAbout() {
  const root = $('#view');
  root.replaceChildren(h('div', { class: 'about' },
    h('h1', {}, 'How scoring works'),
    h('div', { class: 'card' },
      h('h3', {}, 'The formula'),
      h('p', { class: 'mono' }, 'points = base(stars) × timeFactor × credit  (+ bonus)'),
      h('ul', {},
        h('li', {}, 'Harder questions are worth more: the star rating sets the base points.'),
        h('li', {}, `Earlier is better: timeFactor slides smoothly from 1.00 when the question opens down to ${FLOOR.toFixed(2)} at the deadline. You never lose more than half the base value for being late.`),
        h('li', {}, 'Answers are checked by hand. Proofs and free-form answers can earn partial credit (25 / 50 / 75%).'),
        h('li', {}, 'Occasionally an exceptional solution earns a bonus. You can edit your submission until it has been graded; the latest submission time is what counts.'),
        h('li', {}, 'Official answers and solutions go up in the archive after a question closes.'))),
    h('div', { class: 'card' },
      h('h3', {}, 'Base points'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Difficulty'), h('th', { class: 'num' }, 'Base'))),
        h('tbody', {}, [1, 2, 3, 4].map((n) => h('tr', {}, h('td', {}, starsEl(n)), h('td', { class: 'num' }, BASE[n])))))),
    h('div', { class: 'card' },
      h('h3', {}, 'Time factor'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Time into the window'), h('th', { class: 'num' }, 'Factor'))),
        h('tbody', {}, [0, 0.1, 0.25, 0.5, 0.75, 1].map((x) => h('tr', {}, h('td', {}, Math.round(x * 100) + '%'), h('td', { class: 'num' }, timeFactor(x * 1000, 1000).toFixed(2)))))))));
}
