/*
  Practice play must not change when the round protocol is added (Stage 2). Every game is played
  on every level from fixed seeds with fixed, seeded action scripts, and the whole trajectory (every
  state after every action) is fingerprinted. The expected fingerprints were recorded from the rules
  as they were before Stage 2 (13 December 2026), so a changed draw, order or rule shows here.
  Run with RECORD_PRACTICE=1 to print the current fingerprints instead of checking them.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ARCADE_LEVELS } from '../data/games.js';
import { createRng } from '../services/rng.js';
import { createPairsGame, pairsReducer } from '../games/pairs/rules.js';
import { SIGNAL_IDS, createRecallGame, generateSequence, recallReducer, isFinished as recallFinished } from '../games/recall/rules.js';
import { FACTORY_LEVELS, FACTORY_STATIONS, TWO_PRESS_STATIONS, createFactoryGame, factoryReducer, robotAt } from '../games/factory/rules.js';
import { createCircuitGame, circuitReducer, levelBoards, nextBoardIndex } from '../games/circuit/rules.js';
import { DIRECTIONS, createSnakeGame, isObstacle, snakeReducer, isFinished as snakeFinished } from '../games/snake/rules.js';
import { FACELAB_LEVELS, createFaceLabRound, faceLabReducer } from '../games/facelab/rules.js';

const LEVELS = ARCADE_LEVELS.map((level) => level.id);
const SEEDS = [1, 2026, 4294967295];

/* A running fingerprint of every state a script passes through. */
function tracker() {
  const hash = createHash('sha256');
  return { add: (state) => hash.update(JSON.stringify(state)), done: () => hash.digest('hex').slice(0, 20) };
}

