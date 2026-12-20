import { ARCADE_LEVELS } from '../data/games.js';

/*
  The leaderboard page's wording and choices (Stage F-1; owner decisions OD-1, OD-2, RD-5, TQ-1 to TQ-3). Pure:
  no React, so the rules are tested on their own (boardView.test.js).
    - One leaderboard per game: the five levels only, Trainee first. There is no all-levels board.
    - Boards are live until the closing copy (migration 031): the line says when this view was read (asOf), and
      movement compares with the latest daily copy. From the closing copy on, they show that copy.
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

// Movement against the latest daily copy: a sign, and words for screen readers (never colour alone).
const MOVEMENT = Object.freeze({
  up: Object.freeze({ sign: '▲', label: ['صعد منذ بداية اليوم', 'Up since the start of the day'] }),
  down: Object.freeze({ sign: '▼', label: ['نزل منذ بداية اليوم', 'Down since the start of the day'] }),
  same: Object.freeze({ sign: '–', label: ['لم يتغيّر منذ بداية اليوم', 'Unchanged since the start of the day'] }),
  new: Object.freeze({ sign: '★', label: ['جديد اليوم', 'New today'] }),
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

// The clock time of a live view, in Riyadh time.
const formatClock = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

// The line under the board's title: live and when it was read, or which copy it is.
export function updateLine(board, language) {
  if (!board) return null;
  // F-2a: after the end, the level boards show the closing copy (provisional, then kept after finalisation; the
  // official results are each game's podium). Its time is the closing copy's real time.
  if ((board.results === 'provisional' || board.results === 'final') && board.publishedAt) {
    const closing = formatPublished(board.publishedAt, language);
    return board.results === 'final'
      ? [`لوحات المستويات من نسخة الإغلاق (${closing}). النتائج الرسمية هي منصة اللعبة أعلاه.`, `Level boards from the closing copy (${closing}). The official results are the game’s podium above.`]
      : [`نسخة الإغلاق · ${closing} · تشمل نتائج اليوم الأخير`, `Closing copy · ${closing} · includes the final day’s results`];
  }
  if (board.windowState === 'ended') return ['انتهت المسابقة · النتائج النهائية بعد التحقق', 'The competition has ended · final results after verification'];
  if (board.windowState !== 'open') return ['لا توجد مسابقة مفتوحة الآن.', 'No competition is open right now.'];
  const at = formatClock(board.asOf);
  return [`مباشر · تُحدَّث كل دقيقة · آخر تحديث ${at}`, `Live · updates every minute · last update ${at}`];
}

// The player's own standing in the game (OD-2): a line to show, or null when there is no player here.
export function standingLine(standing, gameName) {
  if (!standing || standing.status === 'no_player') return null;
  if (standing.status !== 'ok') {
    return { text: [`العب جولة في «${gameName[0]}» ليكون لك ترتيب فيها.`, `Play a round of ${gameName[1]} to get a standing in it.`] };
  }
  return {
    place: standing.place,
    total: standing.totalPoints,
    seconds: formatPlaySeconds(standing.playTimeMs),
    levels: standing.levelsPlayed,
    movement: movementOf(standing.movement),
  };
}

/*
  The results' state (F-2a; docs/league-f2a-decisions.md §3), shown above the board in words (never colour alone):
    live            nothing extra
    closing_pending the competition has ended; the final day's results are being published (the closing copy)
    provisional     the closing copy: provisional, pending verification; no podium
    final           the official results, with the time they became official
*/
export function resultsNotice(value, language) {
  switch (value?.results) {
    case 'closing_pending':
      return { state: 'closing_pending', text: ['انتهت المسابقة. تُنشر نتائج اليوم الأخير خلال دقائق.', 'The competition has ended. The final day’s results are published within minutes.'] };
    case 'provisional':
      return { state: 'provisional', text: ['نتائج مؤقتة بانتظار التحقق. ليست إعلانًا للفائزين؛ تُعلن النتائج الرسمية بعد المراجعة.', 'Provisional results, pending verification. This is not a winners’ announcement; the official results follow the review.'] };
    case 'final': {
      const when = value.finalizedAt ? formatPublished(value.finalizedAt, language) : '';
      return { state: 'final', text: [`النتائج الرسمية النهائية${when ? ` · اعتُمدت ${when}` : ''}`, `Official final results${when ? ` · confirmed ${when}` : ''}`] };
    }
    default:
      return null;
  }
}
