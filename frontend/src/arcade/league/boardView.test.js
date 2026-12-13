import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_LEVELS, formatPlaySeconds, movementOf, pickLevel, rowName, standingLine, updateLine } from './boardView.js';

test('one leaderboard per game: the five levels, Trainee first, and never an all-levels board', () => {
  assert.deepEqual(BOARD_LEVELS.map((level) => level.id), ['trainee', 'engineer', 'expert', 'master', 'legend']);
  assert.equal(pickLevel('legend'), 'legend');
  for (const value of ['all', null, undefined, '', 'grandmaster']) assert.equal(pickLevel(value), 'trainee');
});

test('play time in seconds with one decimal, cut to the tenth the ranking compares', () => {
  assert.equal(formatPlaySeconds(41_050), '41.0');
  assert.equal(formatPlaySeconds(41_099), '41.0');
  assert.equal(formatPlaySeconds(41_100), '41.1');
  assert.equal(formatPlaySeconds(229_000), '229.0');
  assert.equal(formatPlaySeconds(1_234_500), '1,234.5');
  assert.equal(formatPlaySeconds(null), '0.0');
});

test('movement is a sign with words, never colour alone', () => {
  for (const value of ['up', 'down', 'same', 'new']) {
    const movement = movementOf(value);
    assert.ok(movement.sign && movement.label[0] && movement.label[1], value);
  }
  assert.equal(movementOf('sideways'), null);
});

test('names: a deleted or hidden player shows a neutral label, never a name', () => {
  assert.deepEqual(rowName({ nickname: 'Alpha', hidden: false, deleted: false }), { nickname: 'Alpha' });
  assert.deepEqual(rowName({ nickname: null, hidden: true, deleted: false }).label, ['اسم مخفي', 'Hidden name']);
  assert.deepEqual(rowName({ nickname: null, hidden: false, deleted: true }).label, ['لاعب محذوف', 'Deleted player']);
});

test('the update line: the copy time in Riyadh, the first update, and the ended competition', () => {
  const open = updateLine({ publishedAt: '2027-01-10T21:00:00.000Z', windowState: 'open' }, 'en');
  assert.match(open[1], /^Updated daily at 00:00 Riyadh time · last update 11 January(,| at)? 00:00$/);
  const late = updateLine({ publishedAt: '2027-01-14T00:17:00.000Z', windowState: 'open' }, 'en');
  assert.match(late[1], /14 January(,| at)? 03:17$/, 'a late copy shows its real time');
  assert.match(updateLine({ publishedAt: null, windowState: 'open' }, 'en')[1], /first leaderboard update is at 00:00/);
  assert.match(updateLine({ publishedAt: '2027-01-19T21:00:00.000Z', windowState: 'ended' }, 'en')[1], /has ended .* final results after verification/);
  assert.equal(updateLine(null, 'en'), null);
  // The configured publication time, not a hardcoded midnight (C66 v1.29).
  assert.match(updateLine({ publishedAt: '2027-01-10T03:05:00.000Z', windowState: 'open', publishTime: '06:05' }, 'en')[1], /^Updated daily at 06:05 Riyadh time · last update 10 January(,| at)? 06:05$/);
  assert.match(updateLine({ publishedAt: null, windowState: 'open', publishTime: '18:30' }, 'ar')[0], /الساعة 18:30 بتوقيت الرياض/);
});

test('personal standing: only for a player here; waiting, no result, or place and total', () => {
  const name = ['روبو سنيك', 'Robo Snake'];
  assert.equal(standingLine({ status: 'no_player' }, name), null);
  assert.equal(standingLine(null, name), null);
  assert.match(standingLine({ status: 'not_published' }, name).text[1], /after the first daily update at 00:00/);
  assert.match(standingLine({ status: 'not_published', publishTime: '07:15' }, name).text[1], /at 07:15 Riyadh time/);
  assert.match(standingLine({ status: 'no_result' }, name).text[1], /Play a League round in Robo Snake/);
  const ok = standingLine({ status: 'ok', place: 14, totalPoints: 3250, playTimeMs: 412_345, levelsPlayed: 4, movement: 'up' }, name);
  assert.deepEqual([ok.place, ok.total, ok.seconds, ok.levels, ok.movement.sign], [14, 3250, '412.3', 4, '▲']);
});
