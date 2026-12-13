/*
  Circuit Rush rules. Pure functions, no browser APIs, so they run under node --test.

  The board is a square grid of circuit tiles. A power source sits outside one edge of the board,
  next to one tile, and the energy core sits outside another edge. Each tile has a shape whose ends
  point in some of the four directions (up, right, down, left); a tap turns it a quarter turn
  clockwise. Current enters the board from the source, and passes from a tile to its neighbour only
  when both tiles have an end on their shared side (a reciprocal connection). The round is won when
  the current reaches the core.

  Directions are bits, so a tile's ends are a 4-bit mask:  UP 1 · RIGHT 2 · DOWN 4 · LEFT 8.
  Turning clockwise moves every end one step round: up → right → down → left → up.
  The board is a picture: it is never mirrored in Arabic, so these directions are physical.

  Boards come from fixed seeds (LEVEL_SEEDS), so every board a player can meet is known in advance;
  rules.test.js solves every one of them and checks it can be won and is not won before the first move.
*/
import { createRng } from '../../services/rng.js';
import { PREBUILT_BOARDS } from './prebuiltBoards.js';

export const UP = 1;
export const RIGHT = 2;
export const DOWN = 4;
export const LEFT = 8;
export const DIRECTIONS = Object.freeze([UP, RIGHT, DOWN, LEFT]);
const STEP = Object.freeze({ [UP]: [-1, 0], [RIGHT]: [0, 1], [DOWN]: [1, 0], [LEFT]: [0, -1] });
const OPPOSITE = Object.freeze({ [UP]: DOWN, [RIGHT]: LEFT, [DOWN]: UP, [LEFT]: RIGHT });
export const opposite = (direction) => OPPOSITE[direction];
const SIDE_DIRECTION = Object.freeze({ top: UP, right: RIGHT, bottom: DOWN, left: LEFT });

/* Each shape as it stands before any turn. A block is a burnt-out chip: no ends, never turns. */
export const SHAPES = Object.freeze({
  straight: UP | DOWN,
  corner: UP | RIGHT,
  tee: UP | RIGHT | DOWN,
  cross: UP | RIGHT | DOWN | LEFT,
  block: 0,
});

/* The ends of a mask after `turns` quarter turns clockwise (any whole number, negative included). */
export function rotateMask(mask, turns = 1) {
  let result = mask & 15;
  const steps = ((turns % 4) + 4) % 4;
  for (let i = 0; i < steps; i += 1) result = ((result << 1) | (result >> 3)) & 15;
  return result;
}

export const canTurn = (cell) => cell.shape !== 'block' && cell.shape !== 'cross';
export const connections = (cell) => rotateMask(SHAPES[cell.shape], cell.rot);
export const directionsOf = (mask) => DIRECTIONS.filter((direction) => mask & direction);

/* The tile beside a port, and the direction from that tile towards the port. */
export function portCell(size, port) {
  const last = size - 1;
  const [row, column] = {
    top: [0, port.index], bottom: [last, port.index], left: [port.index, 0], right: [port.index, last],
  }[port.side];
  return { index: row * size + column, row, column, direction: SIDE_DIRECTION[port.side] };
}

export function neighbour(size, index, direction) {
  const row = Math.floor(index / size) + STEP[direction][0];
  const column = (index % size) + STEP[direction][1];
  if (row < 0 || row >= size || column < 0 || column >= size) return null;
  return row * size + column;
}

