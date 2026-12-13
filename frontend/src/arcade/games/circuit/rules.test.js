import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CIRCUIT_LEVELS, DOWN, LEFT, RIGHT, SCORE_MAX, STAR_SCORES, TIME_TARGETS, UP, canTurn, circuitReducer, connections,
  LEVEL_SEEDS, createCircuitGame, generateBoard, isSolved, nextBoardIndex, isValidPath, levelBoards, portCell, rotateMask, scoreRound, solve, starsForScore, traceCurrent,
} from './rules.js';
import { createRng } from '../../services/rng.js';
import { ARCADE_GAMES } from '../../data/games.js';
import {
  MAX_TOTAL_STARS, createDefaultRecord, getLevelStates, normalizeRecord, recordLevelResult,
} from '../../domain/progress.js';

const LEVELS = ['trainee', 'engineer', 'expert', 'master', 'legend'];
const cell = (shape, rot = 0) => ({ shape, rot });
// A 3 × 3 board fed from the left of the middle row, with the core on the right of the middle row.
const board3 = (cells, source = { side: 'left', index: 1 }, target = { side: 'right', index: 1 }) => ({ size: 3, source, target, cells });
const fill = (shape = 'corner', rot = 2) => Array.from({ length: 9 }, () => cell(shape, rot));
const applyTurns = (board, turns) => ({ ...board, cells: board.cells.map((item, index) => ({ ...item, rot: item.rot + (turns.find((t) => t.index === index)?.turns ?? 0) })) });

test('a quarter turn clockwise moves every end one step round, and four turns change nothing', () => {
  assert.equal(rotateMask(UP), RIGHT);
  assert.equal(rotateMask(RIGHT), DOWN);
  assert.equal(rotateMask(DOWN), LEFT);
  assert.equal(rotateMask(LEFT), UP);
  assert.equal(rotateMask(UP | RIGHT), RIGHT | DOWN, 'a corner turns as a whole');
  assert.equal(rotateMask(UP | DOWN), LEFT | RIGHT, 'a straight lies down after one turn');
  assert.equal(rotateMask(UP | RIGHT | DOWN, 4), UP | RIGHT | DOWN);
  assert.equal(rotateMask(UP | RIGHT, -1), LEFT | UP, 'negative turns go anticlockwise');
  assert.equal(connections(cell('tee', 2)), DOWN | LEFT | UP);
  assert.equal(connections(cell('block', 3)), 0);
  assert.equal(canTurn(cell('cross')), false); assert.equal(canTurn(cell('block')), false); assert.equal(canTurn(cell('corner')), true);
});

test('the current crosses only reciprocal connections and reaches the core through a full path', () => {
  const cells = fill(); // corners turned to face down and left: none of them reaches the middle row's ends
  cells[3] = cell('straight', 1); cells[4] = cell('straight', 1); cells[5] = cell('straight', 1);
  const board = board3(cells);
  const trace = traceCurrent(board);
  assert.equal(trace.reached, true);
  assert.deepEqual(trace.path, [3, 4, 5]);
  assert.equal(isValidPath(board, trace.path), true);
  assert.equal(isSolved(board), true);

  // Turn the middle tile upright: tile 3 still points right, but tile 4 has no end facing back.
  const broken = board3(cells.map((item, index) => (index === 4 ? cell('straight', 0) : item)));
  const cut = traceCurrent(broken);
  assert.equal(cut.reached, false);
  assert.deepEqual(cut.powered.map((on, index) => (on ? index : -1)).filter((index) => index >= 0), [3]);
  assert.deepEqual(cut.leaks, [{ index: 3, direction: RIGHT }], 'the open end is reported, so the screen can show where the current stops');
  assert.equal(isSolved(broken), false);
});

test('the source must face the first tile, and a burnt-out block carries nothing', () => {
  const cells = fill();
  cells[3] = cell('straight', 0); cells[4] = cell('straight', 1); cells[5] = cell('straight', 1);
  assert.equal(traceCurrent(board3(cells)).powered.some(Boolean), false, 'an upright first tile takes no current from the left');
  cells[3] = cell('straight', 1); cells[4] = cell('block');
  assert.equal(traceCurrent(board3(cells)).reached, false);
  assert.equal(solve(board3(cells)), null, 'straights either side of the block cannot turn the corner round it');
  cells[3] = cell('tee'); cells[5] = cell('tee'); cells[1] = cell('straight');
  const around = solve(board3(cells));
  assert.deepEqual(around.path, [3, 0, 1, 2, 5], 'with branching tiles the route goes round the block');
  assert.equal(isSolved(applyTurns(board3(cells), around.turns)), true);
});

