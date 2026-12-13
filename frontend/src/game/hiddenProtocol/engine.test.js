import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_INTEGRITY, PHYS, STEP, T, cloneGame, createGame, glitchState, laserOn, parseLevel, platformAt, progressOf, stepGame } from './engine.js';

const level = (rows, extra = {}) => parseLevel({ id: 9, name: 'TEST', security: 'LOW', hint: ['', ''], rows, ...extra });
// Hold `input` for `seconds`; a held jump counts as pressed on the first step only. Returns what happened.
function play(game, lvl, input, seconds) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / STEP) && game.state === 'play'; i += 1) {
    stepGame(game, lvl, { ...input, jumpPressed: Boolean(input.jump) && i === 0 });
    events.push(...game.events);
    game.events.length = 0;
  }
  return events;
}
const open = ['..........', '..........', '..........', '..........'];
const FLAT = level([...open, '.S..o...E.', '##########']);

test('a level definition is read into structure, items and totals', () => {
  const lvl = level([...open, '.S.okt.CE.', '##########']);
  assert.deepEqual(lvl.totals, { cores: 1, keys: 1, tokens: 1 });
  assert.deepEqual(lvl.items.map((item) => item.type), ['core', 'key', 'token', 'checkpoint']);
  assert.equal(lvl.grid[4], '..........', 'items, start and exit are lifted out of the grid');
  assert.deepEqual(lvl.start, { x: T + 8, y: 4 * T + 8 });
  assert.throws(() => level(['.S.', '####']), /different lengths/);
  assert.throws(() => level(['...', '###']), /start \(S\) and an exit \(E\)/);
});

test('the ball lands on the floor, runs, and is stopped by the level edge', () => {
  const blocked = level(['o.........', ...open.slice(1), '.S......E.', '##########']); // its core is out of reach, so the exit stays shut
  const game = createGame(blocked);
  play(game, blocked, {}, 0.3);
  assert.equal(game.ball.onGround, true);
  assert.equal(game.ball.y, 5 * T - 6);
  play(game, blocked, { right: true }, 0.5);
  assert.ok(game.ball.vx === PHYS.run && game.ball.x > 60);
  play(game, blocked, { right: true }, 3);
  assert.equal(game.ball.x, blocked.w * T - 6, 'the right edge is a wall');
  assert.equal(game.state, 'play', 'the exit does not open without every data core');
  play(game, blocked, { left: true }, 4);
  assert.equal(game.ball.x, 6, 'so is the left edge');
});

test('a jump clears two tiles but not three, cannot be repeated in the air, and a tap is a short hop', () => {
  const game = createGame(FLAT);
  play(game, FLAT, {}, 0.2);
  const floor = game.ball.y;
  let top = floor;
  const events = [];
  for (let i = 0; i < 60; i += 1) { stepGame(game, FLAT, { jump: true, jumpPressed: i === 0 || i === 12 }); events.push(...game.events); game.events.length = 0; top = Math.min(top, game.ball.y); }
  assert.ok(floor - top > 2 * T && floor - top < 3 * T, `rose ${floor - top}px`);
  assert.equal(events.filter((event) => event === 'jump').length, 1);
  assert.ok(events.includes('land'));

  const hop = createGame(FLAT);
  play(hop, FLAT, {}, 0.2);
  let hopTop = floor;
  for (let i = 0; i < 60; i += 1) { stepGame(hop, FLAT, { jump: false, jumpPressed: i === 0 }); hopTop = Math.min(hopTop, hop.ball.y); }
  assert.ok(floor - hopTop > 4 && floor - hopTop < floor - top - 10, `hopped ${floor - hopTop}px`);
});

test('a jump pressed just after leaving a ledge still counts, and one pressed just before landing is remembered', () => {
  const lvl = level([...open, '.S......E.', '####......']);
  const game = createGame(lvl);
  play(game, lvl, {}, 0.2);
  while (game.ball.onGround) stepGame(game, lvl, { right: true });
  stepGame(game, lvl, { right: true });
  stepGame(game, lvl, { right: true, jump: true, jumpPressed: true });
  assert.ok(game.events.includes('jump'), 'coyote time');

  const buffered = createGame(FLAT);
  buffered.ball.y -= 14;
  const events = [];
  for (let i = 0; i < 30; i += 1) { stepGame(buffered, FLAT, { jump: true, jumpPressed: i === 8 }); events.push(...buffered.events); buffered.events.length = 0; }
  assert.ok(events.includes('jump'), 'buffered press');
});

