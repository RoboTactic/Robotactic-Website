/*
  Server-held rounds (Stage 2, C80): every game on every level is played to its end through the
  protocol, and every response is checked for what it may and may not carry.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ARCADE_GAMES, ARCADE_LEVELS } from '../data/games.js';
import { ROUND_LIMITS, RoundProtocolError, openRound, playActions, viewRound } from './roundEngine.js';
import { ROUND_GAMES } from './roundGames.js';
import { ROUND_BOTS, omit } from './testing/roundBots.js';
import { isFaceUp } from '../games/pairs/rules.js';
import { roundLength } from '../games/recall/rules.js';
import { visibleRobotIds } from '../games/factory/rules.js';
import { levelBoards } from '../games/circuit/rules.js';

const LEVELS = ARCADE_LEVELS.map((level) => level.id);
const GAMES = ARCADE_GAMES.map((game) => game.id);
const drawFor = (secret) => (label, index) => createHash('sha256').update(`${secret}|${label}|${index}`).digest().readUInt32BE(0);
const codeOf = (fn) => { try { fn(); } catch (error) { if (error instanceof RoundProtocolError) return error.code; throw error; } return null; };

/* Keys that would carry a seed, the answer or future content. None may appear anywhere in a view. */
const FORBIDDEN = ['seed', 'shuffleSeed', 'sequence', 'answer', 'orbSeeds', 'hidden', 'key', 'orders'];
function forbiddenKeys(value, path = 'view') {
  if (Array.isArray(value)) return value.flatMap((item, i) => forbiddenKeys(item, `${path}[${i}]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => [...(FORBIDDEN.includes(key) ? [`${path}.${key}`] : []), ...forbiddenKeys(item, `${path}.${key}`)]);
}

/* What each game may show, checked against the server's own round at the moment of the response. */
const SECRECY = {
  'robo-pairs': (response, round) => {
    for (const card of response.view.cards) {
      if (card.face !== null) assert.ok(card.matched || isFaceUp(round.state, card.id), `tile ${card.id} shown while face down`);
      else assert.ok(!card.matched && !isFaceUp(round.state, card.id), `tile ${card.id} hidden while showing`);
    }
  },
  'robo-recall': (response, round) => {
    if (round.state.phase === 'demo') assert.deepEqual(response.view.demo, round.state.sequence.slice(0, roundLength(round.state)), 'the demo is the round, no more');
    else assert.equal(response.view.demo, null, 'no signals outside a demo');
  },
  'robo-factory': (response, round) => {
    const visible = visibleRobotIds(round.state);
    for (const id of Object.keys(response.reveal?.orders ?? {})) assert.ok(visible.includes(Number(id)), `order ${id} revealed before the ticket shows it`);
    for (const robot of response.view.robots) if (robot.order !== null) assert.ok(round.known.includes(`order:${robot.id}`));
    for (const id of visible) if (!response.done) assert.notEqual(response.view.robots[id].order, null, `order ${id} shown on the ticket but not sent`);
  },
  'circuit-rush': (response) => {
    const bundled = levelBoards(response.levelId).map((board) => JSON.stringify(board.cells));
    assert.ok(!('boardIndex' in response.view));
    // The board was built on the server: it is none of the boards the bundle ships.
    if (response.n === 0) assert.ok(!bundled.includes(JSON.stringify(response.view.board.cells.map(({ shape, rot }) => ({ shape, rot })))), 'a bundled board');
  },
  'robo-snake': (response, round) => {
    for (const number of Object.keys(response.reveal?.orbSeeds ?? {})) assert.ok(Number(number) <= round.state.orbs + 1, `orb ${number} revealed more than two ahead`);
    assert.ok(!response.view.orb || response.view.orb.number < round.state.orbs);
  },
  'face-lab': (response, round) => {
    assert.ok(!JSON.stringify(response).includes(`"answer"`));
    assert.notDeepEqual(round.hidden.answer, undefined);
  },
};

function checker(gameId) {
  return (response, round) => {
    assert.deepEqual(forbiddenKeys(response.view), [], `${gameId}: hidden keys in the view`);
    assert.ok(!('round' in response) && !('state' in response), 'the server round itself never goes out');
    SECRECY[gameId](response, round);
  };
}

test('the protocol covers the six catalogue games, each with a mode', () => {
  assert.deepEqual(Object.keys(ROUND_GAMES).sort(), [...GAMES].sort());
  for (const game of Object.values(ROUND_GAMES)) assert.ok(['stepped', 'streamed'].includes(game.mode));
});

for (const gameId of GAMES) {
  test(`${gameId}: every level plays to its end, and no response reveals more than the screen needs`, () => {
    for (const levelId of LEVELS) {
      for (const round of [1, 2]) {
        const response = ROUND_BOTS[gameId](levelId, drawFor(`${gameId}-${levelId}-${round}`), checker(gameId));
        assert.equal(response.done, true, `${gameId} ${levelId} ended`);
        assert.ok(response.result.stars >= 1, `${gameId} ${levelId}: the player completed it (${JSON.stringify(response.result)})`);
      }
    }
  });
}

test('streamed games: the device copy, built only from revealed content, equals the server view at every sync', () => {
  for (const levelId of LEVELS) {
    let syncs = 0;
    ROUND_BOTS['robo-factory'](levelId, drawFor(`sync-f-${levelId}`), checker('robo-factory'), { onSync: (local, response) => {
      syncs += 1;
      assert.deepEqual(local, response.view, `factory ${levelId} at action ${response.n}`);
    } });
    ROUND_BOTS['robo-snake'](levelId, drawFor(`sync-s-${levelId}`), checker('robo-snake'), { onSync: (local, response, round) => {
      syncs += 1;
      assert.deepEqual(omit(local, ['seed', 'orbSeeds']), response.view, `snake ${levelId} at action ${response.n}`);
      // The device holds the seeds of the current orb and the next two, never more.
      if (!response.done) assert.deepEqual(Object.keys(local.orbSeeds).map(Number).sort((a, b) => a - b).at(-1), round.state.orbs + 1);
    } });
    assert.ok(syncs > 4);
  }
});

test('the same round key and the same actions give the same responses; another key gives other content', () => {
  for (const gameId of GAMES) {
    for (const levelId of ['trainee', 'legend']) {
      const run = (secret) => { const seen = []; ROUND_BOTS[gameId](levelId, drawFor(secret), (response) => seen.push(response)); return seen; };
      const first = run('same');
      assert.deepEqual(run('same'), first, `${gameId} ${levelId} replays exactly`);
      // The content on the server comes from the key (the opening response may not show any of it: Pairs shows no face).
      const content = (secret) => { const { round } = openRound(gameId, levelId, drawFor(secret)); return { state: round.state, hidden: round.hidden }; };
      assert.notDeepEqual(content('other'), content('same'), `${gameId} ${levelId}: content comes from the key`);
    }
  }
});

test('unknown games and levels are refused', () => {
  const draw = drawFor('x');
  assert.equal(codeOf(() => openRound('hidden-protocol', 'trainee', draw)), 'unknown_game');
  assert.equal(codeOf(() => openRound('__proto__', 'trainee', draw)), 'unknown_game');
  assert.equal(codeOf(() => openRound('robo-pairs', 'grandmaster', draw)), 'unknown_level');
  assert.equal(codeOf(() => openRound('robo-pairs', 'constructor', draw)), 'unknown_level');
});

test('action numbers: a replay, a gap or a later action after the end is refused, and a refused batch changes nothing', () => {
  const draw = drawFor('order');
  const { round } = openRound('robo-pairs', 'trainee', draw);
  const one = playActions(round, [{ n: 1, type: 'flip', index: 0 }], draw).round;
  assert.equal(codeOf(() => playActions(one, [{ n: 1, type: 'flip', index: 1 }], draw)), 'replayed_action');
  assert.equal(codeOf(() => playActions(one, [{ n: 0, type: 'flip', index: 1 }], draw)), 'replayed_action');
  assert.equal(codeOf(() => playActions(one, [{ n: 3, type: 'flip', index: 1 }], draw)), 'out_of_order');
  assert.equal(codeOf(() => playActions(round, [{ n: 1, type: 'flip', index: 0 }, { n: 1, type: 'flip', index: 1 }], draw)), 'replayed_action');
  // All or nothing: the bad second action leaves the round where it was, and the same first action still works.
  assert.equal(codeOf(() => playActions(round, [{ n: 1, type: 'flip', index: 0 }, { n: 2, type: 'flip', index: 999 }], draw)), 'bad_action');
  assert.equal(round.n, 0);
  assert.deepEqual(playActions(round, [{ n: 1, type: 'flip', index: 0 }], draw).response, playActions(round, [{ n: 1, type: 'flip', index: 0 }], draw).response);
  // After the end.
  const seen = [];
  ROUND_BOTS['robo-pairs']('trainee', draw, (response, finished) => seen.push(finished));
  const finished = seen.at(-1);
  assert.equal(finished.done, true);
  assert.equal(codeOf(() => playActions(finished, [{ n: finished.n + 1, type: 'scan' }], draw)), 'round_complete');
});

test('a batch that ends the round cannot carry actions after the end', () => {
  const draw = drawFor('end');
  const seen = [];
  ROUND_BOTS['face-lab']('trainee', draw, (response, round) => seen.push(round));
  const beforeLast = seen.at(-2);
  assert.equal(seen.at(-1).done, true);
  const answer = beforeLast.hidden.answer;
  assert.equal(codeOf(() => playActions(beforeLast, [{ n: beforeLast.n + 1, type: 'check', robot: answer }, { n: beforeLast.n + 2, type: 'check', robot: answer.map((v) => (v + 1) % 3) }], draw)), 'round_complete');
});

test('batches: empty, too long or too many actions in a round are refused', () => {
  const draw = drawFor('limits');
  const { round } = openRound('robo-snake', 'trainee', draw);
  assert.equal(codeOf(() => playActions(round, [], draw)), 'bad_request');
  assert.equal(codeOf(() => playActions(round, {}, draw)), 'bad_request');
  assert.equal(codeOf(() => playActions(round, Array.from({ length: ROUND_LIMITS.batch + 1 }, (_, i) => ({ n: i + 1, type: 'tick' })), draw)), 'bad_request');
  assert.equal(codeOf(() => playActions({ ...round, n: ROUND_LIMITS.actions - 1 }, [{ n: ROUND_LIMITS.actions, type: 'tick' }, { n: ROUND_LIMITS.actions + 1, type: 'tick' }], draw)), 'too_many_actions');
});

test('each game refuses actions of the wrong shape, unknown fields and times that run back', () => {
  const bad = {
    'robo-pairs': [{ type: 'flip' }, { type: 'flip', index: -1 }, { type: 'flip', index: 16 }, { type: 'flip', index: 1.5 }, { type: 'flip', index: '1' },
      { type: 'flip', index: 0, face: 'gear' }, { type: 'scan', extra: 1 }, { type: 'load', state: {} }, { type: 'reveal' }],
    'robo-recall': [{ type: 'press', signal: 'green' }, { type: 'press', signal: 'purple', at: 5 }, { type: 'press', signal: 'green', at: -1 },
      { type: 'press', signal: 'green', at: Infinity }, { type: 'start', sequence: [] }, { type: 'timeout', index: 0 }, { type: 'demoNext', index: 'a' }],
    'robo-factory': [{ type: 'fit', station: 'chassis', option: 'jetpack' }, { type: 'fit', station: 'roof', option: 'wheels' },
      { type: 'fit', station: 'chassis', option: 'wheels', progress: 2 }, { type: 'advance', by: 'skip' }, { type: 'advance', from: -1 },
      { type: 'clear', station: 'chassis' }, { type: 'advance', orders: [] }],
    'circuit-rush': [{ type: 'turn' }, { type: 'turn', index: 999 }, { type: 'turn', index: 0, rot: 3 }, { type: 'solve' }, { type: 'turn', index: 0, at: -5 }],
    'robo-snake': [{ type: 'turn', dir: 'north' }, { type: 'turn', dir: 'up', seed: 1 }, { type: 'tick', steps: 5 }, { type: 'turn', dir: '__proto__' }],
    'face-lab': [{ type: 'check' }, { type: 'check', robot: [0, 0] }, { type: 'check', robot: [0, 0, 9] }, { type: 'check', robot: [0, 0, 0], answer: [0, 0, 0] },
      { type: 'answer', number: 1, correct: 3 }, { type: 'choose', part: 'eyes', option: 'happy' }],
  };
  for (const [gameId, actions] of Object.entries(bad)) {
    const draw = drawFor(`bad-${gameId}`);
    const { round } = openRound(gameId, 'trainee', draw);
    for (const action of actions) assert.equal(codeOf(() => playActions(round, [{ n: 1, ...action }], draw)), 'bad_action', `${gameId} ${JSON.stringify(action)}`);
    for (const raw of [null, 5, 'flip', [], { type: 'flip' }]) assert.equal(codeOf(() => playActions(round, [raw], draw)), 'bad_action');
  }
  // A time may not run back (the game clock only moves forward).
  const draw = drawFor('clock');
  const { round } = openRound('circuit-rush', 'trainee', draw);
  const later = playActions(round, [{ n: 1, type: 'turn', index: 0, at: 5000 }], draw).round;
  assert.equal(codeOf(() => playActions(later, [{ n: 2, type: 'turn', index: 0, at: 4000 }], draw)), 'bad_action');
  // A Face Lab robot may be checked once.
  const lab = openRound('face-lab', 'trainee', drawFor('lab'));
  const start = [0, 0, 0];
  const once = playActions(lab.round, [{ n: 1, type: 'check', robot: start }], drawFor('lab'));
  if (!once.response.done) assert.equal(codeOf(() => playActions(once.round, [{ n: 2, type: 'check', robot: start }], drawFor('lab'))), 'bad_action');
});

test('a reload sees the round again without anything new: streamed games get back only what was already sent', () => {
  const draw = drawFor('reload');
  for (const gameId of GAMES) {
    const { round, response } = openRound(gameId, 'engineer', draw);
    const again = viewRound(round);
    assert.deepEqual(again.view, response.view);
    for (const [group, items] of Object.entries(again.reveal ?? {})) {
      for (const index of Object.keys(items)) assert.ok(round.known.includes(`${group === 'orders' ? 'order' : 'orb'}:${index}`));
    }
    assert.deepEqual(forbiddenKeys(again.view), []);
  }
});
