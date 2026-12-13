import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../services/rng.js';
import { FACTORY_LEVELS, FACTORY_STATIONS, TRAINEE_AUTO_MOVE_MS, TRAINEE_MOVE_MS, createFactoryGame, factoryReducer, isTwoValue, partValues, robotsOnBelt } from './rules.js';
import { createAutoMoveTimer, pendingAutoMove } from './traineeBelt.js';

/*
  Trainee's belt played the way the screen plays it (FactoryGame.jsx): the reducer, the pending
  automatic move and its timer, with a fake clock instead of real time. Every change of the game or
  of pause / Settings / tab visibility re-syncs the timer, as the screen's effect does.
*/
function fakeClock() {
  let now = 0;
  let nextHandle = 1;
  const tasks = new Map();
  return {
    now: () => now,
    schedule(fn, ms) { const handle = nextHandle++; tasks.set(handle, { at: now + ms, fn }); return handle; },
    cancel(handle) { tasks.delete(handle); },
    pending: () => tasks.size,
    // Move time forward, running each timeout when its time comes.
    tick(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...tasks.entries()].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        tasks.delete(due[0]); now = due[1].at; due[1].fn();
      }
      now = end;
    },
  };
}

function trainee(seed = 31, options = {}) {
  const clock = fakeClock();
  const timer = createAutoMoveTimer(clock);
  const ui = { paused: false, settingsOpen: false, hidden: false };
  let state = createFactoryGame('trainee', createRng(seed), options);
  const moves = [];
  const sync = () => timer.sync(pendingAutoMove(state, ui), (move) => dispatch({ type: 'advance', from: move.step, by: 'auto', at: clock.now() }));
  function dispatch(action) {
    const before = state;
    state = factoryReducer(state, action);
    if (action.type === 'advance' && state !== before) moves.push({ at: clock.now(), by: action.by });
    sync();
  }
  const robot = () => robotsOnBelt(state)[0];
  const station = () => FACTORY_STATIONS[robot().pos];
  return {
    clock, timer, moves,
    get state() { return state; },
    // The right part: one press, or both presses of a two-press part (from a clean part).
    right() {
      const s = station();
      if (isTwoValue(robot().order[s]) && partValues(robot().fitted[s]).length) dispatch({ type: 'clear', station: s });
      for (const option of partValues(robot().order[s])) dispatch({ type: 'fit', station: s, option, progress: 0 });
    },
    press(option) { dispatch({ type: 'fit', station: station(), option, progress: 0 }); },
    clear() { dispatch({ type: 'clear', station: station() }); },
    wrong() { const s = station(); dispatch({ type: 'fit', station: s, option: FACTORY_LEVELS.trainee.trays[s].find((o) => o !== partValues(robot().order[s])[0]), progress: 0 }); },
    emptyTray() { const s = FACTORY_STATIONS.find((x) => x !== station()); dispatch({ type: 'fit', station: s, option: FACTORY_LEVELS.trainee.trays[s][0], progress: 0 }); },
    // Next as the screen sends it: the step it shows (normally the current one).
    next(shownStep = state.step) { dispatch({ type: 'advance', from: shownStep, by: 'next', at: clock.now() }); },
    back(shownStep = state.step) { dispatch({ type: 'back', from: shownStep, at: clock.now() }); },
    set(flags) { Object.assign(ui, flags); sync(); },
  };
}

test('Next just before the automatic move fires: the belt moves once, and the timer is cancelled', () => {
  const game = trainee();
  game.right();
  game.clock.tick(TRAINEE_AUTO_MOVE_MS - 1);
  game.next();
  assert.equal(game.state.step, 1);
  assert.equal(game.clock.pending(), 0, 'no automatic move is waiting');
  game.clock.tick(5000);
  assert.equal(game.state.step, 1);
  assert.deepEqual(game.moves.map((m) => m.by), ['next']);
});

test('Next right after the automatic move: ignored while the robot slides in, so it never skips a station', () => {
  const game = trainee();
  game.right();
  game.clock.tick(TRAINEE_AUTO_MOVE_MS);
  assert.equal(game.state.step, 1, 'the right part moved the belt after the wait');
  game.next(0); // pressed on a screen that still showed the robot at the chassis station
  for (const ms of [1, 30, 100, 300, TRAINEE_MOVE_MS - 1 - 431]) { game.clock.tick(ms); game.next(); }
  assert.equal(game.state.step, 1, 'no second move during the slide');
  assert.equal(game.state.robots[0].pos, 1, 'the robot is at the shell station, not past it');
  game.clock.tick(TRAINEE_MOVE_MS);
  game.next();
  assert.equal(game.state.step, 2, 'after the slide, Next moves the belt again');
  assert.deepEqual(game.moves.map((m) => m.by), ['auto', 'next']);
});

test('the automatic move and Next landing in the same moment: one move', () => {
  const game = trainee();
  game.right();
  game.clock.tick(TRAINEE_AUTO_MOVE_MS - 10);
  game.next();
  // A timeout already queued in the browser for step 0 can still run once: it changes nothing.
  const before = game.state;
  const late = factoryReducer(before, { type: 'advance', from: 0, by: 'auto', at: game.clock.now() + 10 });
  assert.equal(late, before);
  assert.equal(game.state.step, 1);
});

