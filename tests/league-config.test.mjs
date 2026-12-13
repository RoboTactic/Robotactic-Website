import test from "node:test";
import assert from "node:assert/strict";
import { leagueConfigProblems } from "../scripts/leagueConfigCheck.mjs";

// G.2 decision 4: the deploy check refuses a League build flag that does not match the Worker's League switch.
const complete = { ENABLE_LEAGUE: "true", VITE_ENABLE_LEAGUE: "true", ROUND_CONTENT_KEY_VERSION: "1", CIRCUIT_POOL_KEY_ID: "p1", CIRCUIT_POOL_KEY_CHECK: "abcdefghijklmnop" };

test("League off on both sides, or fully configured on both: no problem", () => {
  assert.deepEqual(leagueConfigProblems({}), []);
  assert.deepEqual(leagueConfigProblems({ ENABLE_LEAGUE: "false", VITE_ENABLE_LEAGUE: "false" }), []);
  assert.deepEqual(leagueConfigProblems(complete), []);
});

test("a mismatch between the build flag and the Worker's League is refused, either way", () => {
  assert.match(leagueConfigProblems({ ...complete, VITE_ENABLE_LEAGUE: "false" }).join(), /VITE_ENABLE_LEAGUE \(false\) must equal ENABLE_LEAGUE \(true\)/);
  assert.match(leagueConfigProblems({ VITE_ENABLE_LEAGUE: "true" }).join(), /VITE_ENABLE_LEAGUE \(true\) must equal ENABLE_LEAGUE \(false\)/);
});

test("a League turned on with missing parts is refused", () => {
  const { CIRCUIT_POOL_KEY_ID: _id, ...missing } = complete;
  assert.match(leagueConfigProblems(missing).join(), /CIRCUIT_POOL_KEY_ID/);
  assert.match(leagueConfigProblems({ ...complete, ROUND_CONTENT_KEY_VERSION: "0" }).join(), /ROUND_CONTENT_KEY_VERSION/);
});
