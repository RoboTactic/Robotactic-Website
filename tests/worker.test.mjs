import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const bundle = fileURLToPath(new URL("../frontend/.cloudflare/output/v0/workers/default/bundle/index.js", import.meta.url));
const assets = fileURLToPath(new URL("../frontend/.cloudflare/output/v0/workers/default/assets/", import.meta.url));
const runtime = { compatibilityDate: "2026-11-09", compatibilityFlags: ["nodejs_compat"], modules: true };
const createRuntime = (options, withAssets = false) => {
  const config = convertV4MiniflareOptions(options);
  if (withAssets) {
    config.workers[0].config.assets = { directory: assets, hasUserWorker: true,
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api", "/api/*"] };
    config.workers[0].config.env.ASSETS = { type: "assets" };
  }
  return new Miniflare(config);
};

test("Workers HTTP adapter preserves API routing, authorization, body limits and safe failures", async () => {
  const mf = createRuntime({ ...runtime, scriptPath: bundle, bindings: {
    AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"),
    CORS_ORIGINS: "https://robotactic.example.com",
    HYPERDRIVE: { connectionString: "unused-in-these-tests" },
  }, ratelimits: {
    LOGIN_RATE_LIMITER: { namespace_id: "1001", simple: { limit: 5, period: 60 } },
    ADMIN_RATE_LIMITER: { namespace_id: "1002", simple: { limit: 60, period: 60 } },
    ANALYTICS_NETWORK_LIMITER: { namespace_id: "1003", simple: { limit: 2, period: 60 } },
    ANALYTICS_GLOBAL_LIMITER: { namespace_id: "1004", simple: { limit: 30, period: 60 } },
  } }, true);
  try {
    for (const path of ["/", "/dashboard", "/dashboard/visitor-analytics", "/dashboard/visitor-analytics/",
      "/dashboard/%76isitor-analytics"]) {
      const response = await mf.dispatchFetch(`https://robotactic.example.com${path}`, { headers: { Accept: "text/html" } });
      assert.equal(response.status, 200);
      assert.match(await response.text(), /id="root"/);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    }
    assert.equal((await mf.dispatchFetch("https://robotactic.example.com/logo/robotactic-mark-white.png")).status, 200);
    const responses = await Promise.all(Array.from({ length: 4 }, () => mf.dispatchFetch("https://robotactic.example.com/api/health")));
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal((await response.json()).status, "ok");
    }
    assert.equal((await mf.dispatchFetch("https://robotactic.example.com/api/admin/users")).status, 401);
    const report = await mf.dispatchFetch("https://robotactic.example.com/api/admin/visitor-analytics");
    assert.equal(report.status, 401);
    assert.equal(report.headers.get("cache-control"), "no-store");
    for (const status of [400, 400, 429]) {
      const response = await mf.dispatchFetch("https://robotactic.example.com/api/public/analytics/visits", {
        method: "POST", headers: { Origin: "https://robotactic.example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ key: randomBytes(32).toString("hex"), page: "/invalid", referral: "direct" }),
      });
      assert.equal(response.status, status);
    }
    const missing = await mf.dispatchFetch("https://robotactic.example.com/api/missing");
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get("content-type"), /application\/json/);
    assert.equal((await mf.dispatchFetch("https://robotactic.example.com/api/auth/login", {
      method: "POST", headers: { Origin: "https://untrusted.example.com", "Content-Type": "application/json" }, body: "{}",
    })).status, 403);
    assert.equal((await mf.dispatchFetch("https://robotactic.example.com/api/auth/login", {
      method: "POST", headers: { Origin: "https://robotactic.example.com", "Content-Type": "application/json" }, body: "{",
    })).status, 400);
    assert.equal((await mf.dispatchFetch("https://robotactic.example.com/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: "x".repeat(110_000) }),
    })).status, 413);
    const compressed = gzipSync("{}");
    for (const [body, status] of [
      [compressed, 404],
      [Buffer.concat([compressed, Buffer.from("invalid-trailing-bytes")]), 400],
    ]) {
      const response = await mf.dispatchFetch("https://robotactic.example.com/api/missing", {
        method: "POST", headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" }, body,
      });
      assert.equal(response.status, status);
      assert.match(response.headers.get("content-type"), /application\/json/);
    }
    assert.equal((await mf.dispatchFetch("https://robotactic.example.com/api/health")).status, 200);
    for (let i = 0; i < 5; i++) await mf.dispatchFetch("https://robotactic.example.com/api/auth/login", { method: "POST" });
    const limited = await mf.dispatchFetch("https://robotactic.example.com/api/auth/login", { method: "POST" });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "60");
  } finally { await mf.dispose(); }

  // Face Lab on the Worker: unavailable without ARCADE_SESSION_SECRET (or with a short one), and
  // reachable with it (an untrusted origin is then refused by the route, not by a missing secret).
  const faceLab = async (bindings, origin) => {
    const worker = createRuntime({ ...runtime, scriptPath: bundle, bindings: {
      AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), CORS_ORIGINS: "https://robotactic.example.com",
      HYPERDRIVE: { connectionString: "unused-in-these-tests" }, ...bindings } }, true);
    try {
      const response = await worker.dispatchFetch("https://robotactic.example.com/api/arcade/face-lab/rounds", {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ level: "trainee" }) });
      return [response.status, (await response.json()).code];
    } finally { await worker.dispose(); }
  };
  assert.deepEqual(await faceLab({}, "https://untrusted.example.com"), [503, "unavailable"]);
  assert.deepEqual(await faceLab({ ARCADE_SESSION_SECRET: "too-short" }, "https://untrusted.example.com"), [503, "unavailable"]);
  assert.deepEqual(await faceLab({ ARCADE_SESSION_SECRET: randomBytes(32).toString("hex") }, "https://untrusted.example.com"), [403, "origin_not_allowed"]);

  // League players on the Worker: unavailable without PLAYER_IDENTITY_SECRET (or with a short one), reachable with it.
  const players = async (bindings, origin) => {
    const worker = createRuntime({ ...runtime, scriptPath: bundle, bindings: {
      AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), CORS_ORIGINS: "https://robotactic.example.com",
      HYPERDRIVE: { connectionString: "unused-in-these-tests" }, ...bindings } }, true);
    try {
      const response = await worker.dispatchFetch("https://robotactic.example.com/api/arcade/players", {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ nickname: "Layan" }) });
      assert.equal(response.headers.get("cache-control"), "no-store");
      return [response.status, (await response.json()).code];
    } finally { await worker.dispose(); }
  };
  assert.deepEqual(await players({}, "https://untrusted.example.com"), [503, "unavailable"]);
  assert.deepEqual(await players({ PLAYER_IDENTITY_SECRET: "too-short" }, "https://untrusted.example.com"), [503, "unavailable"]);
  assert.deepEqual(await players({ PLAYER_IDENTITY_SECRET: randomBytes(32).toString("hex") }, "https://untrusted.example.com"), [403, "origin_not_allowed"]);

  // League rounds on the Worker: unavailable without both PLAYER_IDENTITY_SECRET and ROUND_CONTENT_SECRET;
  // with them, the origin and the player's device cookie are checked before any database work.
  const league = async (bindings, origin, route = "/api/arcade/league/rounds") => {
    const worker = createRuntime({ ...runtime, scriptPath: bundle, bindings: {
      AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), CORS_ORIGINS: "https://robotactic.example.com",
      HYPERDRIVE: { connectionString: "unused-in-these-tests" }, ...bindings } }, true);
    try {
      const response = await worker.dispatchFetch(`https://robotactic.example.com${route}`, {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ game: "robo-pairs", level: "trainee" }) });
      assert.equal(response.headers.get("cache-control"), "no-store");
      return [response.status, (await response.json()).code];
    } finally { await worker.dispose(); }
  };
  const both = { LEAGUE_ENABLED: "true", PLAYER_IDENTITY_SECRET: randomBytes(32).toString("hex"), ROUND_CONTENT_SECRET: randomBytes(32).toString("hex") };
  assert.deepEqual(await league({}, "https://robotactic.example.com"), [503, "unavailable"]);
  assert.deepEqual(await league({ PLAYER_IDENTITY_SECRET: both.PLAYER_IDENTITY_SECRET }, "https://robotactic.example.com"), [503, "unavailable"]);
  assert.deepEqual(await league({ ...both, ROUND_CONTENT_SECRET: "too-short" }, "https://robotactic.example.com"), [503, "unavailable"]);
  assert.deepEqual(await league(both, "https://untrusted.example.com"), [403, "origin_not_allowed"]);
  assert.deepEqual(await league(both, "https://robotactic.example.com"), [404, "player_not_found"]);
  // G.2 decision 4: secrets without the build's LEAGUE_ENABLED (a mismatch) fail safe: unavailable, and the
  // availability answer the website reads is false; with both, true.
  const { LEAGUE_ENABLED: _flag, ...secretsOnly } = both;
  assert.deepEqual(await league(secretsOnly, "https://robotactic.example.com"), [503, "unavailable"]);
  const available = async (bindings) => {
    const worker = createRuntime({ ...runtime, scriptPath: bundle, bindings: {
      AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), CORS_ORIGINS: "https://robotactic.example.com",
      HYPERDRIVE: { connectionString: "unused-in-these-tests" }, ...bindings } }, true);
    try {
      const response = await worker.dispatchFetch("https://robotactic.example.com/api/arcade/league/availability");
      return response.status === 200 ? (await response.json()).available : response.status;
    }
    finally { await worker.dispose(); }
  };
  assert.equal(await available({}), false);
  assert.equal(await available(secretsOnly), false);
  assert.equal(await available({ LEAGUE_ENABLED: "true", PLAYER_IDENTITY_SECRET: both.PLAYER_IDENTITY_SECRET }), false, "flag without the round secret");
  // A configured League without its read-limit binding (decision 7) fails closed: 503, which the website reads as
  // "not available". With the binding (declared with the League in cloudflare.config.ts) the answer is true; this
  // runtime cannot provide a rate-limit binding, so that case is tested on the Node app (league-boards-db).
  assert.equal(await available(both), 503);

  // The hourly trigger: League upkeep runs only with the League configured, and a database it cannot reach
  // makes each upkeep step report an error code instead of failing the run (analytics off here to isolate it).
  const scheduled = async (cron, bindings) => {
    const worker = createRuntime({ ...runtime, scriptPath: bundle, bindings: {
      AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), CORS_ORIGINS: "https://robotactic.example.com", ANALYTICS_TIMEZONE: "not a zone!",
      HYPERDRIVE: { connectionString: "postgresql://nobody@127.0.0.1:9/none" }, ...bindings } });
    try { return (await (await worker.getWorker()).scheduled({ cron })).outcome; } finally { await worker.dispose(); }
  };
  const leagueOn = { LEAGUE_ENABLED: "true", ROUND_CONTENT_SECRET: randomBytes(32).toString("hex") };
  assert.equal(await scheduled("17 * * * *", {}), "ok");
  assert.equal(await scheduled("17 * * * *", leagueOn), "ok", "upkeep, the catch-up included, reports errors without failing");
  // The 5-minute publication check only publishes the leaderboards: nothing to do without the League; a database
  // it cannot reach fails the run (logged), and the next check or the hourly catch-up takes the copy (RD-5).
  assert.equal(await scheduled("*/5 * * * *", {}), "ok");
  assert.notEqual(await scheduled("*/5 * * * *", leagueOn), "ok");

  const unconfigured = createRuntime({ ...runtime, scriptPath: bundle });
  try {
    const response = await unconfigured.dispatchFetch("https://robotactic.example.com/api/health");
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { message: "Service temporarily unavailable." });
  } finally { await unconfigured.dispose(); }
});

test("Workers scrypt verifies an existing Node-generated password hash", async () => {
  const password = randomBytes(24).toString("hex");
  const salt = randomBytes(16).toString("hex");
  const mf = createRuntime({ ...runtime, bindings: {
    PASSWORD: password, SALT: salt, EXPECTED: scryptSync(password, salt, 64).toString("hex"),
  }, script: `import { scrypt, timingSafeEqual } from "node:crypto";
    import { promisify } from "node:util";
    export default { async fetch(request, env) {
      const actual = await promisify(scrypt)(env.PASSWORD, env.SALT, 64);
      return Response.json({ matches: timingSafeEqual(Buffer.from(actual), Buffer.from(env.EXPECTED, "hex")) });
    } };` });
  try { assert.deepEqual(await (await mf.dispatchFetch("https://test.example.com/")).json(), { matches: true }); }
  finally { await mf.dispose(); }
});
