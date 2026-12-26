/* Chess Puzzle Trainer — static snapshot build.
   Same coaching data and judging as the Space; all state lives in
   browser localStorage (export/import in Today → Progress & resets).
   Board: Chessground (never viewOnly — interactivity is gated by
   movable config + pointer-events, per the trainer invariant). */
import { Chessground } from '../vendor/chessground.min.js';
import { Chess } from '../vendor/chess.js';

/* ================= data ================= */
const DATA = {};
async function loadData() {
  const files = ['drills', 'modes', 'awby', 'plan', 'recent-losses', 'library', 'studies', 'opening-reference-lines', 'oddtrails', 'maia-policy'];
  await Promise.all(files.map(async f => {
    const r = await fetch(`data/${f}.json`);
    DATA[f] = await r.json();
  }));
  DATA.drills = DATA.drills.drills;
  DATA.awby = DATA.awby.lines;
  DATA.recentLossesBase = DATA['recent-losses'];
}
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function toast(msg, ms = 3200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._h); toast._h = setTimeout(() => t.hidden = true, ms);
}

/* ================= persistent store (localStorage) ================= */
const LS_PREFIX = 'ct1.';
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(LS_PREFIX + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, val) { try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(val)); } catch (e) { console.warn('store set failed', key, e); } },
  del(key) { localStorage.removeItem(LS_PREFIX + key); },
  keys() { return Object.keys(localStorage).filter(k => k.startsWith(LS_PREFIX)).map(k => k.slice(LS_PREFIX.length)); },
};
export { store };

export const getProgress = () => store.get('progress', {});           // drill/library puzzle progress
export const setProgress = p => store.set('progress', p);
export const getLog = () => store.get('log', []);                      // append-only attempt telemetry
export function logAttempt(entry) {
  const log = getLog();
  if (log.some(e => e.attemptId === entry.attemptId)) return;
  log.push({ ts: Date.now(), ...entry });
  store.set('log', log);
}
export const newAttemptId = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const getModeAttempts = () => store.get('modeAttempts', {});   // per focused-mode item attempt counts
export function bumpModeAttempt(mode, id) {
  const m = getModeAttempts(); const k = `${mode}:${id}`; m[k] = (m[k] || 0) + 1; store.set('modeAttempts', m);
  return m[k];
}

/* ================= Glicko-2 (derived from the attempt log alone) ================= */
const GLICKO_Q = Math.log(10) / 400;
function glickoPhi(rd) { return rd / 173.7178; }
function glickoG(phi) { return 1 / Math.sqrt(1 + 3 * GLICKO_Q * GLICKO_Q * phi * phi / (Math.PI * Math.PI)); }
function glickoE(mu, muj, phij) { return 1 / (1 + Math.exp(-glickoG(phij) * (mu - muj))); }
function glickoUpdate(state, oppRating, oppRd, score) {
  // one rating period with a single game (sequential replay, tau = 0.5)
  const tau = 0.5;
  const mu = (state.rating - 1500) / 173.7178, phi = glickoPhi(state.rd);
  const muj = (oppRating - 1500) / 173.7178, phij = glickoPhi(oppRd);
  const g = glickoG(phij), e = glickoE(mu, muj, phij);
  const v = 1 / (GLICKO_Q * GLICKO_Q * g * g * e * (1 - e));
  const delta = v * GLICKO_Q * g * (score - e);
  // volatility via Illinois algorithm
  let a = Math.log(state.vol * state.vol);
  const f = x => {
    const ex = Math.exp(x);
    const num = ex * (delta * delta - phi * phi - v - ex);
    const den = 2 * Math.pow(phi * phi + v + ex, 2);
    return num / den - (x - a) / (tau * tau);
  };
  let A = a, B;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * tau) < 0) k++; B = a - k * tau; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + (A - B) * fA / (fB - fA); const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA = fA / 2;
    B = C; fB = fC;
  }
  const vol2 = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol2 * vol2);
  const phi2 = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const mu2 = mu + GLICKO_Q * phi2 * phi2 * g * (score - e);
  return { rating: Math.round(173.7178 * mu2 + 1500), rd: Math.round(173.7178 * phi2 * 10) / 10, vol: vol2 };
}
const RATING_SEED = { rating: 635, rd: 250, vol: 0.06 }; // seeded at his Chess.com Rapid rating, his direction
export function drillTheme(d) {
  if (d.tags && d.tags.length) return d.tags[0];
  const c = (d.category || '').toLowerCase();
  if (c.includes('mate')) return 'Mate defense';
  if (c.includes('hang') || c.includes('undefended')) return 'Hanging piece';
  if (c.includes('fork')) return 'Fork';
  return 'Own-game drills';
}
export function drillItemRating(d) { return d.tier === 2 ? 1200 : 1000; } // nominal item ratings for own-game drills
export function computeRatings() {
  const scopes = { overall: { ...RATING_SEED } };
  const log = getLog().filter(e => e.source === 'drill' || e.source === 'library');
  const sorted = [...log].sort((a, b) => a.ts - b.ts);
  for (const e of sorted) {
    const theme = e.theme || 'Mixed';
    if (!scopes[theme]) scopes[theme] = { ...RATING_SEED };
    scopes.overall = glickoUpdate(scopes.overall, e.itemRating, 80, e.result);
    scopes[theme] = glickoUpdate(scopes[theme], e.itemRating, 80, e.result);
  }
  return scopes;
}

