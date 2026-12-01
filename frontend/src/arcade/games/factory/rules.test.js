import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../services/rng.js';
import {
  FACTORY_LEVELS, FACTORY_PARTS, FACTORY_STATIONS, SCORING, TRAINEE_MOVE_MS, createFactoryGame, factoryReducer, isCorrect, partStatus, robotAt, robotsOnBelt,
  starsFor, stepDuration, totalSteps, upcoming,
} from './rules.js';

const LEVEL_IDS = ['trainee', 'engineer', 'expert'];
const fit = (state, station, option, progress = 0.5) => factoryReducer(state, { type: 'fit', station, option, progress });
const advance = (state, times = 1) => { for (let i = 0; i < times; i += 1) state = factoryReducer(state, { type: 'advance' }); return state; };
// Fit every station a robot is at with its order (the perfect player), then advance.
const perfectStep = (state, progress = 0.2) => {
  for (const station of FACTORY_STATIONS) { const robot = robotAt(state, station); if (robot) state = fit(state, station, robot.order[station], progress); }
  return advance(state);
};

test('levels: approved robots per shift, belt types, tray sizes and wrong-robot limits', () => {
  assert.deepEqual(LEVEL_IDS.map((id) => FACTORY_LEVELS[id].robots), [6, 8, 10]);
  assert.deepEqual(LEVEL_IDS.map((id) => FACTORY_LEVELS[id].belt), ['manual', 'auto', 'auto']);
  assert.deepEqual(LEVEL_IDS.map((id) => FACTORY_LEVELS[id].wrongLimit), [null, 3, 3]);
  const traySizes = (id) => FACTORY_STATIONS.map((s) => FACTORY_LEVELS[id].trays[s].length);
  assert.ok(traySizes('trainee').every((n) => n === 3));
  assert.ok(traySizes('engineer').every((n) => n === 3 || n === 4) && traySizes('engineer').includes(4));
  assert.ok(traySizes('expert').every((n) => n === 4));
  for (const id of LEVEL_IDS) for (const s of FACTORY_STATIONS) for (const o of FACTORY_LEVELS[id].trays[s]) assert.ok(FACTORY_PARTS[s].options[o], `${s}.${o} has a name`);
});

test('timing: Engineer 2.2 s per station; Expert speeds up from 2.0 s to 1.6 s; the slower belt doubles every step; Trainee is untimed', () => {
  assert.equal(stepDuration('trainee', 0), null);
  assert.equal(stepDuration('engineer', 0), 2200); assert.equal(stepDuration('engineer', 20), 2200);
  assert.equal(stepDuration('expert', 0), 2000);
  assert.equal(stepDuration('expert', totalSteps('expert') - 1), 1600);
  const middle = stepDuration('expert', Math.floor(totalSteps('expert') / 2));
  assert.ok(middle < 2000 && middle > 1600);
  for (let step = 1; step < totalSteps('expert'); step += 1) assert.ok(stepDuration('expert', step) <= stepDuration('expert', step - 1), 'never slows down');
  assert.equal(stepDuration('expert', 0, true), 4000);
  assert.equal(stepDuration('engineer', 5, true), 4400);
});

test('belt load: one robot at a time on Trainee and Engineer, two on Expert, always two stations apart', () => {
  for (const levelId of LEVEL_IDS) {
    let state = createFactoryGame(levelId, createRng(3));
    let maxOnBelt = 0;
    while (state.phase === 'playing') {
      const on = robotsOnBelt(state);
      maxOnBelt = Math.max(maxOnBelt, on.length);
      const positions = on.map((r) => r.pos).sort();
      for (let i = 1; i < positions.length; i += 1) assert.ok(positions[i] - positions[i - 1] >= 2, `${levelId}: robots at least two stations apart`);
      state = perfectStep(state);
    }
    assert.equal(maxOnBelt, levelId === 'expert' ? 2 : 1, levelId);
    assert.equal(state.step, totalSteps(levelId));
  }
});

