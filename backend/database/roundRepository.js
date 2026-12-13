const { roundProtocolError, STORE_CODES } = require("../config/roundErrors");

// Calls the arcade_round.* functions (EXECUTE only; the runtime role cannot read the tables).
// The functions raise P0001 with a fixed code as the message and no row detail.
// Each call is one statement in its own transaction: never wrap two of them in one transaction.
function translate(error) {
  if (error?.code === "P0001" && STORE_CODES.includes(error.message)) return roundProtocolError(error.message);
  return error;
}

function createPostgresRoundStore(pool) {
  const call = async (sql, values) => {
    try { return (await pool.query(sql, values)).rows; }
    catch (error) { throw translate(error); }
  };

  return {
    /* → the round's expiry. */
    async create({ roundId, ownerKey, gameId, levelId, keyVersion, stateEnc, logHash, revealItems }) {
      const [row] = await call(
        "SELECT arcade_round.open_round($1::text, $2::uuid, $3::text, $4::text, $5::smallint, $6::bytea, $7::bytea, $8::text[]) AS expires_at",
        [ownerKey, roundId, gameId, levelId, keyVersion, stateEnc, logHash, revealItems]);
      return { expiresAt: row.expires_at };
    },

    /* The owner's live round as stored (the state is ciphertext), or round_not_found / round_expired. */
    async load(ownerKey, roundId) {
      const [row] = await call("SELECT * FROM arcade_round.load_round($1::text, $2::uuid)", [ownerKey, roundId]);
      return { gameId: row.game, levelId: row.level, n: row.n, keyVersion: row.key_version, logHash: row.log_hash,
        stateEnc: row.state_enc, done: row.done, result: row.result, expiresAt: row.expires_at };
    },

    /* Compare-and-set on expectedN. → the new action number, or out_of_order when another request got there first. */
    async commit({ ownerKey, roundId, expectedN, stateEnc, logHash, actions, revealItems, done, result }) {
      const [row] = await call(
        "SELECT arcade_round.commit_batch($1::text, $2::uuid, $3::integer, $4::bytea, $5::bytea, $6::jsonb, $7::text[], $8::boolean, $9::jsonb) AS n",
        [ownerKey, roundId, expectedN, stateEnc, logHash, JSON.stringify(actions), revealItems, done, result === null ? null : JSON.stringify(result)]);
      return { n: row.n };
    },

    /* Reserves a Circuit pool board for a round about to open. → its encrypted record, or a pool code. */
    async reserveBoard({ ownerKey, roundId, levelId, pick, keyIds }) {
      const [row] = await call(
        "SELECT * FROM arcade_round.reserve_circuit_board($1::text, $2::uuid, $3::text, $4::bigint, $5::text[])",
        [ownerKey, roundId, levelId, pick, keyIds]);
      return { boardId: row.board_id, keyId: row.key_id, level: levelId, dedupTag: row.dedup_tag, iv: row.iv, ct: row.ct, lowWater: row.low_water };
    },

    /* Opens a Circuit round on the board reserved for it, and marks the board used. → the round's expiry. */
    async createCircuit({ roundId, ownerKey, levelId, keyVersion, stateEnc, logHash, revealItems, boardId }) {
      const [row] = await call(
        "SELECT arcade_round.open_circuit_round($1::text, $2::uuid, $3::text, $4::smallint, $5::bytea, $6::bytea, $7::text[], $8::uuid) AS expires_at",
        [ownerKey, roundId, levelId, keyVersion, stateEnc, logHash, revealItems, boardId]);
      return { expiresAt: row.expires_at };
    },

    /* Sets aside the board reserved for this round because its record could not be used. */
    async quarantineBoard({ ownerKey, roundId, levelId, boardId, reason }) {
      await call("SELECT arcade_round.quarantine_reserved_board($1::text, $2::uuid, $3::text, $4::uuid, $5::text)",
        [ownerKey, roundId, levelId, boardId, reason]);
    },

    /* Returns reservations that were never opened to the pool (bounded). → how many. */
    async releaseStale(limit = 100) {
      const [row] = await call("SELECT arcade_round.release_stale_reservations($1::integer) AS released", [limit]);
      return { released: row.released };
    },

    /* Deletes rounds past expiry + retention (bounded). → { deleted, drift }. */
    async cleanup(limit = 100) {
      const [row] = await call("SELECT * FROM arcade_round.cleanup_rounds($1::integer)", [limit]);
      return { deleted: row.deleted, drift: row.drift };
    },
  };
}

module.exports = { createPostgresRoundStore };
