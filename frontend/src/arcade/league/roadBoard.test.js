import test from 'node:test';
import assert from 'node:assert/strict';
import { MID, SLIM, TALL, mascotLine, roadRows, rowKey, tallHeight, tallRoadPath, tallSpots, wideSpots, WIDE_ROAD_PATH } from './roadBoard.js';

const row = (place, points, extra = {}) => ({ place, nickname: `P${place}`, hidden: false, deleted: false, points, playTimeMs: 1000, levelsPlayed: 5, movement: null, you: false, ...extra });
const far = (a, b, scene) => Math.hypot(((a.left - b.left) / 100) * scene.w, ((a.top - b.top) / 100) * scene.h);

test('the wide road: first place nearest the building, the others behind it, inside the picture, never on top of each other', () => {
  for (const count of [1, 2, 3, 10, 11]) {
    const spots = wideSpots(count);
    assert.equal(spots.length, count);
    for (const spot of spots) assert.ok(spot.left > 4 && spot.left < 96 && spot.top > 8 && spot.top < 96, `${count}: inside`);
    // The building stands at the road's end (top right of the picture): each next place is further along the road from it.
    for (let index = 1; index < count; index += 1) {
      // At the narrowest wide scene (880 px) two neighbours stay at least a marker and a half apart.
      assert.ok(far(spots[index - 1], spots[index], { w: 880, h: 522 }) >= 120, `${count}: ${index} apart`);
    }
  }
  // Up to eleven: neighbours far enough apart for a sign each (11.5% of the width), and only the bend's stop has its sign beside it.
  for (const count of [10, 11]) {
    const spots = wideSpots(count);
    for (let index = 1; index < count; index += 1) assert.ok(far(spots[index - 1], spots[index], { w: 1280, h: 760 }) > 180, `${count}: sign ${index}`);
    assert.deepEqual(spots.map((spot, index) => (spot.beside ? index : null)).filter((index) => index !== null), [6]);
  }
  assert.deepEqual(wideSpots(1)[0], wideSpots(10)[0], 'first place stands at the same spot whatever the count');
  assert.deepEqual(wideSpots(2)[1], wideSpots(5)[1], 'a few players stay near the building');
  assert.equal(wideSpots(0).length, 0);
  assert.match(WIDE_ROAD_PATH, /^M150 710 C/);
});

test('the tall road: one row a marker, top to bottom, on the lane; the road is as long as the list', () => {
  const spots = tallSpots(10);
  for (let index = 0; index < 10; index += 1) {
    assert.equal(spots[index].y, TALL.head + index * TALL.row + TALL.row / 2);
    assert.ok(spots[index].x > 28 && spots[index].x < TALL.lane - 28);
  }
  // The tablet's and the narrowest phone's roads take their own measures.
  for (const spec of [MID, SLIM]) {
    assert.equal(tallSpots(3, spec)[2].y, spec.head + 2 * spec.row + spec.row / 2);
    assert.equal(tallHeight(4, spec), spec.head + 4 * spec.row + spec.foot);
    assert.ok(tallRoadPath(3, spec).startsWith(`M`) && tallRoadPath(3, spec).includes(` ${spec.start} `));
  }
  assert.ok(tallHeight(10) > tallHeight(4) && tallHeight(0) === tallHeight(3));
  assert.ok(tallRoadPath(3).startsWith('M') && tallRoadPath(10).length > tallRoadPath(3).length);
});

test('the rows on the road are the board’s, in its order; the player’s own row follows when it is below the list', () => {
  assert.deepEqual(roadRows(null), []);
  const rows = [row(1, 900), row(2, 800, { you: true })];
  assert.deepEqual(roadRows({ rows, you: rows[1] }), rows);
  const mine = row(14, 120, { you: true });
  const all = roadRows({ rows: [row(1, 900), row(2, 800)], you: mine });
  assert.deepEqual(all.map((item) => [item.place, Boolean(item.below)]), [[1, false], [2, false], [14, true]]);
  assert.equal(rowKey(row(3, 1), 2), 'n:P3');
  assert.equal(rowKey({ ...row(3, 1), nickname: null }, 2), 'x:3:2');
});