test('every robot carries its order from the start; upcoming orders are known in advance', () => {
  const state = createFactoryGame('expert', createRng(9));
  assert.equal(state.robots.length, 10);
  for (const robot of state.robots) for (const station of FACTORY_STATIONS) assert.ok(FACTORY_LEVELS.expert.trays[station].includes(robot.order[station]));
  assert.equal(robotsOnBelt(state).length, 1);
  assert.equal(upcoming(state).length, 9);
  for (let i = 1; i < state.robots.length; i += 1) assert.notDeepEqual(state.robots[i].order, state.robots[i - 1].order, 'no identical orders in a row');
});

test('fitting: only the robot at that station gets the part; a swap is allowed while it is still there; no robot = no change', () => {
  let state = createFactoryGame('engineer', createRng(4));
  const robot = robotAt(state, 'chassis');
  const wrongChassis = FACTORY_LEVELS.engineer.trays.chassis.find((o) => o !== robot.order.chassis);
  state = fit(state, 'chassis', wrongChassis);
  assert.equal(state.event.matches, false);
  state = fit(state, 'chassis', robot.order.chassis);
  assert.equal(state.event.swapped, true);
  assert.equal(state.event.matches, true);
  assert.equal(state.robots[0].fitted.chassis, robot.order.chassis);
  const before = state.robots;
  state = fit(state, 'shell', 'green');
  assert.equal(state.event.type, 'empty', 'no robot at the shell station yet');
  assert.equal(state.robots, before);
  assert.equal(fit(state, 'shell', 'purple'), state, 'not on the tray');
});

test('a part can only be changed while the robot is at that station', () => {
  let state = createFactoryGame('engineer', createRng(5));
  const order = state.robots[0].order;
  state = fit(state, 'chassis', order.chassis);
  state = advance(state); // now at the shell station
  const chassisBefore = state.robots[0].fitted.chassis;
  state = fit(state, 'chassis', FACTORY_LEVELS.engineer.trays.chassis.find((o) => o !== order.chassis));
  assert.equal(state.event.type, 'empty');
  assert.equal(state.robots[0].fitted.chassis, chassisBefore);
});

test('shipping: right only when every part matches the order; a wrong or missing part ships a wrong robot (one mistake)', () => {
  let state = createFactoryGame('trainee', createRng(6));
  const order = state.robots[0].order;
  state = fit(state, 'chassis', order.chassis); state = advance(state);
  state = fit(state, 'shell', order.shell); state = advance(state);
  state = advance(state); // missed the antenna
  state = fit(state, 'face', order.face); state = advance(state);
  assert.equal(state.robots[0].shipped, true);
  assert.equal(state.robots[0].correct, false);
  assert.deepEqual([state.right, state.wrong, state.streak], [0, 1, 0]);
  assert.equal(state.event.shipped[0].correct, false);
  assert.equal(isCorrect({ order, fitted: order }), true);
});

test('scoring: 100 per right robot, up to 50 more for fitting early on timed levels, ×1.5 from a streak of 3', () => {
  let trainee = createFactoryGame('trainee', createRng(7));
  for (let i = 0; i < 4; i += 1) trainee = perfectStep(trainee, 0);
  assert.equal(trainee.score, 100, 'no early bonus on the untimed Trainee belt');

  let instant = createFactoryGame('engineer', createRng(7));
  for (let i = 0; i < 4; i += 1) instant = perfectStep(instant, 0);
  assert.equal(instant.score, SCORING.robot + SCORING.earlyBonus, 'fitting at the very start of each station earns the full bonus');
  let late = createFactoryGame('engineer', createRng(7));
  for (let i = 0; i < 4; i += 1) late = perfectStep(late, 1);
  assert.equal(late.score, SCORING.robot);

  let streak = createFactoryGame('engineer', createRng(8));
  for (let i = 0; i < 12; i += 1) streak = perfectStep(streak, 1);
  assert.equal(streak.right, 3);
  assert.equal(streak.score, 100 + 100 + 150, 'the third robot in a row scores ×1.5');
  assert.equal(streak.bestStreak, 3);
});

