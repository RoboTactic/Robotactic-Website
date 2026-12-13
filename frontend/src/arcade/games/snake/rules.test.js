import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLETION_BONUS, DIRECTIONS, ENERGY_POINTS, QUICK_BONUS, SNAKE_LEVELS, START_LENGTH,
  createSnakeGame, heading, inArena, isObstacle, levelConfig, maxScore, orbFading, placeOrb, quickLeft, scoreRun, snakeReducer,
  starsFor, startSnake, stepMs, stepMsFor,
} from './rules.js';
import { ARCADE_GAMES } from '../../data/games.js';
import { MAX_TOTAL_STARS, createDefaultRecord, getLevelStates, normalizeRecord, recordLevelResult } from '../../domain/progress.js';

const LEVELS = Object.keys(SNAKE_LEVELS);
const turn = (state, dir) => snakeReducer(state, { type: 'turn', dir });
const tick = (state, times = 1) => { let s = state; for (let i = 0; i < times; i += 1) s = snakeReducer(s, { type: 'tick' }); return s; };
/* A round with the orb put somewhere chosen by the test (out of the way unless given). */
const withOrb = (state, x, y) => ({ ...state, orb: { x, y, number: 0, bornAt: state.steps, quickUntil: state.steps + 10, fadesAt: null } });
const far = (state) => withOrb(state, state.size - 1, 0);

/* ── The arena and the levels ─────────────────────────────────────────── */

test('five levels in order: each longer and faster, never smaller, with Trainee free of obstacles', () => {
  assert.deepEqual(LEVELS, ['trainee', 'engineer', 'expert', 'master', 'legend']);
  const all = LEVELS.map(levelConfig);
  const [a, b, c, d, e] = all;
  all.slice(1).forEach((level, i) => {
    const before = all[i];
    assert.ok(level.size >= before.size, `${LEVELS[i + 1]}: never a smaller arena`);
    assert.ok(level.target > before.target, `${LEVELS[i + 1]}: more orbs`);
    assert.ok(level.startMs < before.startMs, `${LEVELS[i + 1]}: starts faster`);
    assert.ok(level.minMs < before.minMs, `${LEVELS[i + 1]}: tops out faster`);
    assert.ok(level.slack <= before.slack, `${LEVELS[i + 1]}: a quick window no wider`);
  });
  assert.ok(a.size < b.size && b.size < c.size && c.size < d.size, 'Trainee to Master grow');
  assert.equal(a.obstacles.length, 0);
  assert.ok(b.obstacles.length > 0 && c.obstacles.length > b.obstacles.length && d.obstacles.length > c.obstacles.length && e.obstacles.length > d.obstacles.length);
  assert.equal(a.fadeSteps, null); assert.equal(b.fadeSteps, null);
  assert.ok(c.fadeSteps > d.fadeSteps && d.fadeSteps > e.fadeSteps && e.fadeSteps > 0, 'from Expert on, orbs fade, sooner each level');
});

test('Master and Legend are the provisional C83 values (Pending Human Playtest)', () => {
  const pick = ({ size, target, startMs, minMs, speedUpMs, slack, fadeSteps, obstacles }) => ({ size, target, startMs, minMs, speedUpMs, slack, fadeSteps, obstacles: obstacles.length });
  assert.deepEqual(pick(levelConfig('master')), { size: 19, target: 22, startMs: 150, minMs: 90, speedUpMs: 3, slack: 5, fadeSteps: 10, obstacles: 34 });
  assert.deepEqual(pick(levelConfig('legend')), { size: 19, target: 26, startMs: 140, minMs: 85, speedUpMs: 3, slack: 4, fadeSteps: 8, obstacles: 39 });
  assert.deepEqual([maxScore('master'), maxScore('legend')], [1850, 2150]);
});

