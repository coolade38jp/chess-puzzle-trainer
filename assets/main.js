/* Entry: tab dispatch + More page. */
import { setRenderer, $, $$, store, toast, boot } from './app.js';
import { renderToday } from './today.js';
import { renderPuzzles } from './puzzles.js';
import { renderOpenings } from './openings.js';
import { renderSim } from './sim.js';
import { renderLibrary } from './library.js';
import { renderLosses } from './losses.js';
import { renderAnalytics } from './analytics.js';

const TAB_LOADERS = {
  today: renderToday,
  puzzles: renderPuzzles,
  openings: renderOpenings,
  sim: renderSim,
  library: renderLibrary,
  'recent-losses': renderLosses,
  'sim-review': renderSim,
  analytics: renderAnalytics,
  more: renderMore,
};
window.__ctNavigate = (tab, arg) => {
  if (arg) store.set('puzzleMode', arg);
  document.querySelector(`[data-nav="${tab}"]`)?.click();
};
setRenderer((tab, main) => {
  const fn = TAB_LOADERS[tab] || renderToday;
  fn(main);
});
boot().catch(e => { console.error('boot failed', e); document.querySelector('#main').innerHTML = '<p style="padding:16px">Failed to load trainer data: ' + e.message + '</p>'; });
function renderMore(main) {
  $('#rail').hidden = true;
  main.innerHTML = `
    <h2 class="page-title">More</h2>
    <div class="btn-row" style="flex-direction:column;align-items:stretch">
      <button class="btn" data-go="library">Library — reference studies</button>
      <button class="btn" data-go="recent-losses">Recent Losses — coaching page</button>
      <button class="btn" data-go="analytics">Analytics — Training Record, resets, export</button>
      <button class="btn" data-go="openings">Openings & AWBY</button>
      <button class="btn" data-go="sim">Play — bots, oddtrails, Maia</button>
    </div>
    <div class="card"><h3 class="sub">About this site</h3>
      <p class="small">A static snapshot of the Chess Puzzle Trainer Space, published from a private GitHub repository through GitHub Pages. Content updates only when a new snapshot is pushed. Progress is stored in this browser (localStorage) — export it from Analytics before switching devices. See Analytics → Help for details.</p>
    </div>`;
  $$('[data-go]', main).forEach(b => b.addEventListener('click', () => window.__ctNavigate(b.dataset.go)));
}
