const { createHmac, randomUUID } = require("node:crypto");
const { roundProtocolError } = require("../config/roundErrors");
const { RoundStateError } = require("./roundKeys");

/*
  Server-held round content (COMPETITIVE-LEAGUE-DESIGN.md C80; RELEASE-PLAN.md stages 2 and A).
  A round's content comes from sub-seeds HMAC-SHA256(round key, protocol | game | level | label | index).
  The round key is derived on every request from the server secret and the round's id (roundKeys.js);
  it is never stored and never returned. The games' own rules run the round
  (frontend/src/arcade/protocol/roundEngine.js, imported as is), and a response carries only what the
  screen needs at that moment.

  The round itself lives in a store, encrypted:
    createPostgresRoundStore(pool)   database/roundRepository.js — the durable store (migration 018)
    createMemoryRoundStore()         below — one process only, for unit tests

  A store offers:
    create({ roundId, ownerKey, gameId, levelId, keyVersion, stateEnc, logHash, revealItems })
    load(ownerKey, roundId)  → { gameId, levelId, n, keyVersion, logHash, stateEnc, done, result }
                               or round_not_found / round_expired (another owner's round is not found)
    commit({ ownerKey, roundId, expectedN, stateEnc, logHash, actions, revealItems, done, result })
                               writes only if the round is still at expectedN (compare-and-set), else
                               out_of_order: two requests that read the same round can never both apply

  Scope: not routed yet. `ownerKey` is an opaque 64-hex owner (the arcade session's hash). Identity,
  attempts, scoring and timing come in later stages.
*/
const PROTOCOL = "rt-round-v1";
const OWNER = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let engine;
const loadEngine = () => (engine ??= import("../../frontend/src/arcade/protocol/roundEngine.js"));

/* The content draw for one round: label + index → a 32-bit seed. Only this service can call it. */
function drawFor(key, gameId, levelId) {
  return (label, index) => createHmac("sha256", key).update(`${PROTOCOL}|${gameId}|${levelId}|${label}|${index}`).digest().readUInt32BE(0);
}

/* The names of the content a response reveals ('orbSeeds:7', 'orders:4'): what the reveal log keeps. */
const revealItemsOf = (response) => Object.entries(response.reveal || {})
  .flatMap(([group, items]) => Object.keys(items).map((index) => `${group}:${index}`));

/*
  Rounds in process memory, bounded and expired by time. For unit tests and a single process only: on
  Cloudflare Workers each isolate has its own memory, so the Postgres store is the one that is routed.
*/
function createMemoryRoundStore({ maxRounds = 10_000, lifetimeMs = 2 * 60 * 60 * 1000, now = Date.now } = {}) {
  const rounds = new Map();
  const live = (ownerKey, roundId) => {
    const record = rounds.get(roundId);
    if (!record || record.ownerKey !== ownerKey) throw roundProtocolError("round_not_found");
    if (record.expiresAt <= now()) throw roundProtocolError("round_expired");
    return record;
  };
  return {
    async create({ roundId, ownerKey, gameId, levelId, keyVersion, stateEnc, logHash, revealItems }) {
      for (const [id, record] of rounds) if (record.expiresAt <= now()) rounds.delete(id);
      if (rounds.has(roundId)) throw roundProtocolError("bad_request");
      if (rounds.size >= maxRounds) throw roundProtocolError("storage_full");
      const expiresAt = now() + lifetimeMs;
      rounds.set(roundId, { ownerKey, gameId, levelId, keyVersion, n: 0, logHash, stateEnc, done: false, result: null,
        createdAt: now(), expiresAt, batches: [], reveals: revealItems.length ? [{ at: now(), n: 0, items: revealItems }] : [] });
      return { expiresAt };
    },
    async load(ownerKey, roundId) {
      const { gameId, levelId, n, keyVersion, logHash, stateEnc, done, result, expiresAt } = live(ownerKey, roundId);
      return { gameId, levelId, n, keyVersion, logHash, stateEnc, done, result, expiresAt };
    },
    async commit({ ownerKey, roundId, expectedN, stateEnc, logHash, actions, revealItems, done, result }) {
      const record = live(ownerKey, roundId);
      if (record.done) throw roundProtocolError("round_complete");
      if (record.n !== expectedN) throw roundProtocolError("out_of_order");
      const n = expectedN + actions.length;
      rounds.set(roundId, { ...record, n, stateEnc, logHash, done, result,
        batches: [...record.batches, { firstN: expectedN + 1, lastN: n, actions }],
        reveals: revealItems.length ? [...record.reveals, { at: now(), n, items: revealItems }] : record.reveals });
      return { n };
    },
    size: () => rounds.size,
    inspect: (roundId) => rounds.get(roundId) ?? null, // tests only: the stored record, as a database reader would see it
  };
}

