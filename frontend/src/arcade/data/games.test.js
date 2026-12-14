import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCADE_LEVELS } from './games.js';
import { PAIRS_LEVELS } from '../games/pairs/rules.js';
import { FACTORY_LEVELS } from '../games/factory/rules.js';
import { createDefaultProgress } from '../domain/progress.js';

test('level names, easiest first, in Arabic and English (product owner, 14 Dec 2026)', () => {
  assert.deepEqual(ARCADE_LEVELS.map((level) => level.name[0]), ['متدرّب', 'خبير', 'محترف', 'أسطورة', 'مهندس']);
  assert.deepEqual(ARCADE_LEVELS.map((level) => level.name[1]), ['Trainee', 'Expert', 'Professional', 'Legend', 'Engineer']);
});

test('the level ids keep their order and values: saved progress, League rounds and URLs store them', () => {
  assert.deepEqual(ARCADE_LEVELS.map((level) => level.id), ['trainee', 'engineer', 'expert', 'master', 'legend']);
  for (const game of Object.values(createDefaultProgress())) {
    assert.deepEqual(Object.keys(game), ARCADE_LEVELS.map((level) => level.id), 'a new record keys every level by its id');
  }
});

test('no two levels share a name in either language', () => {
  for (const index of [0, 1]) assert.equal(new Set(ARCADE_LEVELS.map((level) => level.name[index])).size, ARCADE_LEVELS.length);
});

test('the rename moves no rule: the Joker stays on levels 3 and 5, now named Professional and Engineer', () => {
  const withJoker = ARCADE_LEVELS.filter((level) => PAIRS_LEVELS[level.id].joker);
  assert.deepEqual(withJoker.map((level) => level.id), ['expert', 'legend']);
  assert.deepEqual(withJoker.map((level) => level.name[1]), ['Professional', 'Engineer']);
  assert.equal(FACTORY_LEVELS[ARCADE_LEVELS[0].id].belt, 'manual', 'the first level is still the untimed one');
});
