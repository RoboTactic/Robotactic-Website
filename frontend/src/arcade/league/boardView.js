import { ARCADE_LEVELS } from '../data/games.js';

/*
  The leaderboard page's wording and choices (Stage F-1; owner decisions OD-1, OD-2, RD-5, TQ-1 to TQ-3). Pure:
  no React, so the rules are tested on their own (boardView.test.js).
    - One leaderboard per game: the five levels only, Trainee first. There is no all-levels board.
    - Boards are the daily copy taken at the schedule's publication time (the server's publishTime, Riyadh;
      default 00:00, C66 v1.29); a late copy shows its real time.
    - Play time in seconds with one decimal, cut to the tenth the ranking compares (C75, C78).
*/
export const BOARD_LEVELS = ARCADE_LEVELS;

// The level in the address, or Trainee: an unknown value (an old "all" link included) is never a board.
export function pickLevel(value) {
  return BOARD_LEVELS.some((level) => level.id === value) ? value : BOARD_LEVELS[0].id;
}

export function formatPlaySeconds(ms) {
  const tenths = Math.floor(Math.max(0, Number(ms) || 0) / 100);
  return `${Math.floor(tenths / 10).toLocaleString('en-US')}.${tenths % 10}`;
}

// Movement against the previous copy: a sign, and words for screen readers (never colour alone).
const MOVEMENT = Object.freeze({
  up: Object.freeze({ sign: '▲', label: ['صعد منذ التحديث السابق', 'Up since the last update'] }),
  down: Object.freeze({ sign: '▼', label: ['نزل منذ التحديث السابق', 'Down since the last update'] }),
  same: Object.freeze({ sign: '–', label: ['لم يتغيّر منذ التحديث السابق', 'Unchanged since the last update'] }),
  new: Object.freeze({ sign: '★', label: ['جديد في هذا التحديث', 'New in this update'] }),
});
export function movementOf(value) {
  return MOVEMENT[value] ?? null;
}

// The name on a row: the nickname, or a neutral label when the player hid it or no longer exists (TQ-1, TQ-2).
export function rowName(row) {
  if (row.deleted) return { label: ['لاعب محذوف', 'Deleted player'] };
  if (row.hidden || !row.nickname) return { label: ['اسم مخفي', 'Hidden name'] };
  return { nickname: row.nickname };
}

// The date and time of a copy, in Riyadh time, in the page's language.
export function formatPublished(iso, language) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-SA-u-nu-latn-ca-gregory', {
    timeZone: 'Asia/Riyadh', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
}

// The line under the board's title: when this copy was taken, or why there is none yet.
// The publication time the server reports (HH:MM Riyadh), or the default 00:00.
export const publishTimeOf = (value) => (typeof value?.publishTime === 'string' && /^\d{2}:\d{2}$/.test(value.publishTime) ? value.publishTime : '00:00');

export function updateLine(board, language) {
  if (!board) return null;
  const time = publishTimeOf(board);
  if (!board.publishedAt) {
    return board.windowState === 'open' || board.windowState === 'upcoming'
      ? [`أول تحديث للوحة الصدارة عند الساعة ${time} بتوقيت الرياض.`, `The first leaderboard update is at ${time} Riyadh time.`]
      : ['لا توجد لوحة صدارة منشورة بعد.', 'No leaderboard has been published yet.'];
  }
  const when = formatPublished(board.publishedAt, language);
  if (board.windowState === 'ended') {
    return [`انتهت المسابقة · آخر تحديث ${when} · النتائج النهائية بعد التحقق`, `The competition has ended · last update ${when} · final results after verification`];
  }
  return [`تُحدَّث يوميًا عند ${time} بتوقيت الرياض · آخر تحديث ${when}`, `Updated daily at ${time} Riyadh time · last update ${when}`];
}

// The player's own standing in the game (OD-2): a line to show, or null when there is no player here.
export function standingLine(standing, gameName) {
  if (!standing || standing.status === 'no_player') return null;
  if (standing.status === 'not_published') {
    const time = publishTimeOf(standing);
    return { text: [`يظهر ترتيبك في اللعبة بعد أول تحديث يومي عند ${time} بتوقيت الرياض.`, `Your standing appears after the first daily update at ${time} Riyadh time.`] };
  }
  if (standing.status !== 'ok') {
    return { text: [`العب جولة في الدوري في «${gameName[0]}» ليكون لك ترتيب فيها.`, `Play a League round in ${gameName[1]} to get a standing in it.`] };
  }
  return {
    place: standing.place,
    total: standing.totalPoints,
    seconds: formatPlaySeconds(standing.playTimeMs),
    levels: standing.levelsPlayed,
    movement: movementOf(standing.movement),
  };
}