test('collecting every data core opens the exit and finishes the level', () => {
  const game = createGame(FLAT);
  const events = play(game, FLAT, { right: true }, 3);
  assert.equal(game.cores, 1);
  assert.deepEqual(events.filter((event) => event !== 'land'), ['cores-complete', 'complete']);
  assert.equal(game.state, 'complete');
  assert.equal(progressOf(game, FLAT) > 0.9, true);
  const frozen = game.ball.x;
  stepGame(game, FLAT, { right: true });
  assert.equal(game.ball.x, frozen, 'a finished game no longer moves');
});

test('a security lock stays shut until every encryption key is collected', () => {
  const wall = ['......D...', '......D...', '......D...', '......D...'];
  const locked = level(['k.....D...', ...wall.slice(1), '.S....D.E.', '##########']);
  const shut = createGame(locked);
  play(shut, locked, { right: true }, 3);
  assert.equal(shut.ball.x, 6 * T - 6, 'stopped at the lock');
  assert.equal(shut.state, 'play');

  const keyed = level([...wall, '.S.k..D.E.', '##########']);
  const game = createGame(keyed);
  assert.equal(game.doorsOpen, false);
  const events = play(game, keyed, { right: true }, 3);
  assert.deepEqual(events.filter((event) => event !== 'land'), ['key', 'unlock', 'complete']);
  assert.equal(game.keys, 1);
});

test('a firewall blocks the way until its own breaker is thrown', () => {
  const wall = ['......W...', '......W...', '......W...', '......W...'];
  const blocked = level(['b.....W...', ...wall.slice(1), '.S....W.E.', '##########']); // the other group's breaker would not help
  const stopped = createGame(blocked);
  play(stopped, blocked, { right: true }, 3);
  assert.equal(stopped.ball.x, 6 * T - 6);

  const lvl = level([...wall, '.S.B..W.E.', '##########']);
  const game = createGame(lvl);
  const events = play(game, lvl, { right: true }, 3);
  assert.equal(game.firewallA, false);
  assert.equal(game.firewallB, true);
  assert.ok(events.includes('unlock') && game.state === 'complete');
});

test('data spikes cost integrity and return the ball to the last checkpoint; none left ends the attempt', () => {
  const lvl = level(['o.........', ...open.slice(1), '.S.C.^^^E.', '##########']);
  const game = createGame(lvl);
  const first = play(game, lvl, { right: true }, 0.75);
  assert.ok(first.includes('checkpoint') && first.includes('hit'));
  assert.equal(game.integrity, MAX_INTEGRITY - 1);
  assert.equal(game.deaths, 1);
  assert.deepEqual(game.checkpoint, { x: 3 * T + 8, y: 4 * T + 8 });
  assert.ok(Math.abs(game.ball.x - game.checkpoint.x) < 40, 'back at the checkpoint, not the start');
  const rest = play(game, lvl, { right: true }, 6);
  assert.equal(game.state, 'gameover');
  assert.equal(game.integrity, 0);
  assert.equal(rest.at(-1), 'gameover');
});

test('falling into a digital gap is a hit', () => {
  const lvl = level([...open, '.S......E.', '###....###']);
  const game = createGame(lvl);
  const events = play(game, lvl, { right: true }, 0.9);
  assert.ok(events.includes('hit'));
  assert.equal(game.integrity, MAX_INTEGRITY - 1);
  assert.ok(game.ball.y < 5 * T, 'and the ball is back above ground');
});

test('a system token restores one point of integrity, never above the maximum', () => {
  const lvl = level(['o.........', ...open.slice(1), '.S.t...tE.', '##########']);
  const game = createGame(lvl);
  game.integrity = 1;
  play(game, lvl, { right: true }, 0.6);
  assert.equal(game.integrity, 2);
  play(game, lvl, { right: true }, 0.6);
  assert.equal(game.integrity, 3);
  assert.equal(game.tokens, 2);
  const full = createGame(lvl);
  play(full, lvl, { right: true }, 0.6);
  assert.equal(full.integrity, MAX_INTEGRITY);
});

