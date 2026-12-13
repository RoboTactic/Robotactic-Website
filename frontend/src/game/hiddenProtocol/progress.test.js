import test from 'node:test';
import assert from 'node:assert/strict';
import { PROGRESS_KEY, completeLevel, emptyProgress, formatSeconds, normalizeProgress, readProgress, saveProgress } from './progress.js';

const memory = (initial = {}) => { const data = { ...initial }; return { getItem: (key) => (key in data ? data[key] : null), setItem: (key, value) => { data[key] = String(value); }, data }; };

test('a new operator starts with the first sector open and nothing else', () => {
  assert.deepEqual(emptyProgress(), { unlocked: 1, best: {}, finished: false, muted: false });
  assert.deepEqual(readProgress(memory(), 5), emptyProgress());
});

test('finishing a sector opens the next one, and the last one marks the game finished', () => {
  let progress = completeLevel(emptyProgress(), 1, { seconds: 30, hits: 2 }, 5);
  assert.equal(progress.unlocked, 2);
  assert.deepEqual(progress.best[1], { seconds: 30, hits: 2 });
  assert.equal(progress.finished, false);
  progress = completeLevel(progress, 1, { seconds: 40, hits: 0 }, 5);
  assert.deepEqual(progress.best[1], { seconds: 30, hits: 2 }, 'a slower run does not replace the best');
  progress = completeLevel(progress, 1, { seconds: 25, hits: 1 }, 5);
  assert.deepEqual(progress.best[1], { seconds: 25, hits: 1 });
  assert.equal(progress.unlocked, 2, 'replaying an old sector never locks a later one');
  for (const id of [2, 3, 4, 5]) progress = completeLevel(progress, id, { seconds: 50, hits: 0 }, 5);
  assert.equal(progress.unlocked, 5);
  assert.equal(progress.finished, true);
});

test('progress survives a save and a reload', () => {
  const store = memory();
  const progress = { ...completeLevel(emptyProgress(), 1, { seconds: 12.5, hits: 0 }, 5), muted: true };
  assert.equal(saveProgress(store, progress), true);
  assert.ok(PROGRESS_KEY in store.data);
  assert.deepEqual(readProgress(store, 5), progress);
});

test('a damaged or tampered save is repaired instead of trusted', () => {
  assert.deepEqual(readProgress(memory({ [PROGRESS_KEY]: '{not json' }), 5), emptyProgress());
  assert.deepEqual(normalizeProgress(null, 5), emptyProgress());
  assert.deepEqual(normalizeProgress('5', 5), emptyProgress());
  const repaired = normalizeProgress({ unlocked: 99, best: { 1: { seconds: -4, hits: 0 }, 2: { seconds: 20, hits: 1 }, 9: { seconds: 1, hits: 0 }, 3: 'fast' }, finished: 'yes', muted: 1 }, 5);
  assert.deepEqual(repaired, { unlocked: 5, best: { 2: { seconds: 20, hits: 1 } }, finished: false, muted: false });
  assert.equal(normalizeProgress({ unlocked: 0 }, 5).unlocked, 1);
  assert.equal(normalizeProgress({ unlocked: 2.5 }, 5).unlocked, 1);
});

test('a browser that refuses storage does not break the game', () => {
  const refusing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(readProgress(refusing, 5), emptyProgress());
  assert.equal(saveProgress(refusing, emptyProgress()), false);
});

test('times read as minutes and seconds', () => {
  assert.equal(formatSeconds(9.02), '00:09.0');
  assert.equal(formatSeconds(75.26), '01:15.3');
  assert.equal(formatSeconds(-3), '00:00.0');
});