/* ================= spaced review ================= */
export function scheduleNext(progress, id, outcome) {
  // outcome: 'clean' | 'helped' | 'failed'
  const p = progress[id] || { attempts: 0, cleanStreak: 0 };
  p.attempts++;
  const now = Date.now(), day = 86400000;
  if (outcome === 'failed') { p.due = now + day; p.cleanStreak = 0; }
  else if (outcome === 'helped') { p.due = now + 3 * day; p.cleanStreak = 0; }
  else { p.cleanStreak = (p.cleanStreak || 0) + 1; p.due = now + (p.cleanStreak >= 2 ? 30 * day : 7 * day); if (p.cleanStreak >= 2) p.mastered = true; }
  p.last = outcome; p.lastTs = now;
  progress[id] = p; return p;
}

/* ================= chess helpers ================= */
export function destsFor(chess) {
  const dests = new Map();
  for (const m of chess.moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    dests.get(m.from).push(m.to);
  }
  return dests;
}
export function uciToMove(chess, uci) {
  return chess.moves({ verbose: true }).find(m => m.from + m.to + (m.promotion || '') === uci) ||
         chess.moves({ verbose: true }).find(m => m.from + m.to === uci.slice(0, 4) && uci.length === 4);
}
export function applyUci(chess, uci) {
  const m = uciToMove(chess, uci);
  if (m) chess.move(m);
  return m;
}
export function sanListToUci(fen, sans) {
  const c = new Chess(fen); const out = [];
  for (const s of sans) { const m = c.move(s); if (!m) break; out.push(m.from + m.to + (m.promotion || '')); }
  return out;
}
export function materialLabel(chess) {
  const val = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let w = 0, b = 0; const counts = { w: {}, b: {} };
  for (const row of chess.board()) for (const sq of row) if (sq && sq.type !== 'k') {
    (sq.color === 'w' ? counts.w : counts.b)[sq.type] = ((sq.color === 'w' ? counts.w : counts.b)[sq.type] || 0) + 1;
    if (sq.color === 'w') w += val[sq.type]; else b += val[sq.type];
  }
  const diff = w - b;
  const net = diff === 0 ? 'Level material' : `${diff > 0 ? 'White' : 'Black'} +${Math.abs(diff)}`;
  // composition label, e.g. "Down a piece for two pawns" from White's perspective is handled by callers
  return { net, diff, counts };
}
export function capturedBy(chess) {
  // returns {w:[pieces white captured], b:[...]} as role letters, from move history-free board diff vs start counts
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const cur = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of chess.board()) for (const sq of row) if (sq && sq.type !== 'k') cur[sq.color][sq.type]++;
  const missing = c => Object.entries(start).flatMap(([t, n]) => Array(Math.max(0, n - cur[c][t])).fill(t));
  return { whiteLost: missing('w'), blackLost: missing('b') };
}
const PIECE_GLYPH = { wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙', bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟' };
export const glyph = (color, type) => PIECE_GLYPH[color + type] || '';

