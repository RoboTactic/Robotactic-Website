const { playerError } = require("../config/playerErrors");

// Calls the arcade_round player functions (EXECUTE only; the runtime role cannot read the tables).
// Refusals that must keep their attempt count come back as a status; P0001 errors carry a fixed code.
function translate(error) {
  if (error?.code === "P0001") {
    if (error.message === "bad_request") return playerError("bad_request");
    if (error.message === "code_collision") return "code_collision";
    return playerError("unavailable"); // not_configured, storage_busy: the service is unavailable
  }
  return error;
}

async function call(pool, sql, values) {
  try { return (await pool.query(sql, values)).rows; }
  catch (error) {
    const translated = translate(error);
    if (translated === "code_collision") return translated;
    throw translated;
  }
}

async function createPlayer(pool, { deviceHash, nickname, codeHash, networkKey }) {
  const rows = await call(pool, "SELECT status, nickname FROM arcade_round.create_player($1::text, $2::text, $3::bytea, $4::text)",
    [deviceHash, nickname, codeHash, networkKey]);
  return rows === "code_collision" ? rows : rows[0];
}

async function currentPlayer(pool, deviceHash) {
  const rows = await call(pool, "SELECT player_id, nickname FROM arcade_round.current_player($1::text)", [deviceHash]);
  return rows[0] ? { playerId: rows[0].player_id, nickname: rows[0].nickname } : null;
}

async function restorePlayer(pool, { deviceHash, nickname, codeHash, networkKey }) {
  const rows = await call(pool, "SELECT status, nickname FROM arcade_round.restore_player($1::text, $2::text, $3::bytea, $4::text)",
    [deviceHash, nickname, codeHash, networkKey]);
  return rows[0];
}

async function forgetDevice(pool, deviceHash) {
  await call(pool, "SELECT arcade_round.forget_device($1::text)", [deviceHash]);
}

module.exports = { createPlayer, currentPlayer, restorePlayer, forgetDevice };
