const { roundProtocolError } = require("./roundErrors");

// League round errors: { code, message }. The round codes of roundErrors.js, plus the League's own.
// Messages are generic; the screens word them per code. No answer names another player or a reason
// a result was set aside beyond its code.
const LEAGUE = Object.freeze({
  player_not_found: [404, "No player on this device."],
  origin_not_allowed: [403, "Request origin is not allowed."],
  competition_closed: [403, "The competition is not open."],
  attempts_exhausted: [429, "No competitive rounds left at this level today."],
  rate_limited: [429, "Too many requests. Try again in a moment."],
  unavailable: [503, "The League is not available right now."],
});

function leagueError(code) {
  if (!Object.hasOwn(LEAGUE, code)) return roundProtocolError(code);
  const [statusCode, message] = LEAGUE[code];
  const error = new Error(message);
  error.statusCode = statusCode;
  error.roundCode = code;
  return error;
}

module.exports = { leagueError, LEAGUE_CODES: Object.freeze(Object.keys(LEAGUE)) };
