/*
  Robo Recall rules. Pure functions, no browser APIs and no clocks, so they run under node --test.
  The round screen drives the timing (how long a signal stays lit, the reply window) and passes the
  running game time (`at`, in ms, paused time left out) with each action.

  A challenge is a few rounds. Every round replays one master sequence from its start, one signal
  longer each time (Trainee 3 → 5, Engineer 6 → 9, Expert 10 → 15). The robot shows the round's
  signals one by one (demo), then the player repeats them on the four panels (input). A wrong
  panel, or no reply within the level's reply window, costs a life and the same round is shown
  again; with no lives left the challenge is over. Clearing the last round completes the challenge.

  The master sequence comes from a seed, so a restart replays exactly the same challenge and a new
  challenge draws a new seed.
*/
import { createRng } from '../../services/rng.js';

/* The four panels. Each has its own colour, symbol and tone, so none depends on colour alone. */
export const SIGNALS = Object.freeze([
  Object.freeze({ id: 'green', symbol: 'circle', name: Object.freeze(['الأخضر، دائرة', 'Green circle']), key: '1' }),
  Object.freeze({ id: 'cyan', symbol: 'diamond', name: Object.freeze(['السماوي، معيّن', 'Cyan diamond']), key: '2' }),
  Object.freeze({ id: 'yellow', symbol: 'triangle', name: Object.freeze(['الأصفر، مثلث', 'Yellow triangle']), key: '3' }),
  Object.freeze({ id: 'pink', symbol: 'square', name: Object.freeze(['الوردي، مربع', 'Pink square']), key: '4' }),
]);
export const SIGNAL_IDS = Object.freeze(SIGNALS.map((signal) => signal.id));
export const signalById = (id) => SIGNALS.find((signal) => signal.id === id) ?? null;

/*
  Per level:
    lengths   the round lengths, first to last (one signal more each round)
    showMs    how long each signal stays lit in the demo     gapMs   the dark pause after it
    replyMs   the window for each reply (from the demo's end, then from the previous reply)
    lives     mistakes allowed before the challenge is over, plus one
    paceMs    the average reply time that earns all the speed points
    echo      the progress dots show the symbols already entered (an aid kept for Trainee)
*/
export const RECALL_LEVELS = Object.freeze({
  trainee: Object.freeze({ lengths: Object.freeze([3, 4, 5]), showMs: 800, gapMs: 400, replyMs: 10_000, lives: 3, paceMs: 1800, echo: true }),
  engineer: Object.freeze({ lengths: Object.freeze([6, 7, 8, 9]), showMs: 560, gapMs: 260, replyMs: 6000, lives: 2, paceMs: 1200, echo: false }),
  expert: Object.freeze({ lengths: Object.freeze([10, 11, 12, 13, 14, 15]), showMs: 430, gapMs: 190, replyMs: 4000, lives: 2, paceMs: 900, echo: false }),
  master: Object.freeze({ lengths: Object.freeze([12, 13, 14, 15, 16, 17]), showMs: 380, gapMs: 170, replyMs: 3500, lives: 2, paceMs: 800, echo: false }),
  legend: Object.freeze({ lengths: Object.freeze([14, 15, 16, 17, 18, 19, 20]), showMs: 330, gapMs: 150, replyMs: 3000, lives: 2, paceMs: 700, echo: false }),
});
export const LEAD_IN_MS = 700; // the dark moment before each demo starts
export const ROUND_CLEAR_MS = 900; // the "Correct" moment before the next, longer demo
export const MISTAKE_MS = 1400; // the "Wrong" moment before the round is shown again

export const levelConfig = (levelId) => {
  const config = RECALL_LEVELS[levelId];
  if (!config) throw new RangeError(`Unknown Robo Recall level: ${levelId}`);
  return config;
};
export const totalSignals = (levelId) => levelConfig(levelId).lengths.reduce((sum, length) => sum + length, 0);

/*
  The master sequence for a level: as long as its longest round, only known signals, and never the
  same signal three times running (a long run reads as a stuck light, not a pattern).
*/
export function generateSequence(levelId, seed) {
  const length = levelConfig(levelId).lengths.at(-1);
  if (!Number.isInteger(seed)) throw new TypeError('A Robo Recall sequence needs a whole-number seed');
  const rng = createRng(seed);
  const sequence = [];
  while (sequence.length < length) {
    const signal = SIGNAL_IDS[Math.floor(rng() * SIGNAL_IDS.length)];
    if (sequence.length >= 2 && sequence.at(-1) === signal && sequence.at(-2) === signal) continue;
    sequence.push(signal);
  }
  return sequence;
}

/* ── A challenge ───────────────────────────────────────────────────────── */

/*
  phase: 'ready'   before the first demo (the lead-in)
         'demo'    the robot shows the round's signals; demoIndex is the signal being shown
         'input'   the player repeats them; inputIndex is the next one expected
         'cleared' a round was repeated correctly (a short moment, then the next round's demo)
         'mistake' a wrong panel or a missed reply (a short moment, then the same round again)
         'won'     the last round was repeated: the challenge is complete
         'over'    no lives left
  Panels take input only in 'input'. A press answers the reply expected now, in the order the
  presses arrive (two quick taps are two replies). A press or a timer that names the reply it was
  meant for (`index`) is ignored once that reply is answered, so a late timer or a stale event
  never counts twice. Held keys are filtered by the screen (one press per key down).
*/
export function createRecallGame(levelId, seed) {
  const config = levelConfig(levelId);
  return {
    levelId,
    seed,
    sequence: generateSequence(levelId, seed),
    round: 0,
    rounds: config.lengths.length,
    lives: config.lives,
    mistakes: 0,
    phase: 'ready',
    demoIndex: 0,
    inputIndex: 0,
    entered: [],
    recalled: 0, // signals repeated correctly in rounds that were cleared
    responseMs: 0, // reply time summed over the cleared rounds' replies
    roundResponseMs: 0,
    lastAt: 0,
    seq: 0,
    event: null,
  };
}

