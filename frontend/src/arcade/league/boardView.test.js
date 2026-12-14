import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_LEVELS, formatPlaySeconds, movementOf, pickLevel, resultsNotice, rowName, standingLine, updateLine } from './boardView.js';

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

test('F-2a: the results state is said in words: closing pending, provisional (not a winners announcement), official', () => {
  assert.equal(resultsNotice({ results: 'live' }, 'en'), null);
  assert.equal(resultsNotice(null, 'en'), null);
  assert.match(resultsNotice({ results: 'closing_pending' }, 'en').text[1], /final day’s results are published within minutes/);
  const provisional = resultsNotice({ results: 'provisional' }, 'ar');
  assert.equal(provisional.state, 'provisional');
  assert.match(provisional.text[0], /نتائج مؤقتة بانتظار التحقق/);
  assert.match(provisional.text[1], /not a winners’ announcement/);
  const final = resultsNotice({ results: 'final', finalizedAt: '2027-01-09T09:30:00.000Z' }, 'en');
  assert.match(final.text[1], /^Official final results · confirmed 9 January(,| at)? 12:30$/);
  assert.match(final.text[0], /^النتائج الرسمية النهائية · اعتُمدت/);
});

test('F-2a: after the end the level boards say they are the closing copy; once official, that the podium is the result', () => {
  const closing = { publishedAt: '2027-01-07T21:10:03.000Z', windowState: 'ended', results: 'provisional' };
  assert.match(updateLine(closing, 'en')[1], /^Closing copy · 8 January(,| at)? 00:10 · includes the final day’s results$/);
  assert.match(updateLine({ ...closing, results: 'final' }, 'en')[1], /Level boards from the closing copy .* official results are the game’s podium/);
  assert.match(updateLine({ ...closing, results: 'final' }, 'ar')[0], /النتائج الرسمية هي منصة اللعبة/);
  // Before the closing copy, after the end: the last daily copy, as before.
  assert.match(updateLine({ publishedAt: '2027-01-06T21:00:00.000Z', windowState: 'ended', results: 'closing_pending' }, 'en')[1], /has ended .* final results after verification/);
});
