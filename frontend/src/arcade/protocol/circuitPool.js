/*
  Circuit Rush pool boards (RELEASE-PLAN.md stage B): the one canonical text form of a board, and the
  checks every pool board must pass — when it is generated, and again by the server before a player
  ever sees it. The checks use the game's own rules, so a pool board is exactly as hard as the
  generator makes it today. Never imported by the app's screens.
*/
import { CIRCUIT_LEVELS, SHAPES, circuitReducer, createCircuitGame, isSolved, levelBoards, solve } from '../games/circuit/rules.js';

export const POOL_LEVELS = Object.freeze(['master', 'legend']);
const SIDES = Object.freeze(['top', 'right', 'bottom', 'left']);
const keysAre = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

/* The board as text, with its fields in a fixed order and no spaces. */
export function canonicalBoard(board) {
  const port = (value) => ({ side: value.side, index: value.index });
  return JSON.stringify({
    size: board.size, source: port(board.source), target: port(board.target), par: board.par,
    cells: board.cells.map((cell) => ({ shape: cell.shape, rot: cell.rot })),
  });
}

/*
  → { ok: true } or { ok: false, reason }, reason 'format' (not a well-formed board of this level) or
  'rules' (well formed, but not a board the game would deal: unsolvable, already solved, wrong fewest
  taps, too short a route, or the solver's own taps do not light the core).
*/
export function validateCircuitBoard(levelId, board) {
  const config = CIRCUIT_LEVELS[levelId];
  if (!POOL_LEVELS.includes(levelId) || !config) return { ok: false, reason: 'format' };
  if (!keysAre(board, ['size', 'source', 'target', 'par', 'cells'])) return { ok: false, reason: 'format' };
  const { size, cells } = board;
  if (size !== config.size || !Array.isArray(cells) || cells.length !== size * size || !Number.isInteger(board.par)) return { ok: false, reason: 'format' };
  for (const port of [board.source, board.target]) {
    if (!keysAre(port, ['side', 'index']) || !SIDES.includes(port.side) || !Number.isInteger(port.index) || port.index < 0 || port.index >= size) {
      return { ok: false, reason: 'format' };
    }
  }
  if (board.source.side === board.target.side && board.source.index === board.target.index) return { ok: false, reason: 'format' };
  for (const cell of cells) {
    if (!keysAre(cell, ['shape', 'rot']) || !Object.hasOwn(SHAPES, cell.shape) || !Number.isInteger(cell.rot) || cell.rot < 0 || cell.rot > 3) {
      return { ok: false, reason: 'format' };
    }
    if ((cell.shape === 'block' || cell.shape === 'cross') && cell.rot !== 0) return { ok: false, reason: 'format' };
  }
  if (cells.filter((cell) => cell.shape === 'block').length !== config.blocks) return { ok: false, reason: 'rules' };
  if (isSolved(board)) return { ok: false, reason: 'rules' };
  const solution = solve(board);
  if (!solution || solution.par !== board.par || board.par < config.par[0] || board.par > config.par[1] || solution.path.length < config.route) {
    return { ok: false, reason: 'rules' };
  }
  // The solver's own taps must light the core in the real game.
  let state = createCircuitGame(levelId, null, null, { board });
  for (const { index, turns } of solution.turns) for (let i = 0; i < turns; i += 1) state = circuitReducer(state, { type: 'turn', index });
  if (state.phase !== 'won') return { ok: false, reason: 'rules' };
  return { ok: true };
}

/* A board's text, read back strictly: it must parse, be in canonical form and pass every check. → the board, or null. */
export function readPoolBoard(levelId, text) {
  let board;
  try { board = JSON.parse(text); } catch { return { board: null, reason: 'format' }; }
  if (!keysAre(board, ['size', 'source', 'target', 'par', 'cells'])) return { board: null, reason: 'format' };
  const checked = validateCircuitBoard(levelId, board);
  if (!checked.ok) return { board: null, reason: checked.reason };
  if (canonicalBoard(board) !== text) return { board: null, reason: 'format' };
  return { board, reason: null };
}

/* True when the board is one of the boards the app's bundle ships for Practice. */
export function isBundledBoard(levelId, board) {
  const text = canonicalBoard(board);
  return levelBoards(levelId).some((bundled) => canonicalBoard(bundled) === text);
}
