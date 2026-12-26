/* Sim / Play: sparring vs oddtrails profile, Maia bands, generic bots;
   clocks, unsure flags, game-over overlay, engine reviews, replay,
   conversion play-outs, sparring positions. */
import { DATA, $, $$, esc, toast, store, makeBoard, boardHtml, makeStepper, engineA, engineB, capturedBy, glyph } from './app.js';
import { Chess } from '../vendor/chess.js';
import { maiaMove } from './maia.js';

export const BOTS = [
  { elo: 800, skill: 1, depth: 5, error: 0.30 },
  { elo: 1000, skill: 4, depth: 7, error: 0.20 },
  { elo: 1200, skill: 7, depth: 9, error: 0.12 },
  { elo: 1400, skill: 10, depth: 11, error: 0.07 },
  { elo: 1600, skill: 13, depth: 13, error: 0.035 },
];
const TCS = [
  { id: 'none', label: 'No clock (default)', base: null, inc: 0 },
  { id: '1510', label: '15|10', base: 900, inc: 10 },
  { id: '1005', label: '10|5', base: 600, inc: 5 },
  { id: '0500', label: '5|0', base: 300, inc: 0 },
  { id: '0300', label: '3|0', base: 180, inc: 0 },
];
const SPARRING = [
  { name: 'London shape (you are White)', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/3P4/3BPN2/PPP2PPP/RNBQK2R w KQkq - 0 5', color: 'white' },
  { name: "King's Indian shape (you are Black)", fen: 'r1bq1rk1/ppp1ppbp/2np1np1/8/2PPP3/2N2N2/PP2BPPP/R1BQ1RK1 b - - 0 6', color: 'black' },
  { name: 'Quiet middlegame (you are White)', fen: '6k1/3b1ppp/p2p1b2/2pP4/Pp1p2P1/1B1P3P/1PP2P2/2K1B3 w - - 1 23', color: 'white' },
  { name: 'Rook ending (you are Black)', fen: '4k3/1R6/r7/4PK2/8/8/8/8 b - - 0 1', color: 'black' },
];

let G = null; // active game
export function renderSim(main, arg) {
  const rail = $('#rail'); rail.hidden = true;
  if (arg === 'review') setTimeout(() => document.getElementById('recent-games')?.scrollIntoView({ behavior: 'smooth' }), 60);
  main.innerHTML = `
    <h2 class="page-title">Play</h2>
    <p class="small" id="sim-status">Engine loading in the background — the bot uses the bundled Stockfish.</p>
    <div class="card" id="sim-setup">
      <label class="f">Opponent
        <select id="sim-opp">
          <option value="oddtrails">oddtrails (scouted — his opening book + error profile)</option>
          ${[1100, 1300, 1500, 1700, 1900].map(b => `<option value="maia${b}">Maia ${b} (human-move model, Lichess-based)</option>`).join('')}
          ${BOTS.map(b => `<option value="bot${b.elo}">Bot ${b.elo} (approximate Elo)</option>`).join('')}
        </select></label>
      <label class="f">Time control
        <select id="sim-tc">${TCS.map(t => `<option value="${t.id}">${t.label}</option>`).join('')}</select></label>
      <label class="f">Mode
        <select id="sim-mode">
          <option value="full">Full game</option>
          <option value="sparring">Sparring position</option>
          <option value="conversion">Conversion play-out</option>
        </select></label>
      <div id="sim-sub"></div>
      <label class="f">Your colour
        <select id="sim-color"><option value="white">White</option><option value="black">Black</option></select></label>
      <div class="btn-row"><button class="btn primary" id="sim-start">Start game</button></div>
      <p class="tiny">No evaluation is shown during play — the engine review runs after the game, like the Space.</p>
    </div>
    <div id="sim-game"></div>
    <h2 class="sec" id="recent-games">Recent Games <span class="tiny">(your real games)</span></h2>
    <div id="sim-recent"></div>
    <h2 class="sec">Past reviews <span class="tiny">(sim games)</span></h2>
    <div id="sim-past"></div>`;
  const modeSel = $('#sim-mode'), sub = $('#sim-sub');
  const renderSub = () => {
    if (modeSel.value === 'sparring') sub.innerHTML = `<label class="f">Starting position <select id="sim-spar">${SPARRING.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('')}</select></label>`;
    else if (modeSel.value === 'conversion') sub.innerHTML = `<label class="f">Position <select id="sim-conv">${DATA.modes.conversion.map(c => `<option value="${c.id}">${c.id} · move ${c.move_no} · you ${c.game_outcome === 'L' ? 'lost' : 'drew'} this one · vs ${esc(c.game?.opponent || '')}</option>`).join('')}</select></label>`;
    else sub.innerHTML = '';
  };
  modeSel.addEventListener('change', renderSub); renderSub();
  $('#sim-start').addEventListener('click', () => startGame(main));
  renderRecent($('#sim-recent'), main);
  renderPast($('#sim-past'), main);
  engineB.init().then(() => { const s = $('#sim-status'); if (s) s.textContent = 'Engine ready.'; }).catch(() => { const s = $('#sim-status'); if (s) s.textContent = 'Engine failed to load — bots unavailable, everything else works.'; });
}

function oppLabel(opp) {
  if (opp === 'oddtrails') return 'oddtrails (scouted profile)';
  if (opp.startsWith('maia')) return `Maia ${opp.slice(4)}`;
  return `Bot ${opp.slice(3)} (approximate Elo)`;
}
async function pickBotMove(opp, chess, historyFens, statusEl) {
  const fen = chess.fen();
  if (opp === 'oddtrails') {
    const bookMoves = DATA.oddtrails.book[fen];
    if (bookMoves && bookMoves.length) {
      const total = bookMoves.reduce((n, [, c]) => n + c, 0);
      let r = Math.random() * total;
      for (const [u, c] of bookMoves) { r -= c; if (r <= 0) return u; }
      return bookMoves[0][0];
    }
    const r = await engineB.bestLine(fen, { depth: 9, skill: 8, multipv: 3 });
    return injectError(r, 0.12, chess);
  }
  if (opp.startsWith('maia')) {
    return await maiaMove(+opp.slice(4), historyFens, t => { if (statusEl) statusEl.textContent = t; });
  }
  const bot = BOTS.find(b => b.elo === +opp.slice(3)) || BOTS[2];
  const r = await engineB.bestLine(fen, { depth: bot.depth, skill: bot.skill, multipv: 4 });
  return injectError(r, bot.error, chess);
}
function injectError(r, errProb, chess) {
  if (Math.random() >= errProb) return r.bestmove;
  const lines = (r.lines || []).filter(Boolean);
  if (lines.length > 1) {
    const pick = lines[1 + Math.floor(Math.random() * (lines.length - 1))];
    if (pick?.pv?.[0]) return pick.pv[0];
  }
  const legal = chess.moves({ verbose: true });
  const m = legal[Math.floor(Math.random() * legal.length)];
  return m.from + m.to + (m.promotion || '');
}

function startGame(main) {
  const opp = $('#sim-opp').value, tc = TCS.find(t => t.id === $('#sim-tc').value), mode = $('#sim-mode').value;
  let startFen = new Chess().fen(), myColor = $('#sim-color').value, conv = null, label = oppLabel(opp);
  if (mode === 'sparring') { const s = SPARRING[+$('#sim-spar').value]; startFen = s.fen; myColor = s.color; label += ` · sparring`; }
  if (mode === 'conversion') {
    conv = DATA.modes.conversion.find(c => c.id === $('#sim-conv').value);
    startFen = conv.fen; myColor = conv.color_to_move; label = `Conversion ${conv.id} vs engine`;
  }
  const slot = $('#sim-game');
  slot.innerHTML = `
    <div class="board-row"><div class="board-pane">
      <div class="material-row"><span data-mat="top"></span><span class="clock" data-clock="opp"></span></div>
      ${boardHtml('sim-board')}
      <div class="material-row"><span data-mat="bottom"></span><span class="clock" data-clock="me"></span></div>
    </div><div class="ctx-col"><div class="card">
      <h3 class="sub">${esc(label)}</h3>
      <p class="small">You are ${myColor} · ${esc(tc.label)}${conv ? ` · Convert this: you reached +${(conv.eval_depth15_cp / 100).toFixed(1)} here and ${conv.game_outcome === 'L' ? 'lost' : 'drew'} the game.` : ''}</p>
      <div id="sim-msg"></div>
      <div class="btn-row">
        <button class="btn" id="sim-flag">I was unsure here</button>
        <button class="btn" id="sim-takeback">Takeback</button>
        <button class="btn danger" id="sim-resign">Resign</button>
        <button class="btn" id="sim-new">New game</button>
        <button class="btn" id="sim-change">Change setup</button>
      </div>
      <div class="moves-line" id="sim-moves"></div>
    </div></div></div>`;
  const chess = new Chess(startFen);
  const historyFens = [startFen];
  const startEvalForSlip = conv ? conv.eval_depth15_cp : null;
  G = { opp, tc, mode, conv, myColor, chess, historyFens, flags: [], over: false, thinking: false,
        clocks: tc.base ? { w: tc.base, b: tc.base } : null, lastTick: Date.now(), evalTrack: [] };
  const bd = makeBoard($('#sim-board'), { fen: startFen, orientation: myColor, interactive: true,
    onMove: async (move) => { chess.move({ from: move.from, to: move.to, promotion: move.promotion }); await afterMyMove(); } });
  G.bd = bd;
  updateSimChrome();
  if (tc.base) { G.timer = setInterval(tickClock, 250); }
  if ((chess.turn() === 'w') !== (myColor === 'white')) botTurn();

  async function afterMyMove() {
    if (G.over) return;
    historyFens.push(chess.fen());
    addClockInc(myColor);
    updateSimChrome();
    if (await checkEnd('move')) return;
    await trackSlip();
    botTurn();
  }
  async function trackSlip() {
    if (!conv) return;
    const moveNo = chess.moveNumber();
    const r = await engineA.bestLine(chess.fen(), { depth: 10, movetime: 300 });
    const mine = -r.evalCp; // after my move the engine eval is opponent-POV
    G.evalTrack.push({ moveNo, eval: mine });
  }
  async function botTurn() {
    if (G.over) return;
    G.thinking = true; updateSimChrome();
    const t0 = Date.now();
    try {
      const uci = await pickBotMove(opp, chess, historyFens, $('#sim-status'));
      // bot clock spends its think time
      if (G.clocks) { const used = (Date.now() - t0) / 1000; G.clocks[chess.turn()] = Math.max(0, G.clocks[chess.turn()] - used); }
      if (uci) { chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); bd.playUci(uci); historyFens.push(chess.fen()); addClockInc(myColor === 'white' ? 'black' : 'white'); }
    } catch (e) {
      $('#sim-msg').innerHTML = `<div class="verdict bad">Opponent failed to move (${esc(e.message || 'error')}). You can resign or start a new game.</div>`;
    }
    G.thinking = false;
    updateSimChrome();
    await checkEnd('move');
  }
  function addClockInc(color) { if (G.clocks && tc.inc) G.clocks[color === 'white' ? 'w' : 'b'] += tc.inc; }
  function tickClock() {
    if (!G || G.over) return;
    const now = Date.now(), dt = (now - G.lastTick) / 1000; G.lastTick = now;
    const turn = chess.turn();
    if (!G.thinking || turn !== (myColor === 'white' ? 'b' : 'w')) G.clocks[turn] = Math.max(0, G.clocks[turn] - dt);
    if (G.clocks[turn] <= 0) {
      // flag fall: loss unless the winner has no mating material
      const winnerColor = turn === 'w' ? 'black' : 'white';
      const hasMat = sideHasMatingMaterial(chess, winnerColor);
      endGame(hasMat ? (winnerColor === myColor ? 'You win on time' : 'Flag fall — you lose on time') : 'Draw — flag fall but no mating material', hasMat ? (winnerColor === myColor ? 'win' : 'loss') : 'draw');
    }
    updateSimChrome();
  }
  async function checkEnd() {
    if (chess.isCheckmate()) {
      const winner = chess.turn() === 'w' ? 'black' : 'white';
      return endGame(winner === myColor ? 'Checkmate — you win' : 'Checkmate — you lose', winner === myColor ? 'win' : 'loss');
    }
    if (chess.isStalemate()) return endGame('Stalemate — draw', 'draw');
    if (chess.isDraw()) return endGame('Draw', 'draw');
    return false;
  }
  async function endGame(text, result) {
    if (G.over) return false;
    G.over = true; clearInterval(G.timer);
    bd.setInteractive(false);
    let convNote = '';
    if (conv) {
      const finalR = await engineA.bestLine(chess.fen(), { depth: 10, movetime: 300 });
      const mine = (chess.turn() === 'w') === (myColor === 'white') ? finalR.evalCp : -finalR.evalCp;
      const slipped = G.evalTrack.some(t => t.moveNo > 10 && t.eval < 100);
      if (result === 'win' || mine > 150) convNote = slipped ? ' Converted, with a slip — you won, but the advantage dipped under +1.0 after move 10 on the way.' : ' Converted cleanly.';
      else if (result === 'draw' || Math.abs(mine) <= 150) convNote = ' Not converted — it slipped to level/drawn.';
      else convNote = ' Not converted — the advantage got away entirely.';
    }
    $('#sim-msg').innerHTML = `<div class="verdict ${result === 'win' ? 'good' : result === 'loss' ? 'bad' : 'gold'}"><b>${esc(text)}.</b>${esc(convNote)}</div>
      <div class="btn-row"><button class="btn primary" id="sim-review-btn">Review this game</button>
      <button class="btn" id="sim-replay-btn">Replay game</button></div><div id="sim-review-out"></div>`;
    $('#sim-review-btn').addEventListener('click', async () => {
      const out = $('#sim-review-out'); out.innerHTML = '<p class="small">Engine review running (depth 10)…</p>';
      const review = await buildReview({ label, opponent: oppLabel(opp), result, sans: chess.history(), startFen, myColor, flags: G.flags, kind: 'sim' });
      const reviews = store.get('simReviews', []); reviews.unshift(review); store.set('simReviews', reviews.slice(0, 60));
      out.innerHTML = ''; renderReviewInto(out, review);
      renderPast($('#sim-past'), main);
    });
    $('#sim-replay-btn').addEventListener('click', () => {
      const div = document.createElement('div');
      $('#sim-review-out').innerHTML = ''; $('#sim-review-out').appendChild(div);
      makeStepper(div, { fen: startFen, sans: chess.history(), orientation: myColor });
    });
    return true;
  }
  $('#sim-flag').addEventListener('click', () => {
    if (G.over) return;
    G.flags.push({ moveNo: chess.moveNumber(), fen: historyFens[historyFens.length - 1] || chess.fen(), historyLen: historyFens.length });
    toast('Flagged — this spot goes into the review under "Where you felt unsure".');
  });
  $('#sim-takeback').addEventListener('click', () => {
    if (G.thinking || G.over) return;
    chess.undo(); chess.undo();
    historyFens.splice(-2);
    bd.setPosition(chess.fen(), myColor); updateSimChrome();
  });
  $('#sim-resign').addEventListener('click', () => endGame('You resigned', 'loss'));
  $('#sim-new').addEventListener('click', () => startGame(main));
  $('#sim-change').addEventListener('click', () => { G.over = true; clearInterval(G.timer); slot.innerHTML = ''; window.scrollTo(0, 0); });

  function updateSimChrome() {
    if (!G) return;
    const cap = capturedBy(chess);
    const fmtLost = arr => arr.map(t => glyph(arr === cap.whiteLost ? 'b' : 'w', t)).join('');
    const topEl = $('[data-mat="top"]'), botEl = $('[data-mat="bottom"]');
    if (topEl) topEl.textContent = myColor === 'white' ? fmtLost(cap.blackLost) : fmtLost(cap.whiteLost);
    if (botEl) botEl.textContent = myColor === 'white' ? fmtLost(cap.whiteLost) : fmtLost(cap.blackLost);
    const { net } = materialNet(chess, myColor);
    if (botEl) botEl.innerHTML += net ? ` <span class="net">${esc(net)}</span>` : '';
    const fmtClock = s => s == null ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const meEl = $('[data-clock="me"]'), oppEl = $('[data-clock="opp"]');
    if (G.clocks && meEl) { meEl.textContent = fmtClock(G.clocks[myColor === 'white' ? 'w' : 'b']); oppEl.textContent = fmtClock(G.clocks[myColor === 'white' ? 'b' : 'w']); }
    const mv = $('#sim-moves'); if (mv) mv.innerHTML = chess.history().map((s, i) => i % 2 === 0 ? `<b>${i / 2 + 1}.</b> ${esc(s)}` : esc(s)).join(' ');
  }
}
function sideHasMatingMaterial(chess, color) {
  const pieces = [];
  for (const row of chess.board()) for (const c of row) if (c && c.color === (color === 'white' ? 'w' : 'b') && c.type !== 'k') pieces.push(c.type);
  if (!pieces.length) return false;
  if (pieces.some(t => ['p', 'r', 'q'].includes(t))) return true;
  if (pieces.filter(t => t === 'n').length >= 2) return true;
  if (pieces.includes('b') && pieces.includes('n')) return true;
  return false;
}
function materialNet(chess, myColor) {
  const val = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let w = 0, b = 0;
  for (const row of chess.board()) for (const c of row) if (c) { if (c.color === 'w') w += val[c.type]; else b += val[c.type]; }
  const diff = myColor === 'white' ? w - b : b - w;
  const names = { 1: 'a pawn', 3: 'a piece', 5: 'a rook', 9: 'a queen' };
  let net = '';
  if (diff !== 0) {
    const a = Math.abs(diff);
    net = (diff > 0 ? '+' : '−') + (names[a] ? `${a} (${names[a]})` : a);
  }
  return { net, diff };
}

