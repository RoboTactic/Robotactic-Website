const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { Client, Pool } = require("../backend/node_modules/pg");
const { createApp } = require("../backend/app");
const { drawFor } = require("../backend/services/roundProtocolService");
const { createRoundKeys } = require("../backend/services/roundKeys");
const { createLeagueService } = require("../backend/services/leagueService");
const { createIdentityKeys } = require("../backend/services/playerIdentity");
const { buildPoolBatches } = require("../backend/services/circuitPoolBatch");
const { poolKeysOf } = require("../backend/tests/poolFixtures");

// Competitive League rounds (RELEASE-PLAN.md stage D) end to end: migrations 018–021 in a disposable
// local cluster, the runtime role logged in as itself, the League service with a controlled server
// clock, and the HTTP routes. Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const ROUND_SECRET = "fixture-only-round-content-secret-32-bytes!!";
const PLAYER_SECRET = "fixture-only-player-identity-secret-32-bytes!";
const ORIGIN = "https://robotactic.example.com";
const GAMES = ["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"];
const LEVELS = ["trainee", "engineer", "expert", "master", "legend"];
const RTT = 40;
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.roundCode ?? `fault:${error.code ?? error.message}`; } return null; };
const START = Date.parse("2027-01-10T09:00:00Z"); // 12:00 in Riyadh

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("League rounds on PostgreSQL: six games × five levels, server time and points, attempts, one open round, replays, concurrency, recovery", { timeout: 900_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const engine = await import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/roundEngine.js")));
  const { ROUND_BOTS } = await import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/testing/roundBots.js")));
  const { ROUND_GAMES } = await import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/roundGames.js")));
  const { scoreLeagueRound } = await import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/leagueScoring.js")));
  const factoryRules = await import(pathToFileURL(path.join(root, "frontend/src/arcade/games/factory/rules.js")));
  const snakeRules = await import(pathToFileURL(path.join(root, "frontend/src/arcade/games/snake/rules.js")));
  const recallRules = await import(pathToFileURL(path.join(root, "frontend/src/arcade/games/recall/rules.js")));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-league-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const password = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  const pools = [];
  let admin;
  let server;
  let started = false;
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=100`, "-w", "start"]);
    admin = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password, database: "postgres", ssl: false });
    await admin.connect();
    await admin.query(`CREATE ROLE robotactic_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`);
    await admin.query(readSql("createArcadeRoundOwner.sql"));
    const asOwner = async (sql, values) => {
      await admin.query("SET ROLE arcade_round_owner");
      try { return await admin.query(sql, values); } finally { await admin.query("RESET ROLE"); }
    };

    await t.test("021 needs 018–020 and applies after them", async () => {
      await admin.query(`BEGIN; ${readSql("migrations/018_arcade_round_storage.sql")} COMMIT;`);
      await admin.query("BEGIN");
      await assert.rejects(admin.query(readSql("migrations/021_arcade_league_rounds.sql")), /migrations 018, 019 and 020 before migration 021/);
      await admin.query("ROLLBACK");
      for (const name of ["019_arcade_circuit_board_pool.sql", "020_arcade_league_players.sql", "021_arcade_league_rounds.sql"]) {
        await admin.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
      }
      // The runtime role can call the League functions and nothing else of 021; it cannot read a table.
      const app = new Client({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false });
      await app.connect();
      try {
        for (const table of ["league_rounds", "league_bests", "league_window"]) {
          await assert.rejects(app.query(`SELECT 1 FROM arcade_round.${table}`), /permission denied/);
        }
        await assert.rejects(app.query("SELECT arcade_round.set_league_window(now(), now() + interval '1 day')"), /permission denied/);
        await assert.rejects(app.query("SELECT arcade_round.league_owner(gen_random_uuid())"), /permission denied/);
      } finally { await app.end(); }
    });

    for (const [name, value] of Object.entries({ owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 100000,
      retention_seconds: 86400, batch_actions_max: 200, batch_bytes_max: 32768, owner_unopened_reservations_max: 1,
      pool_outstanding_max: 1000, pool_per_minute_max: 10000, pool_per_day_max: 100000, pool_low_water: 0, reservation_stale_seconds: 600,
      player_create_global_per_minute: 100000, player_create_per_network_hour: 100000, player_restore_global_per_minute: 100000,
      player_restore_per_network_hour: 100000, player_restore_per_pair_hour: 100000, league_open_per_minute: 100000, league_play_per_minute: 100000 })) {
      await asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
    }
    const poolKeys = poolKeysOf();
    await asOwner("SELECT arcade_round.register_pool_key('p1')");
    for (const level of ["master", "legend"]) {
      const { files } = await buildPoolBatches({ level, count: 30, poolKeys, keyId: "p1", batchId: `league-${level}` });
      for (const file of files) await asOwner("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify(file)]);
    }
    await asOwner("SELECT arcade_round.activate_pool_key('p1')");

    const keys = createRoundKeys({ secrets: { 1: ROUND_SECRET }, current: 1 });
    const identity = createIdentityKeys(PLAYER_SECRET);
    let clock = START;
    const appPool = () => {
      const pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 10 });
      pools.push(pool);
      return pool;
    };
    const instance = () => createLeagueService({ pool: appPool(), keys, poolKeys, now: () => clock });
    const [first, second] = [instance(), instance()];
    const runtime = appPool();
    let players = 0;
    const newPlayer = async () => {
      const device = identity.newDevice();
      players += 1;
      const { rows: [row] } = await runtime.query("SELECT * FROM arcade_round.create_player($1, $2, $3, $4)",
        [device.hash, `Player${players}`, randomBytes(32), randomBytes(32).toString("hex")]);
      assert.equal(row.status, "created");
      return device.hash;
    };
    const setWindow = (from, to) => asOwner("SELECT arcade_round.set_league_window($1::timestamptz, $2::timestamptz)", [from, to]);
    const leagueRow = async (roundId) => (await admin.query("SELECT * FROM arcade_round.league_rounds WHERE round_id = $1", [roundId])).rows[0];
    const stepStart = (levelId, step) => { let ms = 0; for (let j = 0; j < step; j += 1) ms += factoryRules.stepDuration(levelId, j); return ms; };

    /*
      Plays one League round as a device would, through the service, with the server clock moved on as
      real play would move it: the bots' actions (recorded from an in-process reference round on the
      same derived key), split into the requests a device sends, each at the time it would arrive.
      perAction: ms between the stepped games' actions. → { roundId, last, opened, issuedAt }.
    */
    async function playLeague(service, device, gameId, levelId, { perAction = 700, rtt = RTT } = {}) {
      const issuedAt = clock;
      const opened = await service.open(device, { game: gameId, level: levelId });
      const { roundId } = opened;
      const draw = drawFor(keys.roundKey(1, roundId), gameId, levelId);
      const batches = [];
      const recording = {
        openRound: (...args) => engine.openRound(...args),
        playActions: (round, actions, d) => { batches.push({ round, actions }); return engine.playActions(round, actions, d); },
      };
      const poolBoard = gameId === "circuit-rush" && ["master", "legend"].includes(levelId) ? opened.view.board : undefined;
      const engineFor = poolBoard ? { ...recording, openRound: (g, l, d) => recording.openRound(g, l, d, { board: poolBoard }) } : recording;
      ROUND_BOTS[gameId](levelId, draw, () => {}, { engine: engineFor });
      const game = ROUND_GAMES[gameId];
      const send = async (actions) => {
        const response = await service.play(device, roundId, { actions, rttMs: rtt });
        assert.equal(response.roundId, roundId);
        return response;
      };
      let last = opened;
      const auto = gameId === "robo-factory" && factoryRules.FACTORY_LEVELS[levelId].belt === "auto";
      for (const { round, actions } of batches) {
        if (auto) {
          // Each fit is sent as it happens, a fifth into its step; the belt moves when its step is over.
          const step = round.state.step;
          const fits = actions.filter((action) => action.type === "fit");
          const rest = actions.filter((action) => action.type !== "fit");
          if (fits.length) { clock = issuedAt + stepStart(levelId, step) + factoryRules.stepDuration(levelId, step) * 0.2; last = await send(fits); }
          if (rest.length) { clock = issuedAt + stepStart(levelId, step + 1) + 5; last = await send(rest); }
          continue;
        }
        let after = 0;
        if (gameId === "robo-snake") {
          let state = round.state;
          for (const raw of actions) {
            if (raw.type === "tick" && state.phase === "playing") clock += snakeRules.stepMs(state);
            state = game.step(state, game.read(raw, state), round, draw);
          }
        } else if (gameId === "robo-recall") {
          let state = round.state;
          const config = recallRules.RECALL_LEVELS[levelId];
          for (const raw of actions) {
            const before = state;
            state = game.step(state, game.read(raw, state), round, draw);
            if (raw.type === "press") clock += 400;
            if (state.event?.type === "demo" && state.seq !== before.seq) after += recallRules.LEAD_IN_MS + recallRules.roundLength(state) * (config.showMs + config.gapMs);
            if (state.phase === "cleared" && before.phase !== "cleared") after += recallRules.ROUND_CLEAR_MS;
            if (state.phase === "mistake" && before.phase !== "mistake") after += recallRules.MISTAKE_MS;
          }
        } else if (gameId === "robo-factory") {
          clock += 1000;
        } else {
          clock += perAction * actions.length;
        }
        last = await send(actions);
        clock += after;
      }
      return { roundId, last, opened, issuedAt };
    }

    let leader;
    await t.test("closed until an operator sets the window (C2, C13)", async () => {
      leader = await newPlayer();
      assert.equal(await codeOf(first.open(leader, { game: "robo-pairs", level: "trainee" })), "competition_closed");
      await setWindow(new Date(START - 86_400_000).toISOString(), new Date(START + 30 * 86_400_000).toISOString());
      assert.equal(await codeOf(first.open(randomBytes(32).toString("hex"), { game: "robo-pairs", level: "trainee" })), "player_not_found");
      assert.equal(await codeOf(first.open(leader, { game: "robo-pairs", level: "trainee", points: 1000 })), "bad_request");
      assert.equal(await codeOf(first.open(leader, { game: "tetris", level: "trainee" })), "bad_request");
    });

    await t.test("six games × five levels: played to the end, timed and scored by the server, hopping between instances", async () => {
      const results = [];
      for (const gameId of GAMES) {
        for (const levelId of LEVELS) {
          const service = results.length % 2 ? first : second;
          const { roundId, last, opened } = await playLeague(service, leader, gameId, levelId);
          assert.equal(opened.league.attemptsLeft, 4, `${gameId} ${levelId}: the first of five today`);
          assert.equal(last.done, true, `${gameId} ${levelId}: ended`);
          assert.equal(last.league.status, "completed", `${gameId} ${levelId}: ${last.league.reason}`);
          const row = await leagueRow(roundId);
          const [stored] = (await admin.query("SELECT result FROM arcade_round.rounds WHERE round_id = $1", [roundId])).rows;
          assert.deepEqual(stored.result, JSON.parse(JSON.stringify(last.result)), "the round keeps the game's own result");
          assert.equal(row.status, "completed");
          assert.equal(row.points, last.league.points);
          assert.ok(row.points >= 0 && row.points <= 1000);
          assert.equal(row.scoring_version, "league-v1");
          assert.equal(Number(row.elapsed_ms), row.ended_at - row.issued_at);
          assert.equal(row.play_time_ms, row.ended_at - row.started_at - RTT, "play time = E − S − R");
          const best = (await admin.query("SELECT points, play_time_ms, round_id FROM arcade_round.league_bests WHERE game = $1 AND level = $2", [gameId, levelId])).rows;
          assert.deepEqual(best, [{ points: row.points, play_time_ms: row.play_time_ms, round_id: roundId }]);
          // After the end: nothing more is accepted, and the result cannot be replaced.
          assert.equal(await codeOf(first.play(leader, roundId, { actions: [{ n: 999_999, type: "tick" }] })), "round_complete");
          results.push({ gameId, levelId, points: row.points });
        }
      }
      t.diagnostic(`points: ${results.map((r) => `${r.gameId}/${r.levelId}=${r.points}`).join(" ")}`);
      const status = await first.status(leader);
      assert.equal(status.levels.length, 30);
      assert.ok(status.levels.every((level) => level.attemptsLeft === 4 && level.best && level.openRound === null));
    });

    await t.test("points follow the approved formula exactly on the server's state (Pairs and Snake checked from the stored metrics)", async () => {
      const device = await newPlayer();
      const pairs = await playLeague(first, device, "robo-pairs", "engineer", { perAction: 8000 });
      const row = await leagueRow(pairs.roundId);
      const expected = scoreLeagueRound({ gameId: "robo-pairs", levelId: "engineer", state: { phase: "won", turns: row.metrics.turns }, elapsedMs: Number(row.elapsed_ms) });
      assert.equal(row.points, expected.points);
      assert.ok(row.points < 1000, "the slow round lost time points");
      const snake = await playLeague(first, device, "robo-snake", "expert");
      const snakeRow = await leagueRow(snake.roundId);
      assert.equal(snakeRow.points, Math.round((1000 * snakeRow.metrics.score) / snakeRules.maxScore("expert")));
    });

    await t.test("five competitive rounds per level per Riyadh day (C59); the next day has five again", async () => {
      const device = await newPlayer();
      for (let i = 0; i < 5; i += 1) await playLeague(first, device, "robo-pairs", "trainee");
      assert.equal(await codeOf(first.open(device, { game: "robo-pairs", level: "trainee" })), "attempts_exhausted");
      assert.equal((await first.open(device, { game: "robo-pairs", level: "engineer" })).league.attemptsLeft, 4, "other levels are counted apart");
      clock = START + 13 * 3_600_000; // 01:00 the next day in Riyadh (22:00 UTC)
      assert.equal((await first.open(device, { game: "robo-pairs", level: "trainee" })).league.attemptsLeft, 4);
      clock = START;
    });

    await t.test("one open round per player: opening another ends it, and it used its attempt (decision 9)", async () => {
      const device = await newPlayer();
      const a = await first.open(device, { game: "face-lab", level: "expert" });
      const b = await first.open(device, { game: "robo-snake", level: "master" });
      assert.equal(await codeOf(first.play(device, a.roundId, { actions: [{ n: 1, type: "check", robot: [0, 0, 0, 0], at: 1 }] })), "round_expired");
      assert.deepEqual([(await leagueRow(a.roundId)).status, (await leagueRow(a.roundId)).reason], ["replaced", "replaced"]);
      const status = await first.status(device);
      const of = (game, level) => status.levels.find((l) => l.game === game && l.level === level);
      assert.equal(of("face-lab", "expert").attemptsLeft, 4);
      assert.equal(of("robo-snake", "master").openRound, b.roundId);
      // An open round past its lifetime ends as expired when the next one opens.
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 second' WHERE round_id = $1", [b.roundId]);
      assert.equal(await codeOf(first.view(device, b.roundId)), "round_expired");
      assert.ok((await first.status(device)).levels.every((l) => l.openRound === null), "an expired round is not open");
      await first.open(device, { game: "robo-pairs", level: "trainee" });
      assert.deepEqual([(await leagueRow(b.roundId)).status, (await leagueRow(b.roundId)).reason], ["no_result", "expired"]);
    });

    await t.test("replayed, duplicated, out-of-order and invalid actions are refused and change nothing", async () => {
      const device = await newPlayer();
      const { roundId } = await first.open(device, { game: "robo-pairs", level: "trainee" });
      clock += 700;
      await first.play(device, roundId, { actions: [{ n: 1, type: "flip", index: 0 }], rttMs: RTT });
      const before = (await admin.query("SELECT n, log_hash FROM arcade_round.rounds WHERE round_id = $1", [roundId])).rows[0];
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 1, type: "flip", index: 0 }] })), "replayed_action");
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 3, type: "flip", index: 1 }] })), "out_of_order");
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 2, type: "flip", index: 999 }] })), "bad_action");
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 2, type: "win" }] })), "bad_action");
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 2, type: "flip", index: 1 }], points: 1000 })), "bad_request");
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 2, type: "flip", index: 1 }], rttMs: -5 })), "bad_request");
      assert.equal(await codeOf(first.play(device, roundId, { actions: [] })), "bad_request");
      const after = (await admin.query("SELECT n, log_hash FROM arcade_round.rounds WHERE round_id = $1", [roundId])).rows[0];
      assert.deepEqual(after, before);
      // Another player's device, and a device with no player, never reach the round.
      const other = await newPlayer();
      assert.equal(await codeOf(first.view(other, roundId)), "round_not_found");
      assert.equal(await codeOf(first.play(other, roundId, { actions: [{ n: 2, type: "flip", index: 1 }] })), "round_not_found");
      assert.equal(await codeOf(first.view(randomBytes(32).toString("hex"), roundId)), "round_not_found");
    });

    await t.test("Factory: a belt move before the server's belt clock is refused; fits are stamped by the server", async () => {
      const device = await newPlayer();
      clock = START;
      const { roundId, view } = await first.open(device, { game: "robo-factory", level: "engineer" });
      assert.equal(await codeOf(first.play(device, roundId, { actions: [{ n: 1, type: "advance", from: 0 }] })), "bad_action");
      // The browser claims a perfectly early fit; the server measures it at 1.1 s of the 2.2 s step.
      const robot = view.robots.find((r) => r.pos === 0);
      clock = START + 1100;
      await first.play(device, roundId, { actions: [{ n: 1, type: "fit", station: "chassis", option: robot.order.chassis, progress: 0 }], rttMs: 0 });
      const { round } = await (async () => {
        const { stored } = await require("../backend/database/leagueRepository").loadLeagueRound(runtime, { deviceHash: device, roundId });
        return { round: keys.openState(stored.keyVersion, roundId, { gameId: stored.gameId, levelId: stored.levelId, n: stored.n, logHash: stored.logHash }, stored.stateEnc) };
      })();
      assert.equal(round.state.robots[robot.id].early.chassis, 0.5);
    });

    await t.test("a round faster than its mechanical minimum is rejected (M2): recorded, no best, attempt used", async () => {
      const device = await newPlayer();
      clock = START;
      const { last, roundId } = await playLeague(first, device, "robo-pairs", "expert", { perAction: 0 });
      assert.deepEqual([last.league.status, last.league.reason, last.league.points], ["rejected", "too_fast", null]);
      assert.equal((await leagueRow(roundId)).status, "rejected");
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.league_bests b JOIN arcade_round.league_rounds l USING (round_id) WHERE l.round_id = $1", [roundId])).rows[0].c, 0);
      assert.equal((await first.status(device)).levels.find((l) => l.game === "robo-pairs" && l.level === "expert").attemptsLeft, 4);
    });

    await t.test("a level best changes only for more points, or the same points in a shorter play time (C26)", async () => {
      const device = await newPlayer();
      const bestOf = async () => (await admin.query("SELECT b.points, b.play_time_ms, b.round_id FROM arcade_round.league_bests b JOIN arcade_round.players p USING (player_id) WHERE p.device_hash = $1 AND game = 'robo-pairs' AND level = 'trainee'", [device])).rows[0];
      const slow = await playLeague(first, device, "robo-pairs", "trainee", { perAction: 900 });
      const fast = await playLeague(first, device, "robo-pairs", "trainee", { perAction: 700 });
      const [s, f] = [await leagueRow(slow.roundId), await leagueRow(fast.roundId)];
      assert.equal(s.points, f.points, "both within the time target");
      assert.equal((await bestOf()).round_id, fast.roundId, "same points, shorter play time");
      await playLeague(first, device, "robo-pairs", "trainee", { perAction: 800 });
      assert.equal((await bestOf()).round_id, fast.roundId, "longer play time: kept");
      const worse = await playLeague(first, device, "robo-pairs", "trainee", { perAction: 4000 });
      assert.ok((await leagueRow(worse.roundId)).points < f.points);
      assert.equal((await bestOf()).round_id, fast.roundId, "fewer points: kept");
    });

    await t.test("a round that ends after the close has no result (C13)", async () => {
      const device = await newPlayer();
      clock = START;
      await setWindow(new Date(START - 86_400_000).toISOString(), new Date(START + 5_000).toISOString());
      const { last, roundId } = await playLeague(first, device, "robo-pairs", "master");
      assert.deepEqual([last.league.status, last.league.reason], ["no_result", "after_close"]);
      assert.equal((await leagueRow(roundId)).points, null);
      assert.equal(await codeOf(first.open(device, { game: "robo-pairs", level: "master" })), "competition_closed");
      clock = START;
      await setWindow(new Date(START - 86_400_000).toISOString(), new Date(START + 30 * 86_400_000).toISOString());
    });

    await t.test("concurrency: parallel opens leave one open round and count each; parallel batches apply once", async () => {
      const device = await newPlayer();
      clock = START;
      const opens = await Promise.allSettled(Array.from({ length: 8 }, () => (Math.random() < 0.5 ? first : second).open(device, { game: "circuit-rush", level: "legend" })));
      const ok = opens.filter((o) => o.status === "fulfilled");
      const refused = opens.filter((o) => o.status === "rejected").map((o) => o.reason.roundCode);
      t.diagnostic(`parallel opens: ${ok.length} opened, refused ${JSON.stringify(refused)}`);
      assert.ok(ok.length >= 1 && ok.length <= 5);
      assert.ok(refused.every((code) => ["attempts_exhausted", "too_many_rounds", "storage_busy", "content_unavailable"].includes(code)), JSON.stringify(refused));
      const rows = (await admin.query("SELECT l.status FROM arcade_round.league_rounds l JOIN arcade_round.players p USING (player_id) WHERE p.device_hash = $1", [device])).rows;
      assert.equal(rows.length, ok.length, "every opened round counted, nothing else");
      assert.equal(rows.filter((r) => r.status === "open").length, 1);

      // Not a pool level: eight parallel opens at one level make exactly five attempts, one of them open.
      const racer = await newPlayer();
      const raced = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => (i % 2 ? first : second).open(racer, { game: "robo-pairs", level: "master" })));
      const racedCodes = raced.filter((o) => o.status === "rejected").map((o) => o.reason.roundCode);
      assert.equal(raced.filter((o) => o.status === "fulfilled").length, 5, JSON.stringify(racedCodes));
      assert.ok(racedCodes.every((code) => code === "attempts_exhausted"), JSON.stringify(racedCodes));
      const racedRows = (await admin.query("SELECT l.status FROM arcade_round.league_rounds l JOIN arcade_round.players p USING (player_id) WHERE p.device_hash = $1", [racer])).rows;
      assert.deepEqual([racedRows.length, racedRows.filter((r) => r.status === "open").length], [5, 1]);

      const pairs = await first.open(device, { game: "robo-pairs", level: "trainee" });
      clock += 700;
      const plays = await Promise.allSettled([first, second, first, second].map((s) => s.play(device, pairs.roundId, { actions: [{ n: 1, type: "flip", index: 0 }], rttMs: RTT })));
      assert.equal(plays.filter((p) => p.status === "fulfilled").length, 1);
      assert.ok(plays.filter((p) => p.status === "rejected").every((p) => ["out_of_order", "replayed_action", "storage_busy"].includes(p.reason.roundCode)));
      assert.equal((await admin.query("SELECT n FROM arcade_round.rounds WHERE round_id = $1", [pairs.roundId])).rows[0].n, 1);
    });

    await t.test("retries and interrupted sessions: a lost response is recovered with a view, on a new instance", async () => {
      const device = await newPlayer();
      clock = START;
      const { roundId } = await first.open(device, { game: "robo-snake", level: "engineer" });
      clock += 500;
      await first.play(device, roundId, { actions: [{ n: 1, type: "turn", dir: "up" }], rttMs: RTT });
      // The response was lost: the retry is refused as a replay, and the round is read back elsewhere.
      assert.equal(await codeOf(second.play(device, roundId, { actions: [{ n: 1, type: "turn", dir: "up" }] })), "replayed_action");
      const restarted = instance();
      const viewed = await restarted.view(device, roundId);
      assert.equal(viewed.league.status, "open");
      assert.ok(viewed.view && !("seed" in viewed.view) && !("orbSeeds" in viewed.view));
      // The game goes on from the server's copy and still ends with a result.
      const draw = drawFor(keys.roundKey(1, roundId), "robo-snake", "engineer");
      const { stored } = await require("../backend/database/leagueRepository").loadLeagueRound(runtime, { deviceHash: device, roundId });
      let round = keys.openState(stored.keyVersion, roundId, { gameId: stored.gameId, levelId: stored.levelId, n: stored.n, logHash: stored.logHash }, stored.stateEnc);
      let n = round.n;
      let last;
      while (!round.done) {
        const batch = [];
        for (let i = 0; i < 20 && round.state.phase === "playing"; i += 1) {
          n += 1;
          clock += snakeRules.stepMs(round.state);
          batch.push({ n, type: "tick" });
          round = engine.playActions(round, [{ n, type: "tick" }], draw).round;
        }
        last = await restarted.play(device, roundId, { actions: batch, rttMs: RTT });
      }
      assert.equal(last.league.status, "completed", last.league.reason);
    });

    await t.test("rate limits: League requests per player per minute (fail closed when unset)", async () => {
      const device = await newPlayer();
      await asOwner("SELECT arcade_round.set_limit('league_play_per_minute', 2)");
      const { roundId } = await first.open(device, { game: "robo-pairs", level: "legend" });
      const codes = [];
      for (let i = 1; i <= 6; i += 1) { clock += 700; codes.push(await codeOf(first.play(device, roundId, { actions: [{ n: i, type: "flip", index: i - 1 }], rttMs: RTT }))); }
      assert.ok(codes.includes("rate_limited"), JSON.stringify(codes));
      await asOwner("SELECT arcade_round.set_limit('league_play_per_minute', 100000)");
    });

    await t.test("HTTP: the routes need the player's device cookie and a trusted origin, and answer generic codes", async () => {
      const appServer = createApp({ pool: runtime, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "development",
        playerIdentitySecret: PLAYER_SECRET, roundKeys: keys, poolKeys, analytics: null });
      server = await new Promise((resolve) => { const s = appServer.listen(0, "127.0.0.1", () => resolve(s)); });
      const base = `http://127.0.0.1:${server.address().port}/api/arcade`;
      let cookie = null;
      const call = async (method, route, body, { origin = ORIGIN } = {}) => {
        const response = await fetch(base + route, { method, headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: `rt_player=${cookie}` } : {}) },
          body: body === undefined ? undefined : JSON.stringify(body) });
        const set = response.headers.get("set-cookie");
        if (set) cookie = /rt_player=([^;]+)/.exec(set)[1];
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : null, cache: response.headers.get("cache-control") };
      };
      assert.deepEqual([(await call("GET", "/league/status")).status, (await call("GET", "/league/status")).body.code], [404, "player_not_found"]);
      assert.equal((await call("POST", "/players", { nickname: "HttpPlayer" })).status, 201);
      // The real clock is inside the window set above.
      await setWindow(new Date(Date.now() - 86_400_000).toISOString(), new Date(Date.now() + 86_400_000).toISOString());
      assert.equal((await call("POST", "/league/rounds", { game: "robo-pairs", level: "trainee" }, { origin: "https://evil.example.com" })).status, 403);
      const opened = await call("POST", "/league/rounds", { game: "robo-pairs", level: "trainee" });
      assert.equal(opened.status, 201);
      assert.equal(opened.cache, "no-store");
      assert.equal(opened.body.league.attemptsLeft, 4);
      assert.equal((await call("POST", `/league/rounds/${opened.body.roundId}/actions`, { actions: [{ n: 1, type: "flip", index: 0 }] })).status, 200);
      const replay = await call("POST", `/league/rounds/${opened.body.roundId}/actions`, { actions: [{ n: 1, type: "flip", index: 0 }] });
      assert.deepEqual([replay.status, replay.body.code], [409, "replayed_action"]);
      const view = await call("GET", `/league/rounds/${opened.body.roundId}`);
      assert.deepEqual([view.status, view.body.league.status], [200, "open"]);
      assert.equal((await call("GET", "/league/rounds/not-a-uuid")).body.code, "bad_request");
      const status = await call("GET", "/league/status");
      assert.equal(status.body.levels.find((l) => l.game === "robo-pairs" && l.level === "trainee").openRound, opened.body.roundId);
      // Without the round secret the League answers 503, and nothing else changes.
      const closed = createApp({ pool: runtime, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "development",
        playerIdentitySecret: PLAYER_SECRET, analytics: null });
      const other = await new Promise((resolve) => { const s = closed.listen(0, "127.0.0.1", () => resolve(s)); });
      try {
        const response = await fetch(`http://127.0.0.1:${other.address().port}/api/arcade/league/status`);
        assert.deepEqual([response.status, (await response.json()).code], [503, "unavailable"]);
      } finally { await new Promise((resolve) => other.close(resolve)); }
    });

    await t.test("nothing the client sees or the tables keep is a key, a seed or another player's data", async () => {
      const { rows } = await admin.query("SELECT metrics, flags, reason FROM arcade_round.league_rounds");
      for (const row of rows) {
        const text = JSON.stringify(row);
        for (const word of ["seed", "orbSeeds", "answer", "sequence", ROUND_SECRET, PLAYER_SECRET]) assert.ok(!text.includes(word), word);
      }
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const pool of pools) await pool.end().catch(() => {});
    if (admin) await admin.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
