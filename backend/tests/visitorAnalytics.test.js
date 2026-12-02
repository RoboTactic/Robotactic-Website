const test = require("node:test");
const assert = require("node:assert/strict");
const { change, classifyAgent } = require("../services/visitorAnalyticsService");
const { networkKey } = require("../config/visitorAnalytics");

test("analytics treats the change as a visit difference and percentage of the previous period", () => {
  assert.deepEqual(change(125, 100), { status: "up", difference: 25, percent: 25 });
  assert.deepEqual(change(75, 100), { status: "down", difference: -25, percent: -25 });
  assert.deepEqual(change(25, 0), { status: "new", difference: 25, percent: null });
  assert.deepEqual(change(0, 0), { status: "same", difference: 0, percent: 0 });
  assert.deepEqual(change(100, null), { status: "insufficient" });
});

test("analytics classifies broad user-agent categories and shares a limiter within IPv6 networks", () => {
  assert.deepEqual(classifyAgent("Mozilla/5.0 (Linux; Android 14) Chrome/130.0"),
    { device: "tablet", browser: "chrome" });
  assert.deepEqual(classifyAgent("Mozilla/5.0 (Linux; Android 14; Mobile) Chrome/130.0 SamsungBrowser/26.0"),
    { device: "mobile", browser: "samsung" });
  assert.deepEqual(classifyAgent("Mozilla/5.0 (iPhone) Version/17.4 Mobile/1 Safari/605.1"),
    { device: "mobile", browser: "safari" });
  assert.equal(classifyAgent("Mozilla/5.0 HeadlessChrome/130.0"), null);
  const secret = "fixture-only";
  assert.equal(networkKey("2001:db8::1", secret), networkKey("2001:0db8:0:0:ffff::1", secret));
  assert.notEqual(networkKey("2001:db8:0:1::1", secret), networkKey("2001:db8::1", secret));
});
