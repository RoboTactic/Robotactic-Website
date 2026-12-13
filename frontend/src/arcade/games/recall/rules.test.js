import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECALL_LEVELS, SIGNALS, SIGNAL_IDS, STAR_SCORES, acceptsInput, createRecallGame, demoSignal, generateSequence, recallReducer,
  roundLength, scoreChallenge, starsFor, totalSignals,
} from './rules.js';
import { ARCADE_GAMES } from '../../data/games.js';
import {
  MAX_TOTAL_STARS, createDefaultRecord, getLevelStates, normalizeRecord, recordLevelResult,
} from '../../domain/progress.js';

const LEVELS = ['trainee', 'engineer', 'expert', 'master', 'legend'];
const wrongFor = (signal) => SIGNAL_IDS.find((id) => id !== signal);

/* Plays the demo of the current round to its end (as the screen does, one signal at a time). */
function watch(state, at = 0) {
  let next = state.phase === 'ready' ? recallReducer(state, { type: 'start' }) : state;
  if (next.phase === 'cleared') next = recallReducer(next, { type: 'next' });
  if (next.phase === 'mistake') next = recallReducer(next, { type: 'retry' });
  while (next.phase === 'demo') next = recallReducer(next, { type: 'demoNext', index: next.demoIndex, at });
  return next;
}
/* Repeats the current round correctly, `step` ms per reply. */
function repeat(state, step = 500) {
  let next = state;
  const length = roundLength(next);
  for (let i = 0; i < length; i += 1) next = recallReducer(next, { type: 'press', signal: next.sequence[i], index: next.inputIndex, at: next.lastAt + step });
  return next;
}
function playPerfect(levelId, seed = 7, step = 500) {
  let state = createRecallGame(levelId, seed);
  while (state.phase !== 'won') state = repeat(watch(state), step);
  return state;
}

test('four panels, each with its own colour, symbol, name and key, so none depends on colour alone', () => {
  assert.deepEqual(SIGNAL_IDS, ['green', 'cyan', 'yellow', 'pink']);
  assert.equal(new Set(SIGNALS.map((signal) => signal.symbol)).size, 4);
  assert.equal(new Set(SIGNALS.map((signal) => signal.key)).size, 4);
  for (const signal of SIGNALS) assert.ok(signal.name[0] && signal.name[1]);
});

test('difficulty grows in length, speed, reply time and lives, as the level targets say', () => {
  assert.deepEqual([...RECALL_LEVELS.trainee.lengths], [3, 4, 5]);
  assert.deepEqual([...RECALL_LEVELS.engineer.lengths], [6, 7, 8, 9]);
  assert.deepEqual([...RECALL_LEVELS.expert.lengths], [10, 11, 12, 13, 14, 15]);
  assert.deepEqual([...RECALL_LEVELS.master.lengths], [12, 13, 14, 15, 16, 17]);
  assert.deepEqual([...RECALL_LEVELS.legend.lengths], [14, 15, 16, 17, 18, 19, 20]);
  const [t, e, x] = LEVELS.map((id) => RECALL_LEVELS[id]);
  // Each level is faster, with less time to reply, than the one before.
  LEVELS.map((id) => RECALL_LEVELS[id]).forEach((level, i, all) => {
    if (!i) return;
    assert.ok(all[i - 1].showMs > level.showMs, 'faster demos');
    assert.ok(all[i - 1].gapMs > level.gapMs, 'less time between signals');
    assert.ok(all[i - 1].replyMs > level.replyMs, 'less time to reply');
  });
  assert.ok(t.lives > x.lives);
  assert.equal(t.echo, true); assert.equal(x.echo, false, 'Expert shows no echo of the entered symbols');
  for (const level of LEVELS.map((id) => RECALL_LEVELS[id])) level.lengths.forEach((length, i) => i && assert.equal(length, level.lengths[i - 1] + 1));
  assert.deepEqual(LEVELS.map(totalSignals), [12, 30, 75, 87, 119]);
});

test('sequences: as long as the longest round, valid signals only, the same for a seed, new for a new seed', () => {
  for (const levelId of LEVELS) {
    for (let seed = 1; seed <= 200; seed += 1) {
      const sequence = generateSequence(levelId, seed);
      assert.equal(sequence.length, RECALL_LEVELS[levelId].lengths.at(-1));
      assert.ok(sequence.every((signal) => SIGNAL_IDS.includes(signal)));
      for (let i = 2; i < sequence.length; i += 1) assert.ok(!(sequence[i] === sequence[i - 1] && sequence[i] === sequence[i - 2]), 'never three alike in a row');
    }
    assert.deepEqual(generateSequence(levelId, 42), generateSequence(levelId, 42), 'a restart replays the same challenge');
  }
  const distinct = new Set(Array.from({ length: 50 }, (_, seed) => generateSequence('expert', seed).join()));
  assert.ok(distinct.size >= 49, 'new seeds give new challenges');
  const signals = generateSequence('expert', 3).concat(...Array.from({ length: 40 }, (_, seed) => generateSequence('expert', seed + 100)));
  for (const id of SIGNAL_IDS) assert.ok(signals.filter((signal) => signal === id).length > signals.length * 0.15, `${id} appears often enough`);
  assert.throws(() => generateSequence('expert', 1.5), TypeError);
  assert.throws(() => generateSequence('grandmaster', 1), RangeError);
});

