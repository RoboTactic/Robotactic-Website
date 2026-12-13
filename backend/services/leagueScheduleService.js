const audit = require("../database/adminAuditRepository");
const { httpError } = require("../utils/httpError");

/*
  The competition schedule (owner approval of 2026-12-13): start, end and the daily leaderboard publication time,
  edited by Super Admin in the Dashboard (the router checks scope "league-schedule"; the database checks again).
  Riyadh time (Asia/Riyadh, UTC+3, no daylight saving, C12); stored as UTC instants.
  Approved rules kept (they win over a value typed in the Dashboard):
    - C41: the competition ends at 12:00 Riyadh. The end DATE is editable; its time is always 12:00.
    - C66: the leaderboards update at 00:00 Riyadh. The publication time is stored and the scheduler reads it,
      but only 00:00 is accepted until C66 is amended (one line: PUBLISH_TIMES).
    - C2/C36: saving the first schedule is Super Admin's explicit activation; a started competition keeps its
      start, a passed end is final (C42), an end never moves into the past (all checked in the database).
  Every change is written to the append-only admin audit log in the same transaction: old and new values, the
  acting Super Admin and the time. Changes and publications share one database lock, so they never interleave.
*/
const TIMEZONE = "Asia/Riyadh";
const OFFSET_MS = 3 * 60 * 60 * 1000;
const END_TIME = "12:00";            // C41
const PUBLISH_TIMES = ["00:00"];     // C66
// The approved schedule (2026-12-13 to the final day 2027-01-07, ending 12:00 per C41): offered until one is saved.
const DEFAULTS = Object.freeze({ startsAt: "2026-12-13T00:00:00+03:00", endsAt: "2027-01-07T12:00:00+03:00", publishTime: "00:00" });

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
  TIMEZONE, DEFAULTS, END_TIME, PUBLISH_TIMES,
  async get(pool) {
    const schedule = await current(pool);
    return { timezone: TIMEZONE, utcOffset: "+03:00", configured: Boolean(schedule), ...(schedule ?? DEFAULTS),
      defaults: DEFAULTS, endTime: END_TIME, publishTimes: PUBLISH_TIMES };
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
      throw httpError(422, "The competition ends at 12:00 Riyadh time (rule C41); choose the end date only.");
    }
    if (!PUBLISH_TIMES.includes(body.publishTime)) {
      throw httpError(422, "The leaderboards update at 00:00 Riyadh time (rule C66). Another time needs a specification change first.");
    }
    if (ends <= starts) throw httpError(422, STATUS.bad_window[1]);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const before = await current(client);
      const { rows: [row] } = await client.query("SELECT * FROM arcade_round.league_admin_set_schedule($1::timestamptz, $2::timestamptz, $3::integer)",
        [starts.toISOString(), ends.toISOString(), minuteOf(body.publishTime)]);
      if (row.status === "unchanged") { await client.query("COMMIT"); return { ...before, changed: false }; }
      if (row.status !== "done") { const [code, message] = STATUS[row.status] ?? [500, "Internal server error"]; throw httpError(code, message); }
      const after = { startsAt: starts.toISOString(), endsAt: ends.toISOString(), publishTime: body.publishTime };
      await audit.record(client, { actor: admin, action: "league_schedule_changed", targetType: "league_schedule", targetId: "competition",
        targetLabel: TIMEZONE, detail: { from: before, to: after } });
      await client.query("COMMIT");
      return { ...after, changed: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  },
};
