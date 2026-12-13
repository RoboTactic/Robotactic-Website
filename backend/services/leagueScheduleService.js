const audit = require("../database/adminAuditRepository");
const { httpError } = require("../utils/httpError");

/*
  The competition schedule (owner approval of 2026-12-13): start, end and the daily leaderboard publication time,
  edited by Super Admin in the Dashboard (the router checks scope "league-schedule"; the database checks again).
  Riyadh time (Asia/Riyadh, UTC+3, no daylight saving, C12); stored as UTC instants.
  Rules (specification v1.29):
    - C41 (amended): the Dashboard sets the competition's FINAL DAY; the competition runs through it, so the end
      instant (exclusive, C13) is 00:00 Riyadh of the following day. The approved final day 2027-01-07 ends at
      2027-01-08 00:00 Riyadh.
    - C66 (amended): the daily publication time is chosen here, HH:MM Riyadh in 5-minute steps (the publication
      check runs every 5 minutes); default 00:00. The database stores it and the scheduler publishes from it.
    - C2/C36/C89: saving the first schedule is Super Admin's explicit activation, recorded in the audit log; nothing
      before activation counts and nothing is back-filled. A started competition keeps its start, a passed end is
      final (C42), an end never moves into the past (all checked in the database).
  Every change is written to the append-only admin audit log in the same transaction: old and new values, the
  acting Super Admin and the time. Changes and publications share one database lock, so they never interleave.
*/
const TIMEZONE = "Asia/Riyadh";
const OFFSET_MS = 3 * 60 * 60 * 1000;
const END_TIME = "00:00";            // C41 (v1.29): the end is 00:00 Riyadh after the final day
const PUBLISH_STEP_MINUTES = 5;      // C66 (v1.29): the publication check runs every 5 minutes
// The approved schedule (start 2026-12-13, final day 2027-01-07, C85): offered until one is saved.
const DEFAULTS = Object.freeze({ startsAt: "2026-12-13T00:00:00+03:00", endsAt: "2027-01-08T00:00:00+03:00", publishTime: "00:00" });
// The last day inside the competition (Riyadh date): the date of the last moment before the (exclusive) end.
const finalDayOf = (endsAt) => riyadh(new Date(new Date(endsAt).getTime() - 1)).slice(0, 10);

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const riyadh = (date) => new Date(date.getTime() + OFFSET_MS).toISOString(); // "YYYY-MM-DDTHH:MM:SS.sssZ" in Riyadh wall time
const riyadhTime = (date) => riyadh(date).slice(11, 16);
const toIso = (date) => (date ? new Date(date).toISOString() : null);
const minuteOf = (time) => { const [, h, m] = TIME.exec(time); return Number(h) * 60 + Number(m); };
const timeOf = (minute) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

function instant(value, field) {
  if (typeof value !== "string" || !ISO.test(value)) throw httpError(422, `${field} must be a date and time with its UTC offset.`);
  const date = new Date(value);
  // A real calendar date and time: JavaScript would roll 2027-02-30 over to 2 March, so read it back in its own offset.
  const zone = value.endsWith("Z") ? 0 : (value.at(-6) === "-" ? -1 : 1) * (Number(value.slice(-5, -3)) * 60 + Number(value.slice(-2)));
  const local = Number.isNaN(date.getTime()) ? "" : new Date(date.getTime() + zone * 60_000).toISOString();
  if (!local || local.slice(0, 16) !== value.slice(0, 16)) throw httpError(422, `${field} is not a valid date and time.`);
  return date;
}

// When the competition was activated: the first saved schedule (C2, C89), from the audit log. null: not yet.
async function activatedAt(db) {
  const { rows: [row] } = await db.query("SELECT min(at) AS at FROM admin_audit_log WHERE action = 'league_schedule_changed' AND detail->'from' = 'null'::jsonb");
  return row?.at ? new Date(row.at).toISOString() : null;
}

async function current(db) {
  const { rows: [row] } = await db.query("SELECT * FROM arcade_round.league_admin_schedule()");
  return row.configured ? { startsAt: toIso(row.starts_at), endsAt: toIso(row.ends_at), publishTime: timeOf(row.publish_minute) } : null;
}

const STATUS = {
  bad_window: [422, "The end must be after the start."],
  start_locked: [409, "The competition has started; its start can no longer change."],
  end_locked: [409, "The competition has ended; its end can no longer change (C42)."],
  end_in_past: [422, "The end cannot be in the past."],
};

module.exports = {
  TIMEZONE, DEFAULTS, END_TIME, PUBLISH_STEP_MINUTES,
  async get(pool) {
    const schedule = await current(pool);
    const shown = schedule ?? DEFAULTS;
    return { timezone: TIMEZONE, utcOffset: "+03:00", configured: Boolean(schedule), ...shown, finalDay: finalDayOf(shown.endsAt),
      activatedAt: schedule ? await activatedAt(pool) : null, defaults: { ...DEFAULTS, finalDay: finalDayOf(DEFAULTS.endsAt) },
      endTime: END_TIME, publishStepMinutes: PUBLISH_STEP_MINUTES };
  },
  async update(pool, admin, body) {
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !["startsAt", "endsAt", "publishTime", "confirm"].includes(key))) {
      throw httpError(400, "Provide startsAt, endsAt, publishTime and confirm only.");
    }
    if (body.confirm !== true) throw httpError(400, "Confirm the change.");
    const starts = instant(body.startsAt, "startsAt");
    const ends = instant(body.endsAt, "endsAt");
    if (typeof body.publishTime !== "string" || !TIME.test(body.publishTime)) throw httpError(422, "publishTime must be HH:MM (Riyadh time).");
    if (riyadhTime(ends) !== END_TIME || ends.getUTCSeconds() !== 0 || ends.getUTCMilliseconds() !== 0) {
      throw httpError(422, "The end must be 00:00 Riyadh time, the start of the day after the final day (rule C41); choose the final day only.");
    }
    if (minuteOf(body.publishTime) % PUBLISH_STEP_MINUTES !== 0) {
      throw httpError(422, "publishTime must be in 5-minute steps (rule C66), for example 00:00, 06:05 or 23:55.");
    }
    if (ends <= starts) throw httpError(422, STATUS.bad_window[1]);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const before = await current(client);
      const { rows: [row] } = await client.query("SELECT * FROM arcade_round.league_admin_set_schedule($1::timestamptz, $2::timestamptz, $3::integer)",
        [starts.toISOString(), ends.toISOString(), minuteOf(body.publishTime)]);
      if (row.status === "unchanged") { await client.query("COMMIT"); return { ...before, finalDay: finalDayOf(before.endsAt), changed: false }; }
      if (row.status !== "done") { const [code, message] = STATUS[row.status] ?? [500, "Internal server error"]; throw httpError(code, message); }
      const after = { startsAt: starts.toISOString(), endsAt: ends.toISOString(), publishTime: body.publishTime };
      await audit.record(client, { actor: admin, action: "league_schedule_changed", targetType: "league_schedule", targetId: "competition",
        targetLabel: TIMEZONE, detail: { from: before, to: after } });
      await client.query("COMMIT");
      return { ...after, finalDay: finalDayOf(after.endsAt), changed: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  },
};