/* ================= board factory (Chessground, NEVER viewOnly) ================= */
export function makeBoard(el, opts = {}) {
  const chess = new Chess(opts.fen || undefined);
  const orientation = opts.orientation || 'white';
  let api = null;
  let promoResolve = null;
  const cfg = {
    fen: chess.fen(),
    orientation,
    turnColor: chess.turn() === 'w' ? 'white' : 'black',
    coordinates: true,
    highlight: { lastMove: true, check: true },
    animation: { enabled: true, duration: 200 },
    movable: { free: false, color: undefined, showDests: true, dests: undefined,
      events: { after: onAfter } },
    drawable: { enabled: false, shapes: opts.shapes || [] },
    selectable: { enabled: true },
    events: {},
  };
  if (opts.onSelect) cfg.events.select = opts.onSelect;
  api = Chessground(el, cfg);
  if (!opts.interactive) el.closest('.board-wrap')?.classList.add('no-touch');

  function refreshMovable() {
    if (!opts.interactive) { api.set({ movable: { color: undefined } }); return; }
    const myTurn = (chess.turn() === 'w') === (orientation === 'white') || opts.freeMove;
    api.set({ movable: { color: myTurn ? orientation : undefined, dests: destsFor(chess) },
              turnColor: chess.turn() === 'w' ? 'white' : 'black', fen: chess.fen() });
  }
  function onAfter(orig, dest) {
    const moves = chess.moves({ verbose: true }).filter(m => m.from === orig && m.to === dest);
    if (!moves.length) { refreshMovable(); return; }
    if (moves.some(m => m.promotion)) {
      askPromotion(orientation).then(p => finish(moves.find(m => m.promotion === p) || moves[0]));
    } else finish(moves[0]);
  }
  function finish(move) {
    const san = chess.move(move).san;
    api.set({ fen: chess.fen(), turnColor: chess.turn() === 'w' ? 'white' : 'black' });
    refreshMovable();
    opts.onMove && opts.onMove(move, san, chess);
  }
  function askPromotion(color) {
    return new Promise(res => {
      const wrap = el.closest('.board-box');
      const div = document.createElement('div');
      div.className = 'promo-picker';
      div.innerHTML = ['q', 'r', 'b', 'n'].map(p => `<button data-p="${p}">${glyph(color === 'white' ? 'w' : 'b', p)}</button>`).join('');
      div.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        div.remove(); res(b.dataset.p);
      });
      wrap.appendChild(div);
    });
  }
  refreshMovable();
  return {
    api, chess,
    setPosition(fen, orient) {
      chess.load(fen);
      api.set({ fen: chess.fen(), orientation: orient || orientation });
      refreshMovable();
    },
    playUci(uci) { const m = applyUci(chess, uci); if (m) { api.set({ fen: chess.fen(), turnColor: chess.turn() === 'w' ? 'white' : 'black' }); refreshMovable(); } return m; },
    setShapes(shapes) { api.set({ drawable: { shapes } }); },
    setInteractive(on) { opts.interactive = on; el.closest('.board-wrap')?.classList.toggle('no-touch', !on); refreshMovable(); },
    refresh: refreshMovable,
  };
}
export function boardHtml(id = 'board') {
  return `<div class="board-wrap"><div class="board-box"><div id="${id}" class="cg-wrap"></div></div></div>`;
}
/* step-through viewer for stored lines (non-interactive board + stepper) */
export function makeStepper(container, { fen, sans = [], orientation = 'white', caption = '' }) {
  container.innerHTML = `${boardHtml('step-board')}<div class="stepper">
    <button class="btn" data-s="first">⏮</button><button class="btn" data-s="prev">◀ Prev</button>
    <span class="small" data-role="pos"></span>
    <button class="btn" data-s="next">Next ▶</button><button class="btn" data-s="last">⏭</button></div>
    <div class="moves-line" data-role="moves"></div>${caption ? `<p class="small">${caption}</p>` : ''}`;
  const chess = new Chess(fen);
  const fens = [chess.fen()]; const played = [];
  for (const s of sans) { const m = chess.move(s); if (!m) break; played.push(m.san); fens.push(chess.fen()); }
  const bd = makeBoard($('#step-board', container), { fen, orientation, interactive: false });
  let i = 0;
  const posEl = $('[data-role="pos"]', container), movesEl = $('[data-role="moves"]', container);
  function render() {
    bd.setPosition(fens[i], orientation);
    posEl.textContent = `Move ${i} of ${played.length}`;
    movesEl.innerHTML = played.map((s, j) => j < i ? `<b>${esc(s)}</b>` : esc(s)).join(' ');
  }
  container.addEventListener('click', e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const a = b.dataset.s;
    i = a === 'first' ? 0 : a === 'last' ? played.length : a === 'prev' ? Math.max(0, i - 1) : Math.min(played.length, i + 1);
    render();
  });
  render();
  return { goto(n) { i = n; render(); } };
}

