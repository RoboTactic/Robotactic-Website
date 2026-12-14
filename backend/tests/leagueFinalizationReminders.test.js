const test = require("node:test");
const assert = require("node:assert/strict");
const { finalizationReminders } = require("../services/leagueMaintenance");

// F-2a reminders (docs/league-f2a-decisions.md D47), from the finalisation status at a given time.
const H = 3_600_000;
const END = Date.parse("2027-01-07T21:00:00Z"); // 8 Jan 00:00 Riyadh
const CLOSED = END + 10 * 60_000;

test("a late closing copy is reported 30 minutes after the end, not before", () => {
  const pending = { results: "closing_pending", endsAt: new Date(END).toISOString() };
  assert.equal(finalizationReminders(pending, END + 29 * 60_000).closingOverdue, undefined);
  assert.equal(finalizationReminders(pending, END + 30 * 60_000).closingOverdue, true);
  assert.equal(finalizationReminders({ results: "live", endsAt: null }, END + 40 * 60_000).closingOverdue, undefined);
});

test("while provisional: one reminder a day from 24 hours after the closing copy (hourly runs)", () => {
  const status = { results: "provisional", closedAt: new Date(CLOSED).toISOString() };
  const runs = [];
  for (let hour = 0; hour < 24 * 4; hour += 1) if (finalizationReminders(status, CLOSED + hour * H + 7 * 60_000).finalPending) runs.push(hour);
  assert.deepEqual(runs, [24, 48, 72], "once a day, never before 24 hours");
  assert.equal(finalizationReminders(status, CLOSED + 23 * H + 59 * 60_000).finalPending, undefined);
});

test("no reminder once final, and never a closing alert after the closing copy", () => {
  assert.deepEqual(finalizationReminders({ results: "final", closedAt: new Date(CLOSED).toISOString(), endsAt: new Date(END).toISOString() }, CLOSED + 48 * H), { results: "final" });
  assert.equal(finalizationReminders({ results: "provisional", closedAt: new Date(CLOSED).toISOString(), endsAt: new Date(END).toISOString() }, CLOSED + 2 * H).closingOverdue, undefined);
});
