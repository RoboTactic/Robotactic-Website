/*
  League upkeep (RELEASE-PLAN.md decision 3), run by the hourly scheduled trigger:
    cleanup_rounds              deletes server-held round state past expiry + retention_seconds (30 days).
                                League results and bests (league_rounds, league_bests) are not touched.
    release_stale_reservations  returns Circuit pool boards reserved but never opened for longer than
                                reservation_stale_seconds (10 min) to the pool; without it a player whose
                                open failed after the reservation could not reserve again.
    cleanup_rate_counters       deletes attempt counters older than a day.
    publication (catch-up)      takes today's leaderboard copy if the 00:00 Riyadh run failed (RD-5); reports the
                                copies' size against the 15 GB alert and 20 GB ceiling (P-3).
  Each call is its own statement (its own transaction) in bounded batches, so one failing step (for example
  `not_configured` while the operator has not set the limits) never stops the others or the caller.
  → { rounds: { deleted, drift } | { error }, reservations: { released } | { error }, counters: { deleted } | { error },
      publication: { riyadhDate, created, snapshotBytes, storage } | { error } }.
  Only counts and error codes: never a round, a board or a player.
*/
const publication = require("./leaguePublicationService");

const BATCH = 500;
const MAX_ROUND_BATCHES = 4; // at most 2,000 rounds an hour; the rest wait for the next run

const codeOf = (error) => (error?.code === "P0001" && /^[a-z_]{1,40}$/.test(error.message) ? error.message : error?.code || "error");

async function runLeagueMaintenance(pool) {
  const report = {};
  try {
    let deleted = 0;
    let drift = false;
    for (let batch = 0; batch < MAX_ROUND_BATCHES; batch += 1) {
      const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.cleanup_rounds($1::integer)", [BATCH]);
      deleted += row.deleted;
      drift = drift || row.drift;
      if (row.deleted < BATCH) break;
    }
    report.rounds = { deleted, drift };
  } catch (error) { report.rounds = { error: codeOf(error) }; }
  try {
    const { rows: [row] } = await pool.query("SELECT arcade_round.release_stale_reservations($1::integer) AS released", [BATCH]);
    report.reservations = { released: row.released };
  } catch (error) { report.reservations = { error: codeOf(error) }; }
  try {
    const { rows: [row] } = await pool.query("SELECT arcade_round.cleanup_rate_counters($1::integer) AS deleted", [5000]);
    report.counters = { deleted: row.deleted };
  } catch (error) { report.counters = { error: codeOf(error) }; }
  try {
    const { riyadhDate, created, snapshotBytes, storage } = await publication.catchUp(pool);
    report.publication = { riyadhDate, created, snapshotBytes, storage };
  } catch (error) { report.publication = { error: codeOf(error) }; }
  return report;
}

module.exports = { runLeagueMaintenance };
