/*
  The player's card, the daily challenge, the badges, the countdown and the celebration (owner request of 2026-12-20).
  Pure: no React, so the rules are tested on their own (playerCard.test.js). Nothing here changes points or places.
  `me` is GET /api/arcade/league/me's player: { nickname, best, today, streak, bestStreak, perfectRounds }.
*/
export const CHALLENGE_GOAL = 700;
const DAY_MS = 864e5;
const riyadhDay = (now) => Math.floor((now + 3 * 36e5) / DAY_MS); // UTC+3 all year

// Today's featured game: the listed games take turns, a new one at 00:00 Riyadh, the same for everyone.
export const challengeGame = (gameIds, now) => (gameIds.length ? gameIds[riyadhDay(now) % gameIds.length] : null);
export const challengeDone = (me, gameId) => (me?.today?.[gameId]?.best ?? 0) >= CHALLENGE_GOAL;
// Rounds left now over the listed games. levels: GET /league/status's rows (the server's weekly rule, migration 034).
export const roundsLeft = (levels, gameIds) => levels.reduce((sum, row) => sum + (gameIds.includes(row.game) ? row.attemptsLeft : 0), 0);

// Earned from finished rounds on the server, so a badge follows the player to another device.
const badge = (id, mark, need, value, name) => Object.freeze({ id, mark, need, value, name: Object.freeze(name) });
export const BADGES = Object.freeze([
  badge('streak-3', '3', 3, (me) => me.bestStreak, ['3 أيام متتالية', '3 days in a row']),
  badge('streak-7', '7', 7, (me) => me.bestStreak, ['7 أيام متتالية', '7 days in a row']),
  badge('perfect-1', '★', 1, (me) => me.perfectRounds, ['جولة كاملة: 1000 نقطة', 'A perfect round: 1000 points']),
  badge('perfect-10', '★10', 10, (me) => me.perfectRounds, ['10 جولات كاملة', '10 perfect rounds']),
]);
export const earnedBadges = (me) => (me ? BADGES.filter((item) => item.value(me) >= item.need) : []);
export const newBadges = (before, after) => (before ? earnedBadges(after).filter((item) => !earnedBadges(before).includes(item)) : []);

// What a round's place deserves. before: the place at the round's start, null with none, undefined when unknown.
export function celebrationFor(before, after) {
  if (!after || before === undefined) return null;
  if (after === 1 && before !== 1) return { kind: 'first', text: ['أنت في المركز الأول!', 'You’re in first place!'] };
  if (after <= 10 && (before === null || before > 10)) return { kind: 'top10', text: ['دخلت أفضل 10!', 'You’re in the Top 10!'] };
  if (before !== null && after < before) return { kind: 'up', text: [`صعدت من المركز ${before} إلى ${after}!`, `You moved up from ${before} to ${after}!`] };
  return null;
}

// Intl knows the Arabic plurals (يومان، 5 أيام، 12 يومًا).
const unit = (language, value, name) => new Intl.NumberFormat(language === 'en' ? 'en' : 'ar-u-nu-latn', { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
function span(ms, language) {
  const minutes = Math.max(1, Math.ceil(ms / 6e4));
  const days = Math.floor(minutes / 1440); const hours = Math.floor((minutes % 1440) / 60);
  const parts = days >= 3 ? [[days, 'day']] : days ? [[days, 'day'], [hours, 'hour']] : [[hours, 'hour'], [minutes % 60, 'minute']];
  return parts.filter(([value]) => value > 0).map(([value, name]) => unit(language, value, name)).join(language === 'en' ? ' ' : ' و');
}
// The countdown to the competition's start or end; null when neither is ahead.
export function countdownText({ startsAt, endsAt }, now, language) {
  const starts = Date.parse(startsAt); const ends = Date.parse(endsAt);
  if (now < starts) return language === 'en' ? `Starts in ${span(starts - now, language)}` : `تبدأ بعد ${span(starts - now, language)}`;
  if (now < ends) return language === 'en' ? `Ends in ${span(ends - now, language)}` : `تنتهي بعد ${span(ends - now, language)}`;
  return null;
}
