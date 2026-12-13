import { shuffle } from '../../services/rng.js';

/*
  Robo Factory rules: plain data and a reducer, no browser APIs (timing is passed in by the screen).
  Robots ride a belt past four stations (machines). Each robot carries its own order from the start.

  Four live machines (A1): all four machines and their buttons are always on screen. A button fits
  that machine's part on whichever robot is under that machine right now; with no robot under it
  nothing is fitted (the screen says so; no other penalty). A part can be changed while the robot is
  under that machine; once the robot moves on, the part is final (Trainee's Back can bring the robot
  back under the machine, which makes the part changeable again).

  Two-press parts (A1): an order may ask for a two-colour (mixed) shell or two different eyes. The
  order lists both values in press order: the first press sets the first value (the right half, or
  the right eye, as seen on screen), the second press the second value, while the robot is under
  that machine. A third press changes nothing and tells the player to use Clear; Clear (shell and
  face machines) takes that part off the robot under the machine. A single-value order works as
  before: a press swaps the part. Which levels have two-value orders: see FACTORY_LEVELS (mixed).

  The belt moves in steps. One step = every robot on the belt moves on one station. On timed levels
  the screen sends 'advance' when a step's time is up; there is no Move Now and no Back (D3).
  Trainee has no clock: the player presses Next or Back, or the belt moves on by itself a short wait
  after the right part is fitted (TRAINEE_AUTO_MOVE_MS). Every robot leaves each station at most
  once per move: see factoryReducer's 'advance' and 'back'.

  One robot at a time (A1, Settings): the belt carries a single robot (Expert's spacing becomes one
  on the belt). The screen reads the setting when a shift starts, so a change applies from the next
  shift. It never changes the stars or the score; Classic results say it was on (D4).
*/

export const FACTORY_STATIONS = Object.freeze(['chassis', 'shell', 'antenna', 'face']);

export const FACTORY_PARTS = Object.freeze({
  chassis: Object.freeze({
    name: Object.freeze(['الهيكل', 'Chassis']),
    options: Object.freeze({
      wheels: Object.freeze(['عجلات', 'Wheels']),
      tracks: Object.freeze(['جنازير', 'Tracks']),
      legs: Object.freeze(['أرجل', 'Legs']),
      hover: Object.freeze(['وسادة هوائية', 'Hover pad']),
    }),
  }),
  shell: Object.freeze({
    name: Object.freeze(['الطلاء', 'Shell']),
    options: Object.freeze({
      green: Object.freeze(['أخضر', 'Green']),
      lime: Object.freeze(['ليموني', 'Lime']),
      navy: Object.freeze(['كحلي', 'Navy']),
      silver: Object.freeze(['فضي', 'Silver']),
    }),
  }),
  antenna: Object.freeze({
    name: Object.freeze(['الهوائي', 'Antenna']),
    options: Object.freeze({
      ball: Object.freeze(['كرة', 'Ball']),
      dish: Object.freeze(['طبق', 'Dish']),
      twin: Object.freeze(['مزدوج', 'Twin']),
      coil: Object.freeze(['نابض', 'Spring']),
    }),
  }),
  face: Object.freeze({
    name: Object.freeze(['الوجه', 'Face']),
    options: Object.freeze({
      happy: Object.freeze(['مبتسم', 'Smiling']),
      wow: Object.freeze(['مندهش', 'Surprised']),
      love: Object.freeze(['محب', 'Hearts']),
      what: Object.freeze(['متسائل', 'Puzzled']),
    }),
  }),
});

