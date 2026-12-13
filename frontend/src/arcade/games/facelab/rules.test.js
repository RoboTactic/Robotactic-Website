import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../../services/rng.js';
import {
  FACELAB_LEVELS, FACELAB_PARTS, MAX_CHECKS, alreadyChecked, createFaceLabRound, faceLabReducer, indexesToRobot, partIdsOf,
  robotToIndexes, starTargets, starsForChecks,
} from './rules.js';
import { checkLocally, createLocalRound, createScanner, scoreRobot } from './scannerForTests.js';
import { cycleNote, noteOf, sanitizeNotes } from './notes.js';

const LEVEL_IDS = ['trainee', 'engineer', 'expert', 'master', 'legend'];
/* Tests play against the local stand-in scanner (scannerForTests.js); the game itself asks the server. */
const createFaceLabGame = (levelId, rng, fixed = {}) => { const { state, scanner } = createLocalRound(levelId, rng, fixed); return { ...state, scanner }; };
function check(state, atMs) {
  const { scanner, ...plain } = state;
  const next = checkLocally(plain, scanner, atMs);
  return next === plain ? state : { ...next, scanner };
}
const setRobot = (state, robot) => Object.entries(robot).reduce((s, [part, option]) => faceLabReducer(s, { type: 'choose', part, option }), state);
const checkRobot = (state, robot, atMs = 0) => check(setRobot(state, robot), atMs);
const game = (levelId, target, robot) => createFaceLabGame(levelId, createRng(1), { target, robot });
const cartesian = (parts) => Object.entries(parts).reduce((acc, [part, options]) => acc.flatMap((robot) => options.map((option) => ({ ...robot, [part]: option }))), [{}]);
const key = (robot) => Object.values(robot).join('|');
const randomRobot = (levelId, rng) => Object.fromEntries(Object.entries(FACELAB_LEVELS[levelId].parts).map(([part, options]) => [part, options[Math.floor(rng() * options.length)]]));
const withoutScanner = ({ scanner, ...rest }) => rest; // eslint-disable-line no-unused-vars

test('levels: 3 × 3, 4 × 4 and 5 × 5, all count-only; every part and option has a name; no emblem part', () => {
  for (const [levelId, size, feedback] of [['trainee', 3, 'count'], ['engineer', 4, 'count'], ['expert', 5, 'count']]) {
    const level = FACELAB_LEVELS[levelId];
    assert.equal(level.feedback, feedback);
    assert.equal(Object.keys(level.parts).length, size);
    for (const [part, options] of Object.entries(level.parts)) {
      assert.equal(options.length, size, `${levelId}.${part}`);
      assert.equal(new Set(options).size, size);
      for (const option of options) assert.ok(FACELAB_PARTS[part].options[option], `${part}.${option} has a name`);
    }
  }
  assert.deepEqual(partIdsOf('expert'), ['eyes', 'led', 'antenna', 'ears', 'chassis']);
  assert.ok(!Object.keys(FACELAB_PARTS).some((part) => /emblem|chest|body|accent/.test(part)), 'the chest emblem is never a part');
});

test('the hidden robot is never in the browser: the game module has no scanner or target generation (D12)', () => {
  const source = readFileSync(new URL('./rules.js', import.meta.url), 'utf8');
  assert.ok(!/createScanner|scoreRobot|randomRobot|\brng\b|shuffle/.test(source), 'rules.js builds rounds only from server data');
  for (const file of ['FaceLabGame.jsx', 'PartRow.jsx', 'CheckHistory.jsx', 'FaceLabParts.jsx', 'FaceLabScreens.jsx', '../../services/faceLabApi.js']) {
    assert.ok(!readFileSync(new URL(file, import.meta.url), 'utf8').includes('scannerForTests'), `${file} never imports the test scanner`);
  }
  const state = createFaceLabRound('expert', { robot: indexesToRobot('expert', [0, 1, 2, 3, 4]) });
  assert.deepEqual(Object.keys(state).sort(), ['checks', 'event', 'feedback', 'levelId', 'partCount', 'pending', 'phase', 'robot', 'seq']);
  assert.ok(!JSON.stringify(state).includes('target'));
});

