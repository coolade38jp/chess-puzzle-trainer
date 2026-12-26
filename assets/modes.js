/* Focused trainer modes: scan, castle, knight warnings, what-changed,
   KP/rook endgames, mate patterns, tactics concepts, quiet positions. */
import { DATA, $, $$, esc, toast, getModeAttempts, bumpModeAttempt, makeBoard, boardHtml, makeStepper, engineB } from './app.js';
import { Chess } from '../vendor/chess.js';

function leastAttempted(items, mode) {
  const att = getModeAttempts();
  return [...items].sort((a, b) => (att[`${mode}:${a.id}`] || 0) - (att[`${mode}:${b.id}`] || 0))[0];
}
function modeShell(body, title, note) {
  body.innerHTML = `<div class="card"><h3 class="sub">${esc(title)}</h3>${note ? `<p class="small">${esc(note)}</p>` : ''}<div id="mode-slot"></div></div>`;
  return $('#mode-slot');
}
export function renderMode(body, source) {
  const M = DATA.modes;
  if (source === 'scan') return scanMode(body, M.scan);
  if (source === 'castle') return castleMode(body, M.castle);
  if (source === 'knight') return knightMode(body, M.knightWarnings);
  if (source === 'whatchanged') return whatChangedMode(body, M.whatChanged);
  if (source === 'kp') return endgameMode(body, M.kp, 'King and pawn endgames', 'kp');
  if (source === 'rook') return endgameMode(body, M.rook, 'Rook endgames', 'rook');
  if (source === 'mate') return mateMode(body);
  if (source === 'tactics') return tacticsMode(body);
}

/* ---------- Scan practice ---------- */
function scanMode(body, items) {
  const slot = modeShell(body, 'Scan practice', 'Tap every enemy piece that has a real threat — a check, capture, or discovered attack that actually cashes in against best defence. Then check your scan.');
  const item = leastAttempted(items, 'scan');
  const color = item.color_to_move;
  const enemy = color === 'white' ? 'black' : 'white';
  const selected = new Set();
  let graded = false;
  slot.innerHTML = `${boardHtml('scan-board')}
    <p class="small" style="text-align:center">Move ${item.move_no} · ${esc(item.phase)} · tap the threatening ${enemy} pieces</p>
    <div id="scan-msg"></div>
    <div class="btn-row"><button class="btn primary" id="scan-check">Check my scan</button>
    <button class="btn hidden" id="scan-next">Next position</button></div>
    <div id="scan-after"></div>`;
  const bd = makeBoard($('#scan-board'), { fen: item.fen, orientation: color, interactive: false,
    onSelect: sq => {
      if (graded) return;
      const piece = bd.chess.get(sq);
      if (!piece || piece.color !== (enemy === 'white' ? 'w' : 'b')) return;
      selected.has(sq) ? selected.delete(sq) : selected.add(sq);
      bd.setShapes([...selected].map(s => ({ orig: s, brush: 'yellow' })));
    }});
  $('#scan-check').addEventListener('click', () => {
    graded = true; bumpModeAttempt('scan', item.id);
    const threatSquares = new Set(item.threats.map(t => t.square));
    const missed = item.threats.filter(t => !selected.has(t.square));
    const falseAlarms = [...selected].filter(s => !threatSquares.has(s));
    const exact = missed.length === 0 && falseAlarms.length === 0;
    bd.setShapes([
      ...item.threats.map(t => ({ orig: t.square, brush: selected.has(t.square) ? 'green' : 'red' })),
      ...falseAlarms.map(s => ({ orig: s, brush: 'blue' })),
    ]);
    const safeMap = {};
    for (const sp of [...(item.safe_pieces || []), ...(item.distractors || [])]) safeMap[sp.square] = sp.why_not || sp.reason || '';
    $('#scan-msg').innerHTML = `<div class="verdict ${exact ? 'good' : 'bad'}">
      ${exact ? '<b>Exact scan.</b> You found every real threat and raised no false alarms.' : `<b>Found ${item.threats.length - missed.length} of ${item.threats.length} threats</b>${falseAlarms.length ? ` · ${falseAlarms.length} false alarm${falseAlarms.length > 1 ? 's' : ''}` : ''}.`}
      ${missed.map(t => `<br>Missed: the ${esc(t.piece)} on ${esc(t.square)} — ${esc(t.reason)}`).join('')}
      ${falseAlarms.map(s => `<br>False alarm: ${esc(s)} — ${esc(safeMap[s] || 'It has no check or winning capture next move.')}`).join('')}
      </div>
      <p class="small">${esc(item.what_happened || '')}</p>`;
    $('#scan-next').classList.remove('hidden');
    if (item.consequence) {
      const div = document.createElement('div');
      div.innerHTML = '<h3 class="sub">How it played out</h3>';
      $('#scan-after').appendChild(div);
      makeStepper(div, { fen: item.consequence.fens[0], sans: item.consequence.moves_san, orientation: color,
        caption: esc(item.consequence.final_note || '') });
    }
  });
  $('#scan-next').addEventListener('click', () => scanMode(body, items));
}