/* ================= Stockfish (stockfish.js via blob worker) ================= */
class Engine {
  constructor() { this.ready = null; this.queue = []; this.busy = false; this.current = null; }
  async init() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const text = await (await fetch('vendor/stockfish.js')).text();
      const blob = new Blob([text], { type: 'application/javascript' });
      this.w = new Worker(URL.createObjectURL(blob));
      this.w.onmessage = e => this.onLine(typeof e.data === 'string' ? e.data : '');
      this.send('uci');
      await this.waitFor('uciok');
      this.send('isready');
      await this.waitFor('readyok');
      return true;
    })();
    return this.ready;
  }
  send(cmd) { this.w && this.w.postMessage(cmd); }
  waitFor(token) {
    return new Promise(res => { this._waiters = this._waiters || {}; (this._waiters[token] = this._waiters[token] || []).push(res); });
  }
  onLine(line) {
    if (this._waiters) for (const t of Object.keys(this._waiters)) if (line.includes(t)) this._waiters[t].splice(0).forEach(r => r());
    if (!this.current) return;
    const c = this.current;
    if (line.startsWith('info') && line.includes(' pv ')) {
      const m = line.match(/depth (\d+).*?score (cp|mate) (-?\d+).*?multipv (\d+)/);
      const pv = line.split(' pv ')[1].trim().split(/\s+/);
      if (m) {
        const idx = parseInt(m[4] || '1', 10) - 1;
        c.results[idx] = { depth: +m[1], kind: m[2], score: +m[3], pv };
      } else {
        const m2 = line.match(/depth (\d+).*?score (cp|mate) (-?\d+)/);
        if (m2) c.results[0] = { depth: +m2[1], kind: m2[2], score: +m2[3], pv };
      }
    }
    if (line.startsWith('bestmove')) {
      this.busy = false; const done = this.current; this.current = null;
      done.resolve({ bestmove: line.split(/\s+/)[1], lines: done.results });
      this.pump();
    }
  }
  async analyze(fen, { depth = 12, movetime = null, multipv = 1, skill = null } = {}) {
    await this.init();
    return new Promise(resolve => {
      this.queue.push({ fen, depth, movetime, multipv, skill, resolve, results: [] });
      this.pump();
    });
  }
  pump() {
    if (this.busy || !this.queue.length) return;
    const job = this.queue.shift(); this.busy = true; this.current = job;
    if (job.skill != null) this.send(`setoption name Skill Level value ${job.skill}`);
    if (job.multipv > 1) this.send(`setoption name MultiPV value ${job.multipv}`); else this.send('setoption name MultiPV value 1');
    this.send(`position fen ${job.fen}`);
    this.send(job.movetime ? `go movetime ${job.movetime}` : `go depth ${job.depth}`);
  }
  async bestLine(fen, opts) {
    const r = await this.analyze(fen, opts);
    const top = r.lines[0];
    if (!top) return { bestmove: r.bestmove, evalCp: 0, pv: r.bestmove ? [r.bestmove] : [] };
    const evalCp = top.kind === 'mate' ? (top.score > 0 ? 100000 - top.score : -100000 - top.score) : top.score;
    return { bestmove: r.bestmove, evalCp, pv: top.pv || [r.bestmove], lines: r.lines };
  }
}
export const engineA = new Engine();  // analysis / reviews
export const engineB = new Engine();  // sim play

/* eval from the side-to-move POV in a FEN, in cp, mate mapped near ±100000 */
export function evalForFen(fen, opts) { return engineA.bestLine(fen, opts); }

/* ================= modal ================= */
export function showModal(html) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal-card"><button class="modal-x" aria-label="Close">✕</button>${html}</div></div>`;
  const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $('.modal-back', root).addEventListener('click', e => { if (e.target.classList.contains('modal-back')) close(); });
  $('.modal-x', root).addEventListener('click', close);
  return close;
}

