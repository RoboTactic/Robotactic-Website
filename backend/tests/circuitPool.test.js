const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { createPoolKeys, loadPoolKeys, keyCheckOf, PoolRecordError } = require("../services/circuitPoolKeys");
const { buildPoolBatches } = require("../services/circuitPoolBatch");
const { createRoundProtocolService, createMemoryRoundStore } = require("../services/roundProtocolService");
const { createRoundKeys } = require("../services/roundKeys");
const { POOL_SECRET, poolKeysOf, poolRecords } = require("./poolFixtures");

const root = path.resolve(__dirname, "../..");
const OWNER = "c".repeat(64);
const rules = () => import(pathToFileURL(path.join(root, "frontend/src/arcade/protocol/circuitPool.js")));
const circuitRules = () => import(pathToFileURL(path.join(root, "frontend/src/arcade/games/circuit/rules.js")));
const rngOf = async () => (await import(pathToFileURL(path.join(root, "frontend/src/arcade/services/rng.js")))).createRng;
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.roundCode; } return null; };
const serviceWith = (poolKeys, events = []) => {
  const store = createMemoryRoundStore();
  const service = createRoundProtocolService({ store, keys: createRoundKeys({ secrets: { 1: "fixture-only-round-content-secret-32-bytes!!" }, current: 1 }),
    poolKeys, onPoolEvent: (event) => events.push(event) });
  return { store, service, events };
};

test("pool keys: usable only with a 32-byte secret and the matching check; records open only where they belong", () => {
  const keys = poolKeysOf();
  assert.deepEqual(keys.usableKeyIds(), ["p1"]);
  const wrong = createPoolKeys([{ id: "p1", secret: POOL_SECRET, check: "0".repeat(32) }, { id: "p2", secret: "short" }, { id: "x1", secret: POOL_SECRET, check: keyCheckOf(POOL_SECRET) }]);
  assert.deepEqual(wrong.usableKeyIds(), []);
  assert.deepEqual(wrong.unusable().map((entry) => entry.reason), ["check_mismatch", "missing_secret", "bad_id"]);
  assert.equal(loadPoolKeys({}), null);
  assert.deepEqual(loadPoolKeys({ CIRCUIT_POOL_KEY: POOL_SECRET, CIRCUIT_POOL_KEY_ID: "p1" }).usableKeyIds(), [], "no check → not usable");
  assert.deepEqual(loadPoolKeys({ CIRCUIT_POOL_KEY: POOL_SECRET, CIRCUIT_POOL_KEY_ID: "p1", CIRCUIT_POOL_KEY_CHECK: keyCheckOf(POOL_SECRET) }).usableKeyIds(), ["p1"]);

  const text = '{"size":6,"board":"fixture"}';
  const record = keys.encrypt("p1", "master", text);
  assert.equal(record.dedupTag.length, 32);
  assert.ok(!record.ct.includes(Buffer.from("fixture")), "the ciphertext does not show the board");
  assert.equal(keys.decrypt({ keyId: "p1", ...record }), text);
  assert.deepEqual(keys.dedupTag("p1", text), record.dedupTag, "the tag depends only on the board and the key");
  const refused = (changes) => { try { keys.decrypt({ keyId: "p1", ...record, ...changes }); return false; } catch (error) { return error instanceof PoolRecordError; } };
  assert.ok(refused({ level: "legend" }), "another level");
  assert.ok(refused({ dedupTag: Buffer.alloc(32, 1) }), "another tag");
  const flipped = Buffer.from(record.ct); flipped[3] ^= 1;
  assert.ok(refused({ ct: flipped }), "a changed bit");
  assert.ok(refused({ keyId: "p2" }), "an unknown key");
  const other = poolKeysOf([{ id: "p1", secret: "another-fixture-pool-key-of-32-bytes!!" }]);
  assert.throws(() => other.decrypt({ keyId: "p1", ...record }), PoolRecordError);
  assert.notDeepEqual(other.dedupTag("p1", text), record.dedupTag, "another key gives another tag");
});