const scripts = {
  'robo-pairs': (levelId, seed) => {
    const pick = createRng(seed ^ 0xA5A5);
    const t = tracker();
    let state = createPairsGame(levelId, createRng(seed));
    t.add(state);
    for (let i = 0; i < 300 && state.phase !== 'won'; i += 1) {
      const roll = pick();
      const action = roll < 0.03 ? { type: 'scan' } : roll < 0.08 ? { type: 'endScan' } : roll < 0.15 ? { type: 'hideMiss' }
        : { type: 'flip', index: Math.floor(pick() * state.cards.length) };
      state = pairsReducer(state, action);
      t.add(state);
    }
    return t.done();
  },
  'robo-recall': (levelId, seed) => {
    const pick = createRng(seed ^ 0x5A5A);
    const t = tracker();
    let state = createRecallGame(levelId, seed);
    t.add(state);
    let at = 0;
    for (let i = 0; i < 3000 && !recallFinished(state); i += 1) {
      at += 100 + Math.floor(pick() * 900);
      let action;
      if (state.phase === 'ready') action = { type: 'start' };
      else if (state.phase === 'demo') action = pick() < 0.02 ? { type: 'replayDemo' } : { type: 'demoNext', index: state.demoIndex };
      else if (state.phase === 'input') {
        const roll = pick();
        action = roll < 0.03 ? { type: 'timeout', index: state.inputIndex, at }
          : { type: 'press', at, index: state.inputIndex, signal: roll < 0.93 ? state.sequence[state.inputIndex] : SIGNAL_IDS[Math.floor(pick() * 4)] };
      } else if (state.phase === 'cleared') action = { type: 'next' };
      else action = { type: 'retry' };
      state = recallReducer(state, action);
      t.add(state);
    }
    t.add(generateSequence(levelId, seed));
    return t.done();
  },
  'robo-factory': (levelId, seed) => {
    const pick = createRng(seed ^ 0x3C3C);
    const level = FACTORY_LEVELS[levelId];
    const t = tracker();
    let state = createFactoryGame(levelId, createRng(seed), { oneRobot: seed % 2 === 0 });
    t.add(state);
    let at = 0;
    for (let i = 0; i < 2000 && state.phase === 'playing'; i += 1) {
      at += 50 + Math.floor(pick() * 400);
      const roll = pick();
      const station = FACTORY_STATIONS[Math.floor(pick() * FACTORY_STATIONS.length)];
      const robot = robotAt(state, station);
      let action;
      if (roll < 0.45 && robot) {
        const want = robot.order[station];
        const value = Array.isArray(want) ? want[Math.min(1, Math.floor(pick() * 2))] : want;
        const option = pick() < 0.8 ? value : level.trays[station][Math.floor(pick() * level.trays[station].length)];
        action = { type: 'fit', station, option, progress: pick() };
      } else if (roll < 0.5) action = { type: 'clear', station: TWO_PRESS_STATIONS[Math.floor(pick() * TWO_PRESS_STATIONS.length)] };
      else if (roll < 0.55) action = { type: 'back', from: state.step, at };
      else action = { type: 'advance', from: state.step, by: level.belt === 'manual' && pick() < 0.5 ? 'next' : 'auto', at };
      state = factoryReducer(state, action);
      t.add(state);
    }
    return t.done();
  },
  'circuit-rush': (levelId, seed) => {
    const pick = createRng(seed ^ 0x6969);
    const t = tracker();
    t.add(levelBoards(levelId));
    const rng = createRng(seed);
    let state = createCircuitGame(levelId, rng);
    t.add(state);
    t.add(nextBoardIndex(levelId, state.boardIndex, rng));
    for (let i = 0; i < 250 && state.phase === 'playing'; i += 1) {
      state = circuitReducer(state, { type: 'turn', index: Math.floor(pick() * state.board.cells.length) });
      t.add(state);
    }
    return t.done();
  },
  'robo-snake': (levelId, seed) => {
    const pick = createRng(seed ^ 0x7E7E);
    const dirs = Object.keys(DIRECTIONS);
    const t = tracker();
    let state = createSnakeGame(levelId, seed);
    t.add(state);
    // Mostly steers towards the orb without hitting anything (so many orbs are placed), sometimes at random.
    const safe = (dir) => {
      const head = state.snake[0];
      const next = { x: head.x + DIRECTIONS[dir].x, y: head.y + DIRECTIONS[dir].y };
      return next.x >= 0 && next.y >= 0 && next.x < state.size && next.y < state.size
        && !isObstacle(levelId, next) && !state.snake.some((cell) => cell.x === next.x && cell.y === next.y);
    };
    for (let i = 0; i < 1500 && !snakeFinished(state); i += 1) {
      const orb = state.orb;
      const head = state.snake[0];
      const toward = orb ? dirs.filter((dir) => safe(dir) && Math.abs(head.x + DIRECTIONS[dir].x - orb.x) + Math.abs(head.y + DIRECTIONS[dir].y - orb.y) < Math.abs(head.x - orb.x) + Math.abs(head.y - orb.y)) : [];
      const choice = pick() < 0.05 ? dirs[Math.floor(pick() * 4)] : (toward[0] ?? dirs.find(safe) ?? dirs[0]);
      state = snakeReducer(state, { type: 'turn', dir: choice });
      state = snakeReducer(state, { type: 'tick' });
      t.add(state);
    }
    return t.done();
  },
  'face-lab': (levelId, seed) => {
    const pick = createRng(seed ^ 0x1F1F);
    const parts = Object.entries(FACELAB_LEVELS[levelId].parts);
    const t = tracker();
    let state = createFaceLabRound(levelId, { robot: Object.fromEntries(parts.map(([part, options]) => [part, options[0]])) });
    t.add(state);
    for (let i = 0; i < 400 && state.phase === 'playing'; i += 1) {
      const roll = pick();
      let action;
      if (state.pending) action = roll < 0.1 ? { type: 'fail' } : { type: 'answer', number: state.pending.number, correct: Math.floor(pick() * (state.partCount + 1)), atMs: i * 1000 };
      else if (roll < 0.7) { const [part, options] = parts[Math.floor(pick() * parts.length)]; action = { type: 'choose', part, option: options[Math.floor(pick() * options.length)] }; }
      else action = { type: 'submit' };
      state = faceLabReducer(state, action);
      t.add(state);
    }
    return t.done();
  },
};