/*
  keys: createRoundKeys(...) (services/roundKeys.js). Required: without a server secret there is no
  round service (fail closed).
*/
function createRoundProtocolService({ store, keys, newId = randomUUID } = {}) {
  if (!keys || typeof keys.roundKey !== "function") throw new Error("The round service needs its keys.");
  if (!store) throw new Error("The round service needs a store.");
  const readOwner = (ownerKey) => { if (typeof ownerKey !== "string" || !OWNER.test(ownerKey)) throw roundProtocolError("bad_request"); return ownerKey; };
  const readId = (roundId) => { if (typeof roundId !== "string" || !UUID.test(roundId)) throw roundProtocolError("bad_request"); return roundId; };

  // Engine errors become service errors; a state that will not open is round_invalid; anything else is a fault.
  async function run(task) {
    const { RoundProtocolError } = await loadEngine();
    try {
      return await task();
    } catch (error) {
      if (error instanceof RoundProtocolError) throw roundProtocolError(error.code);
      if (error instanceof RoundStateError) throw roundProtocolError("round_invalid");
      throw error;
    }
  }

  // The stored round, opened: the engine's round, its content draw and what is needed to store the next step.
  async function opened(ownerKey, roundId) {
    const stored = await store.load(readOwner(ownerKey), readId(roundId));
    if (!keys.knows(stored.keyVersion)) throw roundProtocolError("round_expired"); // its secret was rotated out
    const meta = { gameId: stored.gameId, levelId: stored.levelId, n: stored.n, logHash: stored.logHash };
    const round = keys.openState(stored.keyVersion, roundId, meta, stored.stateEnc);
    if (round.n !== stored.n || round.gameId !== stored.gameId || round.levelId !== stored.levelId) throw new RoundStateError("state does not match its row");
    return { stored, round, draw: drawFor(keys.roundKey(stored.keyVersion, roundId), stored.gameId, stored.levelId) };
  }

  return {
    async open(ownerKey, gameId, levelId) {
      readOwner(ownerKey);
      if (typeof gameId !== "string" || typeof levelId !== "string") throw roundProtocolError("bad_request");
      return run(async () => {
        const { openRound } = await loadEngine();
        const roundId = readId(newId());
        const version = keys.current;
        let first;
        try {
          first = openRound(gameId, levelId, drawFor(keys.roundKey(version, roundId), gameId, levelId));
        } catch (error) {
          if (error?.name === "RoundProtocolError") throw error;
          throw roundProtocolError("content_unavailable");
        }
        const logHash = keys.initialLogHash(roundId);
        const stateEnc = keys.sealState(version, roundId, { gameId, levelId, n: 0, logHash }, first.round);
        await store.create({ roundId, ownerKey, gameId, levelId, keyVersion: version, stateEnc, logHash, revealItems: revealItemsOf(first.response) });
        return { roundId, ...first.response };
      });
    },

    async play(ownerKey, roundId, actions) {
      return run(async () => {
        const { playActions } = await loadEngine();
        const { stored, round, draw } = await opened(ownerKey, roundId);
        const next = playActions(round, actions, draw);
        const logHash = keys.nextLogHash(stored.logHash, actions);
        const meta = { gameId: stored.gameId, levelId: stored.levelId, n: next.round.n, logHash };
        const stateEnc = keys.sealState(stored.keyVersion, roundId, meta, next.round);
        // Compare-and-set: if another request moved the round on meanwhile, the store refuses this batch.
        await store.commit({ ownerKey, roundId, expectedN: stored.n, stateEnc, logHash, actions,
          revealItems: revealItemsOf(next.response), done: next.round.done, result: next.round.done ? next.response.result : null });
        return { roundId, ...next.response };
      });
    },

    async view(ownerKey, roundId) {
      return run(async () => {
        const { viewRound } = await loadEngine();
        const { round } = await opened(ownerKey, roundId);
        return { roundId, ...viewRound(round) };
      });
    },
  };
}

module.exports = { createRoundProtocolService, createMemoryRoundStore, roundProtocolError, drawFor, PROTOCOL };
