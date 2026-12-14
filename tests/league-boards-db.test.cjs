const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// League leaderboards (read from the daily copies of migration 023, Stage F-1) and admin tools (stage F), end to end: the real Express app on a
// disposable local PostgreSQL built from the project's schema and every migration, the restricted runtime
// role, real admin sign-in for three roles. League results are inserted as the round owner (the round
// lifecycle itself is covered by the Stage D and E suites). Never reads .env or DATABASE_URL.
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

test("League boards and admin tools: ranking, privacy, permissions, audit and concurrency", { timeout: 300_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-league-boards-test-"));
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
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=80`, "-w", "start"]);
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
    const passwords = { super: randomBytes(18).toString("base64url"), manager: randomBytes(18).toString("base64url"), workshops: randomBytes(18).toString("base64url") };
    await owner.query(`INSERT INTO admin_users (full_name, login_name, role_code, password_hash) VALUES
      ('Fixture Super', 'fixture_super', 'super_admin', $1), ('Fixture Manager', 'fixture_manager', 'competition_manager', $2),
      ('Fixture Workshops', 'fixture_workshops', 'workshop_manager', $3)`,
    [await hashPassword(passwords.super), await hashPassword(passwords.manager), await hashPassword(passwords.workshops)]);

    // League fixtures, as the round owner: players and finished rounds with their bests.
    const { createIdentityKeys, generatePlayerCode } = require("../backend/services/playerIdentity");
    const identity = createIdentityKeys(PLAYER_SECRET);
    const asOwner = async (sql, values) => { await owner.query("SET ROLE arcade_round_owner"); try { return await owner.query(sql, values); } finally { await owner.query("RESET ROLE"); } };
    const players = {};
    const addPlayer = async (nickname) => {
      const device = identity.newDevice();
      const code = generatePlayerCode();
      const { rows: [row] } = await asOwner(`INSERT INTO arcade_round.players (nickname, nickname_key, code_hash, device_hash)
        VALUES ($1, arcade_round.nickname_key($1), $2, $3) RETURNING player_id`, [nickname, identity.codeHash(code), device.hash]);
      players[nickname] = { id: row.player_id, device, code };
      return players[nickname];
    };
    let minute = 0;
    // A finished round; completed rounds update the best by the C26 rule as commit_league_batch does.
    const addRound = async (nickname, game, level, { points = null, playTimeMs = 60_000, status = "completed", flags = [] } = {}) => {
      const roundId = randomUUID();
      minute += 1;
      const ended = new Date(Date.UTC(2027, 0, 10, 9, minute)).toISOString();
      await asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, started_at, ended_at,
          points, play_time_ms, elapsed_ms, flags, reason, scoring_version)
        VALUES ($1, $2, $3, $4, '2027-01-10', $5, $6, $6, $6, $7, $8, $8, $9, $10, 'league-v1')`,
      [roundId, players[nickname].id, game, level, status, ended, status === "completed" ? points : null, playTimeMs, flags, status === "completed" ? null : "too_fast"]);
      if (status === "completed") {
        await asOwner(`INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (player_id, game, level) DO UPDATE
          SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at
          WHERE EXCLUDED.points > b.points OR (EXCLUDED.points = b.points AND EXCLUDED.play_time_ms / 100 < b.play_time_ms / 100)`,
        [players[nickname].id, game, level, points, playTimeMs, roundId, ended]);
      }
      return roundId;
    };
    for (const name of ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima", "ZeroPlayer", "سارة"]) await addPlayer(name);
    // Robo Pairs · Trainee: 13 players above 0. Ties: Bravo/Charlie same points, Charlie 0.05 s slower (same tenth) → same place;
    // Delta same points, 0.2 s slower → after them.
    const ids = {};
    ids.alpha = await addRound("Alpha", "robo-pairs", "trainee", { points: 990, playTimeMs: 40_000 });
    ids.alphaSecond = await addRound("Alpha", "robo-pairs", "trainee", { points: 900, playTimeMs: 50_000 });
    ids.alphaThird = await addRound("Alpha", "robo-pairs", "trainee", { points: 800, playTimeMs: 30_000 });
    ids.bravo = await addRound("Bravo", "robo-pairs", "trainee", { points: 950, playTimeMs: 41_000 });
    await addRound("Charlie", "robo-pairs", "trainee", { points: 950, playTimeMs: 41_050 });
    await addRound("Delta", "robo-pairs", "trainee", { points: 950, playTimeMs: 41_200 });
    let points = 940;
    for (const name of ["Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima"]) { await addRound(name, "robo-pairs", "trainee", { points, playTimeMs: 45_000 }); points -= 10; }
    await addRound("سارة", "robo-pairs", "trainee", { points: 500, playTimeMs: 70_000, flags: ["late_fit"] });
    await addRound("ZeroPlayer", "robo-pairs", "trainee", { points: 0, playTimeMs: 90_000 });
    ids.rejected = await addRound("Lima", "robo-pairs", "trainee", { status: "rejected", flags: [] });
    // Robo Pairs · Engineer adds to the game total.
    await addRound("Lima", "robo-pairs", "engineer", { points: 700, playTimeMs: 80_000 });
    await addRound("Alpha", "robo-pairs", "engineer", { points: 100, playTimeMs: 80_000 });

    const { createRoundKeys } = require("../backend/services/roundKeys");
    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 12 });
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
      return { status: response.status, body: text ? JSON.parse(text) : null, raw: text, setCookie: response.headers.get("set-cookie") };
    };
    const login = async (loginName, password) => {
      const result = await request("POST", "/auth/login", { body: { login_name: loginName, password } });
      assert.equal(result.status, 200, `login ${loginName}`);
      return result.setCookie.split(";")[0];
    };
    const cookies = { super: await login("fixture_super", passwords.super), manager: await login("fixture_manager", passwords.manager), workshops: await login("fixture_workshops", passwords.workshops) };
    const standing = (game, nickname) => request("GET", `/arcade/league/standing?game=${game}`, { origin: null, cookie: nickname ? `rt_player=${players[nickname].device.cookie}` : undefined });
    // The competition runs from yesterday for a month. Today's copy is taken by the runtime call (the database's
    // clock); later copies are the following days' 00:00 Riyadh, through the owner-only league_publish_at.
    await asOwner("SELECT arcade_round.set_league_window(now() - interval '1 day', now() + interval '30 days')");
    let day = 0;
    const nextDay = async () => { day += 1; return (await asOwner(`SELECT * FROM arcade_round.league_publish_at('midnight',
      ((arcade_round.pool_day(now()) + $1::integer)::timestamp AT TIME ZONE 'Asia/Riyadh'))`, [day])).rows[0]; };
    const board = (game, level, nickname) => request("GET", `/arcade/league/board?game=${game}&level=${level}`, { origin: null, cookie: nickname ? `rt_player=${players[nickname].device.cookie}` : undefined });
    const adminAs = (who, method, route, body) => request(method, `/admin/league${route}`, { cookie: cookies[who], body });
    const adminRefOf = async (login) => String((await owner.query("SELECT id FROM admin_users WHERE login_name = $1", [login])).rows[0].id);

    await t.test("022 needs 021; the runtime role reads no League table and no audit row", async () => {
      await owner.query("CREATE DATABASE bare"); // 022 alone refuses to run
      const bare = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password: ownerPassword, database: "bare", ssl: false });
      await bare.connect();
      try { await assert.rejects(bare.query(readSql("migrations/022_arcade_league_boards_admin.sql")), /migration 021 before migration 022/); } finally { await bare.end(); }
      for (const table of ["league_admin_audit", "league_rounds", "league_bests", "players"]) {
        await assert.rejects(pool.query(`SELECT 1 FROM arcade_round.${table}`), { code: "42501" }, table);
      }
      await assert.rejects(pool.query("INSERT INTO arcade_round.league_admin_audit (admin_ref, action) VALUES ('1', 'hide_player')"), { code: "42501" });
    });

    await t.test("availability (G.2 decision 4): true where the League is configured, with no cookie", async () => {
      const result = await request("GET", "/arcade/league/availability", { origin: null });
      assert.deepEqual([result.status, result.body], [200, { available: true }]);
    });

    await t.test("before the first copy: no rows and no time; the runtime role then takes today's copy", async () => {
      const empty = await board("robo-pairs", "trainee");
      assert.deepEqual([empty.status, empty.body.rows, empty.body.publishedAt, empty.body.windowState], [200, [], null, "open"]);
      assert.equal((await standing("robo-pairs", "Lima")).body.status, "not_published");
      const { rows: [first] } = await pool.query("SELECT created, published_at, now() AS db_now FROM arcade_round.league_publish('midnight')");
      assert.equal(first.created, true);
      assert.equal((await board("robo-pairs", "trainee")).body.publishedAt, first.published_at.toISOString());
    });

    await t.test("Top 10 by points, then play time in 0.1 s; equal places shared; 0 points and rejected rounds left out", async () => {
      const { status, body } = await board("robo-pairs", "trainee");
      assert.equal(status, 200);
      assert.deepEqual(body.rows.map((row) => [row.place, row.nickname, row.points]), [
        [1, "Alpha", 990], [2, "Bravo", 950], [2, "Charlie", 950], [4, "Delta", 950], [5, "Echo", 940], [6, "Foxtrot", 930],
        [7, "Golf", 920], [8, "Hotel", 910], [9, "India", 900], [10, "Juliet", 890]]);
      assert.equal(body.you, null, "no cookie: no place of mine");
      assert.ok(!body.rows.some((row) => row.nickname === "ZeroPlayer"), "0 points never ranks (C55)");
    });

    await t.test("nicknames only: no id, code, device or round in any board response", async () => {
      const { raw, body } = await board("robo-pairs", "trainee", "Kilo");
      for (const row of [...body.rows, body.you]) assert.deepEqual(Object.keys(row).sort(), ["deleted", "hidden", "movement", "nickname", "place", "playTimeMs", "points", "you"]);
      for (const player of Object.values(players)) {
        assert.ok(!raw.includes(player.id) && !raw.includes(player.device.hash), "no player id or device hash");
      }
      assert.doesNotMatch(raw, /[0-9a-f]{8}-[0-9a-f]{4}-/i, "no uuid of any kind");
    });

    await t.test("the current player is marked in the Top 10, and placed below it when outside", async () => {
      const inside = (await board("robo-pairs", "trainee", "Bravo")).body;
      assert.deepEqual(inside.rows.filter((row) => row.you).map((row) => row.nickname), ["Bravo"]);
      assert.equal(inside.you.place, 2);
      const outside = (await board("robo-pairs", "trainee", "سارة")).body;
      assert.equal(outside.rows.length, 10);
      assert.ok(!outside.rows.some((row) => row.you));
      assert.deepEqual([outside.you.place, outside.you.nickname, outside.you.points], [13, "سارة", 500]);
      const zero = (await board("robo-pairs", "trainee", "ZeroPlayer")).body;
      assert.equal(zero.you, null, "a player with no result above 0 has no place");
      // A cookie that is not a device (or forged) is simply no player.
      assert.equal((await request("GET", "/arcade/league/board?game=robo-pairs&level=trainee", { origin: null, cookie: "rt_player=forged.1.x" })).body.you, null);
    });

    await t.test("no all-levels board; game totals (L17, C76) only as each player's own standing (OD-1, OD-2)", async () => {
      assert.equal((await board("robo-pairs", "all")).status, 400);
      // Lima: 870 (Trainee, 45 s) + 700 (Engineer, 80 s); Alpha: 990 (40 s) + 100 (80 s).
      const lima = (await standing("robo-pairs", "Lima")).body;
      assert.deepEqual([lima.status, lima.place, lima.totalPoints, lima.playTimeMs, lima.levelsPlayed], ["ok", 1, 1570, 125_000, 2]);
      assert.equal((await standing("robo-pairs", "Alpha")).body.place, 2);
      assert.equal((await standing("robo-pairs", "ZeroPlayer")).body.status, "no_result");
      assert.equal((await standing("robo-pairs")).body.status, "no_player", "no cookie: no standing");
      const raw = (await standing("robo-pairs", "Lima")).raw;
      assert.ok(!raw.includes("Alpha") && !raw.includes(players.Lima.id), "only the caller's own numbers");
      assert.equal((await request("GET", "/arcade/league/standing?game=tetris", { origin: null })).status, 400);
    });

    await t.test("bad requests are refused without detail", async () => {
      for (const route of ["?game=tetris&level=trainee", "?game=robo-pairs&level=grandmaster", "?level=trainee", "?game=robo-pairs", "?game=robo-pairs&level=all"]) {
        const result = await request("GET", `/arcade/league/board${route}`, { origin: null });
        assert.deepEqual([result.status, result.body.code], [400, "bad_request"], route);
      }
    });

    await t.test("admin tools: signed out 401, other roles 403, Super Admin and Competition Manager allowed", async () => {
      const routes = [["GET", "/players"], ["GET", "/results"], ["GET", "/audit"], ["POST", `/players/${players.Alpha.id}/hidden`, { hidden: true }],
        ["POST", `/players/${players.Alpha.id}/rename`, { nickname: "Alpha2" }], ["POST", `/results/${ids.alpha}/exclude`, { reason: "testing access" }]];
      for (const [method, route, body] of routes) {
        assert.equal((await request(method, `/admin/league${route}`, { body })).status, 401, `signed out ${method} ${route}`);
        assert.equal((await adminAs("workshops", method, route, body)).status, 403, `workshop manager ${method} ${route}`);
      }
      assert.equal((await adminAs("super", "GET", "/players")).status, 200);
      assert.equal((await adminAs("manager", "GET", "/results?filter=all")).status, 200);
      // A write without the site's origin is refused before it reaches the League.
      assert.equal((await request("POST", `/admin/league/players/${players.Alpha.id}/hidden`, { cookie: cookies.super, body: { hidden: true }, origin: "https://evil.example.com" })).status, 403);
      const unchanged = await asOwner("SELECT hidden FROM arcade_round.players WHERE player_id = $1", [players.Alpha.id]);
      assert.equal(unchanged.rows[0].hidden, false, "nothing changed by refused requests");
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_admin_audit")).rows[0].c, 0);
    });

    await t.test("admin lists never show a code, a device or a network key", async () => {
      const list = await adminAs("manager", "GET", "/players?q=al");
      assert.deepEqual(list.body.data.map((row) => row.nickname).sort(), ["Alpha"]);
      assert.deepEqual(Object.keys(list.body.data[0]).sort(), ["createdAt", "hidden", "nickname", "playerId", "results"]);
      assert.ok(!list.raw.includes(players.Alpha.device.hash));
      const flagged = (await adminAs("manager", "GET", "/results?filter=flagged")).body.data;
      assert.deepEqual(flagged.map((row) => [row.nickname, row.flags]), [["سارة", ["late_fit"]]]);
      const rejected = (await adminAs("manager", "GET", "/results?filter=rejected")).body.data;
      assert.deepEqual(rejected.map((row) => row.roundId), [ids.rejected]);
      assert.equal((await adminAs("manager", "GET", "/results?filter=everything")).status, 400);
    });

    await t.test("hide keeps the place without the name; show brings it back; both audited", async () => {
      assert.equal((await adminAs("manager", "POST", `/players/${players.Bravo.id}/hidden`, { hidden: true })).status, 200);
      const hidden = (await board("robo-pairs", "trainee", "Bravo")).body;
      const row = hidden.rows.find((item) => item.place === 2 && item.hidden);
      assert.deepEqual([row.nickname, row.you], [null, true], "the player still sees their own row, without a name");
      assert.ok(!JSON.stringify(hidden).includes("Bravo"));
      assert.equal((await adminAs("manager", "POST", `/players/${players.Bravo.id}/hidden`, { hidden: true })).status, 200, "idempotent");
      assert.equal((await adminAs("super", "POST", `/players/${players.Bravo.id}/hidden`, { hidden: false })).status, 200);
      assert.equal((await board("robo-pairs", "trainee")).body.rows.find((item) => item.place === 2 && !item.hidden && item.nickname === "Bravo").points, 950);
      const audit = (await asOwner("SELECT admin_ref, action, player_id::text, round_id, detail FROM arcade_round.league_admin_audit ORDER BY audit_id")).rows;
      assert.deepEqual(audit.map((item) => [item.admin_ref, item.action, item.player_id]), [
        [await adminRefOf("fixture_manager"), "hide_player", players.Bravo.id], [await adminRefOf("fixture_super"), "show_player", players.Bravo.id]]);
      for (const field of ["hidden", "nickname"]) assert.equal((await adminAs("manager", "POST", `/players/${players.Bravo.id}/hidden`, { [field]: "yes" })).status, 400);
      assert.equal((await adminAs("manager", "POST", "/players/not-a-uuid/hidden", { hidden: true })).status, 400);
      assert.equal((await adminAs("manager", "POST", `/players/${randomUUID()}/hidden`, { hidden: true })).status, 404);
    });

    await t.test("rename follows the joining rules; the player restores with the new nickname", async () => {
      const rename = (nickname) => adminAs("manager", "POST", `/players/${players.Delta.id}/rename`, { nickname });
      assert.equal((await rename("x")).status, 422);
      assert.equal((await rename("Mixedعربي")).status, 422, "two scripts");
      assert.equal((await rename("Admin")).status, 409, "reserved");
      assert.equal((await rename("ALPHA")).status, 409, "taken, in another case");
      assert.equal((await rename("DeltaPrime")).status, 200);
      assert.equal((await board("robo-pairs", "trainee")).body.rows.find((row) => row.place === 4).nickname, "DeltaPrime");
      const last = (await asOwner("SELECT detail FROM arcade_round.league_admin_audit WHERE action = 'rename_player'")).rows[0].detail;
      assert.deepEqual(last, { from: "Delta", to: "DeltaPrime" });
      for (const [name, value] of Object.entries({ player_restore_global_per_minute: 100, player_restore_per_network_hour: 100, player_restore_per_pair_hour: 100 })) {
        await asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
      }
      const restore = async (nickname) => (await pool.query("SELECT * FROM arcade_round.restore_player($1, $2, $3, $4)",
        [randomBytes(32).toString("hex"), nickname, identity.codeHash(players.Delta.code), randomBytes(32).toString("hex")])).rows[0];
      assert.equal((await restore("Delta")).status, "failed", "the old nickname no longer restores");
      assert.deepEqual(await restore("DeltaPrime"), { status: "restored", nickname: "DeltaPrime" });
    });

    await t.test("only Super Admin may exclude (G.2 decision 3): a Competition Manager is refused and nothing changes", async () => {
      const before = (await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_admin_audit")).rows[0].c;
      const refused = await adminAs("manager", "POST", `/results/${ids.alpha}/exclude`, { reason: "Replay on a shared tablet" });
      assert.equal(refused.status, 403);
      assert.equal((await adminAs("workshops", "POST", `/results/${ids.alpha}/exclude`, { reason: "Replay on a shared tablet" })).status, 403);
      const round = (await asOwner("SELECT excluded_at FROM arcade_round.league_rounds WHERE round_id = $1", [ids.alpha])).rows[0];
      assert.equal(round.excluded_at, null);
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_admin_audit")).rows[0].c, before);
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM admin_audit_log WHERE action = 'league_result_excluded'")).rows[0].c, 0);
      // The Competition Manager still reviews results.
      assert.equal((await adminAs("manager", "GET", "/results?filter=all")).status, 200);
    });

    await t.test("exclude needs a reason, takes the next best, and is audited without private data", async () => {
      const exclude = (who, roundId, reason) => adminAs(who, "POST", `/results/${roundId}/exclude`, { reason });
      assert.equal((await exclude("super", ids.alpha, "")).status, 422);
      assert.equal((await exclude("super", ids.alpha, "bad")).status, 422);
      assert.equal((await exclude("super", ids.alpha, "x".repeat(301))).status, 422);
      assert.equal((await adminAs("super", "POST", `/results/${ids.alpha}/exclude`, {})).status, 422);
      assert.equal((await exclude("super", ids.rejected, "not a completed result")).status, 409);
      assert.equal((await exclude("super", randomUUID(), "no such round here")).status, 404);
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM admin_audit_log WHERE action = 'league_result_excluded'")).rows[0].c, 0, "a refusal writes no audit row");
      assert.equal((await exclude("super", ids.alpha, "  Replay on a shared tablet  ")).status, 200);
      const general = (await owner.query("SELECT actor_login, target_type, target_id, detail FROM admin_audit_log WHERE action = 'league_result_excluded'")).rows;
      assert.deepEqual(general.map((row) => [row.actor_login, row.target_type, row.target_id, row.detail.reason]), [["fixture_super", "league_result", ids.alpha, "Replay on a shared tablet"]]);
      assert.equal((await exclude("super", ids.alpha, "a second time is refused")).status, 409);
      assert.equal((await board("robo-pairs", "trainee")).body.rows[0].nickname, "Alpha", "the published copy is unchanged until the next day");
      await nextDay();
      // Alpha's best falls back to 900 in 50 s (more points beats the faster 800).
      const best = (await asOwner("SELECT points, play_time_ms, round_id FROM arcade_round.league_bests WHERE player_id = $1 AND game = 'robo-pairs' AND level = 'trainee'", [players.Alpha.id])).rows[0];
      assert.deepEqual([best.points, Number(best.play_time_ms), best.round_id], [900, 50_000, ids.alphaSecond]);
      const rows = (await board("robo-pairs", "trainee")).body.rows;
      assert.deepEqual(rows.slice(0, 2).map((row) => [row.place, row.nickname]), [[1, "Bravo"], [1, "Charlie"]]);
      assert.equal(rows.find((row) => row.nickname === "Alpha").points, 900);
      const audit = (await asOwner("SELECT * FROM arcade_round.league_admin_audit WHERE action = 'exclude_result'")).rows[0];
      assert.deepEqual([audit.round_id, audit.detail.reason, audit.detail.points], [ids.alpha, "Replay on a shared tablet", 990]);
      const all = JSON.stringify((await asOwner("SELECT * FROM arcade_round.league_admin_audit")).rows);
      for (const player of Object.values(players)) assert.ok(!all.includes(player.device.hash), "no device in the audit");
      assert.doesNotMatch(all, /code_hash|device|network|127\.0\.0\.1/);
      const excluded = (await adminAs("manager", "GET", "/results?filter=excluded")).body.data;
      assert.deepEqual(excluded.map((row) => [row.roundId, row.excludedReason]), [[ids.alpha, "Replay on a shared tablet"]]);
      // Excluding the last counted result removes the best: the player leaves the board.
      const sara = (await adminAs("manager", "GET", "/results?filter=flagged")).body.data[0];
      assert.equal((await exclude("super", sara.roundId, "Flagged fits checked")).status, 200);
      await nextDay();
      assert.equal((await board("robo-pairs", "trainee", "سارة")).body.you, null);
    });

    await t.test("concurrency: parallel excludes of one result apply once; parallel renames to one nickname give it once", async () => {
      const results = await Promise.all(Array.from({ length: 8 }, (_, i) => adminAs("super", "POST", `/results/${ids.bravo}/exclude`, { reason: `parallel review ${i}` })));
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409, 409, 409, 409, 409, 409, 409]);
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_admin_audit WHERE round_id = $1", [ids.bravo])).rows[0].c, 1);
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM admin_audit_log WHERE target_id = $1", [ids.bravo])).rows[0].c, 1, "one general audit row too");
      const renames = await Promise.all(["Echo", "Foxtrot", "Golf"].map((name) => adminAs("manager", "POST", `/players/${players[name].id}/rename`, { nickname: "SameName" })));
      assert.deepEqual(renames.map((result) => result.status).sort(), [200, 409, 409]);
      // Two results of one player excluded at once: the best is whatever is left, never an excluded one.
      const results2 = await Promise.all([adminAs("super", "POST", `/results/${ids.alphaSecond}/exclude`, { reason: "parallel one" }),
        adminAs("super", "POST", `/results/${ids.alphaThird}/exclude`, { reason: "parallel two" })]);
      assert.deepEqual(results2.map((result) => result.status), [200, 200]);
      const left = await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_bests WHERE player_id = $1 AND game = 'robo-pairs' AND level = 'trainee'", [players.Alpha.id]);
      assert.equal(left.rows[0].c, 0, "no result left: no best");
      const stray = await asOwner(`SELECT count(*)::int AS c FROM arcade_round.league_bests b JOIN arcade_round.league_rounds l USING (round_id) WHERE l.excluded_at IS NOT NULL`);
      assert.equal(stray.rows[0].c, 0, "no best ever points at an excluded result");
    });

    await t.test("hourly upkeep: expired round state, stale reservations and old counters go; League results stay", async () => {
      const { runLeagueMaintenance } = require("../backend/services/leagueMaintenance");
      // Until the operator sets the limits, every step reports not_configured and nothing throws.
      const { publication: firstPublication, ...first } = await runLeagueMaintenance(pool);
      // F-2a (migration 029): the upkeep also reports the results' state (here the competition is still live).
      assert.deepEqual(first, { rounds: { error: "not_configured" }, reservations: { error: "not_configured" }, counters: { deleted: 0 }, finalization: { results: "live" } });
      assert.deepEqual([firstPublication.created, firstPublication.storage], [false, "ok"], "today's copy exists: the catch-up does nothing");
      assert.ok(firstPublication.snapshotBytes > 0);
      for (const [name, value] of Object.entries({ owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 1000, retention_seconds: 60,
        reservation_stale_seconds: 600 })) await asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
      const open = (owner) => pool.query("SELECT arcade_round.open_round($1, $2::uuid, 'robo-pairs', 'trainee', 1::smallint, $3, $4, '{}')",
        [owner, randomUUID(), randomBytes(64), randomBytes(32)]);
      const owners = [randomBytes(32).toString("hex"), randomBytes(32).toString("hex"), randomBytes(32).toString("hex")];
      for (const owner of owners) await open(owner);
      // Two expired past retention, one expired but still within retention.
      await asOwner("UPDATE arcade_round.rounds SET expires_at = now() - interval '2 minutes' WHERE owner_hash IN ($1, $2)", owners.slice(0, 2));
      await asOwner("UPDATE arcade_round.rounds SET expires_at = now() - interval '10 seconds' WHERE owner_hash = $1", [owners[2]]);
      await asOwner("INSERT INTO arcade_round.rate_counters (name, window_start, value) VALUES ('fixture:old', now() - interval '3 days', 1), ('fixture:new', date_trunc('minute', now()), 1)");
      const boardBefore = (await board("robo-pairs", "trainee")).body;
      const leagueBefore = (await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_rounds")).rows[0].c;
      const { publication: _p1, ...report } = await runLeagueMaintenance(pool);
      assert.deepEqual(report, { rounds: { deleted: 2, drift: false }, reservations: { released: 0 }, counters: { deleted: 1 }, finalization: { results: "live" } });
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.rounds")).rows[0].c, 1, "the round within retention stays");
      assert.equal((await asOwner("SELECT value::int FROM arcade_round.usage WHERE name = 'stored_rounds'")).rows[0].value, 1, "the counter follows");
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_rounds")).rows[0].c, leagueBefore, "League results are not touched");
      assert.deepEqual((await board("robo-pairs", "trainee")).body, boardBefore, "the leaderboard is unchanged");
      assert.deepEqual((await asOwner("SELECT name FROM arcade_round.rate_counters WHERE name LIKE 'fixture:%'")).rows, [{ name: "fixture:new" }]);
      const { publication: _p2, ...again } = await runLeagueMaintenance(pool);
      assert.deepEqual(again, { rounds: { deleted: 0, drift: false }, reservations: { released: 0 }, counters: { deleted: 0 }, finalization: { results: "live" } }, "a second run finds nothing");
    });

    await t.test("the audit list shows the action log to managers", async () => {
      const audit = (await adminAs("manager", "GET", "/audit")).body.data;
      assert.ok(audit.length >= 8);
      assert.deepEqual(Object.keys(audit[0]).sort(), ["action", "adminRef", "at", "detail", "nickname", "roundId"]);
      assert.equal((await adminAs("workshops", "GET", "/audit")).status, 403);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
