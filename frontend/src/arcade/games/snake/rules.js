/*
  Robo Snake rules. Pure functions, no browser APIs and no clocks, so they run under node --test.
  The round screen drives the timing: it sends a `tick` every stepMs(state) of running time, and the
  player's direction presses as `turn` actions.

  The arena is a square grid. The robotic snake moves one cell per tick in its direction; collecting
  an energy orb adds points and one segment, and the snake speeds up a little. Leaving the arena,
  hitting an obstacle or the snake's own body ends the run. Collecting the level's target of orbs
  completes it. The grid is a picture of space, so it is never mirrored: left is always left.

  Every orb has a quick window: as many steps as the shortest way to it plus a little slack. An orb
  collected inside its window earns the quick bonus. On Expert (Energy Rush) an orb left too long
  fades out and appears somewhere else.

  Orb places come from the round's seed, so a restart replays exactly the same orbs (for the same
  moves) and a new round draws a new seed.
*/
import { createRng } from '../../services/rng.js';

export const DIRECTIONS = Object.freeze({
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
});
export const OPPOSITE = Object.freeze({ up: 'down', down: 'up', left: 'right', right: 'left' });
export const START_LENGTH = 3;
export const MAX_QUEUED_TURNS = 2; // two quick presses (e.g. up then left) make a U-turn over two steps

const cells = (list) => Object.freeze(list.map(([x, y]) => Object.freeze({ x, y })));
const row = (y, x0, x1) => Array.from({ length: x1 - x0 + 1 }, (_, i) => [x0 + i, y]);
const column = (x, y0, y1) => Array.from({ length: y1 - y0 + 1 }, (_, i) => [x, y0 + i]);

/*
  Per level:
    size        the arena is size × size cells
    target      energy orbs to collect to complete the level
    startMs     time per step at the start   minMs  the fastest it gets   speedUpMs  faster per orb
    slack       steps added to the shortest way to an orb for its quick window
    fadeSteps   Energy Rush only: steps an orb lasts after its quick window before it moves
    obstacles   cells the snake must avoid (fixed layouts, so every round is fair and known)
    challenge   the level's name for its challenge
*/
export const SNAKE_LEVELS = Object.freeze({
  trainee: Object.freeze({
    size: 13, target: 10, startMs: 230, minMs: 150, speedUpMs: 8, slack: 8, fadeSteps: null,
    obstacles: cells([]),
    challenge: Object.freeze(['جمع الطاقة', 'Energy Collection']),
  }),
  engineer: Object.freeze({
    size: 15, target: 14, startMs: 190, minMs: 120, speedUpMs: 5, slack: 8, fadeSteps: null,
    obstacles: cells([
      [4, 3], [5, 3], [6, 3], [4, 4], [4, 5], // four corner brackets, one column in from the start lane
      [10, 3], [9, 3], [8, 3], [10, 4], [10, 5],
      [4, 11], [5, 11], [6, 11], [4, 10], [4, 9],
      [10, 11], [9, 11], [8, 11], [10, 10], [10, 9],
      [7, 5], [7, 6], [7, 8], [7, 9], // a centre gate, open on the start row
    ]),
    challenge: Object.freeze(['منطقة العوائق', 'Obstacle Zone']),
  }),
  expert: Object.freeze({
    size: 17, target: 18, startMs: 165, minMs: 100, speedUpMs: 4, slack: 6, fadeSteps: 12,
    obstacles: cells([
      ...row(3, 3, 6), ...row(3, 10, 13), ...row(13, 3, 6), ...row(13, 10, 13), // four bars
      ...column(8, 5, 6), ...column(8, 10, 11), // a centre gate, open on the start row
      [5, 6], [11, 6], [5, 10], [11, 10], // four pylons inside
      [1, 1], [15, 1], [1, 15], [15, 15], // and four in the corners
    ]),
    challenge: Object.freeze(['اندفاع الطاقة', 'Energy Rush']),
  }),
  /*
    Master and Legend: PROVISIONAL values, Pending Human Playtest (COMPETITIVE-LEAGUE-DESIGN.md C83,
    DECISION-LOG D31). Same mechanics, a bigger arena, more orbs, a faster snake, a tighter quick window
    and orbs that fade sooner. Checked only with the test bot; not final until real players try them.
  */
  master: Object.freeze({
    size: 19, target: 22, startMs: 150, minMs: 90, speedUpMs: 3, slack: 5, fadeSteps: 10,
    obstacles: cells([
      ...row(3, 3, 7), ...row(3, 11, 15), ...row(15, 3, 7), ...row(15, 11, 15), // four bars
      ...column(9, 5, 7), ...column(9, 11, 13), // a centre gate, open on the start row
      [6, 6], [12, 6], [6, 12], [12, 12], // four pylons inside
      [1, 1], [17, 1], [1, 17], [17, 17], // and four in the corners
    ]),
    challenge: Object.freeze(['متاهة الطاقة', 'Energy Maze']),
  }),
  legend: Object.freeze({
    size: 19, target: 26, startMs: 140, minMs: 85, speedUpMs: 3, slack: 4, fadeSteps: 8,
    obstacles: cells([
      ...row(3, 3, 7), ...row(3, 11, 15), ...row(15, 3, 7), ...row(15, 11, 15),
      ...column(9, 5, 7), ...column(9, 11, 13),
      [6, 6], [12, 6], [6, 12], [12, 12],
      [1, 1], [17, 1], [1, 17], [17, 17],
      [9, 1], [9, 17], [17, 9], [14, 8], [14, 10], // Master's layout plus five more
    ]),
    challenge: Object.freeze(['عاصفة الطاقة', 'Energy Storm']),
  }),
});

