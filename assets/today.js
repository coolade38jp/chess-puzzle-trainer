/* Today tab: plan, check-offs, guided session + warm-up runners,
   latest-game review job (Chess.com fetch + browser engine pass,
   checkpointed in localStorage). */
import { DATA, $, $$, esc, toast, store, getProgress, makeBoard, boardHtml, updateReviewPill, engineA } from './app.js';
import { Chess } from '../vendor/chess.js';
import { showDrill, dueDrills } from './puzzles.js';
import { quietHtml } from './modes.js';
import { buildReview, renderReviewInto } from './sim.js';

const USERNAME = 'coolade32';
export function renderToday(main) {
  const rail = $('#rail'); rail.hidden = true;
  const plan = DATA.plan;
  const checkoffs = store.get('checkoffs', {});
  const today = new Date(); const iso = today.toISOString().slice(0, 10);
  const dow = (today.getDay() + 6) % 7 + 1; // ISO weekday 1=Mon
  const ratings = window.__ctRatings || null;
  main.innerHTML = `
    <h2 class="page-title">${esc(plan.month_label || 'This month')}</h2>
    <p class="small">Focus: ${plan.focus.map(f => esc(f.title || f.label || f.id)).join(' · ')}</p>
    <div class="card gold">
      <h3 class="sub">Today's session</h3>
      <p class="small">Due reviews first (max 3), then fresh drills from your own games (up to 5), plus one quiet position. A session is recorded only when you complete it.</p>
      <div class="btn-row"><button class="btn primary" id="t-start">Start today's session</button>
      <button class="btn" id="t-warmup">Warm-up (5)</button></div>
      <div id="t-session"></div>
    </div>
    <div class="card">
      <h3 class="sub">Latest game review</h3>
      <p class="small">Your newest finished game, reviewed by the engine in this browser. Drill candidates from reviews stay pending — they are never auto-imported into your drill set.</p>
      <div class="btn-row"><button class="btn primary" id="t-review">Review my latest game</button></div>
      <div id="t-review-out"></div>
    </div>
    <div class="btn-row">
      <button class="btn" id="t-scan">Scan practice →</button>
      <button class="btn" id="t-castle">Castle decisions →</button>
    </div>
    <div class="card"><h3 class="sub">This week</h3>
      ${(plan.weekly_schedule || []).map(d => `
        <label class="switch-row"><span><b>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d.iso_weekday - 1] || ''}</b> — ${esc(d.detail || '')} ${(d.links || []).map(l => `<a href="${esc(l.url || '#')}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join(' ')}</span>
        <input type="checkbox" data-dow="${d.iso_weekday}" ${checkoffs[weekKey(d.iso_weekday)] ? 'checked' : ''} style="width:26px;height:26px"></label>`).join('')}
    </div>
    <div class="card"><h3 class="sub">This month's focus</h3>
      ${plan.focus.map(f => `<p><b>${esc(f.title || f.label || f.id)}</b><br><span class="small">${esc(f.why || f.detail || '')}</span></p>`).join('')}
      <h3 class="sub">Targets</h3>
      ${plan.targets.map(t => `<div class="list-row"><span>${esc(t.label)}</span><span class="small">${esc(t.baseline)} → ${esc(t.goal)}</span></div>`).join('')}
    </div>
    <div class="card"><h3 class="sub">Month at a glance</h3><div id="t-cal"></div></div>`;
  function weekKey(isoWeekday) {
    const d = new Date(today); d.setDate(d.getDate() - ((dow - isoWeekday + 7) % 7));
    return d.toISOString().slice(0, 10);
  }
  $$('#main [data-dow]').forEach(cb => cb.addEventListener('change', () => {
    const c = store.get('checkoffs', {}); c[weekKey(+cb.dataset.dow)] = cb.checked; store.set('checkoffs', c);
  }));
  renderCalendar($('#t-cal'), plan, checkoffs);
  $('#t-scan').addEventListener('click', () => window.__ctNavigate('puzzles', 'scan'));
  $('#t-castle').addEventListener('click', () => window.__ctNavigate('puzzles', 'castle'));
  $('#t-start').addEventListener('click', () => runSession($('#t-session'), 'guided'));
  $('#t-warmup').addEventListener('click', () => runSession($('#t-session'), 'warmup'));
  $('#t-review').addEventListener('click', () => runLatestGameReview($('#t-review-out')));
}
function renderCalendar(el, plan, checkoffs) {
  const start = new Date(plan.period.start), end = new Date(plan.period.end);
  let html = '<table class="stats"><tr><th>Date</th><th>Focus</th><th>Done</th></tr>';
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    const wd = (d.getDay() + 6) % 7 + 1;
    const sched = (plan.weekly_schedule || []).find(s => s.iso_weekday === wd);
    html += `<tr><td>${key}</td><td class="small">${esc(sched ? (sched.detail || '').slice(0, 60) : '')}</td><td><input type="checkbox" data-cal="${key}" ${checkoffs[key] ? 'checked' : ''} style="width:22px;height:22px"></td></tr>`;
  }
  el.innerHTML = html + '</table>';
  $$('[data-cal]', el).forEach(cb => cb.addEventListener('change', () => {
    const c = store.get('checkoffs', {}); c[cb.dataset.cal] = cb.checked; store.set('checkoffs', c);
  }));
}

/* ---------- session runners ---------- */
function assembleSession(type) {
  const items = [];
  if (type === 'warmup') {
    const M = DATA.modes;
    for (const s of M.scan.slice(0, 2)) items.push({ kind: 'scan', id: s.id });
    const fresh = DATA.drills.filter(d => !(getProgress()[d.id]?.attempts)).slice(0, 2);
    for (const d of fresh) items.push({ kind: 'drill', id: d.id });
    items.push({ kind: 'quiet', id: M.quiet[0].id });
    return items;
  }
  const due = dueDrills().slice(0, 3);
  for (const d of due) items.push({ kind: 'drill', id: d.id, due: true });
  const fresh = DATA.drills.filter(d => !(getProgress()[d.id]?.attempts) && !due.includes(d)).slice(0, 5 - items.length);
  for (const d of fresh) items.push({ kind: 'drill', id: d.id });
  const q = DATA.modes.quiet[Math.floor(Math.random() * DATA.modes.quiet.length)];
  items.push({ kind: 'quiet', id: q.id });
  return items.slice(0, 6);
}
function runSession(slot, type) {
  const items = assembleSession(type);
  if (!items.length) { slot.innerHTML = '<p class="small">Nothing to assemble right now.</p>'; return; }
  let idx = 0; const results = [];
  slot.innerHTML = `<div class="card"><h3 class="sub">${type === 'warmup' ? 'Warm-up' : "Today's session"}</h3>
    <p class="small" data-role="prog"></p><div data-role="item"></div></div>`;
  const prog = $('[data-role="prog"]', slot), itemSlot = $('[data-role="item"]', slot);
  function next() {
    if (idx >= items.length) {
      const sessions = store.get('sessions', []);
      sessions.unshift({ type, items: items.map(i => i.kind + ':' + i.id), results, ts: Date.now() });
      store.set('sessions', sessions.slice(0, 100));
      itemSlot.innerHTML = `<div class="verdict good"><b>Session complete.</b> ${results.map(r => esc(r)).join(' · ')}</div>`;
      prog.textContent = `${items.length} of ${items.length}`;
      return;
    }
    prog.textContent = `${idx + 1} of ${items.length}`;
    const it = items[idx];
    if (it.kind === 'drill') {
      const drill = DATA.drills.find(d => d.id === it.id);
      showDrill(itemSlot, drill, { noAutoplay: false, onNext: () => { idx++; next(); }, onDone: r => results.push(`${drill.id}:${r}`) });
    } else if (it.kind === 'quiet') {
      const q = DATA.modes.quiet.find(x => x.id === it.id);
      quietHtml(itemSlot, q, r => { results.push(`${q.id}:${r}`); idx++; setTimeout(next, 900); });
    } else if (it.kind === 'scan') {
      itemSlot.innerHTML = `<p class="small">Scan item ${esc(it.id)} — open it in Puzzles → Scan practice.</p><div class="btn-row"><button class="btn primary" data-role="skip">Continue</button></div>`;
      $('[data-role="skip"]', itemSlot).addEventListener('click', () => { results.push(`${it.id}:seen`); idx++; next(); });
    }
  }
  next();
}

/* ---------- latest-game review job ---------- */
export async function fetchLatestGame() {
  const archives = await (await fetch(`https://api.chess.com/pub/player/${USERNAME}/games/archives`)).json();
  const list = archives.archives || [];
  const reviewed = new Set((store.get('gameReviews', [])).map(r => r.url));
  const current = await (await fetch(`https://api.chess.com/pub/player/${USERNAME}/games`)).json().catch(() => ({ games: [] }));
  const inProgress = new Set((current.games || []).map(g => g.url));
  for (let i = list.length - 1; i >= 0 && i >= list.length - 3; i--) {
    const games = (await (await fetch(list[i])).json()).games || [];
    const sorted = [...games].sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
    for (const g of sorted) {
      if (g.rules !== 'chess' || !g.pgn) continue;
      if (inProgress.has(g.url) || reviewed.has(g.url)) continue;
      return g;
    }
  }
  return null;
}
export async function runLatestGameReview(out, onDone) {
  let job = store.get('reviewJob', null);
  try {
    if (!job || job.status === 'done' || job.status === 'failed') {
      job = { status: 'fetching', done: 0, total: 0 };
      store.set('reviewJob', job); updateReviewPill();
      out.innerHTML = '<p class="small">Fetching your latest game from Chess.com…</p>';
      const g = await fetchLatestGame();
      if (!g) { job = { status: 'done', reviewId: null }; store.set('reviewJob', job); updateReviewPill(); out.innerHTML = '<p class="small">No new finished game to review.</p>'; return; }
      const { Chess } = await import('../vendor/chess.js');
      const tmp = new Chess(); tmp.loadPgn(g.pgn);
      job = { status: 'analysing', url: g.url, sans: tmp.history(), startFen: new Chess().fen(),
        myColor: g.white.username.toLowerCase() === USERNAME ? 'white' : 'black',
        opponent: g.white.username.toLowerCase() === USERNAME ? g.black.username : g.white.username,
        result: '', done: 0, total: tmp.history().length + 1, evals: [] };
      const me = job.myColor === 'white' ? g.white : g.black;
      job.result = me.result === 'win' ? 'Won' : ['checkmated', 'resigned', 'timeout', 'lose'].includes(me.result) ? 'Lost' : 'Drew';
      store.set('reviewJob', job); updateReviewPill();
    }
    out.innerHTML = `<p class="small">Analysing ${esc(job.url || '')} — <span data-role="n">${job.done || 0}</span> of ${job.total} positions…</p><div class="progressbar"><i style="width:${Math.round(100 * (job.done || 0) / (job.total || 1))}%"></i></div>`;
    // engine pass with checkpoints (resume-safe)
    const chess = new Chess(job.startFen);
    const fens = [chess.fen()];
    for (const s of job.sans) { chess.move(s); fens.push(chess.fen()); }
    job.evals = job.evals || [];
    for (let i = job.evals.length; i < fens.length; i++) {
      const r = await engineA.bestLine(fens[i], { depth: 12, movetime: 400 });
      job.evals.push({ evalCp: r.evalCp, pv: r.pv });
      job.done = i + 1; store.set('reviewJob', job); updateReviewPill();
      const n = $('[data-role="n"]', out); if (n) { n.textContent = job.done; $('.progressbar>i', out).style.width = Math.round(100 * job.done / job.total) + '%'; }
    }
    // build review from checkpointed evals (same maths as sim.buildReview, inline to avoid re-running the engine)
    const turning = [];
    for (let i = 0; i < job.sans.length; i++) {
      const isMine = (fens[i].split(' ')[1] === 'w') === (job.myColor === 'white');
      if (!isMine) continue;
      const before = job.evals[i], after = job.evals[i + 1];
      if (!before || !after) continue;
      const lossCp = before.evalCp + after.evalCp;
      const mateSwing = (Math.abs(before.evalCp) >= 90000) !== (Math.abs(-after.evalCp) >= 90000);
      if (lossCp >= 300 || mateSwing) {
        const c = new Chess(fens[i]);
        const m0 = before.pv?.[0]; const mv = m0 ? c.move({ from: m0.slice(0, 2), to: m0.slice(2, 4), promotion: m0[4] }) : null;
        turning.push({ moveNo: Math.floor(i / 2) + 1, fen: fens[i], playedSan: job.sans[i], bestSan: mv ? mv.san : '',
          pvBestSan: pvSan(fens[i], before.pv || []), lossCp: Math.round(lossCp),
          category: Math.abs(-after.evalCp) >= 90000 && -after.evalCp < 0 ? 'Walked into mate' : lossCp >= 600 ? 'Hanging piece' : 'Big error' });
      }
    }
    turning.sort((a, b) => b.lossCp - a.lossCp);
    const review = { id: 'g' + Date.now().toString(36), kind: 'real', label: `vs ${job.opponent}`, opponent: job.opponent,
      result: job.result, date: new Date().toISOString().slice(0, 10), sans: job.sans, startFen: job.startFen,
      myColor: job.myColor, turningPoints: turning.slice(0, 6).sort((a, b) => a.moveNo - b.moveNo),
      bigErrors: turning.length, flags: [], depth: 12, url: job.url };
    const reviews = store.get('gameReviews', []); reviews.unshift(review); store.set('gameReviews', reviews.slice(0, 60));
    job = { status: 'done', reviewId: review.id }; store.set('reviewJob', job); updateReviewPill();
    out.innerHTML = ''; renderReviewInto(out, review);
    // park drill candidates (pending only, never auto-imported)
    const cands = store.get('drillCandidates', []);
    for (const t of review.turningPoints) cands.unshift({ id: 'c' + Math.random().toString(36).slice(2, 8), url: job.url, fen: t.fen, playedSan: t.playedSan, bestSan: t.bestSan, status: 'pending', ts: Date.now() });
    store.set('drillCandidates', cands.slice(0, 100));
    onDone && onDone();
  } catch (e) {
    job = { status: 'failed', error: String(e.message || e) };
    store.set('reviewJob', job); updateReviewPill();
    out.innerHTML = `<div class="verdict bad">The review failed: ${esc(job.error)}. Nothing was saved half-done — press the button to retry; it resumes from its last checkpoint.</div>`;
  }
}
function pvSan(fen, pv) {
  const c = new Chess(fen); const out = [];
  for (const u of pv.slice(0, 8)) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; out.push(m.san); }
  return out;
}
