/* Maia human-move opponent: lc0 112-plane encoder port + ONNX policy sampling.
   Ported from the verified reference (work/maia/maia_reference.py, parity-checked
   against native lc0). Temperature 1.0 softmax over legal moves. */
import { Chess } from '../vendor/chess.js';

let POLICY_INDEX = null;
export async function loadPolicyIndex() {
  if (!POLICY_INDEX) {
    const arr = await (await fetch('data/maia-policy.json')).json();
    POLICY_INDEX = new Map(arr.map((m, i) => [m, i]));
  }
  return POLICY_INDEX;
}
const PIECE_ORDER = ['p', 'n', 'b', 'r', 'q', 'k'];
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const mirrorSq = sq => sq ^ 56;
function sqIndex(name) { return (name.charCodeAt(0) - 97) + (name.charCodeAt(1) - 49) * 8; } // a1=0, rank-major
function boardPlanes(board, oursColor, mirror, out, base) {
  for (const row of board.board()) for (const cell of row) {
    if (!cell) continue;
    let s = sqIndex(cell.square);
    if (mirror) s = mirrorSq(s);
    let plane = PIECE_ORDER.indexOf(cell.type);
    if ((cell.color === 'w') !== (oursColor === 'w')) plane += 6;
    out[(base + plane) * 64 + (s >> 3) * 8 + (s & 7)] = 1.0;
  }
}
function encodeSlot(board, flip, out, base) {
  const turnBlack = board.turn() === 'b';
  const mirror = turnBlack !== flip; // (board.turn == BLACK) ^ flip
  const ours = !flip ? board.turn() : (board.turn() === 'w' ? 'b' : 'w');
  boardPlanes(board, ours, mirror, out, base);
}
function transpositionKey(board) { return board.fen().split(' ').slice(0, 4).join(' '); }
export function encodeMaia(history) {
  // history: array of Chess instances (or FENs) earliest→current
  const boards = history.map(h => typeof h === 'string' ? new Chess(h) : h);
  const root = boards[boards.length - 1];
  const out = new Float32Array(112 * 64);
  const length = boards.length;
  let flip = false;
  for (let i = 0; i < 8; i++) {
    const idx = length - 1 - i;
    if (idx < 0) {
      const earliest = boards[0];
      if (earliest.fen() === START_FEN) break;
      let board = earliest;
      const ep = board.fen().split(' ')[3];
      if (ep && ep !== '-') {
        // lc0 en-passant undo fill (FEN-only case)
        const prev = new Chess(board.fen());
        const file = ep[0];
        const turnW = prev.turn() === 'w';
        const pawnRank = turnW ? '5' : '4', originRank = turnW ? '7' : '2';
        try {
          prev.remove(file + pawnRank);
          prev.put({ type: 'p', color: turnW ? 'w' : 'b' }, file + originRank);
          board = prev;
        } catch { /* keep earliest */ }
      }
      encodeSlot(board, flip, out, i * 13);
      continue;
    }
    const board = boards[idx];
    encodeSlot(board, flip, out, i * 13);
    if (idx > 0) {
      const key = transpositionKey(board);
      for (let j = 0; j < idx; j++) if (transpositionKey(boards[j]) === key) { out.fill(1.0, (i * 13 + 12) * 64, (i * 13 + 13) * 64); break; }
    }
    if (idx > 0) flip = !flip;
  }
  const we = root.turn();
  const rights = root.getCastlingRights ? null : null;
  const fenParts = root.fen().split(' ');
  const castling = fenParts[2] || '-';
  const weK = we === 'w' ? 'K' : 'k', weQ = we === 'w' ? 'Q' : 'q', thK = we === 'w' ? 'k' : 'K', thQ = we === 'w' ? 'q' : 'Q';
  if (castling.includes(weQ)) out.fill(1.0, 104 * 64, 105 * 64);
  if (castling.includes(weK)) out.fill(1.0, 105 * 64, 106 * 64);
  if (castling.includes(thQ)) out.fill(1.0, 106 * 64, 107 * 64);
  if (castling.includes(thK)) out.fill(1.0, 107 * 64, 108 * 64);
  if (we === 'b') out.fill(1.0, 108 * 64, 109 * 64);
  out.fill(parseInt(fenParts[4] || '0', 10), 109 * 64, 110 * 64);
  out.fill(1.0, 111 * 64, 112 * 64);
  return out;
}
function moveToPolicyIndex(move, board) {
  let from = sqIndex(move.from), to = sqIndex(move.to);
  const isCastle = (move.flags || '').includes('k') || (move.flags || '').includes('q');
  if (isCastle) {
    const rank = move.from[1];
    to = sqIndex(((move.flags || '').includes('k') ? 'h' : 'a') + rank);
  }
  if (board.turn() === 'b') { from = mirrorSq(from); to = mirrorSq(to); }
  const name = sq => 'abcdefgh'[sq & 7] + String((sq >> 3) + 1);
  let uci = name(from) + name(to);
  if (move.promotion && move.promotion !== 'n') uci += move.promotion;
  return POLICY_INDEX.get(uci);
}

const sessions = {};
export async function maiaMove(band, historyFens, onStatus) {
  await loadPolicyIndex();
  if (!sessions[band]) {
    onStatus && onStatus(`Loading Maia ${band} model…`);
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = `maia/maia-${band}.js`;
      s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
    const b64 = window[`MAIA_MODEL_${band}`];
    if (!b64) throw new Error('model failed to load');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (!window.ort) throw new Error('ONNX runtime unavailable (CDN)');
    window.ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
    sessions[band] = await window.ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    onStatus && onStatus(`Maia ${band} ready`);
  }
  const session = sessions[band];
  const board = new Chess(historyFens[historyFens.length - 1]);
  const planes = encodeMaia(historyFens);
  const tensor = new window.ort.Tensor('float32', planes, [1, 112, 8, 8]);
  const feeds = { [session.inputNames[0]]: tensor };
  const out = await session.run(feeds);
  let logits = null;
  for (const name of session.outputNames) {
    const data = out[name].data;
    if (data.length === 1858) { logits = data; break; }
    if (!logits && data.length > 1000) logits = data;
  }
  if (!logits) throw new Error('policy output not found');
  const legal = board.moves({ verbose: true });
  const vals = legal.map(m => {
    const idx = moveToPolicyIndex(m, board);
    return { uci: m.from + m.to + (m.promotion || ''), v: idx == null ? -1e9 : logits[idx] };
  });
  const max = Math.max(...vals.map(x => x.v));
  let sum = 0; for (const x of vals) { x.p = Math.exp(x.v - max); sum += x.p; }
  let r = Math.random() * sum, chosen = vals[vals.length - 1];
  for (const x of vals) { r -= x.p; if (r <= 0) { chosen = x; break; } }
  return chosen.uci;
}
