// Face Lab (RoboTactic Arcade). Options per part, in part order; a robot is sent as option indexes.
// Must match arcade.facelab_option_counts (migrations 013 and 017) and FACELAB_LEVELS in the game.
const FACE_LAB_LEVELS = Object.freeze({
  trainee: Object.freeze([3, 3, 3]),
  engineer: Object.freeze([4, 4, 4, 4]),
  expert: Object.freeze([5, 5, 5, 5, 5]),
  master: Object.freeze([6, 6, 6, 6, 6]),
  legend: Object.freeze([7, 7, 7, 7, 7]),
});

const MAX_CHECKS = 60;
const SESSION_COOKIE = "rt_arcade_sid";
const SESSION_TTL_SECONDS = 24 * 60 * 60;
const ROUND_TTL_SECONDS = 2 * 60 * 60;
// Per client-network key and minute [Proposed default].
const LIMITS = Object.freeze({ roundsPerMinute: 20, checksPerMinute: 60 });

// Every Face Lab error is { code, message }. Messages are generic; the game words them per code.
const ERRORS = Object.freeze({
  bad_request: [400, "The request is not valid."],
  origin_not_allowed: [403, "Request origin is not allowed."],
  round_not_found: [404, "This round was not found."],
  round_expired: [410, "This round has expired."],
  check_conflict: [409, "This check number was already used for a different robot."],
  out_of_order: [409, "Checks must be sent in order."],
  repeat_robot: [409, "This robot was already checked."],
  round_solved: [409, "This round is already solved."],
  check_limit: [423, "This round has used all of its checks."],
  too_fast: [429, "Checks are too close together."],
  rate_limited: [429, "Too many requests. Try again later."],
  unavailable: [503, "Face Lab is unavailable right now."],
});

function faceLabError(code) {
  const [statusCode, message] = ERRORS[code] || ERRORS.unavailable;
  const error = new Error(message);
  error.statusCode = statusCode;
  error.faceLabCode = ERRORS[code] ? code : "unavailable";
  return error;
}

module.exports = {
  FACE_LAB_LEVELS, MAX_CHECKS, SESSION_COOKIE, SESSION_TTL_SECONDS, ROUND_TTL_SECONDS, LIMITS, ERRORS, faceLabError,
};