test("board checks: every generated board passes; each broken rule is refused", async () => {
  const { validateCircuitBoard, readPoolBoard, canonicalBoard, isBundledBoard } = await rules();
  const { generateBoard, levelBoards } = await circuitRules();
  const createRng = await rngOf();
  const master = generateBoard("master", createRng(424242));
  assert.deepEqual(validateCircuitBoard("master", master), { ok: true });
  assert.equal(readPoolBoard("master", canonicalBoard(master)).board.par, master.par);
  assert.ok(isBundledBoard("legend", levelBoards("legend")[0]));
  assert.ok(!isBundledBoard("master", master));
  const broken = (change) => { const board = JSON.parse(JSON.stringify(master)); change(board); return validateCircuitBoard("master", board).reason; };
  assert.equal(broken((b) => { b.size = 5; }), "format");
  assert.equal(broken((b) => { b.cells.pop(); }), "format");
  assert.equal(broken((b) => { b.cells[0].shape = "laser"; }), "format");
  assert.equal(broken((b) => { b.cells[0].rot = 4; }), "format");
  assert.equal(broken((b) => { b.cells[0].extra = 1; }), "format");
  assert.equal(broken((b) => { b.source = { side: "top", index: 9 }; }), "format");
  assert.equal(broken((b) => { b.target = { ...b.source }; }), "format");
  assert.equal(broken((b) => { b.secret = "x"; }), "format");
  assert.equal(broken((b) => { b.par += 1; }), "rules", "a wrong fewest-taps count");
  const blockAt = master.cells.findIndex((cell) => cell.shape === "block");
  assert.equal(broken((b) => { b.cells[blockAt] = { shape: "tee", rot: 0 }; }), "rules", "a wrong number of burnt-out chips");
  assert.equal(validateCircuitBoard("trainee", master).reason, "format", "pool boards are Master or Legend boards");
  assert.equal(readPoolBoard("master", JSON.stringify(master, null, 1)).reason, "format", "only the canonical text is accepted");
  assert.equal(readPoolBoard("master", "not json").reason, "format");
  assert.equal(readPoolBoard("legend", canonicalBoard(master)).board, null, "a Master board is not a Legend board");
});