test('obstacles stay inside the arena, never repeat, keep the start lane clear and leave every free cell reachable', () => {
  for (const id of LEVELS) {
    const { size, obstacles } = levelConfig(id);
    const keys = obstacles.map((c) => `${c.x},${c.y}`);
    assert.equal(new Set(keys).size, keys.length, `${id}: no obstacle twice`);
    for (const cell of obstacles) assert.ok(inArena(size, cell), `${id}: ${cell.x},${cell.y} inside`);
    const start = startSnake(size);
    for (const cell of start) assert.ok(!isObstacle(id, cell), `${id}: the snake never starts on an obstacle`);
    // The first six cells ahead of the head are open, and at least four up and down, so no first press crashes at once.
    for (let i = 1; i <= 6; i += 1) assert.ok(!isObstacle(id, { x: start[0].x + i, y: start[0].y }), `${id}: lane cell ${i} is open`);
    for (let i = 1; i <= 4; i += 1) {
      assert.ok(!isObstacle(id, { x: start[0].x, y: start[0].y - i }), `${id}: ${i} up from the start is open`);
      assert.ok(!isObstacle(id, { x: start[0].x, y: start[0].y + i }), `${id}: ${i} down from the start is open`);
    }
    // Flood fill: every open cell can be reached from the start.
    const open = size * size - obstacles.length;
    const seen = new Set([`${start[0].x},${start[0].y}`]); const todo = [start[0]];
    while (todo.length) {
      const cell = todo.pop();
      for (const move of Object.values(DIRECTIONS)) {
        const next = { x: cell.x + move.x, y: cell.y + move.y };
        const k = `${next.x},${next.y}`;
        if (inArena(size, next) && !isObstacle(id, next) && !seen.has(k)) { seen.add(k); todo.push(next); }
      }
    }
    assert.equal(seen.size, open, `${id}: one connected arena`);
  }
});

test('a round starts waiting, three segments long, heading right, with an orb in a free cell', () => {
  for (const id of LEVELS) {
    const state = createSnakeGame(id, 42);
    assert.equal(state.phase, 'ready');
    assert.equal(state.snake.length, START_LENGTH);
    assert.equal(state.dir, 'right');
    assert.ok(state.orb && inArena(state.size, state.orb));
    assert.ok(!isObstacle(id, state.orb));
    assert.ok(!state.snake.some((c) => c.x === state.orb.x && c.y === state.orb.y));
    assert.equal(tick(state, 5), state, 'nothing moves before the first direction');
  }
});

test('the same seed gives the same orbs; a new seed usually another', () => {
  assert.deepEqual(createSnakeGame('engineer', 7).orb, createSnakeGame('engineer', 7).orb);
  const places = new Set(Array.from({ length: 20 }, (_, i) => { const o = createSnakeGame('engineer', i + 1).orb; return `${o.x},${o.y}`; }));
  assert.ok(places.size > 10);
});

/* ── Moving ────────────────────────────────────────────────────────────── */

test('the snake moves one cell per tick in all four directions, and its body follows', () => {
  let state = far(createSnakeGame('trainee', 1));
  const start = state.snake[0];
  state = turn(state, 'right'); // starts the round
  assert.equal(state.phase, 'playing');
  state = tick(state);
  assert.deepEqual(state.snake[0], { x: start.x + 1, y: start.y });
  assert.deepEqual(state.snake[1], start, 'the body follows the head');
  assert.equal(state.snake.length, START_LENGTH);
  state = tick(turn(state, 'down'));
  assert.deepEqual(state.snake[0], { x: start.x + 1, y: start.y + 1 });
  state = tick(turn(state, 'left'));
  assert.deepEqual(state.snake[0], { x: start.x, y: start.y + 1 });
  state = tick(turn(state, 'up'), 1);
  // Back to where it started: the body has moved on, so that cell is free again.
  assert.deepEqual(state.snake[0], { x: start.x, y: start.y });
  assert.equal(state.phase, 'playing');
});

test('reversing straight back is ignored, before and during the round', () => {
  let state = far(createSnakeGame('trainee', 1));
  assert.equal(turn(state, 'left'), state, 'the first press cannot reverse the snake');
  state = turn(state, 'up');
  assert.equal(state.phase, 'playing');
  assert.equal(heading(state), 'up');
  assert.equal(turn(state, 'down'), state, 'the reverse of a queued turn is ignored too');
  state = tick(state);
  assert.equal(turn(state, 'down'), state);
  assert.equal(turn(state, 'up'), state, 'the same direction again changes nothing');
});

test('two quick presses make a U-turn over two steps, never a fold', () => {
  let state = turn(far(createSnakeGame('trainee', 1)), 'right');
  state = tick(state, 2);
  const head = state.snake[0];
  state = turn(turn(state, 'down'), 'left'); // pressed within one step
  assert.deepEqual(state.queue, ['down', 'left']);
  assert.equal(turn(state, 'up'), state, 'at most two turns wait in the queue');
  state = tick(state);
  assert.deepEqual(state.snake[0], { x: head.x, y: head.y + 1 });
  state = tick(state);
  assert.deepEqual(state.snake[0], { x: head.x - 1, y: head.y + 1 });
  assert.equal(state.phase, 'playing');
});