/*
  Follows the current from the source (breadth first, each tile visited once, so loops end).
  → { powered: boolean per tile, parent: the tile each powered tile was reached from (-1 for the
      first), reached: the core is powered, path: the tiles from source to core when reached,
      leaks: powered ends that touch nothing (the board's edge, a block, a tile with no end facing
      back) as { index, direction } }
*/
export function traceCurrent(board) {
  const { size, cells } = board;
  const count = size * size;
  const powered = new Array(count).fill(false);
  const parent = new Array(count).fill(-1);
  const leaks = [];
  const start = portCell(size, board.source);
  const goal = portCell(size, board.target);
  let reached = false;
  if (connections(cells[start.index]) & start.direction) {
    powered[start.index] = true;
    const queue = [start.index];
    for (let head = 0; head < queue.length; head += 1) {
      const index = queue[head];
      for (const direction of directionsOf(connections(cells[index]))) {
        if (index === start.index && direction === start.direction) continue; // the source's own socket
        if (index === goal.index && direction === goal.direction) { reached = true; continue; }
        const next = neighbour(size, index, direction);
        if (next === null || !(connections(cells[next]) & opposite(direction))) { leaks.push({ index, direction }); continue; }
        if (!powered[next]) { powered[next] = true; parent[next] = index; queue.push(next); }
      }
    }
  }
  const path = [];
  if (reached) for (let index = goal.index; index !== -1; index = parent[index]) path.unshift(index);
  return { powered, parent, reached, path, leaks };
}

/*
  Checks a path tile by tile: it starts at the tile beside the source with an end facing the source,
  each step goes to a neighbouring tile and both tiles have ends on the shared side, no tile repeats,
  and it ends at the tile beside the core with an end facing the core.
*/
export function isValidPath(board, path) {
  const { size, cells } = board;
  if (!Array.isArray(path) || path.length === 0 || new Set(path).size !== path.length) return false;
  const start = portCell(size, board.source);
  const goal = portCell(size, board.target);
  if (path[0] !== start.index || !(connections(cells[start.index]) & start.direction)) return false;
  if (path.at(-1) !== goal.index || !(connections(cells[goal.index]) & goal.direction)) return false;
  for (let i = 1; i < path.length; i += 1) {
    const direction = DIRECTIONS.find((item) => neighbour(size, path[i - 1], item) === path[i]);
    if (!direction) return false;
    if (!(connections(cells[path[i - 1]]) & direction) || !(connections(cells[path[i]]) & opposite(direction))) return false;
  }
  return true;
}

/* The round is won only when the traced path is checked end to end. */
export function isSolved(board) {
  const trace = traceCurrent(board);
  return trace.reached && isValidPath(board, trace.path);
}

/* Fewest clockwise turns that give this tile both ends in `need`, from its current turn (Infinity if it never can). */
export function turnsToCover(cell, need) {
  if (cell.shape === 'block') return Infinity;
  for (let turns = 0; turns < 4; turns += 1) {
    if ((rotateMask(SHAPES[cell.shape], cell.rot + turns) & need) === need) return turns;
    if (!canTurn(cell)) break;
  }
  return Infinity;
}

/*
  The fewest taps that win this board, and one way to do it. Any won board has a simple path of
  tiles from the source to the core (the traced path), and each tile on it only needs ends towards
  the tile before and the tile after; tiles off the path never need to turn. So the fewest taps is
  the cheapest simple path, where a tile costs the turns it needs for its two ends. Depth first over
  simple paths, cut off as soon as a path costs as much as the best found.
  → { par, path, turns: [{ index, turns }] } or null when the board cannot be won.
*/
export function solve(board) {
  const { size, cells } = board;
  const start = portCell(size, board.source);
  const goal = portCell(size, board.target);
  const visited = new Array(size * size).fill(false);
  const route = [];
  let best = null;

  const visit = (index, entry, cost) => {
    if (best && cost >= best.par) return;
    visited[index] = true;
    for (const exit of DIRECTIONS) {
      if (exit === entry) continue;
      const step = turnsToCover(cells[index], entry | exit);
      if (step === Infinity || (best && cost + step >= best.par)) continue;
      route.push({ index, turns: step });
      if (index === goal.index && exit === goal.direction) {
        best = { par: cost + step, path: route.map((item) => item.index), turns: route.filter((item) => item.turns > 0).map((item) => ({ ...item })) };
      } else {
        const next = neighbour(size, index, exit);
        if (next !== null && !visited[next] && cells[next].shape !== 'block') visit(next, opposite(exit), cost + step);
      }
      route.pop();
    }
    visited[index] = false;
  };

  if (cells[start.index].shape !== 'block') visit(start.index, start.direction, 0);
  return best;
}

/* ── Levels ────────────────────────────────────────────────────────────── */

