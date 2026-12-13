import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARDS, FINAL_PRIZES, LEAGUE_GAMES, LEAGUE_GAME_IDS } from './mockData.js';

/* The prototype's sample data must itself follow the rules it is meant to show. */

test('every board is sorted by points and lists at least ten players', () => {
  for (const [gameId, board] of Object.entries(BOARDS)) {
    assert.ok(board.length >= 10, gameId);
    board.slice(1).forEach((entry, index) => assert.ok(board[index].points >= entry.points, `${gameId} ${entry.nick}`));
  }
});

test('one prize per player: the 18 prize winners are 18 different players', () => {
  const winners = Object.values(FINAL_PRIZES).flatMap((game) => game.prizes);
  assert.equal(winners.length, 18);
  assert.equal(new Set(winners).size, 18);
});

test('the six-game allocation gives the expected sample outcome', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(FINAL_PRIZES).map(([gameId, game]) => [gameId, game.prizes])), {
    'robo-factory': ['NovaByte', 'لمى', 'Orbit7'],
    'robo-pairs': ['Zain07', 'ريم', 'فهد'],
    'face-lab': ['عمر', 'سارة_تك', 'Echo_9'],
    'circuit-rush': ['Volt', 'خالد', 'PixelPilot'],
    'robo-recall': ['هيا', 'MintCore', 'Tariq_Dev'],
    'robo-snake': ['Glitch', 'دانة', 'Nyx'],
  });
  assert.deepEqual(FINAL_PRIZES['robo-pairs'].keptElsewhere, { NovaByte: { game: 'robo-factory', place: 1 } });
  assert.deepEqual(FINAL_PRIZES['robo-recall'].keptElsewhere, { 'سارة_تك': { game: 'face-lab', place: 2 } });
});

test('each game awards its prizes in ranking order, skipping only players who keep a prize elsewhere', () => {
  for (const [gameId, { prizes, keptElsewhere = {} }] of Object.entries(FINAL_PRIZES)) {
    const expected = BOARDS[gameId].map((entry) => entry.nick).filter((nick) => !keptElsewhere[nick]).slice(0, 3);
    assert.deepEqual(prizes, expected, gameId);
    for (const [nick, kept] of Object.entries(keptElsewhere)) {
      assert.equal(FINAL_PRIZES[kept.game].prizes[kept.place - 1], nick, `${nick} keeps ${kept.game}`);
    }
  }
});

test('the competition covers all six Arcade games, Robo Snake included, with one board each', () => {
  assert.deepEqual(LEAGUE_GAMES.map((game) => game.id), ['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']);
  assert.deepEqual(Object.keys(BOARDS).sort(), [...LEAGUE_GAME_IDS].sort(), 'one board per competition game');
  assert.deepEqual(Object.keys(FINAL_PRIZES).sort(), [...LEAGUE_GAME_IDS].sort(), 'one prize line per competition game');
  // L17: each level is worth 0–1,000 points, so no game total exceeds 3,000 (Robo Snake included).
  for (const [gameId, board] of Object.entries(BOARDS)) assert.ok(board.every((entry) => entry.points <= 3000), gameId);
});