/* ---------- Castle decisions ---------- */
function castleMode(body, items) {
  const slot = modeShell(body, 'Castle decisions', 'Three choices on every position: castle kingside, castle queenside, or don\'t castle yet.');
  const item = leastAttempted(items, 'castle');
  const color = item.color_to_move;
  slot.innerHTML = `${boardHtml('castle-board')}
    <p class="small" style="text-align:center">Move ${item.move_no} · ${color} to move${item.game ? ` · vs ${esc(item.game.opponent || '')} ${esc(item.game.date || '')}` : ' · Pattern position — not from your games'}</p>
    <div class="btn-row" style="justify-content:center">
      <button class="btn" data-c="kingside">Castle kingside</button>
      <button class="btn" data-c="queenside">Castle queenside</button>
      <button class="btn" data-c="wait">Don't castle yet</button>
    </div>
    <div id="castle-msg"></div>
    <div class="btn-row"><button class="btn primary hidden" id="castle-next">Next position</button></div>`;
  makeBoard($('#castle-board'), { fen: item.fen, orientation: color, interactive: false });
  slot.addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (!b || b.disabled) return;
    const pick = b.dataset.c;
    bumpModeAttempt('castle', item.id);
    const ok = item.correct.includes(pick);
    const opt = item.options[pick];
    $$('#mode-slot [data-c]').forEach(x => x.disabled = true);
    $('#castle-msg').innerHTML = `<div class="verdict ${ok ? 'good' : 'bad'}">
      ${ok ? '<b>Correct.</b>' : `<b>Not this time.</b> The answer was: ${item.correct.map(c => c === 'wait' ? "don't castle yet" : 'castle ' + c).join(' or ')}.`}
      ${opt ? `<br>Castling ${pick === 'wait' ? 'later' : pick} here: ${opt.legal === false ? 'not legal in this position.' : `engine eval ${opt.eval != null ? (opt.eval / 100).toFixed(2) : '—'} (your perspective).`}` : ''}
      </div><p>${esc(item.explanation || '')}</p>
      ${item.what_happened ? `<p class="small">In the game: ${esc(item.what_happened)}</p>` : ''}`;
    $('#castle-next').classList.remove('hidden');
  });
  $('#castle-next').addEventListener('click', () => castleMode(body, items));
}