test('robots travel as option indexes in part order, and indexes that do not fit the level are rejected', () => {
  for (const levelId of LEVEL_IDS) {
    const robot = Object.fromEntries(Object.entries(FACELAB_LEVELS[levelId].parts).map(([part, options]) => [part, options.at(-1)]));
    const indexes = robotToIndexes(levelId, robot);
    assert.deepEqual(indexes, Object.values(FACELAB_LEVELS[levelId].parts).map((options) => options.length - 1));
    assert.deepEqual(indexesToRobot(levelId, indexes), robot);
  }
  for (const bad of [[0, 0], [0, 0, 3], [0, -1, 0], [0, 0, 0.5], ['0', 0, 0], null, 'x']) assert.equal(indexesToRobot('trainee', bad), null, JSON.stringify(bad));
});

test('a check waits for the server: submit holds the robot, only the matching answer records it, fail lets the player retry', () => {
  let state = createFaceLabRound('trainee', { robot: { eyes: 'love', led: 'lime', antenna: 'ball' } });
  state = faceLabReducer(state, { type: 'submit' });
  assert.deepEqual(state.pending, { number: 1, robot: { eyes: 'love', led: 'lime', antenna: 'ball' } });
  assert.equal(faceLabReducer(state, { type: 'submit' }), state, 'one check at a time');
  assert.equal(faceLabReducer(state, { type: 'choose', part: 'eyes', option: 'wow' }), state, 'the robot is locked while its check is out');
  assert.equal(faceLabReducer(state, { type: 'answer', number: 2, correct: 1 }), state, 'an answer for another number is ignored');
  assert.equal(faceLabReducer(state, { type: 'answer', number: 1, correct: 4 }), state, 'an impossible count is ignored');
  const failed = faceLabReducer(state, { type: 'fail' });
  assert.equal(failed.pending, null);
  assert.equal(failed.checks.length, 0);
  const retried = faceLabReducer(failed, { type: 'submit' });
  assert.equal(retried.pending.number, 1, 'a retry reuses the same check number');
  const answered = faceLabReducer(retried, { type: 'answer', number: 1, correct: 3, atMs: 1200 });
  assert.equal(answered.phase, 'won');
  assert.deepEqual(answered.checks, [{ robot: { eyes: 'love', led: 'lime', antenna: 'ball' }, correct: 3, atMs: 1200 }]);
});

test('a round resumed from the server history keeps its checks; 60 checks without the answer end the round (D12a)', () => {
  const robot = { eyes: 'happy', led: 'lime', antenna: 'ball' };
  const resumed = createFaceLabRound('trainee', { robot, checks: [{ robot, correct: 1 }] });
  assert.equal(resumed.phase, 'playing');
  assert.equal(resumed.checks[0].atMs, null, 'times the server never had stay unknown');
  const history = Array.from({ length: MAX_CHECKS }, (_, index) => ({ robot: { eyes: 'what', led: 'white', antenna: 'coil', ears: ['ring', 'dot', 'bar', 'cross'][index % 4] }, correct: 2 }));
  const full = createFaceLabRound('engineer', { robot: history[0].robot, checks: history });
  assert.equal(full.phase, 'limit');
  assert.equal(faceLabReducer(full, { type: 'submit' }), full);
  let state = createFaceLabRound('engineer', { robot: history[0].robot, checks: history.slice(0, MAX_CHECKS - 1) });
  state = faceLabReducer(faceLabReducer(state, { type: 'choose', part: 'antenna', option: 'ball' }), { type: 'submit' });
  state = faceLabReducer(state, { type: 'answer', number: MAX_CHECKS, correct: 1 });
  assert.equal(state.phase, 'limit');
  const synced = faceLabReducer(createFaceLabRound('trainee', { robot }), { type: 'sync', checks: [{ robot, correct: 3 }] });
  assert.equal(synced.phase, 'won', 'the server history wins after a conflict');
});