test('stars: Trainee 4 / 5 / 6 of 6, Engineer 6 / 7 / 8 of 8, Expert 7 / 9 / 10 of 10 right; below the pass mark = no star', () => {
  assert.deepEqual([3, 4, 5, 6].map((n) => starsFor('trainee', n)), [0, 1, 2, 3]);
  assert.deepEqual([5, 6, 7, 8].map((n) => starsFor('engineer', n)), [0, 1, 2, 3]);
  assert.deepEqual([6, 7, 8, 9, 10].map((n) => starsFor('expert', n)), [0, 1, 1, 2, 3]);
  for (const levelId of ['engineer', 'expert']) {
    const { robots, stars } = FACTORY_LEVELS[levelId];
    assert.ok(stars.two / robots >= 0.85, `${levelId} 2★ is at least 85% right`);
    assert.ok(stars.one / robots >= 0.66, `${levelId} 1★ is about two-thirds right`);
  }
});

test('the shift: a perfect shift wins with 3★; three wrong robots end Engineer and Expert early; Trainee has no limit', () => {
  for (const levelId of LEVEL_IDS) {
    let state = createFactoryGame(levelId, createRng(10));
    while (state.phase === 'playing') state = perfectStep(state);
    assert.equal(state.phase, 'won'); assert.equal(starsFor(levelId, state.right), 3);
    assert.equal(state.right, FACTORY_LEVELS[levelId].robots);
  }
  let careless = createFactoryGame('engineer', createRng(11));
  while (careless.phase === 'playing') careless = advance(careless);
  assert.equal(careless.phase, 'lost');
  assert.equal(careless.wrong, 3);
  assert.ok(careless.robots.some((robot) => !robot.shipped), 'the shift ends before every robot is built');

  let traineeCareless = createFactoryGame('trainee', createRng(11));
  while (traineeCareless.phase === 'playing') traineeCareless = advance(traineeCareless);
  assert.equal(traineeCareless.phase, 'failed', 'Trainee always finishes the shift, then fails with fewer than 4 right');
  assert.equal(traineeCareless.wrong, 6);
  assert.equal(factoryReducer(traineeCareless, { type: 'advance' }), traineeCareless, 'nothing changes after the shift');
});

/*
  Simulated players. Each decision (reading the order and tapping the part) takes `reaction` ms.
  On timed levels a station's time is limited, so a slow player misses parts, especially on Expert
  where two trays can be active at once. A player taps a wrong part with probability `slip` and
  notices (and swaps it, if time is left) with probability `notice`.
*/
function simulate(levelId, seed, { reaction, slip, notice = 0.8, random = false, slowBelt = false }) {
  const rng = createRng(seed);
  let state = createFactoryGame(levelId, rng);
  const level = FACTORY_LEVELS[levelId];
  while (state.phase === 'playing') {
    const budget = stepDuration(levelId, state.step, slowBelt) ?? Infinity;
    let used = 0;
    const atStations = FACTORY_STATIONS.map((s) => [s, robotAt(state, s)]).filter(([, r]) => r).reverse(); // nearest to shipping first
    for (const [station, robot] of atStations) {
      if (used + reaction > budget) break;
      used += reaction;
      const options = level.trays[station];
      let option = random ? options[Math.floor(rng() * options.length)] : robot.order[station];
      if (!random && rng() < slip) option = options.find((o) => o !== robot.order[station]);
      state = fit(state, station, option, Math.min(1, used / budget));
      if (!random && option !== robot.order[station] && rng() < notice && used + reaction <= budget) {
        used += reaction;
        state = fit(state, station, robot.order[station], Math.min(1, used / budget));
      }
    }
    state = advance(state);
  }
  return state.phase === 'lost' ? 0 : starsFor(levelId, state.right);
}
function shares(levelId, player, rounds = 600) {
  const out = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (let seed = 1; seed <= rounds; seed += 1) out[simulate(levelId, seed * 7919, player)] += 1;
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v / rounds]));
}
const FAST = { reaction: 450, slip: 0.02 };
const REGULAR = { reaction: 800, slip: 0.04 };
const RANDOM = { reaction: 400, slip: 0, random: true };

