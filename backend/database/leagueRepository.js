const { roundProtocolError, STORE_CODES } = require("../config/roundErrors");

/*
  League rounds (migration 021): calls of the arcade_round League functions, EXECUTE only. Each call is
  one statement in its own transaction. Expected refusals come back as a status; store faults are
  P0001 with a fixed code as the message (round codes), translated here; anything else is a fault.
*/
function translate(error) {
  if (error?.code === "P0001" && STORE_CODES.includes(error.message)) return roundProtocolError(error.message);
  return error;
}
const call = async (pool, sql, values) => {
  try { return (await pool.query(sql, values)).rows; }
  catch (error) { throw translate(error); }
};
const ms = (value) => (value === null || value === undefined ? null : new Date(value).getTime());
const iso = (value) => (value === null || value === undefined ? null : new Date(value).toISOString());

async function openLeagueRound(pool, { deviceHash, roundId, gameId, levelId, keyVersion, stateEnc, logHash, revealItems, boardId, now }) {
  const [row] = await call(pool,
    "SELECT * FROM arcade_round.open_league_round($1::text, $2::uuid, $3::text, $4::text, $5::smallint, $6::bytea, $7::bytea, $8::text[], $9::uuid, $10::timestamptz)",
    [deviceHash, roundId, gameId, levelId, keyVersion, stateEnc, logHash, revealItems, boardId, iso(now)]);
  return { status: row.status, expiresAt: row.expires_at, attemptsLeft: row.attempts_left };
}

async function reserveLeagueBoard(pool, { deviceHash, roundId, levelId, pick, keyIds, now }) {
  const [row] = await call(pool,
    "SELECT * FROM arcade_round.reserve_league_board($1::text, $2::uuid, $3::text, $4::bigint, $5::text[], $6::timestamptz)",
    [deviceHash, roundId, levelId, pick, keyIds, iso(now)]);
  return { status: row.status, boardId: row.board_id, keyId: row.key_id, level: levelId, dedupTag: row.dedup_tag, iv: row.iv, ct: row.ct, lowWater: row.low_water };
}

async function quarantineLeagueBoard(pool, { deviceHash, roundId, levelId, boardId, reason }) {
  await call(pool, "SELECT arcade_round.quarantine_league_board($1::text, $2::uuid, $3::text, $4::uuid, $5::text)",
    [deviceHash, roundId, levelId, boardId, reason]);
}

/* The player's round as stored, with its League timing in milliseconds of the server's clock. */
async function loadLeagueRound(pool, { deviceHash, roundId }) {
  const [row] = await call(pool, "SELECT * FROM arcade_round.load_league_round($1::text, $2::uuid)", [deviceHash, roundId]);
  return {
    stored: { gameId: row.game, levelId: row.level, n: row.n, keyVersion: row.key_version, logHash: row.log_hash,
      stateEnc: row.state_enc, done: row.done, result: row.result, expiresAt: row.round_expires_at },
    league: {
      status: row.league_status, issuedAt: ms(row.issued_at), points: row.points, playTimeMs: row.play_time_ms, reason: row.reason,
      timing: { startedAt: ms(row.started_at), contactAt: ms(row.last_contact_at), pausedMs: Number(row.paused_ms),
        pausedSince: ms(row.paused_since), minRttMs: row.min_rtt_ms, shownMs: Number(row.shown_ms), mechMs: Number(row.mech_ms), flags: [] },
    },
  };
}

async function commitLeagueBatch(pool, { deviceHash, roundId, expectedN, stateEnc, logHash, actions, revealItems, done, result, league }) {
  const [row] = await call(pool,
    "SELECT * FROM arcade_round.commit_league_batch($1::text, $2::uuid, $3::integer, $4::bytea, $5::bytea, $6::jsonb, $7::text[], $8::boolean, $9::jsonb, $10::jsonb)",
    [deviceHash, roundId, expectedN, stateEnc, logHash, JSON.stringify(actions), revealItems, done,
      result === null ? null : JSON.stringify(result), JSON.stringify(league)]);
  return { status: row.status, n: row.n, resultStatus: row.result_status, resultReason: row.result_reason };
}

async function leagueStatus(pool, { deviceHash, now }) {
  return call(pool, "SELECT * FROM arcade_round.league_status($1::text, $2::timestamptz)", [deviceHash, iso(now)]);
}

module.exports = { openLeagueRound, reserveLeagueBoard, quarantineLeagueBoard, loadLeagueRound, commitLeagueBatch, leagueStatus, iso };
