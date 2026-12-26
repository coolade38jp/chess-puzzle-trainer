/* Puzzles tab: my-game drills, at-your-level library, and the eight focused modes. */
import { DATA, $, $$, esc, toast, store, getProgress, setProgress, getLog, logAttempt, newAttemptId,
  getModeAttempts, bumpModeAttempt, computeRatings, scheduleNext, drillTheme, drillItemRating,
  makeBoard, boardHtml, makeStepper, engineA, applyUci, glyph } from './app.js';
import { Chess } from '../vendor/chess.js';

export const SOURCES = [
  { id: 'drills', label: 'My game drills', blurb: 'Positions from your own engine-analysed games.' },
  { id: 'library', label: 'At your level', blurb: 'Level-matched library puzzles (Lichess database slice).' },
  { id: 'scan', label: 'Scan practice', blurb: 'Train the fast pre-move scan: tap every enemy piece with a real threat.' },
  { id: 'knight', label: 'Knight early warning', blurb: 'Spot the enemy knight about to infiltrate, and where it lands.' },
  { id: 'castle', label: 'Castle decisions', blurb: 'Positions that turn on whether — and where — to castle.' },
  { id: 'whatchanged', label: 'What changed?', blurb: 'One opponent move: spot everything it just changed.' },
  { id: 'kp', label: 'King and pawn endgames', blurb: 'Decision items plus play-outs. Curriculum set, labelled as such.' },
  { id: 'rook', label: 'Rook endgames', blurb: 'Decision items plus play-outs. Curriculum set, labelled as such.' },
  { id: 'mate', label: 'Mate patterns', blurb: 'Teach cards naming each mating shape, then recognition items.' },
  { id: 'tactics', label: 'Tactics concepts', blurb: 'Motif blocks: teach text, then judged positions.' },
];
export function sourceCount(id) {
  const M = DATA.modes;
  switch (id) {
    case 'drills': return DATA.drills.length;
    case 'library': return DATA.library.length;
    case 'scan': return M.scan.length;
    case 'knight': return M.knightWarnings.length;
    case 'castle': return M.castle.length;
    case 'whatchanged': return M.whatChanged.length;
    case 'kp': return M.kp.length;
    case 'rook': return M.rook.length;
    case 'mate': return M.mateItems.length;
    case 'tactics': return M.tacticsBlocks.reduce((n, b) => n + b.items.length, 0);
  }
  return 0;
}

let cur = { source: 'drills' };
export function renderPuzzles(main, arg) {
  if (arg && SOURCES.some(s => s.id === arg)) cur.source = arg;
  const rail = $('#rail');
  rail.hidden = false;
  rail.innerHTML = `<h3 class="rail-head">Train</h3>` + SOURCES.map(s =>
    `<button class="rail-item ${s.id === cur.source ? 'active' : ''}" data-src="${s.id}"><span>${esc(s.label)}</span><span class="cnt">${sourceCount(s.id)}</span></button>`).join('') +
    `<div style="margin-top:14px"><button class="rail-item" data-src="review"><span>Review due</span><span class="cnt">${dueDrills().length}</span></button>
     <button class="rail-item" data-src="quiet"><span>Quiet positions (in Today sessions)</span><span class="cnt">${DATA.modes.quiet.length}</span></button>
     <button class="rail-item" data-src="conversion"><span>Conversion play-outs (in Play)</span><span class="cnt">${DATA.modes.conversion.length}</span></button></div>`;
  rail.onclick = e => {
    const b = e.target.closest('[data-src]'); if (!b) return;
    if (b.dataset.src === 'review') { cur.source = 'drills'; cur.reviewOnly = true; }
    else if (b.dataset.src === 'quiet' || b.dataset.src === 'conversion') { toast('Served inside Today sessions / Play — see the Today and Sim tabs.'); return; }
    else { cur.source = b.dataset.src; cur.reviewOnly = false; }
    renderPuzzles(main);
  };
  main.innerHTML = `
    <h2 class="page-title">Puzzles</h2>
    <label class="f">Source
      <select id="src-select">${SOURCES.map(s => `<option value="${s.id}" ${s.id === cur.source ? 'selected' : ''}>${esc(s.label)} (${sourceCount(s.id)})</option>`).join('')}</select>
    </label>
    <p class="small">${esc(SOURCES.find(s => s.id === cur.source).blurb)}</p>
    <div id="pz-body"></div>`;
  $('#src-select').addEventListener('change', e => { cur.source = e.target.value; cur.reviewOnly = false; renderPuzzles(main); });
  const body = $('#pz-body');
  if (cur.source === 'drills') renderDrills(body);
  else if (cur.source === 'library') renderLibrary(body);
  else renderMode(body, cur.source);
}

