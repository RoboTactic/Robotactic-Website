/*
  The round protocol engine (Stage 2, C80): one server-held round of any of the six games, played by
  numbered actions. Pure and synchronous: the caller (backend/services/roundProtocolService.js)
  keeps the round, holds the round key and passes `draw`, the only way to content. Nothing here
  reaches the device except the response, and a response carries no seed and no future content.

  A round:  { gameId, levelId, mode, state, hidden, n, lastAt, done, known }
    n       the number of the last action applied; the next must be n + 1 (an action number at or
            below n is a replay, a higher one is out of order)
    lastAt  the latest game-clock time an action carried (times may not run backwards)
    known   the content items already revealed (streamed games), each sent once

  A batch is all or nothing: one bad action and the round stays as it was.
*/
import { ARCADE_LEVELS } from '../data/games.js';
import { ROUND_GAMES } from './roundGames.js';

export const ROUND_LIMITS = Object.freeze({ batch: 500, actions: 20_000 });
const LEVEL_IDS = Object.freeze(ARCADE_LEVELS.map((level) => level.id));

export class RoundProtocolError extends Error {
  constructor(code, detail = {}) {
    super(code);
    this.name = 'RoundProtocolError';
    this.code = code;
    this.detail = detail;
  }
}
const fail = (code, detail) => { throw new RoundProtocolError(code, detail); };
const isPlainObject = (value) => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;

const gameOf = (gameId) => (typeof gameId === 'string' && Object.hasOwn(ROUND_GAMES, gameId) ? ROUND_GAMES[gameId] : fail('unknown_game'));

/* What goes back to the device: the view, newly revealed content (once), and the result when the round is over. */
function respond(game, round) {
  let known = round.known;
  let reveal = null;
  if (game.reveal && !round.done) {
    const fresh = game.reveal(round.state, round).filter(([key]) => !known.includes(key));
    if (fresh.length) {
      reveal = {};
      for (const [, group, index, value] of fresh) (reveal[group] ??= {})[index] = value;
      known = [...known, ...fresh.map(([key]) => key)];
    }
  }
  const next = { ...round, known };
  const response = {
    gameId: next.gameId, levelId: next.levelId, mode: next.mode, n: next.n, done: next.done,
    view: game.view(next.state, next),
    ...(reveal ? { reveal } : {}),
    ...(next.done ? { result: game.result(next.state, next) } : {}),
  };
  return { round: next, response };
}

/*
  A new round for one game and level. `draw(label, index)` → a 32-bit content seed. `content` is content
  the server supplies instead of drawing it (a Circuit Rush pool board: { board }).
*/
export function openRound(gameId, levelId, draw, content = {}) {
  const game = gameOf(gameId);
  if (!LEVEL_IDS.includes(levelId)) fail('unknown_level');
  if (typeof draw !== 'function') throw new TypeError('openRound needs a draw function');
  const { state, hidden } = game.open(levelId, draw, content);
  return respond(game, { gameId, levelId, mode: game.mode, state, hidden, n: 0, lastAt: 0, done: game.done(state), known: [] });
}

/*
  Applies a batch of numbered actions ({ n, type, …fields }). Errors (RoundProtocolError.code):
    round_complete    the round is over, or an action follows the one that ended it
    bad_request       not a list, empty, or longer than ROUND_LIMITS.batch
    too_many_actions  the round would pass ROUND_LIMITS.actions
    replayed_action   an action number already used        out_of_order  a gap in the numbers
    bad_action        an action the game does not accept here (shape, value, or a time that runs back)
*/
export function playActions(round, actions, draw) {
  const game = gameOf(round?.gameId);
  if (round.done) fail('round_complete');
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > ROUND_LIMITS.batch) fail('bad_request');
  if (round.n + actions.length > ROUND_LIMITS.actions) fail('too_many_actions');
  let { state, n, lastAt } = round;
  let done = false;
  for (const raw of actions) {
    if (done) fail('round_complete', { n: raw?.n });
    if (!isPlainObject(raw) || !Number.isInteger(raw.n)) fail('bad_action', { n: raw?.n });
    if (raw.n <= n) fail('replayed_action', { n: raw.n });
    if (raw.n !== n + 1) fail('out_of_order', { n: raw.n, expected: n + 1 });
    const action = typeof raw.type === 'string' ? game.read(raw, state) : null;
    if (!action) fail('bad_action', { n: raw.n });
    if (action.at !== undefined) {
      if (action.at < lastAt) fail('bad_action', { n: raw.n });
      lastAt = action.at;
    }
    state = game.step(state, action, round, draw);
    n = raw.n;
    done = game.done(state);
  }
  return respond(game, { ...round, state, n, lastAt, done });
}

/*
  The round as the device may see it again (after a reload): the view, and for streamed games the
  content of the current window that was already revealed. Nothing new is revealed here.
*/
export function viewRound(round) {
  const game = gameOf(round?.gameId);
  let reveal = null;
  if (game.reveal && !round.done) {
    for (const [key, group, index, value] of game.reveal(round.state, round)) {
      if (round.known.includes(key)) (reveal ??= {}, reveal[group] ??= {})[index] = value;
    }
  }
  return {
    gameId: round.gameId, levelId: round.levelId, mode: round.mode, n: round.n, done: round.done,
    view: game.view(round.state, round),
    ...(reveal ? { reveal } : {}),
    ...(round.done ? { result: game.result(round.state, round) } : {}),
  };
}
