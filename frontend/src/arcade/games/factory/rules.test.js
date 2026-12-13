import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../services/rng.js';
import {
  FACTORY_LEVELS, FACTORY_PARTS, FACTORY_STATIONS, SCORING, TRAINEE_MOVE_MS, TWO_PRESS_STATIONS, beltControls, createFactoryGame, factoryReducer, isCorrect,
  isTwoValue, partStatus, partValues, robotAt, robotsOnBelt, shiftResult, spacingFor, starsFor, stepDuration, totalSteps, upcoming,
} from './rules.js';

const LEVEL_IDS = ['trainee', 'engineer', 'expert', 'master', 'legend'];
const fit = (state, station, option, progress = 0.5) => factoryReducer(state, { type: 'fit', station, option, progress });
const clear = (state, station) => factoryReducer(state, { type: 'clear', station });
const advance = (state, times = 1) => { for (let i = 0; i < times; i += 1) state = factoryReducer(state, { type: 'advance' }); return state; };
// Press every value the order asks for at that station (two presses for a two-press part).
const fitOrder = (state, station, robot, progress = 0.5) => {
  for (const option of partValues(robot.order[station])) state = fit(state, station, option, progress);
  return state;
};
// Fit every station a robot is under with its order (the perfect player), then advance.
const perfectStep = (state, progress = 0.2) => {
  for (const station of FACTORY_STATIONS) { const robot = robotAt(state, station); if (robot) state = fitOrder(state, station, robot, progress); }
  return advance(state);
};
const other = (levelId, station, option) => FACTORY_LEVELS[levelId].trays[station].find((o) => o !== option);
const move = (state, action) => factoryReducer(state, { type: 'advance', ...action });
const back = (state, action = {}) => factoryReducer(state, { type: 'back', from: state.step, ...action });
// A Trainee game whose first robot orders a two-colour shell and two different eyes.
const TWO_ORDER = Object.freeze({ chassis: 'wheels', shell: Object.freeze(['green', 'navy']), antenna: 'ball', face: Object.freeze(['happy', 'love']) });
const twoGame = (levelId = 'trainee', seed = 60) => createFactoryGame(levelId, createRng(seed), { orders: [TWO_ORDER] });

test('levels: approved robots per shift, belt types, tray sizes and wrong-robot limits', () => {
  assert.deepEqual(LEVEL_IDS.map((id) => FACTORY_LEVELS[id].robots), [6, 8, 10, 12, 14]);
  assert.deepEqual(LEVEL_IDS.map((id) => FACTORY_LEVELS[id].belt), ['manual', 'auto', 'auto', 'auto', 'auto']);
  assert.deepEqual(LEVEL_IDS.map((id) => FACTORY_LEVELS[id].wrongLimit), [null, 3, 3, 3, 3]);
  const traySizes = (id) => FACTORY_STATIONS.map((s) => FACTORY_LEVELS[id].trays[s].length);
  assert.ok(traySizes('trainee').every((n) => n === 3));
  assert.ok(traySizes('engineer').every((n) => n === 3 || n === 4) && traySizes('engineer').includes(4));
  for (const id of ['expert', 'master', 'legend']) assert.ok(traySizes(id).every((n) => n === 4), id);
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
  // One robot at a time: a longer shift, the same 2.0 → 1.6 s from its first to its last step.
  assert.equal(stepDuration('expert', 0, false, { oneRobot: true }), 2000);
  assert.equal(stepDuration('expert', totalSteps('expert', { oneRobot: true }) - 1, false, { oneRobot: true }), 1600);
});

test('timing: Master speeds up from 1.8 s to 1.4 s and Legend from 1.6 s to 1.2 s, never slowing down', () => {
  for (const [id, first, last] of [['master', 1800, 1400], ['legend', 1600, 1200]]) {
    assert.equal(stepDuration(id, 0), first);
    assert.equal(stepDuration(id, totalSteps(id) - 1), last);
    for (let step = 1; step < totalSteps(id); step += 1) assert.ok(stepDuration(id, step) <= stepDuration(id, step - 1));
  }
});

test('belt load: one robot at a time on Trainee and Engineer, two from Expert up, always two stations apart', () => {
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
    assert.equal(maxOnBelt, ['expert', 'master', 'legend'].includes(levelId) ? 2 : 1, levelId);
    assert.equal(state.step, totalSteps(levelId));
  }
});

