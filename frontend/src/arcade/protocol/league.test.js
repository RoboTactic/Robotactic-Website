/*
  League points and server timing (RELEASE-PLAN.md stage D). The expected values are worked by hand
  from the approved formulas (league-v1, C73; Snake, decision 7), not from the code under test.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { FACELAB_TIME_TARGETS, PAIRS_TIME_TARGETS, clampPoints, countShare, factoryMaxScore, scoreLeagueRound, timeShare } from './leagueScoring.js';
import { advanceTiming, finalizeRound, initialTiming, prepareFactoryActions } from './leagueTiming.js';
import { maxScore as snakeMax } from '../games/snake/rules.js';
import { scoreChallenge, totalSignals } from '../games/recall/rules.js';
import { scoreRound as circuitScore } from '../games/circuit/rules.js';
import { createFactoryGame } from '../games/factory/rules.js';
import { createRng } from '../services/rng.js';

const LEVELS = ['trainee', 'engineer', 'expert', 'master', 'legend'];

test('the shares and the clamp', () => {
  assert.equal(timeShare(40_000, 40_000), 1);
  assert.equal(timeShare(60_000, 40_000), 0.75);
  assert.equal(timeShare(120_000, 40_000), 0);
  assert.equal(timeShare(500_000, 40_000), 0);
  assert.equal(countShare(11, 11, 28), 1);
  assert.equal(countShare(28, 11, 28), 0);
  assert.ok(Math.abs(countShare(18, 11, 28) - 10 / 17) < 1e-12);
  assert.deepEqual([clampPoints(-3), clampPoints(1000.4), clampPoints(1700), clampPoints(636.6)], [0, 1000, 1000, 637]);
});

test('the per-level maxima: Factory 800 … 3,000 and Snake 950 … 2,150', () => {
  assert.deepEqual(LEVELS.map(factoryMaxScore), [800, 1650, 2100, 2550, 3000]);
  assert.deepEqual(LEVELS.map(snakeMax), [950, 1250, 1550, 1850, 2150]);
  assert.deepEqual(Object.values(PAIRS_TIME_TARGETS), [40_000, 70_000, 100_000, 130_000, 160_000]);
  assert.deepEqual(Object.values(FACELAB_TIME_TARGETS), [60_000, 120_000, 180_000, 220_000, 260_000]);
});

test('Robo Pairs: 700 by turns, 300 by time after the 2 s allowance', () => {
  const won = (turns) => ({ phase: 'won', turns, misses: 0 });
  assert.equal(scoreLeagueRound({ gameId: 'robo-pairs', levelId: 'trainee', state: won(11), elapsedMs: 42_000 }).points, 1000);
  // 700 × (1 − 7/17) + 300 × 0.75 = 411.76 + 225
  assert.equal(scoreLeagueRound({ gameId: 'robo-pairs', levelId: 'trainee', state: won(18), elapsedMs: 62_000 }).points, 637);
  assert.equal(scoreLeagueRound({ gameId: 'robo-pairs', levelId: 'trainee', state: { phase: 'playing', turns: 3 }, elapsedMs: 5000 }).counted, false);
});

test('Face Lab: 700 by checks, 300 by time; an unsolved lab has no result', () => {
  const won = (checks) => ({ phase: 'won', checks: Array.from({ length: checks }) });
  assert.equal(scoreLeagueRound({ gameId: 'face-lab', levelId: 'engineer', state: won(6), elapsedMs: 122_000 }).points, 1000);
  // 700 × (1 − 6/12) + 300 × (1 − 120/240) = 350 + 150
  assert.equal(scoreLeagueRound({ gameId: 'face-lab', levelId: 'engineer', state: won(12), elapsedMs: 242_000 }).points, 500);
  assert.equal(scoreLeagueRound({ gameId: 'face-lab', levelId: 'engineer', state: { phase: 'over', checks: [1, 2] }, elapsedMs: 9000 }).counted, false);
});

test('Robo Factory: 1000 × score ÷ level maximum, lost and failed shifts included', () => {
  assert.equal(scoreLeagueRound({ gameId: 'robo-factory', levelId: 'engineer', state: { score: 400, phase: 'failed' }, elapsedMs: 1 }).points, 242);
  assert.equal(scoreLeagueRound({ gameId: 'robo-factory', levelId: 'trainee', state: { score: 800, phase: 'won' }, elapsedMs: 1 }).points, 1000);
});

test('Robo Snake: 1000 × the run score ÷ level maximum (decision 7), crashed runs included', () => {
  const crashed = { levelId: 'trainee', phase: 'over', collected: 5, quick: 2, missed: 0, target: 12, crash: { reason: 'wall' } };
  // (5 × 50 + 2 × 25) ÷ 950 × 1000 = 315.8
  const scored = scoreLeagueRound({ gameId: 'robo-snake', levelId: 'trainee', state: crashed, elapsedMs: 1 });
  assert.equal(scored.points, 316);
  assert.equal(scored.metrics.crash, 'wall');
});

test('Circuit Rush: the game score with time = elapsed − 2 s', () => {
  const state = { phase: 'won', moves: 9, board: { par: 7 } };
  const scored = scoreLeagueRound({ gameId: 'circuit-rush', levelId: 'expert', state, elapsedMs: 95_000 });
  assert.equal(scored.points, circuitScore('expert', { moves: 9, par: 7, timeMs: 93_000 }).score);
});

test('Robo Recall: the slower of the browser’s and the server’s reply times', () => {
  const total = totalSignals('engineer');
  const state = { levelId: 'engineer', phase: 'won', recalled: total, mistakes: 0, responseMs: total * 300 };
  // Browser says 300 ms a reply; the server's clock leaves (elapsed − shown − 2 s) for the replies.
  const quick = scoreLeagueRound({ gameId: 'robo-recall', levelId: 'engineer', state, elapsedMs: 10_000 + 2000 + total * 300, shownMs: 10_000 });
  assert.equal(quick.points, scoreChallenge(state).score);
  const slow = scoreLeagueRound({ gameId: 'robo-recall', levelId: 'engineer', state, elapsedMs: 10_000 + 2000 + total * 2000, shownMs: 10_000 });
  assert.equal(slow.points, scoreChallenge({ ...state, responseMs: total * 2000 }).score);
  assert.ok(slow.points < quick.points);
});

test('play time is E − S − the smallest round trip, capped at 150 ms (C76)', () => {
  const timing = { ...initialTiming({ gameId: 'robo-pairs', now: 1000 }), minRttMs: 400 };
  const final = finalizeRound({ gameId: 'robo-pairs', levelId: 'trainee', state: { phase: 'won', turns: 11 }, timing, issuedAt: 1000, endedAt: 31_000 });
  assert.equal(final.status, 'completed');
  assert.equal(final.playTimeMs, 30_000 - 150);
  const smaller = finalizeRound({ gameId: 'robo-pairs', levelId: 'trainee', state: { phase: 'won', turns: 11 }, timing: { ...timing, minRttMs: 40 }, issuedAt: 1000, endedAt: 31_000 });
  assert.equal(smaller.playTimeMs, 30_000 - 40);
});

test('a round faster than its mechanical minimum is rejected (M2)', () => {
  const timing = { ...initialTiming({ gameId: 'robo-pairs', now: 0 }), mechMs: 2_200 };
  const final = finalizeRound({ gameId: 'robo-pairs', levelId: 'trainee', state: { phase: 'won', turns: 11 }, timing, issuedAt: 0, endedAt: 1_000 });
  assert.deepEqual([final.status, final.reason, final.points], ['rejected', 'too_fast', null]);
  const counted = advanceTiming({ gameId: 'robo-pairs', levelId: 'trainee', previousState: {}, actions: [{ type: 'flip' }, { type: 'flip' }, { type: 'hideMiss' }],
    step: (state) => state, timing: initialTiming({ gameId: 'robo-pairs', now: 0 }), receivedAt: 10, rttMs: 33 });
  assert.deepEqual([counted.mechMs, counted.minRttMs, counted.contactAt], [200, 33, 10]);
});

test('Robo Snake: the run takes its ticks’ time, within the tolerance', () => {
  const state = { levelId: 'trainee', phase: 'over', collected: 1, quick: 0, missed: 0, target: 12, crash: null };
  const timing = { ...initialTiming({ gameId: 'robo-snake', now: 0 }), mechMs: 20_000 };
  const at = (endedAt) => finalizeRound({ gameId: 'robo-snake', levelId: 'trainee', state, timing, issuedAt: 0, endedAt }).status;
  assert.deepEqual([at(17_000), at(20_000), at(24_000), at(26_000)], ['rejected', 'completed', 'completed', 'rejected']);
});

test('Robo Recall: replies faster than 150 ms on average, or a browser clock past the round, are rejected', () => {
  const total = totalSignals('trainee');
  const state = { levelId: 'trainee', phase: 'won', recalled: total, mistakes: 0, responseMs: total * 200 };
  const timing = { ...initialTiming({ gameId: 'robo-recall', now: 0 }), startedAt: 0, shownMs: 5000 };
  const end = (elapsed, s = state) => finalizeRound({ gameId: 'robo-recall', levelId: 'trainee', state: s, timing, issuedAt: 0, endedAt: elapsed });
  assert.equal(end(5000 + 2000 + total * 100).reason, 'too_fast');
  assert.equal(end(5000 + 2000 + total * 200).status, 'completed');
  assert.equal(end(5000 + 2000 + total * 200, { ...state, responseMs: 10_000_000 }).reason, 'bad_clock');
});

test('Robo Factory: the server stamps each fit and refuses early belt moves (decision 8)', () => {
  const state = createFactoryGame('engineer', createRng(7), { oneRobot: false });
  const timing = initialTiming({ gameId: 'robo-factory', now: 0 });
  const fit = (progress) => [{ n: 1, type: 'fit', station: 'chassis', option: state.robots[0].order.chassis, progress }];
  const at = (receivedAt, actions, t = timing) => prepareFactoryActions({ levelId: 'engineer', state, actions, timing: t, receivedAt });
  // Step 0 lasts 2,200 ms: arriving at 1,100 ms is half way.
  assert.equal(at(1100, fit(0)).actions[0].progress, 0.5);
  assert.equal(at(1100, fit(0.9)).actions[0].progress, 0.9, 'the browser may claim less bonus');
  assert.ok(Math.abs(at(1100, fit(0.1), { ...timing, minRttMs: 400 }).actions[0].progress - (1100 - 200) / 2200) < 1e-12, 'half the round trip, at most 200 ms');
  const late = at(2200 + 400, fit(0));
  assert.deepEqual([late.actions[0].progress, late.flags], [1, ['late_fit']]);
  assert.equal(at(1000, [{ n: 1, type: 'advance', from: 0 }]).error, 'early_advance');
  assert.equal(at(2100, [{ n: 1, type: 'advance', from: 0 }]).error, undefined);
  // A pause stops the belt clock: 10 s paused, then the fit is half way again.
  const paused = at(11_100, [{ n: 1, type: 'pause' }, { n: 2, type: 'resume' }, ...fit(0).map((a) => ({ ...a, n: 3 }))], { ...timing, pausedSince: 1100 });
  assert.equal(paused.actions[2].progress, 0.5);
  // A shift far past its belt schedule lost its connection: no result (decision 8).
  const lost = finalizeRound({ gameId: 'robo-factory', levelId: 'engineer', state: { ...state, step: 3, phase: 'won', score: 900 },
    timing, issuedAt: 0, endedAt: 3 * 2200 + 16_000 });
  assert.deepEqual([lost.status, lost.reason], ['no_result', 'connection_lost']);
});

test('every game on every level: a played round is completed with server time and points', async () => {
  const { simulateLeague } = await import('./testing/leagueSimulation.js');
  const results = simulateLeague();
  assert.equal(results.length, 30);
  for (const result of results) {
    assert.equal(result.status, 'completed', `${result.gameId} ${result.levelId}: ${result.reason}`);
    assert.ok(Number.isInteger(result.points) && result.points >= 0 && result.points <= 1000);
    assert.ok(result.playTimeMs > 0);
  }
});
