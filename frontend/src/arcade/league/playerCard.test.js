import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { celebrationFor, challengeDone, challengeGame, countdownText, earnedBadges, newBadges, roundsLeft } from './playerCard.js';

test('the daily challenge: one listed game a day, changing at midnight in Riyadh', () => {
  const games = ['a', 'b', 'c'];
  const midnight = Date.parse('2027-01-10T21:00:00Z');
  const before = challengeGame(games, midnight - 1);
  assert.equal(challengeGame(games, midnight - 864e5), before, 'the same game all day');
  assert.notEqual(challengeGame(games, midnight), before);
  assert.equal(new Set([0, 1, 2].map((day) => challengeGame(games, midnight + day * 864e5))).size, 3, 'every game has its turn');
  assert.equal(challengeGame([], midnight), null);
  const me = { today: { a: { used: 4, best: 699 }, b: { used: 1, best: 700 }, c: { used: 1, best: null } } };
  assert.deepEqual(games.map((id) => challengeDone(me, id)), [false, true, false]);
  const levels = [{ game: 'a', attemptsLeft: 5 }, { game: 'a', attemptsLeft: 0 }, { game: 'b', attemptsLeft: 2 }, { game: 'hidden', attemptsLeft: 5 }];
  assert.equal(roundsLeft(levels, games), 7, 'the server’s rounds left, listed games only');
  assert.equal(roundsLeft(levels, ['b']), 2);
  assert.equal(roundsLeft([], games), 0);
});

test('badges: earned from the server’s counts; only those new since the round began are announced', () => {
  const before = { bestStreak: 3, perfectRounds: 0 }; const after = { bestStreak: 3, perfectRounds: 1 };
  assert.deepEqual(earnedBadges(after).map((item) => item.id), ['streak-3', 'perfect-1']);
  assert.deepEqual(newBadges(before, after).map((item) => item.id), ['perfect-1']);
  assert.deepEqual([newBadges(null, after), earnedBadges(null)], [[], []]);
});

test('the celebration: first place, entering the Top 10, moving up; never for the same place or an unknown one', () => {
  const kind = (before, after) => celebrationFor(before, after)?.kind ?? null;
  assert.deepEqual([kind(null, 1), kind(4, 1), kind(1, 1)], ['first', 'first', null]);
  assert.deepEqual([kind(null, 9), kind(12, 10), kind(null, 11)], ['top10', 'top10', null]);
  assert.deepEqual([kind(9, 5), kind(40, 20), kind(5, 5), kind(5, 6)], ['up', 'up', null, null]);
  assert.deepEqual([kind(undefined, 3), kind(3, null)], [null, null]);
});

test('the countdown: to the start, then to the end, then nothing', () => {
  const dates = { startsAt: '2027-01-10T00:00:00Z', endsAt: '2027-01-20T00:00:00Z' };
  const at = (iso, language = 'en') => countdownText(dates, Date.parse(iso), language);
  assert.equal(at('2027-01-09T22:30:00Z'), 'Starts in 1 hour 30 minutes');
  assert.equal(at('2027-01-10T00:00:00Z'), 'Ends in 10 days');
  assert.equal(at('2027-01-18T19:00:00Z'), 'Ends in 1 day 5 hours');
  assert.equal(at('2027-01-10T00:00:00Z', 'ar'), 'تنتهي بعد 10 أيام');
  assert.equal(at('2027-01-20T00:00:00Z'), null);
  assert.equal(countdownText({ startsAt: null, endsAt: null }, Date.now(), 'ar'), null);
});

test('a dialog takes clicks wherever it is opened (the cup opens inside the click-through map layer)', () => {
  const css = readFileSync(new URL('../components/ArcadeDialog/ArcadeDialog.css', import.meta.url), 'utf8');
  assert.match(css.match(/^\.arc-dialog \{[^}]*\}/m)[0], /pointer-events: auto/);
});
