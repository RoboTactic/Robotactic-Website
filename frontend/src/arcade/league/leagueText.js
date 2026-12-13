/*
  League words, Arabic first then English (the Arcade's t() pairs). Messages say what happened and
  what the player can do; they never name a server detail.
*/
export const LEAGUE = ['الدوري', 'League'];
export const PRACTICE = ['تدريب', 'Practice'];

const PROBLEMS = {
  offline: ['تعذّر الوصول إلى الخادم. تحقّق من اتصالك وحاول مرة أخرى.', 'Couldn’t reach the server. Check your connection and try again.'],
  competition_closed: ['المسابقة غير مفتوحة الآن.', 'The competition isn’t open right now.'],
  attempts_exhausted: ['استخدمت جولاتك الخمس في هذا المستوى اليوم. عد غدًا.', 'You’ve used your five rounds at this level today. Come back tomorrow.'],
  rate_limited: ['طلبات كثيرة في وقت قصير. انتظر لحظة وحاول مرة أخرى.', 'Too many requests at once. Wait a moment and try again.'],
  round_expired: ['انتهت مدة هذه الجولة. يمكنك بدء جولة جديدة.', 'This round has expired. You can start a new one.'],
  round_not_found: ['لم نجد هذه الجولة على هذا الجهاز.', 'This round isn’t on this device.'],
  round_complete: ['انتهت هذه الجولة.', 'This round is over.'],
  player_not_found: ['لا يوجد لاعب على هذا الجهاز.', 'There’s no player on this device.'],
  content_unavailable: ['هذا المستوى غير متاح الآن. جرّب مستوى آخر أو عد لاحقًا.', 'This level isn’t available right now. Try another level or come back later.'],
  too_many_rounds: ['جولة أخرى قيد الفتح. انتظر لحظة وحاول مرة أخرى.', 'Another round is opening. Wait a moment and try again.'],
  interrupted: ['انقطعت الجولة ولا يمكن متابعتها. تُحسب ضمن محاولات اليوم.', 'The round was interrupted and can’t continue. It counts as one of today’s rounds.'],
  unavailable: ['الدوري غير متاح الآن. حاول بعد قليل.', 'The League isn’t available right now. Try again soon.'],
};
export const problemText = (code) => PROBLEMS[code] ?? PROBLEMS.unavailable;

/* Why a finished round has no points (the server's reason codes). */
const REASONS = {
  too_fast: ['أسرع مما تسمح به اللعبة، فلم تُحتسب.', 'Faster than the game allows, so it wasn’t counted.'],
  too_slow: ['لم يطابق وقت الجولة إيقاع اللعبة، فلم تُحتسب.', 'The round’s time didn’t match the game’s pace, so it wasn’t counted.'],
  bad_clock: ['لم يطابق وقت الجولة إيقاع اللعبة، فلم تُحتسب.', 'The round’s time didn’t match the game’s pace, so it wasn’t counted.'],
  connection_lost: ['انقطع الاتصال أثناء الوردية، فلا نتيجة لها.', 'The connection dropped during the shift, so it has no result.'],
  after_close: ['انتهت الجولة بعد إغلاق المسابقة.', 'The round ended after the competition closed.'],
  unsolved: ['انتهت الجولة دون حل، فلا نتيجة لها.', 'The round ended unsolved, so it has no result.'],
  replaced: ['بدأت جولة أخرى فانتهت هذه.', 'Another round was started, so this one ended.'],
  expired: ['انتهت مدة الجولة.', 'The round ran out of time.'],
};
export const reasonText = (code) => REASONS[code] ?? ['لم تُحتسب هذه الجولة.', 'This round wasn’t counted.'];