test('every round replays the sequence from its start, one signal longer each time', () => {
  let state = createRecallGame('engineer', 11);
  const shown = [];
  for (let round = 0; round < state.rounds; round += 1) {
    state = recallReducer(state, { type: round === 0 ? 'start' : 'next' });
    const demo = [];
    while (state.phase === 'demo') { demo.push(demoSignal(state)); state = recallReducer(state, { type: 'demoNext', index: state.demoIndex }); }
    shown.push(demo);
    state = repeat(state);
  }
  assert.deepEqual(shown.map((demo) => demo.length), [6, 7, 8, 9]);
  shown.forEach((demo) => assert.deepEqual(demo, state.sequence.slice(0, demo.length)));
  assert.equal(state.phase, 'won');
});

test('the panels take no input before or during the demo, nor after the end', () => {
  let state = createRecallGame('trainee', 5);
  const press = (s) => recallReducer(s, { type: 'press', signal: s.sequence[s.inputIndex], index: s.inputIndex, at: 100 });
  assert.equal(press(state), state, 'before the demo');
  state = recallReducer(state, { type: 'start' });
  assert.equal(state.phase, 'demo'); assert.equal(acceptsInput(state), false);
  assert.equal(press(state), state, 'during the demo');
  assert.equal(recallReducer(state, { type: 'demoNext', index: state.demoIndex + 1 }), state, 'a stale demo step is ignored');
  state = watch(state);
  assert.equal(acceptsInput(state), true);
  const won = playPerfect('trainee', 5);
  assert.equal(press(won), won, 'after the challenge is complete');
});

test('quick presses are separate replies, in order; an event that names an answered reply is ignored', () => {
  let quick = watch(createRecallGame('engineer', 12));
  quick = recallReducer(quick, { type: 'press', signal: quick.sequence[0], at: 100 });
  quick = recallReducer(quick, { type: 'press', signal: quick.sequence[1], at: 101 });
  assert.equal(quick.inputIndex, 2, 'two taps in the same instant both count');
  let state = watch(createRecallGame('trainee', 9));
  const first = { type: 'press', signal: state.sequence[0], index: 0, at: 300 };
  state = recallReducer(state, first);
  assert.equal(state.inputIndex, 1);
  assert.equal(recallReducer(state, first), state, 'the same reply again changes nothing');
  assert.equal(recallReducer(state, { type: 'timeout', index: 0 }), state, 'a timer for an answered reply changes nothing');
});

test('a wrong panel is caught at once, costs a life, and the same round is shown again', () => {
  let state = watch(createRecallGame('trainee', 4));
  state = recallReducer(state, { type: 'press', signal: state.sequence[0], index: 0, at: 400 });
  const expected = state.sequence[1];
  state = recallReducer(state, { type: 'press', signal: wrongFor(expected), index: 1, at: 900 });
  assert.equal(state.phase, 'mistake');
  assert.equal(state.event.type, 'mistake'); assert.equal(state.event.reason, 'wrong'); assert.equal(state.event.expected, expected);
  assert.equal(state.lives, 2); assert.equal(state.mistakes, 1);
  assert.equal(state.recalled, 0, 'a partly repeated round is never accepted');
  assert.equal(recallReducer(state, { type: 'press', signal: expected, index: 1 }), state, 'no input while the mistake shows');
  state = recallReducer(state, { type: 'retry' });
  assert.equal(state.phase, 'demo'); assert.equal(state.round, 0); assert.equal(state.inputIndex, 0); assert.deepEqual(state.entered, []);
});

test('no reply within the window is a mistake too; with no lives left the challenge is over', () => {
  let state = watch(createRecallGame('expert', 2));
  state = recallReducer(state, { type: 'timeout', index: 0, at: 4000 });
  assert.equal(state.phase, 'mistake'); assert.equal(state.event.reason, 'timeout');
  state = watch(state);
  state = recallReducer(state, { type: 'press', signal: wrongFor(state.sequence[0]), index: 0 });
  assert.equal(state.phase, 'over'); assert.equal(state.lives, 0);
  assert.equal(recallReducer(state, { type: 'retry' }), state);
  const result = scoreChallenge(state);
  assert.equal(result.completed, false); assert.equal(result.score, 0); assert.equal(starsFor(result), 0, 'no stars without completing the challenge');
});

for (const levelId of LEVELS) {
  test(`${levelId}: a perfect challenge clears every round and scores 1000`, () => {
    const state = playPerfect(levelId, 21, RECALL_LEVELS[levelId].paceMs - 100);
    assert.equal(state.phase, 'won');
    assert.equal(state.recalled, totalSignals(levelId));
    const result = scoreChallenge(state);
    assert.deepEqual([result.recallPoints, result.accuracyPoints, result.speedPoints, result.score], [400, 400, 200, 1000]);
    assert.equal(starsFor(result), 3);
  });
}