test('repeated Next presses during the move: one move; the next press after the slide moves again', () => {
  const game = trainee();
  game.next();
  for (let i = 0; i < 6; i += 1) { game.clock.tick(70); game.next(); }
  assert.equal(game.state.step, 1, '7 presses within 0.45 s move the belt once');
  game.clock.tick(TRAINEE_MOVE_MS);
  game.next();
  assert.equal(game.state.step, 2);
});

test('taps on an empty tray during the wait neither cancel nor restart it', () => {
  const game = trainee();
  game.right();
  game.clock.tick(300); game.emptyTray();
  assert.equal(game.state.event.type, 'empty');
  game.clock.tick(300); game.emptyTray();
  game.clock.tick(TRAINEE_AUTO_MOVE_MS - 600 - 1);
  assert.equal(game.state.step, 0);
  game.clock.tick(1);
  assert.equal(game.state.step, 1, 'moved 0.9 s after the right part, as if the taps never happened');
  assert.equal(game.moves[0].at, TRAINEE_AUTO_MOVE_MS);
});

test('a wrong part never moves the belt; swapping to the right part starts a fresh 0.9 s wait', () => {
  const game = trainee();
  game.wrong();
  game.clock.tick(10000);
  assert.equal(game.state.step, 0, 'a wrong part waits to be swapped');
  game.right(); // at 10 000 ms
  game.clock.tick(TRAINEE_AUTO_MOVE_MS - 1);
  assert.equal(game.state.step, 0);
  game.clock.tick(1);
  assert.equal(game.moves[0].at, 10000 + TRAINEE_AUTO_MOVE_MS);
  // Right, then wrong within the wait: cancelled. Right again: a fresh wait from that tap.
  game.clock.tick(1000);
  game.right(); game.clock.tick(400); game.wrong(); game.clock.tick(5000);
  assert.equal(game.state.step, 1);
  const at = game.clock.now(); game.right(); game.clock.tick(TRAINEE_AUTO_MOVE_MS);
  assert.equal(game.state.step, 2);
  assert.equal(game.moves[1].at, at + TRAINEE_AUTO_MOVE_MS);
  // Tapping the right part again restarts the wait from the second tap.
  game.clock.tick(1000);
  const first = game.clock.now(); game.right(); game.clock.tick(400); game.right();
  game.clock.tick(TRAINEE_AUTO_MOVE_MS - 1);
  assert.equal(game.state.step, 2, 'not 0.9 s after the first tap');
  game.clock.tick(1);
  assert.equal(game.moves[2].at, first + 400 + TRAINEE_AUTO_MOVE_MS);
});

for (const [name, flag] of [['Pause', 'paused'], ['Settings', 'settingsOpen'], ['a hidden tab', 'hidden']]) {
  test(`${name} stops the wait; afterwards a fresh 0.9 s wait runs`, () => {
    const game = trainee();
    game.right();
    game.clock.tick(300);
    game.set({ [flag]: true });
    assert.equal(game.clock.pending(), 0);
    game.clock.tick(10000);
    assert.equal(game.state.step, 0, `no move while ${flag}`);
    game.set({ [flag]: false }); // at 10 300 ms
    game.clock.tick(TRAINEE_AUTO_MOVE_MS - 1);
    assert.equal(game.state.step, 0, 'the wait starts over, it does not resume at 0.3 s');
    game.clock.tick(1);
    assert.equal(game.state.step, 1);
    assert.equal(game.moves[0].at, 10300 + TRAINEE_AUTO_MOVE_MS);
  });
}

test('Settings opened from the pause dialog: still no move until Resume, then a fresh wait', () => {
  const game = trainee();
  game.right(); game.clock.tick(200);
  game.set({ paused: true }); game.clock.tick(1000);
  game.set({ settingsOpen: true }); game.clock.tick(3000);
  game.set({ settingsOpen: false }); game.clock.tick(3000);
  assert.equal(game.state.step, 0, 'Settings closed, still paused');
  game.set({ paused: false });
  game.clock.tick(TRAINEE_AUTO_MOVE_MS);
  assert.equal(game.state.step, 1);
});

test('a whole Trainee shift with "right part, then Next about a second later": every robot right, never a skipped station', () => {
  for (const nextAfter of [880, 900, 905, 930, 960, 1000, 1300]) {
    const game = trainee(40 + nextAfter);
    while (game.state.phase === 'playing') {
      game.right();
      game.clock.tick(nextAfter);
      game.next();
      game.clock.tick(TRAINEE_MOVE_MS);
    }
    assert.equal(game.state.phase, 'won', `Next ${nextAfter} ms after the part`);
    assert.equal(game.state.right, 6, `Next ${nextAfter} ms after the part: 6 of 6 right`);
    assert.equal(game.state.step, 24, 'exactly one move per station');
    assert.equal(game.moves.length, 24);
  }
});

