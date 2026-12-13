const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { createRoundProtocolService, createMemoryRoundStore, drawFor, PROTOCOL } = require("../services/roundProtocolService");
const { createRoundKeys } = require("../services/roundKeys");
const { poolKeysOf, poolRecords } = require("./poolFixtures");

const OWNER = "a".repeat(64);
const OTHER = "b".repeat(64);
const SECRET = "fixture-only-round-content-secret-32-bytes!!";
const GAMES = ["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"];
const LEVELS = ["trainee", "engineer", "expert", "master", "legend"];
const LIFETIME = 2 * 60 * 60 * 1000;
const keysOf = (secrets = { 1: SECRET }, current = 1) => createRoundKeys({ secrets, current });

const fixed = ({ storeOptions = {}, keys = keysOf(), poolKeys = null } = {}) => {
  let clock = 1_000_000;
  let ids = 0;
  const store = createMemoryRoundStore({ now: () => clock, ...storeOptions });
  const service = createRoundProtocolService({ store, keys, poolKeys,
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}` });
  return { service, store, keys, tick: (ms) => { clock += ms; } };
};
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.roundCode; } return null; };

test("every game and level opens; no response and no stored row carries a key, a seed or readable hidden content", async () => {
  const poolKeys = poolKeysOf();
  const { service, store, keys } = fixed({ poolKeys });
  store.addBoards([...await poolRecords(poolKeys, { level: "master", count: 1 }), ...await poolRecords(poolKeys, { level: "legend", count: 1 })]);
  for (const game of GAMES) {
    for (const level of LEVELS) {
      const opened = await service.open(OWNER, game, level);
      const text = JSON.stringify(opened);
      const roundKey = keys.roundKey(1, opened.roundId);
      assert.ok(!text.includes(roundKey.toString("hex")) && !text.includes(roundKey.toString("base64")), "the round key never leaves");
      assert.doesNotMatch(text, /"(seed|shuffleSeed|sequence|answer|key|hidden|ownerKey|stateEnc)"/, `${game} ${level}`);
      assert.equal(opened.n, 0);
      const record = store.inspect(opened.roundId);
      assert.equal(record.ownerKey, OWNER);
      assert.equal(record.expiresAt - record.createdAt, LIFETIME);
      // What is stored: no key field at all, and a state that is not readable JSON.
      const pooled = game === "circuit-rush" && ["master", "legend"].includes(level);
      assert.deepEqual(Object.keys(record).sort(), ["batches", ...(pooled ? ["boardId"] : []), "createdAt", "done", "expiresAt", "gameId", "keyVersion", "levelId", "logHash", "n", "ownerKey", "result", "reveals", "stateEnc"]);
      const stored = Buffer.from(record.stateEnc);
      assert.ok(!stored.includes(roundKey) && !stored.includes(Buffer.from(SECRET)));
      for (const word of ["shuffleSeed", "sequence", "orbSeeds", "answer", "cards", "robots", "levelId"]) assert.ok(!stored.includes(Buffer.from(word)), `${game}: "${word}" is not readable in the stored state`);
    }
  }
});

test("content seeds are HMAC-SHA256 of a round key derived from the secret and the round id, so a round replays", async () => {
  const first = fixed();
  const second = fixed();
  const a = await first.service.open(OWNER, "robo-snake", "legend");
  const b = await second.service.open(OWNER, "robo-snake", "legend");
  assert.equal(a.roundId, b.roundId);
  assert.deepEqual(a.reveal, b.reveal, "the same secret and round id give the same content");
  const roundKey = first.keys.roundKey(1, a.roundId);
  const expected = createHmac("sha256", roundKey).update(`${PROTOCOL}|robo-snake|legend|orb|0`).digest().readUInt32BE(0);
  assert.equal(a.reveal.orbSeeds[0], expected);
  assert.equal(drawFor(roundKey, "robo-snake", "legend")("orb", 0), expected);
  // Another round id, another level or another secret gives other content.
  const c = await first.service.open(OWNER, "robo-snake", "legend");
  assert.notEqual(c.reveal.orbSeeds[0], a.reveal.orbSeeds[0]);
  const d = await fixed().service.open(OWNER, "robo-snake", "master");
  assert.notEqual(d.reveal.orbSeeds[0], a.reveal.orbSeeds[0]);
  const e = await fixed({ keys: keysOf({ 1: "another-fixture-secret-of-at-least-32-bytes" }) }).service.open(OWNER, "robo-snake", "legend");
  assert.notEqual(e.reveal.orbSeeds[0], a.reveal.orbSeeds[0]);
});

test("a round belongs to its owner; others, bad ids and expired rounds are refused without detail", async () => {
  const { service, tick } = fixed();
  const { roundId } = await service.open(OWNER, "robo-pairs", "trainee");
  assert.equal(await codeOf(service.view(OTHER, roundId)), "round_not_found");
  assert.equal(await codeOf(service.play(OTHER, roundId, [{ n: 1, type: "flip", index: 0 }])), "round_not_found");
  assert.equal(await codeOf(service.view(OWNER, "00000000-0000-4000-8000-999999999999")), "round_not_found");
  for (const id of ["", "x", "../etc", null, 5, "ABCDEF00-0000-4000-8000-000000000001", `${roundId} `]) assert.equal(await codeOf(service.view(OWNER, id)), "bad_request");
  for (const owner of ["", "A".repeat(64), "a".repeat(63), null, {}]) assert.equal(await codeOf(service.open(owner, "robo-pairs", "trainee")), "bad_request");
  tick(LIFETIME);
  assert.equal(await codeOf(service.play(OWNER, roundId, [{ n: 1, type: "flip", index: 0 }])), "round_expired");
});

test("errors carry a code, a status and a generic message, never internals", async () => {
  const { service } = fixed();
  const { roundId } = await service.open(OWNER, "robo-pairs", "trainee");
  await service.play(OWNER, roundId, [{ n: 1, type: "flip", index: 0 }]);
  const cases = [
    [service.play(OWNER, roundId, [{ n: 1, type: "flip", index: 1 }]), "replayed_action", 409],
    [service.play(OWNER, roundId, [{ n: 5, type: "flip", index: 1 }]), "out_of_order", 409],
    [service.play(OWNER, roundId, [{ n: 2, type: "flip", index: 99 }]), "bad_action", 422],
    [service.play(OWNER, roundId, []), "bad_request", 400],
    [service.open(OWNER, "hidden-protocol", "trainee"), "unknown_game", 404],
    [service.open(OWNER, "robo-pairs", "grandmaster"), "unknown_level", 400],
    [service.open(OWNER, 5, "trainee"), "bad_request", 400],
  ];
  for (const [promise, code, status] of cases) {
    try { await promise; assert.fail(`expected ${code}`); } catch (error) {
      assert.equal(error.roundCode, code);
      assert.equal(error.statusCode, status);
      assert.doesNotMatch(error.message, /n:|index|robo|state|seed|Error/);
    }
  }
  // A refused batch leaves the round as it was.
  assert.equal((await service.view(OWNER, roundId)).n, 1);
  assert.equal((await service.play(OWNER, roundId, [{ n: 2, type: "flip", index: 1 }])).n, 2);
});

test("the reveal log records what went out, after which action and when; the action log keeps each batch", async () => {
  const { service, store, tick } = fixed();
  const opened = await service.open(OWNER, "robo-snake", "trainee");
  let n = 0;
  const play = (actions) => service.play(OWNER, opened.roundId, actions.map((action) => ({ n: ++n, ...action })));
  await play([{ type: "turn", dir: "up" }, { type: "tick" }]);
  tick(500);
  const record = store.inspect(opened.roundId);
  assert.deepEqual(record.reveals[0], { at: 1_000_000, n: 0, items: ["orbSeeds:0", "orbSeeds:1", "orbSeeds:2"] });
  for (const entry of record.reveals) assert.ok(entry.items.every((item) => /^(orbSeeds|orders):\d+$/.test(item)));
  assert.deepEqual(record.batches, [{ firstN: 1, lastN: 2, actions: [{ n: 1, type: "turn", dir: "up" }, { n: 2, type: "tick" }] }]);
  // A reload repeats only what was already sent.
  const again = await service.view(OWNER, opened.roundId);
  assert.deepEqual(Object.keys(again.reveal.orbSeeds), ["0", "1", "2"]);
});

test("a round plays to its end through the service, then refuses more", async () => {
  const { service, store } = fixed();
  const opened = await service.open(OWNER, "face-lab", "legend");
  const counts = [7, 7, 7, 7, 7];
  let n = 0;
  let base = counts.map(() => 0);
  // Find each part by trying its options one at a time.
  const check = async (robot) => (await service.play(OWNER, opened.roundId, [{ n: ++n, type: "check", robot }]));
  let response = await check(base);
  let right = response.view.checks.at(-1).correct;
  for (let part = 0; part < 5 && !response.done; part += 1) {
    for (let option = 1; option < 7 && !response.done; option += 1) {
      const candidate = base.map((value, i) => (i === part ? option : value));
      response = await check(candidate);
      const correct = response.view.checks.at(-1).correct;
      if (correct > right) { base = candidate; right = correct; break; }
      if (correct < right) break;
    }
  }
  assert.equal(response.done, true);
  assert.equal(response.result.completed, true);
  assert.ok(response.result.stars >= 1);
  assert.deepEqual(store.inspect(opened.roundId).result, response.result, "the result is stored with the finished round");
  assert.equal(await codeOf(service.play(OWNER, opened.roundId, [{ n: ++n, type: "check", robot: [6, 6, 6, 6, 6] }])), "round_complete");
  assert.equal((await service.view(OWNER, opened.roundId)).result.completed, true);
});

test("the in-memory store is bounded and drops expired rounds", async () => {
  let clock = 0;
  const store = createMemoryRoundStore({ maxRounds: 2, now: () => clock });
  const service = createRoundProtocolService({ store, keys: keysOf() });
  await service.open(OWNER, "robo-pairs", "trainee");
  await service.open(OWNER, "robo-pairs", "trainee");
  assert.equal(await codeOf(service.open(OWNER, "robo-pairs", "trainee")), "storage_full");
  clock += LIFETIME;
  await service.open(OWNER, "robo-pairs", "trainee");
  assert.equal(store.size(), 1);
});

test("two requests for the same round at once: only one batch is applied", async () => {
  const { service } = fixed();
  const { roundId } = await service.open(OWNER, "robo-pairs", "trainee");
  const results = await Promise.allSettled([
    service.play(OWNER, roundId, [{ n: 1, type: "flip", index: 0 }]),
    service.play(OWNER, roundId, [{ n: 1, type: "flip", index: 5 }]),
  ]);
  const applied = results.filter((result) => result.status === "fulfilled");
  const refused = results.filter((result) => result.status === "rejected");
  assert.equal(applied.length, 1);
  assert.equal(refused.length, 1);
  assert.ok(["out_of_order", "replayed_action"].includes(refused[0].reason.roundCode));
  const view = await service.view(OWNER, roundId);
  assert.equal(view.n, 1);
  assert.deepEqual(view.view.faceUp, [applied[0].value.view.faceUp[0]]);
});

test("without its keys or its store the service is not created (fail closed)", () => {
  assert.throws(() => createRoundProtocolService({ store: createMemoryRoundStore() }), /needs its keys/);
  assert.throws(() => createRoundProtocolService({ keys: keysOf() }), /needs a store/);
});

test("a stored state that was changed, moved or rolled forward is refused, never repaired", async () => {
  const { service, store } = fixed();
  const one = await service.open(OWNER, "robo-pairs", "trainee");
  const two = await service.open(OWNER, "robo-pairs", "trainee");
  await service.play(OWNER, one.roundId, [{ n: 1, type: "flip", index: 0 }]);
  const record = store.inspect(one.roundId);
  const tamper = async (changes) => {
    const saved = { ...record };
    Object.assign(record, changes);
    const code = await codeOf(service.view(OWNER, one.roundId));
    Object.assign(record, saved);
    return code;
  };
  const flipped = Buffer.from(record.stateEnc); flipped[20] ^= 1;
  assert.equal(await tamper({ stateEnc: flipped }), "round_invalid", "one changed bit");
  assert.equal(await tamper({ stateEnc: store.inspect(two.roundId).stateEnc }), "round_invalid", "another round's state");
  assert.equal(await tamper({ n: 0 }), "round_invalid", "the state of step 1 presented as step 0");
  assert.equal(await tamper({ logHash: Buffer.alloc(32, 9) }), "round_invalid", "another action log");
  assert.equal(await tamper({ levelId: "legend" }), "round_invalid", "another level");
  assert.equal(await tamper({ stateEnc: Buffer.alloc(10) }), "round_invalid");
  assert.equal(await codeOf(service.view(OWNER, one.roundId)), null, "the untouched round still opens");
});

test("after a rotation, rounds under the previous secret continue; an unknown version is refused", async () => {
  const store = createMemoryRoundStore();
  const before = createRoundProtocolService({ store, keys: keysOf({ 1: SECRET }, 1) });
  const { roundId } = await before.open(OWNER, "robo-pairs", "trainee");
  const NEXT = "the-next-fixture-secret-of-at-least-32-bytes";
  const during = createRoundProtocolService({ store, keys: keysOf({ 1: SECRET, 2: NEXT }, 2) });
  assert.equal((await during.play(OWNER, roundId, [{ n: 1, type: "flip", index: 0 }])).n, 1, "the old round continues under its own version");
  const fresh = await during.open(OWNER, "robo-pairs", "trainee");
  assert.equal(store.inspect(fresh.roundId).keyVersion, 2);
  const after = createRoundProtocolService({ store, keys: keysOf({ 2: NEXT }, 2) });
  assert.equal(await codeOf(after.view(OWNER, roundId)), "round_expired", "the old secret is gone");
  assert.equal((await after.view(OWNER, fresh.roundId)).n, 0);
});