test('loops never trap the trace, and a board of crosses still ends with the core reached', () => {
  const board = board3(Array.from({ length: 9 }, () => cell('cross')));
  const trace = traceCurrent(board);
  assert.equal(trace.reached, true);
  assert.equal(trace.powered.every(Boolean), true);
  assert.equal(isValidPath(board, trace.path), true);
});

test('a path is checked end to end: gaps, repeats, one-sided joins and wrong ends are refused', () => {
  const cells = fill();
  cells[3] = cell('straight', 1); cells[4] = cell('straight', 1); cells[5] = cell('straight', 1);
  const board = board3(cells);
  assert.equal(isValidPath(board, [3, 4, 5]), true);
  assert.equal(isValidPath(board, [3, 5]), false, 'a gap');
  assert.equal(isValidPath(board, [3, 4, 3, 4, 5]), false, 'a repeat');
  assert.equal(isValidPath(board, [4, 5]), false, 'does not start at the source');
  assert.equal(isValidPath(board, [3, 4]), false, 'does not end at the core');
  assert.equal(isValidPath(board, []), false);
  const oneSided = board3(cells.map((item, index) => (index === 4 ? cell('corner', 0) : item))); // up and right only
  assert.equal(isValidPath(oneSided, [3, 4, 5]), false, 'tile 4 has no end facing tile 3');
});

test('ports sit beside an edge tile and face out of the board', () => {
  assert.deepEqual(portCell(5, { side: 'top', index: 2 }), { index: 2, row: 0, column: 2, direction: UP });
  assert.deepEqual(portCell(5, { side: 'right', index: 4 }), { index: 24, row: 4, column: 4, direction: RIGHT });
  assert.deepEqual(portCell(4, { side: 'bottom', index: 0 }), { index: 12, row: 3, column: 0, direction: DOWN });
  assert.deepEqual(portCell(3, { side: 'left', index: 1 }), { index: 3, row: 1, column: 0, direction: LEFT });
});

for (const levelId of LEVELS) {
  test(`${levelId}: every board can be won, is not won before the first tap, and its par is the solver's`, () => {
    const config = CIRCUIT_LEVELS[levelId];
    const boards = levelBoards(levelId);
    assert.equal(boards.length, 8);
    for (const [i, board] of boards.entries()) {
      assert.equal(board.size, config.size);
      assert.equal(board.cells.length, config.size ** 2);
      assert.notEqual(portCell(board.size, board.source).index, portCell(board.size, board.target).index);
      assert.equal(isSolved(board), false, `board ${i} is already won`);
      const solution = solve(board);
      assert.ok(solution, `board ${i} cannot be won`);
      assert.equal(solution.par, board.par);
      assert.ok(board.par >= config.par[0] && board.par <= config.par[1], `board ${i} par ${board.par}`);
      assert.ok(solution.path.length >= config.route, `board ${i} route of ${solution.path.length} tiles`);
      assert.equal(board.cells.filter((item) => item.shape === 'block').length, config.blocks);
      const won = applyTurns(board, solution.turns);
      assert.equal(isSolved(won), true, `board ${i}: the solution wins`);
      assert.equal(solution.turns.reduce((sum, item) => sum + item.turns, 0), board.par);
      assert.ok(solution.path.every((index) => board.cells[index].shape !== 'block'));
    }
  });

  test(`${levelId}: playing the solution tap by tap wins in exactly par moves`, () => {
    for (let seed = 1; seed <= 8; seed += 1) {
      let state = createCircuitGame(levelId, createRng(seed));
      const { turns } = solve(state.board);
      for (const { index, turns: count } of turns) for (let k = 0; k < count; k += 1) state = circuitReducer(state, { type: 'turn', index });
      assert.equal(state.phase, 'won');
      assert.equal(state.moves, state.board.par);
      assert.equal(state.event.type, 'won');
    }
  });
}

test('the fewest taps is truly the fewest: every turn of every tile is tried on the Trainee boards', () => {
  for (const board of levelBoards('trainee')) {
    const n = board.cells.length;
    let fewest = Infinity;
    for (let code = 0; code < 4 ** n; code += 1) {
      let rest = code; let taps = 0;
      const cells = board.cells.map((item) => { const turns = rest % 4; rest = Math.floor(rest / 4); taps += canTurn(item) ? turns : 0; return { ...item, rot: item.rot + (canTurn(item) ? turns : 0) }; });
      if (taps >= fewest) continue;
      if (isSolved({ ...board, cells })) fewest = taps;
    }
    assert.equal(fewest, board.par);
  }
});

