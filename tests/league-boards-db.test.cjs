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
    const gameBoard = (game, nickname) => request("GET", `/arcade/league/game-board?game=${game}`, { origin: null, cookie: nickname ? `rt_player=${players[nickname].device.cookie}` : undefined });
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
      assert.deepEqual([result.status, result.body], [200, { available: true, open: true, startsAt: result.body.startsAt, endsAt: result.body.endsAt }]);
      assert.ok(Date.parse(result.body.startsAt) < Date.now() && Date.parse(result.body.endsAt) > Date.now(), "the dates of the window");
    });

    await t.test("031: boards and standing are live: before any copy, and the moment a best changes; movement against the daily copy", async () => {
      const first = await board("robo-pairs", "trainee");
      assert.deepEqual([first.status, first.body.rows.length, first.body.publishedAt, first.body.windowState, first.body.results], [200, 10, null, "open", "live"]);
      assert.ok(Math.abs(Date.parse(first.body.asOf) - Date.now()) < 60_000);
      assert.ok(first.body.rows.every((row) => row.movement === null), "no copy yet: nothing to compare with");
      assert.deepEqual([(await standing("robo-pairs", "Lima")).body.status, (await standing("robo-pairs", "Lima")).body.movement], ["ok", null]);
      const { rows: [copy] } = await pool.query("SELECT created, published_at FROM arcade_round.league_publish('midnight')");
      assert.equal(copy.created, true);
      // A new result, with no new copy.
      await addPlayer("LateStar");
      await addRound("LateStar", "robo-snake", "trainee", { points: 700 });
      await addRound("Echo", "robo-snake", "trainee", { points: 600 });
      let live = (await board("robo-snake", "trainee", "LateStar")).body;
      assert.deepEqual(live.rows.map((row) => [row.place, row.nickname, row.points, row.movement]), [[1, "LateStar", 700, "new"], [2, "Echo", 600, "new"]]);
      assert.equal(live.publishedAt, copy.published_at.toISOString());
      await nextDay();
      await addRound("Echo", "robo-snake", "trainee", { points: 800 });
      live = (await board("robo-snake", "trainee")).body;
      assert.deepEqual(live.rows.map((row) => [row.nickname, row.movement]), [["Echo", "up"], ["LateStar", "down"]]);
      assert.deepEqual([(await standing("robo-snake", "Echo")).body.place, (await standing("robo-snake", "Echo")).body.movement], [1, "up"]);
      // The copies and the live board rank by one rule.
      const rows = (await asOwner("SELECT player_id, place FROM arcade_round.league_rank_levels() WHERE game = 'robo-pairs' AND level = 'trainee' AND place <= 10 ORDER BY place")).rows;
      assert.deepEqual((await board("robo-pairs", "trainee")).body.rows.map((row) => row.place), rows.map((row) => Number(row.place)));
      await asOwner("DELETE FROM arcade_round.players WHERE nickname = 'LateStar'");
    });

    await t.test("032, 033: the player's card: best place on a game board, today's rounds, streak and perfect rounds; only their own", async () => {
      const card = async (nickname) => (await request("GET", "/arcade/league/me", { origin: null, cookie: nickname ? `rt_player=${players[nickname].device.cookie}` : undefined }));
      assert.deepEqual([(await card()).status, (await card()).body], [200, { player: null }]);
      // 033: the best place is a game board's; its level is one the player has played in that game.
      for (const nickname of ["Charlie", "Delta", "Alpha"]) {
        const best = (await card(nickname)).body.player.best;
        const places = await Promise.all(["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"].map(async (game) => (await gameBoard(game, nickname)).body.you?.place ?? Infinity));
        assert.equal(best.place, Math.min(...places), nickname);
        assert.ok(typeof best.level === "string" && (await board(best.game, best.level, nickname)).body.you, nickname);
        assert.equal((await gameBoard(best.game, nickname)).body.you.place, best.place, nickname);
      }
      await addPlayer("Streaky");
      assert.deepEqual((await card("Streaky")).body.player, { nickname: "Streaky", best: null, today: {}, streak: 0, bestStreak: 0, perfectRounds: 0 });
      // Days back from today: 0, 1, 2 in a row, and an older run of four; two rounds in one day count once.
      for (const [back, game, points, status] of [[0, "robo-snake", 640, "completed"], [0, "robo-snake", 1000, "completed"], [0, "robo-snake", null, "replaced"], [0, "face-lab", null, "open"],
        [1, "robo-snake", 1000, "completed"], [2, "robo-snake", 5, "completed"], [3, "robo-snake", null, "rejected"], [5, "robo-snake", 5, "completed"], [6, "robo-snake", 5, "completed"], [7, "robo-snake", 5, "completed"], [8, "robo-snake", 5, "completed"]]) {
        await asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, points, play_time_ms, elapsed_ms, scoring_version)
          VALUES (gen_random_uuid(), $1, $2, 'master', arcade_round.pool_day(now()) - $3::integer, $4, now(), $5, 1000, 1000, 'league-v1')`, [players.Streaky.id, game, back, status, points]);
      }
      let mine = (await card("Streaky")).body.player;
      assert.deepEqual([mine.streak, mine.bestStreak, mine.perfectRounds], [3, 4, 2]);
      assert.deepEqual(mine.today, { "robo-snake": { used: 3, best: 1000 }, "face-lab": { used: 1, best: null } });
      await asOwner("UPDATE arcade_round.league_rounds SET excluded_at = now(), excluded_reason = 'fixture' WHERE player_id = $1 AND competition_day = arcade_round.pool_day(now()) AND points = 1000", [players.Streaky.id]);
      mine = (await card("Streaky")).body.player;
      assert.deepEqual([mine.perfectRounds, mine.today["robo-snake"].best], [1, 640], "an excluded round earns nothing");
      await asOwner("DELETE FROM arcade_round.league_rounds WHERE player_id = $1 AND competition_day = arcade_round.pool_day(now())", [players.Streaky.id]);
      assert.equal((await card("Streaky")).body.player.streak, 2, "today is not over yet: yesterday keeps the streak");
      await asOwner("DELETE FROM arcade_round.league_rounds WHERE player_id = $1 AND competition_day > arcade_round.pool_day(now()) - 2", [players.Streaky.id]);
      assert.equal((await card("Streaky")).body.player.streak, 0);
      await asOwner("DELETE FROM arcade_round.players WHERE nickname = 'Streaky'");
      await owner.query("CREATE TABLE IF NOT EXISTS public.schema_migrations (name TEXT PRIMARY KEY)");
      await owner.query(readSql("rollback/032_league_player_summary.down.sql"));
      assert.equal((await card("Alpha")).status, 503);
      await owner.query(`BEGIN; ${readSql("migrations/032_league_player_summary.sql")} COMMIT;`);
      assert.equal((await card("Alpha")).status, 200);
    });

    await t.test("033: one board per game by the game total, ranked as league_rank_games; the caller's own row; rollback and again", async () => {
      await owner.query("CREATE TABLE IF NOT EXISTS public.schema_migrations (name TEXT PRIMARY KEY)");
      // The 032 test above applied 032 again: put 033 back over it first.
      await owner.query(readSql("rollback/033_league_game_boards.down.sql"));
      assert.equal((await gameBoard("robo-pairs")).status, 503);
      await owner.query(`BEGIN; ${readSql("migrations/033_league_game_boards.sql")} COMMIT;`);
      for (const game of ["robo-pairs", "robo-snake"]) {
        const { status, body } = await gameBoard(game, "Alpha");
        const ranked = (await asOwner("SELECT r.place, r.total_points, r.play_time_ms, r.levels_played, r.player_id FROM arcade_round.league_rank_games() AS r WHERE r.game = $1 ORDER BY r.place", [game])).rows;
        assert.deepEqual([status, body.game, body.results, body.windowState], [200, game, "live", "open"]);
        const top = ranked.filter((row) => Number(row.place) <= 10);
        assert.deepEqual(body.rows.map((row) => [row.place, row.points, row.playTimeMs, row.levelsPlayed]).sort(), top.map((row) => [Number(row.place), row.total_points, Number(row.play_time_ms), row.levels_played]).sort(), game);
        assert.ok(body.rows.every((row) => row.points > 0 && row.points <= 5000 && row.levelsPlayed >= 1 && row.levelsPlayed <= 5));
        const mine = ranked.find((row) => row.player_id === players.Alpha.id);
        assert.equal(body.you?.place ?? null, mine ? Number(mine.place) : null, "the caller's own row, even below the Top 10");
        const own = (await standing(game, "Alpha")).body;
        if (mine) assert.deepEqual([own.place, own.totalPoints], [body.you.place, body.you.points], "the same place and total as the standing");
        assert.equal((await gameBoard(game)).body.you, null, "no player without a device");
      }
      for (const route of ["", "?game=tetris", "?level=trainee"]) {
        const result = await request("GET", `/arcade/league/game-board${route}`, { origin: null });
        assert.deepEqual([result.status, result.body.code], [400, "bad_request"], route);
      }
      await assert.rejects(pool.query("SELECT 1 FROM arcade_round.league_bests"), { code: "42501" });
    });

    await t.test("031: its rollback puts back the readers of 029, and it applies again", async () => {
      const source = async () => (await owner.query("SELECT md5(string_agg(prosrc, '' ORDER BY proname)) AS md5 FROM pg_proc WHERE proname IN ('league_published_board', 'league_published_standing')")).rows[0].md5;
      const applied = await source();
      await owner.query("CREATE TABLE IF NOT EXISTS public.schema_migrations (name TEXT PRIMARY KEY)");
      await owner.query(readSql("rollback/031_league_live_boards.down.sql"));
      assert.notEqual(await source(), applied);
      assert.deepEqual((await board("robo-snake", "trainee")).body.rows.map((row) => row.points), [700, 600], "the last copy again");
      await owner.query(`BEGIN; ${readSql("migrations/031_league_live_boards.sql")} COMMIT;`);
      assert.equal(await source(), applied);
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
      const boardAfter = (await board("robo-pairs", "trainee")).body;
      assert.deepEqual({ ...boardAfter, asOf: boardBefore.asOf }, boardBefore, "the leaderboard is unchanged");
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

    const counts = async () => (await asOwner(`SELECT (SELECT count(*)::int FROM arcade_round.players) AS players, (SELECT count(*)::int FROM arcade_round.league_rounds) AS rounds,
      (SELECT count(*)::int FROM arcade_round.league_bests) AS bests, (SELECT count(*)::int FROM arcade_round.league_publications) AS copies,
      (SELECT count(*)::int FROM arcade_round.rounds) AS stored, (SELECT value::int FROM arcade_round.usage WHERE name = 'stored_rounds') AS counter`)).rows[0];

    await t.test("030: its rollback restores the audit lists and functions of 029, and it applies again", async () => {
      const shape = async () => (await owner.query(`SELECT (SELECT string_agg(p.oid::regprocedure::text, ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc AS p WHERE p.pronamespace = 'arcade_round'::regnamespace) AS functions,
        (SELECT string_agg(pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid IN ('arcade_round.league_admin_audit'::regclass, 'public.admin_audit_log'::regclass)) AS lists`)).rows[0];
      const applied = await shape();
      await owner.query("CREATE TABLE IF NOT EXISTS public.schema_migrations (name TEXT PRIMARY KEY)");
      await owner.query(readSql("rollback/030_league_resets.down.sql"));
      const back = await shape();
      assert.doesNotMatch(back.functions + back.lists, /reset_player|reset_league|undo_reset|league_reset|league_admin_reset|rebuild_bests/);
      await owner.query(`BEGIN; ${readSql("migrations/030_league_resets.sql")} COMMIT;`);
      assert.deepEqual(await shape(), applied);
    });

    await t.test("resets: Super Admin only, confirmed, and nothing changes when refused", async () => {
      const before = await counts();
      const one = `/players/${players.Lima.id}/reset`;
      for (const who of ["manager", "workshops"]) {
        assert.equal((await adminAs(who, "POST", one, { confirm: true })).status, 403);
        assert.equal((await adminAs(who, "POST", "/reset", { confirm: "RESET" })).status, 403);
      }
      assert.equal((await request("POST", "/admin/league/reset", { body: { confirm: "RESET" } })).status, 401);
      for (const bad of [{}, { confirm: "yes" }, { confirm: "RESET", extra: 1 }]) assert.equal((await adminAs("super", "POST", one, bad)).status, 400);
      for (const bad of [{}, { confirm: true }, { confirm: "reset" }, { confirm: "RESET", extra: 1 }]) assert.equal((await adminAs("super", "POST", "/reset", bad)).status, 400);
      assert.equal((await adminAs("super", "POST", `/players/${randomUUID()}/reset`, { confirm: true })).status, 404);
      assert.deepEqual(await counts(), before);
    });

    await t.test("resetting one player deletes only their results and stored rounds; they leave the live board", async () => {
      const ofLima = (table) => asOwner(`SELECT count(*)::int AS c FROM arcade_round.${table} WHERE player_id = $1`, [players.Lima.id]).then(({ rows }) => rows[0].c);
      await asOwner("SELECT arcade_round.set_limit('league_open_per_minute', 100)");
      const { rows: [opened] } = await pool.query(`SELECT * FROM arcade_round.open_league_round($1, $2::uuid, 'robo-pairs', 'trainee', 1::smallint, $3, $4, '{}', NULL, now())`,
        [players.Lima.device.hash, randomUUID(), randomBytes(64), randomBytes(32)]);
      assert.equal(opened.status, "opened");
      const before = await counts();
      const mine = { rounds: await ofLima("league_rounds"), bests: await ofLima("league_bests") };
      const result = await adminAs("super", "POST", `/players/${players.Lima.id}/reset`, { confirm: true });
      assert.deepEqual([result.status, result.body.data], [200, { ok: true, results: 2 }]);
      assert.deepEqual(await counts(), { ...before, rounds: before.rounds - mine.rounds, bests: before.bests - mine.bests, stored: before.stored - 1, counter: before.counter - 1 });
      assert.deepEqual([await ofLima("league_rounds"), await ofLima("league_bests"), await ofLima("players")], [0, 0, 1]);
      assert.equal((await standing("robo-pairs", "Lima")).body.status, "no_result");
      const { rows: [again] } = await pool.query(`SELECT * FROM arcade_round.open_league_round($1, $2::uuid, 'robo-pairs', 'trainee', 1::smallint, $3, $4, '{}', NULL, now())`,
        [players.Lima.device.hash, randomUUID(), randomBytes(64), randomBytes(32)]);
      assert.deepEqual([again.status, again.attempts_left], ["opened", 4], "their rounds are back");
    });

    // Every League row as the owner sees it, ordered: what an undo must bring back exactly.
    const everything = async () => (await asOwner(`SELECT
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.player_id) FROM arcade_round.players AS p) AS players,
      (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.round_id) FROM arcade_round.league_rounds AS l) AS rounds,
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY b.player_id, b.game, b.level) FROM arcade_round.league_bests AS b) AS bests,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.pub_id) FROM arcade_round.league_publications AS c) AS copies,
      (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.pub_id, d.game, d.level, d.player_id) FROM arcade_round.league_daily_level AS d) AS levels,
      (SELECT jsonb_agg(to_jsonb(g) ORDER BY g.pub_id, g.game, g.player_id) FROM arcade_round.league_daily_game AS g) AS games`)).rows[0];
    const resets = async () => (await adminAs("super", "GET", "/resets")).body.data;
    const undo = (id, who = "super", body = { confirm: true }) => adminAs(who, "POST", `/resets/${id}/undo`, body);

    await t.test("undo of one player's reset: the results come back next to newer ones; Super Admin only, once", async () => {
      const [latest] = await resets();
      assert.deepEqual([latest.kind, latest.nickname, latest.detail.results, latest.canUndo], ["player", "Lima", 2, true]);
      assert.equal((await undo(latest.resetId, "manager")).status, 403);
      assert.equal((await adminAs("manager", "GET", "/resets")).status, 403);
      assert.equal((await undo(latest.resetId, "super", {})).status, 400);
      assert.equal((await undo("abc")).status, 400);
      assert.equal((await undo(999999)).status, 404);
      await addRound("Lima", "robo-pairs", "trainee", { points: 100 }); // worse than the old 870
      await addRound("Lima", "robo-pairs", "engineer", { points: 900 }); // better than the old 700
      const result = await undo(latest.resetId);
      assert.deepEqual([result.status, result.body.data], [200, { ok: true, players: 0, results: 2, renamed: 0 }]);
      const bests = (await asOwner("SELECT level, points FROM arcade_round.league_bests WHERE player_id = $1 ORDER BY level", [players.Lima.id])).rows;
      assert.deepEqual(bests, [{ level: "engineer", points: 900 }, { level: "trainee", points: 870 }]);
      const open = (await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_rounds WHERE player_id = $1 AND status = 'open'", [players.Lima.id])).rows[0].c;
      assert.equal(open, 1, "only the round opened after the reset is open; the older one came back as replaced");
      assert.equal((await undo(latest.resetId)).status, 409, "once");
      assert.deepEqual((await resets()).map((row) => row.canUndo), [false]);
      await asOwner("DELETE FROM arcade_round.rounds AS r USING arcade_round.league_rounds AS l WHERE l.round_id = r.round_id");
      await asOwner("SELECT arcade_round.recount_usage()");
      await asOwner("UPDATE arcade_round.league_rounds SET status = 'replaced', reason = 'replaced', ended_at = now() WHERE status = 'open'");
    });

    await t.test("undo of a League reset brings back every row exactly, and the copies are immutable again", async () => {
      const before = await everything();
      assert.equal((await adminAs("super", "POST", "/reset", { confirm: "RESET" })).status, 200);
      const one = (await resets())[0];
      assert.deepEqual([one.kind, one.canUndo], ["league", true]);
      const parallel = await Promise.all([undo(one.resetId), undo(one.resetId)]);
      assert.deepEqual(parallel.map((row) => row.status).sort(), [200, 409], "two clicks undo once");
      assert.deepEqual(await everything(), before);
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_reset_rows")).rows[0].c, 0, "nothing personal stays in the archive");
      await assert.rejects(asOwner("DELETE FROM arcade_round.league_publications"), /snapshot_immutable/);
    });

    await t.test("undo after people joined again: same person merged, taken nickname numbered, taken device kept, newest reset first", async () => {
      const sneak = async (nickname, deviceOf) => {
        const device = deviceOf ?? identity.newDevice();
        const { rows: [row] } = await asOwner(`INSERT INTO arcade_round.players (nickname, nickname_key, code_hash, device_hash)
          VALUES ($1, arcade_round.nickname_key($1), $2, $3) RETURNING player_id`, [nickname, identity.codeHash(generatePlayerCode()), device.hash]);
        players[`new ${nickname}`] = { id: row.player_id, device };
        return row.player_id;
      };
      const before = await everything();
      const old = Object.fromEntries(before.players.map((row) => [row.nickname, row.player_id]));
      await adminAs("super", "POST", "/reset", { confirm: "RESET" });
      const first = (await resets())[0].resetId;
      const kilo = await sneak("Kilo", players.Kilo.device); // the same person, back on their device
      const juliet = await sneak("juliet"); // someone else took the name
      const stranger = await sneak("Stranger", players.India.device); // another player on India's device
      await addRound("new Kilo", "robo-pairs", "trainee", { points: 999 });
      await addRound("new juliet", "robo-pairs", "trainee", { points: 10 });
      assert.equal((await pool.query("SELECT created FROM arcade_round.league_publish('midnight')")).rows[0].created, true);
      await adminAs("super", "POST", `/players/${stranger}/reset`, { confirm: true });
      const second = (await resets())[0].resetId;
      assert.equal((await undo(first)).status, 409, "the newer reset first");
      assert.equal((await undo(second)).status, 200);
      const result = await undo(first);
      assert.deepEqual([result.status, result.body.data.players, result.body.data.renamed], [200, before.players.length, 1]);
      const after = await everything();
      const byId = Object.fromEntries(after.players.map((row) => [row.player_id, row]));
      assert.equal(after.players.length, before.players.length + 2, "Kilo is one player; the two others are new");
      assert.equal(byId[old.Kilo], undefined);
      assert.equal(byId[kilo].nickname, "Kilo");
      assert.equal(byId[juliet].nickname, "juliet");
      assert.equal(byId[old.Juliet].nickname, "Juliet_2");
      assert.deepEqual([byId[old.India].nickname, byId[old.India].device_hash, byId[stranger].device_hash], ["India", null, players.India.device.hash]);
      assert.equal(after.rounds.length, before.rounds.length + 2);
      const best = after.bests.find((row) => row.player_id === kilo && row.game === "robo-pairs" && row.level === "trainee");
      assert.equal(best.points, 999);
      assert.equal((await board("robo-pairs", "trainee")).body.rows[0].nickname, "Kilo");
      assert.equal(after.copies.filter((row) => row.kind === "daily" && row.riyadh_date === after.copies.at(-1).riyadh_date).length, 1, "one copy a day still");
      const names = (await asOwner("SELECT detail FROM arcade_round.league_admin_audit WHERE action = 'rename_player' ORDER BY at DESC LIMIT 1")).rows[0].detail;
      assert.deepEqual(names, { from: "Juliet", to: "Juliet_2" });
      const general = (await owner.query("SELECT count(*)::int AS c FROM admin_audit_log WHERE action = 'league_reset_undone'")).rows[0].c;
      assert.equal(general, 4);
    });

    await t.test("a failed audit row undoes the reset; a closed competition refuses both", async () => {
      const before = await counts();
      await owner.query(`CREATE FUNCTION public.test_fail_reset() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'fixture'; END $f$;
        CREATE TRIGGER test_fail_reset BEFORE INSERT ON public.admin_audit_log FOR EACH ROW WHEN (NEW.action = 'league_reset') EXECUTE FUNCTION public.test_fail_reset()`);
      assert.equal((await adminAs("super", "POST", "/reset", { confirm: "RESET" })).status, 500);
      await owner.query("DROP TRIGGER test_fail_reset ON public.admin_audit_log; DROP FUNCTION public.test_fail_reset()");
      assert.deepEqual(await counts(), before);
      // A closing copy, inside a transaction that is rolled back.
      await owner.query("BEGIN; SET LOCAL ROLE arcade_round_owner");
      await owner.query("INSERT INTO arcade_round.league_finalization (ends_at, closing_pub_id, closed_at) SELECT now(), max(pub_id), now() FROM arcade_round.league_publications");
      assert.equal((await owner.query("SELECT status FROM arcade_round.league_admin_reset('1')")).rows[0].status, "results_closed");
      assert.equal((await owner.query("SELECT status FROM arcade_round.league_admin_reset_player('1', $1)", [players.Alpha.id])).rows[0].status, "results_closed");
      assert.equal((await owner.query("SELECT status FROM arcade_round.league_admin_undo_reset('1', 1)")).rows[0].status, "results_closed");
      assert.ok((await owner.query("SELECT bool_or(can_undo) AS any FROM arcade_round.league_admin_resets()")).rows[0].any !== true);
      await owner.query("ROLLBACK");
    });

    await t.test("resetting the League empties it, keeps the schedule and other rounds, and the copies are immutable again", async () => {
      const before = await counts();
      const window = (await asOwner("SELECT * FROM arcade_round.league_window")).rows;
      const results = await Promise.all([adminAs("super", "POST", "/reset", { confirm: "RESET" }), adminAs("super", "POST", "/reset", { confirm: "RESET" })]);
      assert.deepEqual(results.map((result) => result.status), [200, 200], "a second reset finds nothing to delete");
      assert.equal(Math.max(...results.map((result) => result.body.data.players)), before.players);
      assert.deepEqual(await counts(), { players: 0, rounds: 0, bests: 0, copies: 0, stored: 1, counter: 1 }, "a round outside the League stays");
      assert.deepEqual((await asOwner("SELECT * FROM arcade_round.league_window")).rows, window);
      assert.deepEqual((await board("robo-pairs", "trainee")).body.rows, []);
      assert.equal((await standing("robo-pairs", "Alpha")).body.status, "no_player", "their device has to join again");
      const { rows } = await owner.query("SELECT action, target_type, target_id, detail FROM admin_audit_log WHERE action LIKE 'league%reset' ORDER BY action DESC, id DESC");
      assert.ok(rows.every((row) => row.target_type === "league_results"));
      assert.ok(rows.some((row) => row.action === "league_player_reset" && row.target_id === players.Lima.id));
      assert.ok(rows.some((row) => row.action === "league_reset" && row.target_id === "all" && row.detail.copies === before.copies));
      // The League works again, and no one can change a copy.
      await addPlayer("Newcomer");
      await addRound("Newcomer", "robo-pairs", "trainee", { points: 500 });
      assert.equal((await pool.query("SELECT created FROM arcade_round.league_publish('midnight')")).rows[0].created, true);
      assert.deepEqual((await board("robo-pairs", "trainee")).body.rows.map((row) => row.nickname), ["Newcomer"]);
      for (const table of ["league_publications", "league_daily_level", "league_daily_game"]) await assert.rejects(asOwner(`DELETE FROM arcade_round.${table}`), /snapshot_immutable/);
      await assert.rejects(owner.query(readSql("rollback/030_league_resets.down.sql")), /must not be rolled back/);
      await owner.query("ROLLBACK");
    });

    // The weekly rule as a jar of rounds: five to start, one more each Sunday 00:00 in Riyadh, never above five.
    const week = (day) => Math.floor((Date.parse(day) - Date.parse("2000-01-02")) / (7 * 864e5));
    const jar = (days, today) => {
      const used = days.map(week).sort((a, b) => a - b);
      let left = 5;
      for (let w = used[0] ?? week(today); w <= week(today); w += 1) {
        left -= used.filter((item) => item === w).length;
        if (w < week(today)) left = Math.min(5, left + 1);
      }
      return left;
    };
    const dayAfter = (day, days) => new Date(Date.parse(day) + days * 864e5).toISOString().slice(0, 10);
    const roundOn = (id, game, level, day) => asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, reason)
      VALUES ($1, $2, $3, $4, $5::date, 'no_result', ($5::date + time '12:00') AT TIME ZONE 'Asia/Riyadh', 'expired')`, [randomUUID(), id, game, level, day]);
    const leftAt = async (id, game, level, at) => (await asOwner("SELECT arcade_round.league_rounds_left($1, $2, $3, $4::timestamptz) AS n", [id, game, level, at])).rows[0].n;

    await t.test("034: rounds left are a jar of five that gains one every Sunday, for 30 random players' histories over 14 weeks", async () => {
      await addPlayer("Weekly");
      const id = players.Weekly.id;
      const first = "2027-02-03"; // a Wednesday
      assert.deepEqual([week("2027-02-06"), week("2027-02-07")], [week(first), week(first) + 1], "the week turns on a Sunday");
      let seed = 7; const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
      let checked = 0;
      for (const game of ["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"]) {
        for (const level of ["trainee", "engineer", "expert", "master", "legend"]) {
          const days = []; const eager = random();
          for (let d = 0; d < 98; d += 1) {
            const day = dayAfter(first, d);
            while (jar(days, day) > 0 && random() < eager * 0.5) { days.push(day); await roundOn(id, game, level, day); }
            if (d % 9 === 0 || d === 97) { assert.equal(await leftAt(id, game, level, `${day}T09:00:00Z`), jar(days, day), `${game} ${level} ${day}: ${days}`); checked += 1; }
          }
        }
      }
      assert.ok(checked >= 300);
    });

    await t.test("034: opening a round takes one; none left is refused until Sunday 00:00 in Riyadh; two quiet weeks give two", async () => {
      await addPlayer("Opener");
      const { hash } = players.Opener.device;
      await asOwner("SELECT arcade_round.set_league_window('2027-02-01T00:00:00+03', '2027-06-01T00:00:00+03')");
      const open = async (at, level = "trainee") => { const { rows: [row] } = await pool.query("SELECT * FROM arcade_round.open_league_round($1, $2::uuid, 'robo-pairs', $5, 1::smallint, $3, $4, '{}', NULL, $6::timestamptz)", [hash, randomUUID(), randomBytes(64), randomBytes(32), level, at]); return [row.status, row.attempts_left]; };
      const used = async (at) => (await pool.query("SELECT used FROM arcade_round.league_status($1, $2::timestamptz) WHERE game = 'robo-pairs' AND level = 'trainee'", [hash, at])).rows[0].used;
      for (const left of [4, 3, 2, 1, 0]) assert.deepEqual(await open("2027-02-03T09:00:00Z"), ["opened", left]);
      assert.equal(await used("2027-02-03T09:00:00Z"), 5);
      assert.deepEqual(await open("2027-02-04T09:00:00Z"), ["attempts_exhausted", 0], "the next day brings nothing");
      assert.deepEqual(await open("2027-02-04T09:00:00Z", "engineer"), ["opened", 4], "other levels are counted apart");
      assert.deepEqual(await open("2027-02-06T20:59:59Z"), ["attempts_exhausted", 0], "Saturday 23:59:59 in Riyadh");
      assert.deepEqual(await open("2027-02-06T21:00:00Z"), ["opened", 0], "Sunday 00:00 in Riyadh");
      assert.equal(await used("2027-02-21T09:00:00Z"), 3, "two Sundays later: two rounds");
      assert.equal(await used("2027-05-30T09:00:00Z"), 0, "never more than five");
      // Eight opens at once, against a full jar: never more than five in all, one of them open.
      await addPlayer("Racer");
      const race = await Promise.allSettled(Array.from({ length: 8 }, () => pool.query("SELECT status FROM arcade_round.open_league_round($1, $2::uuid, 'robo-pairs', 'trainee', 1::smallint, $3, $4, '{}', NULL, '2027-02-03T09:00:00Z')", [players.Racer.device.hash, randomUUID(), randomBytes(64), randomBytes(32)])));
      const outcomes = race.map((item) => (item.status === "fulfilled" ? item.value.rows[0].status : item.reason.message));
      assert.ok(outcomes.every((item) => ["opened", "attempts_exhausted", "storage_busy"].includes(item)), JSON.stringify(outcomes));
      const raced = (await asOwner("SELECT status FROM arcade_round.league_rounds WHERE player_id = $1", [players.Racer.id])).rows;
      assert.equal(raced.length, outcomes.filter((item) => item === "opened").length);
      assert.ok(raced.length >= 1 && raced.length <= 5 && raced.filter((row) => row.status === "open").length === 1);
      const reserve = async (at) => (await pool.query("SELECT status FROM arcade_round.reserve_league_board($1, $2::uuid, 'master', 1, ARRAY['k1'], $3::timestamptz)", [hash, randomUUID(), at])).rows[0].status;
      for (let i = 0; i < 5; i += 1) await roundOn(players.Opener.id, "circuit-rush", "master", "2027-02-03");
      assert.equal(await reserve("2027-02-06T20:59:59Z"), "attempts_exhausted", "no board is reserved without a round left");
      await assert.rejects(pool.query("SELECT arcade_round.league_rounds_left($1, 'robo-pairs', 'trainee', now())", [players.Opener.id]), /permission denied/);
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_rounds_rule"), /permission denied/);
    });

    await t.test("034: its rollback brings back five a day; applied to a League with rounds, everyone starts with five", async () => {
      await owner.query("CREATE TABLE IF NOT EXISTS public.schema_migrations (name TEXT PRIMARY KEY)");
      const today = new Date().toISOString();
      await addPlayer("Before");
      const { id, device } = players.Before;
      const riyadh = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
      for (let i = 0; i < 5; i += 1) await asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, reason)
        VALUES ($1, $2, 'robo-pairs', 'trainee', $3, 'no_result', now() - interval '1 second', 'expired')`, [randomUUID(), id, riyadh]);
      const used = async () => (await pool.query("SELECT used FROM arcade_round.league_status($1, $2::timestamptz) WHERE game = 'robo-pairs' AND level = 'trainee'", [device.hash, today])).rows[0].used;
      const source = async () => (await owner.query("SELECT proname, prosrc FROM pg_proc WHERE pronamespace = 'arcade_round'::regnamespace AND proname IN ('open_league_round', 'reserve_league_board', 'league_status') ORDER BY proname")).rows;
      const weekly = await source();
      await owner.query(readSql("rollback/034_league_weekly_rounds.down.sql"));
      assert.equal(await used(), 5, "five used today, by the daily rule");
      assert.ok((await source()).every((row) => !/league_rounds_left/.test(row.prosrc)));
      await owner.query(`BEGIN; ${readSql("migrations/034_league_weekly_rounds.sql")} COMMIT;`);
      assert.deepEqual(await source(), weekly);
      assert.equal(await used(), 0, "rounds of the daily rule are not counted");
      await asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, reason)
        VALUES ($1, $2, 'robo-pairs', 'trainee', $3, 'no_result', now(), 'expired')`, [randomUUID(), id, riyadh]);
      assert.equal(await used(), 1, "a round opened since is");
      // After "Reset the League" the table is empty, but an undo can bring the old rounds back: the rule still starts now.
      const startsAt = async () => (await asOwner("SELECT starts_at = '-infinity' AS always FROM arcade_round.league_rounds_rule")).rows[0].always;
      await owner.query(readSql("rollback/034_league_weekly_rounds.down.sql"));
      assert.equal((await adminAs("super", "POST", "/reset", { confirm: "RESET" })).status, 200);
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_rounds")).rows[0].c, 0);
      await owner.query(`BEGIN; ${readSql("migrations/034_league_weekly_rounds.sql")} COMMIT;`);
      assert.equal(await startsAt(), false);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
