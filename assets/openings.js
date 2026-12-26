/* Openings tab: repertoire cards, reference lines (learn-only), AWBY. */
import { DATA, $, $$, esc, store, makeBoard, boardHtml, makeStepper } from './app.js';
import { Chess } from '../vendor/chess.js';

export const OPENINGS = [
  { id: 'london', name: 'London System', side: 'white', role: 'Home base', record: '10 rated games · 50.0%',
    blurb: 'Your home base as White. Bishop out early, the same calm structure almost every game, and your most reliable results.',
    theory: 'Theory check: the London asks little and risks less. Your errors in it come later (median first big error move 17 in the rated sample) — the opening is doing its job; the middlegame scan is the work.' },
  { id: 'stonewall', name: 'Stonewall', side: 'white', role: 'Weapon', record: '7 rated games · 42.9%',
    blurb: 'The surprise weapon from the London setup against passive Black: pawns on the dark-square wall, bishop behind them, kingside attack.',
    theory: 'Theory check: your Stonewall first errors come earliest of any White system (median move 11). The structure is fine; the early skirmishes need the landing-square question before you commit the wall.' },
  { id: 'catalan', name: 'Catalan', side: 'white', role: 'Rotating', record: '10 rated games · 60.0% — your best-scoring White system',
    blurb: 'A regular rotating opening (not a trial): fianchetto the king\'s bishop, pressure the long diagonal, and play for the c-file and the center break.',
    theory: 'Theory check: you have never faced the textbook Catalan tabiya (0 of 10). What you actually face: …dxc4 in half your games (you score 3W–0L–1D there — you handle it best), early …Bf5, and …Nc6 Tango pressure. Prep is weighted to those, in that order. Your early Qc2 recapture habit (3 of 10, no masters precedent) stays — it is your move, flagged as your choice.' },
  { id: 'italian', name: 'Italian Game', side: 'white', role: 'Parked', record: 'Parked — behind London and Catalan',
    blurb: 'Parked. The quiet build (c3, d3, the knight tour) is taught in the reference lines if you ever unpark it.',
    theory: 'Theory check: none active while parked.' },
  { id: 'scandinavian', name: 'Scandinavian Defense', side: 'black', role: 'Default vs 1.e4', record: '25 rated games · 62.0%',
    blurb: 'Your default against 1.e4. Queen takes back, queen retreats with tempo questions, and a solid structure you know well.',
    theory: 'Theory check: in your rated Scandinavian games with a big error, the first error lands by move 15 in 76% of them (median move 12) and is a piece-awareness error in 14 of 17. The fix is the landing-square question in the early skirmishes, not more theory.' },
  { id: 'carokann', name: 'Caro-Kann', side: 'black', role: 'Solid mode', record: '12 rated games · 62.5%',
    blurb: 'Solid mode against 1.e4, on three triggers only: opponent rated ~100+ above you, a rematch against someone who just beat your Scandinavian, or when a draw is a fine result. Every time vs oddtrails.',
    theory: 'Theory check: the Advance variation is where oddtrails\' version of this gets coached hardest — guard rules apply there too.' },
  { id: 'kid', name: "King's Indian Defense", side: 'black', role: 'Every time vs 1.d4', record: '10 rated games · 60.0%',
    blurb: 'Your answer to 1.d4, 1.c4 and 1.Nf3, every time: fianchetto, castle, and play for the kingside pawn break with your army behind it.',
    theory: 'Theory check: the …f5 break in front of your own castled king is the plan when it comes with your pieces behind it — the exception to the usual king-safety caution, and it is yours.' },
];

const getOpeningProgress = () => store.get('openingProgress', {});
const getAwbyProgress = () => store.get('awbyProgress', {});

