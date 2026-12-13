/*
  Competitive points (RELEASE-PLAN.md stage D). The approved formulas, unchanged:
    league-v1 for five games (COMPETITIVE-LEAGUE-DESIGN.md C73; Nawaf's leagueScoring.js, weights and
    constants as written), and for Robo Snake 1000 × score ÷ level maximum (release decision 7).
  Every level result is 0–1,000 points. The time input of the time-based parts is league-v1's own
  `elapsed − 2 s`, where elapsed runs from the round's issue to the server's receipt of the completing
  batch (C77, LQ-19); play time for ties is measured separately (C76). Pure; never imported by the screens.
*/
import { SCORING as FACTORY_SCORING, levelOf as factoryLevel } from '../games/factory/rules.js';
import { starTargets as pairsStars } from '../games/pairs/rules.js';
import { scoreRound as circuitScore } from '../games/circuit/rules.js';
import { scoreChallenge as recallScore } from '../games/recall/rules.js';
import { scoreRun as snakeScore } from '../games/snake/rules.js';
import { starTargets as faceLabStars } from '../games/facelab/rules.js';

export const SCORING_VERSION = 'league-v1';
export const TIME_ALLOWANCE_MS = 2000;
export const PAIRS_TIME_TARGETS = Object.freeze({ trainee: 40_000, engineer: 70_000, expert: 100_000, master: 130_000, legend: 160_000 });
export const FACELAB_TIME_TARGETS = Object.freeze({ trainee: 60_000, engineer: 120_000, expert: 180_000, master: 220_000, legend: 260_000 });

/* Full points up to `target`, then linearly less, to nothing at three times the target. */
export const timeShare = (timeMs, target) => (timeMs <= target ? 1 : Math.max(0, 1 - (timeMs - target) / (2 * target)));
/* Full points at or under `full`, then linearly less, to nothing at `zero`. */
export const countShare = (count, full, zero) => (count <= full ? 1 : count >= zero ? 0 : 1 - (count - full) / (zero - full));
export const clampPoints = (value) => Math.max(0, Math.min(1000, Math.round(value)));
const timeInput = (elapsedMs) => Math.max(0, elapsedMs - TIME_ALLOWANCE_MS);

/* Highest score a Factory level allows: every robot right, full early bonus on timed belts, streak from the 3rd. */
export function factoryMaxScore(levelId) {
  const config = factoryLevel(levelId);
  const perRobot = FACTORY_SCORING.robot + (config.belt === 'auto' ? FACTORY_SCORING.earlyBonus : 0);
  return Array.from({ length: config.robots }, (_, i) => perRobot * (i + 1 >= FACTORY_SCORING.streakFrom ? FACTORY_SCORING.streakMultiplier : 1))
    .reduce((sum, value) => sum + value, 0);
}

/*
  → { counted, points, metrics }. `counted` is false for an end that league-v1 gives no result
  (a Face Lab round that used all its checks unsolved). Lost or failed Factory shifts, a Recall
  challenge with no lives left and a crashed Snake run are scored, as league-v1 scores them.
  shownMs: Recall only, the time the game spent showing (lead-ins, demos, feedback), from the server.
*/
export function scoreLeagueRound({ gameId, levelId, state, elapsedMs, shownMs = 0 }) {
  const time = timeInput(elapsedMs);
  switch (gameId) {
    case 'robo-factory': {
      const points = clampPoints((1000 * state.score) / factoryMaxScore(levelId));
      return { counted: true, points, metrics: { score: state.score, right: state.right, wrong: state.wrong, bestStreak: state.bestStreak, phase: state.phase } };
    }
    case 'robo-pairs': {
      if (state.phase !== 'won') return { counted: false, points: 0, metrics: {} };
      const { three, two } = pairsStars(levelId);
      const points = clampPoints(700 * countShare(state.turns, three, 2 * two) + 300 * timeShare(time, PAIRS_TIME_TARGETS[levelId]));
      return { counted: true, points, metrics: { turns: state.turns, misses: state.misses } };
    }
    case 'face-lab': {
      if (state.phase !== 'won') return { counted: false, points: 0, metrics: { checks: state.checks.length } };
      const { three, two } = faceLabStars(levelId);
      const points = clampPoints(700 * countShare(state.checks.length, three, 2 * two) + 300 * timeShare(time, FACELAB_TIME_TARGETS[levelId]));
      return { counted: true, points, metrics: { checks: state.checks.length } };
    }
    case 'circuit-rush': {
      if (state.phase !== 'won') return { counted: false, points: 0, metrics: {} };
      const { score } = circuitScore(levelId, { moves: state.moves, par: state.board.par, timeMs: time });
      return { counted: true, points: clampPoints(score), metrics: { moves: state.moves, par: state.board.par } };
    }
    case 'robo-recall': {
      // Speed uses the slower of the browser's reply times and what the server's clock leaves for replies.
      const serverReplyMs = Math.max(0, elapsedMs - shownMs - TIME_ALLOWANCE_MS);
      const result = recallScore({ ...state, responseMs: Math.max(state.responseMs, serverReplyMs) });
      return { counted: true, points: clampPoints(result.score), metrics: { mistakes: result.mistakes, recalled: result.recalled, averageMs: result.averageMs } };
    }
    case 'robo-snake': {
      const run = snakeScore(state);
      return { counted: true, points: clampPoints((1000 * run.score) / run.max), metrics: { score: run.score, collected: run.collected, quick: run.quick, crash: run.crash } };
    }
    default:
      throw new RangeError(`Unknown game: ${gameId}`);
  }
}