/* ================= app shell / routing ================= */
export const state = { tab: 'today', puzzlesSource: 'drills', simPrefill: null, railRender: null };
const INFO = {
  today: ['Today', 'Your month at a glance: the current training plan, today\'s guided session (due reviews first, then fresh drills from your own games, plus one quiet position), the warm-up runner, and the latest-game review. Check-offs, sessions, and progress are stored only in this browser in this static snapshot.'],
  puzzles: ['Puzzles', 'Ten sources: My game drills (positions from your own engine-analysed games), At your level (level-matched library puzzles), and eight focused modes — Scan practice, Knight early warning, Castle decisions, What changed?, King and pawn endgames, Rook endgames, Mate patterns, and Tactics concepts. Focused modes keep their own attempt counts and never mix into the drill Glicko ratings. Quiet positions appear only inside Today sessions; conversion play-outs live in Play.'],
  openings: ['Openings', 'Your repertoire as settled with your coach — London home base, Stonewall weapon, Catalan rotating, Italian parked; Scandinavian default, Caro-Kann solid mode, King\'s Indian vs 1.d4. Reference lines are learn-only imports from public studies and never overwrite your lines. "Against what beat you" lines start where your real games broke in the opening and keep their own progress store.'],
  sim: ['Sim / Play', 'Sparring: the scouted opponent (oddtrails — his real opening book and error profile, an approximation, not the person), then Maia human-move bands (Lichess-based, loaded on-device only when picked), then generic bots labelled approximate Elo. No evaluation is shown during play; the engine review runs after the game. Conversion play-outs also live here.'],
  'recent-losses': ['Recent Losses', 'Coaching from your 5 most recent rated losses: try the move first (two tries), then see what you played, what it allowed, and what you should have played. Attempts on this page are recorded only in its own isolated log — they never touch your puzzle ratings, spaced review, or drill progress.'],
  library: ['Library', 'The fallback reference library: public studies held locally so coaching never depends on a live source. Reference, not adopted curriculum — no spaced review or assignments come from here, and practice checkmarks are browser-local only.'],
  analytics: ['Analytics', 'Training Record (your Glicko-2 ratings, rebuilt from the attempt log), attempt statistics, the month\'s check-off list, progress resets, data export/import, and help.'],
  more: ['More', 'Course, Library, and Recent Losses, plus About this trainer.'],
};
export function infoFor(tab) { return INFO[tab] || INFO.today; }

export function navigate(tab, arg) {
  state.tab = tab; state.arg = arg;
  $$('#bottomnav .nav-btn').forEach(b => b.classList.toggle('active',
    b.dataset.nav === tab || (['library', 'recent-losses', 'analytics'].includes(tab) && b.dataset.nav === 'more')));
  $$('#topnav .topnav-btn').forEach(b => b.classList.toggle('active',
    b.dataset.nav === tab || (tab === 'puzzles' && b.dataset.nav === 'puzzles') || (tab === 'sim-review' && b.dataset.nav === 'sim-review')));
  const [title] = infoFor(tab === 'sim-review' ? 'sim' : tab);
  $('#info-btn').setAttribute('aria-label', `About this screen — ${title}`);
  window.scrollTo(0, 0);
  render();
}
let renderImpl = () => {};
export function setRenderer(fn) { renderImpl = fn; }
function render() { renderImpl(state.tab, $('#main')); }
export function updateRatingChip() {
  try {
    const r = computeRatings();
    $('#rating-chip').textContent = `Puzzle rating ${r.overall.rating} ±${Math.round(r.overall.rd)}`;
  } catch { $('#rating-chip').textContent = 'Puzzle rating –'; }
}
export function updateReviewPill() {
  const job = store.get('reviewJob', null);
  const pill = $('#review-pill');
  if (!job || job.status === 'done' && !job.reviewId) { pill.hidden = true; return; }
  pill.hidden = false;
  pill.textContent = job.status === 'fetching' ? 'Review: fetching game…'
    : job.status === 'analysing' ? `Review: analysing ${job.done || 0} of ${job.total || '?'}`
    : job.status === 'failed' ? 'Review: failed — tap Today to retry'
    : job.status === 'done' ? 'Review: ready' : '';
}

export async function boot() {
  await loadData();
  const savedTheme = store.get('desktopTheme', 'graphite');
  document.documentElement.dataset.theme = savedTheme;
  $('#theme-switch').textContent = savedTheme === 'graphite' ? 'Forest' : 'Graphite';
  $('#theme-switch').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'graphite' ? 'forest' : 'graphite';
    document.documentElement.dataset.theme = next; store.set('desktopTheme', next);
    $('#theme-switch').textContent = next === 'graphite' ? 'Forest' : 'Graphite';
  });
  $$('[data-nav]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.nav)));
  $('#info-btn').addEventListener('click', () => {
    const [title, body] = infoFor(state.tab === 'sim-review' ? 'sim' : state.tab);
    showModal(`<h2>${esc(title)}</h2><p>${esc(body)}</p>
      <p class="small">Static snapshot of the Chess Puzzle Trainer Space, published through GitHub Pages. Content updates only when a new snapshot is pushed; your progress on this site is stored in this browser only (export it from Analytics).</p>`);
  });
  updateRatingChip(); updateReviewPill();
  navigate('today');
}
export { DATA };