export function dueDrills() {
  const p = getProgress(), now = Date.now();
  return DATA.drills.filter(d => p[d.id] && p[d.id].due && p[d.id].due <= now && !p[d.id].mastered);
}

/* ---------------- drills ---------------- */
let drillState = null;
function drillQueue() {
  const p = getProgress();
  let list = DATA.drills.filter(d =>
    (cur.tier === 'both' || !cur.tier || (d.tier || 1) === +cur.tier) &&
    (!cur.category || d.category === cur.category) &&
    (!cur.phase || d.phase === cur.phase) &&
    (!cur.tag || (d.tags || []).includes(cur.tag)));
  if (cur.reviewOnly) list = list.filter(d => dueDrills().includes(d));
  list.sort((a, b) => {
    const da = p[a.id]?.due && p[a.id].due <= Date.now() ? 0 : 1, db = p[b.id]?.due && p[b.id].due <= Date.now() ? 0 : 1;
    if (da !== db) return da - db;
    return (p[a.id]?.attempts || 0) - (p[b.id]?.attempts || 0);
  });
  return list;
}
function renderDrills(body) {
  const cats = [...new Set(DATA.drills.map(d => d.category))].sort();
  const phases = [...new Set(DATA.drills.map(d => d.phase).filter(Boolean))].sort();
  const tags = [...new Set(DATA.drills.flatMap(d => d.tags || []))].sort();
  body.innerHTML = `
    <div class="btn-row">
      <label class="f" style="flex:1">Tier <select id="f-tier"><option value="both">Both</option><option value="1">Tier 1</option><option value="2">Tier 2</option></select></label>
      <label class="f" style="flex:2">Category <select id="f-cat"><option value="">All categories</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label class="f" style="flex:1">Phase <select id="f-phase"><option value="">All</option>${phases.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label class="f" style="flex:1">Tag <select id="f-tag"><option value="">All</option>${tags.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
    </div>
    <div class="switch-row"><span>Play my mistake first</span><input type="checkbox" id="f-mistake" ${store.get('playMistakeFirst', true) ? 'checked' : ''} style="width:26px;height:26px"></div>
    <div id="drill-slot"></div>`;
  const rerender = () => {
    cur.tier = $('#f-tier').value; cur.category = $('#f-cat').value; cur.phase = $('#f-phase').value; cur.tag = $('#f-tag').value;
    const q = drillQueue();
    drillState = { queue: q, idx: 0 };
    showDrill($('#drill-slot'));
  };
  ['f-tier', 'f-cat', 'f-phase', 'f-tag'].forEach(id => $('#' + id).addEventListener('change', rerender));
  $('#f-mistake').addEventListener('change', e => store.set('playMistakeFirst', e.target.checked));
  if (cur.tier) $('#f-tier').value = cur.tier;
  rerender();
}
export function showDrill(slot, drill, opts = {}) {
  drill = drill || (drillState && drillState.queue[drillState.idx]);
  if (!drill) { slot.innerHTML = `<div class="card"><p>No drills match. ${cur.reviewOnly ? 'Nothing is due for review right now.' : 'Try widening the filters.'}</p></div>`; return; }
  const color = drill.color.toLowerCase();
  const p = getProgress()[drill.id];
  let wrong = 0, hints = 0, solved = false, startTs = Date.now();
  slot.innerHTML = `
    <div class="board-row"><div class="board-pane">
      ${boardHtml('drill-board')}
      <p class="small" style="text-align:center">You are ${esc(drill.color)} · your pieces are at the bottom</p>
    </div><div class="ctx-col">
      <div class="card">
        <span class="chip cat">${esc(drill.category)}</span> ${drill.phase ? `<span class="chip">${esc(drill.phase)}</span>` : ''} ${(drill.tags || []).map(t => `<span class="chip">${esc(t)}</span>`).join(' ')}
        <p><b>From your game vs ${esc(drill.opponent || 'opponent')}</b> · ${esc(drill.date || '')} · move ${drill.move_no}<br>
        <span class="small">${esc(drill.opening || '')} · You ${drill.outcome === 'W' ? 'won' : drill.outcome === 'L' ? 'lost' : 'drew'} this game. ${p ? `Attempted ${p.attempts}× · last: ${esc(p.last || '')}` : 'Not attempted yet.'}</span></p>
        <p>In the game you played <b>${esc(drill.played_san)}</b>. Find the better move.</p>
        <div id="drill-msg"></div>
        <div class="btn-row">
          <button class="btn" id="d-hint">Hint</button>
          <button class="btn" id="d-mistake">Show my mistake</button>
          <button class="btn danger" id="d-giveup">Give up</button>
          <button class="btn primary hidden" id="d-next">Next drill</button>
        </div>
        <div id="drill-after"></div>
      </div>
    </div></div>`;
  const bd = makeBoard($('#drill-board'), { fen: drill.fen, orientation: color, interactive: true,
    onMove: (move, san) => {
      if (solved) return;
      const uci = move.from + move.to + (move.promotion || '');
      if (uci === drill.best_uci) finishDrill(true);
      else {
        wrong++;
        $('#drill-msg').innerHTML = `<div class="verdict bad">Not the move — ${esc(san)} isn't it. ${wrong === 1 ? 'Try again.' : 'Look for forcing moves: checks, captures, threats.'}</div>`;
        bd.setPosition(drill.fen, color);
      }
    }});
  if (store.get('playMistakeFirst', true) && !opts.noAutoplay) {
    setTimeout(() => { if (!solved) { bd.playUci(drill.played_uci); setTimeout(() => { if (!solved) bd.setPosition(drill.fen, color); }, 1400); } }, 500);
  }
  $('#d-mistake').addEventListener('click', () => { bd.playUci(drill.played_uci); setTimeout(() => bd.setPosition(drill.fen, color), 1600); });
  $('#d-hint').addEventListener('click', () => {
    hints++;
    const pieceName = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    const c = new Chess(drill.fen); const from = drill.best_uci.slice(0, 2), to = drill.best_uci.slice(2, 4);
    const pc = c.get(from);
    $('#drill-msg').innerHTML = `<div class="verdict gold">${hints === 1 ? `Hint: your ${pieceName[pc?.type] || 'piece'} on ${from} is the one.` : `Stronger hint: it goes to ${to} — ${esc(drill.best_san)}.`}</div>`;
  });
  $('#d-giveup').addEventListener('click', () => finishDrill(false));
  $('#d-next').addEventListener('click', () => {
    if (opts.onNext) { opts.onNext(); return; }
    drillState.idx++;
    if (drillState.idx >= drillState.queue.length) { drillState.idx = 0; toast('End of the queue — starting over.'); }
    showDrill(slot);
  });
  function finishDrill(ok) {
    solved = true; bd.setInteractive(false);
    const outcome = !ok ? 'failed' : (wrong === 0 && hints === 0 ? 'clean' : 'helped');
    const prog = getProgress(); scheduleNext(prog, drill.id, outcome); setProgress(prog);
    logAttempt({ attemptId: newAttemptId(), id: drill.id, source: 'drill', category: drill.category,
      theme: drillTheme(drill), result: outcome === 'clean' ? 1 : outcome === 'helped' ? 0.5 : 0,
      wrong, hints, ms: Date.now() - startTs, itemRating: drillItemRating(drill) });
    window.dispatchEvent(new Event('ct-ratings'));
    $('#drill-msg').innerHTML = ok
      ? `<div class="verdict good"><b>${esc(drill.best_san)}</b> — correct. ${outcome === 'clean' ? 'Clean solve.' : 'Solved with help.'}</div>`
      : `<div class="verdict bad">The move was <b>${esc(drill.best_san)}</b>.</div>`;
    $('#d-next').classList.remove('hidden');
    $('#d-hint').disabled = true; $('#d-giveup').disabled = true;
    const afterFen = (() => { const c = new Chess(drill.fen); applyUci(c, drill.played_uci); return c.fen(); })();
    $('#drill-after').innerHTML = `
      ${drill.why ? `<p><b>Why ${esc(drill.best_san)}?</b><br>${esc(drill.why)}</p>` : ''}
      ${drill.pv_best_san ? `<h3 class="sub">The engine's line</h3><div data-step="best"></div>` : ''}
      ${drill.pv_after_played_san ? `<h3 class="sub">What your move (${esc(drill.played_san)}) allowed</h3><div data-step="played"></div>` : ''}
      <p class="small">In the game: you played ${esc(drill.played_san)}${drill.actual_reply_san ? `, they answered ${esc(drill.actual_reply_san)}` : ''}. Cost: about ${Math.abs(Math.round((drill.cp_loss || 0) / 100 * 10) / 10)} pawns${drill.mate_in ? ` · mate in ${drill.mate_in}` : ''}. <a href="${esc(drill.url || '#')}" target="_blank" rel="noopener">Open the game ↗</a></p>
      ${drill.setup_fen ? `<h3 class="sub">How this started</h3><div data-step="setup"></div><p class="small">${esc(drill.setup_tell || '')}</p>` : ''}
      <div class="btn-row"><button class="btn" id="d-explore">Analyse with engine (top 3)</button></div><div id="d-explore-out"></div>`;
    if (drill.pv_best_san) makeStepper($('[data-step="best"]'), { fen: drill.fen, sans: drill.pv_best_san, orientation: color });
    if (drill.pv_after_played_san) makeStepper($('[data-step="played"]'), { fen: afterFen, sans: drill.pv_after_played_san.slice(1), orientation: color });
    if (drill.setup_fen) makeStepper($('[data-step="setup"]'), { fen: drill.setup_fen, sans: [], orientation: color });
    $('#d-explore').addEventListener('click', async () => {
      const out = $('#d-explore-out'); out.innerHTML = '<p class="small">Engine thinking…</p>';
      const r = await engineA.analyze(drill.fen, { depth: 14, multipv: 3 });
      out.innerHTML = r.lines.filter(Boolean).map((l, i) => {
        const c = new Chess(drill.fen); const sans = [];
        for (const u of (l.pv || []).slice(0, 6)) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; sans.push(m.san); }
        const ev = l.kind === 'mate' ? `mate in ${Math.abs(l.score)}` : `${l.score > 0 ? '+' : ''}${(l.score / 100).toFixed(2)}`;
        return `<p class="small"><b>Line ${i + 1}</b> (${ev}): ${esc(sans.join(' '))}</p>`;
      }).join('') || '<p class="small">Engine returned no lines.</p>';
    });
    if (opts.onDone) opts.onDone(outcome);
  }
}

/* ---------------- library (At your level) ---------------- */
export const LIB_THEMES = [
  { id: 'mixed', label: 'Mixed', match: null },
  { id: 'mate', label: 'Mate Patterns', match: t => t.some(x => /mate/.test(x)) },
  { id: 'hanging', label: 'Hanging Pieces', match: t => t.includes('hangingPiece') },
  { id: 'fork', label: 'Forks', match: t => t.includes('fork') },
  { id: 'pin', label: 'Pins', match: t => t.includes('pin') },
  { id: 'endgame', label: 'Endgame Technique', match: t => t.includes('endgame') },
  { id: 'opening', label: 'Opening Traps', match: t => t.includes('opening') },
];
function libThemeOf(p) {
  for (const t of LIB_THEMES) if (t.match && t.match(p.themes)) return t;
  return LIB_THEMES[0];
}
function renderLibrary(body) {
  const ratings = computeRatings();
  body.innerHTML = `
    <div class="card"><h3 class="sub">Theme</h3>
    ${LIB_THEMES.map(t => {
      const n = t.id === 'mixed' ? DATA.library.length : DATA.library.filter(p => t.match(p.themes)).length;
      const r = ratings[t.label];
      return `<div class="list-row"><span>${esc(t.label)} <span class="tiny">${n} puzzles${r ? ` · your rating ${r.rating}` : ''}</span></span><button class="btn" data-theme="${t.id}">Train</button></div>`;
    }).join('')}</div><div id="lib-slot"></div>`;
  body.addEventListener('click', e => {
    const b = e.target.closest('[data-theme]'); if (!b) return;
    serveLibrary($('#lib-slot'), b.dataset.theme);
  });
}
function serveLibrary(slot, themeId) {
  const theme = LIB_THEMES.find(t => t.id === themeId);
  const ratings = computeRatings();
  const myR = (ratings[theme.label] || ratings.overall).rating;
  const p = getProgress();
  const pool = DATA.library.filter(x => (themeId === 'mixed' || theme.match(x.themes)) && !p['L' + x.id]);
  let cand = pool.filter(x => Math.abs(x.rating - myR) <= 150);
  if (!cand.length) cand = pool.filter(x => Math.abs(x.rating - myR) <= 250);
  if (!cand.length) cand = pool.filter(x => Math.abs(x.rating - myR) <= 400);
  if (!cand.length) cand = pool;
  if (!cand.length) { slot.innerHTML = '<div class="card"><p>No unattempted puzzles left in this theme in the snapshot slice.</p></div>'; return; }
  const puzzle = cand[Math.floor(Math.random() * cand.length)];
  playLibraryPuzzle(slot, puzzle, theme);
}
function playLibraryPuzzle(slot, puzzle, theme) {
  const moves = puzzle.moves.split(/\s+/);
  const chess0 = new Chess(puzzle.fen);
  const orientation = chess0.turn() === 'w' ? 'black' : 'white'; // after the setup move, solver is to move
  let idx = 0, wrong = 0, hints = 0, done = false; const startTs = Date.now();
  slot.innerHTML = `<div class="board-row"><div class="board-pane">${boardHtml('lib-board')}
    <p class="small" style="text-align:center">Library puzzle · rated ${puzzle.rating} · ${esc(theme.label)}</p></div>
    <div class="ctx-col"><div class="card"><p>Find the best line. Moves are checked against the stored solution.</p>
    <div id="lib-msg"></div>
    <div class="btn-row"><button class="btn" id="l-hint">Hint</button><button class="btn danger" id="l-giveup">Give up</button>
    <button class="btn primary hidden" id="l-next">Next puzzle</button></div></div></div></div>`;
  let curFen = puzzle.fen;
  const bd = makeBoard($('#lib-board'), { fen: puzzle.fen, orientation, interactive: true,
    onMove: (move) => {
      if (done || idx >= moves.length) return;
      const playedUci = move.from + move.to + (move.promotion || '');
      if (playedUci === moves[idx]) {
        idx++;
        if (idx >= moves.length) return finish(true);
        setTimeout(() => { bd.playUci(moves[idx]); idx++; curFen = bd.chess.fen(); if (idx >= moves.length) finish(true); }, 450);
      } else {
        wrong++;
        $('#lib-msg').innerHTML = `<div class="verdict bad">Not the solution move. Try again.</div>`;
        bd.setPosition(curFen, orientation);
      }
    }});
  // play the setup move, then hand over
  setTimeout(() => { bd.playUci(moves[0]); idx = 1; curFen = bd.chess.fen(); }, 600);
  $('#l-hint').addEventListener('click', () => {
    hints++; const want = moves[idx];
    $('#lib-msg').innerHTML = `<div class="verdict gold">Hint: the move starts on ${esc(want.slice(0, 2))}${hints > 1 ? ` and lands on ${esc(want.slice(2, 4))}` : ''}.</div>`;
  });
  $('#l-giveup').addEventListener('click', () => finish(false));
  $('#l-next').addEventListener('click', () => serveLibrary(slot, theme.id));
  function finish(ok) {
    done = true; bd.setInteractive(false);
    const outcome = !ok ? 'failed' : (wrong === 0 && hints === 0 ? 'clean' : 'helped');
    const prog = getProgress(); scheduleNext(prog, 'L' + puzzle.id, outcome); setProgress(prog);
    logAttempt({ attemptId: newAttemptId(), id: 'L' + puzzle.id, source: 'library', category: 'Library',
      theme: theme.label, result: outcome === 'clean' ? 1 : outcome === 'helped' ? 0.5 : 0,
      wrong, hints, ms: Date.now() - startTs, itemRating: puzzle.rating });
    window.dispatchEvent(new Event('ct-ratings'));
    $('#lib-msg').innerHTML = ok ? `<div class="verdict good">Solved — ${outcome}.</div>`
      : `<div class="verdict bad">Solution: ${esc(moves.join(' '))} (UCI).</div>`;
    $('#l-next').classList.remove('hidden');
  }
}