test('fairness: a fast, careful player gets 3★ on every level most of the time', () => {
  for (const levelId of LEVEL_IDS) {
    const result = shares(levelId, FAST);
    assert.ok(result[3] > 0.6, `${levelId} fast 3★ ${result[3]}`);
    assert.ok(result[0] < 0.05, `${levelId} fast fails ${result[0]}`);
  }
});

test('fairness: a regular player passes every level; 3★ gets rarer level by level; the slower belt helps slow players', () => {
  const trainee = shares('trainee', REGULAR);
  const engineer = shares('engineer', REGULAR);
  const expert = shares('expert', REGULAR);
  assert.ok(trainee[0] < 0.05 && engineer[0] < 0.1, `regular fails: Trainee ${trainee[0]}, Engineer ${engineer[0]}`);
  assert.ok(expert[0] < 0.25, `regular fails Expert ${expert[0]}`);
  assert.ok(trainee[3] > engineer[3] && engineer[3] > expert[3], 'each level is harder to master than the one before');
  const slow = { reaction: 1300, slip: 0.06 };
  assert.ok(shares('engineer', { ...slow, slowBelt: true })[0] < shares('engineer', slow)[0], 'the slower belt lowers failures');
  const slowExpert = [shares('expert', slow)[0], shares('expert', { ...slow, slowBelt: true })[0]];
  assert.ok(slowExpert[0] > 0.95 && slowExpert[1] < 0.4, `slow player fails Expert ${slowExpert[0]} → ${slowExpert[1]} with the slower belt`);
});

test('fairness: tapping at random never passes a shift', () => {
  for (const levelId of LEVEL_IDS) assert.equal(shares(levelId, RANDOM, 300)[0], 1, levelId);
});

// ── Review fixes (30 November 2026): one move per station, final order-card states ──

const other = (levelId, station, option) => FACTORY_LEVELS[levelId].trays[station].find((o) => o !== option);
const move = (state, action) => factoryReducer(state, { type: 'advance', ...action });

test('one move per step: a second move for a step the belt has already left is ignored', () => {
  let state = createFactoryGame('trainee', createRng(21));
  state = fit(state, 'chassis', state.robots[0].order.chassis);
  // Next and the automatic move both meant for step 0: whichever lands second changes nothing.
  const afterNext = move(state, { from: 0, by: 'next', at: 1000 });
  assert.equal(afterNext.step, 1);
  assert.equal(move(afterNext, { from: 0, by: 'auto', at: 1001 }), afterNext, 'the automatic move after Next');
  const afterAuto = move(state, { from: 0, by: 'auto', at: 1000 });
  assert.equal(move(afterAuto, { from: 0, by: 'next', at: 1020 }), afterAuto, 'Next from a screen that still showed step 0');
  assert.equal(afterAuto.robots[0].pos, 1, 'the robot moved one station, not two');
  // Timed levels (no `from`) are unchanged: every elapsed step moves the belt.
  const engineer = createFactoryGame('engineer', createRng(21));
  assert.equal(advance(engineer, 3).step, 3);
});

