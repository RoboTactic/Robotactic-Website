const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { createApp } = require("../app");
const { createLeagueReadLimiter, LEAGUE_READS_PER_MINUTE } = require("../middleware/rateLimitLeagueReads");

// G.2 decision 7: 600 League reads a minute per network, on the server.
const SECRET = randomBytes(32).toString("hex");

test("the limiter allows 600 reads a minute per network, then refuses until the next minute", () => {
  let clock = Date.UTC(2027, 0, 10, 9, 0, 0);
  const limiter = createLeagueReadLimiter({ secret: SECRET, now: () => clock });
  assert.equal(LEAGUE_READS_PER_MINUTE, 600);
  for (let i = 0; i < 600; i += 1) assert.equal(limiter.take("198.51.100.7"), true, `read ${i + 1}`);
  assert.equal(limiter.take("198.51.100.7"), false, "the 601st read is refused");
  assert.equal(limiter.take("198.51.100.8"), true, "another network has its own budget");
  clock += 60_000;
  assert.equal(limiter.take("198.51.100.7"), true, "a new minute starts a new budget");
});

test("one IPv6 /64 is one network, so rotating interface addresses do not reset the limit", () => {
  const limiter = createLeagueReadLimiter({ secret: SECRET, limit: 2, now: () => 0 });
  assert.equal(limiter.take("2001:db8:1:2::1"), true);
  assert.equal(limiter.take("2001:db8:1:2:aaaa::9"), true);
  assert.equal(limiter.take("2001:db8:1:2:ffff:1:2:3"), false);
  assert.equal(limiter.take("2001:db8:1:3::1"), true, "another /64");
});

test("League reads through the app: 429 rate_limited with Retry-After past the limit; writes and other routes are not counted", async () => {
  let ip = "203.0.113.5";
  const app = createApp({ pool: null, getClientIp: () => ip, authTokenSecret: SECRET, corsOrigins: ["https://robotactic.example.com"], nodeEnv: "test", analytics: null,
    leagueReadLimiter: createLeagueReadLimiter({ secret: SECRET, limit: 3 }) });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    // Without League secrets the routes answer 503 unavailable, but reads still count against the limit.
    for (let i = 0; i < 3; i += 1) assert.equal((await fetch(`${base}/arcade/league/board?game=robo-snake&level=trainee`)).status, 503);
    const refused = await fetch(`${base}/arcade/league/standing?game=robo-snake`, { headers: { "X-Forwarded-For": "192.0.2.99" } });
    assert.equal(refused.status, 429, "a client-set header does not change the network");
    assert.equal(refused.headers.get("retry-after"), "60");
    assert.deepEqual(await refused.json(), { code: "rate_limited", message: "Too many requests. Try again in a moment." });
    assert.equal((await fetch(`${base}/arcade/league/rounds`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 503, "writes are not read-limited");
    assert.notEqual((await fetch(`${base}/health`)).status, 429, "other routes are not counted");
    ip = "203.0.113.150";
    assert.deepEqual(await (await fetch(`${base}/arcade/league/availability`)).json(), { available: false, open: false, startsAt: null, endsAt: null }, "no League secrets: not available");
    ip = "203.0.113.200";
    assert.equal((await fetch(`${base}/arcade/league/board?game=robo-snake&level=trainee`)).status, 503, "another network still reads");
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
