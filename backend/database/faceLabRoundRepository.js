const { ERRORS, faceLabError } = require("../config/faceLab");

// Calls the arcade.facelab_* functions (EXECUTE only; the runtime role cannot read the table).
// The functions raise P0001 with a fixed Face Lab code as the message and no row detail.
function translate(error) {
  if (error?.code === "P0001" && Object.hasOwn(ERRORS, error.message)) return faceLabError(error.message);
  return error;
}

async function call(pool, sql, values) {
  try { return (await pool.query(sql, values)).rows; }
  catch (error) { throw translate(error); }
}

async function createRound(pool, sessionHash, level) {
  const [row] = await call(pool,
    "SELECT new_round_id, start_choice FROM arcade.facelab_create_round($1::text, $2::text)", [sessionHash, level]);
  return { roundId: row.new_round_id, startRobot: row.start_choice.map(Number) };
}

async function check(pool, sessionHash, roundId, checkNumber, robot) {
  const [row] = await call(pool,
    "SELECT arcade.facelab_check($1::text, $2::uuid, $3::integer, $4::smallint[]) AS correct",
    [sessionHash, roundId, checkNumber, robot]);
  return Number(row.correct);
}

async function getRound(pool, sessionHash, roundId, level) {
  const [row] = await call(pool,
    "SELECT start_choice, check_history FROM arcade.facelab_get_round($1::text, $2::uuid, $3::text)",
    [sessionHash, roundId, level]);
  return {
    startRobot: row.start_choice.map(Number),
    history: row.check_history.map((entry) => ({ robot: entry.robot.map(Number), correct: Number(entry.correct) })),
  };
}

module.exports = { createRound, check, getRound };