test('Next while the robot is still sliding to its station is ignored; after the slide it moves again', () => {
  let state = createFactoryGame('trainee', createRng(22));
  state = move(state, { from: 0, by: 'next', at: 5000 });
  for (const at of [5000, 5100, 5300, 5000 + TRAINEE_MOVE_MS - 1]) assert.equal(move(state, { from: 1, by: 'next', at }), state, `Next ${at - 5000} ms after the move`);
  assert.equal(move(state, { from: 1, by: 'next', at: 5000 + TRAINEE_MOVE_MS }).step, 2, 'once the slide is over, Next moves the belt');
  // The same after an automatic move.
  state = fit(state, 'shell', state.robots[0].order.shell);
  state = move(state, { from: 1, by: 'auto', at: 9000 });
  assert.equal(move(state, { from: 2, by: 'next', at: 9030 }), state);
  assert.equal(move(state, { from: 2, by: 'next', at: 9000 + TRAINEE_MOVE_MS }).step, 3);
});

test('pending automatic move (Trainee): the right part starts it, a wrong part cancels it, an empty tray keeps it, a move clears it', () => {
  let state = createFactoryGame('trainee', createRng(23));
  const order = state.robots[0].order;
  assert.equal(state.autoMove, null);
  state = fit(state, 'chassis', other('trainee', 'chassis', order.chassis));
  assert.equal(state.autoMove, null, 'a wrong part never moves the belt');
  state = fit(state, 'chassis', order.chassis);
  const first = state.autoMove;
  assert.deepEqual(first, { step: 0, seq: state.seq }, 'swapping to the right part starts a new one');
  state = fit(state, 'shell', order.shell);
  assert.equal(state.event.type, 'empty');
  assert.equal(state.autoMove, first, 'a tap on an empty tray keeps the same pending move');
  state = fit(state, 'chassis', order.chassis);
  assert.notEqual(state.autoMove, first, 'the right part again starts a fresh one');
  state = fit(state, 'chassis', other('trainee', 'chassis', order.chassis));
  assert.equal(state.autoMove, null, 'right, then wrong: cancelled');
  state = fit(state, 'chassis', order.chassis);
  state = move(state, { from: 0, by: 'next', at: 100 });
  assert.equal(state.autoMove, null, 'a move clears it');
  // Timed levels have no automatic move: their belt clock moves them.
  for (const levelId of ['engineer', 'expert']) {
    let timed = createFactoryGame(levelId, createRng(23));
    timed = fit(timed, 'chassis', timed.robots[0].order.chassis);
    assert.equal(timed.autoMove, null, levelId);
  }
});

test('order card on every level: now, fitted, wrong: swap it (at the station), wrong part and missed (after it), still to come', () => {
  for (const levelId of ['trainee', 'engineer', 'expert']) {
    let state = createFactoryGame(levelId, createRng(24));
    const robot = () => state.robots[0];
    const statuses = (r = robot()) => FACTORY_STATIONS.map((station) => partStatus(r, station));
    const order = robot().order;
    assert.deepEqual(statuses(), ['now', 'todo', 'todo', 'todo'], levelId);
    state = fit(state, 'chassis', other(levelId, 'chassis', order.chassis));
    assert.deepEqual(statuses(), ['swap', 'todo', 'todo', 'todo'], `${levelId}: a wrong part can still be swapped`);
    state = advance(state);
    assert.deepEqual(statuses(), ['wrong', 'now', 'todo', 'todo'], `${levelId}: left with a wrong part`);
    state = advance(state);
    assert.deepEqual(statuses(), ['wrong', 'missed', 'now', 'todo'], `${levelId}: left with nothing`);
    state = fit(state, 'antenna', order.antenna);
    assert.deepEqual(statuses(), ['wrong', 'missed', 'ok', 'todo'], `${levelId}: the right part at the station`);
    if (levelId === 'expert') assert.deepEqual(statuses(state.robots[1]), ['now', 'todo', 'todo', 'todo'], 'expert: the second robot has its own card');
    state = advance(state);
    assert.deepEqual(statuses(), ['wrong', 'missed', 'ok', 'now'], `${levelId}: a right part stays fitted after the station`);
    state = advance(state);
    assert.equal(robot().shipped, true);
    assert.deepEqual(statuses(), ['wrong', 'missed', 'ok', 'missed'], `${levelId}: shipped, every part final`);
  }
});