test('notes: none → ✕ → ✓ → none, one ✓ per part (a new ✓ moves it), other parts and ✕ marks untouched (D11a-1)', () => {
  let notes = {};
  notes = cycleNote(notes, 'eyes', 'happy');
  assert.equal(noteOf(notes, 'eyes', 'happy'), 'x');
  notes = cycleNote(notes, 'eyes', 'happy');
  assert.equal(noteOf(notes, 'eyes', 'happy'), 'check');
  notes = cycleNote(cycleNote(notes, 'eyes', 'wow'), 'led', 'lime');
  notes = cycleNote(cycleNote(cycleNote(notes, 'led', 'amber'), 'led', 'amber'), 'eyes', 'love');
  assert.deepEqual(notes, { eyes: { happy: 'check', wow: 'x', love: 'x' }, led: { lime: 'x', amber: 'check' } });
  notes = cycleNote(notes, 'eyes', 'love'); // love: ✕ → ✓ moves the eyes ✓ from happy to love
  assert.deepEqual(notes.eyes, { wow: 'x', love: 'check' });
  assert.deepEqual(notes.led, { lime: 'x', amber: 'check' }, 'other categories keep their ✓');
  notes = cycleNote(notes, 'eyes', 'love');
  assert.equal(noteOf(notes, 'eyes', 'love'), 'none');
  assert.deepEqual(sanitizeNotes(FACELAB_LEVELS.trainee.parts, { eyes: { happy: 'check', wow: 'check', blink: 'x', love: 'maybe' }, ears: { ring: 'x' }, led: 'x' }),
    { eyes: { happy: 'check' } });
  assert.deepEqual(sanitizeNotes(FACELAB_LEVELS.trainee.parts, '{"eyes"}'), {});
});

test('the scanner answers only the total, on every level, Trainee included', () => {
  const trainee = createScanner({ eyes: 'love', led: 'amber', antenna: 'dish' });
  assert.deepEqual(trainee.check({ eyes: 'love', led: 'lime', antenna: 'ball' }), { correct: 1 });
  const engineer = createScanner({ eyes: 'what', led: 'white', antenna: 'coil', ears: 'bar' });
  assert.deepEqual(engineer.check({ eyes: 'what', led: 'white', antenna: 'ball', ears: 'dot' }), { correct: 2 });
  const target = { eyes: 'what', led: 'white', antenna: 'coil', ears: 'bar' };
  const scanner = createScanner(target);
  target.eyes = 'love'; // changing the caller's object afterwards can't change the sealed target
  assert.equal(scanner.check({ eyes: 'what', led: 'white', antenna: 'coil', ears: 'bar' }).correct, 4);
});

test('indistinguishable: two different targets that score a robot the same give exactly the same answer (all levels)', () => {
  const rng = createRng(2024);
  let compared = 0;
  for (const levelId of LEVEL_IDS) {
    for (let i = 0; i < 4000; i += 1) {
      const [first, second, robot] = [randomRobot(levelId, rng), randomRobot(levelId, rng), randomRobot(levelId, rng)];
      if (key(first) === key(second) || scoreRobot(first, robot).correct !== scoreRobot(second, robot).correct) continue;
      assert.deepEqual(createScanner(first).check(robot), createScanner(second).check(robot));
      compared += 1;
    }
  }
  assert.ok(compared > 1500, `${compared} pairs compared`);
});

test('Trainee regression (exhaustive): no answer ever reveals which parts match', () => {
  // Every target × every other target × every robot (27 × 27 × 27): whenever the counts are equal,
  // the scanner's answers are identical, so nothing in them can point to a particular part.
  const all = cartesian(FACELAB_LEVELS.trainee.parts);
  let pairs = 0;
  let triples = 0;
  for (const first of all) {
    const scannerA = createScanner(first);
    for (const second of all) {
      if (key(first) === key(second)) continue;
      const scannerB = createScanner(second);
      for (const robot of all) {
        triples += 1;
        const answerA = scannerA.check(robot);
        assert.deepEqual(Object.keys(answerA), ['correct'], 'the only thing in an answer is the total');
        if (scoreRobot(first, robot).correct !== scoreRobot(second, robot).correct) continue;
        assert.deepEqual(answerA, scannerB.check(robot));
        pairs += 1;
      }
    }
  }
  assert.equal(triples, 27 * 26 * 27, 'every target pair and robot was tried');
  assert.ok(pairs > 5000, `${pairs} equal-count comparisons`);
});

