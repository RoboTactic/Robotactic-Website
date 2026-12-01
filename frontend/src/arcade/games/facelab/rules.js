import { shuffle } from '../../services/rng.js';

/*
  Face Lab rules: plain data and a reducer, no browser APIs.
  A hidden target robot sits in the scanner. The player sets up their own robot, one option per
  part, and presses Check. On every level the scanner answers only how many parts are right
  ("2 of 3 correct"), never which ones.
  Checks are unlimited, so a careful player always finishes. The chest emblem is never a part.

  The deduction is the player's. The game never marks options right or wrong, never rules
  options out, and never suggests what to change. The hidden robot lives only inside a sealed
  scanner (createScanner): game state, the screen and the notebook see the scanner's answers,
  never the robot. After the win the player's own winning robot is shown, which is the target.
*/

/* Parts and their options (names are what the option buttons and screen readers say). */
export const FACELAB_PARTS = Object.freeze({
  eyes: Object.freeze({
    name: Object.freeze(['العينان', 'Eyes']),
    options: Object.freeze({
      happy: Object.freeze(['مبتسمتان', 'Smiling']),
      wow: Object.freeze(['مستديرتان', 'Round']),
      love: Object.freeze(['قلبان', 'Hearts']),
      what: Object.freeze(['سؤال', 'Question']),
      blink: Object.freeze(['خطّان', 'Lines']),
    }),
  }),
  led: Object.freeze({
    name: Object.freeze(['لون الضوء', 'Light colour']),
    options: Object.freeze({
      lime: Object.freeze(['ليموني', 'Lime']),
      amber: Object.freeze(['كهرماني', 'Amber']),
      sky: Object.freeze(['سماوي', 'Sky blue']),
      white: Object.freeze(['أبيض', 'White']),
      mint: Object.freeze(['نعناعي', 'Mint']),
    }),
  }),
  antenna: Object.freeze({
    name: Object.freeze(['الهوائي', 'Antenna']),
    options: Object.freeze({
      ball: Object.freeze(['كرة', 'Ball']),
      dish: Object.freeze(['طبق', 'Dish']),
      twin: Object.freeze(['مزدوج', 'Twin']),
      coil: Object.freeze(['نابض', 'Spring']),
      loop: Object.freeze(['حلقة', 'Loop']),
    }),
  }),
  ears: Object.freeze({
    name: Object.freeze(['أضواء الأذنين', 'Ear lights']),
    options: Object.freeze({
      ring: Object.freeze(['حلقة', 'Ring']),
      dot: Object.freeze(['نقطة', 'Dot']),
      bar: Object.freeze(['شريط', 'Bar']),
      double: Object.freeze(['حلقتان', 'Double ring']),
      cross: Object.freeze(['علامة زائد', 'Plus']),
    }),
  }),
  chassis: Object.freeze({
    name: Object.freeze(['القاعدة', 'Base']),
    options: Object.freeze({
      wheels: Object.freeze(['عجلات', 'Wheels']),
      tracks: Object.freeze(['جنازير', 'Tracks']),
      legs: Object.freeze(['أرجل', 'Legs']),
      hover: Object.freeze(['وسادة هوائية', 'Hover pad']),
      mono: Object.freeze(['عجلة واحدة', 'Single wheel']),
    }),
  }),
});

