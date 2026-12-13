import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanNick, isRankable, placePlayer, playerPoints } from './localEntry.js';
import { createDefaultRecord, recordLevelResult } from '../../domain/progress.js';

const board = [
  { nick: 'A', points: 3000, prev: 1 }, { nick: 'B', points: 2500, prev: 2 }, { nick: 'C', points: 2000, prev: 3 },
  { nick: 'D', points: 1500, prev: 4 },
];

test('a nickname is trimmed and kept to 2–16 letters, digits, underscores and single spaces', () => {
  assert.equal(cleanNick('  Layan  '), 'Layan');
  assert.equal(cleanNick('ليان'), 'ليان');
  assert.equal(cleanNick('Robo   Fan_1'), 'Robo Fan_1');
  assert.equal(cleanNick('L'), null);
  assert.equal(cleanNick('a'.repeat(17)), null);
  assert.equal(cleanNick('<script>'), null);
  assert.equal(cleanNick('name!'), null);
  assert.equal(cleanNick(undefined), null);
});

test('points are the sum of the best score of each level, for games that keep a score only', () => {
  let record = createDefaultRecord();
  assert.equal(playerPoints(record, 'robo-snake'), 0);
  record = recordLevelResult(record, 'robo-snake', 'trainee', { stars: 3, bests: { score: 950 } });
  record = recordLevelResult(record, 'robo-snake', 'engineer', { stars: 2, bests: { score: 1100 } });
  assert.equal(playerPoints(record, 'robo-snake'), 2050);
  assert.ok(isRankable('robo-factory') && isRankable('circuit-rush') && isRankable('robo-recall'));
  assert.equal(isRankable('robo-pairs'), false, 'Robo Pairs keeps moves and time, not a score');
  assert.equal(isRankable('face-lab'), false, 'Face Lab keeps checks and time, not a score');
  assert.equal(playerPoints(record, 'robo-pairs'), null);
});

test('the visitor is placed by points, ties going to the sample player, and only the Top N is shown', () => {
  assert.deepEqual(placePlayer(board, { nick: 'Me', points: 2600 }).rank, 2);
  assert.equal(placePlayer(board, { nick: 'Me', points: 2500 }).rank, 3, 'a tie goes to the player already there');
  assert.equal(placePlayer(board, { nick: 'Me', points: 9999 }).rank, 1);
  const last = placePlayer(board, { nick: 'Me', points: 10 }, 3);
  assert.equal(last.rank, 5);
  assert.deepEqual(last.entries.map((entry) => entry.nick), ['A', 'B', 'C'], 'outside the Top 3, not on the board');
  const placed = placePlayer(board, { nick: 'Me', points: 2600 });
  assert.deepEqual(placed.entries[1], { nick: 'Me', points: 2600, prev: null, you: true });
  assert.equal(placed.entries.length, 5);
});

test('no points yet, no nickname or a game without a score: the board is unchanged', () => {
  assert.equal(placePlayer(board, { nick: 'Me', points: 0 }).rank, null);
  assert.equal(placePlayer(board, { nick: '', points: 500 }).rank, null);
  assert.equal(placePlayer(board, { nick: 'Me', points: null }).rank, null);
  assert.deepEqual(placePlayer(board, null).entries, board);
});

test('a visitor using a sample player’s nickname replaces that player rather than appearing twice', () => {
  const placed = placePlayer(board, { nick: 'B', points: 2800 });
  assert.deepEqual(placed.entries.map((entry) => entry.nick), ['A', 'B', 'C', 'D']);
  assert.equal(placed.entries[1].you, true);
});