test('Trainee regression: a played round stores only robots, totals and times; no per-part data on any level', () => {
  for (const levelId of LEVEL_IDS) {
    const rng = createRng(5);
    let state = createFaceLabGame(levelId, rng);
    for (let i = 0; i < 6 && state.phase !== 'won'; i += 1) state = checkRobot(state, randomRobot(levelId, rng), i * 500);
    state = withoutScanner(state);
    for (const check of state.checks) assert.deepEqual(Object.keys(check).sort(), ['atMs', 'correct', 'robot'], levelId);
    const json = JSON.stringify(state);
    assert.ok(!/"parts"|true|false/.test(json.replace(/"phase":"[a-z]+"/, '')), `${levelId}: no per-part flags in state`);
  }
});

test('indistinguishable: whole rounds against two different targets are identical when every check scores the same', () => {
  const rng = createRng(77);
  let rounds = 0;
  for (const levelId of LEVEL_IDS) {
    for (let attempt = 0; attempt < 600 && rounds < 150; attempt += 1) {
      const first = randomRobot(levelId, rng);
      const second = randomRobot(levelId, rng);
      const start = randomRobot(levelId, rng);
      if (key(first) === key(second) || key(start) === key(first) || key(start) === key(second)) continue;
      let a = game(levelId, first, start);
      let b = game(levelId, second, start);
      const sequence = [start];
      for (let i = 0; i < 60 && sequence.length < 8; i += 1) {
        const robot = randomRobot(levelId, rng);
        const sa = scoreRobot(first, robot).correct;
        if (sa === scoreRobot(second, robot).correct && sa < a.partCount && !sequence.some((item) => key(item) === key(robot))) sequence.push(robot);
      }
      if (scoreRobot(first, start).correct !== scoreRobot(second, start).correct) continue;
      sequence.forEach((robot, index) => { a = checkRobot(a, robot, index * 1000); b = checkRobot(b, robot, index * 1000); });
      // Everything the screen can draw comes from this state (the scanner itself is never drawn).
      assert.deepEqual(withoutScanner(a), withoutScanner(b));
      rounds += 1;
    }
  }
  assert.ok(rounds >= 100, `${rounds} rounds compared`);
});

test('Trainee regression: two targets matching different parts but the same number give the same answer', () => {
  const robot = { eyes: 'love', led: 'lime', antenna: 'ball' };
  const eyesMatch = createScanner({ eyes: 'love', led: 'amber', antenna: 'dish' }).check(robot);
  const lightMatches = createScanner({ eyes: 'wow', led: 'lime', antenna: 'dish' }).check(robot);
  assert.deepEqual(eyesMatch, { correct: 1 });
  assert.deepEqual(lightMatches, eyesMatch);
});

test('the starting robot never matches the target, even when the random source would make them equal', () => {
  const sameEveryTime = () => 0;
  for (const levelId of LEVEL_IDS) {
    const state = createFaceLabGame(levelId, sameEveryTime);
    assert.notEqual(state.scanner.check(state.robot).correct, state.partCount, levelId);
  }
  for (let seed = 1; seed <= 3000; seed += 1) {
    const state = createFaceLabGame(LEVEL_IDS[seed % LEVEL_IDS.length], createRng(seed));
    assert.ok(state.scanner.check(state.robot).correct < state.partCount, `seed ${seed}`);
  }
  const forced = game('engineer', { eyes: 'what', led: 'white', antenna: 'coil', ears: 'bar' }, { eyes: 'what', led: 'white', antenna: 'coil', ears: 'bar' });
  assert.ok(forced.scanner.check(forced.robot).correct < 4, 'a fixed start equal to the target is re-drawn');
});

