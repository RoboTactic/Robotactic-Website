/*
  League rounds without a database (tests only; nothing in the app imports this file). Every game on
  every level is played to its end by the round bots, and the League's server-side timing and points
  (leagueTiming.js, leagueScoring.js) are applied to it with a simulated server clock, exactly as the
  League store applies them. Used to check that Node and the Workers runtime give the same results.
*/
import * as roundEngine from '../roundEngine.js';
import { ROUND_GAMES } from '../roundGames.js';
import { ROUND_BOTS } from './roundBots.js';
import { advanceTiming, finalizeRound, initialTiming, prepareFactoryActions } from '../leagueTiming.js';
import { FACTORY_LEVELS, stepDuration } from '../../games/factory/rules.js';
import { stepMs as snakeStepMs } from '../../games/snake/rules.js';
import { LEAD_IN_MS, MISTAKE_MS, RECALL_LEVELS, ROUND_CLEAR_MS, roundLength } from '../../games/recall/rules.js';

export const LEAGUE_GAMES = Object.freeze(['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']);
export const LEAGUE_LEVELS = Object.freeze(['trainee', 'engineer', 'expert', 'master', 'legend']);
const RTT = 40;

/* A deterministic stand-in for the server's keyed draw (FNV-1a over the label). */
const drawOf = (gameId, levelId) => (label, index) => {
  let hash = 0x811c9dc5;
  for (const char of `${gameId}|${levelId}|${label}|${index}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return hash;
};
const stepStart = (levelId, step) => { let ms = 0; for (let j = 0; j < step; j += 1) ms += stepDuration(levelId, j); return ms; };

/* One League round: → { gameId, levelId, status, points, playTimeMs, reason }. */
export function simulateLeagueRound(gameId, levelId, { perAction = 700 } = {}) {
  const draw = drawOf(gameId, levelId);
  const batches = [];
  const engine = { openRound: roundEngine.openRound, playActions: (round, actions, d) => { batches.push({ round, actions }); return roundEngine.playActions(round, actions, d); } };
  ROUND_BOTS[gameId](levelId, draw, () => {}, { engine });
  const game = ROUND_GAMES[gameId];
  const issuedAt = 1_000_000;
  let clock = issuedAt;
  let timing = initialTiming({ gameId, now: clock });
  let round = batches[0].round;
  const send = (actions) => {
    if (gameId === 'robo-factory') {
      const prepared = prepareFactoryActions({ levelId, state: round.state, actions, timing, receivedAt: clock });
      if (prepared.error) throw new Error(prepared.error);
      actions = prepared.actions;
      timing = { ...timing, flags: [...timing.flags, ...prepared.flags] };
    }
    const next = roundEngine.playActions(round, actions, draw);
    const step = (state, raw) => game.step(state, game.read(raw, state), round, draw);
    timing = advanceTiming({ gameId, levelId, previousState: round.state, actions, step, timing, receivedAt: clock, rttMs: RTT });
    round = next.round;
  };
  const auto = gameId === 'robo-factory' && FACTORY_LEVELS[levelId].belt === 'auto';
  for (const { round: before, actions } of batches) {
    if (auto) {
      const stepNow = before.state.step;
      const fits = actions.filter((action) => action.type === 'fit');
      const rest = actions.filter((action) => action.type !== 'fit');
      if (fits.length) { clock = issuedAt + stepStart(levelId, stepNow) + stepDuration(levelId, stepNow) * 0.2; send(fits); }
      if (rest.length) { clock = issuedAt + stepStart(levelId, stepNow + 1) + 5; send(rest); }
      continue;
    }
    let after = 0;
    if (gameId === 'robo-snake') {
      let state = before.state;
      for (const raw of actions) {
        if (raw.type === 'tick' && state.phase === 'playing') clock += snakeStepMs(state);
        state = game.step(state, game.read(raw, state), before, draw);
      }
    } else if (gameId === 'robo-recall') {
      let state = before.state;
      const config = RECALL_LEVELS[levelId];
      for (const raw of actions) {
        const prior = state;
        state = game.step(state, game.read(raw, state), before, draw);
        if (raw.type === 'press') clock += 400;
        if (state.event?.type === 'demo' && state.seq !== prior.seq) after += LEAD_IN_MS + roundLength(state) * (config.showMs + config.gapMs);
        if (state.phase === 'cleared' && prior.phase !== 'cleared') after += ROUND_CLEAR_MS;
        if (state.phase === 'mistake' && prior.phase !== 'mistake') after += MISTAKE_MS;
      }
    } else if (gameId === 'robo-factory') {
      clock += 1000;
    } else {
      clock += perAction * actions.length;
    }
    send(actions);
    clock += after;
  }
  if (!round.done) throw new Error(`${gameId} ${levelId} did not end`);
  const final = finalizeRound({ gameId, levelId, state: round.state, timing, issuedAt, endedAt: clock });
  return { gameId, levelId, status: final.status, points: final.points, playTimeMs: final.playTimeMs, reason: final.reason };
}

export const simulateLeague = () => LEAGUE_GAMES.flatMap((gameId) => LEAGUE_LEVELS.map((levelId) => simulateLeagueRound(gameId, levelId)));