export function renderOpenings(main) {
  const rail = $('#rail'); rail.hidden = false;
  rail.innerHTML = `<h3 class="rail-head">Repertoire</h3>` +
    OPENINGS.map(o => `<button class="rail-item" data-jump="${o.id}"><span>${esc(o.name)} <span class="tiny">${esc(o.role)}</span></span></button>`).join('') +
    `<button class="rail-item" data-jump="awby"><span>Against what beat you</span><span class="cnt">${DATA.awby.length}</span></button>
     <p class="tiny" style="padding:8px 6px">Reference lines: ${DATA['opening-reference-lines'].reduce((n, r) => n + r.lines.length, 0)} learn-only lines from public studies. Reference — not adopted; your repertoire stays yours.</p>`;
  rail.onclick = e => {
    const b = e.target.closest('[data-jump]'); if (!b) return;
    document.getElementById('op-' + b.dataset.jump)?.scrollIntoView({ behavior: 'smooth' });
  };
  const prog = getOpeningProgress();
  const dueLines = [];
  main.innerHTML = `
    <button class="btn" id="awby-jump" style="width:100%;min-height:48px;background:var(--surface-alt)">What beat me ↓</button>
    <h2 class="page-title" style="margin-top:14px">Openings</h2>
    <div id="op-review"></div>
    <h2 class="sec">As White</h2>
    ${OPENINGS.filter(o => o.side === 'white').map(o => openingCard(o, prog)).join('')}
    <h2 class="sec">As Black</h2>
    ${OPENINGS.filter(o => o.side === 'black').map(o => openingCard(o, prog)).join('')}
    <div class="card"><h3 class="sub">Progress & resets</h3>
      <p class="small">Opening-line progress and AWBY progress live in separate stores; resetting one never touches the other.</p>
      <div class="btn-row"><button class="btn danger" id="op-reset">Reset opening progress</button>
      <button class="btn danger" id="awby-reset">Reset AWBY progress</button></div></div>
    <h2 class="sec" id="op-awby">Against what beat you</h2>
    <p class="small">Lines that start where your real games broke — the first move costing ~3+ pawns in the opening. Learn the correct line, then test yourself.</p>
    <div id="awby-list"></div>`;
  $('#awby-jump').addEventListener('click', () => $('#op-awby').scrollIntoView({ behavior: 'smooth' }));
  $('#op-reset').addEventListener('click', () => { if (confirm('Reset all opening-line progress? AWBY progress is not touched.')) { store.del('openingProgress'); renderOpenings(main); } });
  $('#awby-reset').addEventListener('click', () => { if (confirm('Reset all AWBY progress? Opening progress is not touched.')) { store.del('awbyProgress'); renderOpenings(main); } });
  // reference-line boards are rendered lazily when a card is opened
  $$('details.opening').forEach(d => d.addEventListener('toggle', () => {
    if (d.open) renderRefLines(d);
  }));
  renderAwby($('#awby-list'));
}
function openingCard(o) {
  const refs = DATA['opening-reference-lines'].find(r => r.opening === o.name);
  return `<details class="card opening" id="op-${o.id}" data-opening="${o.id}">
    <summary><span style="font-family:var(--serif);font-size:19px">${esc(o.name)}</span><span class="role-pill">${esc(o.role)}</span>
    <div class="small">${esc(o.record)}</div></summary>
    <p>${esc(o.blurb)}</p>
    <div class="lesson-box"><b>Theory check</b><br>${esc(o.theory)}</div>
    ${refs ? `<h3 class="sub">Reference lines <span class="tiny">(learn-only · source: ${esc(refs.source_file.replace('.pgn', ''))})</span></h3><div class="ref-lines" data-refs="${esc(o.name)}"></div>` : '<p class="small">No reference lines held for this opening.</p>'}
  </details>`;
}
function renderRefLines(detailsEl) {
  const slot = $('.ref-lines', detailsEl);
  if (!slot || slot.dataset.done) return;
  slot.dataset.done = '1';
  const refs = DATA['opening-reference-lines'].find(r => r.opening === slot.dataset.refs);
  slot.innerHTML = refs.lines.map((l, i) => `<div class="card"><b>${esc(l.title)}</b><div data-ref="${i}"></div></div>`).join('');
  refs.lines.forEach((l, i) => {
    makeStepper($(`[data-ref="${i}"]`, slot), { fen: l.start_fen, sans: l.moves, orientation: 'white' });
  });
}