/*
  What makes each level harder: the board, the length and bends of the route, branching tiles that
  can be set many ways (tees, crosses), burnt-out blocks, and the fewest taps a board needs (par).
    pathLength  tiles on the planned route        bends    turns the route takes at least
    pathPieces  shapes that may carry the route   fill     shapes for every other tile
    blocks      burnt-out chips (never on the planned route)
    par         the fewest taps a board may need  sides    where the source and the core may sit
    route       tiles the cheapest winning route crosses at least (so a shortcut never makes a board trivial)
*/
export const CIRCUIT_LEVELS = Object.freeze({
  trainee: Object.freeze({
    size: 3, pathLength: [3, 5], bends: 1, blocks: 0, par: [3, 6], route: 3, sides: 'across',
    pathPieces: Object.freeze(['exact']), fill: Object.freeze(['straight', 'corner', 'corner']),
  }),
  engineer: Object.freeze({
    size: 4, pathLength: [6, 9], bends: 3, blocks: 0, par: [7, 12], route: 6, sides: 'any',
    pathPieces: Object.freeze(['exact', 'exact', 'tee']), fill: Object.freeze(['straight', 'corner', 'tee', 'tee', 'corner', 'cross']),
  }),
  expert: Object.freeze({
    size: 5, pathLength: [10, 15], bends: 5, blocks: 3, par: [12, 20], route: 9, sides: 'any',
    pathPieces: Object.freeze(['exact', 'exact', 'tee']), fill: Object.freeze(['tee', 'tee', 'corner', 'straight', 'tee', 'corner', 'cross']),
  }),
  // Master and Legend stay 6×6 so tiles keep a usable size on phones; they get harder through
  // longer, twistier routes, more branches and more burnt-out chips.
  master: Object.freeze({
    size: 6, pathLength: [14, 20], bends: 7, blocks: 4, par: [16, 26], route: 12, sides: 'any',
    pathPieces: Object.freeze(['exact', 'tee', 'tee']), fill: Object.freeze(['tee', 'tee', 'corner', 'straight', 'tee', 'corner', 'cross']),
  }),
  legend: Object.freeze({
    size: 6, pathLength: [18, 26], bends: 9, blocks: 5, par: [20, 34], route: 15, sides: 'any',
    pathPieces: Object.freeze(['exact', 'tee', 'tee']), fill: Object.freeze(['tee', 'tee', 'tee', 'corner', 'straight', 'corner', 'cross']),
  }),
});

/* Eight fixed boards per level; a round picks one of them. */
export const LEVEL_SEEDS = Object.freeze({
  trainee: Object.freeze([1101, 1102, 1103, 1104, 1105, 1106, 1107, 1108]),
  engineer: Object.freeze([2201, 2202, 2203, 2204, 2205, 2206, 2207, 2208]),
  expert: Object.freeze([3301, 3302, 3303, 3304, 3305, 3306, 3307, 3308]),
  master: Object.freeze([4401, 4402, 4403, 4404, 4405, 4406, 4407, 4408]),
  legend: Object.freeze([5501, 5502, 5503, 5505, 5507, 5508, 5509, 5510]),
});

const SIDES = ['top', 'right', 'bottom', 'left'];
const pick = (items, rng) => items[Math.floor(rng() * items.length)];

function choosePorts(config, rng) {
  const { size } = config;
  if (config.sides === 'across') {
    return { source: { side: 'left', index: Math.floor(rng() * size) }, target: { side: 'right', index: Math.floor(rng() * size) } };
  }
  const sourceSide = pick(SIDES, rng);
  const targetSide = pick(SIDES.filter((side) => side !== sourceSide), rng);
  return { source: { side: sourceSide, index: Math.floor(rng() * size) }, target: { side: targetSide, index: Math.floor(rng() * size) } };
}

