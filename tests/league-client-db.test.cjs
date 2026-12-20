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
const { buildPoolBatches } = require("../backend/services/circuitPoolBatch");
const { poolKeysOf } = require("../backend/tests/poolFixtures");

// League mode in the Arcade (RELEASE-PLAN.md stage E): the screens' own League client
// (frontend/src/arcade/league/leagueApi.js and leagueRound.js) over HTTP to the real routes, on
// PostgreSQL in a disposable local cluster, for six games × five levels, with a reload mid-round and
// a lost reply. The server's League clock is a test clock moved as real play would move it.
// Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const ROUND_SECRET = "fixture-only-round-content-secret-32-bytes!!";
const PLAYER_SECRET = "fixture-only-player-identity-secret-32-bytes!";
const ORIGIN = "https://robotactic.example.com";
const GAMES = ["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"];
const LEVELS = ["trainee", "engineer", "expert", "master", "legend"];
const START = Date.parse("2027-01-10T09:00:00Z");
const front = (file) => import(pathToFileURL(path.join(root, "frontend/src/arcade", file)));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("League mode: the Arcade's League client plays six games × five levels over HTTP on PostgreSQL", { timeout: 900_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const engine = await front("protocol/roundEngine.js");
  const { ROUND_BOTS } = await front("protocol/testing/roundBots.js");
  const { ROUND_GAMES } = await front("protocol/roundGames.js");
  const api = await front("league/leagueApi.js");
  const { createLeagueRound } = await front("league/leagueRound.js");
  const factoryRules = await front("games/factory/rules.js");
  const snakeRules = await front("games/snake/rules.js");
  const recallRules = await front("games/recall/rules.js");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-league-client-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const password = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  let admin;
  let pool;
  let server;
  let started = false;
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start"]);
    admin = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password, database: "postgres", ssl: false });
    await admin.connect();
    await admin.query(`CREATE ROLE robotactic_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`);
    await admin.query(readSql("createArcadeRoundOwner.sql"));
    for (const name of ["018_arcade_round_storage.sql", "019_arcade_circuit_board_pool.sql", "020_arcade_league_players.sql", "021_arcade_league_rounds.sql"]) {
      await admin.query(`BEGIN; ${readSql(`migrations/${name}`)} COMMIT;`);
    }
    await admin.query("SET ROLE arcade_round_owner");
    for (const [name, value] of Object.entries({ owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 100000,
      retention_seconds: 86400, batch_actions_max: 200, batch_bytes_max: 32768, owner_unopened_reservations_max: 1,
      pool_outstanding_max: 1000, pool_per_minute_max: 10000, pool_per_day_max: 100000, pool_low_water: 0, reservation_stale_seconds: 600,
      player_create_global_per_minute: 1000, player_create_per_network_hour: 1000, player_restore_global_per_minute: 1000,
      player_restore_per_network_hour: 1000, player_restore_per_pair_hour: 1000, league_open_per_minute: 100000, league_play_per_minute: 100000 })) {
      await admin.query("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
    }
    await admin.query("SELECT arcade_round.set_league_window($1::timestamptz, $2::timestamptz)",
      [new Date(START - 86_400_000).toISOString(), new Date(START + 30 * 86_400_000).toISOString()]);
    const poolKeys = poolKeysOf();
    await admin.query("SELECT arcade_round.register_pool_key('p1')");
    for (const level of ["master", "legend"]) {
      const { files } = await buildPoolBatches({ level, count: 6, poolKeys, keyId: "p1", batchId: `client-${level}` });
      for (const file of files) await admin.query("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify(file)]);
    }
    await admin.query("SELECT arcade_round.activate_pool_key('p1')");
    await admin.query("RESET ROLE");

    const keys = createRoundKeys({ secrets: { 1: ROUND_SECRET }, current: 1 });
    let clock = START;
    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 8 });
    const app = createApp({ pool, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "development",
      playerIdentitySecret: PLAYER_SECRET, roundKeys: keys, poolKeys, analytics: null, leagueClock: () => clock });
    server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;

    // The browser: one cookie jar, the site's origin, and a switch that loses the next reply.
    const jar = { cookie: null, loseNextReply: false };
    const fetchImpl = async (url, init) => {
      const headers = { ...init.headers, Origin: ORIGIN, ...(jar.cookie ? { Cookie: `rt_player=${jar.cookie}` } : {}) };
      const response = await fetch(url, { ...init, headers, credentials: undefined });
      const set = response.headers.get("set-cookie");
      if (set) jar.cookie = /rt_player=([^;]+)/.exec(set)[1];
      if (jar.loseNextReply && init.method === "POST" && url.includes("/actions")) { jar.loseNextReply = false; throw new TypeError("network"); }
      return response;
    };
    const options = { base, fetchImpl };
    const transport = { play: (id, actions, rtt) => api.playLeagueRound(id, actions, rtt, options), view: (id) => api.viewLeagueRound(id, options) };
    const newClient = (opening) => createLeagueRound(opening, { api: transport, backoffMs: () => 0 });
    const stepStart = (levelId, step) => { let ms = 0; for (let j = 0; j < step; j += 1) ms += factoryRules.stepDuration(levelId, j); return ms; };

    await t.test("a player joins through the Stage C route the League screen uses", async () => {
      await assert.rejects(api.currentPlayer(options), (error) => error.code === "player_not_found");
      const created = await api.createPlayer("ClientTester", options);
      assert.match(created.playerCode, /^[0-9A-Z-]+$/);
      assert.equal((await api.currentPlayer(options)).nickname, "ClientTester");
      const status = await api.leagueStatus(options);
      assert.equal(status.levels.length, 30);
      assert.ok(status.levels.every((row) => row.attemptsLeft === 5));
    });

    /*
      One round as the screen plays it: the round is opened, the moves (from the reference bot on the
      same derived key) go through the League client, with the server clock moved as real play moves it.
      Streamed games send pauses around a 5 s pause; stepped games are reloaded halfway (a new client
      from the round's view, as LeagueLevelRoute does) and lose one reply.
    */
    async function playThroughClient(gameId, levelId) {
      const issuedAt = clock;
      const opening = await api.openLeagueRound(gameId, levelId, options);
      assert.equal(opening.league.status, "open");
      assert.ok(Date.parse(opening.league.expiresAt) > Date.now(), "the screen gets the round's expiry");
      let client = newClient(opening);
      const draw = drawFor(keys.roundKey(1, opening.roundId), gameId, levelId);
      const batches = [];
      const recording = { openRound: (...args) => engine.openRound(...args), playActions: (round, actions, d) => { batches.push({ round, actions }); return engine.playActions(round, actions, d); } };
      const poolBoard = gameId === "circuit-rush" && ["master", "legend"].includes(levelId) ? opening.view.board : undefined;
      ROUND_BOTS[gameId](levelId, draw, () => {}, { engine: poolBoard ? { ...recording, openRound: (g, l, d) => recording.openRound(g, l, d, { board: poolBoard }) } : recording });
      const game = ROUND_GAMES[gameId];
      const strip = (actions) => actions.map(({ n: _n, ...rest }) => rest); // the client numbers them
      const streamed = gameId === "robo-factory" || gameId === "robo-snake";
      const auto = gameId === "robo-factory" && factoryRules.FACTORY_LEVELS[levelId].belt === "auto";
      let last = opening;
      let paused = false;
      for (const [index, { round, actions }] of batches.entries()) {
        if (!streamed && index === Math.floor(batches.length / 2)) {
          client = newClient(await api.viewLeagueRound(opening.roundId, options)); // the page was reloaded
          jar.loseNextReply = true; // and the next reply is lost on the way back
        }
        if (auto) {
          const step = round.state.step;
          const fits = actions.filter((action) => action.type === "fit");
          const rest = actions.filter((action) => action.type !== "fit");
          if (fits.length) { clock = issuedAt + stepStart(levelId, step) + factoryRules.stepDuration(levelId, step) * 0.2; last = await client.send(strip(fits)); }
          if (rest.length) { clock = issuedAt + stepStart(levelId, step + 1) + 5; last = await client.send(strip(rest)); }
          continue;
        }
        let after = 0;
        if (gameId === "robo-snake") {
          let state = round.state;
          for (const raw of actions) {
            if (raw.type === "tick" && state.phase === "playing") clock += snakeRules.stepMs(state);
            state = game.step(state, game.read(raw, state), round, draw);
          }
          if (!paused && index === 1) { // a pause, as the screen sends it
            last = await client.send([{ type: "pause" }]); clock += 5000; last = await client.send([{ type: "resume" }]); paused = true;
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
          clock += 700 * actions.length;
        }
        last = await client.send(strip(actions));
        clock += after;
      }
      return { last, opening, client };
    }

    const starRules = Object.fromEntries(await Promise.all(["pairs", "facelab", "circuit", "recall"].map(async (name) => [name, await import(`../frontend/src/arcade/games/${name}/rules.js`)])));
    const STARS = {
      "robo-pairs": (levelId, view) => starRules.pairs.starsForTurns(levelId, view.turns),
      "face-lab": (levelId, view) => starRules.facelab.starsForChecks(levelId, view.checks.length),
      "circuit-rush": (levelId, view) => starRules.circuit.starsForScore(starRules.circuit.scoreRound(levelId, { moves: view.moves, par: view.board.par, timeMs: 60_000 }).score),
      "robo-recall": (_levelId, view) => { const scored = starRules.recall.scoreChallenge(view); assert.ok(Number.isFinite(scored.score)); return scored.completed ? starRules.recall.starsFor(scored) : 1; },
    };
    await t.test("six games × five levels: opened, played and scored through the League client", async () => {
      const results = [];
      for (const gameId of GAMES) {
        for (const levelId of LEVELS) {
          clock = START;
          const { last, client } = await playThroughClient(gameId, levelId);
          assert.equal(client.stopped, null, `${gameId} ${levelId}: the client never stopped`);
          assert.equal(last.done, true, `${gameId} ${levelId}: ended`);
          assert.equal(last.league.status, "completed", `${gameId} ${levelId}: ${last.league.reason}`);
          assert.ok(Number.isInteger(last.league.points) && last.league.points >= 0 && last.league.points <= 1000);
          results.push(`${gameId}/${levelId}=${last.league.points}`);
          // Stepped games: the server's last view is the state the screen earns stars from (streamed games keep their own).
          if (STARS[gameId]) assert.ok([1, 2, 3].includes(STARS[gameId](levelId, last.view)), `${gameId} ${levelId}: stars`);
        }
      }
      t.diagnostic(`points: ${results.join(" ")}`);
      const status = await api.leagueStatus(options);
      assert.ok(status.levels.every((row) => row.attemptsLeft === 4 && row.best && row.openRound === null), "every level: one attempt used, a best, no open round");
    });

    await t.test("interrupted and refused: a replaced round stops its client; a refused move keeps the server's view", async () => {
      clock = START;
      const first = newClient(await api.openLeagueRound("robo-pairs", "trainee", options));
      clock += 700;
      await first.send([{ type: "flip", index: 0 }]);
      await assert.rejects(first.send([{ type: "flip", index: 999 }]), (error) => error.code === "bad_action" && error.rejected);
      assert.equal(first.latest.n, 1, "the refused move changed nothing");
      // Opening another round ends this one (decision 9): its client stops with round_expired.
      await api.openLeagueRound("robo-recall", "trainee", options);
      clock += 700;
      await assert.rejects(first.send([{ type: "flip", index: 1 }]), (error) => error.code === "round_expired");
      assert.equal(first.stopped.code, "round_expired");
    });

    await t.test("the League store holds only the rounds the League client opened", async () => {
      const { rows } = await admin.query("SELECT count(*)::int AS c FROM arcade_round.league_rounds");
      assert.equal(rows[0].c, 32);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (admin) await admin.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
