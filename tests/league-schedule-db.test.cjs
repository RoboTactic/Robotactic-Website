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
    const approved = { startsAt: "2026-12-13T00:00:00+03:00", endsAt: "2027-01-07T12:00:00+03:00", publishTime: "00:00", confirm: true };

    await t.test("only Super Admin reads or changes the schedule", async () => {
      assert.equal((await request("GET", "/admin/league/schedule")).status, 401);
      assert.equal((await request("GET", "/admin/league/schedule", { cookie: cookies.manager })).status, 403);
      assert.equal((await put("manager", approved)).status, 403, "a Competition Manager cannot change it");
      assert.equal((await put("super", approved, "https://evil.example.com")).status, 403, "a foreign origin is refused");
      assert.equal((await auditRows()).length, 0);
    });

    await t.test("before activation: not configured, the approved schedule offered, Riyadh time shown", async () => {
      const { body } = await request("GET", "/admin/league/schedule", { cookie: cookies.super });
      assert.deepEqual([body.data.configured, body.data.timezone, body.data.utcOffset, body.data.endTime, body.data.publishTimes],
        [false, "Asia/Riyadh", "+03:00", "12:00", ["00:00"]]);
      assert.deepEqual(body.data.defaults, { startsAt: "2026-12-13T00:00:00+03:00", endsAt: "2027-01-07T12:00:00+03:00", publishTime: "00:00" });
    });

    await t.test("invalid schedules are refused and change nothing", async () => {
      const cases = [
        [{ ...approved, confirm: undefined }, 400],
        [{ ...approved, extra: 1 }, 400],
        [{ ...approved, startsAt: "13/12/2026" }, 422],
        [{ ...approved, endsAt: "2027-01-07T12:00:00" }, 422, "an offset is required"],
        [{ ...approved, endsAt: "2027-02-30T12:00:00+03:00" }, 422],
        [{ ...approved, endsAt: "2027-01-07T18:00:00+03:00" }, 422, "C41: the end is at 12:00"],
        [{ ...approved, publishTime: "06:00" }, 422, "C66: 00:00"],
        [{ ...approved, publishTime: "24:00" }, 422],
        [{ ...approved, endsAt: "2026-12-12T12:00:00+03:00" }, 422, "end before start"],
      ];
      for (const [body, status, label] of cases) assert.equal((await put("super", body)).status, status, label ?? JSON.stringify(body));
      assert.equal((await request("GET", "/admin/league/schedule", { cookie: cookies.super })).body.data.configured, false);
      assert.equal((await auditRows()).length, 0);
    });

    await t.test("saving the approved schedule activates it and is audited with the old and new values", async () => {
      const saved = await put("super", approved);
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body.data, { startsAt: "2026-12-12T21:00:00.000Z", endsAt: "2027-01-07T09:00:00.000Z", publishTime: "00:00", changed: true });
      const [row] = await auditRows();
      assert.deepEqual([row.actor_login, row.target_type, row.target_id, row.detail.from], ["fixture_super", "league_schedule", "competition", null]);
      assert.deepEqual(row.detail.to, { startsAt: "2026-12-12T21:00:00.000Z", endsAt: "2027-01-07T09:00:00.000Z", publishTime: "00:00" });
      assert.equal((await put("super", approved)).body.data.changed, false, "the same values: no audit row");
      assert.equal((await auditRows()).length, 1);
      const shown = (await request("GET", "/admin/league/schedule", { cookie: cookies.super })).body.data;
      assert.deepEqual([shown.configured, shown.startsAt, shown.endsAt], [true, "2026-12-12T21:00:00.000Z", "2027-01-07T09:00:00.000Z"]);
    });

    await t.test("a started competition keeps its start; the end date can still move (before it passes)", async () => {
      const moved = await put("super", { ...approved, startsAt: "2026-12-14T00:00:00+03:00" });
      assert.equal(moved.status, 409);
      assert.equal((await auditRows()).length, 1, "refused: no audit row");
      const later = await put("super", { ...approved, endsAt: "2027-01-08T12:00:00+03:00" });
      assert.equal(later.status, 200);
      const last = (await auditRows()).at(-1);
      assert.deepEqual([last.detail.from.endsAt, last.detail.to.endsAt], ["2027-01-07T09:00:00.000Z", "2027-01-08T09:00:00.000Z"]);
      assert.equal((await put("super", approved)).status, 200, "back to the approved end");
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
