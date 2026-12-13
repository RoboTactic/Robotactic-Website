/*
  Face Lab rules: plain data and a reducer, no browser APIs.
  A hidden target robot sits in the scanner. The player sets up their own robot, one option per
  part, and presses Check. On every level the scanner answers only how many parts are right
  ("2 of 3 correct"), never which ones. The chest emblem is never a part.

  The hidden robot exists only on the server (D12): it is generated, stored and compared inside
  PostgreSQL. This module never sees it. A check is sent as `submit` (the robot waits as
  `pending`) and recorded when the server's `answer` arrives. A round allows at most 60 checks
  (D12a). The game never marks options right or wrong and never suggests what to change; the
  player's own notes (notes.js) are theirs alone. After the win the player's winning robot is
  shown, which is the target. (The local scanner used by the simulations lives in
  scannerForTests.js, which the game never imports.)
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
      diamond: Object.freeze(['معيّنان', 'Diamonds']),
      square: Object.freeze(['مربّعان', 'Squares']),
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
      violet: Object.freeze(['بنفسجي', 'Violet']),
      rose: Object.freeze(['وردي', 'Pink']),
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
      bolt: Object.freeze(['برق', 'Bolt']),
      flag: Object.freeze(['علم', 'Flag']),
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
      square: Object.freeze(['مربّع', 'Square']),
      triangle: Object.freeze(['مثلّث', 'Triangle']),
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
      skis: Object.freeze(['زلّاجات', 'Skis']),
      jet: Object.freeze(['نفّاث', 'Jet']),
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
  // Master 5 parts × 6 options; Legend 5 × 7 (16,807 possible robots, Expert has 3,125).
  master: Object.freeze({
    feedback: 'count',
    parts: Object.freeze({
      eyes: Object.freeze(['happy', 'wow', 'love', 'what', 'blink', 'diamond']),
      led: Object.freeze(['lime', 'amber', 'sky', 'white', 'mint', 'violet']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil', 'loop', 'bolt']),
      ears: Object.freeze(['ring', 'dot', 'bar', 'cross', 'double', 'square']),
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover', 'mono', 'skis']),
    }),
  }),
  legend: Object.freeze({
    feedback: 'count',
    parts: Object.freeze({
      eyes: Object.freeze(['happy', 'wow', 'love', 'what', 'blink', 'diamond', 'square']),
      led: Object.freeze(['lime', 'amber', 'sky', 'white', 'mint', 'violet', 'rose']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil', 'loop', 'bolt', 'flag']),
      ears: Object.freeze(['ring', 'dot', 'bar', 'cross', 'double', 'square', 'triangle']),
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover', 'mono', 'skis', 'jet']),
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
  master: Object.freeze({ three: 9, two: 15 }),
  legend: Object.freeze({ three: 10, two: 18 }),
});
export const starTargets = (levelId) => { levelOf(levelId); return STAR_TARGETS[levelId]; };
export function starsForChecks(levelId, checks) {
  const { three, two } = starTargets(levelId);
  return checks <= three ? 3 : checks <= two ? 2 : 1;
}

export const MAX_CHECKS = 60;

const sameRobot = (a, b) => Object.keys(a).every((part) => a[part] === b[part]);

/* The API sends a robot as option indexes in part order. */
export const robotToIndexes = (levelId, robot) => Object.entries(levelOf(levelId).parts).map(([part, options]) => options.indexOf(robot[part]));

/* → the robot, or null when the indexes do not fit the level (never trusted blindly). */
export function indexesToRobot(levelId, indexes) {
  const parts = Object.entries(levelOf(levelId).parts);
  if (!Array.isArray(indexes) || indexes.length !== parts.length) return null;
  const robot = {};
  for (const [index, [part, options]] of parts.entries()) {
    const option = options[indexes[index]];
    if (!Number.isInteger(indexes[index]) || option === undefined) return null;
    robot[part] = option;
  }
  return robot;
}

const phaseFor = (checks, partCount) => (checks.at(-1)?.correct === partCount ? 'won' : checks.length >= MAX_CHECKS ? 'limit' : 'playing');

/*
  A round from the server: the start robot (or the robot the player had set up, on resume) and
  the checks made so far ({ robot, correct, atMs }).
*/
export function createFaceLabRound(levelId, { robot, checks = [] }) {
  const level = levelOf(levelId);
  const partCount = Object.keys(level.parts).length;
  return {
    levelId,
    feedback: level.feedback,
    partCount,
    robot: { ...robot },
    checks: checks.map((check) => ({ robot: { ...check.robot }, correct: check.correct, atMs: check.atMs ?? null })),
    phase: phaseFor(checks, partCount), // playing → won, or limit after 60 checks without the answer
    pending: null, // { number, robot } while a check is with the server
    event: null,
    seq: 0,
  };
}

export const alreadyChecked = (state) => state.checks.some((check) => sameRobot(check.robot, state.robot));

/*
  Actions: { type: 'choose', part, option } · { type: 'submit' } · { type: 'answer', number, correct, atMs }
  · { type: 'fail' } · { type: 'sync', checks }  (the server's history after a conflict)
  Nothing changes while a check is pending except its answer or failure; an option the level
  doesn't have, a robot already checked, or any action after the round ended returns the same state.
*/
export function faceLabReducer(state, action) {
  const level = levelOf(state.levelId);
  switch (action.type) {
    case 'choose': {
      if (state.phase !== 'playing' || state.pending) return state;
      if (!level.parts[action.part]?.includes(action.option) || state.robot[action.part] === action.option) return state;
      return { ...state, robot: { ...state.robot, [action.part]: action.option } };
    }
    case 'submit': {
      if (state.phase !== 'playing' || state.pending || alreadyChecked(state)) return state;
      return { ...state, pending: { number: state.checks.length + 1, robot: state.robot } };
    }
    case 'answer': {
      const { pending } = state;
      if (!pending || action.number !== pending.number || !Number.isInteger(action.correct)
        || action.correct < 0 || action.correct > state.partCount) return state;
      const check = { robot: pending.robot, correct: action.correct, atMs: Math.max(0, Math.round(action.atMs ?? 0)) };
      const checks = [...state.checks, check];
      const phase = phaseFor(checks, state.partCount);
      const seq = state.seq + 1;
      return { ...state, checks, phase, pending: null, event: { type: phase === 'won' ? 'won' : 'check', index: checks.length - 1, seq }, seq };
    }
    case 'fail':
      return state.pending ? { ...state, pending: null } : state;
    case 'sync': {
      const checks = action.checks.map((check, index) => ({ ...check, atMs: check.atMs ?? state.checks[index]?.atMs ?? null }));
      return { ...state, checks, phase: phaseFor(checks, state.partCount), pending: null };
    }
    default:
      return state;
  }
}