test('difficulty grows through the puzzle, not only the board', () => {
  const shapes = (levelId) => new Set(levelBoards(levelId).flatMap((board) => board.cells.map((item) => item.shape)));
  const meanPar = (levelId) => levelBoards(levelId).reduce((sum, board) => sum + board.par, 0) / 8;
  const meanRoute = (levelId) => levelBoards(levelId).reduce((sum, board) => sum + solve(board).path.length, 0) / 8;
  assert.deepEqual([...shapes('trainee')].sort(), ['corner', 'straight'], 'Trainee: plain pieces only, no branches or blocks');
  assert.ok(shapes('engineer').has('tee'), 'Engineer adds branches');
  assert.ok(!shapes('engineer').has('block'));
  assert.ok(shapes('expert').has('block') && shapes('expert').has('tee'), 'Expert adds burnt-out blocks among the branches');
  assert.ok(meanPar('trainee') < meanPar('engineer') && meanPar('engineer') < meanPar('expert'));
  assert.ok(meanRoute('trainee') < meanRoute('engineer') && meanRoute('engineer') < meanRoute('expert'));
  for (const levelId of ['engineer', 'expert']) {
    for (const board of levelBoards(levelId)) {
      const branches = board.cells.filter((item) => item.shape === 'tee' || item.shape === 'cross').length;
      assert.ok(branches >= 2, `${levelId}: misleading branches on every board`);
    }
  }
});

test('the boards are fixed: the same seeds give the same boards, and a seeded round picks the same one', () => {
  const again = (levelId) => levelBoards(levelId).map((board) => JSON.stringify(board));
  assert.deepEqual(again('expert'), again('expert'));
  assert.deepEqual(createCircuitGame('engineer', createRng(7)).board, createCircuitGame('engineer', createRng(7)).board);
  const replay = createCircuitGame('expert', createRng(1), 5);
  assert.equal(replay.boardIndex, 5, 'a restart replays the same board');
  assert.deepEqual(replay.board.cells, levelBoards('expert')[5].cells);
  const rng = createRng(9);
  for (let current = 0; current < 8; current += 1) for (let k = 0; k < 20; k += 1) assert.notEqual(nextBoardIndex('expert', current, rng), current, 'a new round is a new board');
});

test('a tap turns one tile a quarter turn and counts one move; blocks, crosses and a won board ignore taps', () => {
  let state = createCircuitGame('expert', createRng(3));
  const turnable = state.board.cells.findIndex(canTurn);
  const block = state.board.cells.findIndex((item) => item.shape === 'block');
  const before = state.board.cells[turnable].rot;
  state = circuitReducer(state, { type: 'turn', index: turnable });
  assert.equal(state.moves, 1);
  assert.equal(state.board.cells[turnable].rot, (before + 1) % 4);
  assert.equal(state.spins[turnable], before + 1, 'the shown turn keeps counting, so the animation always turns clockwise');
  assert.equal(state.event.type, 'turn');
  assert.equal(circuitReducer(state, { type: 'turn', index: block }), state, 'a block never turns and costs nothing');
  const cross = { ...state, board: { ...state.board, cells: state.board.cells.map((item, index) => (index === turnable ? cell('cross') : item)) } };
  assert.equal(circuitReducer(cross, { type: 'turn', index: turnable }), cross);
  const won = { ...state, phase: 'won' };
  assert.equal(circuitReducer(won, { type: 'turn', index: turnable }), won);
  assert.equal(circuitReducer(state, { type: 'other' }), state);
});