/* ── Score ─────────────────────────────────────────────────────────────── */

/*
  Simple on purpose:
    energy      50 points for every orb
    quick       25 more for an orb collected inside its quick window
    completion  200 for collecting the level's target
  Stars, for a completed level only: 1 for completing it, 2 when at least 40 % of the orbs were quick,
  3 from 75 %. A run that crashes first earns no stars and saves nothing (its score is shown, never kept).
*/
export const ENERGY_POINTS = 50;
export const QUICK_BONUS = 25;
export const COMPLETION_BONUS = 200;
export const STAR_SHARES = Object.freeze({ three: 0.75, two: 0.4 });

export const levelConfig = (levelId) => {
  const config = SNAKE_LEVELS[levelId];
  if (!config) throw new RangeError(`Unknown Robo Snake level: ${levelId}`);
  return config;
};

/* The most a level can score: every orb quick, plus the completion bonus. */
export const maxScore = (levelId) => levelConfig(levelId).target * (ENERGY_POINTS + QUICK_BONUS) + COMPLETION_BONUS;

/* ── The arena ─────────────────────────────────────────────────────────── */

const key = (cell) => `${cell.x},${cell.y}`;
const OBSTACLE_KEYS = Object.freeze(Object.fromEntries(Object.entries(SNAKE_LEVELS).map(([id, config]) => [id, new Set(config.obstacles.map(key))])));

export const isObstacle = (levelId, cell) => OBSTACLE_KEYS[levelId].has(key(cell));
export const inArena = (size, cell) => cell.x >= 0 && cell.y >= 0 && cell.x < size && cell.y < size;
export const sameCell = (a, b) => Boolean(a && b) && a.x === b.x && a.y === b.y;
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/* The snake starts on the middle row, a quarter in, heading right, its body trailing to the left. */
export function startSnake(size) {
  const y = Math.floor(size / 2); const x = Math.floor(size / 4);
  return Array.from({ length: START_LENGTH }, (_, i) => ({ x: x - i, y }));
}

/* Time per step after `collected` orbs: a little faster with every orb (the Speed Boost). */
export const stepMsFor = (levelId, collected) => {
  const config = levelConfig(levelId);
  return Math.max(config.minMs, config.startMs - config.speedUpMs * collected);
};
export const stepMs = (state) => stepMsFor(state.levelId, state.collected);

