/*
  League boards (migration 023) and admin tools (migration 022): calls of the arcade_round functions, EXECUTE only.
  Refusals the admin should read come back as a status; anything else is a fault.
*/
const ms = (value) => (value === null || value === undefined ? null : Number(value));

// The copy the level boards show (migration 029: the latest that is not the official copy), where the competition
// stands now, and the results' state: live | closing_pending | provisional | final (docs/league-f2a-decisions.md §3).
async function latestPublication(pool) {
  const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.league_publication_latest()");
  const minute = row.publish_minute ?? 0; // no schedule yet: the default, 00:00 Riyadh
  return { publishedAt: row.published_at ?? null, source: row.source ?? null, windowState: row.window_state,
    publishTime: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
    kind: row.kind ?? null, results: row.results, finalizedAt: row.finalized_at ?? null };
}

// One game and level, ranked now until the closing copy, then from it (migration 031): places up to 10 (ties at 10th included) and this device's own row.
async function publishedBoard(pool, { game, level, deviceHash }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_published_board($1::text, $2::text, $3::text)", [game, level, deviceHash]);
  return rows.map((row) => ({ place: Number(row.place), nickname: row.nickname, hidden: row.hidden, deleted: row.deleted, points: row.points,
    playTimeMs: ms(row.play_time_ms), movement: row.movement, you: row.is_you === true }));
}

// One game ranked by its total (migration 033): the sum of each player's best result at each level; places up to 10
// (ties at 10th included) and this device's own row. Live until the closing copy, then that copy, then the official one.
async function publishedGameBoard(pool, { game, deviceHash }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_published_game_board($1::text, $2::text)", [game, deviceHash]);
  return rows.map((row) => ({ place: Number(row.place), nickname: row.nickname, hidden: row.hidden, deleted: row.deleted, points: row.total_points,
    playTimeMs: ms(row.play_time_ms), levelsPlayed: row.levels_played, movement: row.movement, you: row.is_you === true }));
}

// This device's player's own overall standing in a game (ranked now, as the boards); never another player's.
async function standing(pool, { game, deviceHash }) {
  const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.league_published_standing($1::text, $2::text)", [game, deviceHash]);
  if (row.status !== "ok") return { status: row.status };
  return { status: "ok", place: Number(row.place), totalPoints: row.total_points, playTimeMs: ms(row.play_time_ms), levelsPlayed: row.levels_played, movement: row.movement };
}

// This device's player's own card (migration 032), or null without a player. best: the best place on a game board
// (migration 033); its level is the player's strongest in that game.
async function playerSummary(pool, { deviceHash, now }) {
  const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.league_player_summary($1::text, $2::timestamptz)", [deviceHash, new Date(now).toISOString()]);
  if (!row) return null;
  return { nickname: row.nickname, best: row.best_place === null ? null : { place: Number(row.best_place), game: row.best_game, level: row.best_level },
    today: row.today, streak: row.streak, bestStreak: row.best_streak, perfectRounds: row.perfect_rounds };
}

// When the competition runs, and whether it does now (the website's countdown). Nulls until it is scheduled.
async function competitionWindow(pool) {
  const { rows: [row] } = await pool.query("SELECT starts_at, ends_at, COALESCE(now() >= starts_at AND now() < ends_at, false) AS open FROM arcade_round.league_admin_schedule()");
  return { open: row.open, startsAt: row.starts_at, endsAt: row.ends_at };
}

// Takes today's copy if it is due and missing (the trigger: scheduled | catch_up; the stored source is decided by
// the database). Counts and dates only.
async function publish(pool, source) {
  const { rows: [row] } = await pool.query("SELECT riyadh_date::text AS riyadh_date, published_at, created, snapshot_bytes, kind FROM arcade_round.league_publish($1::text)", [source]);
  return { riyadhDate: row.riyadh_date, publishedAt: row.published_at, created: row.created, snapshotBytes: Number(row.snapshot_bytes), kind: row.kind ?? null };
}

