const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client } = require("../backend/node_modules/pg");

// Competitive round storage (migration 018) in a disposable local PostgreSQL cluster.
// Never reads .env or DATABASE_URL; never connects anywhere but 127.0.0.1 on a free port.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const migration = readSql("migrations/018_arcade_round_storage.sql");

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const codeOf = (promise) => promise.then(() => null, (error) => (error.code === "P0001" ? error.message : `${error.code}`));
const owner = (letter) => letter.repeat(64);
const state = (size = 64) => randomBytes(size);
const hash = () => randomBytes(32);
const actions = (from, count, extra = {}) => JSON.stringify(Array.from({ length: count }, (_, i) => ({ n: from + i, type: "tick", ...extra })));

const OPEN = "SELECT arcade_round.open_round($1, $2::uuid, $3, $4, $5::smallint, $6::bytea, $7::bytea, $8::text[]) AS expires";
const LOAD = "SELECT * FROM arcade_round.load_round($1, $2::uuid)";
const COMMIT = "SELECT arcade_round.commit_batch($1, $2::uuid, $3::integer, $4::bytea, $5::bytea, $6::jsonb, $7::text[], $8::boolean, $9::jsonb) AS n";
const open = (client, who, id = randomUUID(), game = "robo-pairs", level = "trainee", reveals = []) =>
  client.query(OPEN, [who, id, game, level, 1, state(), hash(), reveals]).then(() => id);
const commit = (client, who, id, expected, count = 1, { done = false, result = null, reveals = [], body } = {}) =>
  client.query(COMMIT, [who, id, expected, state(), hash(), body ?? actions(expected + 1, count), reveals, done, result ? JSON.stringify(result) : null]);

