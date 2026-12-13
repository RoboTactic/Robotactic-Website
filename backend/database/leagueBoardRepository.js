/*
  League boards and admin tools (migration 022): calls of the arcade_round functions, EXECUTE only.
  Refusals the admin should read come back as a status; anything else is a fault.
*/
const ms = (value) => (value === null || value === undefined ? null : Number(value));

async function board(pool, { game, level, deviceHash, limit }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_board($1::text, $2::text, $3::text, $4::integer)",
    [game, level, deviceHash, limit]);
  return rows.map((row) => ({ place: Number(row.place), nickname: row.nickname, hidden: row.hidden, points: Number(row.points),
    playTimeMs: ms(row.play_time_ms), you: row.is_you === true }));
}

async function players(pool, { query, limit }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_admin_players($1::text, $2::integer)", [query, limit]);
  return rows.map((row) => ({ playerId: row.player_id, nickname: row.nickname, hidden: row.hidden, createdAt: row.created_at, results: Number(row.results) }));
}

async function results(pool, { filter, limit }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_admin_results($1::text, $2::integer)", [filter, limit]);
  return rows.map((row) => ({ roundId: row.round_id, nickname: row.nickname, game: row.game, level: row.level, status: row.status,
    points: row.points, playTimeMs: row.play_time_ms, flags: row.flags, reason: row.reason, endedAt: row.ended_at,
    excludedAt: row.excluded_at, excludedReason: row.excluded_reason, isBest: row.is_best }));
}

const status = async (pool, sql, values) => (await pool.query(sql, values)).rows[0].status;
const setHidden = (pool, { adminRef, playerId, hidden }) =>
  status(pool, "SELECT * FROM arcade_round.league_admin_set_hidden($1::text, $2::uuid, $3::boolean)", [adminRef, playerId, hidden]);
const rename = (pool, { adminRef, playerId, nickname }) =>
  status(pool, "SELECT * FROM arcade_round.league_admin_rename($1::text, $2::uuid, $3::text)", [adminRef, playerId, nickname]);
const exclude = (pool, { adminRef, roundId, reason }) =>
  status(pool, "SELECT * FROM arcade_round.league_admin_exclude($1::text, $2::uuid, $3::text)", [adminRef, roundId, reason]);

async function audit(pool, { limit }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_admin_audit_list($1::integer)", [limit]);
  return rows.map((row) => ({ at: row.at, adminRef: row.admin_ref, action: row.action, nickname: row.nickname, roundId: row.round_id, detail: row.detail }));
}

module.exports = { board, players, results, setHidden, rename, exclude, audit };