test('speed rises with every orb, down to the level’s fastest', () => {
  for (const id of LEVELS) {
    const config = levelConfig(id);
    assert.equal(stepMsFor(id, 0), config.startMs);
    assert.ok(stepMsFor(id, 1) < config.startMs);
    assert.equal(stepMsFor(id, 999), config.minMs);
    for (let n = 0; n < config.target; n += 1) assert.ok(stepMsFor(id, n + 1) <= stepMsFor(id, n));
  }
  assert.equal(stepMs(createSnakeGame('expert', 3)), SNAKE_LEVELS.expert.startMs);
});

/* ── Collisions ────────────────────────────────────────────────────────── */

test('leaving the arena ends the run', () => {
  let state = turn(far(createSnakeGame('trainee', 2)), 'up');
  const steps = state.snake[0].y;
  state = tick(state, steps); // reaches row 0
  assert.equal(state.phase, 'playing');
  state = tick(state);
  assert.equal(state.phase, 'over');
  assert.equal(state.crash.reason, 'wall');
  assert.equal(state.event.type, 'crash');
  assert.equal(tick(state), state, 'a finished run never moves');
  assert.equal(turn(state, 'left'), state);
});

test('hitting an obstacle ends the run', () => {
  // Engineer: the centre gate has a block at (7, 6), just above the start row.
  let state = far(createSnakeGame('engineer', 3));
  state = { ...state, snake: [{ x: 7, y: 7 }, { x: 6, y: 7 }, { x: 5, y: 7 }] };
  state = tick(turn(state, 'up'));
  assert.equal(state.phase, 'over');
  assert.equal(state.crash.reason, 'obstacle');
});

test('running into its own body ends the run; following its own tail does not', () => {
  // A long snake in a ring: turning into the middle of its body crashes.
  const ring = [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 4, y: 4 }];
  let state = { ...far(createSnakeGame('trainee', 4)), snake: ring, dir: 'left', phase: 'playing' };
  const hit = tick(turn(state, 'down')); // (5, 6) is body
  assert.equal(hit.phase, 'over'); assert.equal(hit.crash.reason, 'self');
  // A square of four: the head steps into the cell the tail is leaving, which is allowed.
  const square = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }];
  state = { ...far(createSnakeGame('trainee', 4)), snake: square, dir: 'up', phase: 'playing' };
  const chase = tick(turn(state, 'right'));
  assert.equal(chase.phase, 'playing');
  assert.deepEqual(chase.snake[0], { x: 6, y: 5 });
});

test('the tail cell is not free when the snake is growing into it', () => {
  // The head is about to eat an orb in the cell where its tail is: growing keeps the tail, so it crashes.
  const square = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }];
  const state = { ...withOrb(createSnakeGame('trainee', 4), 6, 5), snake: square, dir: 'up', phase: 'playing' };
  const result = tick(turn(state, 'right'));
  assert.equal(result.phase, 'over');
  assert.equal(result.crash.reason, 'self');
});

/* ── Energy and score ──────────────────────────────────────────────────── */

test('collecting an orb adds points and one segment, and a new orb appears in a free cell', () => {
  let state = turn(createSnakeGame('trainee', 5), 'right');
  const head = state.snake[0];
  state = withOrb(state, head.x + 2, head.y);
  state = tick(state, 2);
  assert.equal(state.collected, 1);
  assert.equal(state.snake.length, START_LENGTH + 1);
  assert.equal(state.score, ENERGY_POINTS + QUICK_BONUS);
  assert.equal(state.event.type, 'collect');
  assert.equal(state.event.quick, true);
  assert.ok(state.orb && !state.snake.some((c) => c.x === state.orb.x && c.y === state.orb.y));
  assert.ok(Math.abs(state.orb.x - state.snake[0].x) + Math.abs(state.orb.y - state.snake[0].y) >= 2, 'never right under the head');
});

test('the quick bonus needs the orb inside its window: shortest way plus the slack', () => {
  const base = turn(createSnakeGame('trainee', 6), 'right');
  const head = base.snake[0];
  const orb = (quickUntil) => ({ x: head.x + 3, y: head.y, number: 0, bornAt: 0, quickUntil, fadesAt: null });
  const inTime = tick({ ...base, orb: orb(3) }, 3); // reached on the 3rd step: steps before it was 2 < 3
  assert.equal(inTime.quick, 1);
  const late = tick({ ...base, orb: orb(2) }, 3);
  assert.equal(late.collected, 1);
  assert.equal(late.quick, 0);
  assert.equal(late.score, ENERGY_POINTS);
  // A placed orb's window is the shortest way plus the level's slack.
  const placed = placeOrb(base, 3);
  assert.equal(placed.quickUntil, base.steps + Math.abs(placed.x - head.x) + Math.abs(placed.y - head.y) + SNAKE_LEVELS.trainee.slack);
  assert.ok(quickLeft({ ...base, orb: placed }) === 1);
});