test("Competitive round storage: ownership, order, limits, counters and privileges inside PostgreSQL", { timeout: 300_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-rounds-test-"));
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
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=120`, "-w", "start"]);
    const admin = await connect();
    await admin.query("CREATE ROLE robotactic_app NOLOGIN NOINHERIT");
    // An existing database: Face Lab's role, 013 and 017 are already applied.
    await admin.query(readSql("createArcadeFaceLabOwner.sql"));
    await admin.query(`BEGIN; ${readSql("migrations/013_arcade_face_lab.sql")} COMMIT;`);
    await admin.query(`BEGIN; ${readSql("migrations/017_arcade_facelab_five_levels.sql")} COMMIT;`);

    const asOwner = async (sql, values) => {
      await admin.query("SET ROLE arcade_round_owner");
      try { return await admin.query(sql, values); } finally { await admin.query("RESET ROLE"); }
    };
    const setLimit = (name, value) => asOwner("SELECT arcade_round.set_limit($1, $2::bigint)", [name, value]);
    const configure = async (overrides = {}) => {
      const values = { owner_live_rounds_max: 5, round_lifetime_seconds: 7200, stored_rounds_max: 100000,
        retention_seconds: 86400, batch_actions_max: 200, batch_bytes_max: 32768, ...overrides };
      for (const [name, value] of Object.entries(values)) await setLimit(name, value);
    };
    const reset = async () => {
      await admin.query("TRUNCATE arcade_round.rounds CASCADE");
      await admin.query("DELETE FROM arcade_round.usage; INSERT INTO arcade_round.usage VALUES ('stored_rounds', 0)");
    };

    await t.test("018 needs the owner role and schema; it applies beside Face Lab and changes nothing of it", async () => {
      await admin.query("BEGIN");
      await assert.rejects(admin.query(migration), /createArcadeRoundOwner\.sql/);
      await admin.query("ROLLBACK");
      await admin.query(readSql("createArcadeRoundOwner.sql"));
      await assert.rejects(admin.query(readSql("createArcadeRoundOwner.sql")), /already exists/);
      await admin.query("ROLLBACK"); // the script's own BEGIN was left open by its failure
      const role = (await admin.query("SELECT rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit FROM pg_roles WHERE rolname = 'arcade_round_owner'")).rows[0];
      assert.deepEqual(role, { rolcanlogin: false, rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolinherit: false });
      const before = (await admin.query("SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'arcade'")).rows[0].n;
      await admin.query(`BEGIN; ${migration} COMMIT;`);
      const after = (await admin.query("SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'arcade'")).rows[0].n;
      assert.equal(after, before, "Face Lab's functions are untouched");
      assert.equal((await admin.query("SELECT arcade.facelab_option_counts('legend') AS c")).rows[0].c.length, 5);
      // In a database without the schema, the guard stops the migration.
      await admin.query("CREATE DATABASE guard_check");
      const elsewhere = await connect("guard_check");
      await assert.rejects(elsewhere.query(`BEGIN; ${migration} COMMIT;`), /createArcadeRoundOwner\.sql/);
      await elsewhere.query("ROLLBACK");
    });

    await t.test("no operating value is seeded: every function fails closed until an operator sets it", async () => {
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM arcade_round.limits")).rows[0].n, 0);
      assert.deepEqual((await admin.query("SELECT name, value::int FROM arcade_round.usage")).rows, [{ name: "stored_rounds", value: 0 }]);
      for (const literal of [/\b7200\b/, /2 hours/, /\b86400\b/, /24 hours/, /owner_live_rounds_max'\s*,\s*5/, /INSERT INTO arcade_round\.limits\b(?![^;]*p_name)/]) {
        assert.doesNotMatch(migration.replace(/--.*$/gm, ""), literal, `the migration seeds no operating value (${literal})`);
      }
      const app = await appClient();
      assert.equal(await codeOf(open(app, owner("a"))), "not_configured");
      assert.equal(await codeOf(app.query("SELECT * FROM arcade_round.cleanup_rounds(10)")), "not_configured");
      // Each missing value alone is enough to refuse.
      await configure();
      for (const name of ["owner_live_rounds_max", "round_lifetime_seconds", "stored_rounds_max"]) {
        await setLimit(name, null);
        assert.equal(await codeOf(open(app, owner("a"))), "not_configured", name);
        await configure();
      }
      const id = await open(app, owner("a"));
      for (const name of ["batch_actions_max", "batch_bytes_max"]) {
        await setLimit(name, null);
        assert.equal(await codeOf(commit(app, owner("a"), id, 0)), "not_configured", name);
        await configure();
      }
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM arcade_round.rounds")).rows[0].n, 1, "refused calls stored nothing");
      await reset();
    });

    await t.test("the runtime role can execute four functions and reach no table", async () => {
      const app = await appClient();
      for (const table of ["rounds", "batches", "reveals", "limits", "usage"]) {
        for (const sql of [`SELECT 1 FROM arcade_round.${table}`, `DELETE FROM arcade_round.${table}`, `TRUNCATE arcade_round.${table} CASCADE`]) {
          assert.equal(await codeOf(app.query(sql)), "42501", sql);
        }
      }
      assert.equal(await codeOf(app.query("INSERT INTO arcade_round.limits VALUES ('stored_rounds_max', 9)")), "42501");
      assert.equal(await codeOf(app.query("UPDATE arcade_round.usage SET value = 0")), "42501");
      assert.equal(await codeOf(app.query("UPDATE arcade_round.rounds SET n = 0")), "42501");
      for (const sql of ["SELECT arcade_round.set_limit('stored_rounds_max', 9)", "SELECT arcade_round.recount_usage()",
        "SELECT * FROM arcade_round.usage_report()", "SELECT arcade_round.require_limit('stored_rounds_max')",
        "SELECT arcade_round.fail('x')", "SELECT arcade_round.reveals_ok(ARRAY[]::text[])"]) {
        assert.equal(await codeOf(app.query(sql)), "42501", sql);
      }
      // Effective privileges, asked of the server: the runtime role has exactly four functions; PUBLIC has none.
      const { rows } = await admin.query(`SELECT p.proname, p.prosecdef, p.proconfig,
          has_function_privilege('robotactic_app', p.oid, 'EXECUTE') AS app, has_function_privilege('public', p.oid, 'EXECUTE') AS everyone,
          pg_get_userbyid(p.proowner) AS owner
        FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'arcade_round' ORDER BY p.proname`);
      assert.deepEqual(rows.filter((row) => row.app).map((row) => row.proname), ["cleanup_rounds", "commit_batch", "load_round", "open_round"]);
      for (const row of rows) {
        assert.equal(row.everyone, false, `${row.proname} is not open to PUBLIC`);
        assert.equal(row.owner, "arcade_round_owner");
        assert.ok(row.proconfig.includes("search_path=pg_catalog, pg_temp"), `${row.proname} has a fixed search_path`);
        assert.equal(row.prosecdef, row.app, `${row.proname}: definer rights only on the runtime entry points`);
      }
      assert.equal((await admin.query("SELECT pg_has_role('robotactic_app', 'arcade_round_owner', 'MEMBER') AS member")).rows[0].member, false);
    });

    await t.test("a round belongs to its owner and only moves forward", async () => {
      await configure();
      const app = await appClient();
      const id = await open(app, owner("a"), randomUUID(), "robo-snake", "legend", ["orbSeeds:0", "orbSeeds:1", "orbSeeds:2"]);
      const loaded = (await app.query(LOAD, [owner("a"), id])).rows[0];
      assert.deepEqual([loaded.game, loaded.level, loaded.n, loaded.key_version, loaded.done, loaded.result], ["robo-snake", "legend", 0, 1, false, null]);
      assert.equal(loaded.state_enc.length, 64);
      // Another owner, an unknown round, a malformed id.
      assert.equal(await codeOf(app.query(LOAD, [owner("b"), id])), "round_not_found");
      assert.equal(await codeOf(commit(app, owner("b"), id, 0)), "round_not_found");
      assert.equal(await codeOf(app.query(LOAD, [owner("a"), randomUUID()])), "round_not_found");
      assert.equal(await codeOf(app.query(LOAD, [owner("a"), "00000000-0000-0000-0000-000000000000"])), "bad_request");
      assert.equal(await codeOf(app.query(LOAD, ["A".repeat(64), id])), "bad_request");
      assert.equal(await codeOf(open(app, owner("c"), id)), "bad_request", "a round id cannot be taken twice, by anyone");
      // Forward only.
      assert.equal((await commit(app, owner("a"), id, 0, 3, { reveals: ["orbSeeds:3"] })).rows[0].n, 3);
      assert.equal(await codeOf(commit(app, owner("a"), id, 0, 3)), "out_of_order", "a replayed batch");
      assert.equal(await codeOf(commit(app, owner("a"), id, 2, 1)), "out_of_order", "an earlier step");
      assert.equal(await codeOf(commit(app, owner("a"), id, 5, 1)), "out_of_order", "a gap");
      assert.equal((await commit(app, owner("a"), id, 3, 2, { done: true, result: { stars: 3, score: 2150 } })).rows[0].n, 5);
      assert.equal(await codeOf(commit(app, owner("a"), id, 5, 1)), "round_complete");
      const ended = (await app.query(LOAD, [owner("a"), id])).rows[0];
      assert.deepEqual([ended.n, ended.done, ended.result], [5, true, { stars: 3, score: 2150 }]);
      // The log: batches in order, reveal names only.
      assert.deepEqual((await admin.query("SELECT first_n, last_n, jsonb_array_length(actions) AS count FROM arcade_round.batches WHERE round_id = $1 ORDER BY first_n", [id])).rows,
        [{ first_n: 1, last_n: 3, count: 3 }, { first_n: 4, last_n: 5, count: 2 }]);
      assert.deepEqual((await admin.query("SELECT after_n, items FROM arcade_round.reveals WHERE round_id = $1 ORDER BY after_n", [id])).rows,
        [{ after_n: 0, items: ["orbSeeds:0", "orbSeeds:1", "orbSeeds:2"] }, { after_n: 3, items: ["orbSeeds:3"] }]);
      // Expiry.
      const short = await open(app, owner("a"));
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 second' WHERE round_id = $1", [short]);
      assert.equal(await codeOf(app.query(LOAD, [owner("a"), short])), "round_expired");
      assert.equal(await codeOf(commit(app, owner("a"), short, 0)), "round_expired");
      await reset();
    });

    await t.test("every input bound is refused by the functions themselves", async () => {
      await configure();
      const app = await appClient();
      const who = owner("d");
      const id = await open(app, who);
      const bad = (sql, values) => codeOf(app.query(sql, values));
      const openWith = (changes) => { const v = [who, randomUUID(), "robo-pairs", "trainee", 1, state(), hash(), []]; changes(v); return bad(OPEN, v); };
      assert.equal(await openWith((v) => { v[0] = "d".repeat(63); }), "bad_request");
      assert.equal(await openWith((v) => { v[2] = "hidden-protocol"; }), "bad_request");
      assert.equal(await openWith((v) => { v[3] = "grandmaster"; }), "bad_request");
      assert.equal(await openWith((v) => { v[4] = 0; }), "bad_request");
      assert.equal(await openWith((v) => { v[5] = state(28); }), "bad_request");
      assert.equal(await openWith((v) => { v[5] = state(16385); }), "bad_request");
      assert.equal(await openWith((v) => { v[6] = randomBytes(31); }), "bad_request");
      assert.equal(await openWith((v) => { v[7] = Array.from({ length: 33 }, (_, i) => `orders:${i}`); }), "bad_request");
      assert.equal(await openWith((v) => { v[7] = ["orders:1", "orders:1"]; }), "bad_request");
      assert.equal(await openWith((v) => { v[7] = [`orbSeeds:${"1".repeat(24)}`]; }), "bad_request");
      for (const item of ["answer:1", "orders:-1", "orders:", "orders:1;DROP", "ORDERS:1", "orders:123456"]) {
        assert.equal(await openWith((v) => { v[7] = [item]; }), "bad_request", item);
      }
      assert.equal(await openWith((v) => { v[7] = Array.from({ length: 32 }, (_, i) => `orders:${i}`); }), null, "32 items are allowed");
      // Batches.
      assert.equal(await codeOf(commit(app, who, id, 0, 201)), "bad_request", "more actions than batch_actions_max");
      assert.equal(await codeOf(commit(app, who, id, 0, 0, { body: "[]" })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: "{}" })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 2, { body: JSON.stringify([{ n: 1, type: "tick" }, { n: 3, type: "tick" }]) })), "bad_request", "a gap inside the batch");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: JSON.stringify([{ n: 2, type: "tick" }]) })), "bad_request", "numbers must follow expected_n");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: JSON.stringify([{ n: "1", type: "tick" }]) })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: JSON.stringify([{ n: 1.5, type: "tick" }]) })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: JSON.stringify([{ n: 1 }]) })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: JSON.stringify([{ n: 1, type: "x".repeat(17) }]) })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { body: JSON.stringify([[1, "tick"]]) })), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, 0, 200, { body: actions(1, 200, { pad: "x".repeat(200) }) })), "bad_request", "more bytes than batch_bytes_max");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { done: true })), "bad_request", "done needs a result");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { result: { stars: 1 } })), "bad_request", "a result needs done");
      assert.equal(await codeOf(commit(app, who, id, 0, 1, { done: true, result: { pad: "x".repeat(2100) } })), "bad_request");
      assert.equal(await codeOf(app.query(COMMIT, [who, id, 0, state(), hash(), actions(1, 1), [], true, "[1]"])), "bad_request");
      assert.equal(await codeOf(commit(app, who, id, -1, 1)), "bad_request");
      assert.equal(await codeOf(app.query("SELECT * FROM arcade_round.cleanup_rounds(0)")), "bad_request");
      assert.equal(await codeOf(app.query("SELECT * FROM arcade_round.cleanup_rounds(1001)")), "bad_request");
      // Exactly at the bounds it works, and the outer bound of 500 holds whatever the operator sets.
      assert.equal((await commit(app, who, id, 0, 200)).rows[0].n, 200);
      await setLimit("batch_actions_max", 100000);
      await setLimit("batch_bytes_max", 10_000_000);
      assert.equal(await codeOf(commit(app, who, id, 200, 501)), "bad_request");
      assert.equal((await commit(app, who, id, 200, 500)).rows[0].n, 700);
      await admin.query("UPDATE arcade_round.rounds SET n = 19999 WHERE round_id = $1", [id]);
      assert.equal(await codeOf(commit(app, who, id, 19999, 2)), "bad_request", "20,000 actions per round");
      assert.equal(await codeOf(asOwner("SELECT arcade_round.set_limit('Bad Name', 1)")), "bad_request");
      assert.equal(await codeOf(asOwner("SELECT arcade_round.set_limit('stored_rounds_max', -1)")), "bad_request");
      await reset();
    });

    await t.test("two commits from the same step: exactly one is applied", async () => {
      await configure();
      const [one, two] = [await appClient(), await appClient()];
      for (let round = 0; round < 25; round += 1) {
        const id = await open(one, owner("e"));
        const results = await Promise.allSettled([commit(one, owner("e"), id, 0, 1), commit(two, owner("e"), id, 0, 1)]);
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(results.find((r) => r.status === "rejected").reason.message, "out_of_order");
        assert.equal((await admin.query("SELECT n FROM arcade_round.rounds WHERE round_id = $1", [id])).rows[0].n, 1);
        assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.batches WHERE round_id = $1", [id])).rows[0].c, 1);
      }
      await reset();
    });

    await t.test("twenty opens by one owner at once leave exactly the configured number of live rounds", async () => {
      await configure({ owner_live_rounds_max: 5 });
      const sessions = await Promise.all(Array.from({ length: 20 }, appClient));
      const results = await Promise.allSettled(sessions.map((client) => open(client, owner("f"))));
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 20, "every open succeeds; the oldest are ended");
      const live = (await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds WHERE owner_hash = $1 AND expires_at > now() AND NOT done", [owner("f")])).rows[0].c;
      assert.equal(live, 5);
      assert.deepEqual((await admin.query("SELECT counter::int, actual::int FROM arcade_round.usage_report()")).rows[0], { counter: 20, actual: 20 });
      // Another owner is not affected by this owner's cap.
      await open(sessions[0], owner("9"));
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds WHERE owner_hash = $1 AND expires_at > now()", [owner("f")])).rows[0].c, 5);
      await Promise.all(sessions.map((client) => client.end()));
      await reset();
    });

    await t.test("the global ceiling holds across different owners, and its three failures are told apart", async () => {
      const sessions = await Promise.all(Array.from({ length: 20 }, appClient));
      const owners = Array.from({ length: 20 }, (_, i) => randomBytes(32).toString("hex"));
      const outcomes = async () => (await Promise.allSettled(sessions.map((client, i) => open(client, owners[i]))))
        .map((r) => (r.status === "fulfilled" ? "ok" : r.reason.message));
      const tally = (list) => list.reduce((all, code) => ({ ...all, [code]: (all[code] || 0) + 1 }), {});

      // At ceiling − 1, twenty different owners: exactly one gets in.
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await reset();
        await configure({ stored_rounds_max: 4 });
        for (let i = 0; i < 3; i += 1) await open(sessions[0], randomBytes(32).toString("hex"));
        assert.deepEqual(tally(await outcomes()), { ok: 1, storage_full: 19 });
        assert.deepEqual((await admin.query("SELECT counter::int, actual::int FROM arcade_round.usage_report()")).rows[0], { counter: 4, actual: 4 });
      }
      // The ceiling is not set: 'not_configured', never 'storage_full', and nothing is stored.
      await reset();
      await configure();
      await setLimit("stored_rounds_max", null);
      assert.deepEqual(tally(await outcomes()), { not_configured: 20 });
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds")).rows[0].c, 0);
      // The counter row is missing: 'counter_missing', nothing stored; a recount restores service.
      await configure();
      await admin.query("DELETE FROM arcade_round.usage WHERE name = 'stored_rounds'");
      assert.deepEqual(tally(await outcomes()), { counter_missing: 20 });
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds")).rows[0].c, 0);
      assert.equal(Number((await asOwner("SELECT arcade_round.recount_usage() AS n")).rows[0].n), 0);
      assert.deepEqual(tally(await outcomes()), { ok: 20 });
      // A counter that is too high refuses early and shows in the report; a recount corrects it.
      await admin.query("UPDATE arcade_round.usage SET value = 100000 WHERE name = 'stored_rounds'");
      assert.equal(await codeOf(open(sessions[0], owners[0])), "storage_full");
      assert.deepEqual((await asOwner("SELECT counter::int, actual::int FROM arcade_round.usage_report()")).rows[0], { counter: 100000, actual: 20 });
      await asOwner("SELECT arcade_round.recount_usage()");
      assert.equal(await codeOf(open(sessions[0], owners[0])), null);
      await Promise.all(sessions.map((client) => client.end()));
      await reset();
    });

    await t.test("changing or removing the ceiling while opens run never stores more than the ceiling in force", async () => {
      await configure({ stored_rounds_max: 30 });
      const sessions = await Promise.all(Array.from({ length: 20 }, appClient));
      const opening = Promise.allSettled(Array.from({ length: 120 }, (_, i) => open(sessions[i % 20], randomBytes(32).toString("hex"))));
      await setLimit("stored_rounds_max", 10);
      await setLimit("stored_rounds_max", null);
      const codes = new Set((await opening).map((r) => (r.status === "fulfilled" ? "ok" : r.reason.message)));
      for (const code of codes) assert.ok(["ok", "storage_full", "not_configured"].includes(code), code);
      const stored = (await admin.query("SELECT count(*)::int AS c FROM arcade_round.rounds")).rows[0].c;
      assert.ok(stored <= 30, `stored ${stored} rounds`);
      assert.deepEqual((await asOwner("SELECT counter::int, actual::int FROM arcade_round.usage_report()")).rows[0], { counter: stored, actual: stored });
      await Promise.all(sessions.map((client) => client.end()));
      await reset();
    });

    await t.test("cleanup deletes only rounds past retention, keeps the counter exact, and never drives it below zero", async () => {
      await configure({ retention_seconds: 3600 });
      const app = await appClient();
      const ids = [];
      for (let i = 0; i < 6; i += 1) ids.push(await open(app, randomBytes(32).toString("hex")));
      await commit(app, (await admin.query("SELECT owner_hash FROM arcade_round.rounds WHERE round_id = $1", [ids[0]])).rows[0].owner_hash, ids[0], 0, 2);
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '2 hours' WHERE round_id = ANY($1::uuid[])", [ids.slice(0, 4)]);
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '30 minutes' WHERE round_id = $1", [ids[4]]);
      assert.deepEqual((await app.query("SELECT * FROM arcade_round.cleanup_rounds(3)")).rows[0], { deleted: 3, drift: false });
      assert.deepEqual((await app.query("SELECT * FROM arcade_round.cleanup_rounds(100)")).rows[0], { deleted: 1, drift: false });
      assert.deepEqual((await app.query("SELECT * FROM arcade_round.cleanup_rounds(100)")).rows[0], { deleted: 0, drift: false });
      assert.deepEqual((await asOwner("SELECT counter::int, actual::int, drift_flag FROM arcade_round.usage_report()")).rows[0], { counter: 2, actual: 2, drift_flag: false });
      assert.equal((await admin.query("SELECT count(*)::int AS c FROM arcade_round.batches")).rows[0].c, 0, "a deleted round takes its log with it");
      // A counter lower than the rows: cleanup stops at zero and raises the drift flag.
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '2 hours'");
      await admin.query("UPDATE arcade_round.usage SET value = 1 WHERE name = 'stored_rounds'");
      assert.deepEqual((await app.query("SELECT * FROM arcade_round.cleanup_rounds(100)")).rows[0], { deleted: 2, drift: true });
      assert.deepEqual((await asOwner("SELECT counter::int, actual::int, drift_flag FROM arcade_round.usage_report()")).rows[0], { counter: 0, actual: 0, drift_flag: true });
      await asOwner("SELECT arcade_round.recount_usage()");
      assert.equal((await asOwner("SELECT drift_flag FROM arcade_round.usage_report()")).rows[0].drift_flag, false);
      await reset();
    });

    await t.test("lock order: a cleanup racing an open cannot deadlock, and cleanup holds no advisory lock", async () => {
      await configure({ retention_seconds: 0 });
      const [opener, cleaner, gate] = [await appClient(), await appClient(), await connect()];
      const who = owner("7");
      // The owner's oldest live round is ended by the next open; an expired round of the same owner is what cleanup deletes.
      const old = await open(opener, who);
      await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 hour' WHERE round_id = $1", [old]);
      for (const order of ["open first", "cleanup first"]) {
        await open(opener, who);
        // The gate holds the counter row, the last lock both paths need.
        await gate.query("BEGIN");
        await gate.query("SELECT 1 FROM arcade_round.usage WHERE name = 'stored_rounds' FOR UPDATE");
        const waiting = async (count) => {
          for (let i = 0; i < 200; i += 1) {
            const { rows } = await admin.query("SELECT pid, pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%arcade_round.%'");
            if (rows.length >= count) return rows;
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          return [];
        };
        const first = order === "open first" ? open(opener, who) : cleaner.query("SELECT * FROM arcade_round.cleanup_rounds(100)");
        assert.equal((await waiting(1)).length, 1);
        const second = order === "open first" ? cleaner.query("SELECT * FROM arcade_round.cleanup_rounds(100)") : open(opener, who);
        const blocked = await waiting(2);
        const gatePid = (await gate.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
        // Every chain of waits ends at the gate, and nobody waits in a circle. (The second caller may
        // queue behind the first on the same counter row; that is a queue, not a cycle.)
        const blockers = new Map(blocked.map((row) => [row.pid, row.blockers]));
        for (const row of blocked) {
          const seen = new Set();
          let pid = row.pid;
          while (blockers.has(pid)) {
            assert.ok(!seen.has(pid), `${order}: a cycle of waits`);
            seen.add(pid);
            assert.equal(blockers.get(pid).length, 1, order);
            [pid] = blockers.get(pid);
          }
          assert.equal(pid, gatePid, `${order}: the chain ends at the gate`);
        }
        const cleanerPid = (await admin.query("SELECT pid FROM pg_stat_activity WHERE query LIKE '%cleanup_rounds%' AND wait_event_type = 'Lock'")).rows[0]?.pid;
        assert.ok(cleanerPid, "cleanup is waiting at the counter");
        const advisory = (await admin.query("SELECT count(*)::int AS c FROM pg_locks WHERE pid = $1 AND locktype = 'advisory'", [cleanerPid])).rows[0].c;
        assert.equal(advisory, 0, "cleanup takes no advisory lock");
        await gate.query("COMMIT");
        await Promise.all([first, second]);
        await admin.query("UPDATE arcade_round.rounds SET expires_at = now() - interval '1 hour' WHERE owner_hash = $1 AND round_id <> (SELECT round_id FROM arcade_round.rounds WHERE owner_hash = $1 ORDER BY created_at DESC LIMIT 1)", [who]);
      }
      const report = (await asOwner("SELECT counter::int, actual::int FROM arcade_round.usage_report()")).rows[0];
      assert.equal(report.counter, report.actual);
      await reset();
    });

    await t.test("each function takes its locks in the documented order", async () => {
      const body = (name) => {
        const start = migration.indexOf(`CREATE FUNCTION arcade_round.${name}(`);
        assert.ok(start >= 0, name);
        return migration.slice(start, migration.indexOf("\n$$;", start));
      };
      const order = (name, marks) => {
        const text = body(name);
        const at = marks.map((mark) => text.indexOf(mark));
        at.forEach((index, i) => assert.ok(index >= 0, `${name}: ${marks[i]}`));
        assert.deepEqual([...at].sort((a, b) => a - b), at, `${name} takes its locks in order`);
      };
      order("open_round", ["pg_advisory_xact_lock", "require_limit('owner_live_rounds_max')", "require_limit('round_lifetime_seconds')",
        "require_limit('stored_rounds_max')", "UPDATE arcade_round.rounds", "INSERT INTO arcade_round.rounds", "UPDATE arcade_round.usage"]);
      order("cleanup_rounds", ["require_limit('retention_seconds')", "FOR UPDATE SKIP LOCKED", "DELETE FROM arcade_round.rounds", "arcade_round.usage"]);
      order("commit_batch", ["UPDATE arcade_round.rounds", "INSERT INTO arcade_round.batches"]);
      for (const name of ["cleanup_rounds", "commit_batch", "load_round"]) assert.ok(!body(name).includes("pg_advisory"), `${name} takes no advisory lock`);
      assert.ok(!body("load_round").match(/FOR (UPDATE|SHARE)/), "load_round takes no row lock");
    });
  } finally {
    await Promise.all(clients.map((client) => client.end().catch(() => {})));
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
