const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// Game and Hacker Mode visibility (Private Preview, revision 5) and the general admin audit log (migration 024),
// end to end: the real Express app on a disposable local PostgreSQL built from the project's schema and every
// migration, the restricted runtime role, real admin sign-in. Visibility is discovery only: nothing here may
// stop a game, a League round or a board from working. Never reads .env or DATABASE_URL.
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

test("Feature visibility and the admin audit log: Super Admin only, audited atomically, discovery only", { timeout: 300_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-visibility-test-"));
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
    const auditRows = async () => (await owner.query("SELECT actor_login, action, target_type, target_id, target_label, detail FROM admin_audit_log ORDER BY id")).rows;
    const set = (who, feature, body) => request("PATCH", `/admin/feature-visibility/${feature}`, { cookie: cookies[who], body });
    const publicList = async () => (await request("GET", "/public/feature-visibility", { origin: null })).body.data.public;

    await t.test("every feature starts Public; the runtime role can only read, update states and add audit rows", async () => {
      const first = await request("GET", "/public/feature-visibility", { origin: null });
      assert.equal(first.cache, "no-store");
      assert.deepEqual(first.body.data.public, ["circuit-rush", "face-lab", "hidden-protocol", "robo-factory", "robo-pairs", "robo-recall", "robo-snake"]);
      await assert.rejects(pool.query("UPDATE admin_audit_log SET action = 'admin_created'"), { code: "42501" });
      await assert.rejects(pool.query("DELETE FROM admin_audit_log"), { code: "42501" });
      await assert.rejects(pool.query("INSERT INTO feature_visibility (feature_key, kind) VALUES ('robo-snake', 'game')"), { code: "42501" });
      await assert.rejects(pool.query("UPDATE feature_visibility SET feature_key = 'x'"), { code: "42501" });
      await owner.query("INSERT INTO admin_audit_log (actor_id, actor_login, action, target_type, target_id) VALUES (1, 'probe', 'admin_created', 'admin_user', '0')");
      for (const sql of ["UPDATE admin_audit_log SET actor_login = 'x'", "DELETE FROM admin_audit_log", "TRUNCATE admin_audit_log"]) {
        await assert.rejects(owner.query(sql), /audit_append_only/, `append-only even for the owner: ${sql}`);
      }
    });

    await t.test("only Super Admin changes a state, with confirmation; refused requests change and audit nothing", async () => {
      const before = (await auditRows()).length;
      assert.equal((await request("PATCH", "/admin/feature-visibility/robo-snake", { body: { state: "hidden", confirm: true } })).status, 401);
      assert.equal((await set("manager", "robo-snake", { state: "hidden", confirm: true })).status, 403);
      assert.equal((await request("GET", "/admin/feature-visibility", { cookie: cookies.manager })).status, 403);
      assert.equal((await request("GET", "/admin/audit", { cookie: cookies.manager })).status, 403);
      assert.equal((await request("PATCH", "/admin/feature-visibility/robo-snake", { cookie: cookies.super, body: { state: "hidden", confirm: true }, origin: "https://evil.example.com" })).status, 403);
      assert.equal((await set("super", "robo-snake", { state: "hidden" })).status, 400, "no confirmation");
      assert.equal((await set("super", "robo-snake", { state: "gone", confirm: true })).status, 400);
      assert.equal((await set("super", "robo-snake", { state: "hidden", confirm: true, extra: 1 })).status, 400);
      assert.equal((await set("super", "tetris", { state: "hidden", confirm: true })).status, 404);
      assert.equal((await publicList()).length, 7);
      assert.equal((await auditRows()).length, before);
    });

    await t.test("Private Preview and Hidden leave the public list; each change is audited with who, what and when", async () => {
      assert.deepEqual((await set("super", "robo-snake", { state: "private_preview", confirm: true })).body.data, { feature: "robo-snake", state: "private_preview", changed: true });
      assert.equal((await set("super", "hidden-protocol", { state: "hidden", confirm: true })).status, 200);
      assert.deepEqual((await set("super", "hidden-protocol", { state: "hidden", confirm: true })).body.data.changed, false, "no change: no audit row");
      const listed = await publicList();
      assert.ok(!listed.includes("robo-snake") && !listed.includes("hidden-protocol") && listed.length === 5);
      assert.deepEqual((await request("GET", "/public/feature-visibility/robo-snake", { origin: null })).body.data, { feature: "robo-snake", state: "private_preview" });
      assert.equal((await request("GET", "/public/feature-visibility/tetris", { origin: null })).status, 404);
      const rows = (await auditRows()).filter((row) => row.action === "visibility_changed");
      assert.deepEqual(rows.map((row) => [row.actor_login, row.target_id, row.detail.from, row.detail.to]),
        [["fixture_super", "robo-snake", "public", "private_preview"], ["fixture_super", "hidden-protocol", "public", "hidden"]]);
      const list = (await request("GET", "/admin/feature-visibility", { cookie: cookies.super })).body.data;
      const snake = list.find((item) => item.feature === "robo-snake");
      assert.deepEqual([snake.state, snake.lastChange.actorLogin, snake.lastChange.from, snake.lastChange.to], ["private_preview", "fixture_super", "public", "private_preview"]);
      const audit = (await request("GET", "/admin/audit", { cookie: cookies.super })).body.data;
      assert.ok(audit[0].at && audit[0].actorLogin === "fixture_super");
    });

    await t.test("hiding a game while a League competition is open needs a warning confirmation (D-E); the League is unchanged", async () => {
      await asRoundOwner("SELECT arcade_round.set_league_window(now() - interval '1 day', now() + interval '10 days')");
      const before = (await auditRows()).length;
      const warned = await set("super", "robo-pairs", { state: "hidden", confirm: true });
      assert.equal(warned.status, 409);
      assert.match(warned.body.message, /competition is open/);
      assert.equal((await auditRows()).length, before, "nothing changed");
      const done = await set("super", "robo-pairs", { state: "hidden", confirm: true, confirmCompetition: true });
      assert.equal(done.status, 200);
      assert.equal((await auditRows()).at(-1).detail.competitionOpen, true);
      // Discovery only: the hidden game's board, its standing and the League status still answer.
      assert.equal((await request("GET", "/arcade/league/board?game=robo-pairs&level=trainee", { origin: null })).status, 200);
      assert.equal((await request("GET", "/arcade/league/standing?game=robo-pairs", { origin: null })).status, 200);
      // Making a game public again needs no warning.
      assert.equal((await set("super", "robo-pairs", { state: "public", confirm: true })).status, 200);
    });

    await t.test("the Games section (migration 027) is the Arcade map's visibility only: Super Admin only, audited, the games inside the map keep their own state", async () => {
      const section = (who, visible) => request("PATCH", "/admin/section-visibility/games", { cookie: cookies[who], body: { visible } });
      const setGame = (feature, state) => request("PATCH", `/admin/feature-visibility/${feature}`, { cookie: cookies.super, body: { state, confirm: true, confirmCompetition: true } });
      // One game in Private Preview and one Hidden, so the check also covers games that must stay unlisted.
      assert.equal((await setGame("robo-recall", "private_preview")).status, 200);
      assert.equal((await setGame("robo-snake", "hidden")).status, 200);
      assert.equal((await section("manager", false)).status, 403, "a Competition Manager cannot hide Games");
      assert.equal((await request("PATCH", "/admin/section-visibility/games", { cookie: cookies.super, body: { visible: false }, origin: "https://evil.example.com" })).status, 403, "a foreign origin cannot, even with a Super Admin cookie");
      assert.equal((await request("GET", "/public/section-visibility", { origin: null })).body.data.games, true, "refused attempts change nothing");
      assert.equal((await request("PATCH", "/admin/section-visibility/games", { body: { visible: false } })).status, 401);
      const statesBefore = (await request("GET", "/admin/feature-visibility", { cookie: cookies.super })).body.data.map((item) => [item.feature, item.state]);
      const listedBefore = await publicList();
      assert.ok(listedBefore.includes("robo-pairs"));
      // The Dashboard card's own errors: an invalid body is refused with a message and changes nothing.
      for (const body of [{ visible: "no" }, {}, { visible: false, extra: 1 }]) {
        const bad = await request("PATCH", "/admin/section-visibility/games", { cookie: cookies.super, body });
        assert.equal(bad.status, 400, JSON.stringify(body));
        assert.equal(typeof bad.body.message, "string");
      }
      assert.equal((await request("GET", "/admin/section-visibility", { cookie: cookies.super })).body.data.games, true, "refused bodies change nothing");
      assert.deepEqual((await section("super", false)).body.data, { section: "games", visible: false });
      assert.equal((await request("GET", "/public/section-visibility", { origin: null })).body.data.games, false);
      // The card reads the same saved setting back (GET /admin/section-visibility).
      assert.equal((await request("GET", "/admin/section-visibility", { cookie: cookies.super })).body.data.games, false);
      // Hiding the map changes nothing inside it (product owner, 14 December 2026): the Public games are still listed,
      // the Private Preview and Hidden ones still are not, and Hacker Mode follows only its own state.
      const listed = await publicList();
      assert.deepEqual(listed, listedBefore, "the same listing while the map is hidden");
      assert.ok(listed.includes("robo-pairs") && !listed.includes("robo-recall") && !listed.includes("robo-snake"));
      assert.equal(listed.includes("hidden-protocol"), listedBefore.includes("hidden-protocol"));
      // Each game's own state is kept, and a game page still reads it (Preview notice, noindex).
      assert.deepEqual((await request("GET", "/admin/feature-visibility", { cookie: cookies.super })).body.data.map((item) => [item.feature, item.state]), statesBefore);
      assert.equal((await request("GET", "/public/feature-visibility/robo-pairs", { origin: null })).body.data.state, "public");
      // Direct access is not blocked: the League still answers for its games.
      assert.equal((await request("GET", "/arcade/league/board?game=robo-pairs&level=trainee", { origin: null })).status, 200);
      const [row] = (await owner.query("SELECT actor_login, target_type, target_id, detail FROM admin_audit_log WHERE action = 'section_visibility_changed' ORDER BY id")).rows;
      assert.deepEqual([row.actor_login, row.target_type, row.target_id, row.detail], ["fixture_super", "section", "games", { from: true, to: false }]);
      assert.equal((await section("super", false)).status, 200);
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM admin_audit_log WHERE action = 'section_visibility_changed'")).rows[0].c, 1, "no change: no audit row");
      assert.equal((await section("super", true)).status, 200);
      assert.deepEqual(await publicList(), listedBefore, "showing Games again restores exactly the earlier listing");
      assert.deepEqual((await request("GET", "/admin/feature-visibility", { cookie: cookies.super })).body.data.map((item) => [item.feature, item.state]), statesBefore, "restoring changes no game's state");
      // Both transitions are in the append-only log, each with who, from, to and when (also when made from Hidden Protocol,
      // which calls this same endpoint).
      const transitions = (await owner.query("SELECT actor_login, detail, at FROM admin_audit_log WHERE action = 'section_visibility_changed' AND target_id = 'games' ORDER BY id")).rows;
      assert.deepEqual(transitions.map((row) => [row.actor_login, row.detail.from, row.detail.to]), [["fixture_super", true, false], ["fixture_super", false, true]]);
      assert.ok(transitions.every((row) => row.at instanceof Date));
      assert.equal((await setGame("robo-recall", "public")).status, 200);
      assert.equal((await setGame("robo-snake", "public")).status, 200);
    });

    await t.test("Games and Hidden Protocol are independent sections: all four combinations (migration 028)", async () => {
      const set = (key, visible, who = "super") => request("PATCH", `/admin/section-visibility/${key}`, { cookie: cookies[who], body: { visible } });
      const flags = async () => (await request("GET", "/public/section-visibility", { origin: null })).body.data;
      // Hacker Mode's own state Public for this check (it was Hidden earlier in this test).
      assert.equal((await request("PATCH", "/admin/feature-visibility/hidden-protocol", { cookie: cookies.super, body: { state: "public", confirm: true } })).status, 200);
      const statesBefore = (await request("GET", "/admin/feature-visibility", { cookie: cookies.super })).body.data.map((item) => [item.feature, item.state]);
      assert.equal((await flags()).hidden_protocol, true, "seeded visible");
      assert.equal((await set("hidden_protocol", false, "manager")).status, 403, "a Competition Manager cannot change it");
      assert.equal((await request("PATCH", "/admin/section-visibility/hidden_protocol", { body: { visible: false } })).status, 401, "signed out");
      assert.equal((await flags()).hidden_protocol, true, "refused attempts change nothing");
      const auditBefore = (await owner.query("SELECT count(*)::int AS c FROM admin_audit_log WHERE action = 'section_visibility_changed'")).rows[0].c;
      for (const [games, hp] of [[true, true], [true, false], [false, true], [false, false], [true, true]]) {
        await set("games", games);
        await set("hidden_protocol", hp);
        const now = await flags();
        assert.deepEqual([now.games, now.hidden_protocol], [games, hp], `flags ${games}/${hp}`);
        const listed = await publicList();
        assert.equal(listed.includes("robo-pairs"), true, `a Public game stays listed in the map for ${games}/${hp}`);
        assert.equal(listed.includes("hidden-protocol"), hp, `footer entry for ${games}/${hp}`);
        // Direct access is unaffected in every combination.
        assert.equal((await request("GET", "/arcade/league/board?game=robo-pairs&level=trainee", { origin: null })).status, 200);
        assert.equal((await request("GET", "/public/feature-visibility/hidden-protocol", { origin: null })).body.data.state, "public");
      }
      assert.deepEqual((await request("GET", "/admin/feature-visibility", { cookie: cookies.super })).body.data.map((item) => [item.feature, item.state]), statesBefore, "no game or Hacker Mode state changed");
      // One audit row per actual change, each naming its own section.
      const rows = (await owner.query("SELECT target_id, detail FROM admin_audit_log WHERE action = 'section_visibility_changed' ORDER BY id OFFSET $1", [auditBefore])).rows;
      assert.deepEqual(rows.map((row) => [row.target_id, row.detail.from, row.detail.to]), [
        ["hidden_protocol", true, false], ["games", true, false], ["hidden_protocol", false, true],
        ["hidden_protocol", true, false], ["games", false, true], ["hidden_protocol", false, true]]);
    });

    await t.test("admin permission changes are audited in the same transaction, never with a password", async () => {
      const password = randomBytes(18).toString("base64url");
      const created = await request("POST", "/admin/users", { cookie: cookies.super, body: { full_name: "Fixture Workshops", login_name: "fixture_ws", role_code: "workshop_manager", password } });
      assert.equal(created.status, 201);
      const id = created.body.data.id;
      assert.equal((await request("PATCH", `/admin/users/${id}`, { cookie: cookies.super, body: { role_code: "competition_manager", permissions: ["competitions", "visitor-analytics"] } })).status, 200);
      assert.equal((await request("PATCH", `/admin/users/${id}`, { cookie: cookies.super, body: { is_active: false } })).status, 200);
      assert.equal((await request("PATCH", `/admin/users/${id}`, { cookie: cookies.super, body: { password: randomBytes(18).toString("base64url") } })).status, 200);
      // A refused change (the last active Super Admin) writes nothing.
      const superId = (await owner.query("SELECT id FROM admin_users WHERE login_name = 'fixture_super'")).rows[0].id;
      const before = (await auditRows()).length;
      assert.equal((await request("PATCH", `/admin/users/${superId}`, { cookie: cookies.super, body: { role_code: "team_member" } })).status, 400);
      assert.equal((await auditRows()).length, before, "no audit row without its change");
      assert.equal((await request("DELETE", `/admin/users/${id}`, { cookie: cookies.super })).status, 204);
      const rows = (await auditRows()).filter((row) => row.target_type === "admin_user" && row.target_id === String(id));
      assert.deepEqual(rows.map((row) => [row.action, row.detail]), [
        ["admin_created", { role: "workshop_manager", scopes: ["workshops"] }],
        ["admin_role_changed", { from: "workshop_manager", to: "competition_manager" }],
        ["admin_permission_granted", { scopes: ["competitions", "visitor-analytics"] }],
        ["admin_permission_revoked", { scopes: ["workshops"] }],
        ["admin_deactivated", {}],
        ["admin_password_reset", {}],
        ["admin_deleted", { role: "competition_manager" }],
      ]);
      assert.ok(rows.every((row) => row.target_label === "fixture_ws" && row.actor_login === "fixture_super"), "the account's name stays after deletion");
      const all = JSON.stringify(await auditRows());
      assert.doesNotMatch(all, /password_hash|scrypt|\$argon|\$2[aby]\$/);
      assert.ok(!all.includes(password));
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
