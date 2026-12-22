const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// League closing and official results (F-2a, migration 029; docs/league-f2a-decisions.md D41–D49), as one lifecycle
// on a disposable local PostgreSQL built from the project's schema and every migration, with the restricted runtime
// role and the real Express app (real admin sign-in, fixture admins created here). Rounds are driven through the
// runtime functions with chosen server times (the API's clock, C76); copies through the owner-only
// league_publish_at. Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const migrations = fs.readdirSync(path.join(root, "backend/database/migrations")).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort();
const ORIGIN = "http://127.0.0.1:5998";
const PLAYER_SECRET = "fixture-only-player-identity-secret-32-bytes!";
const ROUND_SECRET = "fixture-only-round-content-secret-32-bytes!!";
const at = (date, time) => new Date(Date.parse(`${date}T${time}+03:00`)).toISOString(); // Riyadh wall time
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("League closing and official results: C14 grace, closing copy, review, finalisation, podium and immutability", { timeout: 300_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-league-finalization-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const ownerPassword = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  fs.writeFileSync(passwordFile, ownerPassword, { mode: 0o600 });
  let started = false; let owner; let pool; let server; const extra = [];
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=60`, "-w", "start"]);
    const connect = async () => { const client = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password: ownerPassword, database: "postgres", ssl: false }); await client.connect(); extra.push(client); return client; };
    owner = await connect();
    await owner.query("CREATE ROLE anon; CREATE ROLE authenticated;");
    await owner.query(readSql("schema.sql"));
    await owner.query(readSql("createRuntimeRole.sql"));
    await owner.query(readSql("createArcadeFaceLabOwner.sql"));
    await owner.query(readSql("createArcadeRoundOwner.sql"));
    // Migrations up to 028, the schema's fingerprint, then 029, its rollback (the fingerprint must match exactly), and
    // 029 again for the lifecycle below.
    const MIGRATION = "029_league_closing_and_finalization.sql";
    for (const name of migrations.filter((item) => item < MIGRATION)) await owner.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
    await owner.query("CREATE TABLE public.schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    const fingerprint = async () => (await owner.query(`SELECT
        (SELECT string_agg(p.oid::regprocedure::text || E'\n' || pg_get_functiondef(p.oid), E'\n' ORDER BY p.oid::regprocedure::text)
           FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname = 'arcade_round') AS functions,
        (SELECT string_agg(p.oid::regprocedure::text, ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
          WHERE n.nspname = 'arcade_round' AND has_function_privilege('robotactic_app', p.oid, 'EXECUTE')) AS grants,
        (SELECT string_agg(c.conrelid::regclass::text || '.' || c.conname || ':' || pg_get_constraintdef(c.oid), ',' ORDER BY c.conrelid::regclass::text, c.conname)
           FROM pg_constraint AS c WHERE c.conrelid IN ('arcade_round.league_publications'::regclass, 'arcade_round.league_admin_audit'::regclass, 'public.admin_audit_log'::regclass)) AS constraints,
        (SELECT string_agg(indexrelid::regclass::text, ',' ORDER BY indexrelid::regclass::text) FROM pg_index WHERE indrelid = 'arcade_round.league_publications'::regclass) AS indexes,
        (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attnum) FROM pg_attribute
          WHERE attrelid = 'arcade_round.league_publications'::regclass AND attnum > 0 AND NOT attisdropped) AS columns,
        (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relkind = 'r') AS tables`)).rows[0];
    const before029 = await fingerprint();
    await owner.query(`BEGIN; ${readSql(`migrations/${MIGRATION}`)} COMMIT;`);
    assert.notDeepEqual(await fingerprint(), before029);
    await owner.query(readSql("rollback/029_league_closing_and_finalization.down.sql"));
    const afterRollback = await fingerprint();
    for (const key of Object.keys(before029)) assert.equal(afterRollback[key], before029[key], `the rollback restores ${key} exactly`);
    await owner.query(`BEGIN; ${readSql(`migrations/${MIGRATION}`)} COMMIT;`);
    await owner.query(readSql("runtimePermissions.sql"));
    await owner.query(`ALTER ROLE robotactic_app LOGIN PASSWORD '${appPassword}'`);
    const { hashPassword } = require("../backend/utils/passwords");
    const passwords = { super: randomBytes(18).toString("base64url"), manager: randomBytes(18).toString("base64url") };
    await owner.query(`INSERT INTO admin_users (full_name, login_name, role_code, password_hash) VALUES
      ('Fixture Super', 'fixture_super', 'super_admin', $1), ('Fixture Manager', 'fixture_manager', 'competition_manager', $2)`,
    [await hashPassword(passwords.super), await hashPassword(passwords.manager)]);
    const superId = String((await owner.query("SELECT id FROM admin_users WHERE login_name = 'fixture_super'")).rows[0].id);

    const asOwner = async (sql, values, client = owner) => { await client.query("SET ROLE arcade_round_owner"); try { return await client.query(sql, values); } finally { await client.query("RESET ROLE"); } };
    for (const [name, value] of Object.entries({ league_open_per_minute: 1000, league_play_per_minute: 1000, owner_live_rounds_max: 5,
      round_lifetime_seconds: 7200, stored_rounds_max: 1000, batch_actions_max: 200, batch_bytes_max: 32768 })) {
      await asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
    }
    const setWindow = (from, to) => asOwner("SELECT arcade_round.set_league_window($1::timestamptz, $2::timestamptz)", [from, to]);

    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 10 });
    const { createRoundKeys } = require("../backend/services/roundKeys");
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
      return { status: response.status, body: text ? JSON.parse(text) : null, setCookie: response.headers.get("set-cookie") };
    };
    const login = async (loginName, password) => (await request("POST", "/auth/login", { body: { login_name: loginName, password } })).setCookie.split(";")[0];
    const cookies = { super: await login("fixture_super", passwords.super), manager: await login("fixture_manager", passwords.manager) };

    // Players (fixtures, created as the operator would): a device each, so a player can read their own standing.
    const { createIdentityKeys, DEVICE_COOKIE } = require("../backend/services/playerIdentity");
    const identity = createIdentityKeys(PLAYER_SECRET);
    const players = {};
    const addPlayer = async (nickname) => {
      const device = identity.newDevice();
      const { rows: [row] } = await asOwner(`INSERT INTO arcade_round.players (nickname, nickname_key, code_hash, device_hash)
        VALUES ($1, arcade_round.nickname_key($1), $2, $3) RETURNING player_id`, [nickname, randomBytes(32), device.hash]);
      players[nickname] = { id: row.player_id, device, cookie: `${DEVICE_COOKIE}=${device.cookie}` };
    };
    for (const name of ["Ali", "Badr", "Camil", "Dana", "Emad", "Fay", "Hind", "Ivan", "Jory", "Kai", "Lea", "Moussa", "Noor", "Zed"]) await addPlayer(name);

    // A completed round and the best it makes (the C26 rule, as commit_league_batch applies it), at a chosen end time.
    const play = async (nickname, game, level, points, playTimeMs, ended) => {
      const roundId = randomUUID();
      const day = (await owner.query("SELECT ((($1::timestamptz) AT TIME ZONE 'Asia/Riyadh')::date)::text AS d", [ended])).rows[0].d;
      await asOwner(`INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, status, issued_at, started_at, ended_at,
          points, play_time_ms, elapsed_ms, flags, scoring_version)
        VALUES ($1, $2, $3, $4, $5, 'completed', $6, $6, $6, $7, $8, $8, '{}', 'league-v1')`,
      [roundId, players[nickname].id, game, level, day, ended, points, playTimeMs]);
      await asOwner(`INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (player_id, game, level) DO UPDATE
        SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at
        WHERE EXCLUDED.points > b.points OR (EXCLUDED.points = b.points AND EXCLUDED.play_time_ms / 100 < b.play_time_ms / 100)`,
      [players[nickname].id, game, level, points, playTimeMs, roundId, ended]);
      return roundId;
    };
    // A real League round through the runtime functions: opened at `opened` (the API's clock), and its last batch
    // arriving at `ended` with the given result. The client may hold an open transaction (in-flight acceptance).
    const openRound = async (nickname, game, level, opened, client = pool) => {
      const roundId = randomUUID();
      const { rows: [row] } = await client.query("SELECT * FROM arcade_round.open_league_round($1, $2::uuid, $3, $4, 1::smallint, $5, $6, '{}', NULL, $7::timestamptz)",
        [players[nickname].device.hash, roundId, game, level, randomBytes(64), randomBytes(32), opened]);
      return { roundId, ...row };
    };
    const finishRound = (nickname, roundId, ended, points, playTimeMs, client = pool) => client.query(
      "SELECT * FROM arcade_round.commit_league_batch($1, $2::uuid, 0, $3, $4, '[{\"n\":1,\"type\":\"end\"}]'::jsonb, '{}', true, '{\"done\":true}'::jsonb, $5::jsonb)",
      [players[nickname].device.hash, roundId, randomBytes(64), randomBytes(32), JSON.stringify({ contactAt: ended, pausedMs: 0, minRttMs: 0, shownMs: 0, mechMs: 0, flags: [],
        final: { status: "completed", points, playTimeMs, elapsedMs: playTimeMs, endedAt: ended, metrics: {} } })]).then((result) => result.rows[0]);
    const publishAt = async (iso, client = owner) => (await asOwner("SELECT * FROM arcade_round.league_publish_at('scheduled', $1::timestamptz)", [iso], client)).rows[0];
    const count = async (sql, values) => Number((await owner.query(sql, values)).rows[0].c);
    const dailyDigest = async () => (await asOwner(`SELECT
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s', pub_id, riyadh_date, published_at, source, kind), ',' ORDER BY pub_id), '')) FROM arcade_round.league_publications WHERE kind = 'daily') AS p,
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s', d.pub_id, game, level, player_id, place, points, play_time_ms, prev_place), ',' ORDER BY d.pub_id, game, level, player_id), ''))
           FROM arcade_round.league_daily_level AS d JOIN arcade_round.league_publications AS p ON p.pub_id = d.pub_id WHERE p.kind = 'daily') AS l,
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s', g.pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place), ',' ORDER BY g.pub_id, game, player_id), ''))
           FROM arcade_round.league_daily_game AS g JOIN arcade_round.league_publications AS p ON p.pub_id = g.pub_id WHERE p.kind = 'daily') AS g`)).rows[0];
    const copyDigest = async (kind) => (await asOwner(`SELECT
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s', d.game, d.level, d.player_id, d.place, d.points, d.play_time_ms), ',' ORDER BY d.game, d.level, d.player_id), ''))
           FROM arcade_round.league_daily_level AS d JOIN arcade_round.league_publications AS p ON p.pub_id = d.pub_id WHERE p.kind = $1) AS l,
        (SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s', g.game, g.player_id, g.place, g.total_points), ',' ORDER BY g.game, g.player_id), ''))
           FROM arcade_round.league_daily_game AS g JOIN arcade_round.league_publications AS p ON p.pub_id = g.pub_id WHERE p.kind = $1) AS g`, [kind])).rows[0];
    const levelRow = async (kind, nickname, game, level) => (await asOwner(`SELECT d.place, d.points FROM arcade_round.league_daily_level AS d
        JOIN arcade_round.league_publications AS p ON p.pub_id = d.pub_id WHERE p.kind = $1 AND d.player_id = $2 AND d.game = $3 AND d.level = $4
        ORDER BY p.pub_id DESC LIMIT 1`, [kind, players[nickname].id, game, level])).rows[0] ?? null;
    const podium = async (game) => (await request("GET", `/arcade/league/final?game=${game}`, { origin: null })).body;
    const status = async () => (await request("GET", "/admin/league/finalization", { cookie: cookies.super })).body.data;
    const finalize = (body, who = "super", origin = ORIGIN) => request("POST", "/admin/league/finalize", { cookie: cookies[who], body, origin });

    // ── Phase 0: C14 on the database's clock, with a window relative to now ─────────────────────────────────────
    await t.test("C14: validity and acceptance share one boundary, ends_at + 5 minutes; nothing opens at or after the end", async () => {
      await setWindow(new Date(Date.now() - 86_400_000).toISOString(), new Date(Date.now() + 3_600_000).toISOString());
      const tenMinutesAgo = new Date(Date.now() - 600_000).toISOString();
      const zed = await openRound("Zed", "robo-recall", "trainee", tenMinutesAgo);
      assert.equal(zed.status, "opened");
      // The end moved into the past, its grace passed (by the database's clock): the round is no longer valid.
      await owner.query("SELECT 1"); // keep the owner session warm
      await asOwner("SELECT arcade_round.set_league_window(now() - interval '1 day', now() - interval '6 minutes')");
      await assert.rejects(pool.query("SELECT * FROM arcade_round.load_league_round($1, $2::uuid)", [players.Zed.device.hash, zed.roundId]), /round_expired/);
      await assert.rejects(finishRound("Zed", zed.roundId, new Date().toISOString(), 500, 30_000), /round_expired/);
      const listed = (await pool.query("SELECT open_round FROM arcade_round.league_status($1, now()) WHERE game = 'robo-recall' AND level = 'trainee'", [players.Zed.device.hash])).rows[0];
      assert.equal(listed.open_round, null, "an expired round is not listed as open");
      // Within the grace (the end 2 minutes ago): valid, its expiry is exactly the end of the grace, and the result counts.
      await asOwner("SELECT arcade_round.set_league_window(now() - interval '1 day', now() - interval '2 minutes')");
      const window = (await asOwner("SELECT ends_at FROM arcade_round.league_window")).rows[0];
      const loaded = (await pool.query("SELECT round_expires_at FROM arcade_round.load_league_round($1, $2::uuid)", [players.Zed.device.hash, zed.roundId])).rows[0];
      assert.equal(loaded.round_expires_at.getTime(), window.ends_at.getTime() + 300_000, "validity ends exactly at ends_at + 5 minutes");
      const done = await finishRound("Zed", zed.roundId, new Date().toISOString(), 500, 30_000);
      assert.deepEqual([done.status, done.result_status], ["applied", "completed"]);
      assert.equal((await openRound("Zed", "robo-recall", "trainee", new Date().toISOString())).status, "competition_closed", "nothing opens after the end");
    });

    await t.test("after the end, before the closing copy: closing_pending everywhere, and finalisation is refused (not_closed)", async () => {
      const board = await request("GET", "/arcade/league/board?game=robo-recall&level=trainee", { origin: null });
      assert.equal(board.body.results, "closing_pending");
      assert.equal((await status()).results, "closing_pending");
      const refused = await finalize({ closingPublication: 1, confirm: true });
      assert.equal(refused.status, 409);
      assert.match(refused.body.message, /closing copy has not been taken/);
      assert.equal((await podium("robo-recall")).podium, null);
    });

    // ── The competition of the lifecycle: 1 January 00:00 to 8 January 00:00 Riyadh (2027) ──────────────────────
    const END = at("2027-01-08", "00:00:00");
    await setWindow(at("2027-01-01", "00:00:00"), END);
    const rounds = {};
    // Robo Snake: Ali 1900, Badr 1800, Camil 1500, Dana 1200 (by game total).
    rounds.aliTrainee = await play("Ali", "robo-snake", "trainee", 1000, 40_000, at("2027-01-05", "10:00:00"));
    rounds.aliEngineer = await play("Ali", "robo-snake", "engineer", 900, 50_000, at("2027-01-05", "10:05:00"));
    rounds.badrTrainee = await play("Badr", "robo-snake", "trainee", 900, 40_000, at("2027-01-05", "10:10:00"));
    await play("Badr", "robo-snake", "engineer", 900, 50_000, at("2027-01-05", "10:15:00"));
    await play("Camil", "robo-snake", "trainee", 1000, 40_000, at("2027-01-05", "10:20:00"));
    await play("Camil", "robo-snake", "engineer", 500, 50_000, at("2027-01-05", "10:25:00"));
    await play("Dana", "robo-snake", "trainee", 700, 40_000, at("2027-01-05", "10:30:00"));
    await play("Dana", "robo-snake", "engineer", 500, 50_000, at("2027-01-05", "10:35:00"));
    // Robo Pairs: Emad 1500; Hind and Ivan 1400 in the same tenth of a second (50.000 s, 50.040 s): a shared 2nd; Jory 1300, 4th.
    await play("Emad", "robo-pairs", "trainee", 1000, 20_000, at("2027-01-05", "11:00:00"));
    await play("Emad", "robo-pairs", "engineer", 500, 30_000, at("2027-01-05", "11:05:00"));
    await play("Hind", "robo-pairs", "trainee", 900, 20_000, at("2027-01-05", "11:10:00"));
    await play("Hind", "robo-pairs", "engineer", 500, 30_000, at("2027-01-05", "11:15:00"));
    await play("Ivan", "robo-pairs", "trainee", 900, 20_040, at("2027-01-05", "11:20:00"));
    await play("Ivan", "robo-pairs", "engineer", 500, 30_000, at("2027-01-05", "11:25:00"));
    await play("Jory", "robo-pairs", "trainee", 800, 20_000, at("2027-01-05", "11:30:00"));
    await play("Jory", "robo-pairs", "engineer", 500, 30_000, at("2027-01-05", "11:35:00"));
    // Face Lab: only two eligible players (C21).
    await play("Dana", "face-lab", "trainee", 800, 25_000, at("2027-01-05", "12:00:00"));
    await play("Jory", "face-lab", "trainee", 700, 25_000, at("2027-01-05", "12:05:00"));
    assert.equal((await publishAt(at("2027-01-06", "00:00:00"))).created, true);
    assert.equal((await publishAt(at("2027-01-07", "00:00:00"))).created, true);
    const dailyBefore = await dailyDigest();
    const dailyCount = await count("SELECT count(*) AS c FROM arcade_round.league_publications WHERE kind = 'daily'");

    await t.test("1–2. a final-day result counts; a round opened before the end completes within the C14 grace", async () => {
      await play("Fay", "robo-pairs", "trainee", 990, 21_000, at("2027-01-07", "12:00:00")); // the final day
      const kai = await openRound("Kai", "robo-snake", "trainee", at("2027-01-07", "23:58:00"));
      assert.equal(kai.status, "opened");
      const counted = await finishRound("Kai", kai.roundId, at("2027-01-08", "00:04:59.999"), 600, 90_000);
      assert.deepEqual([counted.status, counted.result_status, counted.result_reason], ["applied", "completed", null], "ends 1 ms before the grace ends: counted");
      const lea = await openRound("Lea", "robo-snake", "trainee", at("2027-01-07", "23:58:30"));
      const late = await finishRound("Lea", lea.roundId, at("2027-01-08", "00:05:00"), 650, 90_000);
      assert.deepEqual([late.result_status, late.result_reason], ["no_result", "after_close"], "arrives exactly at ends_at + 5 minutes: refused");
      const mo = await openRound("Moussa", "robo-snake", "trainee", at("2027-01-07", "23:59:59.999"));
      assert.equal(mo.status, "opened", "the last millisecond of the final day still opens");
      const later = await finishRound("Moussa", mo.roundId, at("2027-01-08", "00:07:00"), 700, 90_000);
      assert.equal(later.result_reason, "after_close");
      assert.equal((await openRound("Lea", "robo-snake", "engineer", END)).status, "competition_closed", "nothing opens at ends_at");
      const bests = (await owner.query("SELECT p.nickname FROM arcade_round.league_bests AS b JOIN arcade_round.players AS p USING (player_id) WHERE b.game = 'robo-snake' AND b.level = 'trainee' AND p.nickname IN ('Kai', 'Lea', 'Moussa') ORDER BY 1")).rows.map((row) => row.nickname);
      assert.deepEqual(bests, ["Kai"]);
      assert.equal(await levelRow("daily", "Fay", "robo-pairs", "trainee"), null, "the 7 January copy holds no final-day result");
    });

    let closingPub;
    await t.test("3–4. the closing copy: never before +10 minutes, atomic on failure, waits for results being written, taken once", async () => {
      for (const time of ["00:00:00", "00:05:00", "00:09:59.999"]) {
        const early = await publishAt(at("2027-01-08", time));
        assert.equal(early.created, false, time);
      }
      // A failure after the copy rows: nothing remains (one transaction), and the next run takes it.
      await asOwner(`CREATE FUNCTION arcade_round.test_fail() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'injected_failure'; END $f$;
        CREATE TRIGGER test_fail BEFORE INSERT ON arcade_round.league_finalization FOR EACH ROW EXECUTE FUNCTION arcade_round.test_fail();`);
      await assert.rejects(publishAt(at("2027-01-08", "00:10:00")), /injected_failure/);
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_publications WHERE kind <> 'daily'"), 0);
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_daily_level AS d WHERE NOT EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.pub_id = d.pub_id)"), 0);
      await asOwner("DROP TRIGGER test_fail ON arcade_round.league_finalization; DROP FUNCTION arcade_round.test_fail();");

      // A result inside the grace still being written when the closing copy is due: the copy waits for it. Two
      // publication runs at once (the 5-minute check and the hourly upkeep): exactly one copy.
      const noor = await openRound("Noor", "robo-snake", "master", at("2027-01-07", "23:59:00"));
      const inFlight = await pool.connect();
      try {
        await inFlight.query("BEGIN");
        assert.equal((await finishRound("Noor", noor.roundId, at("2027-01-08", "00:04:00"), 880, 240_000, inFlight)).result_status, "completed");
        const [first, second] = [await connect(), await connect()];
        const startedAt = Date.now();
        const runs = Promise.all([publishAt(at("2027-01-08", "00:10:00"), first), publishAt(at("2027-01-08", "00:10:01"), second)]);
        await sleep(400);
        await inFlight.query("COMMIT");
        const results = await runs;
        assert.ok(Date.now() - startedAt >= 380, "the closing copy waited for the result being written");
        assert.deepEqual(results.map((row) => row.created).sort(), [false, true], "two runs at once: one copy");
        assert.equal(results.find((row) => row.created).kind, "closing");
      } finally { inFlight.release(); }
      assert.deepEqual(await levelRow("closing", "Noor", "robo-snake", "master"), { place: "1", points: 880 }, "the in-flight result is in the closing copy");
      assert.ok(await levelRow("closing", "Fay", "robo-pairs", "trainee"), "the final day is in the closing copy");
      assert.ok(await levelRow("closing", "Kai", "robo-snake", "trainee"), "the C14 result is in the closing copy");
      // Later and repeated runs: no second closing copy, no daily copy after the end.
      for (const iso of [at("2027-01-08", "00:15:00"), at("2027-01-08", "06:00:00"), at("2027-01-11", "00:00:00")]) {
        const again = await publishAt(iso);
        assert.deepEqual([again.created, again.kind], [false, "closing"], iso);
      }
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_publications WHERE kind = 'closing'"), 1);
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_publications WHERE kind = 'daily'"), dailyCount);
      assert.deepEqual(await dailyDigest(), dailyBefore, "every daily copy is unchanged");
      closingPub = (await status()).closingPublication;
      assert.ok(Number.isInteger(closingPub));
    });

    await t.test("the provisional state: labelled in the API, no podium, the player's standing from the closing copy", async () => {
      const board = (await request("GET", "/arcade/league/board?game=robo-pairs&level=trainee", { origin: null })).body;
      assert.deepEqual([board.results, board.publication.kind, board.finalizedAt], ["provisional", "closing", null]);
      assert.ok(board.rows.some((row) => row.nickname === "Fay"));
      assert.deepEqual(await podium("robo-snake"), { game: "robo-snake", results: "provisional", finalizedAt: null, podium: null });
      const mine = (await request("GET", "/arcade/league/standing?game=robo-pairs", { origin: null, cookie: players.Fay.cookie })).body;
      assert.deepEqual([mine.results, mine.status, mine.totalPoints], ["provisional", "ok", 990]);
    });

    await t.test("5–6. after closing: an exclusion and a deletion; the review shows the differences; only Super Admin, same site", async () => {
      assert.equal((await request("GET", "/admin/league/finalization", { cookie: cookies.manager })).status, 403);
      assert.equal((await request("GET", "/admin/league/finalization", { origin: null })).status, 401);
      const excluded = await request("POST", `/admin/league/results/${rounds.aliEngineer}/exclude`, { cookie: cookies.super, body: { reason: "Replay checked after closing" } });
      assert.equal(excluded.status, 200);
      await asOwner("DELETE FROM arcade_round.players WHERE player_id = $1", [players.Camil.id]); // C44: data deletion before finalisation
      await request("POST", `/admin/league/players/${players.Ivan.id}/hidden`, { cookie: cookies.super, body: { hidden: true } });
      const review = await status();
      assert.equal(review.results, "provisional");
      assert.equal(review.closingPublication, closingPub);
      assert.equal(review.preview.excludedSinceClosing, 1);
      assert.ok(review.preview.levelRowsChanged >= 2);
      const snake = review.preview.games["robo-snake"];
      assert.equal(snake.podiumChanged, true);
      assert.deepEqual([snake.removed, snake.added], [1, 0], "Camil left");
      assert.deepEqual(snake.closingPodium, [[1, 1900], [2, 1800], [3, 1500]]);
      assert.deepEqual(snake.finalPodium, [[1, 1800], [2, 1200], [3, 1000]]);
      assert.equal(review.preview.games["robo-pairs"].podiumChanged, false);
      assert.ok(review.reviewTargetAt && review.reviewTargetHours === 72);
      assert.equal(review.finalizedAt, null);
    });

    await t.test("7. finalisation: refused when not Super Admin, cross-site, unconfirmed or stale; atomic with its audit rows", async () => {
      assert.equal((await finalize({ closingPublication: closingPub, confirm: true }, "manager")).status, 403);
      assert.equal((await finalize({ closingPublication: closingPub, confirm: true }, "super", "https://evil.example.com")).status, 403);
      assert.equal((await request("POST", "/admin/league/finalize", { body: { closingPublication: closingPub, confirm: true } })).status, 401);
      assert.equal((await finalize({ closingPublication: closingPub })).status, 400, "confirmation required");
      assert.equal((await finalize({ closingPublication: closingPub, confirm: true, extra: 1 })).status, 400);
      const stale = await finalize({ closingPublication: closingPub + 99, confirm: true });
      assert.equal(stale.status, 409);
      assert.match(stale.body.message, /changed since this review/);
      // The general audit row fails: nothing of the finalisation remains (one transaction).
      await owner.query(`CREATE FUNCTION public.test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'injected_audit_failure'; END $f$;
        CREATE TRIGGER test_fail_audit BEFORE INSERT ON public.admin_audit_log FOR EACH ROW WHEN (NEW.action = 'league_results_finalized') EXECUTE FUNCTION public.test_fail_audit();`);
      assert.equal((await finalize({ closingPublication: closingPub, confirm: true })).status, 500);
      assert.equal((await status()).results, "provisional");
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_publications WHERE kind = 'final'"), 0);
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_admin_audit WHERE action = 'finalize_results'"), 0);
      await owner.query("DROP TRIGGER test_fail_audit ON public.admin_audit_log; DROP FUNCTION public.test_fail_audit();");
      // Two requests at once: one finalisation; the other returns the same record.
      const closingCopy = await copyDigest("closing");
      const [a, b] = await Promise.all([finalize({ closingPublication: closingPub, confirm: true, note: "Reviewed: 1 exclusion, 1 deletion" }),
        finalize({ closingPublication: closingPub, confirm: true })]);
      assert.deepEqual([a.status, b.status], [200, 200]);
      assert.deepEqual([a.body.data.status, b.body.data.status].sort(), ["already_finalized", "done"]);
      assert.equal(a.body.data.finalPublication, b.body.data.finalPublication);
      const record = await status();
      assert.equal(record.results, "final");
      assert.equal(record.finalizedBy, superId);
      assert.match(record.inputsChecksum, /^[0-9a-f]{64}$/);
      assert.equal(record.note, "Reviewed: 1 exclusion, 1 deletion");
      assert.equal(record.preview.excludedSinceClosing, 1, "the reconciliation is kept with the record");
      const audit = (await owner.query("SELECT actor_login, action, target_type, target_id, detail FROM admin_audit_log WHERE action = 'league_results_finalized'")).rows;
      assert.equal(audit.length, 1);
      assert.deepEqual([audit[0].actor_login, audit[0].target_type, audit[0].target_id], ["fixture_super", "league_results", String(record.finalPublication)]);
      assert.equal(audit[0].detail.checksum, record.inputsChecksum);
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_admin_audit WHERE action = 'finalize_results' AND admin_ref = $1", [superId]), 1);
      assert.deepEqual(await copyDigest("closing"), closingCopy, "the closing copy is unchanged");
      assert.deepEqual(await dailyDigest(), dailyBefore, "every daily copy is unchanged");
    });

    let officialBefore;
    await t.test("8. the official results from the player's side: podium 1–3 per game, ties shared, empty places empty, own standing", async () => {
      const snake = await podium("robo-snake");
      assert.equal(snake.results, "final");
      assert.ok(snake.finalizedAt);
      assert.deepEqual(snake.podium.map((row) => [row.place, row.nickname, row.totalPoints]), [[1, "Badr", 1800], [2, "Dana", 1200], [3, "Ali", 1000]],
        "recomputed from the bests: the exclusion and the deletion are in");
      const pairs = (await podium("robo-pairs")).podium;
      assert.deepEqual(pairs.map((row) => [row.place, row.nickname, row.hidden]), [[1, "Emad", false], [2, "Hind", false], [2, null, true]],
        "a shared 2nd (C27, C28), so no 3rd; Jory (4th) is not published; Ivan was hidden at finalisation");
      assert.deepEqual((await podium("face-lab")).podium.map((row) => row.place), [1, 2], "two eligible players: the 3rd place stays empty (C21)");
      assert.deepEqual((await podium("circuit-rush")).podium, []);
      assert.equal((await request("GET", "/arcade/league/final?game=chess", { origin: null })).status, 400);
      const mine = (await request("GET", "/arcade/league/standing?game=robo-pairs", { origin: null, cookie: players.Jory.cookie })).body;
      assert.deepEqual([mine.results, mine.status, mine.place, mine.totalPoints], ["final", "ok", 4, 1300], "4th: shown to the player only");
      const board = (await request("GET", "/arcade/league/board?game=robo-pairs&level=trainee", { origin: null })).body;
      assert.deepEqual([board.results, board.publication.kind], ["final", "closing"], "level boards keep the closing copy (open decision 1)");
      officialBefore = await copyDigest("final");
    });

    await t.test("9. finalising again returns the same record and writes nothing", async () => {
      const again = await finalize({ closingPublication: closingPub, confirm: true });
      assert.equal(again.status, 200);
      assert.equal(again.body.data.status, "already_finalized");
      assert.equal(await count("SELECT count(*) AS c FROM arcade_round.league_publications WHERE kind = 'final'"), 1);
      assert.equal(await count("SELECT count(*) AS c FROM admin_audit_log WHERE action = 'league_results_finalized'"), 1);
    });

    await t.test("10. after finalisation nothing feeds the results: exclusions, copies, records and names are refused; names stay frozen", async () => {
      const refused = await request("POST", `/admin/league/results/${rounds.badrTrainee}/exclude`, { cookie: cookies.super, body: { reason: "Too late to exclude" } });
      assert.equal(refused.status, 409);
      assert.match(refused.body.message, /official/);
      assert.equal((await publishAt(at("2027-01-12", "00:00:00"))).created, false);
      await assert.rejects(asOwner("UPDATE arcade_round.league_daily_game SET total_points = 1 WHERE pub_id = (SELECT final_pub_id FROM arcade_round.league_finalization)"), /snapshot_immutable/);
      await assert.rejects(asOwner("DELETE FROM arcade_round.league_publications WHERE kind = 'final'"), /snapshot_immutable/);
      await assert.rejects(asOwner("UPDATE arcade_round.league_finalization SET note = 'changed'"), /finalization_immutable/);
      await assert.rejects(asOwner("DELETE FROM arcade_round.league_finalization"), /finalization_immutable/);
      await assert.rejects(asOwner("UPDATE arcade_round.league_final_names SET nickname = 'Other'"), /snapshot_immutable/);
      await assert.rejects(pool.query("SELECT * FROM arcade_round.league_finalization"), { code: "42501" }, "the runtime role reads no record directly");
      await assert.rejects(pool.query("SELECT arcade_round.league_final_anonymise($1)", [players.Badr.id]), { code: "42501" }, "anonymisation is an operator procedure");
      // C38: a rename after finalisation does not change the official name.
      assert.equal((await request("POST", `/admin/league/players/${players.Emad.id}/rename`, { cookie: cookies.super, body: { nickname: "EmadTwo" } })).status, 200);
      // C40: a deletion after finalisation shows a neutral label; place and points stay.
      await asOwner("DELETE FROM arcade_round.players WHERE player_id = $1", [players.Hind.id]);
      assert.equal(Number((await asOwner("SELECT arcade_round.league_final_anonymise($1) AS n", [players.Badr.id])).rows[0].n), 1);
      const pairs = (await podium("robo-pairs")).podium;
      assert.deepEqual(pairs.map((row) => [row.place, row.nickname, row.deleted, row.totalPoints]), [[1, "Emad", false, 1500], [2, null, true, 1400], [2, null, false, 1400]]);
      const snake = (await podium("robo-snake")).podium;
      assert.deepEqual(snake.map((row) => [row.place, row.nickname, row.deleted, row.totalPoints]), [[1, null, true, 1800], [2, "Dana", false, 1200], [3, "Ali", false, 1000]]);
      assert.deepEqual(await copyDigest("final"), officialBefore, "the official copy is never recomputed");
      assert.deepEqual(await dailyDigest(), dailyBefore, "every daily copy is unchanged");
    });

    await t.test("the rollback of 029 refuses once a closing or official copy exists (fix forward), and changes nothing", async () => {
      const before = await copyDigest("final");
      await assert.rejects(owner.query(readSql("rollback/029_league_closing_and_finalization.down.sql")), /must not be rolled back/);
      await owner.query("ROLLBACK").catch(() => {});
      assert.equal((await status()).results, "final");
      assert.deepEqual(await copyDigest("final"), before);
      assert.deepEqual(await dailyDigest(), dailyBefore);
    });

    await t.test("033 on a finalised competition: the game board is the official copy, its first three the podium, the 4th on it", async () => {
      for (const name of migrations.filter((item) => item > MIGRATION)) await owner.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
      const before = await copyDigest("final");
      const game = (await request("GET", "/arcade/league/game-board?game=robo-pairs", { origin: null, cookie: players.Jory.cookie })).body;
      const official = (await podium("robo-pairs")).podium;
      assert.deepEqual([game.results, game.publishedAt, game.you.place, game.you.points], ["final", game.finalizedAt, 4, 1300]);
      assert.deepEqual(game.rows.filter((row) => row.place <= 3).map((row) => [row.place, row.nickname, row.hidden, row.deleted, row.points, row.playTimeMs]),
        official.map((row) => [row.place, row.nickname, row.hidden, row.deleted, row.totalPoints, row.playTimeMs]));
      const snake = (await request("GET", "/arcade/league/game-board?game=robo-snake", { origin: null })).body;
      assert.deepEqual(snake.rows.slice(0, 3).map((row) => [row.place, row.nickname, row.deleted, row.points]), [[1, null, true, 1800], [2, "Dana", false, 1200], [3, "Ali", false, 1000]], "frozen names, as the podium");
      assert.equal(snake.you, null);
      assert.ok(game.rows.every((row) => row.place <= 3) && snake.rows.every((row) => row.place <= 3), "D45: places 4 and below are not published");
      assert.deepEqual(await copyDigest("final"), before, "reading changes nothing");
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    for (const client of extra) await client.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
