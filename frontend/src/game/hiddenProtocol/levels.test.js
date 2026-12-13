import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_INTEGRITY, STEP, createGame, stepGame } from './engine.js';
import { LEVELS } from './levels.js';
import { driverFor, solveLevel } from './solver.js';

const has = (level, chars) => level.grid.some((row) => [...chars].some((char) => row.includes(char)));
const featuresOf = (level) => ({
  spikes: has(level, '^'), lock: has(level, 'D'), firewall: has(level, 'Ww'), lasers: level.lasers.length > 0, glitch: has(level, 'Gg'),
  zone: has(level, 'z'), platforms: level.platforms.length > 0, sweepers: level.sweepers.length > 0,
});

test('there are five sectors, in order, each with a start, an exit, data cores and checkpoints', () => {
  assert.deepEqual(LEVELS.map((level) => [level.id, level.name]), [[1, 'SYSTEM ENTRY'], [2, 'FIREWALL'], [3, 'DATA CORRUPTION'], [4, 'DEEP NETWORK'], [5, 'ROOT ACCESS']]);
  for (const level of LEVELS) {
    assert.equal(level.h, 11, level.name);
    assert.ok(level.totals.cores >= 3, `${level.name}: data cores`);
    assert.ok(level.items.some((item) => item.type === 'checkpoint'), `${level.name}: checkpoint`);
    assert.ok(level.exit.x > level.start.x + 50 * 16, `${level.name}: the exit is far from the start`);
    assert.ok(level.hint.every((text) => typeof text === 'string' && text.trim()), `${level.name}: hint in both languages`);
  }
});

test('each sector is its own challenge, not the same level with a new name', () => {
  const [entry, firewall, corruption, deep, root] = LEVELS.map(featuresOf);
  assert.deepEqual(entry, { spikes: true, lock: false, firewall: false, lasers: false, glitch: false, zone: false, platforms: false, sweepers: false });
  assert.ok(firewall.lock && firewall.firewall && firewall.lasers && !firewall.platforms && !firewall.glitch);
  assert.ok(corruption.platforms && corruption.glitch && corruption.zone && !corruption.lock && !corruption.lasers);
  assert.ok(deep.sweepers && deep.lock && deep.firewall && deep.platforms && deep.glitch && deep.zone);
  assert.ok(Object.values(root).every(Boolean), 'the last sector uses every obstacle');
  assert.equal(new Set(LEVELS.map((level) => level.grid.join('\n'))).size, 5);
  assert.ok(LEVELS[4].w > LEVELS[0].w * 1.5, 'and it is the longest');
  assert.ok(LEVELS[4].totals.keys === 2 && has(LEVELS[4], 'W') && has(LEVELS[4], 'w'), 'two keys and both firewalls');
});

test('what a sector asks for is really needed: without its key, breaker or cores the way stays shut', () => {
  // Run and jump blindly to the right: enough to get through the open stretch, never through a gate.
  for (const level of LEVELS.slice(1)) {
    const game = createGame(level);
    for (let i = 0; i < 60 * 60 && game.state === 'play'; i += 1) stepGame(game, level, { right: true, jump: i % 40 < 20, jumpPressed: i % 40 === 0 });
    assert.notEqual(game.state, 'complete', level.name);
  }
});

// The proof that every sector can be finished: a search plays each one through the real rules and
// must reach the exit without taking a single hit. The run is then replayed step for step.
for (const level of LEVELS) {
  test(`sector ${level.id} (${level.name}) can be completed, cleanly`, () => {
    const solution = solveLevel(level);
    assert.equal(solution.solved, true, `stuck at tile ${solution.at} with ${solution.reached}/${solution.of} objectives`);
    assert.ok(solution.seconds < 60, `${solution.seconds}s`);

    const game = createGame(level);
    const driver = driverFor(solution);
    while (game.state === 'play' && game.t < solution.seconds + 1) stepGame(game, level, driver(game), STEP);
    assert.equal(game.state, 'complete');
    assert.equal(game.integrity, MAX_INTEGRITY);
    assert.equal(game.cores, level.totals.cores);
    assert.equal(game.keys, level.totals.keys);
  });
}