test('rounds are reproducible from a seed', () => {
  const a = createFaceLabGame('expert', createRng(77)); const b = createFaceLabGame('expert', createRng(77));
  assert.deepEqual(a.robot, b.robot);
  const probe = { eyes: 'love', led: 'mint', antenna: 'loop', ears: 'cross', chassis: 'mono' };
  assert.deepEqual(a.scanner.check(probe), b.scanner.check(probe));
});

test('choosing options: only the level\'s options, and the same option again changes nothing', () => {
  const state = createFaceLabGame('trainee', createRng(4));
  assert.equal(faceLabReducer(state, { type: 'choose', part: 'eyes', option: 'blink' }), state, 'not a Trainee option');
  assert.equal(faceLabReducer(state, { type: 'choose', part: 'chassis', option: 'legs' }), state, 'not a Trainee part');
  assert.equal(faceLabReducer(state, { type: 'choose', part: 'eyes', option: state.robot.eyes }), state);
  const other = FACELAB_LEVELS.trainee.parts.eyes.find((option) => option !== state.robot.eyes);
  assert.equal(faceLabReducer(state, { type: 'choose', part: 'eyes', option: other }).robot.eyes, other);
});

test('a check records only the exact robot, the total and the clock time (all levels)', () => {
  let state = game('trainee', { eyes: 'love', led: 'amber', antenna: 'dish' }, { eyes: 'love', led: 'lime', antenna: 'ball' });
  state = check(state, 4210.6);
  assert.deepEqual(state.checks[0], { robot: { eyes: 'love', led: 'lime', antenna: 'ball' }, correct: 1, atMs: 4211 });
  let engineer = game('engineer', { eyes: 'what', led: 'white', antenna: 'coil', ears: 'bar' }, { eyes: 'what', led: 'white', antenna: 'ball', ears: 'dot' });
  engineer = check(engineer, 900);
  assert.deepEqual(engineer.checks[0], { robot: { eyes: 'what', led: 'white', antenna: 'ball', ears: 'dot' }, correct: 2, atMs: 900 });
});

test('the same robot cannot be checked twice; checks continue until the win; nothing happens after it', () => {
  const target = { eyes: 'love', led: 'amber', antenna: 'dish' };
  let state = check(game('trainee', target, { eyes: 'wow', led: 'lime', antenna: 'ball' }));
  assert.ok(alreadyChecked(state));
  assert.equal(check(state), state, 'a repeat check is refused');
  for (const eyes of ['happy', 'wow']) for (const led of ['lime', 'sky']) state = checkRobot(state, { eyes, led, antenna: 'twin' });
  assert.equal(state.phase, 'playing');
  assert.equal(state.checks.length, 5);
  state = checkRobot(state, target);
  assert.equal(state.phase, 'won');
  assert.equal(state.event.type, 'won');
  assert.deepEqual(state.checks.at(-1).robot, target, 'the winning robot is the target (shown only after the win)');
  assert.equal(faceLabReducer(state, { type: 'choose', part: 'eyes', option: 'wow' }), state);
  assert.equal(check(state), state);
});

test('star targets: Trainee 4/5, Engineer 6/9, Expert 8/12 (approved), Master 9/15, Legend 10/18 checks; finishing always earns 1★', () => {
  assert.deepEqual(starTargets('trainee'), { three: 4, two: 5 });
  assert.equal(starsForChecks('trainee', 4), 3); assert.equal(starsForChecks('trainee', 5), 2);
  assert.equal(starsForChecks('trainee', 6), 1);
  assert.deepEqual(starTargets('engineer'), { three: 6, two: 9 });
  assert.deepEqual(starTargets('expert'), { three: 8, two: 12 });
  assert.equal(starsForChecks('engineer', 6), 3); assert.equal(starsForChecks('engineer', 7), 2);
  assert.equal(starsForChecks('engineer', 9), 2); assert.equal(starsForChecks('engineer', 10), 1);
  assert.equal(starsForChecks('expert', 99), 1);
  assert.deepEqual(starTargets('master'), { three: 9, two: 15 });
  assert.deepEqual(starTargets('legend'), { three: 10, two: 18 });
  assert.throws(() => starTargets('grandmaster'), RangeError);
});

