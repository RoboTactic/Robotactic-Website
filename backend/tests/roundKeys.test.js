const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, createHmac, hkdfSync } = require("node:crypto");
const { createRoundKeys, canonicalJson, RoundStateError } = require("../services/roundKeys");
const { loadRoundKeys } = require("../config/roundProtocol");

const SECRET = "fixture-only-round-content-secret-32-bytes!!";
const ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const keys = createRoundKeys({ secrets: { 1: SECRET }, current: 1 });
const meta = (changes = {}) => ({ gameId: "robo-pairs", levelId: "trainee", n: 3, logHash: Buffer.alloc(32, 1), ...changes });
const rejects = (fn) => { try { fn(); } catch (error) { return error instanceof RoundStateError; } return false; };

test("keys follow the documented derivation, so they can be reproduced from the secret alone", () => {
  const content = Buffer.from(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("robotactic"), "rt-round-content-v1", 32));
  assert.deepEqual(keys.roundKey(1, ID), createHmac("sha256", content).update(`round|${ID}`).digest());
  assert.notDeepEqual(keys.roundKey(1, ID), keys.roundKey(1, OTHER_ID));
  assert.deepEqual(keys.initialLogHash(ID), createHash("sha256").update(`rt-log-v1|${ID}`).digest());
  const actions = [{ n: 1, type: "flip", index: 2 }];
  assert.deepEqual(keys.nextLogHash(keys.initialLogHash(ID), actions),
    createHash("sha256").update(keys.initialLogHash(ID)).update('[{"index":2,"n":1,"type":"flip"}]').digest());
  // The log hash does not depend on the order of an action's fields, only on its content.
  assert.deepEqual(keys.nextLogHash(Buffer.alloc(32), [{ type: "flip", index: 2, n: 1 }]), keys.nextLogHash(Buffer.alloc(32), actions));
  assert.notDeepEqual(keys.nextLogHash(Buffer.alloc(32), [{ n: 1, type: "flip", index: 3 }]), keys.nextLogHash(Buffer.alloc(32), actions));
  assert.equal(canonicalJson({ b: [1, { d: null, c: "x" }], a: true }), '{"a":true,"b":[1,{"c":"x","d":null}]}');
});

test("a sealed state opens only for the same round, step, level, version and log", () => {
  const round = { gameId: "robo-pairs", levelId: "trainee", n: 3, state: { cards: [{ id: 0, face: "gear" }], shuffleSeed: 123456 }, hidden: null };
  const sealed = keys.sealState(1, ID, meta(), round);
  assert.deepEqual(keys.openState(1, ID, meta(), sealed), round);
  assert.equal(sealed.length, 12 + Buffer.byteLength(JSON.stringify(round)) + 16);
  assert.ok(!sealed.includes(Buffer.from("gear")) && !sealed.includes(Buffer.from("shuffleSeed")), "the stored bytes are not readable");
  assert.notDeepEqual(keys.sealState(1, ID, meta(), round), sealed, "a fresh nonce each time");
  // Substitution: the same bytes presented in any other place are refused.
  assert.ok(rejects(() => keys.openState(1, OTHER_ID, meta(), sealed)), "another round");
  assert.ok(rejects(() => keys.openState(1, ID, meta({ n: 2 }), sealed)), "another step");
  assert.ok(rejects(() => keys.openState(1, ID, meta({ levelId: "legend" }), sealed)), "another level");
  assert.ok(rejects(() => keys.openState(1, ID, meta({ gameId: "robo-recall" }), sealed)), "another game");
  assert.ok(rejects(() => keys.openState(1, ID, meta({ logHash: Buffer.alloc(32, 2) }), sealed)), "another log");
  // Integrity: any single changed bit is refused.
  for (const at of [0, 11, 12, Math.floor(sealed.length / 2), sealed.length - 17, sealed.length - 1]) {
    const changed = Buffer.from(sealed); changed[at] ^= 0x01;
    assert.ok(rejects(() => keys.openState(1, ID, meta(), changed)), `bit flip at byte ${at}`);
  }
  assert.ok(rejects(() => keys.openState(1, ID, meta(), sealed.subarray(0, 20))));
  assert.ok(rejects(() => keys.openState(2, ID, meta(), sealed)), "an unknown key version");
  assert.ok(rejects(() => keys.roundKey(1, "not-a-round-id")));
  // Another secret cannot open it.
  const other = createRoundKeys({ secrets: { 1: "another-fixture-secret-of-at-least-32-bytes" }, current: 1 });
  assert.ok(rejects(() => other.openState(1, ID, meta(), sealed)));
});

test("the keys are not created from a missing or short secret (fail closed)", () => {
  assert.throws(() => createRoundKeys({ secrets: {}, current: 1 }), /not configured/);
  assert.throws(() => createRoundKeys({ secrets: { 1: "too short" }, current: 1 }), /at least 32 bytes/);
  assert.throws(() => createRoundKeys({ secrets: { 2: SECRET }, current: 1 }), /not configured/);
  assert.throws(() => createRoundKeys({ secrets: { 1: SECRET }, current: 0 }), /whole number/);
  assert.equal(loadRoundKeys({}), null);
  assert.equal(loadRoundKeys({ ROUND_CONTENT_SECRET: "short" }), null);
  assert.equal(loadRoundKeys({ ROUND_CONTENT_SECRET: SECRET, ROUND_CONTENT_KEY_VERSION: "0" }), null);
  assert.equal(loadRoundKeys({ ROUND_CONTENT_SECRET: SECRET, ROUND_CONTENT_KEY_VERSION: "x" }), null);
  assert.equal(loadRoundKeys({ ROUND_CONTENT_SECRET: SECRET, ROUND_CONTENT_KEY_VERSION: "2", ROUND_CONTENT_SECRET_PREVIOUS: "short" }), null);
  const loaded = loadRoundKeys({ ROUND_CONTENT_SECRET: SECRET });
  assert.equal(loaded.current, 1);
  assert.deepEqual(loaded.roundKey(1, ID), keys.roundKey(1, ID));
  const rotated = loadRoundKeys({ ROUND_CONTENT_SECRET: "the-next-fixture-secret-of-at-least-32-bytes", ROUND_CONTENT_KEY_VERSION: "2", ROUND_CONTENT_SECRET_PREVIOUS: SECRET });
  assert.equal(rotated.current, 2);
  assert.ok(rotated.knows(1) && rotated.knows(2) && !rotated.knows(3));
  assert.deepEqual(rotated.roundKey(1, ID), keys.roundKey(1, ID), "the previous version still derives the same keys");
});
