import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCADE_GAMES, ARCADE_LEVELS } from '../data/games.js';
import {
  MAX_TOTAL_STARS, RECORD_VERSION, createDefaultRecord, getGameStars, getLevelStates, getTotalStars,
  describeResult, normalizeRecord, recordLevelResult, resetProgress, updateSettings,
} from './progress.js';

const statuses = (record, gameId) => getLevelStates(record, gameId).map((level) => level.status);

test('a new visitor starts with sound off, motion following the device, and only Trainee open in every game', () => {
  const record = createDefaultRecord();
  assert.deepEqual(record.settings, { sound: false, music: true, reducedMotion: false, slowBelt: false, oneRobot: false });
  assert.equal(record.version, RECORD_VERSION);
  assert.equal(MAX_TOTAL_STARS, 90); // six games × five levels × three stars (C84)
  assert.equal(getTotalStars(record), 0);
  for (const game of ARCADE_GAMES) assert.deepEqual(statuses(record, game.id), ['open', 'locked', 'locked', 'locked', 'locked']);
});

test('one star opens the next level of the same game only, and a replay keeps the best stars', () => {
  let record = createDefaultRecord();
  record = recordLevelResult(record, 'robo-factory', 'trainee', { stars: 1 });
  assert.deepEqual(statuses(record, 'robo-factory'), ['completed', 'open', 'locked', 'locked', 'locked']);
  assert.deepEqual(statuses(record, 'robo-pairs'), ['open', 'locked', 'locked', 'locked', 'locked']);
  assert.deepEqual(statuses(record, 'face-lab'), ['open', 'locked', 'locked', 'locked', 'locked']);

  record = recordLevelResult(record, 'robo-factory', 'engineer', { stars: 2 });
  assert.deepEqual(statuses(record, 'robo-factory'), ['completed', 'completed', 'open', 'locked', 'locked']);

  record = recordLevelResult(record, 'robo-factory', 'trainee', { stars: 3 });
  const replayWorse = recordLevelResult(record, 'robo-factory', 'trainee', { stars: 1 });
  assert.equal(replayWorse, record, 'a lower score leaves the record untouched');
  assert.equal(getGameStars(record, 'robo-factory'), 5);
  assert.equal(getTotalStars(record), 5);
  assert.equal(getLevelStates(record, 'robo-factory')[2].requires.id, 'engineer');
});

test('a result for a locked level is ignored, and bad input is rejected', () => {
  const record = createDefaultRecord();
  assert.equal(recordLevelResult(record, 'face-lab', 'expert', { stars: 3 }), record);
  assert.throws(() => recordLevelResult(record, 'chess', 'trainee', { stars: 1 }), RangeError);
  assert.throws(() => recordLevelResult(record, 'face-lab', 'boss', { stars: 1 }), RangeError);
  for (const stars of [-1, 4, 1.5, '2', NaN, null]) {
    assert.throws(() => recordLevelResult(record, 'face-lab', 'trainee', { stars: stars }), RangeError);
  }
  assert.throws(() => getLevelStates(record, '__proto__'), RangeError);
});

test('functions never mutate the record they receive', () => {
  const record = createDefaultRecord();
  const before = JSON.stringify(record);
  recordLevelResult(record, 'robo-pairs', 'trainee', { stars: 2 });
  updateSettings(record, { sound: true });
  resetProgress(record);
  assert.equal(JSON.stringify(record), before);
});

test('reset clears every game but keeps the sound and motion settings', () => {
  let record = updateSettings(createDefaultRecord(), { sound: true, reducedMotion: true, slowBelt: true });
  for (const game of ARCADE_GAMES) record = recordLevelResult(record, game.id, 'trainee', { stars: 3 });
  record = resetProgress(record);
  assert.equal(getTotalStars(record), 0);
  assert.deepEqual(record.settings, { sound: true, music: true, reducedMotion: true, slowBelt: true, oneRobot: false });
});

test('settings accept booleans for known keys only', () => {
  const record = createDefaultRecord();
  assert.equal(updateSettings(record, { sound: 'yes', volume: 9, reducedMotion: 1 }), record);
  assert.equal(updateSettings(record, null), record);
  assert.deepEqual(updateSettings(record, { sound: true }).settings, { sound: true, music: true, reducedMotion: false, slowBelt: false, oneRobot: false });
});

test('unreadable saved data falls back to a fresh record and is reported as recovered', () => {
  for (const raw of [undefined, null, 'text', 42, [], {}, { version: 2 }, { version: '1' }]) {
    const { record, recovered } = normalizeRecord(raw);
    assert.equal(recovered, true, JSON.stringify(raw));
    assert.deepEqual(record, createDefaultRecord());
  }
});

