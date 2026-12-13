// League player errors: { code, message }. Messages are generic; the screens word them per code.
// restore_failed is the one answer for an unknown nickname and for a wrong Player Code.
const ERRORS = Object.freeze({
  bad_request: [400, "The request is not valid."],
  origin_not_allowed: [403, "Request origin is not allowed."],
  nickname_invalid: [422, "This nickname cannot be used."],
  nickname_taken: [409, "This nickname is taken."],
  already_registered: [409, "This device already has a player."],
  device_has_player: [409, "This device already has a player."],
  player_not_found: [404, "No player on this device."],
  restore_failed: [401, "The nickname or Player Code is not right."],
  rate_limited: [429, "Too many attempts. Try again later."],
  unavailable: [503, "Players are not available right now."],
});

function playerError(code) {
  const [statusCode, message] = ERRORS[code] || ERRORS.unavailable;
  const error = new Error(message);
  error.statusCode = statusCode;
  error.playerCode = ERRORS[code] ? code : "unavailable";
  return error;
}

module.exports = { ERRORS, playerError };
