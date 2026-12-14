/*
  League upkeep (RELEASE-PLAN.md decision 3), run by the hourly scheduled trigger:
    cleanup_rounds              deletes server-held round state past expiry + retention_seconds (30 days).
                                League results and bests (league_rounds, league_bests) are not touched.
    release_stale_reservations  returns Circuit pool boards reserved but never opened for longer than
                                reservation_stale_seconds (10 min) to the pool; without it a player whose
                                open failed after the reservation could not reserve again.
    cleanup_rate_counters       deletes attempt counters older than a day.
    publication (catch-up)      takes today's leaderboard copy if it is due and still missing (RD-5); reports the
                                copies' size against the 15 GB alert and 20 GB ceiling (P-3).
    finalization                closing and official results (F-2a, migration 029): reports when the closing copy is
                                late (30 minutes after the end without it) and, while the results are provisional,
                                a once-a-day reminder from 24 hours after the closing copy (D47). Counts and times only.
  Each call is its own statement (its own transaction) in bounded batches, so one failing step (for example
  `not_configured` while the operator has not set the limits) never stops the others or the caller.
  → { rounds: { deleted, drift } | { error }, reservations: { released } | { error }, counters: { deleted } | { error },
      publication: { riyadhDate, created, snapshotBytes, storage } | { error } }.
  Only counts and error codes: never a round, a board or a player.
*/
const publication = require("./leaguePublicationService");
const boards = require("../database/leagueBoardRepository");

const HOUR_MS = 3_600_000;
const CLOSING_OVERDUE_MS = 30 * 60_000;      // the closing copy is due at ends_at + 10 minutes; late after 30
const FINAL_REMINDER_FROM_HOURS = 24;        // D47: a daily reminder from 24 hours after the closing copy

/*
  The F-2a reminders from the finalisation status, at time `now` (ms): closingOverdue once the end is 30 minutes past
  without a closing copy; finalPending in one hourly run a day (whole hours since closing ≥ 24 and a multiple of 24)
  while the results are provisional. Pure, tested on its own.
*/
function finalizationReminders(status, now) {
  const out = { results: status.results };
  if (status.results === "closing_pending" && status.endsAt && now - new Date(status.endsAt).getTime() >= CLOSING_OVERDUE_MS) out.closingOverdue = true;
  if (status.results === "provisional" && status.closedAt) {
    const hours = Math.floor((now - new Date(status.closedAt).getTime()) / HOUR_MS);
    out.hoursSinceClosing = hours;
    if (hours >= FINAL_REMINDER_FROM_HOURS && hours % 24 === 0) out.finalPending = true;
  }
  return out;
}

const BATCH = 500;
const MAX_ROUND_BATCHES = 4; // at most 2,000 rounds an hour; the rest wait for the next run

const codeOf = (error) => (error?.code === "P0001" && /^[a-z_]{1,40}$/.test(error.message) ? error.message : error?.code || "error");

async function runLeagueMaintenance(pool, now = Date.now()) {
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
  try {
    report.finalization = finalizationReminders(await boards.finalizationStatus(pool), now);
  } catch (error) { report.finalization = { error: codeOf(error) }; }
  return report;
}

module.exports = { runLeagueMaintenance, finalizationReminders };