/* A random simple route of tiles from `from` to `to`, its length in range, with at least `bends` bends. */
function randomRoute(size, from, to, [minLength, maxLength], bends, blocked, rng) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const route = [from];
    const seen = new Set(route);
    let budget = 4000;
    const walk = () => {
      budget -= 1;
      if (budget < 0) return false;
      const here = route.at(-1);
      if (here === to) return route.length >= minLength;
      if (route.length >= maxLength) return false;
      const options = DIRECTIONS.map((direction) => neighbour(size, here, direction)).filter((next) => next !== null && !seen.has(next) && !blocked.has(next));
      for (let i = options.length - 1; i > 0; i -= 1) { const j = Math.floor(rng() * (i + 1)); [options[i], options[j]] = [options[j], options[i]]; }
      for (const next of options) {
        route.push(next); seen.add(next);
        if (walk()) return true;
        route.pop(); seen.delete(next);
      }
      return false;
    };
    if (walk() && countBends(size, route) >= bends) return route;
  }
  return null;
}

const stepDirection = (size, from, to) => DIRECTIONS.find((direction) => neighbour(size, from, direction) === to);
function countBends(size, route) {
  let bends = 0;
  for (let i = 2; i < route.length; i += 1) if (stepDirection(size, route[i - 2], route[i - 1]) !== stepDirection(size, route[i - 1], route[i])) bends += 1;
  return bends;
}

/* The turn (0–3) that gives a shape both ends in `need`, or a random one when any will do. */
function turnFor(shape, need, rng) {
  const fits = [0, 1, 2, 3].filter((turns) => (rotateMask(SHAPES[shape], turns) & need) === need);
  return fits.length ? pick(fits, rng) : 0;
}

/*
  One board for a level, built from a planned route (so it can always be won), then scrambled:
  every tile that can turn gets a random turn. A scramble that is already won, or whose fewest taps
  fall outside the level's range, is drawn again. The par comes from solve(), not from the plan,
  because a shorter route through branching tiles may exist.
*/
export function generateBoard(levelId, rng) {
  const config = CIRCUIT_LEVELS[levelId];
  if (!config) throw new RangeError(`Unknown Circuit Rush level: ${levelId}`);
  const { size } = config;
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const ports = choosePorts(config, rng);
    const start = portCell(size, ports.source);
    const goal = portCell(size, ports.target);
    if (start.index === goal.index) continue;
    const route = randomRoute(size, start.index, goal.index, config.pathLength, config.bends, new Set(), rng);
    if (!route) continue;
    const onRoute = new Set(route);
    const cells = Array.from({ length: size * size }, () => ({ shape: pick(config.fill, rng), rot: 0 }));
    route.forEach((index, i) => {
      const entry = i === 0 ? start.direction : opposite(stepDirection(size, route[i - 1], index));
      const exit = i === route.length - 1 ? goal.direction : stepDirection(size, index, route[i + 1]);
      const piece = pick(config.pathPieces, rng);
      const shape = piece === 'tee' ? 'tee' : entry === opposite(exit) ? 'straight' : 'corner';
      cells[index] = { shape, rot: turnFor(shape, entry | exit, rng) };
    });
    const free = cells.map((_, index) => index).filter((index) => !onRoute.has(index));
    for (let i = 0; i < config.blocks && free.length; i += 1) {
      const [index] = free.splice(Math.floor(rng() * free.length), 1);
      cells[index] = { shape: 'block', rot: 0 };
    }
    for (let scramble = 0; scramble < 20; scramble += 1) {
      const board = { size, source: ports.source, target: ports.target, cells: cells.map((cell) => ({ shape: cell.shape, rot: canTurn(cell) ? Math.floor(rng() * 4) : 0 })) };
      if (isSolved(board)) continue;
      const solution = solve(board);
      if (solution && solution.par >= config.par[0] && solution.par <= config.par[1] && solution.path.length >= config.route) return { ...board, par: solution.par };
    }
  }
  throw new Error(`Could not build a Circuit Rush board for ${levelId}`);
}

const boardCache = new Map();
/*
  The level's fixed boards, built once from LEVEL_SEEDS. Master and Legend (6×6) take seconds to
  build, so they ship already built (prebuiltBoards.js); rules.test.js checks that every stored
  board is exactly what its seed builds.
*/
export function levelBoards(levelId) {
  if (!boardCache.has(levelId)) {
    if (!LEVEL_SEEDS[levelId]) throw new RangeError(`Unknown Circuit Rush level: ${levelId}`);
    const boards = PREBUILT_BOARDS[levelId] ?? LEVEL_SEEDS[levelId].map((seed) => generateBoard(levelId, createRng(seed)));
    boardCache.set(levelId, Object.freeze(boards));
  }
  return boardCache.get(levelId);
}