/*
  A new orb: any free cell (not the snake, not an obstacle, not the old orb) at least two steps from
  the head, so it never appears under the snake's nose. Each orb draws from its own seed (the round's
  seed and the orb's number), so placing one never changes the next.
*/
export function placeOrb(state, number) {
  const { size } = levelConfig(state.levelId);
  const taken = new Set(state.snake.map(key));
  const head = state.snake[0];
  const free = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = { x, y };
      if (taken.has(key(cell)) || isObstacle(state.levelId, cell) || sameCell(cell, state.orb) || manhattan(cell, head) < 2) continue;
      free.push(cell);
    }
  }
  if (!free.length) return null;
  const rng = createRng(orbSeed(state, number));
  const cell = free[Math.floor(rng() * free.length)];
  const config = levelConfig(state.levelId);
  const quickUntil = state.steps + manhattan(head, cell) + config.slack;
  return { x: cell.x, y: cell.y, number, bornAt: state.steps, quickUntil, fadesAt: config.fadeSteps ? quickUntil + config.fadeSteps : null };
}

/*
  The seed of orb `number`: in practice it comes from the round's seed, as always. A round whose
  content stays on the server (C80) has no round seed on the device; it carries the orb seeds the
  server has revealed so far in `orbSeeds` (the current orb and the next two), and placing an orb
  whose seed has not arrived yet is refused (code 'content_pending'), never guessed.
*/
export function orbSeed(state, number) {
  if (!state.orbSeeds) return (state.seed + Math.imul(number + 1, 0x9E3779B1)) >>> 0;
  const seed = state.orbSeeds[number];
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) {
    throw Object.assign(new RangeError(`Robo Snake orb ${number} has not been revealed`), { code: 'content_pending', item: number });
  }
  return seed;
}

/* Adds seeds the server has just revealed ({ number: seed }) to a server-held round. */
export const withOrbSeeds = (state, seeds) => ({ ...state, orbSeeds: { ...state.orbSeeds, ...seeds } });

/* ── A round ───────────────────────────────────────────────────────────── */

/*
  phase: 'ready'   the snake waits for the first direction (any but straight back)
         'playing' it moves one cell per tick
         'won'     the target was collected      'over'  it crashed (reason: wall, obstacle, self)
  A turn is queued (at most two) and used on the next ticks; a turn that repeats the current
  direction or reverses it is ignored, so a quick double press can never fold the snake onto itself.
*/
export function createSnakeGame(levelId, seed, { orbSeeds } = {}) {
  const config = levelConfig(levelId);
  // A server-held round (orbSeeds given) has no round seed on the device.
  if (orbSeeds ? seed !== null : !Number.isInteger(seed)) throw new TypeError('A Robo Snake round needs a whole-number seed, or null with revealed orb seeds');
  const base = {
    levelId, seed, size: config.size, target: config.target,
    snake: startSnake(config.size), dir: 'right', queue: [],
    orb: null, orbs: 0, collected: 0, quick: 0, missed: 0, steps: 0, score: 0,
    phase: 'ready', crash: null, seq: 0, event: null,
    ...(orbSeeds ? { orbSeeds: { ...orbSeeds } } : {}),
  };
  return { ...base, orb: placeOrb(base, 0), orbs: 1 };
}

const withEvent = (state, changes, event) => {
  const seq = state.seq + 1;
  return { ...state, ...changes, seq, event: event ? { ...event, seq } : null };
};

export const isFinished = (state) => state.phase === 'won' || state.phase === 'over';
/* The direction the next tick will take (the last queued turn, or the current direction). */
export const heading = (state) => state.queue.at(-1) ?? state.dir;

/* A quick pickup is still possible this step. */
export const quickOpen = (state) => Boolean(state.orb) && state.steps < state.orb.quickUntil;
/* How much of the orb's quick window is left, 0–1 (for the ring round the orb). */
export function quickLeft(state) {
  const orb = state.orb;
  if (!orb) return 0;
  const span = orb.quickUntil - orb.bornAt;
  return span > 0 ? Math.max(0, Math.min(1, (orb.quickUntil - state.steps) / span)) : 0;
}
/* Energy Rush: an orb in its last steps before it moves (it flickers). */
export const orbFading = (state) => Boolean(state.orb?.fadesAt) && state.steps >= state.orb.quickUntil;

