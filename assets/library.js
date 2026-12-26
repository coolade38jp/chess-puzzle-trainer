/* Library tab: fallback reference studies — browse, explore, play from here. */
import { DATA, $, $$, esc, store, makeBoard, boardHtml, makeStepper, engineB } from './app.js';
import { Chess } from '../vendor/chess.js';

export function renderLibrary(main) {
  const rail = $('#rail'); rail.hidden = false;
  const studies = DATA.studies;
  const marks = store.get('libraryMarks', {});
  rail.innerHTML = `<h3 class="rail-head">Library</h3>
    <p class="tiny" style="padding:0 6px 8px">${studies.length} studies · ${studies.reduce((n, s) => n + s.chapters.length, 0)} chapters. Reference — not adopted.</p>` +
    studies.map((s, i) => `<button class="rail-item" data-study="${i}"><span>${esc(s.title)}</span><span class="cnt">${s.chapters.length}</span></button>`).join('');
  rail.onclick = e => {
    const b = e.target.closest('[data-study]'); if (!b) return;
    renderStudy(main, +b.dataset.study);
  };
  main.innerHTML = `
    <h2 class="page-title">Library</h2>
    <p class="small">Public studies held locally so coaching never depends on a live source. Every chapter is browsable and explorable, and you can play a position out against the engine. This is reference material, not adopted curriculum: nothing here joins your training program, and the ✓ practice marks live only in this browser.</p>
    ${studies.map((s, i) => `
      <div class="card"><h3 class="sub">${esc(s.title)}</h3>
      <p class="small">${esc(s.topic)} · by ${esc(s.author)} · ${s.chapters.length} chapters</p>
      <div class="btn-row"><button class="btn" data-open="${i}">Browse chapters</button></div></div>`).join('')}`;
  main.onclick = e => {
    const b = e.target.closest('[data-open]'); if (!b) return;
    renderStudy(main, +b.dataset.open);
  };
}
function renderStudy(main, idx) {
  const s = DATA.studies[idx];
  const marks = store.get('libraryMarks', {});
  main.innerHTML = `
    <button class="btn" id="lib-back">← All studies</button>
    <h2 class="page-title" style="margin-top:10px">${esc(s.title)}</h2>
    <p class="small">${esc(s.topic)} · by ${esc(s.author)} · Reference — not adopted</p>
    ${s.chapters.map((c, ci) => `
      <details class="card" data-ch="${ci}">
        <summary><span style="font-family:var(--serif);font-size:19px">${esc(c.title)}</span> ${marks[`${idx}:${ci}`] ? '<span class="chip pass">✓ practised</span>' : ''}</summary>
        <div data-ch-body></div>
      </details>`).join('')}`;
  $('#lib-back').addEventListener('click', () => renderLibrary(main));
  $$('details[data-ch]', main).forEach(d => d.addEventListener('toggle', () => {
    if (!d.open) return;
    const body = $('[data-ch-body]', d);
    if (body.dataset.done) return;
    body.dataset.done = '1';
    const c = s.chapters[+d.dataset.ch];
    body.innerHTML = `<div data-step></div>
      <div class="btn-row"><button class="btn" data-play>Play from here (final position) vs engine</button>
      <button class="btn" data-mark>${marks[`${idx}:${+d.dataset.ch}`] ? 'Remove ✓' : 'Mark ✓ practised'}</button></div>
      <div data-play-slot></div>`;
    makeStepper($('[data-step]', body), { fen: c.fen, sans: c.moves, orientation: 'white' });
    $('[data-mark]', body).addEventListener('click', () => {
      const m = store.get('libraryMarks', {}); const k = `${idx}:${+d.dataset.ch}`;
      m[k] = !m[k]; store.set('libraryMarks', m); renderStudy(main, idx);
    });
    $('[data-play]', body).addEventListener('click', async () => {
      const slot = $('[data-play-slot]', body);
      const chess = new Chess(c.fen);
      for (const san of c.moves) chess.move(san);
      slot.innerHTML = `${boardHtml('lib-play')}<p class="small">Free play vs the engine from this position. You are ${chess.turn() === 'w' ? 'White' : 'Black'}.</p>`;
      const myColor = chess.turn() === 'w' ? 'white' : 'black';
      const bd = makeBoard($('#lib-play', slot), { fen: chess.fen(), orientation: myColor, interactive: true,
        onMove: async () => {
          const cc = bd.chess;
          if (cc.isGameOver()) return;
          const r = await engineB.bestLine(cc.fen(), { depth: 12, movetime: 500 });
          if (r.bestmove) bd.playUci(r.bestmove);
        }});
    });
  }));
}