/* ---------- Knight early warning ---------- */
function knightMode(body, items) {
  const slot = modeShell(body, 'Knight early warning', 'An enemy knight is about to jump deep into your position. Tap the knight, then tap the square it lands on.');
  const item = leastAttempted(items, 'knight');
  const color = item.color_to_move;
  let firstTap = null, doneFlag = false;
  slot.innerHTML = `${boardHtml('knight-board')}
    <p class="small" style="text-align:center">Move ${item.move_no} · you are ${color}</p>
    <div id="knight-msg"><p class="small">First tap: the incoming knight.</p></div>
    <div class="btn-row"><button class="btn primary hidden" id="knight-next">Next warning</button></div>
    <div id="knight-after"></div>`;
  const bd = makeBoard($('#knight-board'), { fen: item.fen, orientation: color, interactive: false,
    onSelect: sq => {
      if (doneFlag) return;
      if (!firstTap) {
        firstTap = sq;
        bd.setShapes([{ orig: sq, brush: 'yellow' }]);
        $('#knight-msg').innerHTML = `<p class="small">${sq === item.knight_square ? 'That\'s the knight. Now tap where it lands.' : 'That\'s a piece, but not the incoming knight. Tap the knight first.'}</p>`;
        if (sq !== item.knight_square) firstTap = null;
        return;
      }
      doneFlag = true; bumpModeAttempt('knight', item.id);
      const okKnight = firstTap === item.knight_square, okLand = sq === item.landing_square;
      const route = item.route || [item.knight_square, item.landing_square];
      bd.setShapes(route.slice(0, -1).map((s, i) => ({ orig: s, dest: route[i + 1], brush: okKnight && okLand ? 'green' : 'red', lineWidth: 10 })));
      $('#knight-msg').innerHTML = `<div class="verdict ${okKnight && okLand ? 'good' : 'bad'}">
        ${okKnight && okLand ? '<b>Spotted.</b>' : `<b>The knight on ${esc(item.knight_square)} lands on ${esc(item.landing_square)}.</b>`}
        <br>Best defence: <b>${esc(item.best_san)}</b> — ${esc(item.preventive_idea || '')}
        </div><p class="small">${esc(item.what_it_did || '')}</p>`;
      $('#knight-next').classList.remove('hidden');
    }});
  $('#knight-next').addEventListener('click', () => knightMode(body, items));
}

/* ---------- What changed? ---------- */
const WC_GENERIC = [
  { type: 'gave_check', text: 'The move gave check.' },
  { type: 'captured', text: 'The move captured a piece.' },
  { type: 'quiet', text: 'Nothing important changed — it was a quiet move.' },
];
function whatChangedMode(body, items) {
  const slot = modeShell(body, 'What changed?', 'Watch their last move, then tick everything it changed: what it attacks now, what line it opened, what it stopped defending.');
  const item = leastAttempted(items, 'whatchanged');
  const meWhite = item.me_white;
  slot.innerHTML = `${boardHtml('wc-board')}
    <p class="small" style="text-align:center">vs ${esc(item.opponent || 'opponent')} · ${esc(item.date || '')} · they played <b>${esc(item.opp_move_san)}</b></p>
    <div class="btn-row"><button class="btn" id="wc-play">▶ Play their move again</button></div>
    <div id="wc-opts"></div>
    <div id="wc-msg"></div>
    <div class="btn-row"><button class="btn primary" id="wc-check">Check</button>
    <button class="btn primary hidden" id="wc-next">Next</button></div>`;
  const bd = makeBoard($('#wc-board'), { fen: item.fen_before, orientation: meWhite ? 'white' : 'black', interactive: false });
  const playMove = () => { bd.setPosition(item.fen_before, meWhite ? 'white' : 'black'); setTimeout(() => bd.playUci(item.opp_move_uci), 350); };
  setTimeout(playMove, 400);
  $('#wc-play').addEventListener('click', playMove);
  const realTypes = new Set(item.changes.map(c => c.type));
  const distractors = WC_GENERIC.filter(g => g.type === 'quiet' ? item.changes.length > 0 : !realTypes.has(g.type)).slice(0, 2);
  const options = [
    ...item.changes.map((c, i) => ({ key: 'r' + i, text: c.text, real: true })),
    ...distractors.map((g, i) => ({ key: 'd' + i, text: g.text, real: false })),
  ].sort(() => Math.random() - 0.5);
  const t0 = Date.now();
  $('#wc-opts').innerHTML = options.map(o => `<label class="switch-row"><span>${esc(o.text)}</span><input type="checkbox" data-k="${o.key}" data-real="${o.real}" style="width:26px;height:26px"></label>`).join('');
  $('#wc-check').addEventListener('click', () => {
    bumpModeAttempt('whatchanged', item.id);
    const checked = $$('#wc-opts input:checked');
    const wrongPick = checked.some(i => i.dataset.real !== 'true');
    const missed = options.filter(o => o.real && !checked.some(i => i.dataset.k === o.key));
    const exact = !wrongPick && missed.length === 0;
    const secs = Math.round((Date.now() - t0) / 1000);
    $('#wc-msg').innerHTML = `<div class="verdict ${exact ? 'good' : 'bad'}">
      ${exact ? '<b>Complete.</b>' : '<b>Not quite.</b>'} You took ${secs}s.
      ${missed.length ? `<br>Missed: ${missed.map(m => esc(m.text)).join(' ')}` : ''}
      ${item.his_error ? `<br>What you played next in the game: ${esc(item.his_error.played)} — the engine wanted ${esc(item.his_error.best)} (cost about ${Math.round(item.his_error.loss_cp / 100 * 10) / 10} pawns).` : '<br>Control position: no big error followed — spotting "nothing" correctly is the skill.'}
      </div>`;
    $('#wc-next').classList.remove('hidden'); $('#wc-check').disabled = true;
  });
  $('#wc-next').addEventListener('click', () => whatChangedMode(body, items));
}