test('leaving the shift stops the timer: nothing runs afterwards', () => {
  const game = trainee();
  game.right();
  game.timer.stop();
  game.clock.tick(5000);
  assert.equal(game.state.step, 0);
  assert.equal(game.clock.pending(), 0);
});

test('only Trainee has an automatic move, and none after the shift ends', () => {
  for (const levelId of ['engineer', 'expert']) {
    let state = createFactoryGame(levelId, createRng(50));
    state = factoryReducer(state, { type: 'fit', station: 'chassis', option: state.robots[0].order.chassis, progress: 0 });
    assert.equal(pendingAutoMove(state), null, levelId);
  }
  const game = trainee();
  game.right();
  assert.ok(pendingAutoMove(game.state));
  assert.equal(pendingAutoMove({ ...game.state, phase: 'won' }), null);
});

// ── A1 and D3 on Trainee: two-press parts and Back with the real timer ──

const TWO_ORDER = Object.freeze({ chassis: 'wheels', shell: Object.freeze(['green', 'navy']), antenna: 'ball', face: Object.freeze(['happy', 'love']) });

test('two-press part: the first press never moves the belt; the second (right) press starts the 0.9 s wait; a third press keeps it; Clear stops it', () => {
  const game = trainee(70, { orders: [TWO_ORDER] });
  game.right(); game.clock.tick(TRAINEE_AUTO_MOVE_MS); // chassis, then the belt moves on
  assert.equal(game.state.step, 1);
  game.clock.tick(TRAINEE_MOVE_MS);
  game.press('green');
  game.clock.tick(5000);
  assert.equal(game.state.step, 1, 'half a part: the belt waits');
  game.press('navy'); // at 6 350 ms
  game.clock.tick(400);
  game.press('lime'); // a third press: nothing changes, the wait goes on
  assert.equal(game.state.event.type, 'full');
  game.clock.tick(TRAINEE_AUTO_MOVE_MS - 400);
  assert.equal(game.state.step, 2, 'moved 0.9 s after the second press, as if the third never happened');
  // At the face: right eye, left eye, then Clear before the wait is over.
  game.clock.tick(TRAINEE_MOVE_MS);
  game.right(); game.clock.tick(TRAINEE_AUTO_MOVE_MS); // antenna
  game.clock.tick(TRAINEE_MOVE_MS);
  game.press('happy'); game.press('love');
  game.clock.tick(300);
  game.clear();
  game.clock.tick(5000);
  assert.equal(game.state.step, 3, 'Clear stopped the automatic move');
  assert.equal(game.clock.pending(), 0);
  game.press('happy'); game.press('love');
  game.clock.tick(TRAINEE_AUTO_MOVE_MS);
  assert.equal(game.state.step, 4);
  assert.equal(game.state.robots[0].correct, true);
});

test('Back cancels a pending automatic move; the robot is under the previous machine; Next or Back during the slide is ignored', () => {
  const game = trainee(71);
  game.right(); game.clock.tick(TRAINEE_AUTO_MOVE_MS); // at the shell station
  game.clock.tick(TRAINEE_MOVE_MS);
  game.right(); // the wait starts
  game.clock.tick(300);
  game.back();
  assert.deepEqual([game.state.step, game.state.robots[0].pos], [0, 0], 'back under the chassis machine');
  assert.equal(game.clock.pending(), 0, 'no automatic move is waiting');
  game.clock.tick(100); game.next(); game.back(); // during the slide back
  assert.equal(game.state.step, 0);
  game.clock.tick(5000);
  assert.equal(game.state.step, 0, 'the belt waits after Back');
  game.back();
  assert.equal(game.state.event.type, 'noBack', 'not past the first machine');
  game.next();
  assert.equal(game.state.step, 1);
  assert.deepEqual(game.moves.map((m) => m.by), ['auto', 'next'], 'forward moves: the automatic one, then Next (the auto move after Back never ran)');
});

test('a whole Trainee shift with two-press parts and some Back presses: every robot right, one net move per station', () => {
  for (const seed of [80, 81, 82, 83, 84]) {
    const game = trainee(seed);
    let backs = 0;
    while (game.state.phase === 'playing') {
      game.right();
      game.clock.tick(TRAINEE_AUTO_MOVE_MS + TRAINEE_MOVE_MS);
      if (game.state.phase === 'playing' && robotsOnBelt(game.state)[0].pos === 2 && backs < 3) {
        game.back(); backs += 1; // look again at the shell, then carry on
        game.clock.tick(TRAINEE_MOVE_MS);
        game.right();
        game.clock.tick(TRAINEE_AUTO_MOVE_MS + TRAINEE_MOVE_MS);
      }
    }
    assert.equal(game.state.phase, 'won', `seed ${seed}`);
    assert.equal(game.state.right, 6);
    assert.equal(game.state.step, 24, 'exactly one net move per station');
    assert.ok(game.state.robots.some((robot) => FACTORY_STATIONS.some((s) => isTwoValue(robot.order[s]))), 'the shift had two-press parts');
  }
});
