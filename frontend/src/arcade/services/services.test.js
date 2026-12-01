import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng, randomSeed, shuffle } from './rng.js';
import { createStopwatch, formatDuration, readStopwatch, startStopwatch, stopStopwatch } from './stopwatch.js';
import { CARDS, MOVES, PAIRS, SECONDS, plural } from './plural.js';

test('rng: seeded, in [0, 1), and shuffle keeps every item without changing the input', () => {
  const a = createRng(5); const b = createRng(5);
  const values = Array.from({ length: 200 }, () => a());
  assert.deepEqual(values, Array.from({ length: 200 }, () => b()));
  assert.ok(values.every((v) => v >= 0 && v < 1));
  const items = [1, 2, 3, 4, 5, 6];
  const shuffled = shuffle(items, createRng(1));
  assert.deepEqual([...shuffled].sort(), items);
  assert.deepEqual(items, [1, 2, 3, 4, 5, 6]);
  assert.ok(Number.isInteger(randomSeed()));
});

test('stopwatch: counts only running time across pauses', () => {
  let watch = createStopwatch();
  assert.equal(readStopwatch(watch, 1000), 0);
  watch = startStopwatch(watch, 1000);
  assert.equal(startStopwatch(watch, 1500), watch, 'starting twice keeps the first start');
  assert.equal(readStopwatch(watch, 4000), 3000);
  watch = stopStopwatch(watch, 4000);
  assert.equal(readStopwatch(watch, 60_000), 3000, 'paused time is not counted');
  assert.equal(stopStopwatch(watch, 70_000), watch);
  watch = startStopwatch(watch, 70_000);
  assert.equal(readStopwatch(stopStopwatch(watch, 72_500), 0), 5500);
});

test('formatDuration shows minutes and two-digit seconds', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(48_210), '0:48');
  assert.equal(formatDuration(61_999), '1:01');
  assert.equal(formatDuration(3_725_000), '62:05');
  assert.equal(formatDuration(-50), '0:00');
});

test('plural: Arabic singular, dual, few and many; English one and other', () => {
  assert.equal(plural('ar', 1, MOVES), 'حركة واحدة');
  assert.equal(plural('ar', 2, MOVES), 'حركتان');
  assert.equal(plural('ar', 5, MOVES), '5 حركات');
  assert.equal(plural('ar', 14, MOVES), '14 حركة');
  assert.equal(plural('ar', 11, PAIRS), '11 زوجًا');
  assert.equal(plural('ar', 3, PAIRS), '3 أزواج');
  assert.equal(plural('ar', 2, SECONDS), 'ثانيتان');
  assert.equal(plural('ar', 24, CARDS), '24 بطاقة');
  assert.equal(plural('en', 1, MOVES), '1 move');
  assert.equal(plural('en', 14, MOVES), '14 moves');
  assert.equal(plural('fr', 3, PAIRS), '3 أزواج', 'unknown languages fall back to Arabic, the site default');
});
