/* Recent Losses: snapshot coaching page + browser refresh job. */
import { DATA, $, $$, esc, toast, store, makeBoard, boardHtml, makeStepper, engineA, updateReviewPill } from './app.js';
import { Chess } from '../vendor/chess.js';

const USERNAME = 'coolade32';
const getSnapshot = () => store.get('recentLossesSnapshot', null) || DATA.recentLossesBase;
const getAttempts = () => store.get('recentLossAttempts', {});

export function renderLosses(main) {
  const rail = $('#rail'); rail.hidden = true;
  const snap = getSnapshot();
  const attempts = getAttempts();
  main.innerHTML = `
    <div class="read-col">
    <h2 class="page-title">Recent Losses</h2>
    <p class="small">Your 5 most recent rated losses, as of ${esc(snap.as_of)}. Find the move first — two tries — then see what you played and what you should have played.</p>
    <div class="btn-row"><button class="btn primary" id="rl-refresh">Refresh</button></div>
    <div id="rl-job"></div>
    ${snap.games.map((g, gi) => `
      <div class="card"><h3 class="sub">vs ${esc(g.opponent)} (${g.opponent_rating})</h3>
      <p class="small">${esc(g.date)} · You were ${esc(g.color)} · ${esc(g.time_class)} · ${esc(g.result)} · <a href="${esc(g.url)}" target="_blank" rel="noopener">Open the game ↗</a></p>
      ${g.turning_points && g.turning_points.length ? g.turning_points.map(tp => tpHtml(tp, attempts[tp.id])).join('') : '<p>This one slipped away gradually — no single big error.</p>'}
      </div>`).join('')}
    <p class="tiny">Positions are engine-checked. Attempts on this page are recorded only in this page's isolated log — they never change your puzzle ratings, spaced review, or drill progress.</p>
    </div>`;
  $$('[data-tp]').forEach(el => wireTp(el));
  $('#rl-refresh').addEventListener('click', () => runRefresh($('#rl-job'), main));
}
function tpHtml(tp, attempt) {
  return `<div class="card" data-tp="${tp.id}" style="background:var(--surface-alt)">
    <span class="chip cat">${esc(tp.category)}</span>
    ${attempt ? `<span class="chip">${attempt.outcome === 'found' ? 'Found it' : attempt.outcome === 'found_after_miss' ? 'Found after a miss' : 'Revealed'} · ${attempt.tries} ${attempt.tries === 1 ? 'try' : 'tries'}</span>` : ''}
    <p><b>Move ${tp.move_number}</b> — what should you have played?</p>
    ${boardHtml('tp-' + tp.id)}
    <div data-tp-msg></div>
    <div class="btn-row"><button class="btn primary" data-show>Show what happened</button></div>
    <div data-tp-after></div>
  </div>`;
}
function wireTp(el) {
  const tpId = el.dataset.tp;
  const snap = getSnapshot();
  let tp = null;
  for (const g of snap.games) { const f = (g.turning_points || []).find(t => t.id === tpId); if (f) { tp = f; break; } }
  if (!tp) return;
  let tries = 0, doneFlag = false;
  const bd = makeBoard($('.cg-wrap', el), { fen: tp.fen, orientation: tp.orientation, interactive: true,
    onMove: (move, san) => {
      if (doneFlag) return;
      tries++;
      const acceptable = tp.acceptable_sans || [tp.best_san];
      if (acceptable.includes(san)) { reveal(tp.outcome = tries === 1 ? 'found' : 'found_after_miss'); }
      else if (tries >= 2) reveal('revealed');
      else {
        $('[data-tp-msg]', el).innerHTML = `<div class="verdict bad">${esc(san)} isn't it — one more try.</div>`;
        bd.setPosition(tp.fen, tp.orientation);
      }
    }});
  $('[data-show]', el).addEventListener('click', () => reveal('revealed'));
  function reveal(outcome) {
    if (doneFlag) return;
    doneFlag = true; bd.setInteractive(false);
    const attempts = getAttempts();
    attempts[tp.id] = { outcome, tries: Math.max(tries, outcome === 'revealed' ? tries : tries), ts: Date.now() };
    store.set('recentLossAttempts', attempts);
    const after = $('[data-tp-after]', el);
    after.innerHTML = `
      <div class="verdict bad">You played <b>${esc(tp.played_san)}</b> — ${esc(tp.cost_text || `cost about ${Math.round((tp.loss_cp || 0) / 10) / 10} pawns`)}.</div>
      <h3 class="sub">What it allowed, played out</h3><div data-pun></div>
      <h3 class="sub">What you should have played: ${esc(tp.best_san)}</h3><div data-best></div>
      ${tp.setup_fen ? `<h3 class="sub">How this started</h3><div data-setup></div><p class="small">The moves before: ${esc((tp.moves_before_san || []).join(' '))}</p>` : ''}
      <div class="lesson-box"><b>The lesson</b><br>${esc(tp.lesson || '')}</div>`;
    if (tp.punishment_san) makeStepper($('[data-pun]', after), { fen: tp.fen, sans: tp.punishment_san, orientation: tp.orientation });
    if (tp.pv_best_san) makeStepper($('[data-best]', after), { fen: tp.fen, sans: tp.pv_best_san, orientation: tp.orientation });
    if (tp.setup_fen) makeStepper($('[data-setup]', after), { fen: tp.setup_fen, sans: tp.moves_before_san || [], orientation: tp.orientation });
  }
}