test('saved data is rebuilt field by field: wrong types, unknown keys and markup never survive', () => {
  const markup = '<img src=x onerror=alert(1)>';
  const { record, recovered } = normalizeRecord({
    version: 1,
    settings: { sound: 'true', reducedMotion: true, theme: markup },
    progress: {
      'robo-factory': { trainee: { stars: 2 }, engineer: { stars: 9 }, expert: { stars: 3 } },
      'robo-pairs': { trainee: { stars: markup }, engineer: { stars: 3 } },
      'face-lab': { trainee: { stars: 1.5 }, expert: null },
      [markup]: { trainee: { stars: 3 } },
      __proto__: { polluted: true },
    },
  });
  assert.equal(recovered, false);
  assert.deepEqual(record.settings, { sound: false, music: true, reducedMotion: true, slowBelt: false, oneRobot: false });
  assert.deepEqual(Object.keys(record.progress), ARCADE_GAMES.map((game) => game.id));
  const level = (stars) => ({ stars, best: {} });
  assert.deepEqual(record.progress['robo-factory'], { trainee: level(2), engineer: level(0), expert: level(0), master: level(0), legend: level(0) },
    'out-of-range stars become 0, and a level behind it cannot keep stars');
  assert.deepEqual(record.progress['robo-pairs'], { trainee: level(0), engineer: level(0), expert: level(0), master: level(0), legend: level(0) },
    'stars on a level that would be locked are dropped');
  assert.equal(getTotalStars(record), 2);
  assert.ok(!JSON.stringify(record).includes('<'), 'no saved string reaches the record');
  assert.equal({}.polluted, undefined);
});

test('every game has the same five levels in order', () => {
  assert.deepEqual(ARCADE_LEVELS.map((level) => level.id), ['trainee', 'engineer', 'expert', 'master', 'legend']);
  for (const game of ARCADE_GAMES) assert.equal(getLevelStates(createDefaultRecord(), game.id).length, 5);
});

test('Phase 1 records (no bests) still read as they are', () => {
  const { record, recovered } = normalizeRecord({ version: 1, settings: { sound: true }, progress: { 'robo-pairs': { trainee: { stars: 2 } } } });
  assert.equal(recovered, false);
  assert.deepEqual(record.progress['robo-pairs'].trainee, { stars: 2, best: {} });
  assert.equal(record.settings.sound, true);
});

test('bests are kept per level in the game\'s own direction, separately from stars', () => {
  let record = createDefaultRecord();
  record = recordLevelResult(record, 'robo-pairs', 'trainee', { stars: 2, bests: { moves: 11, timeMs: 40_000 } });
  record = recordLevelResult(record, 'robo-pairs', 'trainee', { stars: 1, bests: { moves: 14, timeMs: 30_000 } });
  const trainee = getLevelStates(record, 'robo-pairs')[0];
  assert.equal(trainee.stars, 2, 'stars keep the best');
  assert.deepEqual(trainee.best, { moves: 11, timeMs: 30_000 }, 'fewest moves and fastest time, even from different rounds');
  assert.deepEqual(getLevelStates(record, 'robo-pairs')[1].best, {}, 'other levels are untouched');

  const same = recordLevelResult(record, 'robo-pairs', 'trainee', { stars: 2, bests: { moves: 11, timeMs: 30_000 } });
  assert.equal(same, record, 'an equal result changes nothing');
});

test('invalid bests are rejected when saving and dropped when reading', () => {
  const record = createDefaultRecord();
  assert.throws(() => recordLevelResult(record, 'robo-pairs', 'trainee', { stars: 1, bests: { score: 5 } }), RangeError);
  assert.throws(() => recordLevelResult(record, 'robo-factory', 'trainee', { stars: 1, bests: { moves: 5 } }), RangeError);
  for (const value of [0, -3, 2.5, '9', NaN, 86_400_001]) {
    assert.throws(() => recordLevelResult(record, 'robo-pairs', 'trainee', { stars: 1, bests: { moves: value } }), RangeError);
  }
  assert.throws(() => recordLevelResult(record, 'robo-pairs', 'trainee', 2), RangeError, 'a bare number is not a result');

  const { record: read } = normalizeRecord({ version: 1, rules: { 'robo-pairs': 2 }, progress: { 'robo-pairs': {
    trainee: { stars: 1, best: { moves: 0, timeMs: '9', score: 7, __proto__: { moves: 3 } } },
    engineer: { stars: 0, best: { moves: 12 } },
    expert: { stars: 3, best: { moves: 15 } },
  } } });
  assert.deepEqual(read.progress['robo-pairs'].trainee.best, {});
  assert.deepEqual(read.progress['robo-pairs'].engineer.best, { moves: 12 });
  assert.deepEqual(read.progress['robo-pairs'].expert, { stars: 0, best: {} }, 'a locked level keeps no results');
});