/* Recorded from the pre-Stage-2 rules (13 December 2026). */
const EXPECTED = Object.freeze({
  'robo-pairs': {
    trainee: ['a8d9c5fb31b3e34095ce', 'db3a4be716a175ed9659', '0446a98cb2b68643d074'],
    engineer: ['23adf03f7b3883474119', '91b78ea9ab486d62d2b7', 'c143904f0957f16e4f2a'],
    expert: ['c5d2186ab7b588562a89', '7992f8b1163ac794d846', '92e821f78956699060d6'],
    master: ['948e59d908a3486081b9', 'c133e9fb94170ed69c79', '0da252c2745f3d598304'],
    legend: ['64e2b7515c3a5da5313b', 'face91679855bdbcca75', '0dbbdb1b17b15e903af2'],
  },
  'robo-recall': {
    trainee: ['b8b73901fea96f1df5fa', '5432b90774cd6057d2fb', '87913610d84910cd6dff'],
    engineer: ['be93f36441e3c0251563', '293ee34158ed2238eabc', '2456a8dd51660204587a'],
    expert: ['6cfaa26d353bf7656d69', '18f8ff4b30bae0a40789', '3038777ae2de0ad2a07d'],
    master: ['8f73bae92ddf8f5b8322', '85de196591c468496809', 'edac804284a70b513981'],
    legend: ['0900fd13f58dd8b63078', '215c30550097458a7309', '9687613176049858411c'],
  },
  'robo-factory': {
    trainee: ['a6b6441589e9e410d560', 'dac9b6d3dcd064eb1ca7', '8fcb737ddba75c253da5'],
    engineer: ['b054328ea2a2d9662476', '217aef3bb036fcbf00e9', 'f0800b79058a845f8b0b'],
    expert: ['cd886d25eb3de9199c9b', '08dea9b5589aa69ee459', 'bb9e2b2bb4a74cfcca19'],
    master: ['8f02a7c8ddab71b450d6', '46ba2dcf6db957d82eb5', '44cd6959961042b10329'],
    legend: ['9ff9a6f0d582acacb133', '9110b142ab1637e97225', 'a4b6981913b70ee2ac58'],
  },
  'circuit-rush': {
    trainee: ['39f449105f8c8b62a5f5', '90594583cc7703101a82', 'bb09a6e5da9e0bb28f31'],
    engineer: ['79e593509c0eeb43f53e', '8fad78a4449fbc34d717', 'a2fbc022d9834c0fdcee'],
    expert: ['22fd21b5fa86ff1ea611', 'e6f7cd1636896a3f54f4', 'e700ab6505bd1dd58fd9'],
    master: ['18da4c0397d78f8126eb', '87bf84ddab2d628fcc8f', '49ba2ca890c8718cf44c'],
    legend: ['476c816d4e3c837e168a', '37b1153384c5d6f53ca1', '1981a849e2feb2076fab'],
  },
  'robo-snake': {
    trainee: ['7bbbaf8c462be4f627c4', 'f64c16168435d42fcd8b', 'daeeaf49eea664248a68'],
    engineer: ['57676f9932863f9fdede', '82faa9cb46c5b1d77577', '9baca3ccb7610ff4c5b2'],
    expert: ['34eb02cd15be8df26dcc', '4ad7cb279e29e0dfdff4', '0fb0719177c506fc2b58'],
    master: ['f5dfd204328614e60c00', 'fff5a6be2ff3745fda55', '6ec587df26bc04f477de'],
    legend: ['8927af64d8165a825a15', 'd9e61fa28071fd7dd380', '349c8900e630d6ba97b2'],
  },
  'face-lab': {
    trainee: ['cebe485a3342464700ca', 'f59bb780c4bd93d1df99', '43835d022b239efdd707'],
    engineer: ['2d436c6ff577d031f23c', '13d0779580c53c0e6115', 'eb0470760a862ae9ae3a'],
    expert: ['c22a5043b74915b28e34', 'bd0aacf158dbe96f0f49', 'e30fb100d5b92699eebc'],
    master: ['82d8e8994faa2398b128', '3c110684a9599a186fb6', 'b50083c433fba2cf7bf3'],
    legend: ['e012e057881ccddfb1ae', '320bfb1763744a15dcee', 'bbc59c90fbb1746a165e'],
  },
});

const actual = () => Object.fromEntries(Object.entries(scripts).map(([gameId, play]) => [gameId,
  Object.fromEntries(LEVELS.map((levelId) => [levelId, SEEDS.map((seed) => play(levelId, seed))]))]));

if (process.env.RECORD_PRACTICE) {
  test('record practice fingerprints', () => { console.log(JSON.stringify(actual(), null, 2)); });
} else {
  test('practice play is unchanged: same seed and same actions give the same states, for six games on five levels', () => {
    const now = actual();
    assert.equal(Object.keys(now).length, 6);
    for (const [gameId, levels] of Object.entries(EXPECTED)) {
      for (const [levelId, prints] of Object.entries(levels)) assert.deepEqual(now[gameId][levelId], prints, `${gameId} ${levelId}`);
    }
    assert.deepEqual(Object.keys(EXPECTED).sort(), Object.keys(now).sort());
  });
  test('practice play is deterministic: the same script twice gives the same fingerprints', () => {
    assert.deepEqual(actual(), actual());
  });
}