test('Energy Rush: an orb left too long fades and moves; the miss is counted, nothing else changes', () => {
  let state = turn(createSnakeGame('expert', 9), 'right');
  state = { ...state, orb: { x: 16, y: 0, number: 0, bornAt: 0, quickUntil: 2, fadesAt: 4 } };
  state = tick(state, 2);
  assert.equal(orbFading(state), true, 'past its quick window the orb flickers');
  state = tick(state, 2);
  assert.equal(state.missed, 1);
  assert.equal(state.event.type, 'faded');
  assert.notDeepEqual({ x: state.orb.x, y: state.orb.y }, { x: 16, y: 0 });
  assert.equal(state.score, 0);
  assert.equal(state.phase, 'playing');
  // Trainee and Engineer orbs never fade.
  assert.equal(createSnakeGame('trainee', 1).orb.fadesAt, null);
  assert.equal(createSnakeGame('engineer', 1).orb.fadesAt, null);
});

test('collecting the target completes the level with the completion bonus', () => {
  let state = turn(createSnakeGame('trainee', 10), 'right');
  state = { ...state, collected: SNAKE_LEVELS.trainee.target - 1, quick: 5, score: 999 };
  const head = state.snake[0];
  state = tick(withOrb(state, head.x + 1, head.y));
  assert.equal(state.phase, 'won');
  assert.equal(state.event.type, 'won');
  assert.equal(state.orb, null);
  assert.equal(state.score, 999 + ENERGY_POINTS + QUICK_BONUS + COMPLETION_BONUS);
});

test('score parts add up, and stars follow the share of quick pickups', () => {
  const won = { levelId: 'trainee', phase: 'won', collected: 10, quick: 8, missed: 0, target: 10, crash: null };
  const run = scoreRun(won);
  assert.deepEqual(
    [run.energyPoints, run.quickPoints, run.completionPoints, run.score],
    [10 * ENERGY_POINTS, 8 * QUICK_BONUS, COMPLETION_BONUS, 10 * ENERGY_POINTS + 8 * QUICK_BONUS + COMPLETION_BONUS],
  );
  assert.equal(run.max, maxScore('trainee'));
  assert.equal(maxScore('trainee'), 10 * 75 + 200);
  assert.equal(starsFor(run), 3);
  assert.equal(starsFor({ completed: true, quick: 7, target: 10 }), 2);
  assert.equal(starsFor({ completed: true, quick: 4, target: 10 }), 2);
  assert.equal(starsFor({ completed: true, quick: 3, target: 10 }), 1);
  assert.equal(starsFor({ completed: false, quick: 10, target: 10 }), 0, 'a crash earns no stars');
  const crashed = scoreRun({ ...won, phase: 'over', crash: { reason: 'wall' } });
  assert.equal(crashed.completed, false);
  assert.equal(crashed.completionPoints, 0);
  assert.equal(crashed.crash, 'wall');
});

/* ── Fair difficulty: a simulated player ───────────────────────────────── */