test('a laser gate hurts only while its beam is on', () => {
  const lvl = level(['o....L....', ...open.slice(1), '.S......E.', '##########']);
  assert.equal(lvl.lasers.length, 1);
  assert.deepEqual([lvl.lasers[0].y0, lvl.lasers[0].y1], [T, 5 * T], 'the beam runs from the emitter to the floor');
  assert.equal(laserOn(0, 0.1), true);
  assert.equal(laserOn(0, 1.3), false);
  assert.equal(laserOn(0.5, 0.1), false, 'the second timing is the opposite half of the cycle');

  const rushed = createGame(lvl);
  assert.ok(play(rushed, lvl, { right: true }, 1).includes('hit'));
  const timed = createGame(lvl);
  play(timed, lvl, {}, 1.3);
  assert.equal(play(timed, lvl, { right: true }, 1).includes('hit'), false);
  assert.ok(timed.ball.x > 6 * T);
});

test('a sweeping laser moves and hurts where it is', () => {
  const lvl = level(['o.........', ...open.slice(1), '.S......E.', '##########'], { sweepers: [{ x: 4, y: 3, h: 2, dx: 3, period: 4 }] });
  const game = createGame(lvl);
  assert.ok(play(game, lvl, { right: true }, 1.2).includes('hit'));
});

test('glitch tiles drop out and come back, with a warning first, on two timings', () => {
  assert.deepEqual(glitchState('G', 0), { solid: true, warning: false });
  assert.deepEqual(glitchState('G', 1.5), { solid: true, warning: true });
  assert.equal(glitchState('G', 2).solid, false);
  assert.equal(glitchState('g', 2).solid, true);
  assert.equal(glitchState('G', 2.8 + 0.1).solid, true);

  const lvl = level([...open, '.S......E.', '##GG######']);
  const game = createGame(lvl);
  game.ball.x = 2 * T + T;
  play(game, lvl, {}, 1);
  assert.equal(game.ball.onGround, true, 'solid while its cycle says so');
  const events = play(game, lvl, {}, 1.6);
  assert.ok(events.includes('hit'), 'then it gives way');
});

test('a moving platform carries the ball', () => {
  const lvl = level([...open, '.S......E.', '##......##'], { platforms: [{ x: 3, y: 5, w: 2, dx: 3, dy: 0, period: 4 }] });
  assert.deepEqual(platformAt(lvl.platforms[0], 1), { x: 3 * T + 1.5 * T, y: 5 * T, w: 2 * T, h: 8 });
  const game = createGame(lvl);
  game.ball.x = 4 * T;
  game.ball.y = 5 * T - 6;
  play(game, lvl, {}, 1);
  assert.equal(game.ball.onPlatform, 0);
  assert.ok(Math.abs(game.ball.x - (4 * T + 1.5 * T)) < 1, `carried to ${game.ball.x}`);
});

test('a glitch zone weakens gravity, so the same jump goes much higher', () => {
  const air = Array.from({ length: 9 }, () => '..........');
  const zone = Array.from({ length: 9 }, () => '.zzzzzzzz.');
  const apex = (rows) => {
    const lvl = level([...rows.slice(0, 8), rows[8].replace(/^../, '.S').replace(/..$/, 'E.'), '##########']);
    const game = createGame(lvl);
    game.ball.x = 5 * T;
    play(game, lvl, {}, 0.3);
    const floor = game.ball.y;
    let top = floor;
    for (let i = 0; i < 120; i += 1) { stepGame(game, lvl, { jump: true, jumpPressed: i === 0 }); top = Math.min(top, game.ball.y); }
    return floor - top;
  };
  assert.ok(apex(zone) > apex(air) * 1.8, `${apex(zone)} against ${apex(air)}`);
});

test('the rules are deterministic, and a cloned game is independent of the original', () => {
  const run = () => { const game = createGame(FLAT); play(game, FLAT, { right: true, jump: true }, 0.7); return game; };
  assert.deepEqual(run().ball, run().ball);
  const game = run();
  const copy = cloneGame(game);
  play(copy, FLAT, { left: true }, 0.5);
  assert.notEqual(copy.ball.x, game.ball.x);
  assert.notEqual(copy.taken, game.taken);
});
