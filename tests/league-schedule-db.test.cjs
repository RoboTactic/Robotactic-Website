const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// The competition schedule (owner approval of 2026-12-13; migration 025), end to end: Super Admin only, validated
// against the approved rules (C41 end at 12:00, C66 publication at 00:00, C42 a passed end is final), audited in
// the same transaction, and read by the publication job. A disposable local PostgreSQL with every migration, the
// restricted runtime role and real admin sign-in. Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const migrations = fs.readdirSync(path.join(root, "backend/database/migrations")).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort();
const ORIGIN = "http://127.0.0.1:5999";
const PLAYER_SECRET = "fixture-only-player-identity-secret-32-bytes!";
const ROUND_SECRET = "fixture-only-round-content-secret-32-bytes!!";

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("Competition schedule: Super Admin only, approved rules enforced, audited, read by the publication job", { timeout: 300_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-schedule-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const ownerPassword = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  fs.writeFileSync(passwordFile, ownerPassword, { mode: 0o600 });
  let started = false; let owner; let pool; let server;
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=60`, "-w", "start"]);
    owner = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password: ownerPassword, database: "postgres", ssl: false });
    await owner.connect();
    await owner.query("CREATE ROLE anon; CREATE ROLE authenticated;");
    await owner.query(readSql("schema.sql"));
    await owner.query(readSql("createRuntimeRole.sql"));
    await owner.query(readSql("createArcadeFaceLabOwner.sql"));
    await owner.query(readSql("createArcadeRoundOwner.sql"));
    for (const name of migrations) await owner.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
    await owner.query(readSql("runtimePermissions.sql"));
    await owner.query(`ALTER ROLE robotactic_app LOGIN PASSWORD '${appPassword}'`);
    const { hashPassword } = require("../backend/utils/passwords");
    const passwords = { super: randomBytes(18).toString("base64url"), manager: randomBytes(18).toString("base64url") };
    await owner.query(`INSERT INTO admin_users (full_name, login_name, role_code, password_hash) VALUES
      ('Fixture Super', 'fixture_super', 'super_admin', $1), ('Fixture Manager', 'fixture_manager', 'competition_manager', $2)`,
    [await hashPassword(passwords.super), await hashPassword(passwords.manager)]);
    const asRoundOwner = async (sql, values) => { await owner.query("SET ROLE arcade_round_owner"); try { return await owner.query(sql, values); } finally { await owner.query("RESET ROLE"); } };

    const { createRoundKeys } = require("../backend/services/roundKeys");
    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 10 });
    const { createApp } = require("../backend/app");
    const app = createApp({ pool, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "test", analytics: null,
      playerIdentitySecret: PLAYER_SECRET, roundKeys: createRoundKeys({ secrets: { 1: ROUND_SECRET }, current: 1 }) });
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const request = async (method, route, { body, cookie, origin = ORIGIN } = {}) => {
      const headers = {};
      if (origin) headers.Origin = origin;
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(base + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null, raw: text, cache: response.headers.get("cache-control"), setCookie: response.headers.get("set-cookie") };
    };
    const login = async (loginName, password) => (await request("POST", "/auth/login", { body: { login_name: loginName, password } })).setCookie.split(";")[0];
    const cookies = { super: await login("fixture_super", passwords.super), manager: await login("fixture_manager", passwords.manager) };
    const auditRows = async () => (await owner.query("SELECT actor_login, action, target_type, target_id, detail FROM admin_audit_log WHERE action = 'league_schedule_changed' ORDER BY id")).rows;
    const put = (who, body, origin) => request("PUT", "/admin/league/schedule", { cookie: cookies[who], body, origin });
    // The approved schedule (C85, v1.29): start 2026-12-13 00:00 Riyadh; final day 2027-01-07, so the end is 2027-01-08 00:00.
    const approved = { startsAt: "2026-12-13T00:00:00+03:00", endsAt: "2027-01-08T00:00:00+03:00", publishTime: "00:00", confirm: true };

    await t.test("only Super Admin reads or changes the schedule", async () => {
      assert.equal((await request("GET", "/admin/league/schedule")).status, 401);
      assert.equal((await request("GET", "/admin/league/schedule", { cookie: cookies.manager })).status, 403);
      assert.equal((await put("manager", approved)).status, 403, "a Competition Manager cannot change it");
      assert.equal((await put("super", approved, "https://evil.example.com")).status, 403, "a foreign origin is refused");
      assert.equal((await auditRows()).length, 0);
    });

    await t.test("before activation: not configured, the approved schedule offered, Riyadh time shown", async () => {
      const { body } = await request("GET", "/admin/league/schedule", { cookie: cookies.super });
      assert.deepEqual([body.data.configured, body.data.timezone, body.data.utcOffset, body.data.endTime, body.data.publishStepMinutes, body.data.finalDay, body.data.activatedAt],
        [false, "Asia/Riyadh", "+03:00", "00:00", 5, "2027-01-07", null]);
      assert.deepEqual(body.data.defaults, { startsAt: "2026-12-13T00:00:00+03:00", endsAt: "2027-01-08T00:00:00+03:00", publishTime: "00:00", finalDay: "2027-01-07" });
    });

    await t.test("invalid schedules are refused and change nothing", async () => {
      const cases = [
        [{ ...approved, confirm: undefined }, 400],
        [{ ...approved, extra: 1 }, 400],
        [{ ...approved, startsAt: "13/12/2026" }, 422],
        [{ ...approved, endsAt: "2027-01-08T00:00:00" }, 422, "an offset is required"],
        [{ ...approved, endsAt: "2027-02-30T00:00:00+03:00" }, 422, "no such date"],
        [{ ...approved, endsAt: "2027-01-07T12:00:00+03:00" }, 422, "C41 v1.29: the end is 00:00 after the final day"],
        [{ ...approved, endsAt: "2027-01-07T23:59:00+03:00" }, 422],
        [{ ...approved, endsAt: "2027-01-08T00:00:00Z" }, 422, "00:00 UTC is 03:00 Riyadh"],
        [{ ...approved, publishTime: "06:07" }, 422, "C66 v1.29: 5-minute steps"],
        [{ ...approved, publishTime: "24:00" }, 422],
        [{ ...approved, publishTime: "6:00" }, 422],
        [{ ...approved, endsAt: "2026-12-12T00:00:00+03:00" }, 422, "end before start"],
      ];
      for (const [body, status, label] of cases) assert.equal((await put("super", body)).status, status, label ?? JSON.stringify(body));
      assert.equal((await request("GET", "/admin/league/schedule", { cookie: cookies.super })).body.data.configured, false);
      assert.equal((await auditRows()).length, 0);
    });

    await t.test("saving the approved schedule activates it and is audited with the old and new values", async () => {
      const saved = await put("super", approved);
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body.data, { startsAt: "2026-12-12T21:00:00.000Z", endsAt: "2027-01-07T21:00:00.000Z", publishTime: "00:00", finalDay: "2027-01-07", changed: true });
      const [row] = await auditRows();
      assert.deepEqual([row.actor_login, row.target_type, row.target_id, row.detail.from], ["fixture_super", "league_schedule", "competition", null]);
      assert.deepEqual(row.detail.to, { startsAt: "2026-12-12T21:00:00.000Z", endsAt: "2027-01-07T21:00:00.000Z", publishTime: "00:00" });
      assert.equal((await put("super", approved)).body.data.changed, false, "the same values: no audit row");
      assert.equal((await auditRows()).length, 1);
      const shown = (await request("GET", "/admin/league/schedule", { cookie: cookies.super })).body.data;
      assert.deepEqual([shown.configured, shown.startsAt, shown.endsAt, shown.finalDay], [true, "2026-12-12T21:00:00.000Z", "2027-01-07T21:00:00.000Z", "2027-01-07"]);
      assert.ok(shown.activatedAt && Math.abs(Date.parse(shown.activatedAt) - Date.now()) < 60_000, "activation is the first save, now: never backdated");
    });

    await t.test("a started competition keeps its start; the end date can still move (before it passes)", async () => {
      const moved = await put("super", { ...approved, startsAt: "2026-12-14T00:00:00+03:00" });
      assert.equal(moved.status, 409);
      assert.equal((await auditRows()).length, 1, "refused: no audit row");
      const later = await put("super", { ...approved, endsAt: "2027-01-09T00:00:00+03:00" });
      assert.equal(later.status, 200);
      assert.equal(later.body.data.finalDay, "2027-01-08");
      const last = (await auditRows()).at(-1);
      assert.deepEqual([last.detail.from.endsAt, last.detail.to.endsAt], ["2027-01-07T21:00:00.000Z", "2027-01-08T21:00:00.000Z"]);
      assert.equal((await put("super", approved)).status, 200, "back to the approved end");
    });

    await t.test("the publication time is configurable, audited, and used by the scheduler (C66 v1.29)", async () => {
      const changed = await put("super", { ...approved, publishTime: "06:05" });
      assert.deepEqual([changed.status, changed.body.data.publishTime], [200, "06:05"]);
      const last = (await auditRows()).at(-1);
      assert.deepEqual([last.actor_login, last.detail.from.publishTime, last.detail.to.publishTime], ["fixture_super", "00:00", "06:05"]);
      assert.equal((await request("GET", "/admin/league/schedule", { cookie: cookies.super })).body.data.publishTime, "06:05", "persisted");
      assert.equal((await request("GET", "/arcade/league/board?game=robo-snake&level=trainee", { origin: null })).body.publishTime, "06:05", "shown on the public board");
      // The scheduler (simulated days inside the window): nothing at 06:04, the day's copy at 06:05, never twice.
      const at = (iso) => owner.query("SET ROLE arcade_round_owner").then(() => owner.query("SELECT riyadh_date::text AS d, created FROM arcade_round.league_publish_at('scheduled', $1::timestamptz)", [iso])).finally(() => owner.query("RESET ROLE"));
      assert.equal((await at("2026-12-20T06:04:59+03:00")).rows[0].created, false);
      assert.deepEqual((await at("2026-12-20T06:05:00+03:00")).rows[0], { d: "2026-12-20", created: true });
      assert.equal((await at("2026-12-20T06:10:00+03:00")).rows[0].created, false);
      const source = (await owner.query("SELECT source FROM arcade_round.league_publications WHERE riyadh_date = '2026-12-20'")).rows[0].source;
      assert.equal(source, "scheduled");
      // The database refuses a time outside 5-minute steps too (migration 026).
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_admin_set_schedule($1::timestamptz, $2::timestamptz, 7)", ["2026-12-13T00:00:00+03:00", "2027-01-08T00:00:00+03:00"]), /bad_request/);
      assert.equal((await put("super", approved)).status, 200, "back to 00:00");
    });

    await t.test("the boundary: rounds open through 7 January 23:59:59.999 Riyadh and are refused from 8 January 00:00", async () => {
      for (const [name, value] of Object.entries({ league_open_per_minute: 100, owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 1000 })) {
        await asRoundOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
      }
      const device = randomBytes(32).toString("hex");
      await asRoundOwner("INSERT INTO arcade_round.players (nickname, nickname_key, code_hash, device_hash) VALUES ('Boundary', arcade_round.nickname_key('Boundary'), $1, $2)", [randomBytes(32), device]);
      const open = async (iso, level) => (await pool.query("SELECT status FROM arcade_round.open_league_round($1, $2::uuid, 'robo-pairs', $3, 1::smallint, $4, $5, '{}', NULL, $6::timestamptz)",
        [device, randomUUID(), level, randomBytes(64), randomBytes(32), iso])).rows[0].status;
      assert.equal(await open("2026-12-12T23:59:59.999+03:00", "trainee"), "competition_closed", "before the start");
      assert.equal(await open("2026-12-13T00:00:00+03:00", "trainee"), "opened", "the start instant is inside");
      assert.equal(await open("2027-01-07T23:59:59.999+03:00", "engineer"), "opened", "the whole final day is inside");
      assert.equal(await open("2027-01-08T00:00:00+03:00", "expert"), "competition_closed", "the end instant is outside (C13)");
      // The last daily copy is 7 January's (it holds results up to 6 January); no daily copy is taken for 8 January.
      // The final day's results reach the closing copy at 8 January 00:10 (migration 029; league-finalization-db).
      const pub = async (iso) => { await owner.query("SET ROLE arcade_round_owner"); try { return (await owner.query("SELECT created FROM arcade_round.league_publish_at('scheduled', $1::timestamptz)", [iso])).rows[0].created; } finally { await owner.query("RESET ROLE"); } };
      assert.equal(await pub("2027-01-07T00:00:00+03:00"), true);
      assert.equal(await pub("2027-01-08T00:00:00+03:00"), false);
    });

    await t.test("the publication job reads the saved schedule and publishes today once", async () => {
      const first = (await pool.query("SELECT riyadh_date::text AS d, created FROM arcade_round.league_publish('scheduled')")).rows[0];
      const today = (await owner.query("SELECT arcade_round.pool_day(now())::text AS d")).rows[0].d;
      assert.deepEqual(first, { d: today, created: true }, "the schedule's 00:00 today has passed inside the window");
      assert.equal((await pool.query("SELECT created FROM arcade_round.league_publish('scheduled')")).rows[0].created, false, "never twice a day");
      const source = (await owner.query("SELECT source FROM arcade_round.league_publications WHERE riyadh_date = $1", [today])).rows[0].source;
      assert.ok(["scheduled", "catch_up"].includes(source));
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
