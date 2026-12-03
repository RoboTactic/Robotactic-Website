const { FACE_LAB_LEVELS, MAX_CHECKS, faceLabError } = require("../config/faceLab");
const rounds = require("../database/faceLabRoundRepository");

// Validates Face Lab requests before they reach the database (which validates again).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnly = (value, keys) => Object.keys(value).every((key) => keys.includes(key));

function readLevel(level) {
  if (typeof level !== "string" || !Object.hasOwn(FACE_LAB_LEVELS, level)) throw faceLabError("bad_request");
  return level;
}

function readRoundId(roundId) {
  if (typeof roundId !== "string" || !UUID.test(roundId)) throw faceLabError("bad_request");
  return roundId.toLowerCase();
}

// Any robot shape is accepted here as long as it fits one level; the database checks it against
// the round's own level. Check number 61 is let through so the round answers 423 check_limit.
function readCheck(body) {
  if (!isPlainObject(body) || !hasOnly(body, ["checkNumber", "robot"])) throw faceLabError("bad_request");
  const { checkNumber, robot } = body;
  if (!Number.isInteger(checkNumber) || checkNumber < 1 || checkNumber > MAX_CHECKS + 1) throw faceLabError("bad_request");
  const fits = Array.isArray(robot) && Object.values(FACE_LAB_LEVELS).some((counts) => robot.length === counts.length
    && robot.every((option, part) => Number.isInteger(option) && option >= 0 && option < counts[part]));
  if (!fits) throw faceLabError("bad_request");
  return { checkNumber, robot: [...robot] };
}

async function createRound(pool, sessionHash, body) {
  if (!isPlainObject(body) || !hasOnly(body, ["level"])) throw faceLabError("bad_request");
  return rounds.createRound(pool, sessionHash, readLevel(body.level));
}

async function check(pool, sessionHash, roundId, body) {
  const id = readRoundId(roundId);
  const { checkNumber, robot } = readCheck(body);
  return { correct: await rounds.check(pool, sessionHash, id, checkNumber, robot) };
}

async function getRound(pool, sessionHash, roundId, query) {
  if (!isPlainObject(query) || !hasOnly(query, ["level"])) throw faceLabError("bad_request");
  return rounds.getRound(pool, sessionHash, readRoundId(roundId), readLevel(query.level));
}

module.exports = { createRound, check, getRound, readCheck };