/* Steers by the shortest safe path to the orb (breadth first); with none, takes the move with the most room. */
function botMove(state) {
  const { size } = state;
  const body = new Set(state.snake.slice(0, -1).map((c) => `${c.x},${c.y}`));
  const head = state.snake[0];
  const free = (c) => inArena(size, c) && !isObstacle(state.levelId, c) && !body.has(`${c.x},${c.y}`);
  const dirs = Object.entries(DIRECTIONS).filter(([dir]) => dir !== { up: 'down', down: 'up', left: 'right', right: 'left' }[state.dir]);
  const room = (start) => {
    const seen = new Set([`${start.x},${start.y}`]); const todo = [start];
    while (todo.length && seen.size < 60) { const c = todo.pop(); for (const m of Object.values(DIRECTIONS)) { const n = { x: c.x + m.x, y: c.y + m.y }; const k = `${n.x},${n.y}`; if (free(n) && !seen.has(k)) { seen.add(k); todo.push(n); } } }
    return seen.size;
  };
  if (state.orb) {
    const prev = new Map(); const todo = [head]; prev.set(`${head.x},${head.y}`, null);
    while (todo.length) {
      const c = todo.shift();
      if (c.x === state.orb.x && c.y === state.orb.y) {
        let step = c; while (prev.get(`${step.x},${step.y}`) && prev.get(`${step.x},${step.y}`) !== head) step = prev.get(`${step.x},${step.y}`);
        const found = dirs.find(([, m]) => head.x + m.x === step.x && head.y + m.y === step.y);
        if (found && room(step) > state.snake.length) return found[0];
        break;
      }
      for (const [, m] of dirs.length && c === head ? dirs : Object.entries(DIRECTIONS)) {
        const n = { x: c.x + m.x, y: c.y + m.y }; const k = `${n.x},${n.y}`;
        if (free(n) && !prev.has(k)) { prev.set(k, c); todo.push(n); }
      }
    }
  }
  const options = dirs.map(([dir, m]) => [dir, { x: head.x + m.x, y: head.y + m.y }]).filter(([, c]) => free(c));
  options.sort((a, b) => room(b[1]) - room(a[1]));
  return options[0]?.[0] ?? state.dir;
}

function playBot(levelId, seed) {
  let state = createSnakeGame(levelId, seed);
  state = turn(state, botMove(state) === 'left' ? 'up' : botMove(state));
  for (let i = 0; i < 4000 && state.phase === 'playing'; i += 1) {
    state = tick(turn(state, botMove(state)));
  }
  return state;
}

test('every level can be completed: a steady player finishes nearly every round and earns 3 stars on many', (t) => {
  for (const id of LEVELS) {
    let completed = 0; let threeStars = 0; const rounds = 150;
    for (let seed = 1; seed <= rounds; seed += 1) {
      const end = playBot(id, seed);
      if (end.phase === 'won') completed += 1;
      if (starsFor(scoreRun(end)) === 3) threeStars += 1;
    }
    t.diagnostic(`${id}: completed ${completed}/${rounds}, 3 stars ${threeStars}/${rounds}`);
    assert.ok(completed / rounds >= 0.9, `${id}: completed ${completed}/${rounds}`);
    assert.ok(threeStars / rounds >= 0.5, `${id}: 3 stars in ${threeStars}/${rounds}`);
  }
});

/* ── Saved progress ────────────────────────────────────────────────────── */

test('Robo Snake is a catalogue game: it saves a best score and time per level and opens its levels in order', () => {
  const game = ARCADE_GAMES.find((item) => item.id === 'robo-snake');
  assert.ok(game, 'in the catalogue');
  assert.deepEqual(game.bests, { score: 'higher', timeMs: 'lower' });
  assert.equal(MAX_TOTAL_STARS, ARCADE_GAMES.length * 5 * 3);
  let record = createDefaultRecord();
  assert.deepEqual(getLevelStates(record, 'robo-snake').map((l) => l.status), ['open', 'locked', 'locked', 'locked', 'locked']);
  record = recordLevelResult(record, 'robo-snake', 'trainee', { stars: 2, bests: { score: 820, timeMs: 61_000 } });
  record = recordLevelResult(record, 'robo-snake', 'trainee', { stars: 1, bests: { score: 700, timeMs: 55_000 } });
  const trainee = getLevelStates(record, 'robo-snake')[0];
  assert.equal(trainee.stars, 2, 'the best stars stay');
  assert.deepEqual(trainee.best, { score: 820, timeMs: 55_000 }, 'each best in its own direction');
  assert.equal(getLevelStates(record, 'robo-snake')[1].status, 'open', 'Engineer opens after a star in Trainee');
  // A record saved before Robo Snake existed reads as it was, with Robo Snake at the start.
  const old = JSON.parse(JSON.stringify(createDefaultRecord()));
  delete old.progress['robo-snake'];
  old.progress['robo-pairs'].trainee = { stars: 3, best: { moves: 9, timeMs: 30_000 } };
  const { record: read, recovered } = normalizeRecord(old);
  assert.equal(recovered, false);
  assert.equal(read.progress['robo-pairs'].trainee.stars, 3);
  assert.deepEqual(read.progress['robo-snake'].trainee, { stars: 0, best: {} });
  // Saved values are rebuilt field by field: a forged best key is dropped.
  const forged = normalizeRecord({ ...read, progress: { ...read.progress, 'robo-snake': { trainee: { stars: 1, best: { score: 500, moves: 3 } } } } }).record;
  assert.deepEqual(forged.progress['robo-snake'].trainee.best, { score: 500 });
});
