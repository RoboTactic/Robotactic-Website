/*
  The leaderboard as a road in the Arcade world (owner direction of 2026-12-22): the places stand along a road that
  ends at the chosen game's building, first place nearest to it. Pure: no React, so the geometry and the mascot's
  words are tested on their own (roadBoard.test.js). Nothing here ranks anyone: the order, places and points are the
  server's, exactly as the board gave them.
*/

// The wide scene: a picture 1280 × 760 (like the World Map, it never mirrors). The road, start to building.
export const WIDE = Object.freeze({ width: 1280, height: 760, top: 60 });
const WIDE_ROAD = [
  [[150, 770], [150, 610], [420, 650], [640, 650]],
  [[640, 650], [860, 650], [1040, 680], [1040, 550]],
  [[1040, 550], [1040, 420], [760, 450], [500, 450]],
  [[500, 450], [250, 450], [130, 440], [140, 340]],
  [[140, 340], [150, 230], [520, 240], [930, 250]],
];
export const WIDE_ROAD_PATH = WIDE_ROAD.map(([a, b, c, d], index) => `${index ? '' : `M${a[0]} ${a[1] - WIDE.top} `}C${b[0]} ${b[1] - WIDE.top} ${c[0]} ${c[1] - WIDE.top} ${d[0]} ${d[1] - WIDE.top}`).join(' ');

const bezier = ([a, b, c, d], t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
};

// The road as points, STEPS to a segment.
const STEPS = 40;
const WIDE_POINTS = WIDE_ROAD.flatMap((segment, index) => Array.from({ length: index ? STEPS : STEPS + 1 }, (_, step) => {
  const [x, y] = bezier(segment, (step + (index ? 1 : 0)) / STEPS);
  return { x, y };
}));

// The point of the road at this x, on its straight stretch `row` (0 the first after the start, 2 the last before the building).
const STRETCHES = [[0, 2], [2, 4], [4, 5]];
function onStretch(row, x) {
  const [from, to] = STRETCHES[row];
  const points = WIDE_POINTS.slice(from * STEPS, to * STEPS + 1);
  const { y } = points.reduce((best, point) => (Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best));
  return { x, y };
}

/*
  Where each of `count` markers stands on the wide road, in the board's order: the first nearest the building, the
  others behind it. Up to eleven (the ten and the player's own row) stand at set stops on the straight stretches, so
  each sign has clear ground above its marker; the one stop on the bend has its sign beside it. More than that (many
  tied at tenth) do not fit this road: the page shows them on the centre road (MID), one row each.
  → [{ left, top, beside }], left and top as percentages of the scene; beside: the sign stands to the marker's right.
*/
export const WIDE_MOST = 11;
const STOPS_FRONT = [onStretch(2, 855), onStretch(2, 603), onStretch(2, 350), onStretch(1, 380), onStretch(1, 602), onStretch(1, 825), { x: 1040, y: 550, beside: true }];
const STOPS_TEN = [...STOPS_FRONT, onStretch(0, 855), onStretch(0, 605), onStretch(0, 355)];
const STOPS_ELEVEN = [...STOPS_FRONT, onStretch(0, 855), onStretch(0, 655), onStretch(0, 455), onStretch(0, 255)];
export function wideSpots(count) {
  const stops = count < WIDE_MOST ? STOPS_TEN.slice(0, count) : STOPS_ELEVEN;
  return stops.map(({ x, y, beside = false }) => ({ left: (x / WIDE.width) * 100, top: ((y - WIDE.top) / WIDE.height) * 100, beside }));
}

/*
  The tall scene (phones): the road runs down one side, the building at its top, one marker a row with its sign
  beside it. Lengths in px; x is from the road's own side (the page mirrors it for the reading direction).
  The middle scene (tablets, the cup's dialog): the same road down the centre, the signs on either side in turn, so
  the rows sit closer and the whole width is used. Each takes its measures from a spec; TALL is the default.
*/
export const TALL = Object.freeze({ lane: 96, head: 132, row: 76, foot: 28, start: 92 });
// The narrowest phones: the sign has no room for the name and the points on one line, so each row is taller.
export const SLIM = Object.freeze({ ...TALL, row: 90 });
export const MID = Object.freeze({ lane: 96, head: 178, row: 74, foot: 28, start: 132 });
const laneX = (y, spec) => spec.lane / 2 + 15 * Math.sin(y / 58);
// Never shorter than three rows, so games with a few players (or none yet) all have the same height.
export const TALL_LEAST = 3;
export const tallHeight = (count, spec = TALL) => spec.head + Math.max(count, TALL_LEAST) * spec.row + spec.foot;
export function tallSpots(count, spec = TALL) {
  return Array.from({ length: count }, (_, index) => {
    const y = spec.head + index * spec.row + spec.row / 2;
    return { x: laneX(y, spec), y };
  });
}
export function tallRoadPath(count, spec = TALL) {
  const end = tallHeight(count, spec) + 24;
  let path = '';
  for (let y = spec.start; y <= end; y += 8) path += `${path ? 'L' : 'M'}${laneX(y, spec).toFixed(1)} ${y} `;
  return path.trim();
}