/*
  Simulated players. The game gives them only what it gives a person: their own robots and the
  scanner's answers. Any reasoning happens in the player, not in the game:
    reasoner   checks a robot that fits every answer so far (a strong deductive player)
    scientist  changes one part at a time and reasons from single changes in their own notes
    random     checks random robots, ignoring every answer
*/
function scientistNotes(level, checks) {
  const notes = Object.fromEntries(Object.keys(level.parts).map((part) => [part, {}]));
  const status = (part, option) => notes[part][option] ?? null;
  const set = (part, option, value) => { if (notes[part][option]) return false; notes[part][option] = value; return true; };
  let changed = true;
  for (let pass = 0; changed && pass < 30; pass += 1) {
    changed = false;
    for (const check of checks) {
      const unknown = Object.keys(level.parts).filter((part) => status(part, check.robot[part]) === null);
      const remaining = check.correct - Object.keys(level.parts).filter((part) => status(part, check.robot[part]) === 'right').length;
      if (unknown.length && remaining === 0) for (const part of unknown) changed = set(part, check.robot[part], 'wrong') || changed;
      if (unknown.length && remaining === unknown.length) for (const part of unknown) changed = set(part, check.robot[part], 'right') || changed;
    }
    for (let a = 0; a < checks.length; a += 1) {
      for (let b = a + 1; b < checks.length; b += 1) {
        const differing = Object.keys(level.parts).filter((part) => checks[a].robot[part] !== checks[b].robot[part]);
        let residual = checks[b].correct - checks[a].correct;
        const open = [];
        for (const part of differing) {
          const [was, now] = [status(part, checks[a].robot[part]), status(part, checks[b].robot[part])];
          if (was !== null && now !== null) residual -= (now === 'right' ? 1 : 0) - (was === 'right' ? 1 : 0); else open.push(part);
        }
        if (open.length !== 1) continue;
        const [oldOption, newOption] = [checks[a].robot[open[0]], checks[b].robot[open[0]]];
        if (residual === 1) { changed = set(open[0], newOption, 'right') || changed; changed = set(open[0], oldOption, 'wrong') || changed; }
        if (residual === -1) { changed = set(open[0], oldOption, 'right') || changed; changed = set(open[0], newOption, 'wrong') || changed; }
        if (residual === 0) { changed = set(open[0], oldOption, 'wrong') || changed; changed = set(open[0], newOption, 'wrong') || changed; }
      }
    }
    for (const [part, options] of Object.entries(level.parts)) {
      const right = options.find((option) => status(part, option) === 'right');
      if (right) for (const option of options) if (option !== right) changed = set(part, option, 'wrong') || changed;
      const open = options.filter((option) => status(part, option) !== 'wrong');
      if (open.length === 1) changed = set(part, open[0], 'right') || changed;
    }
  }
  return notes;
}

function simulate(levelId, seed, strategy, cap = 60) {
  const rng = createRng(seed);
  const level = FACELAB_LEVELS[levelId];
  const all = cartesian(level.parts);
  let state = createFaceLabGame(levelId, rng);
  const tried = new Set();
  while (state.phase !== 'won' && state.checks.length < cap) {
    let next;
    const last = state.checks.at(-1);
    if (!last) next = state.robot;
    else if (strategy === 'random') { do next = all[Math.floor(rng() * all.length)]; while (tried.has(key(next))); }
    else if (strategy === 'reasoner') {
      const fits = all.filter((robot) => !tried.has(key(robot)) && state.checks.every((check) => {
        const score = scoreRobot(robot, check.robot);
        return score.correct === check.correct;
      }));
      next = fits[Math.floor(rng() * fits.length)];
    } else {
      const notes = scientistNotes(level, state.checks);
      const right = (part) => level.parts[part].find((option) => notes[part][option] === 'right');
      next = { ...last.robot };
      for (const part of Object.keys(level.parts)) if (right(part)) next[part] = right(part);
      const part = Object.keys(level.parts).find((item) => !right(item));
      if (part) {
        const options = level.parts[part].filter((option) => notes[part][option] !== 'wrong' && option !== last.robot[part]);
        next[part] = options.find((option) => !state.checks.some((check) => check.robot[part] === option)) ?? options[0] ?? next[part];
      }
      if (tried.has(key(next))) next = all.find((robot) => !tried.has(key(robot)) && Object.keys(level.parts).every((item) => !right(item) || robot[item] === right(item)));
    }
    tried.add(key(next));
    state = checkRobot(state, next);
  }
  return state.phase === 'won' ? state.checks.length : Infinity;
}
function shares(levelId, strategy, rounds) {
  const stars = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (let seed = 1; seed <= rounds; seed += 1) {
    const checks = simulate(levelId, seed * 7919 + 13, strategy);
    stars[Number.isFinite(checks) ? starsForChecks(levelId, checks) : 0] += 1;
  }
  return Object.fromEntries(Object.entries(stars).map(([k, v]) => [k, v / rounds]));
}