test("batches: real boards, all valid, no plain board anywhere in the output, no seed", async () => {
  const { readPoolBoard } = await rules();
  const keys = poolKeysOf();
  const { files, generated } = await buildPoolBatches({ level: "master", count: 4, poolKeys: keys, keyId: "p1", batchId: "fixture-check" });
  assert.equal(generated, 4);
  assert.deepEqual(files.map((file) => file.batchId), ["fixture-check-001"]);
  const text = JSON.stringify(files);
  for (const word of ["cells", "shape", "source", "target", "par", "seed", "corner", "straight"]) assert.ok(!text.includes(word), word);
  for (const record of files[0].records) {
    assert.deepEqual(Object.keys(record).sort(), ["ct", "dedupTag", "iv", "level"]);
    const board = keys.decrypt({ keyId: "p1", level: record.level, dedupTag: Buffer.from(record.dedupTag, "base64"), iv: Buffer.from(record.iv, "base64"), ct: Buffer.from(record.ct, "base64") });
    assert.ok(readPoolBoard("master", board).board, "every record decrypts to a valid canonical board");
  }
  await assert.rejects(buildPoolBatches({ level: "expert", count: 1, poolKeys: keys, keyId: "p1", batchId: "x" }), /Master and Legend/);
  await assert.rejects(buildPoolBatches({ level: "master", count: 1, poolKeys: keys, keyId: "p9", batchId: "x" }), /not usable/);
  // The tool takes no seed: the only source is the cryptographic one.
  const tool = fs.readFileSync(path.join(root, "backend/services/circuitPoolBatch.js"), "utf8");
  assert.doesNotMatch(tool, /createRng|seed\s*[:=(]/i);
});

test("the generator script refuses an output folder inside the repository and writes ciphertext files outside it", () => {
  const env = { ...process.env, CIRCUIT_POOL_KEY: POOL_SECRET, CIRCUIT_POOL_KEY_ID: "p1" };
  const script = path.join(root, "backend/scripts/generateCircuitBoards.js");
  const run = (args) => execFileSync(process.execPath, [script, ...args], { env, cwd: os.tmpdir(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.throws(() => run(["--level", "master", "--count", "1", "--batch", "x", "--out", path.join(root, "pool-out")]), /outside the repository/);
  assert.match(run(["--check"]), new RegExp(`CIRCUIT_POOL_KEY_CHECK=${keyCheckOf(POOL_SECRET)}`));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-pool-"));
  try {
    run(["--level", "master", "--count", "2", "--batch", "fixture-cli", "--out", out]);
    const file = path.join(out, "fixture-cli-001.json");
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const written = fs.readFileSync(file, "utf8");
    assert.equal(JSON.parse(written).records.length, 2);
    assert.ok(!written.includes("cells") && !written.includes("shape"));
    assert.throws(() => run(["--level", "master", "--count", "1", "--batch", "fixture-cli", "--out", out]), /already exists/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("the service opens Circuit Master and Legend from the pool, plays them to the end, and never builds a board itself", async () => {
  const keys = poolKeysOf();
  const { store, service } = serviceWith(keys);
  for (const level of ["master", "legend"]) {
    const [record] = await poolRecords(keys, { level, count: 1 });
    store.addBoards([record]);
    const opened = await service.open(OWNER, "circuit-rush", level);
    assert.equal(store.board(record.boardId).openedAt !== null, true, `${level}: the pool board was used`);
    assert.equal(store.inspect(opened.roundId).boardId, record.boardId);
    const { canonicalBoard } = await rules();
    const sent = opened.view.board;
    assert.equal(canonicalBoard(sent), keys.decrypt(record), "the player sees exactly the pool board");
    // Solve it through the service.
    const { solve } = await circuitRules();
    let n = 0;
    let last = opened;
    for (const { index, turns } of solve(sent).turns) for (let i = 0; i < turns; i += 1) last = await service.play(OWNER, opened.roundId, [{ n: ++n, type: "turn", index, at: n * 700 }]);
    assert.equal(last.done, true);
    assert.ok(last.result.stars >= 1);
  }
  // Trainee to Expert still build their board, in milliseconds; they never touch the pool.
  for (const level of ["trainee", "engineer", "expert"]) assert.equal((await service.open(OWNER, "circuit-rush", level)).n, 0);
});

test("pool failures: a bad record is set aside and the next is used; no pool, no usable key or an empty pool is 'unavailable', with no fallback", async () => {
  const keys = poolKeysOf();
  // A record the key cannot open, then a good one.
  {
    const { store, service, events } = serviceWith(keys);
    const [good, other] = await poolRecords(keys, { level: "master", count: 2 });
    const bad = { ...other, ct: Buffer.from(other.ct).fill(7, 0, 8) };
    store.addBoards([{ ...bad, pick: 0 }, { ...good, pick: 1 }]);
    const opened = await service.open(OWNER, "circuit-rush", "master");
    assert.equal(store.board(bad.boardId).quarantined, "decrypt");
    assert.equal(store.inspect(opened.roundId).boardId, good.boardId);
    assert.deepEqual(events.filter((event) => event.type === "quarantined"), [{ type: "quarantined", levelId: "master", reason: "decrypt" }]);
    assert.ok(events.every((event) => !JSON.stringify(event).match(/[0-9a-f]{8}-/)), "events carry no ids");
  }
  // A record that decrypts to a board breaking the rules.
  {
    const { store, service } = serviceWith(keys);
    const { generateBoard } = await circuitRules();
    const { canonicalBoard } = await rules();
    const board = generateBoard("master", (await rngOf())(99));
    const wrong = keys.encrypt("p1", "master", canonicalBoard({ ...board, par: board.par + 1 }));
    store.addBoards([{ boardId: "11111111-1111-4111-8111-111111111111", keyId: "p1", pick: 0, ...wrong }]);
    assert.equal(await codeOf(service.open(OWNER, "circuit-rush", "master")), "content_unavailable");
    assert.equal(store.board("11111111-1111-4111-8111-111111111111").quarantined, "rules");
  }
  // Three bad records in a row: give up after three, all set aside.
  {
    const { store, service } = serviceWith(keys);
    const records = await poolRecords(keys, { level: "legend", count: 1 });
    const bads = [0, 1, 2, 3].map((i) => ({ ...records[0], boardId: `2222222${i}-2222-4222-8222-222222222222`, pick: i, ct: Buffer.alloc(records[0].ct.length, i + 1) }));
    store.addBoards(bads);
    assert.equal(await codeOf(service.open(OWNER, "circuit-rush", "legend")), "content_unavailable");
    assert.equal(bads.filter((b) => store.board(b.boardId).quarantined).length, 3);
  }
  // No pool configured; a key that is configured but unusable; an empty pool; boards only under another key.
  {
    const { service } = serviceWith(null);
    assert.equal(await codeOf(service.open(OWNER, "circuit-rush", "legend")), "content_unavailable");
    assert.equal((await service.open(OWNER, "robo-pairs", "legend")).n, 0, "other games are unaffected");
    const misconfigured = createPoolKeys([{ id: "p1", secret: POOL_SECRET, check: "f".repeat(32) }]);
    assert.equal(await codeOf(serviceWith(misconfigured).service.open(OWNER, "circuit-rush", "master")), "content_unavailable");
    const empty = serviceWith(keys);
    assert.equal(await codeOf(empty.service.open(OWNER, "circuit-rush", "master")), "content_unavailable");
    assert.deepEqual(empty.events, [{ type: "pool_exhausted", levelId: "master" }]);
    const elsewhere = serviceWith(keys);
    elsewhere.store.addBoards((await poolRecords(keys, { level: "master", count: 1 })).map((r) => ({ ...r, keyId: "p2" })));
    assert.equal(await codeOf(elsewhere.service.open(OWNER, "circuit-rush", "master")), "content_unavailable");
    assert.deepEqual(elsewhere.events, [{ type: "pool_key_unavailable", levelId: "master" }]);
  }
});
