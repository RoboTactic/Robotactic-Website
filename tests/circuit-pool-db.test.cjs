const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client } = require("../backend/node_modules/pg");

// Circuit Rush board pool (migration 019) in a disposable local PostgreSQL cluster. Records here are
// random bytes of the right shape: the database never sees a board, so it cannot tell them apart.
// Never reads .env or DATABASE_URL; never connects anywhere but 127.0.0.1 on a free port.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const migration019 = readSql("migrations/019_arcade_circuit_board_pool.sql");

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const codeOf = (promise) => promise.then(() => null, (error) => (error.code === "P0001" ? error.message : `${error.code}`));
const owner = () => randomBytes(32).toString("hex");
const fakeRecord = (level) => ({ level, dedupTag: randomBytes(32).toString("base64"), iv: randomBytes(12).toString("base64"), ct: randomBytes(300).toString("base64") });
const tally = (results) => results.reduce((all, result) => {
  const code = result.status === "fulfilled" ? "ok" : (result.reason.code === "P0001" ? result.reason.message : result.reason.code);
  return { ...all, [code]: (all[code] || 0) + 1 };
}, {});

const RESERVE = "SELECT * FROM arcade_round.reserve_circuit_board($1::text, $2::uuid, $3::text, $4::bigint, $5::text[])";
const OPEN = "SELECT arcade_round.open_circuit_round($1::text, $2::uuid, $3::text, 1::smallint, $4::bytea, $5::bytea, '{}'::text[], $6::uuid) AS expires";
const QUARANTINE = "SELECT arcade_round.quarantine_reserved_board($1::text, $2::uuid, $3::text, $4::uuid, $5::text)";