/*
  Levels (approved starting values; the counts for stars are explained in DESIGN.md):
    robots       robots per shift
    belt         'manual' (Trainee: the player moves the belt) or 'auto'
    stepMs       time at each station on auto belts: [first, last] (Expert speeds up). Expert was
                 approved at 1.6 → 1.2 s; with two robots on its belt that left regular players no
                 chance, so the product owner approved 2.0 → 1.6 s.
    spacing      steps between robots: 4 = one robot on the belt at a time, 2 = two robots
                 (the One robot at a time setting makes it 4 on every level: spacingFor)
    trays        the options on each station's tray (3 on Trainee, 3–4 on Engineer, 4 on Expert)
    wrongLimit   wrong robots that end the shift (null = no limit)
    stars        right robots needed for 1★ (pass), 2★ and 3★. Expert: 8 / 9 / 10 (D2, replacing the
                 earlier 7 / 9 / 10)
    mixed        how many robots in a shift order a two-colour shell and how many two different eyes
                 (two-press parts). The first two robots of every shift are always plain, and a robot
                 never needs both, so every shift of a level has the same number:
                   Trainee  1 + 1 of 6: learnt without a clock, with Next and Back;
                   Engineer 2 + 2 of 8: the same parts against the clock, one robot on the belt;
                   Expert   none: its challenge is two robots at once on the fastest belt. A second
                            press there takes time from the other robot's decision; with 1 + 1 a
                            regular simulated player fails 63% of shifts (2 + 2: 98%), against 15%
                            without (rules.test.js, DESIGN.md "Balance").
*/
export const FACTORY_LEVELS = Object.freeze({
  trainee: Object.freeze({
    robots: 6, belt: 'manual', stepMs: null, spacing: 4, wrongLimit: null,
    stars: Object.freeze({ one: 4, two: 5, three: 6 }),
    mixed: Object.freeze({ shell: 1, face: 1 }),
    trays: Object.freeze({
      chassis: Object.freeze(['wheels', 'tracks', 'legs']),
      shell: Object.freeze(['green', 'lime', 'navy']),
      antenna: Object.freeze(['ball', 'dish', 'twin']),
      face: Object.freeze(['happy', 'wow', 'love']),
    }),
  }),
  engineer: Object.freeze({
    robots: 8, belt: 'auto', stepMs: Object.freeze([2200, 2200]), spacing: 4, wrongLimit: 3,
    stars: Object.freeze({ one: 6, two: 7, three: 8 }),
    mixed: Object.freeze({ shell: 2, face: 2 }),
    trays: Object.freeze({
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover']),
      shell: Object.freeze(['green', 'lime', 'navy']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil']),
      face: Object.freeze(['happy', 'wow', 'love']),
    }),
  }),
  expert: Object.freeze({
    robots: 10, belt: 'auto', stepMs: Object.freeze([2000, 1600]), spacing: 2, wrongLimit: 3,
    stars: Object.freeze({ one: 8, two: 9, three: 10 }),
    mixed: Object.freeze({ shell: 0, face: 0 }),
    trays: Object.freeze({
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover']),
      shell: Object.freeze(['green', 'lime', 'navy', 'silver']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil']),
      face: Object.freeze(['happy', 'wow', 'love', 'what']),
    }),
  }),
  // Master and Legend: every part on the trays, more robots, a faster belt, two-press parts
  // (two-colour shells, two different eyes). Tuned with the fairness simulation in rules.test.js.
  master: Object.freeze({
    robots: 12, belt: 'auto', stepMs: Object.freeze([1800, 1400]), spacing: 2, wrongLimit: 3,
    stars: Object.freeze({ one: 10, two: 11, three: 12 }),
    mixed: Object.freeze({ shell: 1, face: 1 }),
    trays: Object.freeze({
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover']),
      shell: Object.freeze(['green', 'lime', 'navy', 'silver']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil']),
      face: Object.freeze(['happy', 'wow', 'love', 'what']),
    }),
  }),
  legend: Object.freeze({
    robots: 14, belt: 'auto', stepMs: Object.freeze([1600, 1200]), spacing: 2, wrongLimit: 3,
    stars: Object.freeze({ one: 11, two: 12, three: 13 }), // 3★ allows one wrong robot (fairness simulation)
    mixed: Object.freeze({ shell: 2, face: 2 }),
    trays: Object.freeze({
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover']),
      shell: Object.freeze(['green', 'lime', 'navy', 'silver']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil']),
      face: Object.freeze(['happy', 'wow', 'love', 'what']),
    }),
  }),
});

export const SCORING = Object.freeze({ robot: 100, earlyBonus: 50, streakFrom: 3, streakMultiplier: 1.5 });
export const SLOW_BELT_FACTOR = 2; // the "slower belt" setting halves belt speed (doubles each step's time)
/* Trainee: the right part moves the belt on by itself after this wait (the screen times it). */
export const TRAINEE_AUTO_MOVE_MS = 900;
/* Trainee: the robot's slide to its next station. Next or Back pressed during the slide is ignored,
   so a press meant for the move that just happened never moves the robot a second time. */
export const TRAINEE_MOVE_MS = 450;
/* The machines with two-press parts (A1): a two-colour shell and two different eyes, each with Clear. */
export const TWO_PRESS_STATIONS = Object.freeze(['shell', 'face']);

export const levelOf = (levelId) => {
  const level = FACTORY_LEVELS[levelId];
  if (!level) throw new RangeError(`Unknown Robo Factory level: ${levelId}`);
  return level;
};

/* The belt controls a level shows (D3): Trainee has Next and Back; the moving belts of Engineer
   and Expert have neither (no Move Now, no Back) and a Start shift button instead. */
export const beltControls = (levelId) => (levelOf(levelId).belt === 'manual'
  ? Object.freeze({ next: true, back: true, start: false })
  : Object.freeze({ next: false, back: false, start: true }));

/* Steps between robots: the level's own, or one robot on the belt at a time with the setting on. */
export const spacingFor = (levelId, { oneRobot = false } = {}) => {
  const { spacing } = levelOf(levelId);
  return oneRobot ? Math.max(spacing, FACTORY_STATIONS.length) : spacing;
};

/* Steps in a full shift: the last robot enters at (robots - 1) × spacing and needs 4 more to ship. */
export const totalSteps = (levelId, options = {}) => (levelOf(levelId).robots - 1) * spacingFor(levelId, options) + FACTORY_STATIONS.length;

/* Time at a station for a given step (ms). Expert speeds up evenly from its first to its last value. */
export function stepDuration(levelId, step, slowBelt = false, options = {}) {
  const level = levelOf(levelId);
  if (level.belt !== 'auto') return null;
  const [first, last] = level.stepMs;
  const steps = totalSteps(levelId, options);
  const t = steps > 1 ? Math.min(1, Math.max(0, step / (steps - 1))) : 0;
  return Math.round((first + (last - first) * t) * (slowBelt ? SLOW_BELT_FACTOR : 1));
}

export function starsFor(levelId, right) {
  const { stars } = levelOf(levelId);
  if (right >= stars.three) return 3;
  if (right >= stars.two) return 2;
  if (right >= stars.one) return 1;
  return 0;
}

/* A part's values: [] (nothing), [value] or, for a two-press part, [first, second] (press order). */
export const partValues = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);
/* An order value with two presses (a two-colour shell or two different eyes). */
export const isTwoValue = (value) => Array.isArray(value);
const sameOrder = (a, b) => FACTORY_STATIONS.every((station) => String(a[station]) === String(b[station]));

function randomOrder(level, rng) {
  return Object.fromEntries(FACTORY_STATIONS.map((station) => [station, level.trays[station][Math.floor(rng() * level.trays[station].length)]]));
}
/* Two different values from a tray, in press order. */
function twoValues(level, station, first, rng) {
  const second = shuffle(level.trays[station].filter((option) => option !== first), rng)[0];
  return Object.freeze([first, second]);
}

/*
  revealed: true is a round whose orders stay on the server (C80): `orders` holds only the orders
  revealed so far (from robot 0 on), every later robot has `order: null` until revealOrders() adds
  it, and no randomness is used on the device. The server reveals an order before its robot can be
  seen (on the belt, or among the orders coming next), so the reducer never meets a null order.
*/
export function createFactoryGame(levelId, rng, { orders, oneRobot = false, revealed = false } = {}) {
  const level = levelOf(levelId);
  if (revealed) {
    if (!Array.isArray(orders) || orders.length > level.robots) throw new RangeError('Revealed Robo Factory orders must be a list no longer than the shift');
    return newShift(levelId, level, Array.from({ length: level.robots }, (_, index) => orders[index] ?? null), oneRobot);
  }
  // Which robots order a two-colour shell and which two different eyes: never the first two, never both.
  const eligible = shuffle(Array.from({ length: Math.max(0, level.robots - 2) }, (_, i) => i + 2), rng);
  const mixedShell = new Set(eligible.slice(0, level.mixed.shell));
  const mixedFace = new Set(eligible.slice(level.mixed.shell, level.mixed.shell + level.mixed.face));
  // Orders: random, but never the same robot twice in a row, so each new order reads as new.
  const list = orders ? [...orders] : [];
  while (list.length < level.robots) {
    const index = list.length;
    let order = randomOrder(level, rng);
    if (mixedShell.has(index)) order.shell = twoValues(level, 'shell', order.shell, rng);
    if (mixedFace.has(index)) order.face = twoValues(level, 'face', order.face, rng);
    const previous = list.at(-1);
    if (previous && sameOrder(previous, order)) {
      order = isTwoValue(order.face)
        ? { ...order, chassis: shuffle(level.trays.chassis.filter((c) => c !== order.chassis), rng)[0] }
        : { ...order, face: shuffle(level.trays.face.filter((f) => f !== order.face), rng)[0] };
    }
    list.push(Object.freeze(order));
  }
  return newShift(levelId, level, list, oneRobot);
}

function newShift(levelId, level, list, oneRobot) {
  const robots = list.map((order, index) => ({ id: index, order, fitted: {}, early: {}, pos: index === 0 ? 0 : null, shipped: false, correct: null }));
  return {
    levelId,
    belt: level.belt,
    oneRobot: Boolean(oneRobot), // One robot at a time, fixed for the whole shift
    spacing: spacingFor(levelId, { oneRobot }),
    robots,
    step: 0,
    score: 0,
    right: 0,
    wrong: 0,
    streak: 0,
    bestStreak: 0,
    phase: 'playing', // playing → won | failed (finished without passing) | lost (wrong-robot limit)
    event: null,
    seq: 0,
    autoMove: null, // Trainee: { step, seq } while the right part is fitted and the belt will move on by itself
    movedAt: null, // when the belt last moved (the `at` of that 'advance' or 'back'), for ignoring presses during the slide
  };
}

/* Adds orders the server has just revealed ({ robotId: order }) to a server-held round; known orders never change. */
export function revealOrders(state, orders) {
  return { ...state, robots: state.robots.map((robot) => (robot.order === null && orders[robot.id] ? { ...robot, order: Object.freeze({ ...orders[robot.id] }) } : robot)) };
}

/*
  The robots whose orders the screen shows now: every robot on the belt, then the orders coming
  next (three, or four while the belt is empty: the first waiting robot is shown as the current
  order). This is the order ticket's own rule, and the most a server-held round reveals.
*/
export function visibleRobotIds(state) {
  const belt = robotsOnBelt(state);
  const waiting = upcoming(state);
  return [...belt, ...waiting.slice(0, belt.length ? 3 : 4)].map((robot) => robot.id);
}

/* The robot under a machine right now, if any (robots are always at least two stations apart). */
export const robotAt = (state, station) => {
  const index = FACTORY_STATIONS.indexOf(station);
  return state.robots.find((robot) => robot.pos === index) ?? null;
};
export const robotsOnBelt = (state) => state.robots.filter((robot) => robot.pos !== null && !robot.shipped);
export const upcoming = (state) => state.robots.filter((robot) => robot.pos === null && !robot.shipped);
/* The part on the robot is exactly what the order asks for (both values, in press order, for two-press parts). */
export function partMatches(robot, station) {
  const want = partValues(robot.order[station]);
  const got = partValues(robot.fitted[station]);
  return want.length === got.length && want.every((value, i) => value === got[i]);
}
export const isCorrect = (robot) => FACTORY_STATIONS.every((station) => partMatches(robot, station));

/*
  What an order card shows for one part of a robot on the belt:
    'now'     the robot is at this station and nothing is fitted yet
    'half'    a two-press part: the first value is fitted and right; the second is still to press
    'ok'      the right part is fitted (at the station or already past it)
    'swap'    a different part is fitted and the robot is still here, so it can be swapped (or,
              for a two-press part, cleared)
    'wrong'   the robot left this station with a different (or half-fitted) part
    'missed'  the robot left this station with nothing fitted
    'todo'    the robot hasn't reached this station yet
*/
export function partStatus(robot, station) {
  const index = FACTORY_STATIONS.indexOf(station);
  const got = partValues(robot.fitted[station]);
  const passed = robot.shipped || (robot.pos !== null && index < robot.pos);
  if (got.length) {
    if (partMatches(robot, station)) return 'ok';
    if (passed) return 'wrong';
    const want = partValues(robot.order[station]);
    return got.length < want.length && got.every((value, i) => value === want[i]) ? 'half' : 'swap';
  }
  if (passed) return 'missed';
  return robot.pos === index ? 'now' : 'todo';
}

function ship(state, robot) {
  const level = levelOf(state.levelId);
  const correct = isCorrect(robot);
  let { score, right, wrong, streak, bestStreak } = state;
  let points = 0;
  if (correct) {
    streak += 1;
    bestStreak = Math.max(bestStreak, streak);
    right += 1;
    const bonus = level.belt === 'auto'
      ? FACTORY_STATIONS.reduce((sum, station) => sum + (1 - (robot.early[station] ?? 1)), 0) / FACTORY_STATIONS.length * SCORING.earlyBonus
      : 0;
    points = Math.round((SCORING.robot + bonus) * (streak >= SCORING.streakFrom ? SCORING.streakMultiplier : 1));
    score += points;
  } else {
    wrong += 1;
    streak = 0;
  }
  return { robot: { ...robot, pos: null, shipped: true, correct }, totals: { score, right, wrong, streak, bestStreak }, points };
}

const sliding = (state, action) => state.movedAt !== null && action.at - state.movedAt < TRAINEE_MOVE_MS;

/*
  Actions:
    { type: 'fit', station, option, progress }  a machine's button: fit (or swap) a part on the robot
        under that machine. For a two-press part the first press sets the first value, the second
        the second; a third changes nothing ('full': the screen says to use Clear).
        progress: how far through the station's time (0–1), for the early bonus on timed levels.
    { type: 'clear', station }                  Clear on the shell or face machine: take that part
        off the robot under it, so both presses can start again.
    { type: 'advance', from, by, at }           the belt moves on one station: time up (timed levels),
        or on Trainee Next (by: 'next') or the wait after the right part (by: 'auto'). Next on a
        timed belt is ignored (D3: no Move Now while belts move).
        from: the step the move was meant for. A second move for the same step (Next and the
          automatic move landing together, or a press from a screen that hadn't redrawn yet) is
          ignored, so a robot never leaves two stations for one move.
        at: when it happened (ms). Next within TRAINEE_MOVE_MS of the last move is ignored: the
          robot is still sliding to its station.
    { type: 'back', from, at }                  Trainee only (D3): the belt moves back one station,
        so the robot returns under the previous machine and its part there can be changed again.
        Not possible while a robot is under the first machine ('noBack'); ignored on timed belts,
        for a step the belt has already left, and during the slide.
  A fit or Clear with no robot under the machine, a third press, an option not on that tray, or
  anything after the shift ends changes nothing but the event (so the screen can say why); it
  leaves a pending automatic move as it is. A right part on Trainee starts a new automatic move;
  a wrong or half-fitted part, Clear and Back cancel it (the belt waits).
*/
export function factoryReducer(state, action) {
  if (state.phase !== 'playing') return state;
  const level = levelOf(state.levelId);
  const seq = state.seq + 1;
  switch (action.type) {
    case 'fit': {
      const { station, option } = action;
      if (!FACTORY_STATIONS.includes(station) || !level.trays[station].includes(option)) return state;
      const robot = robotAt(state, station);
      if (!robot) return { ...state, event: { type: 'empty', station, seq }, seq };
      const two = isTwoValue(robot.order[station]);
      const before = partValues(robot.fitted[station]);
      if (two && before.length >= 2) return { ...state, event: { type: 'full', robotId: robot.id, station, option, seq }, seq };
      const progress = Math.min(1, Math.max(0, Number(action.progress) || 0));
      const value = two ? Object.freeze([...before, option]) : option;
      const updated = { ...robot, fitted: { ...robot.fitted, [station]: value }, early: { ...robot.early, [station]: progress } };
      const robots = state.robots.map((item) => (item.id === robot.id ? updated : item));
      const swapped = !two && before.length > 0 && before[0] !== option;
      const matches = partMatches(updated, station);
      const status = partStatus(updated, station);
      const autoMove = level.belt === 'manual' && matches ? { step: state.step, seq } : null;
      return {
        ...state, robots, autoMove, seq,
        event: { type: 'fit', robotId: robot.id, station, option, matches, swapped, two, press: two ? value.length : 1, half: status === 'half', seq },
      };
    }
    case 'clear': {
      const { station } = action;
      if (!TWO_PRESS_STATIONS.includes(station)) return state;
      const robot = robotAt(state, station);
      if (!robot) return { ...state, event: { type: 'empty', station, clear: true, seq }, seq };
      if (!partValues(robot.fitted[station]).length) return { ...state, event: { type: 'clear', robotId: robot.id, station, cleared: false, seq }, seq };
      const { [station]: _fitted, ...fitted } = robot.fitted;
      const { [station]: _early, ...early } = robot.early;
      const robots = state.robots.map((item) => (item.id === robot.id ? { ...item, fitted, early } : item));
      return { ...state, robots, autoMove: null, event: { type: 'clear', robotId: robot.id, station, cleared: true, seq }, seq };
    }
    case 'advance': {
      if (action.by === 'next' && level.belt !== 'manual') return state;
      if (action.from !== undefined && action.from !== state.step) return state;
      if (action.by === 'next' && sliding(state, action)) return state;
      let totals = { score: state.score, right: state.right, wrong: state.wrong, streak: state.streak, bestStreak: state.bestStreak };
      const shipped = [];
      let robots = state.robots.map((robot) => {
        if (robot.pos === null || robot.shipped) return robot;
        if (robot.pos === FACTORY_STATIONS.length - 1) {
          const result = ship({ ...state, ...totals }, robot);
          totals = result.totals;
          shipped.push({ robotId: robot.id, correct: result.robot.correct, points: result.points });
          return result.robot;
        }
        return { ...robot, pos: robot.pos + 1 };
      });
      const step = state.step + 1;
      // A new robot enters the first station every `spacing` steps.
      const spacing = state.spacing ?? level.spacing;
      if (step % spacing === 0) {
        const nextIndex = step / spacing;
        if (nextIndex < robots.length) robots = robots.map((robot) => (robot.id === nextIndex ? { ...robot, pos: 0 } : robot));
      }
      const done = robots.every((robot) => robot.shipped);
      let phase = 'playing';
      if (level.wrongLimit !== null && totals.wrong >= level.wrongLimit) phase = 'lost';
      else if (done) phase = starsFor(state.levelId, totals.right) > 0 ? 'won' : 'failed';
      return { ...state, ...totals, robots, step, phase, autoMove: null, movedAt: action.at ?? null, event: { type: 'advance', by: action.by ?? null, shipped, seq }, seq };
    }
    case 'back': {
      if (level.belt !== 'manual') return state;
      if (action.from !== undefined && action.from !== state.step) return state;
      if (sliding(state, action)) return state;
      // A robot under the first machine can't go back into the hatch; a robot that has shipped never
      // comes back (when one ships, the next one is under the first machine at that moment).
      const onBelt = robotsOnBelt(state);
      if (!onBelt.length || onBelt.some((robot) => robot.pos === 0)) return { ...state, event: { type: 'noBack', seq }, seq };
      const robots = state.robots.map((robot) => (robot.pos !== null && !robot.shipped ? { ...robot, pos: robot.pos - 1 } : robot));
      return { ...state, robots, step: state.step - 1, autoMove: null, movedAt: action.at ?? null, event: { type: 'back', seq }, seq };
    }
    default:
      return state;
  }
}

/*
  What the results show for a finished shift. Stars, score and the personal best come from the
  right and wrong robots only, so they are the same with One robot at a time on or off (D4); the
  notes only say which aids were on: the slower belt (timed levels) and One robot at a time
  (Classic results, whenever it was on for the shift).
*/
export function shiftResult(state, { slowBelt = false } = {}) {
  const level = levelOf(state.levelId);
  const stars = state.phase === 'lost' ? 0 : starsFor(state.levelId, state.right);
  return {
    stars, phase: state.phase, score: state.score, right: state.right, total: level.robots,
    accuracy: Math.round((state.right / level.robots) * 100), bestStreak: state.bestStreak,
    slowBelt: level.belt === 'auto' && Boolean(slowBelt), oneRobot: Boolean(state.oneRobot),
  };
}
