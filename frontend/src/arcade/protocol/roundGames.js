/*
  Server-held rounds (Stage 2, COMPETITIVE-LEAGUE-DESIGN.md C80; specification §6.2): how each of the
  six games keeps its round content on the server and shows the device only what the screen needs
  at that moment. Pure functions over the games' own rules modules, so the server and the tests run
  exactly the rules the practice screens run; nothing here changes a rule, a score or a star.

  Each game gives:
    mode     'stepped'  the server applies every action and sends the view back (Pairs, Recall,
                        Circuit Rush, Face Lab): the device never holds hidden content.
             'streamed' the device plays on its own clock with content revealed a little ahead and
                        sends its actions in batches (Robo Factory, Robo Snake); the server applies
                        them to its own copy and reveals the next content only when its copy has
                        reached the point where the screen shows it.
    open(levelId, draw, content) the full round, built from server sub-seeds: draw(label, index) → a
                                 32-bit seed the device never sees. `content` is content the server
                                 supplies instead (a Circuit pool board). → { state, hidden }
    read(raw, state)             a device action, checked field by field (unknown fields, types or
                                 values → null). Never trusts the device.
    step(state, action, round, draw)  the next state (the game's own reducer).
    done(state)                  the round is over.
    view(state, round)           what the device may see now: never a seed, never future content.
    reveal(state, round)         streamed games: [key, group, index, value] for content the screen
                                 can show now; the engine sends each item once.
    result(state, round)         the game's own score and stars, from its own scoring functions.

  Times (`at`) are the device's game clock, as in practice; server-observed play time (C76, M1–M4)
  and the Factory early-bonus timing (LQ-3) belong to the League rounds (Stage 5).
*/
import { createRng } from '../services/rng.js';
import { accuracy, createPairsGame, isFaceUp, pairsReducer, starsForTurns } from '../games/pairs/rules.js';
import { RECALL_LEVELS, SIGNAL_IDS, createRecallGame, isFinished as recallFinished, recallReducer, roundLength, scoreChallenge, starsFor as recallStars } from '../games/recall/rules.js';
import { FACTORY_LEVELS, FACTORY_STATIONS, TWO_PRESS_STATIONS, createFactoryGame, factoryReducer, shiftResult, visibleRobotIds } from '../games/factory/rules.js';
import { createCircuitGame, circuitReducer, generateBoard, scoreRound, starsForScore } from '../games/circuit/rules.js';
import { validateCircuitBoard } from './circuitPool.js';
import { DIRECTIONS, createSnakeGame, isFinished as snakeFinished, scoreRun, snakeReducer, starsFor as snakeStars, withOrbSeeds } from '../games/snake/rules.js';
import { FACELAB_LEVELS, alreadyChecked, createFaceLabRound, faceLabReducer, indexesToRobot, starsForChecks } from '../games/facelab/rules.js';

export const MAX_TIME_MS = 86_400_000;
/*
  The clock-driven games (Factory, Snake) also take 'pause' and 'resume'. They change nothing in the
  game; a competitive round's server stamps when they arrive, so pausing is visible to its timing
  (C76): a slowed clock cannot pass for pauses. The reducers ignore them (their default case).
*/
const PAUSE_TYPES = Object.freeze(['pause', 'resume']);