test('score: 500 for the core, up to 300 for taps and 200 for time; stars from the score, never below one', () => {
  const perfect = scoreRound('trainee', { moves: 4, par: 4, timeMs: 20_000 });
  assert.deepEqual(perfect, { extra: 0, movePoints: 300, timePoints: 200, score: SCORE_MAX });
  assert.equal(starsForScore(perfect.score), 3);
  assert.equal(scoreRound('trainee', { moves: 7, par: 4, timeMs: 20_000 }).score, 880, '3 extra taps');
  assert.equal(scoreRound('trainee', { moves: 8, par: 4, timeMs: 20_000 }).score, 840, '4 extra taps miss 3 stars');
  assert.equal(starsForScore(840), 2);
  assert.equal(scoreRound('engineer', { moves: 9, par: 9, timeMs: TIME_TARGETS.engineer * 2 }).timePoints, 100, 'half the time points at twice the target');
  assert.equal(scoreRound('expert', { moves: 40, par: 12, timeMs: TIME_TARGETS.expert * 5 }).score, 500);
  assert.equal(starsForScore(500), 1);
  assert.equal(starsForScore(STAR_SCORES.two), 2);
  assert.equal(starsForScore(STAR_SCORES.three), 3);
  assert.throws(() => scoreRound('grandmaster', { moves: 1, par: 1, timeMs: 1 }), RangeError);
});

test('Circuit Rush saves into the shared progress: 90 stars in all, better results only, levels open in order', () => {
  assert.equal(MAX_TOTAL_STARS, ARCADE_GAMES.length * 15, 'the total comes from the catalogue');
  let record = createDefaultRecord();
  assert.deepEqual(getLevelStates(record, 'circuit-rush').map((level) => level.status), ['open', 'locked', 'locked', 'locked', 'locked']);
  record = recordLevelResult(record, 'circuit-rush', 'trainee', { stars: 3, bests: { score: 960, timeMs: 21_000 } });
  const weaker = recordLevelResult(record, 'circuit-rush', 'trainee', { stars: 2, bests: { score: 700, timeMs: 50_000 } });
  assert.equal(weaker, record, 'a weaker round changes nothing');
  const mixed = recordLevelResult(record, 'circuit-rush', 'trainee', { stars: 2, bests: { score: 820, timeMs: 15_000 } });
  assert.deepEqual(mixed.progress['circuit-rush'].trainee, { stars: 3, best: { score: 960, timeMs: 15_000 } }, 'each best is kept on its own');
  assert.equal(getLevelStates(record, 'circuit-rush')[1].status, 'open', 'a star in Trainee opens Engineer');
  assert.equal(getLevelStates(record, 'circuit-rush')[2].status, 'locked');
  assert.throws(() => recordLevelResult(record, 'circuit-rush', 'trainee', { stars: 1, bests: { moves: 9 } }), RangeError, 'only the declared bests are kept');
});

test('a record saved before Circuit Rush existed keeps every star and gains an empty Circuit Rush', () => {
  const old = {
    version: 1, settings: { sound: true, reducedMotion: false, slowBelt: false, oneRobot: false }, rules: { 'robo-pairs': 2 },
    progress: {
      'robo-factory': { trainee: { stars: 3, best: { score: 4200 } }, engineer: { stars: 1, best: {} } },
      'robo-pairs': { trainee: { stars: 2, best: { moves: 12, timeMs: 40_000 } } },
      'face-lab': { trainee: { stars: 1, best: { checks: 5, timeMs: 90_000 } } },
    },
  };
  const { record, recovered } = normalizeRecord(old);
  assert.equal(recovered, false);
  assert.deepEqual(record.progress['robo-factory'].trainee, { stars: 3, best: { score: 4200 } });
  assert.equal(record.progress['robo-factory'].engineer.stars, 1);
  assert.deepEqual(record.progress['robo-pairs'].trainee.best, { moves: 12, timeMs: 40_000 });
  assert.deepEqual(record.progress['face-lab'].trainee, { stars: 1, best: { checks: 5, timeMs: 90_000 } });
  assert.deepEqual(record.progress['circuit-rush'], { trainee: { stars: 0, best: {} }, engineer: { stars: 0, best: {} }, expert: { stars: 0, best: {} }, master: { stars: 0, best: {} }, legend: { stars: 0, best: {} } });
  assert.equal(record.settings.sound, true);
});

test('Master and Legend ship prebuilt boards that are exactly what their seeds build', async () => {
  const { PREBUILT_BOARDS } = await import('./prebuiltBoards.js');
  for (const levelId of ['master', 'legend']) {
    assert.equal(PREBUILT_BOARDS[levelId].length, 8);
    PREBUILT_BOARDS[levelId].forEach((board, index) => {
      assert.deepEqual(JSON.parse(JSON.stringify(board)), JSON.parse(JSON.stringify(generateBoard(levelId, createRng(LEVEL_SEEDS[levelId][index])))), `${levelId} board ${index}`);
      assert.equal(board.size, 6);
    });
  }
});