/* ---------- refresh job (browser engine pass, checkpointed) ---------- */
async function runRefresh(slot, main) {
  let job = store.get('rlJob', null);
  try {
    if (!job || job.status === 'done' || job.status === 'failed') {
      slot.innerHTML = '<p class="small">Fetching your newest rated losses from Chess.com…</p>';
      job = { status: 'fetching', games: null, idx: 0, evals: {} };
      const archives = (await (await fetch(`https://api.chess.com/pub/player/${USERNAME}/games/archives`)).json()).archives || [];
      const current = await (await fetch(`https://api.chess.com/pub/player/${USERNAME}/games`)).json().catch(() => ({ games: [] }));
      const inProgress = new Set((current.games || []).map(g => g.url));
      const losses = [];
      for (let i = archives.length - 1; i >= 0 && losses.length < 5; i--) {
        const games = (await (await fetch(archives[i])).json()).games || [];
        const sorted = [...games].sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
        for (const g of sorted) {
          if (losses.length >= 5) break;
          if (g.rules !== 'chess' || !g.rated || !g.pgn || inProgress.has(g.url)) continue;
          const me = g.white.username.toLowerCase() === USERNAME ? g.white : g.black;
          if (['checkmated', 'resigned', 'timeout', 'abandoned', 'lose'].includes(me.result)) {
            losses.push({ url: g.url, color: g.white.username.toLowerCase() === USERNAME ? 'white' : 'black',
              opponent: g.white.username.toLowerCase() === USERNAME ? g.black.username : g.white.username,
              opponent_rating: g.white.username.toLowerCase() === USERNAME ? g.black.rating : g.white.rating,
              my_rating: me.rating, result: me.result, time_class: g.time_class, time_control: g.time_control,
              end_time: g.end_time, date: new Date((g.end_time || 0) * 1000).toISOString().slice(0, 10), pgn: g.pgn });
          }
        }
      }
      if (!losses.length) { slot.innerHTML = '<p class="small">No rated losses found — the existing snapshot is unchanged.</p>'; store.del('rlJob'); return; }
      job.games = losses; job.status = 'analysing'; job.idx = 0; job.evals = {};
      store.set('rlJob', job);
    }
    const games = job.games;
    for (let gi = job.idx; gi < games.length; gi++) {
      const g = games[gi];
      slot.innerHTML = `<p class="small">Analysing game ${gi + 1} of ${games.length} (vs ${esc(g.opponent)})…</p><div class="progressbar"><i style="width:${Math.round(100 * gi / games.length)}%"></i></div>`;
      const chess = new Chess(); chess.loadPgn(g.pgn);
      const sans = chess.history();
      const c2 = new Chess(); const fens = [c2.fen()];
      for (const s of sans) { c2.move(s); fens.push(c2.fen()); }
      const evals = [];
      for (let i = 0; i < fens.length; i++) {
        const r = await engineA.bestLine(fens[i], { depth: 12, movetime: 350 });
        evals.push(r);
      }
      const tps = [];
      let lastPly = -10;
      for (let i = 0; i < sans.length; i++) {
        const isMine = (fens[i].split(' ')[1] === 'w') === (g.color === 'white');
        if (!isMine || i - lastPly < 4) continue;
        const before = evals[i], after = evals[i + 1];
        if (!before || !after) continue;
        const lossCp = before.evalCp + after.evalCp;
        const mateSwing = (Math.abs(before.evalCp) >= 90000) !== (Math.abs(-after.evalCp) >= 90000);
        if (lossCp >= 250 || mateSwing) {
          lastPly = i;
          const c = new Chess(fens[i]);
          const m0 = before.pv?.[0]; const mv = m0 ? c.move({ from: m0.slice(0, 2), to: m0.slice(2, 4), promotion: m0[4] }) : null;
          const setupIdx = Math.max(0, i - 6);
          tps.push({ id: 'tp' + gi + '-' + i, move_number: Math.floor(i / 2) + 1, fen: fens[i], orientation: g.color,
            played_san: sans[i], played_uci: '', best_san: mv ? mv.san : '', acceptable_sans: mv ? [mv.san] : [],
            pv_best_san: pvSan(fens[i], before.pv || []), punishment_san: pvSan(fens[i], [uciOf(fens[i], sans[i]), ...(after.pv || [])].filter(Boolean)),
            eval_before_cp: before.evalCp, eval_after_cp: -after.evalCp, loss_cp: Math.round(lossCp),
            setup_fen: fens[setupIdx], moves_before_san: sans.slice(setupIdx, i),
            category: Math.abs(-after.evalCp) >= 90000 && -after.evalCp < 0 ? 'Walked into mate' : lossCp >= 600 ? 'Hanging piece' : 'Big error',
            cost_text: `cost about ${Math.round(lossCp / 10) / 10} pawns`, lesson: 'Run the two-speed scan before committing: their checks and captures first, then what you are leaving undefended.' });
          if (tps.length >= 3) break;
        }
      }
      g.game_sans = sans; g.turning_points = tps; delete g.pgn;
      job.idx = gi + 1; store.set('rlJob', job);
    }
    const snapshot = { as_of: new Date().toISOString().slice(0, 10), games };
    store.set('recentLossesSnapshot', snapshot);
    store.del('rlJob');
    slot.innerHTML = '<p class="small">Refresh complete — snapshot replaced.</p>';
    renderLosses(main);
  } catch (e) {
    store.set('rlJob', { status: 'failed', error: String(e.message || e) });
    slot.innerHTML = `<div class="verdict bad">Refresh failed: ${esc(String(e.message || e))}. The existing snapshot is unchanged; press Refresh to resume from the checkpoint.</div>`;
  }
}
function pvSan(fen, pv) {
  const c = new Chess(fen); const out = [];
  for (const u of pv.slice(0, 8)) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; out.push(m.san); }
  return out;
}
function uciOf(fen, san) {
  const c = new Chess(fen); const m = c.move(san); return m ? m.from + m.to + (m.promotion || '') : null;
}
