const boards = require("../database/leagueBoardRepository");

/*
  League daily publication (Stage F-1; migration 023; C63, C66; owner decisions RD-5 and P-3).
    publishMidnight  run by the Worker's 00:00 Riyadh trigger (cron "0 21 * * *"): takes today's copy.
    catchUp          run by the hourly upkeep: takes today's copy only if it is due and still missing (a failed
                     midnight run), stamped with its real time. The database decides "due" and "missing" under
                     one lock, so a late midnight run and the upkeep never both publish a day.
  Both report counts, the date and the copies' size only: never a player. The size is checked against the
  owner's storage limits for daily copies: an alert at 15 GB, a ceiling of 20 GB (P-3). Reaching either is
  reported, never acted on: nothing here deletes or shortens anything (RD-1, RD-4).
*/
const STORAGE_ALERT_BYTES = 15e9;
const STORAGE_CEILING_BYTES = 20e9;

function storageLevel(bytes) {
  if (bytes >= STORAGE_CEILING_BYTES) return "ceiling";
  if (bytes >= STORAGE_ALERT_BYTES) return "alert";
  return "ok";
}

async function run(pool, source) {
  const result = await boards.publish(pool, source);
  return { source, riyadhDate: result.riyadhDate, created: result.created, snapshotBytes: result.snapshotBytes, storage: storageLevel(result.snapshotBytes) };
}

module.exports = {
  publishMidnight: (pool) => run(pool, "midnight"),
  catchUp: (pool) => run(pool, "catch_up"),
  storageLevel,
  STORAGE_ALERT_BYTES,
  STORAGE_CEILING_BYTES,
};
