const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// League daily publication (Stage F-1, migration 023), in the database: the per-level boards and the internal
// game-total standings, their immutability, one copy per Riyadh day, the missed-publication catch-up, the
// player's own standing, and how deletion, moderation and exclusions show. A disposable local PostgreSQL built
// from the project's schema and every migration; the restricted runtime role; days simulated through the
// owner-only league_publish_at. Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
// Without migrations 031 and 032 (live boards and the player's card, league-boards-db): this suite checks the daily copies themselves, through the
// readers that show a copy as it is. The same code still shows the closing copy (league-finalization-db).
const migrations = fs.readdirSync(path.join(root, "backend/database/migrations")).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort()
  .filter((name) => name < "031");
const PLAYER_SECRET = "fixture-only-player-identity-secret-32-bytes!";

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// 00:00 Riyadh of a date is 21:00 UTC the day before.
const riyadhMidnight = (date) => new Date(Date.parse(`${date}T00:00:00+03:00`)).toISOString();
const at = (date, time) => new Date(Date.parse(`${date}T${time}+03:00`)).toISOString();

test("League daily publication: ranking, ties, immutability, one copy a day, catch-up and personal standing", { timeout: 300_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-league-publication-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const ownerPassword = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  fs.writeFileSync(passwordFile, ownerPassword, { mode: 0o600 });
  let started = false; let owner; let pool;
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=40`, "-w", "start"]);
    const connect = async () => { const client = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password: ownerPassword, database: "postgres", ssl: false }); await client.connect(); return client; };
    owner = await connect();
    await owner.query("CREATE ROLE anon; CREATE ROLE authenticated;");
    await owner.query(readSql("schema.sql"));
    await owner.query(readSql("createRuntimeRole.sql"));
    await owner.query(readSql("createArcadeFaceLabOwner.sql"));
    await owner.query(readSql("createArcadeRoundOwner.sql"));
    for (const name of migrations) await owner.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
    await owner.query(readSql("runtimePermissions.sql"));
    await owner.query(`ALTER ROLE robotactic_app LOGIN PASSWORD '${appPassword}'`);
    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 6 });

    const asOwner = async (sql, values, client = owner) => { await client.query("SET ROLE arcade_round_owner"); try { return await client.query(sql, values); } finally { await client.query("RESET ROLE"); } };
    const { createIdentityKeys } = require("../backend/services/playerIdentity");
    const identity = createIdentityKeys(PLAYER_SECRET);
    const players = {};
    const addPlayer = async (nickname) => {
      const device = identity.newDevice();
      const { rows: [row] } = await asOwner(`INSERT INTO arcade_round.players (nickname, nickname_key, code_hash, device_hash)
        VALUES ($1, arcade_round.nickname_key($1), $2, $3) RETURNING player_id`, [nickname, randomBytes(32), device.hash]);
      players[nickname] = { id: row.player_id, device };
    };
    let minute = 0;
    // A completed round and the best it makes (the C26 rule, as commit_league_batch applies it).
    const play = async (nickname, game, level, points, playTimeMs) => {
      const roundId = randomUUID();
      minute += 1;
      const ended = new Date(Date.UTC(2027, 0, 10, 9, 0) + minute * 60_000).toISOString();
      await asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, started_at, ended_at,
          points, play_time_ms, elapsed_ms, flags, scoring_version)
        VALUES ($1, $2, $3, $4, '2027-01-10', 'completed', $5, $5, $5, $6, $7, $7, '{}', 'league-v1')`,
      [roundId, players[nickname].id, game, level, ended, points, playTimeMs]);
      await asOwner(`INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (player_id, game, level) DO UPDATE
        SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at
        WHERE EXCLUDED.points > b.points OR (EXCLUDED.points = b.points AND EXCLUDED.play_time_ms / 100 < b.play_time_ms / 100)`,
      [players[nickname].id, game, level, points, playTimeMs, roundId, ended]);
      return roundId;
    };
    const publishAt = async (iso, source = "midnight", client = owner) =>
      (await asOwner("SELECT * FROM arcade_round.league_publish_at($1, $2::timestamptz)", [source, iso], client)).rows[0];
    const board = async (game, level, nickname) => (await pool.query("SELECT * FROM arcade_round.league_published_board($1, $2, $3)",
      [game, level, nickname ? players[nickname].device.hash : null])).rows.map((row) => ({ ...row, place: Number(row.place) }));
    const standing = async (game, nickname) => {
      const row = (await pool.query("SELECT * FROM arcade_round.league_published_standing($1, $2)", [game, nickname === null ? null : players[nickname].device.hash])).rows[0];
      return { ...row, place: row.place === null ? null : Number(row.place), play_time_ms: row.play_time_ms === null ? null : Number(row.play_time_ms) };
    };
    const digest = async () => (await asOwner(`SELECT
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s', pub_id, riyadh_date, published_at, source), ',' ORDER BY pub_id), '')) FROM arcade_round.league_publications) AS p,
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s', pub_id, game, level, player_id, place, points, play_time_ms, prev_place), ',' ORDER BY pub_id, game, level, player_id), '')) FROM arcade_round.league_daily_level) AS l,
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s', pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place), ',' ORDER BY pub_id, game, player_id), '')) FROM arcade_round.league_daily_game) AS g`)).rows[0];

    for (const name of ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima", "Mike", "ZeroOnly", "Quiet", "سارة"]) await addPlayer(name);
    // Robo Snake · Trainee: Bravo and Charlie equal points, 0.05 s apart (same tenth): shared 2nd; Delta 0.2 s slower: 4th.
    await play("Alpha", "robo-snake", "trainee", 990, 40_000);
    await play("Bravo", "robo-snake", "trainee", 950, 41_000);
    await play("Charlie", "robo-snake", "trainee", 950, 41_050);
    await play("Delta", "robo-snake", "trainee", 950, 41_200);
    // Echo … India descending; Juliet, Kilo and Lima tie at 10th; Mike is 13th.
    let points = 940;
    for (const name of ["Echo", "Foxtrot", "Golf", "Hotel", "India"]) { await play(name, "robo-snake", "trainee", points, 45_000); points -= 10; }
    for (const name of ["Juliet", "Kilo", "Lima"]) await play(name, "robo-snake", "trainee", 880, 50_000);
    await play("Mike", "robo-snake", "trainee", 100, 99_000);
    await play("ZeroOnly", "robo-snake", "trainee", 0, 30_000);
    // Other levels for game totals (missing levels count 0).
    await play("Mike", "robo-snake", "engineer", 900, 60_000);
    await play("Mike", "robo-snake", "legend", 800, 70_000);
    await play("Alpha", "robo-snake", "engineer", 100, 20_000);
    await play("ZeroOnly", "robo-snake", "engineer", 0, 30_000);
    await play("سارة", "robo-pairs", "expert", 640, 33_000);

    await t.test("023 needs 022; the runtime role reads no copy, cannot choose a time, and the live board is gone", async () => {
      await owner.query("CREATE DATABASE bare");
      const bare = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password: ownerPassword, database: "bare", ssl: false });
      await bare.connect();
      try { await assert.rejects(bare.query(readSql("migrations/023_league_daily_publication.sql")), /migration 022 before migration 023/); } finally { await bare.end(); }
      for (const table of ["league_publications", "league_daily_level", "league_daily_game"]) {
        await assert.rejects(pool.query(`SELECT 1 FROM arcade_round.${table}`), { code: "42501" }, table);
        await assert.rejects(pool.query(`DELETE FROM arcade_round.${table}`), { code: "42501" }, table);
      }
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_publish_at('midnight', now())"), { code: "42501" });
      const live = await owner.query("SELECT count(*)::int AS c FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'arcade_round' AND p.proname = 'league_board'");
      assert.equal(live.rows[0].c, 0, "league_board is removed (TQ-4)");
    });

    await t.test("before any copy: empty boards, standing not_published; no window: nothing is published", async () => {
      assert.deepEqual(await board("robo-snake", "trainee"), []);
      assert.equal((await standing("robo-snake", "Alpha")).status, "not_published");
      assert.equal((await standing("robo-snake", null)).status, "no_player");
      const none = await publishAt(riyadhMidnight("2027-01-11"));
      assert.equal(none.created, false, "no window: no publication");
      const latest = (await pool.query("SELECT * FROM arcade_round.league_publication_latest()")).rows[0];
      assert.deepEqual([latest.riyadh_date, latest.window_state], [null, "closed"]);
    });

    // The competition: 2027-01-10 10:00 Riyadh to 2027-01-20 12:00 Riyadh.
    await asOwner("SELECT arcade_round.set_league_window($1::timestamptz, $2::timestamptz)", [at("2027-01-10", "10:00:00"), at("2027-01-20", "12:00:00")]);

    await t.test("the window: no copy on the first day (its 00:00 is before the start) or after the end", async () => {
      assert.equal((await publishAt(at("2027-01-10", "10:17:00"), "catch_up")).created, false, "opening day: no midnight was due");
      assert.equal((await publishAt(at("2027-01-20", "12:00:00"), "catch_up")).created, false, "at ends_at: closed");
      // No daily copy after the end. The closing copy (migration 029) is taken only from ends_at + 10 minutes; its
      // own tests are in league-finalization-db.test.cjs, so this file never takes one.
      assert.equal((await publishAt(at("2027-01-20", "12:09:59.999"))).created, false, "after the end, before the closing copy is due");
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_publications")).rows[0].c, 0);
    });

    let first;
    await t.test("the Riyadh date: 20:59:59 UTC is still the day before, 21:00 UTC is the new day", async () => {
      assert.equal((await asOwner("SELECT arcade_round.pool_day('2027-01-10T20:59:59Z'::timestamptz)::text AS d")).rows[0].d, "2027-01-10");
      first = await publishAt("2027-01-10T21:00:00Z");
      assert.equal(first.created, true);
      const row = (await asOwner("SELECT riyadh_date::text AS d, source, published_at FROM arcade_round.league_publications")).rows[0];
      assert.deepEqual([row.d, row.source, row.published_at.toISOString()], ["2027-01-11", "scheduled", "2027-01-10T21:00:00.000Z"]);
      assert.ok(Number(first.snapshot_bytes) > 0, "the copies' size is reported (P-3)");
    });

    await t.test("per-level board: points then play time in 0.1 s; shared places 1, 2, 2, 4; everyone tied at 10th shown; 0 points never", async () => {
      const rows = await board("robo-snake", "trainee");
      assert.deepEqual(rows.map((row) => [row.place, row.nickname, row.points]), [
        [1, "Alpha", 990], [2, "Bravo", 950], [2, "Charlie", 950], [4, "Delta", 950], [5, "Echo", 940], [6, "Foxtrot", 930],
        [7, "Golf", 920], [8, "Hotel", 910], [9, "India", 900], [10, "Juliet", 880], [10, "Kilo", 880], [10, "Lima", 880]]);
      assert.ok(rows.every((row) => row.movement === "new" && row.is_you === false && row.deleted === false));
      assert.ok(!rows.some((row) => row.nickname === "ZeroOnly" || row.nickname === "Mike"));
      const mine = await board("robo-snake", "trainee", "Mike");
      assert.deepEqual(mine.filter((row) => row.is_you).map((row) => [row.place, row.nickname]), [[13, "Mike"]], "own row below the Top 10");
      assert.deepEqual(await board("robo-snake", "master"), [], "a level nobody scored on is empty");
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_published_board('robo-snake', NULL, NULL)"), /bad_request/, "no all-levels board");
    });

    await t.test("game totals: the sum of level bests above 0 (missing levels 0), ranked the same way, never a public list", async () => {
      const games = (await asOwner(`SELECT p.nickname, g.place::int, g.total_points, g.play_time_ms::int, g.levels_played
        FROM arcade_round.league_daily_game g JOIN arcade_round.players p USING (player_id) WHERE g.game = 'robo-snake' ORDER BY g.place, p.nickname`)).rows;
      assert.deepEqual(games.slice(0, 2).map((row) => [row.place, row.nickname, row.total_points, row.play_time_ms, row.levels_played]),
        [[1, "Mike", 1800, 229_000, 3], [2, "Alpha", 1090, 60_000, 2]]);
      assert.ok(!games.some((row) => row.nickname === "ZeroOnly"), "only results above 0 count (C55)");
      // Bravo and Charlie: the same total in the same tenth share the place.
      const bc = games.filter((row) => ["Bravo", "Charlie"].includes(row.nickname)).map((row) => row.place);
      assert.equal(bc[0], bc[1]);
    });

    await t.test("personal standing: the caller's own overall place and total only", async () => {
      assert.deepEqual(await standing("robo-snake", "Mike"), { status: "ok", place: 1, total_points: 1800, play_time_ms: 229_000, levels_played: 3, movement: "new" });
      assert.equal((await standing("robo-snake", "ZeroOnly")).status, "no_result", "0 points: no standing");
      assert.equal((await standing("robo-snake", "Quiet")).status, "no_result");
      assert.equal((await standing("robo-pairs", "سارة")).place, 1);
      assert.equal((await standing("robo-snake", null)).status, "no_player");
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_published_standing('robo-snake', 'not-a-device')"), /bad_request/);
    });

    await t.test("copies are immutable for every role; a second copy of the same day is never taken", async () => {
      const before = await digest();
      for (const sql of ["UPDATE arcade_round.league_daily_level SET points = 1", "DELETE FROM arcade_round.league_daily_level",
        "UPDATE arcade_round.league_daily_game SET place = 1", "DELETE FROM arcade_round.league_daily_game",
        "UPDATE arcade_round.league_publications SET source = 'catch_up'", "DELETE FROM arcade_round.league_publications",
        "TRUNCATE arcade_round.league_daily_level", "TRUNCATE arcade_round.league_daily_game", "TRUNCATE arcade_round.league_publications CASCADE"]) {
        await assert.rejects(asOwner(sql), /snapshot_immutable/, sql);
      }
      await play("Quiet", "robo-snake", "trainee", 1000, 10_000);
      const again = await publishAt("2027-01-11T08:00:00Z", "catch_up");
      assert.equal(again.created, false);
      assert.equal(again.published_at.toISOString(), "2027-01-10T21:00:00.000Z", "the day's copy is reported, not replaced");
      assert.deepEqual(await digest(), before);
      assert.equal((await board("robo-snake", "trainee"))[0].nickname, "Alpha", "a new best waits for the next copy");
    });

    await t.test("the next day: movement against the previous copy; the new best appears", async () => {
      assert.equal((await publishAt("2027-01-11T21:00:00Z")).created, true);
      const rows = await board("robo-snake", "trainee");
      assert.deepEqual(rows.slice(0, 2).map((row) => [row.place, row.nickname, row.movement]), [[1, "Quiet", "new"], [2, "Alpha", "down"]]);
      assert.ok(!rows.some((row) => row.nickname === "Juliet"), "pushed from 10th to 11th");
      assert.equal((await standing("robo-snake", "Mike")).movement, "same");
    });

    await t.test("missed midnight: the next upkeep publishes once at its real time; a skipped day is never back-filled", async () => {
      // The 13th's scheduler was down all day; the 14th's midnight never ran and the 03:17 upkeep publishes it, stamped 03:17.
      const late = await publishAt(at("2027-01-14", "03:17:00"), "catch_up");
      assert.equal(late.created, true);
      const row = (await asOwner("SELECT source, published_at FROM arcade_round.league_publications WHERE riyadh_date = '2027-01-14'")).rows[0];
      assert.deepEqual([row.source, row.published_at.toISOString()], ["catch_up", new Date(at("2027-01-14", "03:17:00")).toISOString()]);
      assert.equal((await publishAt(at("2027-01-14", "04:17:00"), "catch_up")).created, false, "once");
      assert.deepEqual((await asOwner("SELECT riyadh_date::text AS d FROM arcade_round.league_publications ORDER BY 1")).rows.map((r) => r.d),
        ["2027-01-11", "2027-01-12", "2027-01-14"], "the 13th is not back-filled");
    });

    await t.test("a midnight run and a catch-up at once: exactly one copy", async () => {
      const [a, b] = [await connect(), await connect()];
      try {
        const results = await Promise.all([publishAt(riyadhMidnight("2027-01-15"), "midnight", a), publishAt(riyadhMidnight("2027-01-15"), "catch_up", b)]);
        assert.deepEqual(results.map((r) => r.created).sort(), [false, true]);
        assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_publications WHERE riyadh_date = '2027-01-15'")).rows[0].c, 1);
      } finally { await a.end(); await b.end(); }
    });

    await t.test("an exclusion shows at the next publication only (decision 11)", async () => {
      const round = await play("India", "robo-snake", "trainee", 1000, 5_000); // ties Quiet on points, faster
      await publishAt(riyadhMidnight("2027-01-16"));
      assert.equal((await board("robo-snake", "trainee"))[0].nickname, "India");
      const before = await digest();
      assert.equal((await pool.query("SELECT * FROM arcade_round.league_admin_exclude('1', $1, 'Replay checked by staff')", [round])).rows[0].status, "done");
      assert.equal((await board("robo-snake", "trainee"))[0].nickname, "India", "the published copy is unchanged");
      assert.deepEqual(await digest(), before);
      await publishAt(riyadhMidnight("2027-01-17"));
      const rows = await board("robo-snake", "trainee");
      assert.deepEqual([rows[0].nickname, rows.find((row) => row.nickname === "India").points], ["Quiet", 900]);
    });

    await t.test("moderation changes only the name shown: places, points and the stored copy stay", async () => {
      const before = await digest();
      await pool.query("SELECT * FROM arcade_round.league_admin_rename('1', $1, 'AlphaPrime')", [players.Alpha.id]);
      await pool.query("SELECT * FROM arcade_round.league_admin_set_hidden('1', $1, true)", [players.Bravo.id]);
      const rows = await board("robo-snake", "trainee", "Bravo");
      const alpha = rows.find((row) => row.nickname === "AlphaPrime");
      const bravo = rows.find((row) => row.is_you);
      assert.deepEqual([alpha.place, alpha.points], [2, 990]);
      assert.deepEqual([bravo.nickname, bravo.hidden, bravo.place, bravo.points], [null, true, 3, 950]);
      assert.deepEqual(await digest(), before, "no stored row changed");
      await pool.query("SELECT * FROM arcade_round.league_admin_set_hidden('1', $1, false)", [players.Bravo.id]);
    });

    await t.test("a deleted player: the published copy keeps every place; the next publication moves the others up", async () => {
      const before = await digest();
      const echoPlace = (await board("robo-snake", "trainee")).find((row) => row.nickname === "Echo").place;
      await asOwner("DELETE FROM arcade_round.players WHERE player_id = $1", [players.Delta.id]);
      const rows = await board("robo-snake", "trainee");
      const gone = rows.filter((row) => row.deleted);
      assert.equal(gone.length, 1);
      assert.deepEqual([gone[0].nickname, gone[0].hidden, gone[0].points], [null, false, 950]);
      assert.equal(rows.find((row) => row.nickname === "Echo").place, echoPlace, "no place changes in a published copy");
      assert.deepEqual(await digest(), before, "no stored row changed or deleted");
      assert.equal((await standing("robo-snake", "Delta")).status, "no_player", "the deleted player's device has no player");
      await publishAt(riyadhMidnight("2027-01-18"));
      const next = await board("robo-snake", "trainee");
      assert.ok(!next.some((row) => row.deleted));
      assert.equal(next.find((row) => row.nickname === "Echo").place, echoPlace - 1, "players below move up (C44)");
    });

    await t.test("a configured publication time (migration 025): nothing before it, once at it, late copies are catch_up", async () => {
      // 06:00 Riyadh, set through the Dashboard's function (the API checks Super Admin; the window has not started yet).
      const set = (starts, ends, minute) => pool.query("SELECT * FROM arcade_round.league_admin_set_schedule($1::timestamptz, $2::timestamptz, $3)", [starts, ends, minute]).then((r) => r.rows[0]);
      const window = [at("2027-01-10", "10:00:00"), at("2027-01-20", "12:00:00")];
      assert.equal((await set(window[0], window[1], 360)).status, "done");
      assert.equal((await set(window[0], window[1], 360)).status, "unchanged");
      assert.equal((await publishAt(at("2027-01-19", "00:00:00"))).created, false, "00:00 is no longer due");
      assert.equal((await publishAt(at("2027-01-19", "05:59:59"), "catch_up")).created, false);
      const onTime = await publishAt(at("2027-01-19", "06:05:00"), "scheduled");
      assert.equal(onTime.created, true);
      assert.equal((await publishAt(at("2027-01-19", "06:10:00"), "scheduled")).created, false, "never twice a day");
      const row = (await asOwner("SELECT source, published_at FROM arcade_round.league_publications WHERE riyadh_date = '2027-01-19'")).rows[0];
      assert.deepEqual([row.source, row.published_at.toISOString()], ["scheduled", new Date(at("2027-01-19", "06:05:00")).toISOString()]);
      // The time moves earlier after today's due moment has already passed unseen: the next run takes the
      // day once, as catch_up, at its real time; nothing earlier is back-filled.
      assert.equal((await set(window[0], window[1], 180)).status, "done");
      const late = await publishAt(at("2027-01-20", "05:00:00"), "scheduled");
      assert.equal(late.created, true);
      assert.equal((await asOwner("SELECT source FROM arcade_round.league_publications WHERE riyadh_date = '2027-01-20'")).rows[0].source, "catch_up");
      assert.equal((await asOwner("SELECT count(*)::int AS c FROM arcade_round.league_publications WHERE riyadh_date BETWEEN '2027-01-19' AND '2027-01-20'")).rows[0].c, 2);
    });

    await t.test("a schedule change waits for a running publication, and the next run reads the saved time", async () => {
      const [a, b] = [await connect(), await connect()];
      try {
        await asOwner("SELECT arcade_round.set_league_window($1::timestamptz, $2::timestamptz)", [at("2027-02-01", "00:00:00"), at("2027-02-10", "12:00:00")]);
        await a.query("BEGIN");
        await a.query("SELECT * FROM arcade_round.league_admin_set_schedule($1::timestamptz, $2::timestamptz, 120)", [at("2027-02-01", "00:00:00"), at("2027-02-10", "12:00:00")]);
        let settled = false;
        const pending = publishAt(at("2027-02-02", "01:00:00"), "scheduled", b).then((r) => { settled = true; return r; });
        await new Promise((resolve) => setTimeout(resolve, 300));
        assert.equal(settled, false, "the publication waits for the uncommitted schedule change");
        await a.query("COMMIT");
        assert.equal((await pending).created, false, "01:00 is before the new 02:00 publication time");
        assert.equal((await publishAt(at("2027-02-02", "02:00:00"), "scheduled", b)).created, true);
      } finally { await a.query("ROLLBACK").catch(() => {}); await a.end(); await b.end(); }
    });

    await t.test("schedule rules: end after start; a started competition keeps its start; a passed end is final (C42)", async () => {
      const set = (starts, ends, minute = 0) => pool.query("SELECT * FROM arcade_round.league_admin_set_schedule($1::timestamptz, $2::timestamptz, $3)", [starts, ends, minute]).then((r) => r.rows[0]);
      const before = await digest();
      await asOwner("SELECT arcade_round.set_league_window(date_trunc('second', now()) - interval '5 days', date_trunc('second', now()) - interval '1 day')");
      const ended = (await pool.query("SELECT starts_at, ends_at FROM arcade_round.league_admin_schedule()")).rows[0];
      assert.equal((await set(ended.starts_at, new Date(Date.now() + 86_400_000).toISOString())).status, "end_locked");
      await asOwner("SELECT arcade_round.set_league_window(date_trunc('second', now()) - interval '2 days', date_trunc('second', now()) + interval '5 days')");
      const live = (await pool.query("SELECT starts_at, ends_at FROM arcade_round.league_admin_schedule()")).rows[0];
      assert.equal((await set(new Date(Date.now() - 3 * 86_400_000).toISOString(), live.ends_at)).status, "start_locked");
      assert.equal((await set(live.starts_at, new Date(Date.now() - 60_000).toISOString())).status, "end_in_past");
      assert.equal((await set(live.starts_at, live.starts_at)).status, "bad_window");
      const moved = await set(live.starts_at, new Date(Date.now() + 9 * 86_400_000).toISOString());
      assert.deepEqual([moved.status, moved.old_ends.toISOString()], ["done", live.ends_at.toISOString()]);
      await assert.rejects(set(live.starts_at, live.ends_at, 1440), /bad_request/);
      // A start stored to the microsecond and sent back to the millisecond (as a browser does) is the same start.
      await asOwner("SELECT arcade_round.set_league_window(now() - interval '1 day' + interval '123 microseconds', now() + interval '5 days')");
      const micro = (await asOwner("SELECT starts_at, starts_at::text AS exact FROM arcade_round.league_window")).rows[0];
      const kept = await set(micro.starts_at.toISOString(), new Date(Date.now() + 8 * 86_400_000).toISOString());
      assert.equal(kept.status, "done", "not start_locked");
      assert.equal((await asOwner("SELECT starts_at::text AS exact FROM arcade_round.league_window")).rows[0].exact, micro.exact, "the stored start is kept exactly");
      assert.deepEqual(await digest(), before, "no schedule change touches a published copy");
    });

    await t.test("the runtime publish uses the database's clock; the latest copy reports the window", async () => {
      const latest = (await pool.query("SELECT riyadh_date::text AS d, source, window_state FROM arcade_round.league_publication_latest()")).rows[0];
      assert.deepEqual([latest.d, latest.source, latest.window_state], ["2027-02-02", "scheduled", "open"]);
      await asOwner("SELECT arcade_round.set_league_window(now() + interval '1 day', now() + interval '5 days')");
      assert.equal((await pool.query("SELECT window_state FROM arcade_round.league_publication_latest()")).rows[0].window_state, "upcoming");
      // Outside the window now: the runtime call publishes nothing and changes nothing.
      const before = await digest();
      assert.equal((await pool.query("SELECT * FROM arcade_round.league_publish('midnight')")).rows[0].created, false);
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_publish('backfill')"), /bad_request/);
      assert.deepEqual(await digest(), before);
      // A window around now: the runtime call publishes today's copy, stamped with the database's time.
      await asOwner("SELECT arcade_round.set_league_window(now() - interval '3 days', now() + interval '3 days')");
      const published = (await pool.query("SELECT *, now() AS db_now FROM arcade_round.league_publish('catch_up')")).rows[0];
      assert.equal(published.created, true);
      assert.equal(published.published_at.toISOString(), published.db_now.toISOString());
    });
  } finally {
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