test('describeResult reports new stars, new bests and the level a result unlocked', () => {
  const before = recordLevelResult(createDefaultRecord(), 'robo-pairs', 'trainee', { stars: 1, bests: { moves: 12, timeMs: 50_000 } });
  const result = { stars: 3, bests: { moves: 9, timeMs: 61_000 } };
  const after = recordLevelResult(before, 'robo-pairs', 'trainee', result);
  const summary = describeResult(before, after, 'robo-pairs', 'trainee', result);
  assert.equal(summary.improvedStars, true);
  assert.equal(summary.firstClear, false);
  assert.deepEqual(summary.newBests, ['moves']);
  assert.equal(summary.unlocked, null, 'Engineer was already open');
  assert.equal(summary.next.id, 'engineer');

  const fresh = createDefaultRecord();
  const first = { stars: 1, bests: { moves: 20, timeMs: 90_000 } };
  const firstSummary = describeResult(fresh, recordLevelResult(fresh, 'robo-pairs', 'trainee', first), 'robo-pairs', 'trainee', first);
  assert.equal(firstSummary.firstClear, true);
  assert.equal(firstSummary.unlocked.id, 'engineer');
  assert.deepEqual(firstSummary.newBests.sort(), ['moves', 'timeMs']);
});

test('a record saved before the slower-belt setting existed keeps every game\'s progress and gets slowBelt off', () => {
  const saved = { version: 1, settings: { sound: true, reducedMotion: false }, rules: { 'robo-pairs': 2 }, progress: {
    'robo-pairs': { trainee: { stars: 3, best: { moves: 9, timeMs: 30000 } }, engineer: { stars: 2, best: { moves: 14, timeMs: 61000 } } },
    'face-lab': { trainee: { stars: 3, best: { checks: 3, timeMs: 20000 } } },
  } };
  const { record, recovered } = normalizeRecord(saved);
  assert.equal(recovered, false);
  assert.deepEqual(record.settings, { sound: true, music: true, reducedMotion: false, slowBelt: false, oneRobot: false });
  assert.deepEqual(record.progress['robo-pairs'].trainee, saved.progress['robo-pairs'].trainee);
  assert.deepEqual(record.progress['robo-pairs'].engineer, saved.progress['robo-pairs'].engineer);
  assert.deepEqual(record.progress['face-lab'].trainee, saved.progress['face-lab'].trainee);
});

test('D14a: Robo Pairs bests from the old boards move to a hidden legacyBest once; stars and other games are unchanged', () => {
  const saved = { version: 1, settings: { sound: true }, progress: {
    'robo-pairs': { trainee: { stars: 3, best: { moves: 9, timeMs: 30000 } }, engineer: { stars: 1, best: { moves: 14 } } },
    'robo-factory': { trainee: { stars: 2, best: { score: 5 } } },
    'face-lab': { trainee: { stars: 3, best: { checks: 3, timeMs: 20000 } } },
  } };
  const { record } = normalizeRecord(saved);
  assert.deepEqual(record.rules, { 'robo-pairs': 2 });
  assert.deepEqual(record.progress['robo-pairs'].trainee, { stars: 3, best: {}, legacyBest: { moves: 9, timeMs: 30000 } });
  assert.deepEqual(record.progress['robo-pairs'].engineer, { stars: 1, best: {}, legacyBest: { moves: 14 } });
  assert.deepEqual(record.progress['robo-factory'].trainee, { stars: 2, best: { score: 5 } });
  assert.deepEqual(record.progress['face-lab'].trainee, saved.progress['face-lab'].trainee);
  assert.equal(getTotalStars(record), 9);

  // A second read keeps legacyBest and new bests apart; a new best is never compared with it.
  const again = normalizeRecord(JSON.parse(JSON.stringify(record))).record;
  assert.deepEqual(again, record);
  const played = recordLevelResult(again, 'robo-pairs', 'trainee', { stars: 2, bests: { moves: 15, timeMs: 40000 } });
  assert.deepEqual(played.progress['robo-pairs'].trainee, { stars: 3, best: { moves: 15, timeMs: 40000 }, legacyBest: { moves: 9, timeMs: 30000 } });
  assert.equal(resetProgress(played).progress['robo-pairs'].trainee.legacyBest, undefined, 'Reset clears legacyBest (D23)');
});

test('a record saved with three levels keeps its stars and bests and gains locked Master and Legend (C74, C84)', () => {
  const old = JSON.parse(JSON.stringify(createDefaultRecord()));
  for (const progress of Object.values(old.progress)) { delete progress.master; delete progress.legend; }
  old.progress['robo-factory'] = { trainee: { stars: 3, best: { score: 800 } }, engineer: { stars: 2, best: { score: 1200 } }, expert: { stars: 1, best: { score: 900 } } };
  const { record, recovered } = normalizeRecord(old);
  assert.equal(recovered, false);
  assert.deepEqual(record.progress['robo-factory'].expert, { stars: 1, best: { score: 900 } });
  assert.deepEqual(record.progress['robo-factory'].master, { stars: 0, best: {} });
  assert.deepEqual(record.progress['robo-factory'].legend, { stars: 0, best: {} });
  assert.deepEqual(statuses(record, 'robo-factory'), ['completed', 'completed', 'completed', 'open', 'locked'], 'Master opens after a star in Expert');
  assert.equal(getGameStars(record, 'robo-factory'), 6);
  for (const game of ARCADE_GAMES) assert.equal(getLevelStates(record, game.id).length, 5);
});
