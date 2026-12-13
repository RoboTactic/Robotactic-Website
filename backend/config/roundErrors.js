// Error codes of server-held rounds → HTTP status for the routes that will use them. Messages stay
// generic: never a detail of the round, the database or the configuration.
const STATUS = Object.freeze({
  bad_request: 400, unknown_game: 404, unknown_level: 400, round_not_found: 404, round_expired: 410,
  round_complete: 409, replayed_action: 409, out_of_order: 409, bad_action: 422, too_many_actions: 413,
  content_unavailable: 503, not_configured: 503, storage_full: 503, storage_busy: 503, counter_missing: 503,
  round_invalid: 500, too_many_rounds: 429, pool_exhausted: 503, pool_key_unavailable: 503, pool_day_limit: 503, pool_busy: 503,
});
const MESSAGES = Object.freeze({
  bad_request: "The request is not valid.", unknown_game: "This game is not available.", unknown_level: "This level is not available.",
  round_not_found: "This round was not found.", round_expired: "This round has expired.", round_complete: "This round is over.",
  replayed_action: "This action was already received.", out_of_order: "An earlier action is missing.",
  bad_action: "This action is not allowed now.", too_many_actions: "This round has too many actions.",
  content_unavailable: "The round could not be prepared. Try again.",
  not_configured: "Rounds are not available right now.", storage_full: "Rounds are not available right now.",
  storage_busy: "Rounds are busy. Try again in a moment.", counter_missing: "Rounds are not available right now.",
  round_invalid: "This round cannot be continued.",
  too_many_rounds: "Finish or leave your other round first.",
  pool_exhausted: "This level is not available right now.", pool_key_unavailable: "This level is not available right now.",
  pool_day_limit: "This level is not available right now.", pool_busy: "This level is busy. Try again in a moment.",
});
// Codes the database functions raise (P0001 with the code as the message).
const STORE_CODES = Object.freeze(["bad_request", "round_not_found", "round_expired", "round_complete", "out_of_order",
  "not_configured", "storage_full", "storage_busy", "counter_missing",
  "too_many_rounds", "pool_exhausted", "pool_key_unavailable", "pool_day_limit", "pool_busy"]);

function roundProtocolError(code) {
  const known = Object.hasOwn(STATUS, code);
  const error = new Error(MESSAGES[known ? code : "bad_request"]);
  error.statusCode = known ? STATUS[code] : 400;
  error.roundCode = known ? code : "bad_request";
  return error;
}

module.exports = { roundProtocolError, STATUS, STORE_CODES };
