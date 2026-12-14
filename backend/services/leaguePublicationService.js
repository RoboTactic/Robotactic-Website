const boards = require("../database/leagueBoardRepository");

/*
  League daily publication (Stage F-1; migration 023; C63, C66; owner decisions RD-5 and P-3).
    publishScheduled run by the Worker every 5 minutes (its 5-minute cron): takes today's copy once the schedule's
                     publication time has come (Dashboard; default 00:00 Riyadh, C66).
    catchUp          run by the hourly upkeep: the same check, a second path if the periodic trigger failed.
  From the end (F-2a, migration 029) the same check takes, once, the provisional closing copy at ends_at + 10 minutes
  (kind 'closing'); never a daily copy after the end.
  The database decides "due", "missing" and the stored source (scheduled within 10 minutes of the due time, else
  catch_up, stamped with the real time) under one lock, so no two runs ever publish a day.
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
  return { source, kind: result.kind, riyadhDate: result.riyadhDate, created: result.created, snapshotBytes: result.snapshotBytes, storage: storageLevel(result.snapshotBytes) };
}

module.exports = {
  publishScheduled: (pool) => run(pool, "scheduled"),
  catchUp: (pool) => run(pool, "catch_up"),
  storageLevel,
  STORAGE_ALERT_BYTES,
  STORAGE_CEILING_BYTES,
};