/* ---------- reviews (shared: sim + real games) ---------- */
export async function buildReview({ label, opponent, result, sans, startFen, myColor, flags = [], kind, url = null, date = null }) {
  const chess = new Chess(startFen);
  const fens = [chess.fen()];
  for (const s of sans) { chess.move(s); fens.push(chess.fen()); }
  const turning = [];
  const evals = [];
  for (let i = 0; i < fens.length; i++) {
    const r = await engineA.bestLine(fens[i], { depth: 10, movetime: 350 });
    evals.push(r);
  }
  for (let i = 0; i < sans.length; i++) {
    const isMine = (fens[i].split(' ')[1] === 'w') === (myColor === 'white');
    if (!isMine) continue;
    const before = evals[i], after = evals[i + 1];
    if (!before || !after) continue;
    // evalCp is side-to-move POV: before my move that's me; after my move
    // it's the opponent, so my value after = -after.evalCp.
    const mineBefore = before.evalCp;
    const mineAfter = -after.evalCp;
    const lossCp = mineBefore - mineAfter;
    const mateSwing = (Math.abs(mineBefore) >= 90000) !== (Math.abs(mineAfter) >= 90000);
    if (lossCp >= 300 || mateSwing) {
      const bestSan = (() => { const c = new Chess(fens[i]); const m = before.pv?.[0]; if (!m) return ''; const mv = c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); return mv ? mv.san : ''; })();
      turning.push({ moveNo: Math.floor(i / 2) + 1, fen: fens[i], playedSan: sans[i], bestSan,
        pvBestSan: pvToSan(fens[i], before.pv || []), lossCp: Math.round(lossCp),
        category: Math.abs(mineAfter) >= 90000 && mineAfter < 0 ? 'Walked into mate' : lossCp >= 600 ? 'Hanging piece' : 'Big error' });
    }
  }
  turning.sort((a, b) => b.lossCp - a.lossCp);
  const top = turning.slice(0, 6).sort((a, b) => a.moveNo - b.moveNo);
  const flagViews = flags.map(f => {
    const idx = Math.min(f.historyLen ? f.historyLen - 1 : 0, fens.length - 1);
    const r = evals[idx];
    const c = new Chess(f.fen);
    const bestSan = r?.pv?.[0] ? (() => { const m = c.move({ from: r.pv[0].slice(0, 2), to: r.pv[0].slice(2, 4), promotion: r.pv[0][4] }); return m ? m.san : ''; })() : '';
    return { moveNo: f.moveNo, fen: f.fen, bestSan, pvBestSan: pvToSan(f.fen, r?.pv || []) };
  });
  return { id: 'r' + Date.now().toString(36), kind, label, opponent, result, date: date || new Date().toISOString().slice(0, 10),
    sans, startFen, myColor, turningPoints: top, bigErrors: turning.length, flags: flagViews, depth: 10, url };
}
function pvToSan(fen, pv) {
  const c = new Chess(fen); const out = [];
  for (const u of pv.slice(0, 8)) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; out.push(m.san); }
  return out;
}
export function renderReviewInto(container, review) {
  container.innerHTML = `
    <div class="card gold"><h3 class="sub">${esc(review.label || review.opponent || 'Review')}</h3>
    <p class="small">${esc(review.date || '')} · Result: ${esc(review.result || '')} · ${review.sans.length} moves · ${review.bigErrors} big error${review.bigErrors === 1 ? '' : 's'} (your rated baseline is about 2.01 per game) · engine depth ${review.depth}${review.url ? ` · <a href="${esc(review.url)}" target="_blank" rel="noopener">Open the game ↗</a>` : ''}</p>
    ${review.flags && review.flags.length ? `<h3 class="sub">Where you felt unsure</h3>` + review.flags.map((f, i) => `
      <div class="card"><p><b>Move ${f.moveNo}</b> — the engine's move: <b>${esc(f.bestSan || '')}</b></p><div data-flag="${i}"></div></div>`).join('') : ''}
    <h3 class="sub">Turning points</h3>
    ${review.turningPoints.length ? review.turningPoints.map((t, i) => `
      <div class="card"><span class="chip cat">${esc(t.category)}</span>
      <p><b>Move ${t.moveNo}: you played ${esc(t.playedSan)}</b> — cost about ${Math.abs(t.lossCp) >= 9000 ? 'a forced mate' : (Math.round(t.lossCp / 10) / 10) + ' pawns'}. Best was <b>${esc(t.bestSan)}</b>.</p>
      <div data-tp="${i}"></div></div>`).join('') : '<p>No single big error — this one slipped away gradually, or was clean.</p>'}
    </div>`;
  (review.flags || []).forEach((f, i) => makeStepper($(`[data-flag="${i}"]`, container), { fen: f.fen, sans: f.pvBestSan || [], orientation: review.myColor }));
  review.turningPoints.forEach((t, i) => makeStepper($(`[data-tp="${i}"]`, container), { fen: t.fen, sans: t.pvBestSan || [], orientation: review.myColor, caption: `Position before ${esc(t.playedSan)} — step through the best line.` }));
}
function renderPast(container, main) {
  const reviews = store.get('simReviews', []);
  container.innerHTML = reviews.length ? reviews.map(r => `
    <div class="list-row"><span><b>${esc(r.opponent)}</b> · ${esc(r.date)} · ${esc(r.result)} · ${r.sans.length} moves · ${r.bigErrors} big errors</span>
    <span><button class="btn" data-open="${r.id}">Open</button>${r.sans?.length ? `<button class="btn" data-replay="${r.id}">Replay</button>` : ''}</span></div>
    <div data-slot="${r.id}"></div>`).join('') : '<p class="small">No saved sim reviews yet. Finish a game and tap "Review this game".</p>';
  container.onclick = e => {
    const o = e.target.closest('[data-open]'), rp = e.target.closest('[data-replay]');
    const r = reviews.find(x => x.id === (o?.dataset.open || rp?.dataset.replay));
    if (!r) return;
    const slot = $(`[data-slot="${r.id}"]`, container);
    if (o) renderReviewInto(slot, r);
    if (rp) { slot.innerHTML = ''; const d = document.createElement('div'); slot.appendChild(d); makeStepper(d, { fen: r.startFen, sans: r.sans, orientation: r.myColor }); }
  };
}
export function renderRecent(container, main) {
  const reviews = store.get('gameReviews', []);
  container.innerHTML = `
    <div class="card"><h3 class="sub">Review my latest game</h3>
    <p class="small">Fetches your newest finished, not-yet-reviewed standard game from Chess.com and runs the engine pass here in the browser. Progress is checkpointed in this browser — leaving and coming back resumes it.</p>
    <div class="btn-row"><button class="btn primary" id="latest-btn">Review my latest game</button></div>
    <div id="latest-out"></div></div>
    ${reviews.length ? reviews.map(r => `
    <div class="list-row"><span><span class="chip cat">Real game · Chess.com</span> <b>vs ${esc(r.opponent)}</b> · ${esc(r.date)} · ${esc(r.result)} · ${r.turningPoints.length} turning points</span>
    <span><button class="btn" data-open="${r.id}">Open</button>${r.sans?.length ? `<button class="btn" data-replay="${r.id}">Replay</button>` : ''}</span></div>
    <div data-slot="${r.id}"></div>`).join('') : '<p class="small">No real-game reviews saved yet in this browser.</p>'}`;
  $('#latest-btn', container).addEventListener('click', () => startLatestReview($('#latest-out', container), container, main));
  container.onclick = e => {
    const o = e.target.closest('[data-open]'), rp = e.target.closest('[data-replay]');
    if (!o && !rp) return;
    const r = reviews.find(x => x.id === (o?.dataset.open || rp?.dataset.replay));
    if (!r) return;
    const slot = $(`[data-slot="${r.id}"]`, container);
    if (o) renderReviewInto(slot, r);
    if (rp) { slot.innerHTML = ''; const d = document.createElement('div'); slot.appendChild(d); makeStepper(d, { fen: r.startFen, sans: r.sans, orientation: r.myColor }); }
  };
}
export async function startLatestReview(out, container, main) {
  const { runLatestGameReview } = await import('./today.js');
  await runLatestGameReview(out, () => renderRecent(container, main));
}