// The rows on the road, in the board's order, and the player's own row after them when it is below the list.
export function roadRows(board) {
  if (!board) return [];
  const below = board.you && !board.rows.some((row) => row.you) ? [{ ...board.you, below: true }] : [];
  return [...board.rows, ...below];
}

// A stable name for a marker, so it moves along the road when the order changes instead of being drawn again.
export function rowKey(row, index) {
  return row.nickname ? `n:${row.nickname}` : `x:${row.place}:${index}`;
}

const number = (value) => value.toLocaleString('en-US');

// Nobody can join or move up any more: no competition is open, or the board shows its closing copy or official results.
export const raceOver = (board) => Boolean(board) && ((board.results ?? 'live') !== 'live' || (board.windowState ?? 'open') !== 'open');

/*
  What the mascot says: about the player on this device when the board has their row, from the board's own numbers
  only; otherwise a general line. → { mood: 'calm' | 'thinking', text: [ar, en] }.
    - the gap is to the row just ahead of the player's on the board (the next place when the player is in the list;
      the last listed place when the player is below it). Never a name: a hidden one would not be shown.
    - "Pick your name" only when the server said there is no player here; not while that is unknown.
    - once the race is over: no call to play, no cheering on.
*/
export function mascotLine(board, standing) {
  if (!board) return { mood: 'thinking', text: ['أجهّز الطريق…', 'Getting the road ready…'] };
  const over = raceOver(board);
  // No competition is open now (not started yet, or between two): neither a race that is on nor one that is over.
  const idle = over && (board.results ?? 'live') === 'live' && board.windowState !== 'ended';
  if (idle && !board.you) return { mood: 'thinking', text: ['لا توجد مسابقة مفتوحة الآن. أنتظرك عند الانطلاق!', 'No competition is open right now. See you at the start!'] };
  if (board.rows.length === 0) {
    return { mood: 'thinking', text: over
      ? ['انتهى السباق، ولم يصل أحد إلى هذا الطريق.', 'The race is over, and nobody took this road.']
      : ['الطريق فاضٍ! كن أول من ينطلق نحو المبنى.', 'The road is empty! Be the first to set off for the building.'] };
  }
  const you = board.you;
  if (!you) {
    if (over) return { mood: 'calm', text: ['انتهى السباق! هذا ترتيب اللاعبين على الطريق.', 'The race is over! This is the players’ order on the road.'] };
    if (standing?.status === 'no_result') return { mood: 'thinking', text: ['العب جولة في هذه اللعبة لتظهر على الطريق.', 'Play a round of this game to get on the road.'] };
    return { mood: 'calm', text: standing?.status === 'no_player'
      ? ['السباق شغّال! اختر اسمك والعب لتنضم إلى الطريق.', 'The race is on! Pick your name and play to join the road.']
      : ['السباق شغّال! كل لاعب في طريقه إلى المبنى.', 'The race is on! Every player is heading for the building.'] };
  }
  const listed = board.rows.some((row) => row.you);
  const ahead = [...board.rows].reverse().find((row) => row.place < you.place) ?? null;
  const gap = ahead ? ahead.points - you.points : null;
  const where = [`أنت في المركز ${number(you.place)}!`, `You’re in place ${number(you.place)}!`];
  if (you.place === 1) {
    const behind = board.rows.find((row) => row.place > 1);
    const lead = behind ? you.points - behind.points : null;
    if (lead > 0) return { mood: 'calm', text: [`أنت في الصدارة! متقدّم بـ ${number(lead)} نقطة عن المركز ${number(behind.place)}.`, `You’re in the lead! ${number(lead)} points ahead of place ${number(behind.place)}.`] };
    return { mood: 'calm', text: over ? ['أنت في الصدارة!', 'You’re in the lead!'] : ['أنت في الصدارة! حافظ على مركزك.', 'You’re in the lead! Hold your place.'] };
  }
  if (!ahead) return { mood: 'calm', text: where };
  if (!listed) {
    return { mood: 'calm', text: gap > 0
      ? [`${where[0]} يفصلك ${number(gap)} نقطة عن المركز ${number(ahead.place)} في القائمة.`, `${where[1]} You’re ${number(gap)} points from place ${number(ahead.place)} on the list.`]
      : where };
  }
  if (gap === 0) return { mood: 'calm', text: [`${where[0]} نقاطك مثل المركز ${number(ahead.place)}؛ الأسرع يتقدّم.`, `${where[1]} Same points as place ${number(ahead.place)}; the faster one goes first.`] };
  const cheer = over ? null : you.place <= 3 ? ['المبنى قريب!', 'The building is close!']
    : you.place <= 5 ? ['تقدّم رائع!', 'Great progress!']
      : you.place <= 7 ? ['اقتربت من المراكز الخمسة الأولى.', 'You’re close to the top five.'] : null;
  return { mood: 'calm', text: [
    `${where[0]} يفصلك ${number(gap)} نقطة عن المركز ${number(ahead.place)}.${cheer ? ` ${cheer[0]}` : ''}`,
    `${where[1]} You’re ${number(gap)} points from place ${number(ahead.place)}.${cheer ? ` ${cheer[1]}` : ''}`,
  ] };
}