const onlyKeys = (raw, keys) => Object.keys(raw).every((key) => keys.includes(key));
const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const isTime = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_TIME_MS;
/* An optional game-clock time: absent, or a time. */
const optionalTime = (raw) => raw.at === undefined || isTime(raw.at);
const withAt = (action, raw) => (raw.at === undefined ? action : { ...action, at: raw.at });
const omit = (object, keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/* ── Robo Pairs: a face on its flip, all faces on Scan (the mechanic itself) ── */
const pairs = Object.freeze({
  mode: 'stepped',
  open: (levelId, draw) => ({ state: createPairsGame(levelId, createRng(draw('deck', 0))), hidden: null }),
  read(raw, state) {
    if (raw.type === 'flip') return onlyKeys(raw, ['n', 'type', 'index']) && isInt(raw.index, 0, state.cards.length - 1) ? { type: 'flip', index: raw.index } : null;
    if (['scan', 'endScan', 'hideMiss'].includes(raw.type)) return onlyKeys(raw, ['n', 'type']) ? { type: raw.type } : null;
    return null;
  },
  step: (state, action) => pairsReducer(state, action),
  done: (state) => state.phase === 'won',
  // A face is sent only while its tile shows it (turned up, or during the Scan), or once it has left the board.
  view: (state) => ({
    ...omit(state, ['cards', 'shuffleSeed']),
    cards: state.cards.map((card) => ({ id: card.id, matched: card.matched, face: card.matched || isFaceUp(state, card.id) ? card.face : null })),
  }),
  result: (state) => ({ completed: state.phase === 'won', turns: state.turns, matches: state.matches, misses: state.misses, accuracy: accuracy(state), stars: state.phase === 'won' ? starsForTurns(state.levelId, state.turns) : 0 }),
});

/* ── Robo Recall: a round's signals when its demo starts ── */
const RECALL_SIMPLE = ['start', 'replayDemo', 'next', 'retry'];
const recall = Object.freeze({
  mode: 'stepped',
  open: (levelId, draw) => ({ state: createRecallGame(levelId, draw('sequence', 0)), hidden: null }),
  read(raw) {
    if (RECALL_SIMPLE.includes(raw.type)) return onlyKeys(raw, ['n', 'type']) ? { type: raw.type } : null;
    if (raw.type === 'demoNext') {
      return onlyKeys(raw, ['n', 'type', 'index', 'at']) && isInt(raw.index, 0, 99) && optionalTime(raw) ? withAt({ type: 'demoNext', index: raw.index }, raw) : null;
    }
    if (raw.type === 'press') {
      return onlyKeys(raw, ['n', 'type', 'signal', 'index', 'at']) && SIGNAL_IDS.includes(raw.signal) && (raw.index === undefined || isInt(raw.index, 0, 99)) && isTime(raw.at)
        ? { type: 'press', signal: raw.signal, at: raw.at, ...(raw.index === undefined ? {} : { index: raw.index }) } : null;
    }
    if (raw.type === 'timeout') return onlyKeys(raw, ['n', 'type', 'index', 'at']) && isInt(raw.index, 0, 99) && isTime(raw.at) ? { type: 'timeout', index: raw.index, at: raw.at } : null;
    return null;
  },
  step: (state, action) => recallReducer(state, action),
  done: recallFinished,
  view(state) {
    const echo = RECALL_LEVELS[state.levelId].echo;
    // The signal that was expected is part of the Trainee hint (echo); other levels never show it.
    const event = state.event && !echo && 'expected' in state.event ? omit(state.event, ['expected']) : state.event;
    return { ...omit(state, ['seed', 'sequence', 'event']), event, demo: state.phase === 'demo' ? state.sequence.slice(0, roundLength(state)) : null };
  },
  result: (state) => { const score = scoreChallenge(state); return { ...score, stars: recallStars(score) }; },
});

/* ── Robo Factory: each order when the order ticket shows it (on the belt, or among the next ones) ── */
const factory = Object.freeze({
  mode: 'streamed',
  // League rounds are Classic with no aids (C24): One robot at a time is off.
  open: (levelId, draw) => ({ state: createFactoryGame(levelId, createRng(draw('orders', 0)), { oneRobot: false }), hidden: null }),
  read(raw, state) {
    const level = FACTORY_LEVELS[state.levelId];
    if (raw.type === 'fit') {
      return onlyKeys(raw, ['n', 'type', 'station', 'option', 'progress']) && FACTORY_STATIONS.includes(raw.station)
        && level.trays[raw.station].includes(raw.option) && (raw.progress === undefined || (typeof raw.progress === 'number' && raw.progress >= 0 && raw.progress <= 1))
        ? { type: 'fit', station: raw.station, option: raw.option, progress: raw.progress ?? 0 } : null;
    }
    if (raw.type === 'clear') return onlyKeys(raw, ['n', 'type', 'station']) && TWO_PRESS_STATIONS.includes(raw.station) ? { type: 'clear', station: raw.station } : null;
    if (PAUSE_TYPES.includes(raw.type)) return onlyKeys(raw, ['n', 'type']) ? { type: raw.type } : null;
    if (raw.type === 'advance' || raw.type === 'back') {
      const keys = raw.type === 'advance' ? ['n', 'type', 'from', 'by', 'at'] : ['n', 'type', 'from', 'at'];
      if (!onlyKeys(raw, keys) || (raw.from !== undefined && !isInt(raw.from, 0, 10_000)) || !optionalTime(raw)) return null;
      if (raw.by !== undefined && !['auto', 'next'].includes(raw.by)) return null;
      return withAt({ type: raw.type, ...(raw.from === undefined ? {} : { from: raw.from }), ...(raw.by === undefined ? {} : { by: raw.by }) }, raw);
    }
    return null;
  },
  step: (state, action) => factoryReducer(state, action),
  done: (state) => state.phase !== 'playing',
  reveal: (state) => visibleRobotIds(state).map((id) => [`order:${id}`, 'orders', id, state.robots[id].order]),
  view: (state, round) => ({ ...state, robots: state.robots.map((robot) => (round.known.includes(`order:${robot.id}`) ? robot : { ...robot, order: null })) }),
  result: (state) => shiftResult(state),
});

/*
  ── Circuit Rush: the whole board at the start (the puzzle needs it), built on the server, not from the
  bundle. Master and Legend take a pre-built board from the server's pool (content.board), checked
  against the game's rules again here; the lower levels build theirs in a few milliseconds. ──
*/
const BOARD_ATTEMPTS = 20;
const circuit = Object.freeze({
  mode: 'stepped',
  open(levelId, draw, content = {}) {
    if (content.board !== undefined) {
      if (!validateCircuitBoard(levelId, content.board).ok) throw new Error('The supplied Circuit Rush board breaks the rules');
      return { state: createCircuitGame(levelId, null, null, { board: content.board }), hidden: null };
    }
    for (let attempt = 0; attempt < BOARD_ATTEMPTS; attempt += 1) {
      let board;
      try { board = generateBoard(levelId, createRng(draw('board', attempt))); } catch { continue; }
      return { state: createCircuitGame(levelId, null, null, { board }), hidden: null };
    }
    throw new Error(`No Circuit Rush board for ${levelId}`);
  },
  read: (raw, state) => (raw.type === 'turn' && onlyKeys(raw, ['n', 'type', 'index', 'at']) && isInt(raw.index, 0, state.board.cells.length - 1) && optionalTime(raw)
    ? withAt({ type: 'turn', index: raw.index }, raw) : null),
  step: (state, action) => circuitReducer(state, action),
  done: (state) => state.phase === 'won',
  view: (state) => omit(state, ['boardIndex']),
  result(state, round) {
    const scored = scoreRound(state.levelId, { moves: state.moves, par: state.board.par, timeMs: round.lastAt });
    return { completed: true, moves: state.moves, par: state.board.par, timeMs: round.lastAt, ...scored, stars: starsForScore(scored.score) };
  },
});

/* ── Robo Snake: the seeds of the current orb and the next two (positions depend on the body) ── */
const ORBS_AHEAD = 2;
const orbSeedsTo = (draw, last, from = 0) => Object.fromEntries(Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => [from + i, draw('orb', from + i)]));
const snake = Object.freeze({
  mode: 'streamed',
  // Orb 0 is placed when the round opens (orbs = 1), so the window is orbs 0 … orbs + 1.
  open: (levelId, draw) => ({ state: createSnakeGame(levelId, null, { orbSeeds: orbSeedsTo(draw, ORBS_AHEAD) }), hidden: null }),
  read(raw) {
    if (raw.type === 'tick') return onlyKeys(raw, ['n', 'type']) ? { type: 'tick' } : null;
    if (PAUSE_TYPES.includes(raw.type)) return onlyKeys(raw, ['n', 'type']) ? { type: raw.type } : null;
    if (raw.type === 'turn') return onlyKeys(raw, ['n', 'type', 'dir']) && Object.hasOwn(DIRECTIONS, raw.dir) ? { type: 'turn', dir: raw.dir } : null;
    return null;
  },
  step(state, action, round, draw) {
    const next = snakeReducer(state, action);
    const last = Math.max(...Object.keys(next.orbSeeds).map(Number));
    // Keep the server's copy exactly one window ahead, as the device's copy is after it syncs.
    return next.orbs + 1 > last ? withOrbSeeds(next, orbSeedsTo(draw, next.orbs + 1, last + 1)) : next;
  },
  done: snakeFinished,
  reveal: (state) => Array.from({ length: state.orbs + 2 }, (_, number) => [`orb:${number}`, 'orbSeeds', number, state.orbSeeds[number]]),
  view: (state) => omit(state, ['seed', 'orbSeeds']),
  result: (state) => { const run = scoreRun(state); return { ...run, stars: snakeStars(run) }; },
});