/* ── Scoring ───────────────────────────────────────────────────────────── */

/*
  Score (out of 1000): 500 for powering the core, up to 300 for taps (40 off for every tap beyond
  the board's fewest), and up to 200 for time (all of it within the level's target time, then less,
  to nothing at three times the target). Stars come from the score; every powered core earns at
  least one star, which opens the next level (the Arcade's shared rule).
*/
export const SCORE_MAX = 1000;
export const CLEAR_POINTS = 500;
export const MOVE_POINTS = 300;
export const MOVE_PENALTY = 40;
export const TIME_POINTS = 200;
export const TIME_TARGETS = Object.freeze({ trainee: 30_000, engineer: 75_000, expert: 120_000, master: 165_000, legend: 210_000 });
export const STAR_SCORES = Object.freeze({ three: 850, two: 650 });

export function scoreRound(levelId, { moves, par, timeMs }) {
  const target = TIME_TARGETS[levelId];
  if (!target) throw new RangeError(`Unknown Circuit Rush level: ${levelId}`);
  const extra = Math.max(0, moves - par);
  const movePoints = Math.max(0, MOVE_POINTS - MOVE_PENALTY * extra);
  const timePoints = timeMs <= target ? TIME_POINTS : Math.max(0, Math.round(TIME_POINTS * (1 - (timeMs - target) / (2 * target))));
  return { extra, movePoints, timePoints, score: CLEAR_POINTS + movePoints + timePoints };
}

export function starsForScore(score) {
  if (score >= STAR_SCORES.three) return 3;
  if (score >= STAR_SCORES.two) return 2;
  return 1;
}

/* ── A round ───────────────────────────────────────────────────────────── */

/*
  A restart replays the same board (boardIndex); a new round draws another one (nextBoardIndex).
  state: { levelId, boardIndex, board, phase: 'playing' | 'won', moves, spins (quarter turns shown per tile, for
  the turn animation), seq, event }. Events: { type: 'turn', index, powered, before, reached } and
  { type: 'won', index }. Taps on a block, a cross, or after the win change nothing.
*/
export function createCircuitGame(levelId, rng, boardIndex = null, { board: given } = {}) {
  // A server-held round (C80) plays the board the server sent: it is not one of the bundled boards.
  const boards = given ? null : levelBoards(levelId);
  const index = given ? null : Number.isInteger(boardIndex) && boards[boardIndex] ? boardIndex : Math.floor(rng() * boards.length);
  const board = given ?? boards[index];
  return {
    levelId,
    boardIndex: index,
    board: { ...board, cells: board.cells.map((cell) => ({ ...cell })) },
    phase: 'playing',
    moves: 0,
    spins: board.cells.map((cell) => cell.rot),
    seq: 0,
    event: null,
  };
}

/* Another of the level's boards for a new round, never the one just played. */
export function nextBoardIndex(levelId, current, rng) {
  const count = levelBoards(levelId).length;
  if (!Number.isInteger(current)) return Math.floor(rng() * count);
  return (current + 1 + Math.floor(rng() * (count - 1))) % count;
}

const poweredCount = (board) => traceCurrent(board).powered.filter(Boolean).length;

export function circuitReducer(state, action) {
  if (action.type !== 'turn' || state.phase !== 'playing') return state;
  const cell = state.board.cells[action.index];
  if (!cell || !canTurn(cell)) return state;
  const before = poweredCount(state.board);
  const cells = state.board.cells.map((item, index) => (index === action.index ? { ...item, rot: (item.rot + 1) % 4 } : item));
  const board = { ...state.board, cells };
  const spins = state.spins.map((spin, index) => (index === action.index ? spin + 1 : spin));
  const won = isSolved(board);
  const seq = state.seq + 1;
  return {
    ...state,
    board,
    spins,
    moves: state.moves + 1,
    phase: won ? 'won' : 'playing',
    seq,
    event: won ? { type: 'won', index: action.index, seq } : { type: 'turn', index: action.index, before, powered: poweredCount(board), seq },
  };
}
