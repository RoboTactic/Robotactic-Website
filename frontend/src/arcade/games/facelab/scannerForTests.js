import { shuffle } from '../../services/rng.js';
import { createFaceLabRound, faceLabReducer, levelOf } from './rules.js';

/*
  TEST AND SIMULATION ONLY — never imported by the game, so it is not in the bundle.
  A local stand-in for the server scanner (migration 013 does the real work in PostgreSQL), used
  by the rules tests and the fairness simulations. Its only answer is the total: { correct }.
*/
export function scoreRobot(target, robot) {
  const parts = Object.fromEntries(Object.keys(target).map((part) => [part, robot[part] === target[part]]));
  return { correct: Object.values(parts).filter(Boolean).length, parts };
}

export function createScanner(target) {
  const secret = { ...target };
  return Object.freeze({
    check(robot) {
      return { correct: scoreRobot(secret, robot).correct };
    },
  });
}

const sameRobot = (a, b) => Object.keys(a).every((part) => a[part] === b[part]);
const randomRobot = (level, rng) => Object.fromEntries(Object.entries(level.parts).map(([part, options]) => [part, options[Math.floor(rng() * options.length)]]));

/* A round plus its local scanner, like the server's: the start robot never equals the target. */
export function createLocalRound(levelId, rng, fixed = {}) {
  const level = levelOf(levelId);
  const target = fixed.target ?? randomRobot(level, rng);
  let robot = fixed.robot ?? randomRobot(level, rng);
  if (sameRobot(robot, target)) {
    const [part, options] = Object.entries(level.parts)[0];
    robot = { ...robot, [part]: shuffle(options.filter((option) => option !== target[part]), rng)[0] };
  }
  return { state: createFaceLabRound(levelId, { robot }), scanner: createScanner(target) };
}

/* submit + the scanner's answer, as the game does with the server. */
export function checkLocally(state, scanner, atMs = 0) {
  const submitted = faceLabReducer(state, { type: 'submit' });
  if (submitted === state) return state;
  return faceLabReducer(submitted, { type: 'answer', number: submitted.pending.number, correct: scanner.check(submitted.pending.robot).correct, atMs });
}