test('every robot carries its order from the start; upcoming orders are known in advance', () => {
  const state = createFactoryGame('expert', createRng(9));
  assert.equal(state.robots.length, 10);
  for (const robot of state.robots) for (const station of FACTORY_STATIONS) {
    for (const option of partValues(robot.order[station])) assert.ok(FACTORY_LEVELS.expert.trays[station].includes(option));
  }
  assert.equal(robotsOnBelt(state).length, 1);
  assert.equal(upcoming(state).length, 9);
  for (let i = 1; i < state.robots.length; i += 1) assert.notDeepEqual(state.robots[i].order, state.robots[i - 1].order, 'no identical orders in a row');
});

test('two-value orders: Trainee 1 + 1, Engineer 2 + 2, Expert none, Master 1 + 1, Legend 2 + 2; never the first two robots; never two on one robot; two different values from the tray', () => {
  const expected = { trainee: [1, 1], engineer: [2, 2], expert: [0, 0], master: [1, 1], legend: [2, 2] };
  for (const levelId of LEVEL_IDS) {
    assert.deepEqual([FACTORY_LEVELS[levelId].mixed.shell, FACTORY_LEVELS[levelId].mixed.face], expected[levelId], levelId);
    for (let seed = 1; seed <= 40; seed += 1) {
      const { robots } = createFactoryGame(levelId, createRng(seed));
      const shells = robots.filter((r) => isTwoValue(r.order.shell));
      const faces = robots.filter((r) => isTwoValue(r.order.face));
      assert.deepEqual([shells.length, faces.length], expected[levelId], `${levelId} seed ${seed}: the same number every shift`);
      for (const robot of [...shells, ...faces]) {
        assert.ok(robot.id >= 2, 'the first two robots are always plain');
        assert.ok(!(isTwoValue(robot.order.shell) && isTwoValue(robot.order.face)), 'never both on one robot');
        for (const station of TWO_PRESS_STATIONS) {
          const value = robot.order[station];
          if (!isTwoValue(value)) continue;
          assert.equal(value.length, 2);
          assert.notEqual(value[0], value[1], 'two different values');
          for (const option of value) assert.ok(FACTORY_LEVELS[levelId].trays[station].includes(option));
        }
      }
      for (const robot of robots) for (const station of ['chassis', 'antenna']) assert.ok(!isTwoValue(robot.order[station]), 'only shell and face have two presses');
    }
  }
});

// ── A1: four live machines ──

test('live machines: a button fits that machine\'s part on the robot under it right now; nothing under it = nothing fitted', () => {
  // Expert: two robots on the belt, each under its own machine.
  let state = createFactoryGame('expert', createRng(41));
  state = perfectStep(state); state = perfectStep(state); // robot 1 at the antenna, robot 2 at the chassis
  const [first, second] = [robotAt(state, 'antenna'), robotAt(state, 'chassis')];
  assert.deepEqual([first.id, second.id], [0, 1]);
  state = fit(state, 'chassis', second.order.chassis);
  assert.equal(state.robots[1].fitted.chassis, second.order.chassis, 'the chassis machine fits the robot under it');
  assert.equal(state.robots[0].fitted.chassis, first.order.chassis, 'and leaves the other robot alone');
  state = fit(state, 'antenna', first.order.antenna);
  assert.equal(state.event.robotId, 0, 'the antenna machine fits the robot under it');
  // The shell and face machines have no robot under them: every button still works, and fits nothing.
  for (const station of ['shell', 'face']) {
    for (const option of FACTORY_LEVELS.expert.trays[station]) {
      const before = state.robots;
      state = fit(state, station, option);
      assert.deepEqual(state.event, { type: 'empty', station, seq: state.seq }, `${station}: says there is no robot`);
      assert.equal(state.robots, before, `${station} ${option}: nothing fitted, nothing else changes`);
    }
  }
  assert.equal(state.wrong, 0, 'a press on an empty machine costs nothing');
});

