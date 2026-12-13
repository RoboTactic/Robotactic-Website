const { generatePlayerCode, formatPlayerCode, nicknameValid } = require("./playerIdentity");
const { playerError } = require("../config/playerErrors");
const repository = require("../database/playerRepository");

/*
  League players (RELEASE-PLAN.md stage C). Request bodies are checked here; the database checks again.
  A Player Code exists in plain form only inside `create`, and only its return value carries it.
*/
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnly = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const CODE_ATTEMPTS = 3;

function readNickname(body, keys) {
  if (!isPlainObject(body) || !hasOnly(body, keys) || typeof body.nickname !== "string" || body.nickname.length > 64) throw playerError("bad_request");
  return body.nickname.normalize("NFC");
}

/* → { player: { nickname }, playerCode } — the only response that ever contains the code. */
async function create(pool, identity, { deviceHash, networkKey }, body) {
  const nickname = readNickname(body, ["nickname"]);
  if (!nicknameValid(nickname)) throw playerError("nickname_invalid");
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const code = generatePlayerCode();
    const result = await repository.createPlayer(pool, { deviceHash, nickname, codeHash: identity.codeHash(code), networkKey });
    if (result === "code_collision") continue; // 80 random bits: practically never; draw again
    if (result.status !== "created") throw playerError(result.status);
    return { player: { nickname: result.nickname }, playerCode: formatPlayerCode(code) };
  }
  throw playerError("unavailable");
}

/* → { player: { nickname } } or player_not_found. Never the code. */
async function current(pool, deviceHash) {
  const player = deviceHash ? await repository.currentPlayer(pool, deviceHash) : null;
  if (!player) throw playerError("player_not_found");
  return { player: { nickname: player.nickname } };
}

/* Moves the player to this device. A wrong code and an unknown nickname give the same answer. */
async function restore(pool, identity, { deviceHash, networkKey }, body) {
  if (!isPlainObject(body) || !hasOnly(body, ["nickname", "playerCode"]) || typeof body.playerCode !== "string" || body.playerCode.length > 40) {
    throw playerError("bad_request");
  }
  const nickname = readNickname({ nickname: body.nickname }, ["nickname"]);
  // Always the same work: a malformed code is hashed too, and every attempt reaches the counters.
  const result = await repository.restorePlayer(pool, { deviceHash, nickname, codeHash: identity.codeHash(body.playerCode), networkKey });
  if (result.status !== "restored") throw playerError(result.status === "failed" ? "restore_failed" : result.status);
  return { player: { nickname: result.nickname } };
}

async function forget(pool, deviceHash) {
  if (deviceHash) await repository.forgetDevice(pool, deviceHash);
}

module.exports = { create, current, restore, forget };