test('fairness, count-only Trainee (3★ ≤ 4, 2★ ≤ 5): perfect deduction usually earns 3★ and never less than 2★; guessing rarely does', () => {
  const reasoner = shares('trainee', 'reasoner', 2000);
  assert.equal(reasoner[1] + reasoner[0], 0, 'perfect deduction never needs more than 5 checks');
  assert.ok(reasoner[3] > 0.75, `Trainee 3★ with perfect deduction ${reasoner[3]}`);
  const random = shares('trainee', 'random', 400);
  assert.ok(random[3] < 0.25, `Trainee 3★ by guessing ${random[3]}`);
});

test('fairness without any game hints: deduction reaches 3★ on Engineer and Expert; one-at-a-time mostly 2★', () => {
  const engineer = { reasoner: shares('engineer', 'reasoner', 300), scientist: shares('engineer', 'scientist', 300) };
  const expert = { reasoner: shares('expert', 'reasoner', 150), scientist: shares('expert', 'scientist', 300) };
  assert.ok(engineer.reasoner[3] > 0.75, `Engineer reasoner 3★ ${engineer.reasoner[3]}`);
  assert.ok(engineer.scientist[3] + engineer.scientist[2] > 0.85, `Engineer scientist ≥2★ ${engineer.scientist[3] + engineer.scientist[2]}`);
  assert.ok(expert.reasoner[3] > 0.75, `Expert reasoner 3★ ${expert.reasoner[3]}`);
  assert.ok(expert.scientist[3] + expert.scientist[2] > 0.6, `Expert scientist ≥2★ ${expert.scientist[3] + expert.scientist[2]}`);
  assert.ok(engineer.scientist[3] > expert.scientist[3], 'Expert is harder than Engineer for the same method');
  for (const result of [engineer.reasoner, engineer.scientist, expert.reasoner, expert.scientist]) assert.equal(result[0], 0, 'every method finishes');
});

test('fairness: random guessing almost never earns 2★ on Engineer or Expert', () => {
  for (const levelId of ['engineer', 'expert']) {
    const random = shares(levelId, 'random', 300);
    assert.ok(random[3] + random[2] < 0.1, `${levelId}: ${random[3] + random[2]}`);
  }
});

test('fairness, Master (5 × 6) and Legend (5 × 7): deduction usually earns 3★, one-at-a-time often 2★, every method finishes, each harder than the last', () => {
  const master = { reasoner: shares('master', 'reasoner', 120), scientist: shares('master', 'scientist', 200) };
  const legend = { reasoner: shares('legend', 'reasoner', 60), scientist: shares('legend', 'scientist', 200) };
  for (const [name, result] of [['Master', master], ['Legend', legend]]) {
    assert.ok(result.reasoner[3] > 0.75, `${name} reasoner 3★ ${result.reasoner[3]}`);
    assert.ok(result.scientist[3] + result.scientist[2] > 0.5, `${name} scientist ≥2★ ${result.scientist[3] + result.scientist[2]}`);
    assert.equal(result.reasoner[0] + result.scientist[0], 0, `${name}: every method finishes within 60 checks`);
  }
  const random = shares('legend', 'random', 150);
  assert.ok(random[3] + random[2] < 0.05, `Legend by guessing ${random[3] + random[2]}`);
});