test('fitting: only the robot at that station gets the part; a swap is allowed while it is still there; no robot = no change', () => {
  let state = createFactoryGame('engineer', createRng(4));
  const robot = robotAt(state, 'chassis');
  const wrongChassis = other('engineer', 'chassis', robot.order.chassis);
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

test('a part can only be changed while the robot is under that machine; once it leaves, the part is final', () => {
  for (const levelId of LEVEL_IDS) {
    let state = createFactoryGame(levelId, createRng(5));
    const order = state.robots[0].order;
    state = fit(state, 'chassis', order.chassis);
    state = advance(state); // now at the shell station
    const chassisBefore = state.robots[0].fitted.chassis;
    state = fit(state, 'chassis', other(levelId, 'chassis', order.chassis));
    assert.equal(state.robots[0].fitted.chassis, chassisBefore, levelId);
    assert.equal(state.event.type, 'empty', `${levelId}: no robot under the chassis machine now`);
  }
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

// ── A1: two-press parts with Clear ──

test('two-press parts: the first press sets the first value, the second the second; right in press order only', () => {
  let state = twoGame();
  state = fit(state, 'chassis', 'wheels'); state = move(state, { from: 0, by: 'next', at: 0 });
  assert.equal(partStatus(state.robots[0], 'shell'), 'now');
  state = fit(state, 'shell', 'green');
  assert.deepEqual(state.robots[0].fitted.shell, ['green']);
  assert.equal(partStatus(state.robots[0], 'shell'), 'half');
  assert.deepEqual([state.event.two, state.event.press, state.event.half, state.event.matches], [true, 1, true, false]);
  assert.equal(state.autoMove, null, 'Trainee: half a part never moves the belt');
  state = fit(state, 'shell', 'navy');
  assert.deepEqual(state.robots[0].fitted.shell, ['green', 'navy']);
  assert.equal(partStatus(state.robots[0], 'shell'), 'ok');
  assert.deepEqual([state.event.press, state.event.half, state.event.matches], [2, false, true]);
  assert.deepEqual(state.autoMove, { step: 1, seq: state.seq }, 'Trainee: the finished, right part starts the automatic move');
  // The other order of presses is a different robot.
  let swapped = twoGame();
  swapped = fit(swapped, 'chassis', 'wheels'); swapped = move(swapped, { from: 0, by: 'next', at: 0 });
  swapped = fit(swapped, 'shell', 'navy');
  assert.equal(partStatus(swapped.robots[0], 'shell'), 'swap', 'the order starts with green');
  swapped = fit(swapped, 'shell', 'green');
  assert.equal(partStatus(swapped.robots[0], 'shell'), 'swap');
  assert.equal(swapped.event.matches, false);
});

test('two-press parts: a third press changes nothing and asks for Clear; Clear resets the part on the robot under the machine', () => {
  let state = twoGame();
  state = fit(state, 'chassis', 'wheels'); state = move(state, { from: 0, by: 'next', at: 0 });
  state = fit(state, 'shell', 'green'); state = fit(state, 'shell', 'navy');
  const pending = state.autoMove;
  const third = fit(state, 'shell', 'lime');
  assert.equal(third.event.type, 'full');
  assert.equal(third.event.robotId, 0);
  assert.equal(third.robots, state.robots, 'the robot keeps its two colours');
  assert.equal(third.autoMove, pending, 'a third press neither cancels nor restarts the automatic move');
  state = clear(third, 'shell');
  assert.deepEqual([state.event.type, state.event.cleared], ['clear', true]);
  assert.equal(state.robots[0].fitted.shell, undefined, 'cleared');
  assert.equal(partStatus(state.robots[0], 'shell'), 'now');
  assert.equal(state.autoMove, null, 'Clear stops the automatic move');
  // Wrong first press, Clear, then the right presses.
  state = fit(state, 'shell', 'lime'); state = fit(state, 'shell', 'navy');
  assert.equal(partStatus(state.robots[0], 'shell'), 'swap');
  assert.equal(fit(state, 'shell', 'green').event.type, 'full');
  state = clear(state, 'shell');
  state = fit(state, 'shell', 'green'); state = fit(state, 'shell', 'navy');
  assert.equal(partStatus(state.robots[0], 'shell'), 'ok');
  // Clear with no robot under the machine, with nothing fitted, and on a machine without Clear.
  const nothing = clear(createFactoryGame('trainee', createRng(61)), 'face');
  assert.equal(nothing.event.type, 'empty');
  assert.equal(nothing.event.clear, true);
  state = move(state, { from: 1, by: 'next', at: 1000 }); state = move(state, { from: 2, by: 'next', at: 2000 }); // at the face
  const before = state.robots;
  const empty = clear(state, 'face');
  assert.deepEqual([empty.event.type, empty.event.cleared], ['clear', false]);
  assert.equal(empty.robots, before);
  assert.equal(clear(state, 'chassis'), state, 'only the shell and face machines have Clear');
  assert.equal(clear(state, 'antenna'), state);
});

test('two different eyes: right eye first, then left; leaving with one eye ships a wrong robot', () => {
  let state = twoGame();
  for (const station of ['chassis', 'shell', 'antenna']) { state = fitOrder(state, station, state.robots[0]); state = move(state, { from: state.step, by: 'next', at: state.step * 1000 }); }
  state = fit(state, 'face', 'happy');
  assert.equal(partStatus(state.robots[0], 'face'), 'half');
  state = move(state, { from: state.step, by: 'next', at: 9000 });
  assert.equal(state.robots[0].shipped, true);
  assert.equal(state.robots[0].correct, false, 'one eye is not the order');
  assert.equal(partStatus(state.robots[0], 'face'), 'wrong');
  let both = twoGame();
  for (const station of FACTORY_STATIONS) { both = fitOrder(both, station, both.robots[0]); both = move(both, { from: both.step, by: 'next', at: both.step * 1000 }); }
  assert.equal(both.robots[0].correct, true);
  assert.equal(both.right, 1);
});

test('single-value orders on the two-press machines work as before: a press swaps the part, and Clear takes it off', () => {
  let state = createFactoryGame('trainee', createRng(62));
  const order = state.robots[0].order;
  assert.ok(!isTwoValue(order.shell));
  state = fit(state, 'chassis', order.chassis); state = move(state, { from: 0, by: 'next', at: 0 });
  state = fit(state, 'shell', other('trainee', 'shell', order.shell));
  state = fit(state, 'shell', order.shell);
  assert.equal(state.robots[0].fitted.shell, order.shell, 'swapped, not added');
  assert.equal(state.event.swapped, true);
  assert.equal(fit(state, 'shell', order.shell).event.type, 'fit', 'no third-press limit on a single value');
  state = clear(state, 'shell');
  assert.equal(state.robots[0].fitted.shell, undefined);
});

// ── A1: One robot at a time ──

test('One robot at a time: one robot on the belt on every level; the setting is fixed for the shift and changes no star or score rule', () => {
  for (const levelId of LEVEL_IDS) {
    assert.equal(spacingFor(levelId, { oneRobot: true }), 4, levelId);
    let state = createFactoryGame(levelId, createRng(70), { oneRobot: true });
    assert.equal(state.oneRobot, true);
    let maxOnBelt = 0;
    while (state.phase === 'playing') { maxOnBelt = Math.max(maxOnBelt, robotsOnBelt(state).length); state = perfectStep(state); }
    assert.equal(maxOnBelt, 1, levelId);
    assert.equal(state.step, totalSteps(levelId, { oneRobot: true }), levelId);
    assert.equal(state.phase, 'won');
    assert.equal(starsFor(levelId, state.right), 3);
  }
  assert.equal(totalSteps('expert'), 22);
  assert.equal(totalSteps('expert', { oneRobot: true }), 40, 'Expert: one on the belt instead of two');
  assert.equal(totalSteps('engineer', { oneRobot: true }), totalSteps('engineer'), 'Trainee and Engineer already carry one robot');
  assert.equal(createFactoryGame('expert', createRng(70)).oneRobot, false, 'off by default');
});

// ── D2: Expert stars ──

test('stars: Trainee 4 / 5 / 6 of 6, Engineer 6 / 7 / 8 of 8, Expert 8 / 9 / 10 of 10 right (D2); below the pass mark = no star', () => {
  assert.deepEqual([3, 4, 5, 6].map((n) => starsFor('trainee', n)), [0, 1, 2, 3]);
  assert.deepEqual([5, 6, 7, 8].map((n) => starsFor('engineer', n)), [0, 1, 2, 3]);
  assert.deepEqual([6, 7, 8, 9, 10].map((n) => starsFor('expert', n)), [0, 0, 1, 2, 3]);
  for (const levelId of ['engineer', 'expert']) {
    const { robots, stars } = FACTORY_LEVELS[levelId];
    assert.ok(stars.two / robots >= 0.85, `${levelId} 2★ is at least 85% right`);
    assert.ok(stars.one / robots >= 0.66, `${levelId} 1★ is about two-thirds right`);
  }
});

// Plays a whole shift, fitting every robot right except those listed (they leave the chassis empty).
function playShift(levelId, wrongIds, { seed = 80, oneRobot = false, progress = 0.3 } = {}) {
  let state = createFactoryGame(levelId, createRng(seed), { oneRobot });
  while (state.phase === 'playing') {
    for (const station of FACTORY_STATIONS) {
      const robot = robotAt(state, station);
      if (robot && !(wrongIds.includes(robot.id) && station === 'chassis')) state = fitOrder(state, station, robot, progress);
    }
    state = advance(state);
  }
  return state;
}

test('D2 boundaries on Expert: 7 / 8, 8 / 9 and 9 / 10 right robots; the three-wrong-robot limit is unchanged', () => {
  assert.deepEqual([starsFor('expert', 7), starsFor('expert', 8)], [0, 1], '7 / 8');
  assert.deepEqual([starsFor('expert', 8), starsFor('expert', 9)], [1, 2], '8 / 9');
  assert.deepEqual([starsFor('expert', 9), starsFor('expert', 10)], [2, 3], '9 / 10');
  const cases = [[[], 'won', 10, 3], [[4], 'won', 9, 2], [[2, 6], 'won', 8, 1], [[1, 3, 5], 'lost', null, 0]];
  for (const [wrongIds, phase, right, stars] of cases) {
    const state = playShift('expert', wrongIds);
    assert.equal(state.phase, phase, `${wrongIds.length} wrong`);
    if (right !== null) assert.equal(state.right, right);
    assert.equal(shiftResult(state).stars, stars, `${wrongIds.length} wrong → ${stars}★`);
  }
  const lost = playShift('expert', [1, 3, 5]);
  assert.equal(lost.wrong, 3, 'the third wrong robot ends the shift');
  assert.ok(lost.robots.some((robot) => !robot.shipped));
  assert.deepEqual([FACTORY_LEVELS.trainee.stars, FACTORY_LEVELS.engineer.stars].map((s) => [s.one, s.two, s.three]), [[4, 5, 6], [6, 7, 8]], 'other targets unchanged');
});

// ── D3: belt controls ──

test('D3: Trainee has Next and Back; Engineer and Expert have no Move Now and no Back while belts move', () => {
  assert.deepEqual({ ...beltControls('trainee') }, { next: true, back: true, start: false });
  for (const levelId of ['engineer', 'expert']) {
    assert.deepEqual({ ...beltControls(levelId) }, { next: false, back: false, start: true }, levelId);
    let state = createFactoryGame(levelId, createRng(90));
    state = advance(state, 2);
    assert.equal(move(state, { from: state.step, by: 'next', at: 99999 }), state, `${levelId}: no Move Now`);
    assert.equal(back(state, { at: 99999 }), state, `${levelId}: no Back`);
    assert.equal(advance(state).step, 3, `${levelId}: the belt clock still moves it`);
  }
});

test('D3: Trainee Back moves the belt back one station, so the robot is under the previous machine and its part can change again', () => {
  let state = createFactoryGame('trainee', createRng(91));
  const order = state.robots[0].order;
  state = fit(state, 'chassis', other('trainee', 'chassis', order.chassis));
  state = move(state, { from: 0, by: 'next', at: 1000 });
  assert.equal(partStatus(state.robots[0], 'chassis'), 'wrong', 'left with a wrong part');
  state = back(state, { at: 2000 });
  assert.deepEqual([state.event.type, state.step, state.robots[0].pos], ['back', 0, 0]);
  assert.equal(partStatus(state.robots[0], 'chassis'), 'swap', 'under the chassis machine again: it can be swapped');
  state = fit(state, 'chassis', order.chassis);
  assert.equal(partStatus(state.robots[0], 'chassis'), 'ok');
  // Not past the first machine (the robot can't go back into the hatch).
  const noBack = back(state, { at: 3000 });
  assert.equal(noBack.event.type, 'noBack');
  assert.equal(noBack.robots, state.robots);
  assert.equal(noBack.step, 0);
  assert.equal(noBack.autoMove, state.autoMove, 'a refused Back leaves the automatic move');
  // Back cancels a pending automatic move, and is ignored during the slide and for a step already left.
  state = move(state, { from: 0, by: 'next', at: 4000 });
  state = fit(state, 'shell', partValues(order.shell)[0]);
  assert.equal(back(state, { at: 4000 + TRAINEE_MOVE_MS - 1 }), state, 'during the slide');
  assert.equal(back(state, { from: 0, at: 9000 }), state, 'for a step the belt has already left');
  const moved = back(state, { at: 4000 + TRAINEE_MOVE_MS });
  assert.equal(moved.robots[0].pos, 0);
  assert.equal(moved.autoMove, null);
  assert.equal(move(moved, { from: 0, by: 'next', at: 4000 + TRAINEE_MOVE_MS + 10 }), moved, 'Next during the slide back is ignored');
});

test('D3: a robot that has shipped never comes back; Back is refused while the next robot is under the first machine', () => {
  let state = createFactoryGame('trainee', createRng(92));
  for (let i = 0; i < 4; i += 1) state = perfectStep(state);
  assert.equal(state.robots[0].shipped, true);
  assert.equal(robotAt(state, 'chassis').id, 1);
  const refused = back(state, { at: 0 });
  assert.equal(refused.event.type, 'noBack');
  assert.equal(refused.robots[0].shipped, true);
  assert.equal(refused.right, state.right);
});

// ── D4: One robot at a time on the results ──

test('D4: Classic results note One robot at a time when it was on, never when it was off; stars, score and best are the same', () => {
  for (const levelId of LEVEL_IDS) {
    for (const wrongIds of [[], [3], [2, 5]]) {
      const off = playShift(levelId, wrongIds, { oneRobot: false });
      const on = playShift(levelId, wrongIds, { oneRobot: true });
      const [a, b] = [shiftResult(off), shiftResult(on)];
      assert.equal(a.oneRobot, false, `${levelId}: no note when it was off`);
      assert.equal(b.oneRobot, true, `${levelId}: a note when it was on`);
      for (const key of ['stars', 'score', 'right', 'total', 'accuracy', 'bestStreak', 'phase']) assert.equal(b[key], a[key], `${levelId} ${wrongIds}: ${key}`);
    }
  }
  // The slower-belt note is unchanged: timed levels only.
  assert.equal(shiftResult(playShift('trainee', []), { slowBelt: true }).slowBelt, false);
  assert.equal(shiftResult(playShift('engineer', []), { slowBelt: true }).slowBelt, true);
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

test('every level of a shift always finishes, whatever is pressed (parts, third presses, Clear, Back, Next, empty machines)', () => {
  for (const levelId of LEVEL_IDS) for (const oneRobot of [false, true]) for (let seed = 1; seed <= 60; seed += 1) {
    const rng = createRng(seed * 104729);
    let state = createFactoryGame(levelId, rng, { oneRobot });
    let at = 0;
    let actions = 0;
    while (state.phase === 'playing') {
      actions += 1;
      assert.ok(actions < 5000, `${levelId} ${oneRobot} seed ${seed}: still playing after 5000 actions`);
      const roll = rng();
      const station = FACTORY_STATIONS[Math.floor(rng() * 4)];
      const options = FACTORY_LEVELS[levelId].trays[station];
      at += 500;
      if (roll < 0.45) state = fit(state, station, options[Math.floor(rng() * options.length)], rng());
      else if (roll < 0.55) state = clear(state, station);
      else if (roll < 0.65) state = back(state, { at });
      else state = move(state, levelId === 'trainee' ? { from: state.step, by: 'next', at } : {});
      for (const robot of robotsOnBelt(state)) assert.ok(robot.pos >= 0 && robot.pos < 4);
    }
    const shipped = state.robots.filter((robot) => robot.shipped).length;
    const { robots, wrongLimit } = FACTORY_LEVELS[levelId];
    if (state.phase === 'lost') assert.equal(state.wrong, wrongLimit);
    else {
      assert.equal(shipped, robots, `${levelId}: every robot shipped`);
      assert.equal(state.right + state.wrong, robots);
      assert.equal(state.step, totalSteps(levelId, { oneRobot }), 'one forward move per station, net of Back');
    }
    assert.ok(['won', 'failed', 'lost'].includes(state.phase));
    assert.equal(factoryReducer(state, { type: 'advance' }), state, 'nothing changes after the shift');
  }
});

/*
  Simulated players. Each decision (reading the order and tapping the part) takes `reaction` ms;
  the second press of a two-press part takes half that. On timed levels a station's time is limited,
  so a slow player misses parts, especially on Expert where two robots need a part at once. A player
  taps a wrong part with probability `slip` and notices (and swaps it, or clears and presses both
  again, if time is left) with probability `notice`.
*/
function simulate(levelId, seed, { reaction, slip, notice = 0.8, random = false, slowBelt = false, oneRobot = false }) {
  const rng = createRng(seed);
  let state = createFactoryGame(levelId, rng, { oneRobot });
  const level = FACTORY_LEVELS[levelId];
  while (state.phase === 'playing') {
    const budget = stepDuration(levelId, state.step, slowBelt, { oneRobot }) ?? Infinity;
    let used = 0;
    const atStations = FACTORY_STATIONS.map((s) => [s, robotAt(state, s)]).filter(([, r]) => r).reverse(); // nearest to shipping first
    for (const [station, robot] of atStations) {
      const want = partValues(robot.order[station]);
      const options = level.trays[station];
      const press = (option) => { state = fit(state, station, option, Math.min(1, used / budget)); };
      const pick = (i) => (random ? options[Math.floor(rng() * options.length)] : rng() < slip ? options.find((o) => o !== want[i]) : want[i]);
      if (used + reaction > budget) break;
      used += reaction;
      const pressed = [pick(0)];
      press(pressed[0]);
      if (want.length === 2) {
        if (used + reaction / 2 > budget) continue;
        used += reaction / 2;
        pressed.push(pick(1));
        press(pressed[1]);
      }
      const wrong = !random && pressed.some((option, i) => option !== want[i]);
      if (!wrong || rng() >= notice) continue;
      if (want.length === 1 && used + reaction <= budget) { used += reaction; press(want[0]); }
      if (want.length === 2 && used + reaction * 2 <= budget) {
        used += reaction * 2;
        state = clear(state, station);
        press(want[0]); press(want[1]);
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
const SLOW = { reaction: 1300, slip: 0.06 };
const RANDOM = { reaction: 400, slip: 0, random: true };

test('fairness: a fast, careful player gets 3★ on every level most of the time', () => {
  for (const levelId of LEVEL_IDS) {
    const result = shares(levelId, FAST);
    assert.ok(result[3] > 0.6, `${levelId} fast 3★ ${result[3]}`);
    assert.ok(result[0] < 0.05, `${levelId} fast fails ${result[0]}`);
  }
});

test('fairness: a regular player passes every level; 3★ gets rarer level by level; the slower belt and One robot at a time help', () => {
  const trainee = shares('trainee', REGULAR);
  const engineer = shares('engineer', REGULAR);
  const expert = shares('expert', REGULAR);
  assert.ok(trainee[0] < 0.05 && engineer[0] < 0.1, `regular fails: Trainee ${trainee[0]}, Engineer ${engineer[0]}`);
  assert.ok(expert[0] < 0.25, `regular fails Expert ${expert[0]}`);
  assert.ok(trainee[3] > engineer[3] && engineer[3] > expert[3], 'each level is harder to master than the one before');
  assert.ok(shares('engineer', { ...SLOW, slowBelt: true })[0] < shares('engineer', SLOW)[0], 'the slower belt lowers failures');
  const slowExpert = [shares('expert', SLOW)[0], shares('expert', { ...SLOW, slowBelt: true })[0]];
  assert.ok(slowExpert[0] > 0.95 && slowExpert[1] < 0.4, `slow player fails Expert ${slowExpert[0]} → ${slowExpert[1]} with the slower belt`);
  const oneRobot = shares('expert', { ...REGULAR, oneRobot: true });
  assert.ok(oneRobot[0] < expert[0] && oneRobot[0] < 0.05, `One robot at a time: regular fails Expert ${expert[0]} → ${oneRobot[0]}`);
});

test('fairness: tapping at random never passes a shift', () => {
  for (const levelId of LEVEL_IDS) assert.equal(shares(levelId, RANDOM, 300)[0], 1, levelId);
});

// ── Review fixes (30 November 2026): one move per station, final order-card states ──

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
  state = fit(state, 'shell', partValues(order.shell)[0]);
  assert.equal(state.event.type, 'empty');
  assert.equal(state.autoMove, first, 'a tap on an empty tray keeps the same pending move');
  state = clear(state, 'face');
  assert.equal(state.autoMove, first, 'so does Clear on an empty machine');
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
  for (const levelId of LEVEL_IDS) {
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
