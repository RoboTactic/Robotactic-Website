const { createHmac, randomUUID } = require("node:crypto");
const { roundProtocolError } = require("../config/roundErrors");
const { RoundStateError } = require("./roundKeys");
const { PoolRecordError } = require("./circuitPoolKeys");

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

  and, for Circuit Rush Master and Legend (stage B), a board pool:
    reserveBoard({ ownerKey, roundId, levelId, pick, keyIds }) → { boardId, keyId, level, dedupTag, iv, ct, lowWater }
    createCircuit({ …create's fields, boardId })      opens the round on exactly that reservation
    quarantineBoard({ ownerKey, roundId, levelId, boardId, reason })

  Every operation takes an optional `context` that the service passes to the store untouched (the
  League store keeps its request's device and server clock there). A store may also offer
    prepareActions(stored, round, actions, context) → actions   (before the engine applies them)
  and receives, as commit's second argument, { previous, next, response, context, draw }.

  Circuit Rush Master and Legend never build a board on the server (it can take seconds): they take a
  pre-built, encrypted board from the pool, decrypt it with the pool key and check it against the rules
  before use. A record that fails is set aside and another is reserved. There is no fallback.

  Scope: not routed yet. `ownerKey` is an opaque 64-hex owner (the arcade session's hash). Identity,
  attempts, scoring and timing come in later stages.
*/
const PROTOCOL = "rt-round-v1";
const OWNER = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let engine;
const loadEngine = () => (engine ??= import("../../frontend/src/arcade/protocol/roundEngine.js"));
let poolRules;
const loadPoolRules = () => (poolRules ??= import("../../frontend/src/arcade/protocol/circuitPool.js"));
const POOL_LEVELS = Object.freeze(["master", "legend"]);
const POOL_ATTEMPTS = 3;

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
  const boards = new Map();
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
    // A minimal board pool (unit tests): single use, one unopened reservation per owner, usable keys only.
    addBoards(records) { for (const record of records) boards.set(record.boardId, { ...record, reservedRound: null, reservedOwner: null, openedAt: null, quarantined: null }); },
    async reserveBoard({ ownerKey, roundId, levelId, pick, keyIds }) {
      const mine = [...boards.values()].find((b) => b.reservedRound === roundId && b.reservedOwner === ownerKey && !b.openedAt && !b.quarantined && b.level === levelId);
      if (mine) return { ...mine, lowWater: false };
      if ([...boards.values()].some((b) => b.reservedOwner === ownerKey && !b.openedAt)) throw roundProtocolError("too_many_rounds");
      const free = [...boards.values()].filter((b) => b.level === levelId && !b.reservedRound && !b.quarantined);
      const usable = free.filter((b) => keyIds.includes(b.keyId)).sort((a, b) => (a.pick < pick) - (b.pick < pick) || a.pick - b.pick);
      if (!usable.length) throw roundProtocolError(free.length ? "pool_key_unavailable" : "pool_exhausted");
      Object.assign(usable[0], { reservedRound: roundId, reservedOwner: ownerKey });
      return { ...usable[0], lowWater: usable.length - 1 < 2 };
    },
    async createCircuit({ boardId, roundId, ownerKey, ...rest }) {
      const board = boards.get(boardId);
      if (!board || board.reservedRound !== roundId || board.reservedOwner !== ownerKey || board.openedAt || board.quarantined) throw roundProtocolError("round_not_found");
      const created = await this.create({ roundId, ownerKey, gameId: "circuit-rush", ...rest });
      board.openedAt = now();
      rounds.get(roundId).boardId = boardId;
      return created;
    },
    async quarantineBoard({ ownerKey, roundId, boardId, reason }) {
      const board = boards.get(boardId);
      if (!board || board.reservedRound !== roundId || board.reservedOwner !== ownerKey || board.openedAt) throw roundProtocolError("round_not_found");
      Object.assign(board, { quarantined: reason, reservedRound: null, reservedOwner: null });
    },
    size: () => rounds.size,
    inspect: (roundId) => rounds.get(roundId) ?? null, // tests only: the stored record, as a database reader would see it
    board: (boardId) => boards.get(boardId) ?? null, // tests only
  };
}

/*
  keys: createRoundKeys(...) (services/roundKeys.js). Required: without a server secret there is no
  round service (fail closed).
  poolKeys: createPoolKeys(...) (services/circuitPoolKeys.js), or null: Circuit Master and Legend are
  then unavailable (content_unavailable); every other game and level is unaffected.
  onPoolEvent({ type, levelId, reason }): optional, for operational alerts ('low_water', 'quarantined').
  It never receives a board, a key or a round id.
*/
function createRoundProtocolService({ store, keys, poolKeys = null, newId = randomUUID, onPoolEvent = () => {} } = {}) {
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
  async function opened(ownerKey, roundId, context) {
    const stored = await store.load(readOwner(ownerKey), readId(roundId), context);
    if (!keys.knows(stored.keyVersion)) throw roundProtocolError("round_expired"); // its secret was rotated out
    const meta = { gameId: stored.gameId, levelId: stored.levelId, n: stored.n, logHash: stored.logHash };
    const round = keys.openState(stored.keyVersion, roundId, meta, stored.stateEnc);
    if (round.n !== stored.n || round.gameId !== stored.gameId || round.levelId !== stored.levelId) throw new RoundStateError("state does not match its row");
    return { stored, round, draw: drawFor(keys.roundKey(stored.keyVersion, roundId), stored.gameId, stored.levelId) };
  }

  /*
    A pool board for a Circuit Master or Legend round: reserve, decrypt, check. A record that fails is
    set aside (quarantined) and another is reserved, at most POOL_ATTEMPTS times. → { boardId, board }.
  */
  async function poolBoard(ownerKey, roundId, levelId, draw, context) {
    const keyIds = poolKeys ? poolKeys.usableKeyIds() : [];
    if (!keyIds.length) throw roundProtocolError("content_unavailable");
    const { readPoolBoard } = await loadPoolRules();
    for (let attempt = 0; attempt < POOL_ATTEMPTS; attempt += 1) {
      const record = await store.reserveBoard({ ownerKey, roundId, levelId, pick: draw("board", 0), keyIds }, context);
      if (record.lowWater) onPoolEvent({ type: "low_water", levelId });
      let reason;
      try {
        const read = readPoolBoard(levelId, poolKeys.decrypt(record));
        if (read.board) return { boardId: record.boardId, board: read.board };
        reason = read.reason;
      } catch (error) {
        if (!(error instanceof PoolRecordError)) throw error;
        reason = error.reason;
      }
      await store.quarantineBoard({ ownerKey, roundId, levelId, boardId: record.boardId, reason }, context);
      onPoolEvent({ type: "quarantined", levelId, reason });
    }
    throw roundProtocolError("content_unavailable");
  }

  const poolCodes = ["pool_exhausted", "pool_key_unavailable", "pool_day_limit"];

  return {
    async open(ownerKey, gameId, levelId, context = {}) {
      readOwner(ownerKey);
      if (typeof gameId !== "string" || typeof levelId !== "string") throw roundProtocolError("bad_request");
      return run(async () => {
        const { openRound } = await loadEngine();
        const roundId = readId(newId());
        const version = keys.current;
        const draw = drawFor(keys.roundKey(version, roundId), gameId, levelId);
        const fromPool = gameId === "circuit-rush" && POOL_LEVELS.includes(levelId);
        let pooled = null;
        if (fromPool) {
          try {
            pooled = await poolBoard(ownerKey, roundId, levelId, draw, context);
          } catch (error) {
            // The pool's reasons are for operators; a player only learns that the level is unavailable.
            if (poolCodes.includes(error.roundCode)) { onPoolEvent({ type: error.roundCode, levelId }); throw roundProtocolError("content_unavailable"); }
            throw error;
          }
        }
        let first;
        try {
          first = openRound(gameId, levelId, draw, pooled ? { board: pooled.board } : {});
        } catch (error) {
          if (error?.name === "RoundProtocolError") throw error;
          throw roundProtocolError("content_unavailable");
        }
        const logHash = keys.initialLogHash(roundId);
        const stateEnc = keys.sealState(version, roundId, { gameId, levelId, n: 0, logHash }, first.round);
        const row = { roundId, ownerKey, gameId, levelId, keyVersion: version, stateEnc, logHash, revealItems: revealItemsOf(first.response) };
        if (pooled) await store.createCircuit({ ...row, boardId: pooled.boardId }, context);
        else await store.create(row, context);
        return { roundId, ...first.response };
      });
    },

    async play(ownerKey, roundId, actions, context = {}) {
      return run(async () => {
        const { playActions } = await loadEngine();
        const { stored, round, draw } = await opened(ownerKey, roundId, context);
        if (store.prepareActions && Array.isArray(actions)) actions = await store.prepareActions(stored, round, actions, context);
        const next = playActions(round, actions, draw);
        const logHash = keys.nextLogHash(stored.logHash, actions);
        const meta = { gameId: stored.gameId, levelId: stored.levelId, n: next.round.n, logHash };
        const stateEnc = keys.sealState(stored.keyVersion, roundId, meta, next.round);
        // Compare-and-set: if another request moved the round on meanwhile, the store refuses this batch.
        await store.commit({ ownerKey, roundId, expectedN: stored.n, stateEnc, logHash, actions,
          revealItems: revealItemsOf(next.response), done: next.round.done, result: next.round.done ? next.response.result : null },
        { previous: round, next: next.round, response: next.response, context, draw });
        return { roundId, ...next.response };
      });
    },

    async view(ownerKey, roundId, context = {}) {
      return run(async () => {
        const { viewRound } = await loadEngine();
        const { round } = await opened(ownerKey, roundId, context);
        return { roundId, ...viewRound(round) };
      });
    },
  };
}

module.exports = { createRoundProtocolService, createMemoryRoundStore, roundProtocolError, drawFor, PROTOCOL };