/* ---------- Endgame modes (KP + Rook): decisions + play-outs ---------- */
function endgameMode(body, items, title, modeKey) {
  const slot = modeShell(body, title, 'Curriculum set built from verified reference studies, matched to your weaknesses — labelled as curriculum, not positions from your games.');
  const item = leastAttempted(items, modeKey);
  const color = item.color_to_move;
  slot.innerHTML = `
    <p><span class="chip cat">${esc(item.theme || '')}</span> <span class="chip">${item.kind === 'decision' ? 'Decision' : 'Play-out'}</span></p>
    <p>${esc(item.goal || '')}</p>
    ${boardHtml('eg-board')}
    <p class="small" style="text-align:center">${esc(item.chapter_title || '')}</p>
    <div id="eg-msg"></div>
    <div class="btn-row"><button class="btn primary hidden" id="eg-next">Next item</button></div>
    <div id="eg-after"></div>`;
  if (item.kind === 'decision') {
    let doneFlag = false;
    const bd = makeBoard($('#eg-board'), { fen: item.fen, orientation: color, interactive: true,
      onMove: (move, san) => {
        if (doneFlag) return;
        const uci = move.from + move.to + (move.promotion || '');
        const acceptable = item.acceptable_uci || [item.engine_best_uci, item.study_first_move_uci].filter(Boolean);
        const isBest = uci === item.engine_best_uci;
        doneFlag = true; bumpModeAttempt(modeKey, item.id); bd.setInteractive(false);
        const ok = acceptable.includes(uci);
        $('#eg-msg').innerHTML = `<div class="verdict ${ok ? 'good' : 'bad'}">
          ${ok ? (isBest ? `<b>${esc(san)} — the engine's first choice.</b>` : `<b>${esc(san)} — that also holds the goal.</b> The engine's first choice was ${esc(item.engine_best_san)}; another move that achieves the same result is fine.`) : `<b>${esc(san)} doesn't hold it.</b> The move was ${esc(item.engine_best_san)}.`}
          </div>`;
        showEgAfter(item); $('#eg-next').classList.remove('hidden');
      }});
  } else {
    // play-out vs the bundled engine (shared Sim engine), goal-class graded
    playOut($('#eg-board'), item, modeKey, () => { showEgAfter(item); $('#eg-next').classList.remove('hidden'); });
  }
  $('#eg-next').addEventListener('click', () => endgameMode(body, items, title, modeKey));
  function showEgAfter(item) {
    $('#eg-after').innerHTML = item.study_comment ? `<details class="card"><summary>Study notes</summary><p class="small" style="white-space:pre-wrap">${esc(item.study_comment.slice(0, 1200))}</p></details>` : '';
  }
}
export async function playOut(boardEl, item, modeKey, onDone) {
  const color = item.color_to_move;
  const goalClass = item.goal_class || 'win';
  const msgId = 'eg-msg';
  let over = false;
  const finish = txt => { if (!over) { over = true; bumpModeAttempt(modeKey, item.id); document.getElementById(msgId).innerHTML = txt; onDone && onDone(); } };
  const bd2 = makeBoard(boardEl, { fen: item.fen, orientation: color, interactive: true,
    onMove: async () => {
      if (over) return;
      const c = bd2.chess;
      if (c.isCheckmate()) return finish(`<div class="verdict good"><b>Checkmate.</b> ${goalClass === 'win' ? 'Converted.' : 'The engine mated you — the draw was there to hold.'}</div>`);
      if (c.isDraw() || c.isStalemate()) return finish(`<div class="verdict ${goalClass === 'draw' ? 'good' : 'gold'}"><b>Draw.</b> ${goalClass === 'draw' ? 'Held — that was the goal.' : 'Slipped to a draw.'}</div>`);
      const r = await engineB.bestLine(c.fen(), { depth: 14, movetime: 600 });
      if (r.bestmove) { bd2.playUci(r.bestmove); }
      const c2 = bd2.chess;
      if (c2.isCheckmate()) return finish(`<div class="verdict ${goalClass === 'win' ? 'good' : 'bad'}"><b>Checkmate.</b></div>`);
      if (c2.isDraw() || c2.isStalemate()) return finish(`<div class="verdict ${goalClass === 'draw' ? 'good' : 'gold'}"><b>Draw.</b> ${goalClass === 'draw' ? 'Held.' : 'Slipped to a draw.'}</div>`);
      // adjudicate long play-outs by engine eval
      if (c2.moveNumber() > 40) {
        const ev = await engineB.bestLine(c2.fen(), { depth: 12 });
        const mine = ev.evalCp; // user is side to move here, eval is already their POV
        const won = mine > 150, drawn = Math.abs(mine) <= 150;
        finish(`<div class="verdict ${won ? 'good' : drawn ? 'gold' : 'bad'}"><b>Adjudicated by the engine:</b> ${won ? 'you are winning — converted.' : drawn ? 'level — ' + (goalClass === 'draw' ? 'held.' : 'slipped.') : 'the advantage is gone.'}</div>`);
      }
    }});
  return bd2;
}

/* ---------- Mate patterns ---------- */
function mateMode(body) {
  const M = DATA.modes;
  const slot = modeShell(body, 'Mate patterns', 'Teach cards first: each pattern names the shape. Then recognition items, judged against engine-verified mating moves. In your own games, your mates by pattern: ' +
    Object.entries(M.mateOwnCounts || {}).map(([k, v]) => `${k} ${v}`).join(' · '));
  const item = leastAttempted(M.mateItems, 'mate');
  slot.innerHTML = `
    <div id="mate-cards" class="btn-row">${M.mateTeach.map((c, i) => `<button class="btn" data-card="${i}">${esc(c.pattern)}</button>`).join('')}</div>
    <div id="mate-card-slot"></div>
    <h3 class="sub" style="margin-top:16px">Recognition: ${esc(item.pattern)}</h3>
    ${boardHtml('mate-board')}
    <p class="small" style="text-align:center">${item.color_to_move} to move · mate in ${item.mate_in_moves}</p>
    <div id="mate-msg"></div>
    <div class="btn-row"><button class="btn primary hidden" id="mate-next">Next item</button></div>`;
  $$('#mate-cards [data-card]').forEach(b => b.addEventListener('click', () => {
    const card = M.mateTeach[+b.dataset.card];
    const div = $('#mate-card-slot');
    div.innerHTML = `<div class="card gold"><h3 class="sub">${esc(card.pattern)}</h3><p>${esc(card.shape)}</p><div data-tc></div></div>`;
    makeStepper($('[data-tc]', div), { fen: card.example_fen, sans: [], orientation: 'white', caption: `The finished shape — the mating move was ${esc(card.mating_move_san || '')}.` });
  }));
  let doneFlag = false;
  const bd = makeBoard($('#mate-board'), { fen: item.fen, orientation: item.color_to_move, interactive: true,
    onMove: (move, san) => {
      if (doneFlag) return;
      const uci = move.from + move.to + (move.promotion || '');
      doneFlag = true; bumpModeAttempt('mate', item.id); bd.setInteractive(false);
      const ok = (item.acceptable_uci || []).includes(uci);
      $('#mate-msg').innerHTML = `<div class="verdict ${ok ? 'good' : 'bad'}">${ok ? `<b>${esc(san)} — mate delivered.</b> That's the ${esc(item.pattern)} shape.` : `<b>${esc(san)} isn't the mate.</b> The mating move was ${esc(item.mating_move_san)} — the ${esc(item.pattern)} shape.`}</div>
      ${item.study_comment ? `<p class="small">${esc(item.study_comment.slice(0, 500))}</p>` : ''}`;
      $('#mate-next').classList.remove('hidden');
    }});
  $('#mate-next').addEventListener('click', () => mateMode(body));
}

/* ---------- Tactics concepts ---------- */
function tacticsMode(body) {
  const M = DATA.modes;
  const slot = modeShell(body, 'Tactics concepts', 'One motif at a time: read the teach card, then solve its positions. Judged against the engine-verified acceptable-move set.');
  const blockIdx = +(localStorage.getItem('ct1.tacticsBlock') || 0) % M.tacticsBlocks.length;
  const block = M.tacticsBlocks[blockIdx];
  const item = leastAttempted(block.items, 'tactics');
  slot.innerHTML = `
    <div class="btn-row">${M.tacticsBlocks.map((b, i) => `<button class="btn ${i === blockIdx ? 'primary' : ''}" data-block="${i}">${esc(b.motif)}</button>`).join('')}</div>
    <div class="card gold"><h3 class="sub">${esc(block.motif)}</h3><p>${esc(block.teach)}</p></div>
    ${boardHtml('tac-board')}
    <p class="small" style="text-align:center">${esc(item.note || '')}</p>
    <div id="tac-msg"></div>
    <div class="btn-row"><button class="btn primary hidden" id="tac-next">Next position</button></div>`;
  $$('#mode-slot [data-block]').forEach(b => b.addEventListener('click', () => { localStorage.setItem('ct1.tacticsBlock', b.dataset.block); tacticsMode(body); }));
  let doneFlag = false;
  const bd = makeBoard($('#tac-board'), { fen: item.fen, orientation: item.color_to_move, interactive: true,
    onMove: (move, san) => {
      if (doneFlag) return;
      const uci = move.from + move.to + (move.promotion || '');
      doneFlag = true; bumpModeAttempt('tactics', item.id); bd.setInteractive(false);
      const ok = (item.acceptable_uci || []).includes(uci);
      const isBest = uci === item.engine_best_uci;
      $('#tac-msg').innerHTML = `<div class="verdict ${ok ? 'good' : 'bad'}">${ok ? (isBest ? `<b>${esc(san)} — the engine's first choice.</b>` : `<b>${esc(san)} works.</b> The engine's first choice was ${esc(item.engine_best_san)}; yours achieves the same.` ) : `<b>${esc(san)} doesn't cash in.</b> The move was ${esc(item.engine_best_san)}.`} ${esc(item.note || '')}</div>`;
      $('#tac-next').classList.remove('hidden');
    }});
  $('#tac-next').addEventListener('click', () => tacticsMode(body));
}

/* ---------- Quiet positions (Today sessions only) ---------- */
export function quietHtml(container, item, onDone) {
  container.innerHTML = `${boardHtml('quiet-board')}
    <p class="small" style="text-align:center">Quiet position · move ${item.move_no} · no tactic — find a sound move</p>
    <div id="quiet-msg"></div>`;
  let doneFlag = false;
  const bd = makeBoard($('#quiet-board', container), { fen: item.fen, orientation: item.color_to_move, interactive: true,
    onMove: (move, san) => {
      if (doneFlag) return;
      doneFlag = true; bd.setInteractive(false);
      const uci = move.from + move.to + (move.promotion || '');
      const top = item.candidate_moves_top4 || [];
      const mine = top.find(t => t.uci === uci);
      const best = top[0];
      const sgn = item.color_to_move === 'black' ? -1 : 1; // stored evals are White-POV
      const inBand = mine && ((best.eval_cp - mine.eval_cp) * sgn) <= 60;
      $('#quiet-msg', container).innerHTML = `<div class="verdict ${inBand ? 'good' : 'gold'}">
        ${inBand ? `<b>${esc(san)} — inside the engine's band.</b> Quiet positions reward not making things worse.` : `<b>${esc(san)} gives back too much here.</b> The engine's move was ${esc(best?.san || '')}.`}
        <br><span class="small">In the game you played ${esc(item.played_move?.san || '')} (cost ${item.played_move?.eval_loss_cp_vs_best ?? 0}cp vs best — quiet indeed).</span></div>`;
      onDone && onDone(inBand ? 'clean' : 'helped');
    }});
}