// The official podium of one game (migration 029): places 1–3, ties shared, frozen names. Empty before finalisation.
async function finalPodium(pool, { game }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_final_podium($1::text)", [game]);
  return rows.map((row) => ({ place: Number(row.place), nickname: row.nickname, hidden: row.hidden, deleted: row.deleted,
    totalPoints: row.total_points, playTimeMs: ms(row.play_time_ms) }));
}

const finalizationRecord = (row) => ({
  closingPublication: row.closing_pub_id === null ? null : Number(row.closing_pub_id),
  finalPublication: row.final_pub_id === null ? null : Number(row.final_pub_id),
  finalizedAt: row.finalized_at ?? null, finalizedBy: row.finalized_by ?? null, inputsChecksum: row.inputs_checksum ?? null,
});

// Where closing and finalisation stand (migration 029): state, times, record, and the review preview. Counts only.
async function finalizationStatus(pool) {
  const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.league_finalization_status()");
  return { results: row.results, endsAt: row.ends_at ?? null, graceEnd: row.grace_end ?? null, closingDueAt: row.closing_due_at ?? null,
    closedAt: row.closed_at ?? null, note: row.note ?? null, preview: row.preview ?? null, ...finalizationRecord(row) };
}

// The official finalisation (migration 029), with the client of the caller's transaction (the API writes the general
// audit row in the same transaction). → { status: done | already_finalized | not_closed | stale, …record }.
async function finalize(client, { adminRef, expectedClosing, note }) {
  const { rows: [row] } = await client.query("SELECT * FROM arcade_round.league_admin_finalize($1::text, $2::bigint, $3::text)", [adminRef, expectedClosing, note]);
  return { status: row.status, reconciliation: row.reconciliation ?? null, ...finalizationRecord(row) };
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

// Resets (migration 030), with the client of the caller's transaction. Counts of what was taken out, for the audit row.
async function resetPlayer(client, { adminRef, playerId }) {
  const { rows: [row] } = await client.query("SELECT * FROM arcade_round.league_admin_reset_player($1::text, $2::uuid)", [adminRef, playerId]);
  return { status: row.status, detail: { results: Number(row.results) } };
}
async function reset(client, { adminRef }) {
  const { rows: [row] } = await client.query("SELECT * FROM arcade_round.league_admin_reset($1::text)", [adminRef]);
  return { status: row.status, detail: { players: Number(row.players), results: Number(row.results), copies: Number(row.copies) } };
}
// → what came back, or the refusal (a reset that is not the newest one standing cannot be undone).
async function undoReset(client, { adminRef, resetId }) {
  const { rows: [row] } = await client.query("SELECT * FROM arcade_round.league_admin_undo_reset($1::text, $2::bigint)", [adminRef, resetId]);
  return { status: row.status, detail: { players: Number(row.players), results: Number(row.results), renamed: Number(row.renamed) } };
}
async function resets(pool) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_admin_resets()");
  return rows.map((row) => ({ resetId: Number(row.reset_id), kind: row.kind, nickname: row.nickname, adminRef: row.admin_ref, detail: row.detail,
    at: row.created_at, undoneAt: row.undone_at, canUndo: row.can_undo }));
}

async function audit(pool, { limit }) {
  const { rows } = await pool.query("SELECT * FROM arcade_round.league_admin_audit_list($1::integer)", [limit]);
  return rows.map((row) => ({ at: row.at, adminRef: row.admin_ref, action: row.action, nickname: row.nickname, roundId: row.round_id, detail: row.detail }));
}

module.exports = { playerSummary, competitionWindow, latestPublication, publishedBoard, publishedGameBoard, standing, publish, finalPodium, finalizationStatus, finalize, players, results, setHidden, rename, exclude, resetPlayer, reset, undoReset, resets, audit };