test('the mascot: general lines without the player’s row; never a made-up number or a name', () => {
  assert.equal(mascotLine(null).mood, 'thinking');
  assert.match(mascotLine({ rows: [], you: null }).text[1], /road is empty/);
  assert.match(mascotLine({ rows: [row(1, 900)], you: null }, { status: 'no_result' }).text[1], /Play a round/);
  assert.match(mascotLine({ rows: [row(1, 900)], you: null }, { status: 'no_player' }).text[1], /Pick your name/);
  assert.match(mascotLine({ rows: [row(1, 900)], you: null, results: 'live' }, { status: 'no_player' }).text[0], /اختر اسمك/);
  // Not known yet whether there is a player here: no call to pick a name.
  assert.ok(!/اختر اسمك/.test(mascotLine({ rows: [row(1, 900)], you: null, results: 'live' }).text[0]));
  for (const windowState of ['upcoming', 'closed']) assert.match(mascotLine({ rows: [], you: null, results: 'live', windowState }).text[1], /No competition is open/);
  // Over, by the window or by the results: no call to play and no cheering on.
  for (const end of [{ results: 'live', windowState: 'ended' }, { results: 'closing_pending', windowState: 'ended' }, { results: 'final', windowState: 'ended' }]) {
    assert.match(mascotLine({ rows: [], you: null, ...end }).text[1], /race is over/);
    assert.match(mascotLine({ rows: [row(1, 900)], you: null, ...end }, { status: 'no_player' }).text[1], /race is over/);
    const mine = row(2, 800, { you: true });
    assert.equal(mascotLine({ rows: [row(1, 900), mine], you: mine, ...end }).text[1], 'You’re in place 2! You’re 100 points from place 1.');
  }
  assert.match(mascotLine({ rows: [row(1, 900)], you: null, results: 'provisional' }, { status: 'no_result' }).text[1], /race is over/);
});

test('the mascot: the player’s place and the gap to the row ahead, from the board’s own numbers', () => {
  const rows = [row(1, 4860), row(2, 4610), row(3, 4320), row(4, 3950), row(5, 3540), row(6, 3120, { you: true }), row(7, 2680)];
  const sixth = mascotLine({ rows, you: rows[5] });
  assert.equal(sixth.text[1], 'You’re in place 6! You’re 420 points from place 5. You’re close to the top five.');
  assert.equal(sixth.text[0], 'أنت في المركز 6! يفصلك 420 نقطة عن المركز 5. اقتربت من المراكز الخمسة الأولى.');
  assert.ok(!/P\d/.test(sixth.text[0] + sixth.text[1]), 'no nickname');
  // First: the lead over the next place; alone: no number.
  const lead = [row(1, 5000, { you: true }), row(2, 700)];
  assert.match(mascotLine({ rows: lead, you: lead[0] }).text[1], /in the lead! 4,300 points ahead of place 2/);
  const alone = [row(1, 640, { you: true })];
  assert.equal(mascotLine({ rows: alone, you: alone[0] }).text[1], 'You’re in the lead! Hold your place.');
  // Shared first place: equal points, no lead to claim.
  const shared = [row(1, 900, { you: true }), row(1, 900)];
  assert.equal(mascotLine({ rows: shared, you: shared[0] }).text[1], 'You’re in the lead! Hold your place.');
  // Same points as the place ahead (time decided it).
  const tie = [row(1, 900), row(2, 900, { you: true })];
  assert.match(mascotLine({ rows: tie, you: tie[1] }).text[1], /Same points as place 1/);
  // Places skip after a tie: the row ahead is place 1, not "place 2".
  const skip = [row(1, 900), row(1, 900), row(3, 500, { you: true })];
  assert.match(mascotLine({ rows: skip, you: skip[2] }).text[1], /400 points from place 1\. The building is close!/);
  // Below the list: the gap is to the last listed place, said as such.
  const top = Array.from({ length: 10 }, (_, index) => row(index + 1, 5000 - index * 400));
  const below = mascotLine({ rows: top, you: row(14, 300, { you: true }) });
  assert.equal(below.text[1], 'You’re in place 14! You’re 1,100 points from place 10 on the list.');
});
