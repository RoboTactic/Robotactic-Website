import { shuffle } from '../../services/rng.js';

/*
  Robo Factory rules: plain data and a reducer, no browser APIs (timing is passed in by the screen).
  Robots ride a belt past four stations. Each robot carries its own order from the start. When a
  robot is at a station, the player fits a part from that station's tray; it can be swapped while
  the robot is still there. At the end of the belt the robot ships and is checked against its order.

  The belt moves in steps. One step = every robot on the belt moves on one station. On timed levels
  the screen sends 'advance' when a step's time is up. Trainee has no clock: the player presses
  Next, or the belt moves by itself a short wait after the right part is fitted (TRAINEE_AUTO_MOVE_MS).
  Every robot leaves each station at most once: see factoryReducer's 'advance'.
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
    trays        the options on each station's tray (3 on Trainee, 3–4 on Engineer, 4 on Expert)
    wrongLimit   wrong robots that end the shift (null = no limit)
    stars        right robots needed for 1★ (pass), 2★ and 3★
*/
export const FACTORY_LEVELS = Object.freeze({
  trainee: Object.freeze({
    robots: 6, belt: 'manual', stepMs: null, spacing: 4, wrongLimit: null,
    stars: Object.freeze({ one: 4, two: 5, three: 6 }),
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
    trays: Object.freeze({
      chassis: Object.freeze(['wheels', 'tracks', 'legs', 'hover']),
      shell: Object.freeze(['green', 'lime', 'navy']),
      antenna: Object.freeze(['ball', 'dish', 'twin', 'coil']),
      face: Object.freeze(['happy', 'wow', 'love']),
    }),
  }),
  expert: Object.freeze({
    robots: 10, belt: 'auto', stepMs: Object.freeze([2000, 1600]), spacing: 2, wrongLimit: 3,
    stars: Object.freeze({ one: 7, two: 9, three: 10 }),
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
/* Trainee: the robot's slide to its next station. Next pressed during the slide is ignored, so a
   press meant for the move that just happened never moves the robot a second time. */
export const TRAINEE_MOVE_MS = 450;

export const levelOf = (levelId) => {
  const level = FACTORY_LEVELS[levelId];
  if (!level) throw new RangeError(`Unknown Robo Factory level: ${levelId}`);
  return level;
};

/* Steps in a full shift: the last robot enters at (robots - 1) × spacing and needs 4 more to ship. */
export const totalSteps = (levelId) => { const level = levelOf(levelId); return (level.robots - 1) * level.spacing + FACTORY_STATIONS.length; };

/* Time at a station for a given step (ms). Expert speeds up evenly from its first to its last value. */
export function stepDuration(levelId, step, slowBelt = false) {
  const level = levelOf(levelId);
  if (level.belt !== 'auto') return null;
  const [first, last] = level.stepMs;
  const steps = totalSteps(levelId);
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

function randomOrder(level, rng) {
  return Object.fromEntries(FACTORY_STATIONS.map((station) => [station, level.trays[station][Math.floor(rng() * level.trays[station].length)]]));
}

export function createFactoryGame(levelId, rng, { orders } = {}) {
  const level = levelOf(levelId);
  // Orders: random, but never the same robot twice in a row, so each new order reads as new.
  const list = orders ?? [];
  while (list.length < level.robots) {
    let order = randomOrder(level, rng);
    const previous = list.at(-1);
    if (previous && FACTORY_STATIONS.every((s) => previous[s] === order[s])) {
      order = { ...order, face: shuffle(level.trays.face.filter((f) => f !== order.face), rng)[0] };
    }
    list.push(order);
  }
  const robots = list.map((order, index) => ({ id: index, order, fitted: {}, early: {}, pos: index === 0 ? 0 : null, shipped: false, correct: null }));
  return {
    levelId,
    belt: level.belt,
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
    movedAt: null, // when the belt last moved (the `at` of that 'advance'), for ignoring Next during the slide
  };
}

/* The robot at a station right now, if any (robots are always at least two stations apart). */
export const robotAt = (state, station) => {
  const index = FACTORY_STATIONS.indexOf(station);
  return state.robots.find((robot) => robot.pos === index) ?? null;
};
export const robotsOnBelt = (state) => state.robots.filter((robot) => robot.pos !== null && !robot.shipped);
export const upcoming = (state) => state.robots.filter((robot) => robot.pos === null && !robot.shipped);
export const isCorrect = (robot) => FACTORY_STATIONS.every((station) => robot.fitted[station] === robot.order[station]);

/*
  What an order card shows for one part of a robot on the belt:
    'now'     the robot is at this station and nothing is fitted yet
    'ok'      the right part is fitted (at the station or already past it)
    'swap'    a different part is fitted and the robot is still here, so it can be swapped
    'wrong'   the robot left this station with a different part
    'missed'  the robot left this station with nothing fitted
    'todo'    the robot hasn't reached this station yet
*/
export function partStatus(robot, station) {
  const index = FACTORY_STATIONS.indexOf(station);
  const fitted = robot.fitted[station];
  const passed = robot.shipped || (robot.pos !== null && index < robot.pos);
  if (fitted) return fitted === robot.order[station] ? 'ok' : passed ? 'wrong' : 'swap';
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

/*
  Actions:
    { type: 'fit', station, option, progress }  fit (or swap) a part on the robot at that station.
        progress: how far through the station's time (0–1), for the early bonus on timed levels.
    { type: 'advance', from, by, at }           the belt moves on one station: time up (timed levels),
        or on Trainee Next (by: 'next') or the wait after the right part (by: 'auto').
        from: the step the move was meant for. A second move for the same step (Next and the
          automatic move landing together, or a press from a screen that hadn't redrawn yet) is
          ignored, so a robot never leaves two stations for one move.
        at: when it happened (ms). Next within TRAINEE_MOVE_MS of the last move is ignored: the
          robot is still sliding to its station.
  A fit with no robot at the station, an option not on that tray, or anything after the shift ends
  changes nothing but the event (so the screen can say "no robot here"); it leaves a pending
  automatic move as it is. A right part on Trainee starts a new automatic move; a wrong part
  cancels it (the belt waits so the part can be swapped).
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
      const progress = Math.min(1, Math.max(0, Number(action.progress) || 0));
      const fitted = { ...robot.fitted, [station]: option };
      const early = { ...robot.early, [station]: progress };
      const robots = state.robots.map((item) => (item.id === robot.id ? { ...item, fitted, early } : item));
      const swapped = Boolean(robot.fitted[station]) && robot.fitted[station] !== option;
      const matches = option === robot.order[station];
      const autoMove = level.belt === 'manual' && matches ? { step: state.step, seq } : null;
      return { ...state, robots, autoMove, event: { type: 'fit', robotId: robot.id, station, option, matches, swapped, seq }, seq };
    }
    case 'advance': {
      if (action.from !== undefined && action.from !== state.step) return state;
      if (action.by === 'next' && state.movedAt !== null && action.at - state.movedAt < TRAINEE_MOVE_MS) return state;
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
      if (step % level.spacing === 0) {
        const nextIndex = step / level.spacing;
        if (nextIndex < robots.length) robots = robots.map((robot) => (robot.id === nextIndex ? { ...robot, pos: 0 } : robot));
      }
      const done = robots.every((robot) => robot.shipped);
      let phase = 'playing';
      if (level.wrongLimit !== null && totals.wrong >= level.wrongLimit) phase = 'lost';
      else if (done) phase = starsFor(state.levelId, totals.right) > 0 ? 'won' : 'failed';
      return { ...state, ...totals, robots, step, phase, autoMove: null, movedAt: action.at ?? null, event: { type: 'advance', by: action.by ?? null, shipped, seq }, seq };
    }
    default:
      return state;
  }
}