export const roundLength = (state) => RECALL_LEVELS[state.levelId].lengths[state.round];
/* The signal the demo is showing now (null outside the demo). */
export const demoSignal = (state) => (state.phase === 'demo' ? state.sequence[state.demoIndex] : null);
export const acceptsInput = (state) => state.phase === 'input';
export const isFinished = (state) => state.phase === 'won' || state.phase === 'over';

const withEvent = (state, changes, event) => {
  const seq = state.seq + 1;
  return { ...state, ...changes, seq, event: event ? { ...event, seq } : null };
};
const startDemo = (state, changes = {}) => withEvent(state, { ...changes, phase: 'demo', demoIndex: 0, inputIndex: 0, entered: [], roundResponseMs: 0 }, { type: 'demo' });

function mistake(state, reason, at, signal = null) {
  const lives = state.lives - 1;
  const over = lives <= 0;
  return withEvent(state, { lives, mistakes: state.mistakes + 1, phase: over ? 'over' : 'mistake', lastAt: at },
    { type: over ? 'over' : 'mistake', reason, signal, expected: state.sequence[state.inputIndex] });
}

export function recallReducer(state, action) {
  const at = Number.isFinite(action.at) ? action.at : state.lastAt;
  switch (action.type) {
    case 'start':
      return state.phase === 'ready' ? startDemo(state) : state;
    case 'demoNext': {
      if (state.phase !== 'demo' || action.index !== state.demoIndex) return state;
      if (state.demoIndex + 1 < roundLength(state)) return withEvent(state, { demoIndex: state.demoIndex + 1 }, { type: 'demoStep' });
      return withEvent(state, { phase: 'input', inputIndex: 0, entered: [], lastAt: at, roundResponseMs: 0 }, { type: 'yourTurn' });
    }
    case 'replayDemo': // after a pause during the demo: the round is shown again from its start
      return state.phase === 'demo' ? startDemo(state) : state;
    case 'press': {
      if (state.phase !== 'input' || (action.index !== undefined && action.index !== state.inputIndex) || !SIGNAL_IDS.includes(action.signal)) return state;
      if (action.signal !== state.sequence[state.inputIndex]) return mistake(state, 'wrong', at, action.signal);
      const inputIndex = state.inputIndex + 1;
      const roundResponseMs = state.roundResponseMs + Math.max(0, at - state.lastAt);
      const entered = [...state.entered, action.signal];
      if (inputIndex < roundLength(state)) {
        return withEvent(state, { inputIndex, entered, roundResponseMs, lastAt: at }, { type: 'correct', signal: action.signal });
      }
      const length = roundLength(state);
      const cleared = { inputIndex, entered, lastAt: at, roundResponseMs, recalled: state.recalled + length, responseMs: state.responseMs + roundResponseMs };
      if (state.round + 1 >= state.rounds) return withEvent(state, { ...cleared, phase: 'won' }, { type: 'won', signal: action.signal });
      return withEvent(state, { ...cleared, phase: 'cleared' }, { type: 'cleared', signal: action.signal });
    }
    case 'timeout':
      return state.phase === 'input' && action.index === state.inputIndex ? mistake(state, 'timeout', at) : state;
    case 'next':
      return state.phase === 'cleared' ? startDemo(state, { round: state.round + 1 }) : state;
    case 'retry':
      return state.phase === 'mistake' ? startDemo(state) : state;
    default:
      return state;
  }
}

/* ── Score and stars ───────────────────────────────────────────────────── */

/*
  Score out of 1000:
    recall    up to 400: the share of the challenge's signals repeated in cleared rounds
    accuracy  up to 400 for a completed challenge: 130 off for every mistake
    speed     up to 200 for a completed challenge: all of it when the average reply is within the
              level's pace, then less, to nothing at three times the pace
  Stars: 1 for completing the challenge, 2 from 750, 3 from 900. A challenge that ends with no lives
  left earns no stars and saves nothing (its score is shown, never kept).
*/
export const SCORE_MAX = 1000;
export const RECALL_POINTS = 400;
export const ACCURACY_POINTS = 400;
export const MISTAKE_PENALTY = 130;
export const SPEED_POINTS = 200;
export const STAR_SCORES = Object.freeze({ three: 900, two: 750 });

export function scoreChallenge(state) {
  const config = levelConfig(state.levelId);
  const total = totalSignals(state.levelId);
  const completed = state.phase === 'won';
  const recallPoints = Math.round((RECALL_POINTS * state.recalled) / total);
  const accuracyPoints = completed ? Math.max(0, ACCURACY_POINTS - MISTAKE_PENALTY * state.mistakes) : 0;
  const averageMs = state.recalled > 0 ? Math.round(state.responseMs / state.recalled) : 0;
  const pace = config.paceMs;
  const speedPoints = !completed ? 0 : averageMs <= pace ? SPEED_POINTS : Math.max(0, Math.round(SPEED_POINTS * (1 - (averageMs - pace) / (2 * pace))));
  const score = recallPoints + accuracyPoints + speedPoints;
  return { completed, recallPoints, accuracyPoints, speedPoints, averageMs, score, recalled: state.recalled, total, mistakes: state.mistakes };
}

export function starsFor({ completed, score }) {
  if (!completed) return 0;
  if (score >= STAR_SCORES.three) return 3;
  if (score >= STAR_SCORES.two) return 2;
  return 1;
}
