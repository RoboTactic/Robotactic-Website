const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { createApp } = require("../backend/app");
const { createToken, COOKIE_NAME } = require("../backend/middleware/authenticate");
const { analyticsConfig } = require("../backend/config/visitorAnalytics");
const { cleanup } = require("../backend/database/visitorAnalyticsRepository");

function clockedRuntime(pool) {
  let clock = "2027-01-01T21:10:00Z";
  return {
    time(value) { clock = value; },
    connect: () => pool.connect(),
    query(sql, params = []) {
      // All timestamps in one query use the same injected database clock.
      if (sql.includes("statement_timestamp()")) {
        const clockedSql = sql.replaceAll("statement_timestamp()", `($${params.length + 1}::timestamptz)`);
        return pool.query(clockedSql, [...params, clock]);
      }
      return pool.query(sql, params);
    },
  };
}

async function verifyAnalytics(pool, owner) {
  const runtime = clockedRuntime(pool);
  const secret = randomBytes(32).toString("hex");
  const config = analyticsConfig({ ANALYTICS_NETWORK_LIMIT: "24" });
  const origin = "http://localhost:5173";
  const { rows: [admin] } = await pool.query(`INSERT INTO public.admin_users(full_name,login_name,email,role_code,password_hash)
    VALUES ('Analytics fixture','analytics_fixture','fixture@example.invalid','super_admin','fixture-password-hash')
    RETURNING id, role_code, password_hash`);
  const { rows: [manager] } = await pool.query(`INSERT INTO public.admin_users(full_name,login_name,email,role_code,password_hash)
    VALUES ('Analytics manager','analytics_manager','manager@example.invalid','workshop_manager','fixture-password-hash')
    RETURNING id, role_code, password_hash`);
  const server = createApp({
    pool: runtime, authTokenSecret: secret, corsOrigins: [origin], analytics: config, nodeEnv: "development",
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const api = `http://127.0.0.1:${server.address().port}/api`;
  const cookie = account => `${COOKIE_NAME}=${createToken(account, secret)}`;
  const adminCookie = cookie(admin);
  const managerCookie = cookie(manager);
  const key = () => randomBytes(32).toString("hex");
  const post = (browserKey, page = "/", referral = "direct", campaign, agent = "Mozilla/5.0 (Windows NT 10.0) Chrome/146.0") =>
    fetch(`${api}/public/analytics/visits`, {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "User-Agent": agent },
      body: JSON.stringify({ key: browserKey, page, referral, campaign }),
    });
  const read = (range, session = adminCookie) =>
    fetch(`${api}/admin/visitor-analytics?${range}`, { headers: { Cookie: session } });
  const updateManagerPermissions = (session, permissions) => fetch(`${api}/admin/users/${manager.id}`, {
    method: "PATCH", headers: { Origin: origin, "Content-Type": "application/json", Cookie: session },
    body: JSON.stringify({ permissions }),
  });
  const report = async range => {
    const response = await read(range);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    for (const points of [data.series.points, data.hourly.points, data.daily, data.pages]) {
      assert.equal(points.reduce((total, point) => total + (point.visits || 0), 0), data.metrics.total.visits);
    }
    return data;
  };
  try {
    assert.equal((await fetch(`${api}/admin/visitor-analytics`)).status, 401);
    assert.equal((await read("range=today", managerCookie)).status, 403);
    const scopes = ["workshops", "visitor-analytics"];
    assert.equal((await updateManagerPermissions(managerCookie, scopes)).status, 403);
    assert.equal((await updateManagerPermissions(adminCookie, scopes)).status, 200);
    const delegated = await read("range=today", managerCookie);
    assert.equal(delegated.status, 200);
    assert.equal(delegated.headers.get("cache-control"), "no-store");
    assert.equal((await updateManagerPermissions(managerCookie, ["workshops"])).status, 403);
    assert.equal((await updateManagerPermissions(adminCookie, ["workshops"])).status, 200);
    assert.equal((await read("range=today", managerCookie)).status, 403);
    assert.equal((await read("range=custom&start=2027-02-29&end=2027-03-01")).status, 400);
    const empty = await report("range=today");
    assert.equal(empty.hasStarted, false);
    assert.ok(empty.series.points.every(point => point.state === "unavailable"));

    const browser = key();
    const parallel = await Promise.all(Array.from({ length: 6 }, () => post(browser)));
    assert.ok(parallel.every(response => response.status === 204));
    assert.equal((await post(browser, "/about", "search")).status, 204);
    assert.equal((await post(key(), "/contact", "direct", undefined, "Googlebot/2.1")).status, 204);
    assert.equal((await post(key(), "/dashboard")).status, 400);
    assert.equal((await post(key(), "/?test=1")).status, 400);
    assert.equal((await post(key(), "/workshops")).status, 204); // hidden in the fixture
    runtime.time("2027-01-01T21:39:59Z");
    assert.equal((await post(browser)).status, 204);
    const twoVisits = await report("range=today");
    assert.equal(twoVisits.metrics.total.visits, 2);
    assert.equal(twoVisits.metrics.search.visits, 1);
    assert.equal(twoVisits.series.points[0].state, "partial");
    assert.equal(twoVisits.series.points[0].visits, 2);
    runtime.time("2027-01-01T21:40:00Z");
    assert.equal((await post(browser, "/", "search", "public_pages")).status, 204);
    runtime.time("2027-01-01T22:10:00Z");
    const returned = await report("range=custom&start=2026-12-25&end=2027-01-02");
    assert.equal(returned.metrics.total.visits, 3);
    assert.equal(returned.metrics.tracked.visits, 1);
    assert.equal(returned.metrics.total.change.status, "insufficient");
    assert.equal(returned.daily[0].visits, null);
    assert.equal(returned.series.granularity, "day");
    assert.equal(returned.pages[0].page, "/");
    assert.equal(returned.pages[0].sources.tracked, 1);
    assert.deepEqual(returned.hourly.peak, { hour: 0, visits: 3 });

    runtime.time("2027-01-04T02:10:00Z");
    assert.equal((await post(key(), "/contact", "direct", "public_pages")).status, 204);
    runtime.time("2027-01-04T02:45:00Z");
    const today = await report("range=today");
    assert.equal(today.previous.end, "2027-01-03T02:30:00.000Z");
    assert.equal(today.through, "2027-01-04T02:30:00.000Z");
    assert.equal(today.metrics.tracked.change.status, "new");
    assert.equal(today.metrics.search.change.status, "same");
    assert.equal(today.series.points.find(point => point.visits === 0 && point.state === "covered").visits, 0);
    const weekly = await report("range=custom&start=2026-10-01&end=2027-01-04");
    assert.equal(weekly.series.granularity, "week");
    assert.equal(weekly.metrics.total.visits, 4);
    assert.equal((await report("range=all")).metrics.total.change.status, "insufficient");

    await owner.query("SET ROLE anon");
    try { await assert.rejects(owner.query("SELECT * FROM public.analytics_visits"), { code: "42501" }); }
    finally { await owner.query("RESET ROLE"); }
    // Rate limit is independent of the browser key and checked before collecting.
    let limited;
    for (let i = 0; i < 50; i++) {
      limited = await post(key(), "/dashboard");
      if (limited.status === 429) break;
    }
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "60");

    runtime.time("2027-01-06T02:00:00Z");
    await cleanup(runtime, { ...config, dedupDays: 1, aggregateDays: 1 });
    const retained = await report("range=all");
    assert.equal(retained.metrics.total.visits, 0);
    assert.equal(retained.firstDay, "2027-01-05");
    assert.equal((await pool.query("SELECT * FROM public.analytics_dedup")).rowCount, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

module.exports = { verifyAnalytics };