/* ---------------- AWBY ---------------- */
function renderAwby(container) {
  const prog = getAwbyProgress();
  const groups = {};
  for (const l of DATA.awby) (groups[l.group] = groups[l.group] || []).push(l);
  container.innerHTML = Object.entries(groups).map(([g, lines]) => `
    <h3 class="sub" style="margin-top:14px">${esc(g)}</h3>
    ${lines.map(l => {
      const p = prog[l.id];
      const chip = !p ? '<span class="chip">Not tested</span>' : p.status === 'passed' ? '<span class="chip pass">Passed</span>' : p.status === 'missed' ? '<span class="chip miss">Missed</span>' : '<span class="chip due">Due for review</span>';
      return `<details class="card" data-awby="${l.id}">
      <summary><b>${esc(l.defense_label)}</b> · ${esc(l.opponent)} · ${esc(l.date)} · ${esc(l.category)} ${chip}
      <div class="small">${esc(l.event_context || '')}</div></summary>
      <div data-awby-body></div></details>`;
    }).join('')}`).join('');
  $$('details[data-awby]', container).forEach(d => d.addEventListener('toggle', () => {
    if (d.open) awbyBody(d);
  }));
}
function awbyBody(detailsEl) {
  const body = $('[data-awby-body]', detailsEl);
  if (!body || body.dataset.done) return;
  body.dataset.done = '1';
  const line = DATA.awby.find(l => l.id === detailsEl.dataset.awby);
  const orientation = line.side.toLowerCase();
  body.innerHTML = `
    <p class="small">The game reached this position; you played <b>${esc(line.played_san)}</b>. ${esc(line.cost_text || '')}</p>
    ${boardHtml('awby-board-' + line.id)}
    <div class="btn-row">
      <button class="btn" data-m="learn">Learn</button>
      <button class="btn" data-m="correct">Correct line</button>
      <button class="btn primary" data-m="test">Test</button>
    </div>
    <div data-awby-play></div>`;
  const bd = makeBoard($('#awby-board-' + line.id), { fen: line.fen_before, orientation, interactive: false });
  const play = $('[data-awby-play]', body);
  $$('[data-m]', body).forEach(b => b.addEventListener('click', () => {
    const mode = b.dataset.m;
    if (mode === 'learn') {
      play.innerHTML = '<div data-l></div>';
      makeStepper($('[data-l]', play), { fen: line.fen_before, sans: line.pv_san, orientation, caption: `The correct line starts with ${esc(line.taught_move)}.` });
    } else if (mode === 'correct') {
      play.innerHTML = `<p><b>Correct line:</b> ${esc(line.pv_san.join(' '))}</p><div data-l></div>`;
      makeStepper($('[data-l]', play), { fen: line.fen_before, sans: line.pv_san, orientation });
    } else {
      awbyTest(play, line, bd);
    }
  }));
}
function awbyTest(play, line, bd) {
  // pv_san alternates: his move, opponent reply, his move... his moves = test_moves
  const pv = line.pv_san;
  let ply = 0, misses = 0, doneFlag = false;
  play.innerHTML = `<p><b>Test:</b> find your moves. The opponent's replies play automatically.</p><div data-tmsg></div>`;
  bd.setPosition(line.fen_before, line.side.toLowerCase());
  bd.setInteractive(true);
  // rebind: makeBoard's onMove isn't set; use a fresh board with handler
  play.insertAdjacentHTML('afterbegin', '');
  const boardEl = bd.api.getFen ? null : null;
  // Simpler: attach via a new board instance on the same element
  const fresh = makeBoard(document.querySelector(`#awby-board-${line.id}`), { fen: line.fen_before, orientation: line.side.toLowerCase(), interactive: true,
    onMove: (move) => {
      if (doneFlag) return;
      const expectedSan = pv[ply];
      const c = fresh.chess;
      // the move was already applied by the board; compare its SAN by replaying
      const hist = c.history();
      const playedSan = hist[hist.length - 1];
      if (playedSan === expectedSan) {
        ply++;
        if (ply >= pv.length) return finishTest(true);
        setTimeout(() => { fresh.playUci(uciOf(c, pv[ply])); ply++; if (ply >= pv.length) finishTest(true); }, 450);
      } else {
        misses++;
        $('[data-tmsg]', play).innerHTML = `<div class="verdict bad">${esc(playedSan)} isn't the line. ${misses >= 2 ? 'Marked for review.' : 'One more try.'}</div>`;
        // undo the wrong move
        c.undo(); fresh.setPosition(c.fen(), line.side.toLowerCase());
        if (misses >= 2) finishTest(false);
      }
    }});
  function uciOf(chess, san) { const m = chess.move(san, { strict: false }); const u = m.from + m.to + (m.promotion || ''); chess.undo(); return u; }
  function finishTest(passed) {
    doneFlag = true; fresh.setInteractive(false);
    const prog = getAwbyProgress();
    prog[line.id] = { status: passed ? 'passed' : 'missed', due: Date.now() + (passed ? 7 : 1) * 86400000, misses, ts: Date.now() };
    store.set('awbyProgress', prog);
    $('[data-tmsg]', play).innerHTML = `<div class="verdict ${passed ? 'good' : 'bad'}">${passed ? '<b>Line passed.</b> Due again in a week.' : `<b>The line was:</b> ${esc(pv.join(' '))} — due again tomorrow.`}</div>`;
  }
}