test("Circuit board pool: import, single-use reservation, ceilings, keys, permissions and lock order inside PostgreSQL", { timeout: 600_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-pool-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const password = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  const clients = [];
  const connect = async (database = "postgres") => {
    const client = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password, database, ssl: false });
    await client.connect();
    clients.push(client);
    return client;
  };
  const appClient = async () => { const client = await connect(); await client.query("SET ROLE robotactic_app"); return client; };
  let started = false;
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=200`, "-w", "start"]);
    const admin = await connect();
    await admin.query("CREATE ROLE robotactic_app NOLOGIN NOINHERIT");
    await admin.query(readSql("createArcadeRoundOwner.sql"));

    const asOwner = async (sql, values) => {
      await admin.query("SET ROLE arcade_round_owner");
      try { return await admin.query(sql, values); } finally { await admin.query("RESET ROLE"); }
    };
    const setLimits = async (values) => { for (const [name, value] of Object.entries(values)) await asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]); };
    const OPEN_LIMITS = { owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 100000, retention_seconds: 0, batch_actions_max: 200, batch_bytes_max: 32768 };
    const POOL_LIMITS = { owner_unopened_reservations_max: 1, pool_outstanding_max: 10000, pool_per_minute_max: 100000, pool_per_day_max: 1000000, pool_low_water: 0, reservation_stale_seconds: 600 };
    let batches = 0;
    const importBoards = (level, count, keyId = "p1") => asOwner("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)",
      [JSON.stringify({ batchId: `b-${++batches}`, keyId, records: Array.from({ length: count }, () => fakeRecord(level)) })]).then((r) => r.rows[0]);
    const resetPool = async () => {
      await admin.query("TRUNCATE arcade_round.rounds CASCADE");
      await admin.query("DELETE FROM arcade_round.circuit_boards; DELETE FROM arcade_round.pool_batches; DELETE FROM arcade_round.pool_keys");
      await admin.query("DELETE FROM arcade_round.usage; INSERT INTO arcade_round.usage VALUES ('stored_rounds', 0)");
      await asOwner("SELECT arcade_round.register_pool_key('p1')");
      await asOwner("SELECT arcade_round.activate_pool_key('p1')");
      await setLimits({ ...OPEN_LIMITS, ...POOL_LIMITS });
    };
    const reserve = (client, who, round, level, keys = ["p1"], pick = Math.floor(Math.random() * 2 ** 32)) => client.query(RESERVE, [who, round, level, pick, keys]).then((r) => r.rows[0]);
    const openOn = (client, who, round, level, board) => client.query(OPEN, [who, round, level, randomBytes(64), randomBytes(32), board]);

    await t.test("019 needs 018; it adds the board column, its foreign key and nothing else to 018's objects", async () => {
      await admin.query("CREATE DATABASE no_018");
      const elsewhere = await connect("no_018");
      await assert.rejects(elsewhere.query(`BEGIN; ${migration019} COMMIT;`), /migration 018 before migration 019/);
      await elsewhere.query("ROLLBACK");
      await admin.query(`BEGIN; ${readSql("migrations/018_arcade_round_storage.sql")} COMMIT;`);
      const sourceOf = async (name) => (await admin.query("SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'arcade_round' AND p.proname = $1", [name])).rows[0].prosrc;
      const before = { cleanup: await sourceOf("cleanup_rounds"), open: await sourceOf("open_round"), commit: await sourceOf("commit_batch") };
      await admin.query(`BEGIN; ${migration019} COMMIT;`);
      assert.deepEqual({ cleanup: await sourceOf("cleanup_rounds"), open: await sourceOf("open_round"), commit: await sourceOf("commit_batch") }, before);
      const column = (await admin.query("SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'arcade_round' AND table_name = 'rounds' AND column_name = 'board_id'")).rows[0];
      assert.equal(column.is_nullable, "YES");
      const fk = (await admin.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'rounds_board_fk'")).rows[0].def;
      assert.match(fk, /REFERENCES arcade_round\.circuit_boards\(board_id\) ON DELETE RESTRICT/);
      assert.ok((await admin.query("SELECT 1 FROM pg_indexes WHERE indexname = 'rounds_board_once' AND indexdef LIKE '%UNIQUE%'")).rows.length);
      // The migration seeds no key, no limit and no board.
      for (const table of ["pool_keys", "pool_batches", "circuit_boards", "limits"]) {
        assert.equal((await admin.query(`SELECT count(*)::int AS c FROM arcade_round.${table}`)).rows[0].c, 0, table);
      }
    });

    await t.test("fail closed: without the pool's operating values nothing is reserved or released", async () => {
      await asOwner("SELECT arcade_round.register_pool_key('p1')");
      await asOwner("SELECT arcade_round.activate_pool_key('p1')");
      await importBoards("master", 3);
      const app = await appClient();
      assert.equal(await codeOf(reserve(app, owner(), randomUUID(), "master")), "not_configured");
      assert.equal(await codeOf(app.query("SELECT arcade_round.release_stale_reservations(10)")), "not_configured");
      await setLimits(POOL_LIMITS);
      for (const name of Object.keys(POOL_LIMITS).filter((n) => n !== "reservation_stale_seconds")) {
        await asOwner("SELECT arcade_round.set_limit($1, NULL)", [name]);
        assert.equal(await codeOf(reserve(app, owner(), randomUUID(), "master")), "not_configured", name);
        await setLimits(POOL_LIMITS);
      }
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.circuit_boards WHERE reserved_round IS NOT NULL")).rows[0].c, 0);
    });

    await t.test("the runtime role has exactly eight functions, reaches no table, and cannot run any operator function", async () => {
      await resetPool();
      const app = await appClient();
      for (const table of ["circuit_boards", "pool_keys", "pool_batches", "rounds", "usage", "limits"]) {
        assert.equal(await codeOf(app.query(`SELECT 1 FROM arcade_round.${table}`)), "42501", table);
      }
      assert.equal(await codeOf(app.query("UPDATE arcade_round.circuit_boards SET retired_at = now()")), "42501");
      for (const sql of ["SELECT * FROM arcade_round.import_circuit_boards('{}'::jsonb)", "SELECT arcade_round.register_pool_key('p9')",
        "SELECT arcade_round.activate_pool_key('p1')", "SELECT arcade_round.retire_pool_key('p1', 'lost')",
        `SELECT arcade_round.review_quarantine('${randomUUID()}', 'restore')`, "SELECT * FROM arcade_round.pool_status()",
        "SELECT arcade_round.prune_usage(current_date)", "SELECT arcade_round.set_limit('pool_low_water', 0)",
        "SELECT arcade_round.pool_day(now())", "SELECT arcade_round.lock_level('master')", "SELECT arcade_round.lock_both_levels()",
        "SELECT arcade_round.key_ids_ok(ARRAY['p1'])", "SELECT arcade_round.recount_usage()"]) {
        assert.equal(await codeOf(app.query(sql)), "42501", sql);
      }
      // Effective privileges, from the server: what the runtime role can execute, and that PUBLIC can execute nothing.
      const { rows } = await admin.query(`SELECT p.proname, has_function_privilege('robotactic_app', p.oid, 'EXECUTE') AS app,
          has_function_privilege('public', p.oid, 'EXECUTE') AS everyone, p.prosecdef, pg_get_userbyid(p.proowner) AS owner, p.proconfig
        FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'arcade_round' ORDER BY p.proname`);
      assert.deepEqual(rows.filter((row) => row.app).map((row) => row.proname), ["cleanup_rounds", "commit_batch", "load_round", "open_circuit_round",
        "open_round", "quarantine_reserved_board", "release_stale_reservations", "reserve_circuit_board"]);
      for (const row of rows) {
        assert.equal(row.everyone, false, `${row.proname}: not PUBLIC`);
        assert.equal(row.owner, "arcade_round_owner");
        assert.ok(row.proconfig.includes("search_path=pg_catalog, pg_temp"), row.proname);
        assert.equal(row.prosecdef, row.app, `${row.proname}: definer rights only on runtime entry points`);
      }
    });

    await t.test("import: shape and lengths are checked; a file imports once; only registered, unretired keys; duplicates are skipped", async () => {
      await resetPool();
      const ok = await importBoards("legend", 5);
      assert.deepEqual(ok, { inserted: 5, duplicates: 0 });
      const usedBatch = `b-${batches}`;
      const imp = (batch) => codeOf(asOwner("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify(batch)]));
      const good = fakeRecord("master");
      assert.equal(await imp({ batchId: usedBatch, keyId: "p1", records: [fakeRecord("master")] }), "bad_request", "a batch id already used");
      assert.equal(await imp({ batchId: "x-1", keyId: "p7", records: [good] }), "bad_request", "an unknown key");
      assert.equal(await imp({ batchId: "x-2", keyId: "p1", records: [] }), "bad_request");
      assert.equal(await imp({ batchId: "x-3", keyId: "p1", records: Array.from({ length: 501 }, () => fakeRecord("master")) }), "bad_request");
      assert.equal(await imp({ batchId: "X-4", keyId: "p1", records: [good] }), "bad_request", "batch id pattern");
      assert.equal(await imp({ batchId: "x-5", keyId: "p1", records: [{ ...good, level: "expert" }] }), "bad_request");
      assert.equal(await imp({ batchId: "x-6", keyId: "p1", records: [{ ...good, iv: randomBytes(11).toString("base64") }] }), "bad_request");
      assert.equal(await imp({ batchId: "x-7", keyId: "p1", records: [{ ...good, dedupTag: "not base64!" }] }), "bad_request");
      assert.equal(await imp({ batchId: "x-8", keyId: "p1", records: [{ ...good, ct: randomBytes(100).toString("base64") }] }), "bad_request");
      assert.equal(await imp({ batchId: "x-9", keyId: "p1", records: [{ ...good, board: { size: 6 } }] }), "bad_request", "an extra field");
      assert.equal(await imp({ batchId: "x-10", keyId: "p1", records: [{ level: "master", iv: good.iv, ct: good.ct }] }), "bad_request");
      // Same key and tag twice (inside one file and across files): stored once.
      const dup = await asOwner("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify({ batchId: "d-1", keyId: "p1", records: [good, good] })]);
      assert.deepEqual(dup.rows[0], { inserted: 1, duplicates: 1 });
      const again = await asOwner("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify({ batchId: "d-2", keyId: "p1", records: [good] })]);
      assert.deepEqual(again.rows[0], { inserted: 0, duplicates: 1 });
      // A pending key accepts imports; a retired key does not.
      await asOwner("SELECT arcade_round.register_pool_key('p2')");
      assert.equal(await imp({ batchId: "p-1", keyId: "p2", records: [fakeRecord("master")] }), null);
      await asOwner("SELECT arcade_round.retire_pool_key('p2', 'rotated')");
      assert.equal(await imp({ batchId: "p-2", keyId: "p2", records: [fakeRecord("master")] }), "bad_request");
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.circuit_boards")).rows[0].c, 7, "refused files stored nothing");
    });

    await t.test("one round, one board: retry-safe reservation, single use, quarantine of one's own board only", async () => {
      await resetPool();
      await importBoards("master", 3);
      await importBoards("legend", 3);
      const app = await appClient();
      const [who, round] = [owner(), randomUUID()];
      const first = await reserve(app, who, round, "master");
      const again = await reserve(app, who, round, "master");
      assert.equal(again.board_id, first.board_id, "the same round asking again gets the same board");
      assert.equal(first.ct.length, 300);
      assert.equal(await codeOf(reserve(app, who, randomUUID(), "master")), "too_many_rounds");
      assert.equal(await codeOf(reserve(app, who, randomUUID(), "legend")), "too_many_rounds", "the limit spans both levels");
      // Quarantine: only this owner's unopened reservation for this round.
      assert.equal(await codeOf(app.query(QUARANTINE, [owner(), round, "master", first.board_id, "decrypt"])), "round_not_found");
      assert.equal(await codeOf(app.query(QUARANTINE, [who, randomUUID(), "master", first.board_id, "decrypt"])), "round_not_found");
      assert.equal(await codeOf(app.query(QUARANTINE, [who, round, "master", first.board_id, "lies"])), "bad_request");
      await app.query(QUARANTINE, [who, round, "master", first.board_id, "decrypt"]);
      const second = await reserve(app, who, round, "master");
      assert.notEqual(second.board_id, first.board_id, "after quarantine the same round gets another board");
      // Opening: only on exactly this reservation.
      assert.equal(await codeOf(openOn(app, owner(), round, "master", second.board_id)), "round_not_found");
      assert.equal(await codeOf(openOn(app, who, round, "legend", second.board_id)), "round_not_found");
      assert.equal(await codeOf(openOn(app, who, round, "master", first.board_id)), "round_not_found", "a quarantined board");
      await openOn(app, who, round, "master", second.board_id);
      const row = (await admin.query("SELECT board_id, game, level FROM arcade_round.rounds WHERE round_id = $1", [round])).rows[0];
      assert.deepEqual(row, { board_id: second.board_id, game: "circuit-rush", level: "master" });
      assert.equal(await codeOf(openOn(app, who, randomUUID(), "master", second.board_id)), "round_not_found", "a used board cannot open another round");
      assert.ok((await admin.query("SELECT opened_at FROM arcade_round.circuit_boards WHERE board_id = $1", [second.board_id])).rows[0].opened_at);
      // A finished reservation frees the owner for the next one.
      assert.ok((await reserve(app, who, randomUUID(), "legend")).board_id);
      // The operator reviews the quarantined record.
      await asOwner("SELECT arcade_round.review_quarantine($1, 'restore')", [first.board_id]);
      assert.equal((await admin.query("SELECT quarantined_at FROM arcade_round.circuit_boards WHERE board_id = $1", [first.board_id])).rows[0].quarantined_at, null);
      // A used board is never deleted with its round.
      assert.equal(await codeOf(admin.query("DELETE FROM arcade_round.circuit_boards WHERE board_id = $1", [second.board_id])), "23503");
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 hour'");
      await app.query("SELECT * FROM arcade_round.cleanup_rounds(100)");
      assert.equal((await admin.query("SELECT reserved_round IS NOT NULL AS still FROM arcade_round.circuit_boards WHERE board_id = $1", [second.board_id])).rows[0].still, true,
        "the board stays marked after its round is deleted");
    });

    await t.test("concurrent reservations never hand out a board twice and never report a false empty pool", async () => {
      const sessions = await Promise.all(Array.from({ length: 60 }, appClient));
      for (let repeat = 0; repeat < 3; repeat += 1) {
        await resetPool();
        await importBoards("master", 50);
        const fifty = await Promise.allSettled(sessions.slice(0, 50).map((client) => reserve(client, owner(), randomUUID(), "master")));
        assert.deepEqual(tally(fifty), { ok: 50 }, "50 owners, 50 boards");
        assert.equal(new Set(fifty.map((r) => r.value.board_id)).size, 50);
        await resetPool();
        await importBoards("master", 50);
        const sixty = await Promise.allSettled(sessions.map((client) => reserve(client, owner(), randomUUID(), "master")));
        assert.deepEqual(tally(sixty), { ok: 50, pool_exhausted: 10 }, "60 owners, 50 boards");
        assert.equal(new Set(sixty.filter((r) => r.status === "fulfilled").map((r) => r.value.board_id)).size, 50);
      }
      // A competitor that rolls back leaves its board to the next caller, who never sees 'exhausted'.
      await resetPool();
      await importBoards("master", 1);
      const [holder, waiter] = [sessions[0], sessions[1]];
      await holder.query("BEGIN");
      await reserve(holder, owner(), randomUUID(), "master");
      const waiting = reserve(waiter, owner(), randomUUID(), "master");
      await new Promise((resolve) => setTimeout(resolve, 200));
      await holder.query("ROLLBACK");
      assert.ok((await waiting).board_id, "the waiter gets the board");
      // A lock held past the timeout is 'busy', never 'exhausted'.
      await importBoards("master", 5);
      const gate = await connect();
      await gate.query("BEGIN");
      await gate.query("SELECT pg_advisory_xact_lock(hashtextextended('arcade_round.pool:master', 0))");
      assert.equal(await codeOf(reserve(sessions[2], owner(), randomUUID(), "master")), "pool_busy");
      await gate.query("ROLLBACK");
    });

    await t.test("one owner asking for Master and Legend at the same instant holds one reservation at most", async () => {
      await resetPool();
      await importBoards("master", 120);
      await importBoards("legend", 120);
      const [a, b] = [await appClient(), await appClient()];
      for (let i = 0; i < 100; i += 1) {
        const who = owner();
        const results = await Promise.allSettled([reserve(a, who, randomUUID(), "master"), reserve(b, who, randomUUID(), "legend")]);
        assert.deepEqual(tally(results), { ok: 1, too_many_rounds: 1 }, `pair ${i}`);
      }
      assert.equal((await admin.query("SELECT max(c)::int AS m FROM (SELECT count(*) AS c FROM arcade_round.circuit_boards WHERE reserved_round IS NOT NULL GROUP BY reserved_owner) x")).rows[0].m, 1);
    });

    await t.test("each pool ceiling holds at its boundary with twenty owners at once", async () => {
      const sessions = await Promise.all(Array.from({ length: 20 }, appClient));
      const burst = () => Promise.allSettled(sessions.map((client) => reserve(client, owner(), randomUUID(), "master")));
      // Per minute: one place left.
      await resetPool();
      await importBoards("master", 100);
      await setLimits({ pool_per_minute_max: 5 });
      for (let i = 0; i < 4; i += 1) await reserve(sessions[0], owner(), randomUUID(), "master");
      assert.deepEqual(tally(await burst()), { ok: 1, pool_busy: 19 });
      // Outstanding (unopened) reservations: one place left.
      await resetPool();
      await importBoards("master", 100);
      await setLimits({ pool_outstanding_max: 3 });
      for (let i = 0; i < 2; i += 1) await reserve(sessions[0], owner(), randomUUID(), "master");
      assert.deepEqual(tally(await burst()), { ok: 1, pool_busy: 19 });
      // Per day: one place left; the refused callers keep no reservation and the counter equals the successes.
      await resetPool();
      await importBoards("master", 100);
      await setLimits({ pool_per_day_max: 3 });
      for (let i = 0; i < 2; i += 1) await reserve(sessions[0], owner(), randomUUID(), "master");
      assert.deepEqual(tally(await burst()), { ok: 1, pool_day_limit: 19 });
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.circuit_boards WHERE reserved_round IS NOT NULL")).rows[0].c, 3);
      const day = (await admin.query("SELECT value::int FROM arcade_round.usage WHERE name LIKE 'pool:master:%'")).rows;
      assert.deepEqual(day, [{ value: 3 }]);
    });

    await t.test("stale reservations return to the pool; opened, quarantined, retired and young ones never do", async () => {
      await resetPool();
      await importBoards("master", 6);
      const app = await appClient();
      const make = async () => { const who = owner(); const round = randomUUID(); const r = await reserve(app, who, round, "master"); return { who, round, board: r.board_id }; };
      const [stale, young, opened, quarantined] = [await make(), await make(), await make(), await make()];
      await openOn(app, opened.who, opened.round, "master", opened.board);
      await app.query(QUARANTINE, [quarantined.who, quarantined.round, "master", quarantined.board, "rules"]);
      await admin.query("UPDATE arcade_round.circuit_boards SET reserved_at = now() - interval '11 minutes' WHERE board_id = ANY($1::uuid[])", [[stale.board, opened.board]]);
      assert.equal((await app.query("SELECT arcade_round.release_stale_reservations(100) AS n")).rows[0].n, 1);
      const state = async (id) => (await admin.query("SELECT reserved_round, opened_at, quarantined_at FROM arcade_round.circuit_boards WHERE board_id = $1", [id])).rows[0];
      assert.equal((await state(stale.board)).reserved_round, null, "released");
      assert.equal((await state(young.board)).reserved_round, young.round, "too young");
      assert.ok((await state(opened.board)).opened_at, "opened boards are never released");
      assert.ok((await state(quarantined.board)).quarantined_at);
      assert.equal(await codeOf(openOn(app, stale.who, stale.round, "master", stale.board)), "round_not_found", "a released reservation cannot be opened");
      assert.equal(await codeOf(app.query("SELECT arcade_round.release_stale_reservations(0)")), "bad_request");
    });

    await t.test("release racing an open, in both orders: a board is never both released and in a round", async () => {
      const [opener, releaser, gate] = [await appClient(), await appClient(), await connect()];
      for (const order of ["open first", "release first"]) {
        await resetPool();
        await importBoards("master", 1);
        const who = owner();
        const round = randomUUID();
        const { board_id: board } = await reserve(opener, who, round, "master");
        await admin.query("UPDATE arcade_round.circuit_boards SET reserved_at = now() - interval '11 minutes'");
        await gate.query("BEGIN");
        await gate.query("SELECT pg_advisory_xact_lock(hashtextextended('arcade_round.pool:master', 0))");
        const waitFor = async (count) => { for (let i = 0; i < 300; i += 1) { const { rows } = await admin.query("SELECT count(*)::int AS c FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"); if (rows[0].c >= count) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail("callers did not queue"); };
        const first = order === "open first" ? openOn(opener, who, round, "master", board) : releaser.query("SELECT arcade_round.release_stale_reservations(10) AS n");
        await waitFor(1);
        const second = order === "open first" ? releaser.query("SELECT arcade_round.release_stale_reservations(10) AS n") : openOn(opener, who, round, "master", board);
        await waitFor(2);
        await gate.query("COMMIT");
        const results = await Promise.allSettled([first, second]);
        const opened = (await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds WHERE board_id = $1", [board])).rows[0].c;
        const released = (await admin.query("SELECT reserved_round IS NULL AS r FROM arcade_round.circuit_boards WHERE board_id = $1", [board])).rows[0].r;
        assert.ok(!(opened && released), `${order}: released and in a round`);
        assert.ok(opened || released, `${order}: one of them won`);
        if (!opened) assert.equal(results.find((r) => r.status === "rejected").reason.message, "round_not_found");
      }
    });

    await t.test("keys: only active keys the caller can use; retiring a key retires its unused boards, reserved ones included", async () => {
      await resetPool();
      await asOwner("SELECT arcade_round.register_pool_key('p2')");
      await importBoards("master", 2, "p1");
      await importBoards("master", 2, "p2");
      const app = await appClient();
      assert.equal(await codeOf(reserve(app, owner(), randomUUID(), "master", ["p2"])), "pool_key_unavailable", "p2 is still pending");
      await asOwner("SELECT arcade_round.activate_pool_key('p2')");
      for (let i = 0; i < 2; i += 1) assert.equal((await reserve(app, owner(), randomUUID(), "master", ["p2"])).key_id, "p2");
      assert.equal(await codeOf(reserve(app, owner(), randomUUID(), "master", ["p2"])), "pool_key_unavailable", "only p1 boards remain");
      const [who, round] = [owner(), randomUUID()];
      const reserved = await reserve(app, who, round, "master", ["p1"]);
      const [usedOwner, usedRound] = [owner(), randomUUID()];
      const used = await reserve(app, usedOwner, usedRound, "master", ["p1"]);
      await openOn(app, usedOwner, usedRound, "master", used.board_id);
      // The key is lost: its unused boards (the reserved one too) are retired; the open round keeps going.
      const retired = (await asOwner("SELECT arcade_round.retire_pool_key('p1', 'lost') AS n")).rows[0].n;
      assert.equal(retired, 1, "the reserved, unopened p1 board");
      assert.equal(await codeOf(openOn(app, who, round, "master", reserved.board_id)), "round_not_found", "it can no longer be opened");
      assert.ok((await app.query("SELECT * FROM arcade_round.load_round($1, $2::uuid)", [usedOwner, usedRound])).rows[0], "the opened round is unaffected");
      assert.equal(await codeOf(asOwner("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify({ batchId: "late", keyId: "p1", records: [fakeRecord("master")] })])), "bad_request");
      assert.equal(await codeOf(asOwner("SELECT arcade_round.activate_pool_key('p1')")), "bad_request", "a retired key never comes back");
      const status = (await asOwner("SELECT * FROM arcade_round.pool_status()")).rows;
      assert.deepEqual(status.map((row) => [row.key_id, row.key_status, Number(row.opened), Number(row.retired)]), [["p1", "retired", 1, 1], ["p2", "active", 0, 0]]);
    });

    await t.test("daily limits count by the Riyadh day, whatever the session's time zone; old counters are pruned by the operator only", async () => {
      for (const zone of ["UTC", "America/New_York", "Asia/Tokyo"]) {
        await admin.query(`SET TIME ZONE '${zone}'`);
        await admin.query("SET ROLE arcade_round_owner");
        const { rows } = await admin.query(`SELECT arcade_round.pool_day('2026-12-14 20:59:59+00')::text AS before, arcade_round.pool_day('2026-12-14 21:00:00+00')::text AS after`);
        await admin.query("RESET ROLE");
        assert.deepEqual(rows[0], { before: "2026-12-14", after: "2026-12-15" }, zone);
      }
      await admin.query("SET TIME ZONE 'UTC'");
      await admin.query("DELETE FROM arcade_round.usage WHERE name LIKE 'pool:%'");
      await admin.query("INSERT INTO arcade_round.usage VALUES ('pool:master:2026-12-01', 4), ('pool:legend:2026-12-02', 2), ('pool:legend:2026-12-20', 1) ON CONFLICT DO NOTHING");
      const app = await appClient();
      await app.query("SELECT * FROM arcade_round.cleanup_rounds(100)");
      await app.query("SELECT arcade_round.release_stale_reservations(100)");
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.usage WHERE name LIKE 'pool:%:2026-12-%'")).rows[0].c, 3, "maintenance never removes day counters");
      assert.equal((await asOwner("SELECT arcade_round.prune_usage('2026-12-10') AS n")).rows[0].n, 2);
      assert.deepEqual((await admin.query("SELECT name FROM arcade_round.usage WHERE name LIKE 'pool:%:2026-12-%'")).rows, [{ name: "pool:legend:2026-12-20" }]);
      assert.ok((await admin.query("SELECT 1 FROM arcade_round.usage WHERE name = 'stored_rounds'")).rows.length, "the round counter is never pruned");
    });

    await t.test("lock order: cleanup races each pool path without a cycle, and cleanup takes no advisory lock", async () => {
      const [poolCaller, cleaner, gate] = [await appClient(), await appClient(), await connect()];
      const gatePid = (await gate.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const cleanerPid = (await cleaner.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const blockedOf = async () => (await admin.query("SELECT pid, pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE wait_event_type = 'Lock'")).rows;
      const settle = async () => { for (let i = 0; i < 50; i += 1) { await new Promise((r) => setTimeout(r, 10)); } };
      const chainsEndAtGate = async (label) => {
        const blocked = await blockedOf();
        const map = new Map(blocked.map((row) => [row.pid, row.blockers]));
        for (const row of blocked) {
          const seen = new Set(); let pid = row.pid;
          while (map.has(pid)) { assert.ok(!seen.has(pid), `${label}: cycle`); seen.add(pid); [pid] = map.get(pid); }
          assert.equal(pid, gatePid, `${label}: every wait ends at the gate`);
        }
        const advisory = (await admin.query("SELECT count(*)::int AS c FROM pg_locks WHERE pid = $1 AND locktype = 'advisory'", [cleanerPid])).rows[0].c;
        assert.equal(advisory, 0, `${label}: cleanup holds no advisory lock`);
      };
      const paths = {
        reserve: async () => { const who = owner(); return () => reserve(poolCaller, who, randomUUID(), "master"); },
        open: async () => { const who = owner(); const round = randomUUID(); const r = await reserve(poolCaller, who, round, "master"); return () => openOn(poolCaller, who, round, "master", r.board_id); },
        quarantine: async () => { const who = owner(); const round = randomUUID(); const r = await reserve(poolCaller, who, round, "master"); return () => poolCaller.query(QUARANTINE, [who, round, "master", r.board_id, "format"]); },
        retire: async () => { await asOwner("SELECT arcade_round.register_pool_key('p5')"); await importBoards("master", 2, "p5"); return () => asOwner("SELECT arcade_round.retire_pool_key('p5', 'rotated')"); },
      };
      for (const [name, prepare] of Object.entries(paths)) {
        for (const order of ["pool path first", "cleanup first"]) {
          await resetPool();
          await importBoards("master", 10);
          // Expired rounds for cleanup to delete.
          for (let i = 0; i < 3; i += 1) { const w = owner(); const r = randomUUID(); const b = await reserve(poolCaller, w, r, "master"); await openOn(poolCaller, w, r, "master", b.board_id); }
          await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 hour'");
          const call = await prepare();
          // The gate holds the counter row that cleanup, open and reserve all need last.
          await gate.query("BEGIN");
          await gate.query("SELECT 1 FROM arcade_round.usage WHERE name = 'stored_rounds' FOR UPDATE");
          await gate.query("INSERT INTO arcade_round.usage VALUES ('pool:master:' || arcade_round.pool_day(now())::text, 0) ON CONFLICT (name) DO NOTHING");
          await gate.query("SELECT 1 FROM arcade_round.usage WHERE name LIKE 'pool:master:%' FOR UPDATE");
          const cleanup = () => cleaner.query("SELECT * FROM arcade_round.cleanup_rounds(100)");
          const first = order === "pool path first" ? call() : cleanup();
          await settle();
          const second = order === "pool path first" ? cleanup() : call();
          await settle();
          await chainsEndAtGate(`${name}, ${order}`);
          await gate.query("COMMIT");
          const results = await Promise.allSettled([first, second]);
          for (const result of results) assert.equal(result.status, "fulfilled", `${name}, ${order}: ${result.reason?.message}`);
        }
      }
    });

    await t.test("stress (a smoke test, not a proof): forty connections mixing every path for 20 seconds — no deadlock, every invariant holds", async () => {
      await resetPool();
      await setLimits({ owner_unopened_reservations_max: 1, reservation_stale_seconds: 0 });
      await importBoards("master", 400);
      await importBoards("legend", 400);
      const sessions = await Promise.all(Array.from({ length: 40 }, appClient));
      const owners = Array.from({ length: 25 }, owner);
      const failures = {};
      const deadline = Date.now() + 20_000;
      const pick = (list) => list[Math.floor(Math.random() * list.length)];
      const worker = async (client) => {
        while (Date.now() < deadline) {
          const who = pick(owners);
          const level = pick(["master", "legend"]);
          const round = randomUUID();
          const roll = Math.random();
          let promise;
          if (roll < 0.45) promise = reserve(client, who, round, level).then((r) => (Math.random() < 0.7 ? openOn(client, who, round, level, r.board_id) : Math.random() < 0.5 ? client.query(QUARANTINE, [who, round, level, r.board_id, "rules"]) : null));
          else if (roll < 0.6) promise = client.query("SELECT * FROM arcade_round.cleanup_rounds(20)");
          else if (roll < 0.75) promise = client.query("SELECT arcade_round.release_stale_reservations(20)");
          else if (roll < 0.9) promise = client.query("SELECT arcade_round.open_round($1, $2::uuid, 'robo-pairs', 'trainee', 1::smallint, $3::bytea, $4::bytea, '{}'::text[])", [who, round, randomBytes(64), randomBytes(32)]);
          else promise = client.query("UPDATE arcade_round.rounds SET expires_at = expires_at").catch(() => null);
          await promise.catch((error) => { const code = error.code === "P0001" ? error.message : error.code; failures[code] = (failures[code] || 0) + 1; });
        }
      };
      await Promise.all(sessions.map(worker));
      assert.equal(failures["40P01"] ?? 0, 0, `no deadlock (${JSON.stringify(failures)})`);
      for (const code of Object.keys(failures)) assert.ok(["too_many_rounds", "round_not_found", "pool_exhausted", "pool_busy", "storage_busy", "42501"].includes(code), `unexpected ${code}`);
      const check = async (sql, label) => assert.equal((await admin.query(sql)).rows[0].c, 0, label);
      await check("SELECT count(*)::int AS c FROM (SELECT board_id FROM arcade_round.rounds WHERE board_id IS NOT NULL GROUP BY board_id HAVING count(*) > 1) x", "no board in two rounds");
      await check("SELECT count(*)::int AS c FROM arcade_round.rounds r JOIN arcade_round.circuit_boards b USING (board_id) WHERE b.opened_at IS NULL OR b.reserved_round <> r.round_id", "every round's board is marked for it");
      await check("SELECT count(*)::int AS c FROM (SELECT reserved_owner FROM arcade_round.circuit_boards WHERE reserved_round IS NOT NULL AND opened_at IS NULL AND retired_at IS NULL GROUP BY reserved_owner HAVING count(*) > 1) x", "at most one unopened reservation per owner");
      const report = (await asOwner("SELECT counter::int, actual::int FROM arcade_round.usage_report()")).rows[0];
      assert.equal(report.counter, report.actual, "the stored-rounds counter is exact");
      await Promise.all(sessions.map((client) => client.end()));
    });
  } finally {
    await Promise.all(clients.map((client) => client.end().catch(() => {})));
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
