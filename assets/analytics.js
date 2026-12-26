/* Analytics: Training Record (Glicko-2 from the log), attempt stats,
   Course card, resets, export/import, help. */
import { DATA, $, $$, esc, toast, store, computeRatings, getLog, updateRatingChip } from './app.js';

export function renderAnalytics(main) {
  const rail = $('#rail'); rail.hidden = true;
  const ratings = computeRatings();
  const log = getLog();
  const sessions = store.get('sessions', []);
  const bySource = {};
  for (const e of log) {
    const s = bySource[e.source] = bySource[e.source] || { n: 0, clean: 0, sum: 0, wrong: 0, ms: 0 };
    s.n++; s.sum += e.result; if (e.result === 1) s.clean++; s.wrong += e.wrong || 0; s.ms += e.ms || 0;
  }
  const byTheme = {};
  for (const e of log.filter(x => x.source === 'drill' || x.source === 'library')) {
    const t = byTheme[e.theme] = byTheme[e.theme] || { n: 0, clean: 0 };
    t.n++; if (e.result === 1) t.clean++;
  }
  main.innerHTML = `
    <div class="read-col">
    <h2 class="page-title">Analytics</h2>
    <div class="card gold"><h3 class="sub">Training Record — your ratings</h3>
      <p><b>Overall puzzle rating: ${ratings.overall.rating}</b> <span class="small">±${Math.round(ratings.overall.rd)} · rebuilt from ${log.filter(e => e.source === 'drill' || e.source === 'library').length} logged attempts in this browser</span></p>
      <table class="stats"><tr><th>Theme</th><th>Rating</th><th>±RD</th><th>Attempts</th><th>First-try clean</th></tr>
      ${Object.entries(ratings).filter(([k]) => k !== 'overall').sort((a, b) => b[1].rating - a[1].rating).map(([k, v]) => {
        const t = byTheme[k] || { n: 0, clean: 0 };
        const flag = t.n >= 5 && t.clean / t.n < 0.4 ? ' — calibration flag: under 40% clean' : t.n >= 5 && t.clean / t.n > 0.85 ? ' — calibration flag: over 85% clean' : '';
        return `<tr><td>${esc(k)}</td><td>${v.rating}</td><td>${Math.round(v.rd)}</td><td>${t.n}</td><td>${t.n ? Math.round(100 * t.clean / t.n) + '%' : '—'}${esc(flag)}</td></tr>`;
      }).join('')}</table>
      <p class="tiny">Ratings are Glicko-2, seeded at 635 (your Chess.com Rapid rating) and derived from the attempt log alone — rebuild the log and the ratings follow. Unattempted themes show the seed, clearly a starting point, not a measurement. Own-game drills use nominal item ratings (1000 tier 1, 1200 tier 2) in this snapshot; library puzzles use their real ratings.</p>
    </div>
    <div class="card"><h3 class="sub">Attempts by source</h3>
      <table class="stats"><tr><th>Source</th><th>Attempts</th><th>Clean</th><th>Avg wrong moves</th><th>Avg time</th></tr>
      ${Object.entries(bySource).map(([k, s]) => `<tr><td>${esc(k)}</td><td>${s.n}</td><td>${s.n ? Math.round(100 * s.clean / s.n) + '%' : '—'}</td><td>${s.n ? (s.wrong / s.n).toFixed(1) : '—'}</td><td>${s.n ? Math.round(s.ms / s.n / 100) / 10 + 's' : '—'}</td></tr>`).join('') || '<tr><td colspan="5">No attempts logged yet in this browser.</td></tr>'}
      </table>
      <p class="small">Sessions recorded: ${sessions.length} (${sessions.filter(s => s.type === 'guided').length} guided, ${sessions.filter(s => s.type === 'warmup').length} warm-ups).</p>
    </div>
    <div class="card"><h3 class="sub">Course — Beat oddtrails</h3>
      <p class="small">The 8-lesson course built from the scouting report lives in the Space; this snapshot carries the gameplan it teaches: play him in Daily only; London as the headline weapon (he scores 38.7% against it in rated games), Stonewall as a one-off surprise, Catalan as co-weapon; Caro-Kann every time against his 1.e4 with Advance-variation guard rules; King's Indian if he ever plays 1.d4. First goal: your first rated draw — you are 0–4 in rated games against him. His leaks: the clock (37% of his career losses are on time, almost never in Daily), loose pieces, and mate vision both ways.</p>
    </div>
    <div class="card"><h3 class="sub">Progress & resets</h3>
      <p class="small">Each reset is scoped and asks first. Resetting progress never erases the attempt log unless the confirmation says so.</p>
      <div class="btn-row">
        <button class="btn danger" data-reset="progress">Reset puzzle progress</button>
        <button class="btn danger" data-reset="openings">Reset opening progress</button>
        <button class="btn danger" data-reset="awby">Reset AWBY progress</button>
        <button class="btn danger" data-reset="checkoffs">Reset training check-offs (this period)</button>
        <button class="btn danger" data-reset="all">Reset ALL progress</button>
        <button class="btn danger" data-reset="alllog">Reset ALL progress AND the attempt log</button>
      </div>
      <h3 class="sub">Your data</h3>
      <p class="small">Everything this site knows about your training lives in this browser. Export it before switching devices or clearing site data; import restores it wholesale.</p>
      <div class="btn-row">
        <button class="btn primary" id="an-export">Export progress (JSON)</button>
        <label class="btn">Import progress (JSON)<input type="file" id="an-import" accept="application/json" hidden></label>
      </div>
      <div id="an-io"></div>
    </div>
    <div class="card"><h3 class="sub">Help</h3>
      <p class="small">This is a static snapshot of the Chess Puzzle Trainer Space, published through GitHub Pages from a private repository. Content (drills, plan, losses) updates only when a new snapshot is pushed. Your progress here does not sync with the Space — each keeps its own record, and the export above is the bridge. Boards: Chessground. Engines: bundled Stockfish for bots and reviews; Maia human-move models run on-device when you pick a Maia band in Play.</p>
    </div>
    </div>`;
  $$('[data-reset]', main).forEach(b => b.addEventListener('click', () => {
    const kind = b.dataset.reset;
    const names = { progress: 'all puzzle progress (drills + library). The attempt log is kept.', openings: 'opening-line progress only.', awby: 'AWBY progress only.',
      checkoffs: 'training check-offs for the current plan period only.', all: 'ALL progress in every store. The attempt log is kept.', alllog: 'ALL progress AND the attempt log — ratings will rebuild from the seed.' };
    if (!confirm(`Reset ${names[kind]} Continue?`)) return;
    if (kind === 'progress') store.del('progress');
    if (kind === 'openings') store.del('openingProgress');
    if (kind === 'awby') store.del('awbyProgress');
    if (kind === 'checkoffs') store.del('checkoffs');
    if (kind === 'all' || kind === 'alllog') {
      const savedLog = kind === 'all' ? store.get('attemptLog', []) : null;
      const savedTheme = store.get('desktopTheme', null);
      for (const k of store.keys()) store.del(k);
      if (savedTheme != null) store.set('desktopTheme', savedTheme);
      if (savedLog) store.set('attemptLog', savedLog);
    }
    toast('Reset done.');
    updateRatingChip();
    renderAnalytics(main);
  }));
  $('#an-export').addEventListener('click', () => {
    const data = {};
    for (const k of store.keys()) data[k] = store.get(k, null);
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), data }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'chess-trainer-progress.json'; a.click();
    URL.revokeObjectURL(a.href);
  });
  $('#an-import').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const data = parsed.data || parsed;
      for (const k of store.keys()) store.del(k);
      for (const [k, v] of Object.entries(data)) store.set(k, v);
      toast('Progress imported.');
      updateRatingChip(); renderAnalytics(main);
    } catch (err) { $('#an-io').innerHTML = `<div class="verdict bad">Import failed: ${esc(String(err.message || err))}</div>`; }
  });
}
