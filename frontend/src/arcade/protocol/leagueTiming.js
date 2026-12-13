/*
  Server-side timing of competitive rounds (RELEASE-PLAN.md stage D; C76 with M1–M4; release decision 8).
  Pure: every time is a number of milliseconds from the API's own clock, passed in. Nothing here trusts a
  time the browser claims; the browser's game-clock values (`at`) only order its own events.

  timing: { startedAt (S, or null), contactAt, pausedMs, pausedSince (or null), minRttMs (or null),
            shownMs, mechMs, flags: [] }

  Play time (ties, C75/C76) = E − S − R, with R the smallest round trip the browser reported, capped
  (C76 default 150 ms). The browser can only make its round trips look slower, so it can gain at most
  the cap. M1 (a commitment before the log) is not needed here: the server applies every batch as it
  arrives, so a round cannot be reported finished before the server has seen the actions that finish it.
  M2: a round faster than its mechanical minimum is rejected.
*/
import { FACTORY_LEVELS, factoryReducer, stepDuration } from '../games/factory/rules.js';
import { stepMs as snakeStepMs } from '../games/snake/rules.js';
import { RECALL_LEVELS, ROUND_CLEAR_MS, MISTAKE_MS, LEAD_IN_MS, roundLength } from '../games/recall/rules.js';
import { TIME_ALLOWANCE_MS, scoreLeagueRound } from './leagueScoring.js';

export const RTT_CAP_DEFAULT_MS = 150;              // C76: the default cap of the network correction
export const MAX_LATENCY_MS = 200;                  // Factory fit allowance: half the smallest round trip, at most this (spec §6.3)
export const LATE_FIT_GRACE_MS = 150;               // a fit stamped this long after its step ended is late (spec §6.3)
export const EARLY_ADVANCE_TOLERANCE_MS = 250;      // a belt move may arrive this much before the server's belt clock
export const CONNECTION_GRACE_MS = 15_000;          // decision 8: a shift this far past its schedule lost its connection
// Human minimums per action (validation constants, not scoring weights; to calibrate in the playtest, frozen at activation).
export const HUMAN_MIN_MS = Object.freeze({ 'robo-pairs': 100, 'circuit-rush': 100, 'face-lab': 500, recallReply: 150 });

const pausedTotal = (timing, at) => timing.pausedMs + (timing.pausedSince !== null ? at - timing.pausedSince : 0);
const beltClock = (timing, at) => at - timing.startedAt - pausedTotal(timing, at);
const stepStart = (levelId, step) => { let ms = 0; for (let j = 0; j < step; j += 1) ms += stepDuration(levelId, j); return ms; };

export function initialTiming({ gameId, now }) {
  return { startedAt: gameId === 'robo-recall' ? null : now, contactAt: now, pausedMs: 0, pausedSince: null, minRttMs: null, shownMs: 0, mechMs: 0, flags: [] };
}

/*
  Factory, timed belts (decision 8): the screen sends each fit as it happens and the server stamps it.
  A fit's early-bonus progress is the later of the browser's value and the one measured from the
  server's belt clock at arrival (less half the smallest round trip, at most MAX_LATENCY_MS), so the
  browser can claim less bonus but never more. A fit after its step ended (plus a grace) earns no bonus
  and is flagged; a belt move before the server's belt clock allows is refused.
  → { actions } or { error: 'early_advance' }.
*/
export function prepareFactoryActions({ levelId, state, actions, timing, receivedAt }) {
  if (FACTORY_LEVELS[levelId].belt !== 'auto') return { actions, flags: [] };
  const latency = Math.min(MAX_LATENCY_MS, timing.minRttMs === null ? 0 : timing.minRttMs / 2);
  let local = { ...timing };
  let current = state;
  const flags = [];
  const out = [];
  for (const action of actions) {
    if (action?.type === 'pause' && local.pausedSince === null) local = { ...local, pausedSince: receivedAt };
    if (action?.type === 'resume' && local.pausedSince !== null) local = { ...local, pausedMs: local.pausedMs + receivedAt - local.pausedSince, pausedSince: null };
    const step = current.step;
    const duration = stepDuration(levelId, step);
    const begins = stepStart(levelId, step);
    const clock = beltClock(local, receivedAt);
    let applied = action;
    if (action?.type === 'fit' && duration) {
      const claimed = typeof action.progress === 'number' && action.progress >= 0 && action.progress <= 1 ? action.progress : 0;
      if (clock - latency > begins + duration + LATE_FIT_GRACE_MS) { applied = { ...action, progress: 1 }; flags.push('late_fit'); }
      else applied = { ...action, progress: Math.max(claimed, Math.min(1, Math.max(0, (clock - latency - begins) / duration))) };
    }
    if (action?.type === 'advance' && duration && clock + EARLY_ADVANCE_TOLERANCE_MS < begins + duration) return { error: 'early_advance' };
    out.push(applied);
    if (action && typeof action === 'object' && ['fit', 'clear', 'advance', 'back'].includes(action.type)) {
      try { current = factoryReducer(current, applied); } catch { /* the engine refuses it next */ }
    }
  }
  return { actions: out, flags };
}