/* ── Face Lab: the answer never leaves the server; each check sends back how many parts are right ── */
const optionCounts = (levelId) => Object.values(FACELAB_LEVELS[levelId].parts).map((options) => options.length);
const randomIndexes = (counts, seed) => { const rng = createRng(seed); return counts.map((count) => Math.floor(rng() * count)); };
const faceLab = Object.freeze({
  mode: 'stepped',
  open(levelId, draw) {
    const counts = optionCounts(levelId);
    const answer = randomIndexes(counts, draw('answer', 0));
    // The start robot is never the answer (as the database round does).
    let start = null;
    for (let attempt = 0; !start || start.every((value, i) => value === answer[i]); attempt += 1) start = randomIndexes(counts, draw('start', attempt));
    return { state: createFaceLabRound(levelId, { robot: indexesToRobot(levelId, start) }), hidden: { answer } };
  },
  read(raw, state) {
    if (raw.type !== 'check' || !onlyKeys(raw, ['n', 'type', 'robot', 'at']) || !optionalTime(raw)) return null;
    const robot = indexesToRobot(state.levelId, raw.robot);
    // A robot already checked is refused, as the practice screen refuses it.
    if (!robot || state.phase !== 'playing' || alreadyChecked({ ...state, robot })) return null;
    return withAt({ type: 'check', robot, indexes: [...raw.robot] }, raw);
  },
  step(state, action, round) {
    const submitted = faceLabReducer({ ...state, robot: action.robot }, { type: 'submit' });
    const correct = action.indexes.filter((value, i) => value === round.hidden.answer[i]).length;
    return faceLabReducer(submitted, { type: 'answer', number: submitted.pending.number, correct, atMs: Math.round(action.at ?? 0) });
  },
  done: (state) => state.phase !== 'playing',
  view: (state) => state,
  result: (state) => ({ completed: state.phase === 'won', checks: state.checks.length, stars: state.phase === 'won' ? starsForChecks(state.levelId, state.checks.length) : 0 }),
});

export const ROUND_GAMES = Object.freeze({
  'robo-factory': factory,
  'robo-pairs': pairs,
  'face-lab': faceLab,
  'circuit-rush': circuit,
  'robo-recall': recall,
  'robo-snake': snake,
});
