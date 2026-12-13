const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client } = require("../backend/node_modules/pg");

// Face Lab SQL rules (D12–D12m) in a disposable local PostgreSQL cluster. Never reads .env or DATABASE_URL.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const sessionA = "a".repeat(64);
const sessionB = "b".repeat(64);

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const codeOf = (promise) => promise.then(() => null, (error) => (error.code === "P0001" ? error.message : `${error.code}`));

test("Face Lab rounds are generated, checked and protected inside PostgreSQL", { timeout: 120_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-facelab-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const password = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  const clients = [];
  const connect = async () => {
    const client = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password, database: "postgres", ssl: false });
    await client.connect();
    clients.push(client);
    return client;
  };
  let started = false;
  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start"]);
    const admin = await connect();
    await admin.query("CREATE ROLE robotactic_app NOLOGIN NOINHERIT");
    await admin.query(readSql("createArcadeFaceLabOwner.sql"));
    await admin.query(`BEGIN; ${readSql("migrations/013_arcade_face_lab.sql")} COMMIT;`);
    // Before 017 the database knows three levels only.
    assert.equal(await codeOf(admin.query("SELECT * FROM arcade.facelab_create_round($1, 'master')", ["0".repeat(64)])), "bad_request");
    await admin.query(`BEGIN; ${readSql("migrations/017_arcade_facelab_five_levels.sql")} COMMIT;`);

    // Every call below runs as the runtime role, as the API does.
    const app = await connect();
    await app.query("SET ROLE robotactic_app");
    const other = await connect();
    await other.query("SET ROLE robotactic_app");
    const create = async (level, session = sessionA) =>
      (await app.query("SELECT * FROM arcade.facelab_create_round($1, $2)", [session, level])).rows[0];
    const check = (client, session, id, n, robot) =>
      client.query("SELECT arcade.facelab_check($1, $2::uuid, $3, $4::smallint[]) AS correct", [session, id, n, robot])
        .then(({ rows }) => rows[0].correct);
    const answerOf = async (id) => (await admin.query("SELECT answer FROM arcade.facelab_rounds WHERE round_id = $1", [id])).rows[0].answer;
    const unpace = (id) => admin.query("UPDATE arcade.facelab_rounds SET last_check_at = NULL WHERE round_id = $1", [id]);

    await t.test("the runtime role has no table or helper access", async () => {
      assert.equal(await codeOf(app.query("SELECT * FROM arcade.facelab_rounds")), "42501");
      assert.equal(await codeOf(app.query("SELECT arcade.facelab_random_robot('{3,3,3}')")), "42501");
      assert.equal(await codeOf(app.query("SELECT arcade.facelab_option_counts('trainee')")), "42501");
      assert.equal(await codeOf(app.query("INSERT INTO arcade.facelab_rounds (session_hash, level, answer, start_robot) VALUES ($1, 'trainee', '{0,0,0}', '{1,1,1}')", [sessionA])), "42501");
      const { rows } = await admin.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'arcade'::regnamespace
        AND has_function_privilege('public', p.oid, 'EXECUTE')`);
      assert.deepEqual(rows, [], "PUBLIC has no EXECUTE");
    });

    await t.test("rounds use uniform options and never start on the answer", async () => {
      const seen = { trainee: [], expert: [] };
      for (let i = 0; i < 600; i++) {
        const level = i % 2 ? "expert" : "trainee";
        const round = await create(level, randomBytes(32).toString("hex"));
        const answer = await answerOf(round.new_round_id);
        assert.notDeepEqual(round.start_choice, answer);
        seen[level].push(...answer);
      }
      for (const [level, values] of Object.entries(seen)) {
        const options = level === "expert" ? 5 : 3;
        const counts = Array.from({ length: options }, (_, option) => values.filter((value) => value === option).length);
        const expected = values.length / options;
        for (const count of counts) assert.ok(Math.abs(count - expected) < expected * 0.25, `${level} ${counts}`);
      }
    });

    await t.test("Master and Legend (migration 017): 5 parts × 6 and × 7 options, uniform, validated", async () => {
      const seen = { master: [], legend: [] };
      for (let i = 0; i < 600; i++) {
        const level = i % 2 ? "legend" : "master";
        const round = await create(level, randomBytes(32).toString("hex"));
        const answer = await answerOf(round.new_round_id);
        assert.equal(answer.length, 5);
        assert.equal(round.start_choice.length, 5);
        assert.notDeepEqual(round.start_choice, answer);
        seen[level].push(...answer);
      }
      for (const [level, values] of Object.entries(seen)) {
        const options = level === "legend" ? 7 : 6;
        const counts = Array.from({ length: options }, (_, option) => values.filter((value) => value === option).length);
        const expected = values.length / options;
        for (const count of counts) assert.ok(Math.abs(count - expected) < expected * 0.25, `${level} ${counts}`);
      }
      const master = await create("master");
      assert.equal(await codeOf(check(app, sessionA, master.new_round_id, 1, [0, 0, 0, 0, 6])), "bad_request", "Master has options 0–5");
      const legend = await create("legend");
      const answer = await answerOf(legend.new_round_id);
      assert.equal(await codeOf(check(app, sessionA, legend.new_round_id, 1, [0, 0, 0, 0, 7])), "bad_request", "Legend has options 0–6");
      assert.equal(await check(app, sessionA, legend.new_round_id, 1, answer), 5, "a Legend round can be solved");
      assert.equal(await codeOf(create("grandmaster")), "bad_request", "unknown levels are still refused");
      assert.equal(await codeOf(app.query("SELECT arcade.facelab_option_counts('legend')")), "42501", "017 keeps the helper private");
      const { rows } = await admin.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'facelab_rounds_level_check'");
      assert.match(rows[0].def, /master.*legend/);
    });

    await t.test("answers carry only the count; resume returns no answer", async () => {
      const round = await create("engineer");
      const answer = await answerOf(round.new_round_id);
      const robot = answer.map((option) => (option + 1) % 4);
      assert.equal(await check(app, sessionA, round.new_round_id, 1, robot), 0);
      const resumed = (await app.query("SELECT * FROM arcade.facelab_get_round($1, $2, 'engineer')", [sessionA, round.new_round_id])).rows[0];
      assert.deepEqual(Object.keys(resumed).sort(), ["check_history", "start_choice"]);
      assert.deepEqual(resumed.check_history, [{ robot, correct: 0 }]);
      assert.equal(await codeOf(app.query("SELECT * FROM arcade.facelab_get_round($1, $2, 'engineer')", [sessionB, round.new_round_id])), "round_not_found");
      assert.equal(await codeOf(app.query("SELECT * FROM arcade.facelab_get_round($1, $2, 'expert')", [sessionA, round.new_round_id])), "round_not_found");
    });

    await t.test("checks are ordered, paced, unique, capped at 60 and closed once solved", async () => {
      const round = await create("expert");
      const id = round.new_round_id;
      const answer = await answerOf(id);
      const wrong = (i) => answer.map((option, part) => (option + 1 + Math.floor(i / 4 ** part) % 4) % 5);
      assert.equal(await codeOf(check(app, sessionB, id, 1, wrong(0))), "round_not_found");
      for (const n of [0, -1, 2]) assert.equal(await codeOf(check(app, sessionA, id, n, wrong(0))), n === 2 ? "out_of_order" : "bad_request");
      assert.equal(await codeOf(check(app, sessionA, id, 1, [0, 0, 0])), "bad_request");
      assert.equal(await codeOf(check(app, sessionA, id, 1, [0, 0, 0, 0, 5])), "bad_request");
      const first = await check(app, sessionA, id, 1, wrong(0));
      assert.equal(await check(app, sessionA, id, 1, wrong(0)), first, "a retry gets the stored answer");
      assert.equal(await codeOf(check(app, sessionA, id, 1, wrong(1))), "check_conflict");
      assert.equal(await codeOf(check(app, sessionA, id, 2, wrong(1))), "too_fast");
      await unpace(id);
      assert.equal(await codeOf(check(app, sessionA, id, 2, wrong(0))), "repeat_robot");
      for (let n = 2; n <= 60; n++) {
        await unpace(id);
        assert.ok((await check(app, sessionA, id, n, wrong(n - 1))) < 5);
      }
      await unpace(id);
      assert.equal(await codeOf(check(app, sessionA, id, 61, answer)), "check_limit", "the 61st check is refused, even the answer");
      assert.equal(await check(app, sessionA, id, 60, wrong(59)) < 5, true, "retries of recorded checks still answer");

      const solvedRound = await create("trainee");
      const solvedAnswer = await answerOf(solvedRound.new_round_id);
      assert.equal(await check(app, sessionA, solvedRound.new_round_id, 1, solvedAnswer), 3);
      await unpace(solvedRound.new_round_id);
      assert.equal(await codeOf(check(app, sessionA, solvedRound.new_round_id, 2, solvedAnswer.map((o) => (o + 1) % 3))), "round_solved");
    });

    await t.test("concurrent checks with one number record one robot", async () => {
      const round = await create("expert");
      const id = round.new_round_id;
      const answer = await answerOf(id);
      const robotA = answer.map((option) => (option + 1) % 5);
      const robotB = answer.map((option) => (option + 2) % 5);
      await app.query("BEGIN");
      await check(app, sessionA, id, 1, robotA); // holds the round's row lock until COMMIT
      const racing = codeOf(check(other, sessionA, id, 1, robotB)); // waits for the lock
      await new Promise((resolve) => setTimeout(resolve, 50));
      await app.query("COMMIT");
      assert.equal(await racing, "check_conflict");
      assert.equal(await check(other, sessionA, id, 1, robotA), 0, "the same robot under the same number gets the stored answer");
      const { rows } = await admin.query("SELECT checks_used, jsonb_array_length(history) AS entries FROM arcade.facelab_rounds WHERE round_id = $1", [id]);
      assert.deepEqual(rows[0], { checks_used: 1, entries: 1 });
    });

    await t.test("a session keeps at most five active rounds; expired rounds refuse checks and are cleaned up", async () => {
      const session = "c".repeat(64);
      const ids = [];
      for (let i = 0; i < 6; i++) ids.push((await create("trainee", session)).new_round_id);
      const { rows } = await admin.query("SELECT count(*)::int AS active FROM arcade.facelab_rounds WHERE session_hash = $1 AND expires_at > now()", [session]);
      assert.equal(rows[0].active, 5);
      assert.equal(await codeOf(check(app, session, ids[0], 1, [0, 0, 0])), "round_expired");
      await admin.query("UPDATE arcade.facelab_rounds SET expires_at = now() - interval '1 second' WHERE round_id = $1", [ids[1]]);
      assert.equal(await codeOf(check(app, session, ids[1], 1, [0, 0, 0])), "round_expired");
      const removed = (await app.query("SELECT arcade.facelab_cleanup() AS removed")).rows[0].removed;
      assert.ok(removed >= 2);
      assert.equal(await codeOf(check(app, session, ids[1], 1, [0, 0, 0])), "round_not_found");
    });
  } finally {
    for (const client of clients) await client.end().catch(() => {});
    if (started && fs.existsSync(path.join(data, "postmaster.pid"))) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith("robotactic-facelab-test-"));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