test('score: mistakes and slow replies cost points; stars at 750 and 900; one star for any completed challenge', () => {
  // One mistake in Trainee, quick replies: 400 + 270 + 200.
  let state = watch(createRecallGame('trainee', 8));
  state = recallReducer(state, { type: 'press', signal: wrongFor(state.sequence[0]), index: 0, at: 500 });
  while (state.phase !== 'won') state = repeat(watch(state), 800);
  let result = scoreChallenge(state);
  assert.deepEqual([result.recallPoints, result.accuracyPoints, result.speedPoints], [400, 270, 200]);
  assert.equal(starsFor(result), 2);
  // Two mistakes and slow replies: still one star, because the challenge is complete.
  state = watch(createRecallGame('trainee', 8));
  for (let k = 0; k < 2; k += 1) state = watch(recallReducer(state, { type: 'timeout', index: 0, at: 10_000 }));
  while (state.phase !== 'won') state = repeat(watch(state), 6000);
  result = scoreChallenge(state);
  assert.equal(result.speedPoints, 0); assert.equal(result.accuracyPoints, 140);
  assert.equal(starsFor(result), 1);
  // Speed: half the points at twice the pace.
  const half = scoreChallenge(playPerfect('engineer', 3, RECALL_LEVELS.engineer.paceMs * 2));
  assert.equal(half.speedPoints, 100); assert.equal(half.score, 900); assert.equal(starsFor(half), 3);
  assert.equal(starsFor({ completed: true, score: STAR_SCORES.two - 1 }), 1);
  assert.equal(starsFor({ completed: true, score: STAR_SCORES.two }), 2);
  assert.equal(starsFor({ completed: false, score: 1000 }), 0);
});

test('a pause during the demo shows the round again from its start; outside the demo it changes nothing', () => {
  let state = recallReducer(createRecallGame('engineer', 6), { type: 'start' });
  for (let k = 0; k < 3; k += 1) state = recallReducer(state, { type: 'demoNext', index: state.demoIndex });
  assert.equal(state.demoIndex, 3);
  state = recallReducer(state, { type: 'replayDemo' });
  assert.equal(state.phase, 'demo'); assert.equal(state.demoIndex, 0);
  const input = watch(state);
  assert.equal(recallReducer(input, { type: 'replayDemo' }), input, 'a pause during input keeps the replies so far');
});

test('reply time counts only from the moment input opens (the demo and the pause are not replies)', () => {
  let state = recallReducer(createRecallGame('trainee', 1), { type: 'start' });
  while (state.phase === 'demo') state = recallReducer(state, { type: 'demoNext', index: state.demoIndex, at: 5000 });
  state = recallReducer(state, { type: 'press', signal: state.sequence[0], index: 0, at: 5600 });
  assert.equal(state.roundResponseMs, 600);
});

test('Robo Recall saves into the shared progress: six games, 90 stars, better results only, levels in order', () => {
  assert.equal(ARCADE_GAMES.length, 6);
  assert.equal(MAX_TOTAL_STARS, ARCADE_GAMES.length * 5 * 3);
  let record = createDefaultRecord();
  assert.deepEqual(getLevelStates(record, 'robo-recall').map((level) => level.status), ['open', 'locked', 'locked', 'locked', 'locked']);
  record = recordLevelResult(record, 'robo-recall', 'trainee', { stars: 3, bests: { score: 960, timeMs: 40_000 } });
  assert.equal(recordLevelResult(record, 'robo-recall', 'trainee', { stars: 1, bests: { score: 610, timeMs: 70_000 } }), record, 'a weaker challenge changes nothing');
  assert.equal(getLevelStates(record, 'robo-recall')[1].status, 'open', 'a completed Trainee opens Engineer');
  assert.equal(getLevelStates(record, 'robo-recall')[2].status, 'locked');
});

test('a record saved before Robo Recall existed keeps every game’s progress', () => {
  const old = {
    version: 1, settings: { sound: false, reducedMotion: true, slowBelt: false, oneRobot: false }, rules: { 'robo-pairs': 2 },
    progress: {
      'robo-factory': { trainee: { stars: 2, best: { score: 3100 } } },
      'robo-pairs': { trainee: { stars: 3, best: { moves: 10, timeMs: 30_000 } } },
      'face-lab': { trainee: { stars: 1, best: { checks: 6, timeMs: 80_000 } } },
      'circuit-rush': { trainee: { stars: 3, best: { score: 1000, timeMs: 9000 } }, engineer: { stars: 2, best: { score: 800, timeMs: 40_000 } } },
    },
  };
  const { record, recovered } = normalizeRecord(old);
  assert.equal(recovered, false);
  assert.deepEqual(record.progress['circuit-rush'].engineer, { stars: 2, best: { score: 800, timeMs: 40_000 } });
  assert.deepEqual(record.progress['robo-pairs'].trainee, { stars: 3, best: { moves: 10, timeMs: 30_000 } });
  assert.deepEqual(record.progress['robo-recall'].trainee, { stars: 0, best: {} });
  assert.equal(record.settings.reducedMotion, true);
});
