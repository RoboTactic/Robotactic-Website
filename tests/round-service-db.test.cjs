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
const { createRoundProtocolService, drawFor } = require("../backend/services/roundProtocolService");
const { createRoundKeys } = require("../backend/services/roundKeys");
const { createPostgresRoundStore } = require("../backend/database/roundRepository");
const { buildPoolBatches } = require("../backend/services/circuitPoolBatch");
const { poolKeysOf } = require("../backend/tests/poolFixtures");

// The round service on its durable store (migration 018), in a disposable local PostgreSQL cluster.
// Never reads .env or DATABASE_URL; never connects anywhere but 127.0.0.1 on a free port.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const SECRET = "fixture-only-round-content-secret-32-bytes!!";
const GAMES = ["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"];
const LEVELS = ["trainee", "engineer", "expert", "master", "legend"];
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.roundCode ?? `fault:${error.code ?? error.message}`; } return null; };

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("The round service on PostgreSQL: every game and level, another instance, concurrency and what is stored", { timeout: 600_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const engine = await import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/roundEngine.js")));
  const { ROUND_BOTS } = await import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/testing/roundBots.js")));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-round-service-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const password = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  const pools = [];
  let admin;
  let started = false;
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start"]);
    admin = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password, database: "postgres", ssl: false });
    await admin.connect();
    // The runtime role logs in as itself here, as the API does: it is not a superuser and owns nothing.
    await admin.query(`CREATE ROLE robotactic_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`);
    await admin.query(readSql("createArcadeRoundOwner.sql"));
    await admin.query(`BEGIN; ${readSql("migrations/018_arcade_round_storage.sql")} COMMIT;`);
    await admin.query(`BEGIN; ${readSql("migrations/019_arcade_circuit_board_pool.sql")} COMMIT;`);
    await admin.query("SET ROLE arcade_round_owner");
    for (const [name, value] of Object.entries({ owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 100000,
      retention_seconds: 86400, batch_actions_max: 200, batch_bytes_max: 32768, owner_unopened_reservations_max: 1,
      pool_outstanding_max: 100, pool_per_minute_max: 1000, pool_per_day_max: 10000, pool_low_water: 0, reservation_stale_seconds: 600 })) {
      await admin.query("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
    }
    // A real, encrypted pool for Circuit Master and Legend, loaded through the operator's import function.
    const poolKeys = poolKeysOf();
    await admin.query("SELECT arcade_round.register_pool_key('p1')");
    for (const level of ["master", "legend"]) {
      const { files } = await buildPoolBatches({ level, count: 3, poolKeys, keyId: "p1", batchId: `service-${level}` });
      for (const file of files) await admin.query("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify(file)]);
    }
    await admin.query("SELECT arcade_round.activate_pool_key('p1')");
    await admin.query("RESET ROLE");

    const keys = createRoundKeys({ secrets: { 1: SECRET }, current: 1 });
    // Two independent service instances with their own connections: two isolates, or one before and one after a restart.
    const instance = () => {
      const pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 4 });
      pools.push(pool);
      return createRoundProtocolService({ store: createPostgresRoundStore(pool), keys, poolKeys });
    };
    const [first, second] = [instance(), instance()];
    const owner = () => randomBytes(32).toString("hex");

    await t.test("six games × five levels play to the end through PostgreSQL, hopping between two instances", async () => {
      for (const gameId of GAMES) {
        for (const levelId of LEVELS) {
          const who = owner();
          const opened = await first.open(who, gameId, levelId);
          const { roundId, ...opening } = opened;
          // The same round, played in process with the same derived key: the reference for every response.
          const log = { opening: null, batches: [] };
          const recording = {
            openRound: (...args) => { const result = engine.openRound(...args); log.opening = result.response; return result; },
            playActions: (round, actions, draw) => { const result = engine.playActions(round, actions, draw); log.batches.push({ actions, response: result.response }); return result; },
          };
          // A pool round's board is the pool record's board, as the service decrypted it; the reference plays the same board.
          const poolBoard = opening.view.board && ["master", "legend"].includes(levelId) && gameId === "circuit-rush" ? opening.view.board : undefined;
          const engineFor = poolBoard ? { ...recording, openRound: (g, l, d) => recording.openRound(g, l, d, { board: poolBoard }) } : recording;
          const reference = ROUND_BOTS[gameId](levelId, drawFor(keys.roundKey(1, roundId), gameId, levelId), () => {}, { engine: engineFor });
          assert.deepEqual(opening, log.opening, `${gameId} ${levelId}: opening`);
          let last = opened;
          for (const [index, batch] of log.batches.entries()) {
            const service = index % 2 === 0 ? second : first; // every request may land on another instance
            const { roundId: echoed, ...response } = await service.play(who, roundId, batch.actions);
            assert.equal(echoed, roundId);
            assert.deepEqual(response, batch.response, `${gameId} ${levelId}: batch ${index + 1}`);
            last = response;
          }
          assert.equal(last.done, true, `${gameId} ${levelId} ended`);
          assert.deepEqual(last.result, reference.result);
          assert.ok(last.result.stars >= 1, `${gameId} ${levelId}: completed`);
          const row = (await admin.query("SELECT n, done, result, game, level FROM arcade_round.rounds WHERE round_id = $1", [roundId])).rows[0];
          assert.deepEqual([row.game, row.level, row.done], [gameId, levelId, true]);
          assert.deepEqual(row.result, JSON.parse(JSON.stringify(last.result)), "the stored result is the game's own");
          assert.equal(row.n, log.batches.reduce((sum, batch) => sum + batch.actions.length, 0));
          assert.equal(await codeOf(first.play(who, roundId, [{ n: row.n + 1, type: "tick" }])), "round_complete");
        }
      }
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds WHERE done")).rows[0].c, 30);
      // The two pool levels used pool boards, each marked opened for exactly its round; no other round has a board.
      const pooled = (await admin.query(`SELECT r.level, b.opened_at IS NOT NULL AS opened, b.reserved_round = r.round_id AS mine
        FROM arcade_round.rounds r JOIN arcade_round.circuit_boards b USING (board_id) ORDER BY r.level`)).rows;
      assert.deepEqual(pooled, [{ level: "legend", opened: true, mine: true }, { level: "master", opened: true, mine: true }]);
    });

    await t.test("nothing stored is a key, the secret or readable hidden content", async () => {
      const who = owner();
      const opened = await first.open(who, "robo-pairs", "legend");
      await first.play(who, opened.roundId, [{ n: 1, type: "flip", index: 0 }]);
      const roundKey = keys.roundKey(1, opened.roundId);
      const { rows } = await admin.query("SELECT state_enc, log_hash FROM arcade_round.rounds");
      for (const row of rows) {
        assert.ok(!row.state_enc.includes(roundKey) && !row.state_enc.includes(Buffer.from(SECRET)));
        for (const word of ["shuffleSeed", "sequence", "orbSeeds", "answer", "cards", "robots", "hidden"]) assert.ok(!row.state_enc.includes(Buffer.from(word)), word);
      }
      // Every other stored value, as text: no key, no secret, no seed.
      const dump = JSON.stringify((await admin.query(`SELECT (SELECT json_agg(b) FROM arcade_round.batches b) AS batches,
        (SELECT json_agg(r) FROM arcade_round.reveals r) AS reveals, (SELECT json_agg(l) FROM arcade_round.limits l) AS limits,
        (SELECT json_agg(u) FROM arcade_round.usage u) AS usage,
        (SELECT json_agg(json_build_object('g', game, 'l', level, 'res', result)) FROM arcade_round.rounds) AS rounds`)).rows[0]);
      assert.ok(!dump.includes(roundKey.toString("hex")) && !dump.includes(roundKey.toString("base64")) && !dump.includes(SECRET));
      assert.doesNotMatch(dump, /"(seed|shuffleSeed|sequence|answer|hidden)"/);
      const reveals = (await admin.query("SELECT items FROM arcade_round.reveals")).rows.flatMap((row) => row.items);
      assert.ok(reveals.length > 30 && reveals.every((item) => /^(orbSeeds|orders):\d+$/.test(item)), "the reveal log holds names, never values");
    });

    await t.test("the runtime role, logged in as itself, reaches the rounds only through the functions", async () => {
      const app = new Client({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false });
      await app.connect();
      try {
        const denied = (sql) => app.query(sql).then(() => null, (error) => error.code);
        for (const sql of ["SELECT 1 FROM arcade_round.rounds", "SELECT 1 FROM arcade_round.batches", "SELECT 1 FROM arcade_round.limits",
          "UPDATE arcade_round.rounds SET n = 0", "DELETE FROM arcade_round.rounds", "SELECT arcade_round.set_limit('stored_rounds_max', 1)",
          "SELECT arcade_round.recount_usage()", "SET ROLE arcade_round_owner", "CREATE TABLE arcade_round.x (id int)"]) {
          assert.equal(await denied(sql), "42501", sql);
        }
      } finally { await app.end(); }
    });

    await t.test("another owner, a second tab and a tampered row", async () => {
      const who = owner();
      const { roundId } = await first.open(who, "robo-pairs", "trainee");
      assert.equal(await codeOf(second.view(owner(), roundId)), "round_not_found");
      assert.equal(await codeOf(second.play(owner(), roundId, [{ n: 1, type: "flip", index: 0 }])), "round_not_found");
      // Two requests for the same step, on two instances: exactly one is applied, 20 times over.
      let n = 0;
      for (let turn = 0; turn < 20; turn += 1) {
        const results = await Promise.allSettled([
          first.play(who, roundId, [{ n: n + 1, type: "hideMiss" }]),
          second.play(who, roundId, [{ n: n + 1, type: "endScan" }]),
        ]);
        assert.equal(results.filter((result) => result.status === "fulfilled").length, 1, `turn ${turn}`);
        // The loser lost at the database (out_of_order) or loaded after the winner had committed (replayed_action).
        assert.ok(["out_of_order", "replayed_action"].includes(results.find((result) => result.status === "rejected").reason.roundCode));
        n += 1;
        assert.equal((await first.view(who, roundId)).n, n);
      }
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.batches WHERE round_id = $1", [roundId])).rows[0].c, 20);
      // A changed bit, another round's state, or a state paired with another step: refused, never repaired.
      const other = await first.open(who, "robo-pairs", "trainee");
      const original = (await admin.query("SELECT state_enc, n FROM arcade_round.rounds WHERE round_id = $1", [roundId])).rows[0];
      const put = (stateEnc, step = original.n) => admin.query("UPDATE arcade_round.rounds SET state_enc = $2, n = $3 WHERE round_id = $1", [roundId, stateEnc, step]);
      const flipped = Buffer.from(original.state_enc); flipped[30] ^= 1;
      await put(flipped);
      assert.equal(await codeOf(first.view(who, roundId)), "round_invalid");
      await put((await admin.query("SELECT state_enc FROM arcade_round.rounds WHERE round_id = $1", [other.roundId])).rows[0].state_enc);
      assert.equal(await codeOf(first.view(who, roundId)), "round_invalid");
      await put(original.state_enc, original.n - 1);
      assert.equal(await codeOf(first.view(who, roundId)), "round_invalid", "an old step number with a newer state");
      await put(original.state_enc);
      assert.equal(await codeOf(first.view(who, roundId)), null);
    });

    await t.test("known limit, kept visible: a database administrator can restore an earlier consistent round", async () => {
      // STAGE-3-TECHNICAL-DESIGN.md §3.5: nothing in this design detects it. If this test ever fails,
      // rollback protection has been added and the documents must say so.
      const who = owner();
      const { roundId } = await first.open(who, "robo-pairs", "trainee");
      await first.play(who, roundId, [{ n: 1, type: "flip", index: 0 }]);
      const before = (await admin.query("SELECT n, state_enc, log_hash FROM arcade_round.rounds WHERE round_id = $1", [roundId])).rows[0];
      await first.play(who, roundId, [{ n: 2, type: "flip", index: 1 }]);
      await admin.query("UPDATE arcade_round.rounds SET n = $2, state_enc = $3, log_hash = $4 WHERE round_id = $1", [roundId, before.n, before.state_enc, before.log_hash]);
      await admin.query("DELETE FROM arcade_round.batches WHERE round_id = $1 AND first_n > $2", [roundId, before.n]);
      assert.equal((await first.view(who, roundId)).n, 1);
      assert.equal((await first.play(who, roundId, [{ n: 2, type: "flip", index: 2 }])).n, 2, "the rolled-back round is accepted");
    });

    await t.test("the store's refusals reach the caller as codes, never as database errors", async () => {
      await admin.query("SET ROLE arcade_round_owner");
      await admin.query("SELECT arcade_round.set_limit('stored_rounds_max', NULL)");
      assert.equal(await codeOf(first.open(owner(), "robo-pairs", "trainee")), "not_configured");
      await admin.query("SELECT arcade_round.set_limit('stored_rounds_max', 0)");
      assert.equal(await codeOf(first.open(owner(), "robo-pairs", "trainee")), "storage_full");
      await admin.query("SELECT arcade_round.set_limit('stored_rounds_max', 100000)");
      await admin.query("RESET ROLE");
      const who = owner();
      const { roundId } = await first.open(who, "robo-snake", "trainee");
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 second' WHERE round_id = $1", [roundId]);
      assert.equal(await codeOf(first.view(who, roundId)), "round_expired");
      for (const code of ["not_configured", "storage_full", "round_expired"]) {
        const error = await first.open(owner(), "x", "y").catch((failure) => failure);
        assert.equal(error.roundCode, "unknown_game");
        assert.doesNotMatch(error.message, /arcade_round|P0001|SELECT|pg/i, code);
      }
    });
  } finally {
    await Promise.all(pools.map((pool) => pool.end().catch(() => {})));
    if (admin) await admin.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
