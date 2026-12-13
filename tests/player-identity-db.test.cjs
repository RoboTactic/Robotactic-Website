const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, createHmac, hkdfSync } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");
const { createApp } = require("../backend/app");
const { createIdentityKeys, generatePlayerCode } = require("../backend/services/playerIdentity");

// League players (migration 020) end to end: the real routes, PostgreSQL in a disposable local cluster,
// the runtime role logged in as itself. Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const SECRET = "fixture-only-player-identity-secret-32-bytes!";
const ORIGIN = "https://robotactic.example.com";
const LIMITS = { player_create_global_per_minute: 100000, player_create_per_network_hour: 100000, player_restore_global_per_minute: 100000,
  player_restore_per_network_hour: 100000, player_restore_per_pair_hour: 100000 };

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("League players: one-time Player Code, keyed storage, restore, concurrency and attempt limits", { timeout: 600_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-players-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const password = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  const clients = [];
  let pool;
  let server;
  let started = false;
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=150`, "-w", "start"]);
    const connect = async (database = "postgres", user = "fixture_owner", secret = password) => {
      const client = new Client({ host: "127.0.0.1", port, user, password: secret, database, ssl: false });
      await client.connect();
      clients.push(client);
      return client;
    };
    const admin = await connect();
    await admin.query(`CREATE ROLE robotactic_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`);
    await admin.query(readSql("createArcadeRoundOwner.sql"));
    const asOwner = async (sql, values) => {
      await admin.query("SET ROLE arcade_round_owner");
      try { return await admin.query(sql, values); } finally { await admin.query("RESET ROLE"); }
    };
    const setLimits = async (values) => { for (const [name, value] of Object.entries(values)) await asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]); };

    await t.test("020 needs 018, applies with or without 019, and seeds only reserved names", async () => {
      await admin.query("BEGIN");
      await assert.rejects(admin.query(readSql("migrations/020_arcade_league_players.sql")), /migration 018 before migration 020/);
      await admin.query("ROLLBACK");
      await admin.query(`BEGIN; ${readSql("migrations/018_arcade_round_storage.sql")} COMMIT;`);
      await admin.query(`BEGIN; ${readSql("migrations/020_arcade_league_players.sql")} COMMIT;`);
      // In name order with 019 too, on another database.
      await admin.query("CREATE DATABASE full_chain");
      const other = await connect("full_chain");
      // Roles belong to the server and already exist; the schema belongs to each database.
      await other.query("CREATE SCHEMA arcade_round AUTHORIZATION arcade_round_owner; REVOKE ALL ON SCHEMA arcade_round FROM PUBLIC");
      for (const name of ["018_arcade_round_storage.sql", "019_arcade_circuit_board_pool.sql", "020_arcade_league_players.sql"]) {
        await other.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
      }
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.limits")).rows[0].c, 0, "no limit is seeded");
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.players")).rows[0].c, 0);
      assert.ok((await admin.query("SELECT count(*)::int AS c FROM arcade_round.reserved_nicknames")).rows[0].c >= 20);
    });

    await t.test("the runtime role reaches players only through five functions, and no function returns a code hash", async () => {
      const app = await connect("postgres", "robotactic_app", appPassword);
      for (const sql of ["SELECT 1 FROM arcade_round.players", "SELECT 1 FROM arcade_round.rate_counters", "SELECT 1 FROM arcade_round.reserved_nicknames",
        "UPDATE arcade_round.players SET device_hash = NULL", "DELETE FROM arcade_round.rate_counters", "INSERT INTO arcade_round.reserved_nicknames VALUES ('x')",
        "SELECT arcade_round.reserve_nickname('x')", "SELECT arcade_round.within_limit('x', 'hour', 1)", "SELECT arcade_round.nickname_key('x')",
        "SET ROLE arcade_round_owner"]) {
        assert.equal(await app.query(sql).then(() => null, (error) => error.code), "42501", sql);
      }
      const { rows } = await admin.query(`SELECT p.proname, has_function_privilege('robotactic_app', p.oid, 'EXECUTE') AS app,
          has_function_privilege('public', p.oid, 'EXECUTE') AS everyone, pg_get_function_result(p.oid) AS result
        FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'arcade_round'`);
      const granted = rows.filter((row) => row.app).map((row) => row.proname).sort();
      for (const name of ["create_player", "current_player", "restore_player", "forget_device", "cleanup_rate_counters"]) assert.ok(granted.includes(name), name);
      for (const row of rows) {
        assert.equal(row.everyone, false, `${row.proname} is not PUBLIC`);
        assert.doesNotMatch(row.result, /code_hash/, `${row.proname} returns no code hash`);
        if (/player|nickname|device|rate_counters/.test(row.proname)) assert.doesNotMatch(row.result, /bytea/, `${row.proname} returns no binary value`);
      }
    });

    // The real application, on the runtime role.
    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 30 });
    const appServer = createApp({ pool, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "development",
      playerIdentitySecret: SECRET, analytics: null });
    server = await new Promise((resolve) => { const s = appServer.listen(0, "127.0.0.1", () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/arcade/players`;
    // A device is a cookie jar holding at most the rt_player cookie.
    const device = () => ({ cookie: null });
    const call = async (dev, method, route, body, { origin = ORIGIN } = {}) => {
      const response = await fetch(base + route, { method, headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}), ...(dev?.cookie ? { Cookie: `rt_player=${dev.cookie}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
      const set = response.headers.get("set-cookie");
      if (dev && set) dev.cookie = /rt_player=([^;]+)/.exec(set)[1];
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null, raw: text, setCookie: set, cache: response.headers.get("cache-control") };
    };
    const keys = createIdentityKeys(SECRET);

    await t.test("fail closed: until its limits are set, nobody can be created or restored", async () => {
      const created = await call(device(), "POST", "/", { nickname: "Layan" });
      assert.equal(created.status, 503);
      assert.equal(created.body.code, "unavailable");
      assert.equal((await call(device(), "POST", "/restore", { nickname: "Layan", playerCode: generatePlayerCode() })).status, 503);
      await setLimits(LIMITS);
    });

    let first;
    await t.test("creation: the code is shown once, stored only as a keyed hash, and the device cookie is strict", async () => {
      const dev = device();
      const created = await call(dev, "POST", "/", { nickname: "Layan_01" });
      assert.equal(created.status, 201);
      assert.deepEqual(Object.keys(created.body).sort(), ["player", "playerCode"]);
      assert.deepEqual(created.body.player, { nickname: "Layan_01" });
      assert.match(created.body.playerCode, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
      assert.match(created.setCookie, /rt_player=[^;]+; Max-Age=15552000; Path=\/api\/arcade; Expires=[^;]+; HttpOnly; Secure; SameSite=Strict/);
      assert.equal(created.cache, "no-store");
      first = { dev, code: created.body.playerCode, nickname: "Layan_01" };
      // Never again: not on /me, not on a repeated create.
      const me = await call(dev, "GET", "/me");
      assert.deepEqual(me.body, { player: { nickname: "Layan_01" } });
      assert.ok(!me.raw.includes(first.code.slice(0, 4) + "-"), "the code is not in /me");
      assert.deepEqual((await call(dev, "POST", "/", { nickname: "Other_1" })).body.code, "already_registered");
      // What the database holds: the keyed hash of the code, the hash of the cookie id, never either in plain.
      const row = (await admin.query("SELECT * FROM arcade_round.players WHERE nickname = 'Layan_01'")).rows[0];
      assert.deepEqual(row.code_hash, keys.codeHash(first.code));
      const codeKey = Buffer.from(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("robotactic"), "rt-player-code-v1", 32));
      assert.deepEqual(row.code_hash, createHmac("sha256", codeKey).update(`rt-player-code-v1|${first.code.replaceAll("-", "")}`).digest());
      assert.equal(row.device_hash, keys.readDevice(dev.cookie));
      const dump = JSON.stringify((await admin.query("SELECT (SELECT json_agg(p) FROM arcade_round.players p) AS p, (SELECT json_agg(c) FROM arcade_round.rate_counters c) AS c")).rows);
      for (const form of [first.code, first.code.replaceAll("-", ""), first.code.toLowerCase(), dev.cookie.split(".")[0]]) assert.ok(!dump.includes(form), "no plain code or cookie id is stored");
      assert.ok(!dump.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/), "no IP address is stored");
    });

    await t.test("nicknames: C37, one global name across case and Arabic letter forms, reserved names, origin checks", async () => {
      const cases = [["أحمد", 201], ["احمد", 409], ["إحمد", 409], ["LAYAN_01", 409], ["layan_01", 409], ["Admin", 409], ["روبوتاكتيك", 409],
        ["Al", 422], ["Aliأحمد", 422], ["ali-b", 422], ["A".repeat(17), 422], ["سارة_٢", 201], ["سارة_2", 409]];
      for (const [nickname, status] of cases) assert.equal((await call(device(), "POST", "/", { nickname })).status, status, nickname);
      assert.equal((await call(device(), "POST", "/", { nickname: "NoOrigin" }, { origin: null })).status, 403);
      assert.equal((await call(device(), "POST", "/", { nickname: "BadOrigin" }, { origin: "https://evil.example.com" })).status, 403);
      assert.equal((await call(device(), "POST", "/", { nickname: "Extra", code: "x" })).status, 400, "unknown fields");
      assert.equal((await call(device(), "POST", "/", ["Bob"])).status, 400);
      // The database refuses a bad name or a mismatched key even from an administrator.
      await assert.rejects(admin.query("INSERT INTO arcade_round.players (nickname, nickname_key, code_hash) VALUES ('ab', 'ab', $1)", [randomBytes(32)]), /check/);
      await assert.rejects(admin.query("INSERT INTO arcade_round.players (nickname, nickname_key, code_hash) VALUES ('Abcd', 'other', $1)", [randomBytes(32)]), /check/);
    });

    await t.test("restore: nickname + code moves the player; wrong code and unknown name look identical", async () => {
      const unknown = await call(device(), "POST", "/restore", { nickname: "Nobody_9", playerCode: generatePlayerCode() });
      const wrong = await call(device(), "POST", "/restore", { nickname: first.nickname, playerCode: generatePlayerCode() });
      const malformed = await call(device(), "POST", "/restore", { nickname: first.nickname, playerCode: "1234" });
      for (const response of [unknown, wrong, malformed]) {
        assert.equal(response.status, 401);
        assert.deepEqual(response.body, { code: "restore_failed", message: "The nickname or Player Code is not right." });
      }
      // The right code, typed carelessly, on a new device.
      const phone = device();
      const restored = await call(phone, "POST", "/restore", { nickname: "layan_01", playerCode: ` ${first.code.toLowerCase().replaceAll("-", " ")} ` });
      assert.equal(restored.status, 200);
      assert.deepEqual(restored.body, { player: { nickname: "Layan_01" } }, "the code is not sent back");
      assert.equal((await call(phone, "GET", "/me")).status, 200);
      assert.equal((await call(first.dev, "GET", "/me")).status, 404, "the old device no longer holds the player");
      // A device holding a player must forget it first.
      const other = device();
      const otherCreated = await call(other, "POST", "/", { nickname: "Second_2" });
      assert.equal((await call(other, "POST", "/restore", { nickname: first.nickname, playerCode: first.code })).body.code, "device_has_player");
      assert.equal((await call(other, "POST", "/forget")).status, 204);
      assert.equal((await call(other, "GET", "/me")).status, 404);
      assert.equal((await call(other, "POST", "/restore", { nickname: "Second_2", playerCode: otherCreated.body.playerCode })).status, 200, "and can come back");
      // A forged or altered cookie is no device.
      const forged = { cookie: `${"A".repeat(43)}.${Math.floor(Date.now() / 1000) + 1000}.${"B".repeat(43)}` };
      assert.equal((await call(forged, "GET", "/me")).status, 404);
      const altered = { cookie: phone.cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A")) };
      assert.equal((await call(altered, "GET", "/me")).status, 404);
      first.dev = phone;
    });

    await t.test("concurrency: one name, one player per device, and racing restores leave exactly one device", async () => {
      const results = await Promise.all(Array.from({ length: 20 }, () => call(device(), "POST", "/", { nickname: "Race_Name" })));
      assert.deepEqual(results.map((r) => r.status).sort(), [201, ...Array(19).fill(409)]);
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.players WHERE nickname_key = 'race_name'")).rows[0].c, 1);
      const shared = device();
      await call(shared, "GET", "/me"); // no cookie is set by /me
      const seed = await call(shared, "POST", "/", { nickname: "Seed_0" }); // the device gets its cookie
      assert.equal(seed.status, 201);
      const sameDevice = await Promise.all(Array.from({ length: 20 }, (_, i) => call({ cookie: shared.cookie }, "POST", "/", { nickname: `Dev_${i}` })));
      assert.ok(sameDevice.every((r) => r.status === 409 && r.body.code === "already_registered"));
      // A fresh device creating twenty names at once: the device's cookie is new for every request, so make the
      // device first, then race the creates on it.
      const racer = device();
      await call(racer, "POST", "/forget");
      const pre = await call(racer, "POST", "/", { nickname: "x" }); // refused (invalid), but the device now has a cookie
      assert.equal(pre.status, 422);
      const raced = await Promise.all(Array.from({ length: 20 }, (_, i) => call({ cookie: racer.cookie }, "POST", "/", { nickname: `Racer_${i}` })));
      assert.deepEqual(raced.map((r) => r.status).sort(), [201, ...Array(19).fill(409)]);
      // Ten new devices restoring the same player at once: all may succeed in turn, and exactly one ends up holding it.
      const devices = Array.from({ length: 10 }, device);
      for (const dev of devices) await call(dev, "POST", "/forget"); // nothing to forget; gives no cookie either
      const restoreCalls = await Promise.all(devices.map((dev) => call(dev, "POST", "/restore", { nickname: first.nickname, playerCode: first.code })));
      assert.ok(restoreCalls.every((r) => r.status === 200), JSON.stringify(restoreCalls.map((r) => r.status)));
      const holding = (await Promise.all([first.dev, ...devices].map((dev) => call(dev, "GET", "/me")))).filter((r) => r.status === 200);
      assert.equal(holding.length, 1, "exactly one device holds the player");
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.players WHERE nickname = $1 AND device_hash IS NOT NULL", [first.nickname])).rows[0].c, 1);
    });

    await t.test("attempt limits hold exactly under concurrency, are kept when the attempt fails, and cannot be bypassed with the right code", async () => {
      const db = await connect("postgres", "robotactic_app", appPassword);
      const fresh = () => randomBytes(32).toString("hex");
      const restore = (client, net, nickname, code) => client.query("SELECT status FROM arcade_round.restore_player($1, $2, $3, $4)",
        [fresh(), nickname, keys.codeHash(code), net]).then((r) => r.rows[0].status);
      const sessions = await Promise.all(Array.from({ length: 20 }, () => connect("postgres", "robotactic_app", appPassword)));
      const tally = (list) => list.reduce((all, s) => ({ ...all, [s]: (all[s] || 0) + 1 }), {});
      // Per network: 5 an hour. Twenty at once from one network → exactly 5 are tried, 15 refused, all 20 counted.
      await setLimits({ player_restore_per_network_hour: 5 });
      const netA = fresh();
      assert.deepEqual(tally(await Promise.all(sessions.map((s) => restore(s, netA, "Nobody_1", generatePlayerCode())))), { failed: 5, rate_limited: 15 });
      assert.equal((await admin.query("SELECT value FROM arcade_round.rate_counters WHERE name = $1", [`restore:net:${netA}`])).rows[0].value, 20);
      assert.equal(await restore(db, netA, first.nickname, first.code), "rate_limited", "the right code does not get past the limit");
      assert.equal(await restore(db, fresh(), "Nobody_1", generatePlayerCode()), "failed", "another network is not affected");
      // Per network and nickname: 3 an hour for one name from one network; other names from that network still go through.
      await setLimits({ player_restore_per_network_hour: 1000, player_restore_per_pair_hour: 3 });
      const netB = fresh();
      assert.deepEqual(tally(await Promise.all(sessions.map((s) => restore(s, netB, "Target_1", generatePlayerCode())))), { failed: 3, rate_limited: 17 });
      assert.equal(await restore(db, netB, "Someone_2", generatePlayerCode()), "failed");
      // Everyone together: a ceiling per minute.
      await setLimits({ player_restore_per_pair_hour: 1000, player_restore_global_per_minute: 0 });
      assert.equal(await restore(db, fresh(), "Nobody_1", generatePlayerCode()), "rate_limited");
      // Creation per network: 2 an hour.
      await setLimits({ ...LIMITS, player_create_per_network_hour: 2 });
      const netC = fresh();
      const creates = await Promise.all(sessions.map((s, i) => s.query("SELECT status FROM arcade_round.create_player($1, $2, $3, $4)",
        [fresh(), `Bulk_${i}`, randomBytes(32), netC]).then((r) => r.rows[0].status)));
      assert.deepEqual(tally(creates), { created: 2, rate_limited: 18 });
      await setLimits(LIMITS);
      // Old windows are cleaned up; recent ones are kept.
      await admin.query("INSERT INTO arcade_round.rate_counters VALUES ('restore:all', now() - interval '3 days', 7)");
      assert.ok((await db.query("SELECT arcade_round.cleanup_rate_counters(100) AS n")).rows[0].n >= 1);
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.rate_counters WHERE window_start < now() - interval '2 days'")).rows[0].c, 0);
      assert.ok((await admin.query("SELECT count(*)::int AS c FROM arcade_round.rate_counters")).rows[0].c > 0);
      assert.equal(await db.query("SELECT arcade_round.cleanup_rate_counters(0)").then(() => null, (e) => e.message), "bad_request");
    });

    await t.test("nothing an operator can run shows or re-issues a code", async () => {
      const { rows } = await admin.query(`SELECT p.proname, pg_get_function_result(p.oid) AS result, p.prosrc
        FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'arcade_round'`);
      for (const row of rows) {
        assert.doesNotMatch(row.result, /code_hash/, row.proname);
        if (row.prosrc.includes("code_hash")) assert.ok(["create_player", "restore_player"].includes(row.proname), `${row.proname} touches code hashes`);
      }
      assert.ok(!rows.some((row) => /reissue|reset_code|new_code|show_code/.test(row.proname)));
      // In the API, only creation returns a code.
      const service = fs.readFileSync(path.join(root, "backend/services/playerService.js"), "utf8");
      assert.equal((service.match(/playerCode:/g) || []).length, 1, "one place returns a code");
      assert.match(service, /return \{ player: \{ nickname: result\.nickname \}, playerCode: formatPlayerCode\(code\) \};/);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    await Promise.all(clients.map((client) => client.end().catch(() => {})));
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