function turn(state, dir) {
  if (!DIRECTIONS[dir] || isFinished(state)) return state;
  const last = heading(state);
  if (dir === last || dir === OPPOSITE[last] || state.queue.length >= MAX_QUEUED_TURNS) {
    // The first press must still start the round when it repeats the starting direction.
    return state.phase === 'ready' && dir === last ? withEvent(state, { phase: 'playing' }, { type: 'start' }) : state;
  }
  const queue = [...state.queue, dir];
  return state.phase === 'ready' ? withEvent(state, { phase: 'playing', queue }, { type: 'start' }) : { ...state, queue };
}

function crashOf(state, next, willGrow) {
  if (!inArena(state.size, next)) return 'wall';
  if (isObstacle(state.levelId, next)) return 'obstacle';
  // The tail moves out of the way this step, unless the snake is growing.
  const body = willGrow ? state.snake : state.snake.slice(0, -1);
  return body.some((cell) => sameCell(cell, next)) ? 'self' : null;
}

function tick(state) {
  if (state.phase !== 'playing') return state;
  const [dir, ...queue] = state.queue.length ? state.queue : [state.dir];
  const move = DIRECTIONS[dir];
  const head = state.snake[0];
  const next = { x: head.x + move.x, y: head.y + move.y };
  const eats = sameCell(next, state.orb);
  const reason = crashOf(state, next, eats);
  const steps = state.steps + 1;
  if (reason) return withEvent(state, { dir, queue: [], steps, phase: 'over', crash: { reason, at: next } }, { type: 'crash', reason, at: next });

  const snake = [next, ...(eats ? state.snake : state.snake.slice(0, -1))];
  const moved = { ...state, dir, queue, snake, steps };
  if (eats) {
    const quick = state.steps < state.orb.quickUntil; // the step that reaches the orb counts inside the window
    const points = ENERGY_POINTS + (quick ? QUICK_BONUS : 0);
    const collected = state.collected + 1;
    const changes = { collected, quick: state.quick + (quick ? 1 : 0), score: state.score + points };
    if (collected >= state.target) {
      return withEvent(moved, { ...changes, orb: null, phase: 'won', score: changes.score + COMPLETION_BONUS }, { type: 'won', at: next, quick, points });
    }
    const orb = placeOrb({ ...moved, ...changes, orb: null }, state.orbs);
    return withEvent(moved, { ...changes, orb, orbs: state.orbs + 1 }, { type: 'collect', at: next, quick, points });
  }
  if (state.orb?.fadesAt !== null && state.orb?.fadesAt !== undefined && steps >= state.orb.fadesAt) {
    const orb = placeOrb({ ...moved, orb: state.orb }, state.orbs);
    return withEvent(moved, { orb, orbs: state.orbs + 1, missed: state.missed + 1 }, { type: 'faded', at: { x: state.orb.x, y: state.orb.y } });
  }
  return { ...moved, event: null };
}

export function snakeReducer(state, action) {
  switch (action.type) {
    case 'turn': return turn(state, action.dir);
    case 'tick': return tick(state);
    default: return state;
  }
}

/* ── Result ────────────────────────────────────────────────────────────── */

/* The run's score and where it came from. Kept apart from the round so a future leaderboard can use it as is. */
export function scoreRun(state) {
  const completed = state.phase === 'won';
  const energyPoints = state.collected * ENERGY_POINTS;
  const quickPoints = state.quick * QUICK_BONUS;
  const completionPoints = completed ? COMPLETION_BONUS : 0;
  return {
    completed, energyPoints, quickPoints, completionPoints,
    score: energyPoints + quickPoints + completionPoints,
    collected: state.collected, quick: state.quick, missed: state.missed, target: state.target,
    max: maxScore(state.levelId), crash: state.crash?.reason ?? null,
  };
}

export function starsFor({ completed, quick, target }) {
  if (!completed) return 0;
  const share = quick / target;
  if (share >= STAR_SHARES.three) return 3;
  if (share >= STAR_SHARES.two) return 2;
  return 1;
}
