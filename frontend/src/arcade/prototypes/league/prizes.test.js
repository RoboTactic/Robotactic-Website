import test from 'node:test';
import assert from 'node:assert/strict';
import { allocatePrizes } from './prizes.js';

const board = (...rows) => rows.map(([nick, points]) => ({ nick, points }));

test('a player in two Top 3s keeps the higher prize; the players below move up in the other game (C62)', () => {
  const result = allocatePrizes({
    a: board(['Nova', 2900], ['Lumi', 2800], ['Orb', 2700]),
    b: board(['Zed', 2950], ['Nova', 2850], ['Reem', 2750], ['Fahad', 2650]),
  }, ['a', 'b']);
  assert.deepEqual(result.a, { prizes: ['Nova', 'Lumi', 'Orb'] });
  assert.deepEqual(result.b, { prizes: ['Zed', 'Reem', 'Fahad'], keptElsewhere: { Nova: { game: 'a', place: 1 } } });
});

test('equal best placement: the higher total keeps it, then the earlier game in the order (C65)', () => {
  const higherTotal = allocatePrizes({
    a: board(['Nova', 2700], ['Lumi', 2600]),
    b: board(['Nova', 2900], ['Zed', 2800]),
  }, ['a', 'b'], 1);
  assert.deepEqual(higherTotal.b.prizes, ['Nova']);
  assert.deepEqual(higherTotal.a.prizes, ['Lumi'], 'the next player gets the prize in the same round');

  const sameTotal = allocatePrizes({
    a: board(['Nova', 2800], ['Lumi', 2600]),
    b: board(['Nova', 2800], ['Zed', 2700]),
  }, ['a', 'b'], 1);
  assert.deepEqual(sameTotal.a.prizes, ['Nova']);
  assert.deepEqual(sameTotal.b.prizes, ['Zed']);
});

test('a prize with nobody left to receive it stays empty (C21), and nobody holds two prizes', () => {
  const result = allocatePrizes({
    a: board(['Nova', 2900], ['Lumi', 2800]),
    b: board(['Nova', 2950], ['Lumi', 2850]),
  }, ['a', 'b']);
  const given = Object.values(result).flatMap((game) => game.prizes).filter(Boolean);
  assert.equal(new Set(given).size, given.length);
  assert.deepEqual(result.b.prizes, ['Nova', null, null]);
  assert.deepEqual(result.a.prizes, ['Lumi', null, null]);
});