/*
  The round's timing after a batch: contact, round trips, pauses, Recall's start and shown time, the
  mechanical minimum. step(state, rawAction) → state: the round's own step (roundGames read + step with
  the round's draw), so the replay here is exactly the engine's.
*/
export function advanceTiming({ gameId, levelId, previousState, actions, step, timing, receivedAt, rttMs }) {
  const next = { ...timing, flags: [...timing.flags], contactAt: receivedAt };
  if (Number.isInteger(rttMs) && rttMs >= 0 && rttMs <= 60_000) next.minRttMs = next.minRttMs === null ? rttMs : Math.min(next.minRttMs, rttMs);
  let state = previousState;
  for (const action of actions) {
    if (action.type === 'pause' && next.pausedSince === null) next.pausedSince = receivedAt;
    if (action.type === 'resume' && next.pausedSince !== null) { next.pausedMs += receivedAt - next.pausedSince; next.pausedSince = null; }
    if (gameId === 'robo-snake') {
      if (action.type === 'tick' && state.phase === 'playing') next.mechMs += snakeStepMs(state);
      state = step(state, action);
    } else if (gameId === 'robo-recall') {
      const config = RECALL_LEVELS[levelId];
      const before = state;
      state = step(state, action);
      if (state.event?.type === 'demo' && state.seq !== before.seq) {
        const shown = LEAD_IN_MS + roundLength(state) * (config.showMs + config.gapMs);
        next.shownMs += shown;
        next.mechMs += shown;
        if (next.startedAt === null) next.startedAt = receivedAt; // S: the first round's signals went out
      }
      if (state.phase === 'cleared' && before.phase !== 'cleared') { next.shownMs += ROUND_CLEAR_MS; next.mechMs += ROUND_CLEAR_MS; }
      if (state.phase === 'mistake' && before.phase !== 'mistake') { next.shownMs += MISTAKE_MS; next.mechMs += MISTAKE_MS; }
    } else if (gameId === 'robo-pairs' && action.type === 'flip') next.mechMs += HUMAN_MIN_MS['robo-pairs'];
    else if (gameId === 'circuit-rush' && action.type === 'turn') next.mechMs += HUMAN_MIN_MS['circuit-rush'];
    else if (gameId === 'face-lab' && action.type === 'check') next.mechMs += HUMAN_MIN_MS['face-lab'];
  }
  return next;
}

/*
  The result of a finished round, at E = endedAt. → { status: completed | no_result | rejected, points,
  playTimeMs, elapsedMs, metrics, reason, endedAt }.
*/
export function finalizeRound({ gameId, levelId, state, timing, issuedAt, endedAt, rttCapMs = RTT_CAP_DEFAULT_MS }) {
  const started = timing.startedAt ?? issuedAt;
  const correction = Math.min(timing.minRttMs ?? 0, rttCapMs);
  const playTimeMs = Math.max(0, Math.round(endedAt - started - correction));
  const elapsedMs = Math.max(0, Math.round(endedAt - issuedAt));
  const activeMs = endedAt - started - pausedTotal(timing, endedAt);
  const base = { endedAt, playTimeMs, elapsedMs, points: null, metrics: {} };
  // M2: never faster than the game's own clock or a human; clock-driven games also not far slower than it.
  if (gameId === 'robo-factory' && FACTORY_LEVELS[levelId].belt === 'auto') {
    const belt = stepStart(levelId, state.step);
    if (activeMs < belt * 0.9) return { ...base, status: 'rejected', reason: 'too_fast' };
    if (activeMs > belt + CONNECTION_GRACE_MS) return { ...base, status: 'no_result', reason: 'connection_lost' };
  } else if (gameId === 'robo-snake') {
    if (activeMs < timing.mechMs * 0.9) return { ...base, status: 'rejected', reason: 'too_fast' };
    if (activeMs > timing.mechMs * 1.1 + 3000) return { ...base, status: 'rejected', reason: 'too_slow' };
  } else if (gameId === 'robo-recall') {
    // league-v1: the replies the server's clock allows average at least 150 ms, and the browser's own
    // reply times cannot exceed the round's elapsed time (+ the 2 s allowance).
    const serverReplyMs = elapsedMs - timing.shownMs - TIME_ALLOWANCE_MS;
    if (state.recalled > 0 && serverReplyMs / state.recalled < HUMAN_MIN_MS.recallReply) return { ...base, status: 'rejected', reason: 'too_fast' };
    if (state.responseMs > elapsedMs + TIME_ALLOWANCE_MS) return { ...base, status: 'rejected', reason: 'bad_clock' };
  } else if (activeMs < timing.mechMs) {
    return { ...base, status: 'rejected', reason: 'too_fast' };
  }
  const scored = scoreLeagueRound({ gameId, levelId, state, elapsedMs, shownMs: timing.shownMs });
  if (!scored.counted) return { ...base, status: 'no_result', reason: 'unsolved', metrics: scored.metrics };
  return { ...base, status: 'completed', points: scored.points, metrics: scored.metrics, reason: null };
}