/*
  Levels: Trainee 3 parts × 3 options, Engineer 4 × 4 (+ ear lights), Expert 5 × 5 (+ base) with
  look-alike options (lime/mint light, ring/double-ring ears). All three give a count only (the
  per-part lights the proposal gave Trainee were removed at the product owner's request).
*/
export const FACELAB_LEVELS = Object.freeze({
  trainee: Object.freeze({
    feedback: 'count',
    parts: Object.freeze({
      eyes: Object.freeze(['happy', 'wow', 'love']),
      led: Object.freeze(['lime', 'amber', 'sky']),
      antenna: Object.freeze(['ball', 'dish', 'twin']),
    }),
  }),
  engineer: Object.freeze({
    feedback: 'count',
    parts: Object.freeze({
      eyes: Object.freeze(['happy', 'wow', 'love', 'what']),
      led: Object.freeze(['lime', 'amber', 'sky', 'white']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil']),
      ears: Object.freeze(['ring', 'dot', 'bar', 'cross']),
    }),
  }),
  expert: Object.freeze({
    feedback: 'count',
    parts: Object.freeze({
      eyes: Object.freeze(['happy', 'wow', 'love', 'what', 'blink']),
      led: Object.freeze(['lime', 'amber', 'sky', 'white', 'mint']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil', 'loop']),
      ears: Object.freeze(['ring', 'dot', 'bar', 'cross', 'double']),
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover', 'mono']),
    }),
  }),
});

export const levelOf = (levelId) => {
  const level = FACELAB_LEVELS[levelId];
  if (!level) throw new RangeError(`Unknown Face Lab level: ${levelId}`);
  return level;
};
export const partIdsOf = (levelId) => Object.keys(levelOf(levelId).parts);

/*
  Star targets in checks used (3★ / 2★); more checks than the 2★ target earn 1★, so finishing
  always earns a star. Engineer and Expert are the approved proposal's targets. Trainee's 3★ moved
  from ≤ 3 to ≤ 4 checks (approved by the product owner) after Trainee became count-only: with
  totals only, perfect deduction reaches ≤ 3 checks in about 43% of rounds but ≤ 4 in about 82%.
*/
export const STAR_TARGETS = Object.freeze({
  trainee: Object.freeze({ three: 4, two: 5 }),
  engineer: Object.freeze({ three: 6, two: 9 }),
  expert: Object.freeze({ three: 8, two: 12 }),
});
export const starTargets = (levelId) => { levelOf(levelId); return STAR_TARGETS[levelId]; };
export function starsForChecks(levelId, checks) {
  const { three, two } = starTargets(levelId);
  return checks <= three ? 3 : checks <= two ? 2 : 1;
}

const sameRobot = (a, b) => Object.keys(a).every((part) => a[part] === b[part]);

/* How a robot scores against a target: the count and, per part, right or not (pure; used by the
   sealed scanner and by simulated players reasoning about possible targets). */
export function scoreRobot(target, robot) {
  const parts = Object.fromEntries(Object.keys(target).map((part) => [part, robot[part] === target[part]]));
  return { correct: Object.values(parts).filter(Boolean).length, parts };
}

/*
  The sealed scanner: the target exists only in this closure. The returned object has one method
  and no data, so nothing in game state, React's state tree, the DOM, the accessibility tree,
  storage or logs holds the target (only a person stepping through closures in a debugger could
  find it, as with any game that runs in the browser). Its only answer, on every level, is the
  total: { correct }. It never says which parts match.
*/
export function createScanner(target) {
  const secret = { ...target };
  return Object.freeze({
    check(robot) {
      return { correct: scoreRobot(secret, robot).correct };
    },
  });
}

function randomRobot(level, rng) {
  return Object.fromEntries(Object.entries(level.parts).map(([part, options]) => [part, options[Math.floor(rng() * options.length)]]));
}

/*
  A new round. `fixed` is for tests and simulations only: { target, robot } replaces the random
  draw (the target still goes straight into the sealed scanner).
*/
export function createFaceLabGame(levelId, rng, fixed = {}) {
  const level = levelOf(levelId);
  const target = fixed.target ?? randomRobot(level, rng);
  // The starting robot never already matches the target: re-draw the first part that matches.
  let robot = fixed.robot ?? randomRobot(level, rng);
  if (sameRobot(robot, target)) {
    const [part, options] = Object.entries(level.parts)[0];
    robot = { ...robot, [part]: shuffle(options.filter((option) => option !== target[part]), rng)[0] };
  }
  return {
    levelId,
    feedback: level.feedback,
    partCount: Object.keys(level.parts).length,
    scanner: createScanner(target),
    robot,
    checks: [], // { robot, correct, atMs } — the robot submitted, its total and the clock time
    phase: 'playing', // playing → won
    event: null,
    seq: 0,
  };
}

export const alreadyChecked = (state) => state.checks.some((check) => sameRobot(check.robot, state.robot));

/*
  Actions: { type: 'choose', part, option } · { type: 'check', atMs }  (atMs: clock time, for the history)
  Choosing an option the level doesn't have, checking a robot that was already checked, or any
  action after the win returns the same state.
*/
export function faceLabReducer(state, action) {
  if (state.phase === 'won') return state;
  const level = levelOf(state.levelId);
  switch (action.type) {
    case 'choose': {
      if (!level.parts[action.part]?.includes(action.option) || state.robot[action.part] === action.option) return state;
      return { ...state, robot: { ...state.robot, [action.part]: action.option } };
    }
    case 'check': {
      if (alreadyChecked(state)) return state;
      const answer = state.scanner.check(state.robot);
      const check = { robot: state.robot, correct: answer.correct, atMs: Math.max(0, Math.round(action.atMs ?? 0)) };
      const checks = [...state.checks, check];
      const won = answer.correct === state.partCount;
      const seq = state.seq + 1;
      return { ...state, checks, phase: won ? 'won' : 'playing', event: { type: won ? 'won' : 'check', index: checks.length - 1, seq }, seq };
    }
    default:
      return state;
  }
}
