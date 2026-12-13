/*
  League boards (migration 023) and admin tools (migration 022): calls of the arcade_round functions, EXECUTE only.
  Refusals the admin should read come back as a status; anything else is a fault.
*/
const ms = (value) => (value === null || value === undefined ? null : Number(value));

// The latest daily copy (migration 023): its time and source, and where the competition stands now.
async function latestPublication(pool) {
  const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.league_publication_latest()");
  const minute = row.publish_minute ?? 0; // no schedule yet: the default, 00:00 Riyadh
  return { publishedAt: row.published_at ?? null, source: row.source ?? null, windowState: row.window_state,
    publishTime: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}` };
}

// One game and level of the latest copy: places up to 10 (ties at 10th included) and this device's own row.
async function publishedBoard(pool, { game, level, deviceHash }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_published_board($1::text, $2::text, $3::text)", [game, level, deviceHash]);
  return rows.map((row) => ({ place: Number(row.place), nickname: row.nickname, hidden: row.hidden, deleted: row.deleted, points: row.points,
    playTimeMs: ms(row.play_time_ms), movement: row.movement, you: row.is_you === true }));
}

// This device's player's own overall standing in a game (latest copy); never another player's.
async function standing(pool, { game, deviceHash }) {
  const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.league_published_standing($1::text, $2::text)", [game, deviceHash]);
  if (row.status !== "ok") return { status: row.status };
  return { status: "ok", place: Number(row.place), totalPoints: row.total_points, playTimeMs: ms(row.play_time_ms), levelsPlayed: row.levels_played, movement: row.movement };
}

// Takes today's copy if it is due and missing (the trigger: scheduled | catch_up; the stored source is decided by
// the database). Counts and dates only.
async function publish(pool, source) {
  const { rows: [row] } = await pool.query("SELECT riyadh_date::text AS riyadh_date, published_at, created, snapshot_bytes FROM arcade_round.league_publish($1::text)", [source]);
  return { riyadhDate: row.riyadh_date, publishedAt: row.published_at, created: row.created, snapshotBytes: Number(row.snapshot_bytes) };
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
// `db` may be a client inside the caller's transaction (the exclusion and its general audit row commit together).
const exclude = (db, { adminRef, roundId, reason }) =>
  status(db, "SELECT * FROM arcade_round.league_admin_exclude($1::text, $2::uuid, $3::text)", [adminRef, roundId, reason]);

async function audit(pool, { limit }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_admin_audit_list($1::integer)", [limit]);
  return rows.map((row) => ({ at: row.at, adminRef: row.admin_ref, action: row.action, nickname: row.nickname, roundId: row.round_id, detail: row.detail }));
}

module.exports = { latestPublication, publishedBoard, standing, publish, players, results, setHidden, rename, exclude, audit };
