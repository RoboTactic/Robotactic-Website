const { createRoundProtocolService } = require("./roundProtocolService");
const { leagueError } = require("../config/leagueErrors");
const repository = require("../database/leagueRepository");

/*
  Competitive League rounds (RELEASE-PLAN.md stage D). A League round is a server-held round
  (roundProtocolService, migration 018) stored through the League functions of migration 021, so that
  it belongs to the player of the requesting device, counts as one of the rounds left (weekly rule) at its
  level (C59), ends the player's other open round (decision 9), and is timed and scored by the server:
    - every action is replayed by the games' own rules (the round engine); the device never sends a
      score, a result or a time the server trusts;
    - times come from this server's clock at each request's arrival (C76; leagueTiming.js);
    - points are league-v1 for five games and 1000 × score ÷ maximum for Robo Snake (leagueScoring.js);
    - the result and the player's best (C26) are written in the same transaction as the last batch.
  Practice never reaches this file: its screens and its storage are unchanged.

  The round service is given this file's store; `ownerKey` is the device hash (the database resolves
  the player and its owner key from it, so a round is reachable only from the device holding the player).
*/
const GAMES = Object.freeze(["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake"]);
const LEVELS = Object.freeze(["trainee", "engineer", "expert", "master", "legend"]);
const OPEN_REFUSALS = Object.freeze({ no_player: "player_not_found", competition_closed: "competition_closed",
  attempts_exhausted: "attempts_exhausted", rate_limited: "rate_limited" });
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnly = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const iso = repository.iso;

let protocol;
const loadProtocol = () => (protocol ??= Promise.all([
  import("../../frontend/src/arcade/protocol/leagueTiming.js"),
  import("../../frontend/src/arcade/protocol/roundGames.js"),
]).then(([timing, games]) => ({ ...timing, ROUND_GAMES: games.ROUND_GAMES })));

/* The round store of League rounds: the round service's store interface over migration 021. */
function createLeagueStore(pool, { rttCapMs }) {
  const refuse = (status) => { throw leagueError(OPEN_REFUSALS[status] || "unavailable"); };
  async function open(row, boardId, context) {
    const opened = await repository.openLeagueRound(pool, { ...row, deviceHash: context.deviceHash, boardId: boardId ?? null, now: context.now });
    if (opened.status !== "opened") refuse(opened.status);
    context.out.attemptsLeft = opened.attemptsLeft;
    context.out.expiresAt = opened.expiresAt;
    return { expiresAt: opened.expiresAt };
  }
  return {
    create: (row, context) => open(row, null, context),
    createCircuit: (row, context) => open(row, row.boardId, context),
    async reserveBoard({ roundId, levelId, pick, keyIds }, context) {
      const record = await repository.reserveLeagueBoard(pool, { deviceHash: context.deviceHash, roundId, levelId, pick, keyIds, now: context.now });
      if (record.status !== "reserved") refuse(record.status);
      return record;
    },
    quarantineBoard: ({ roundId, levelId, boardId, reason }, context) =>
      repository.quarantineLeagueBoard(pool, { deviceHash: context.deviceHash, roundId, levelId, boardId, reason }),
    async load(_ownerKey, roundId, context) {
      const { stored, league } = await repository.loadLeagueRound(pool, { deviceHash: context.deviceHash, roundId });
      context.league = { ...league, expiresAt: stored.expiresAt };
      return stored;
    },
    // Factory's timed belts: fit progress and belt moves against the server's belt clock (decision 8).
    async prepareActions(stored, round, actions, context) {
      if (stored.gameId !== "robo-factory" || context.league.status !== "open") return actions;
      const { prepareFactoryActions } = await loadProtocol();
      const prepared = prepareFactoryActions({ levelId: stored.levelId, state: round.state, actions, timing: context.league.timing, receivedAt: context.now });
      if (prepared.error) throw leagueError("bad_action");
      context.flags = prepared.flags;
      return prepared.actions;
    },
    async commit(batch, { previous, next, context, draw }) {
      if (context.league.status !== "open") throw leagueError("round_complete");
      const { advanceTiming, finalizeRound, ROUND_GAMES } = await loadProtocol();
      const game = ROUND_GAMES[previous.gameId];
      const step = (state, raw) => game.step(state, game.read(raw, state), previous, draw);
      const timing = advanceTiming({ gameId: previous.gameId, levelId: previous.levelId, previousState: previous.state, actions: batch.actions,
        step, timing: context.league.timing, receivedAt: context.now, rttMs: context.rttMs });
      timing.flags.push(...(context.flags || []));
      const final = batch.done
        ? finalizeRound({ gameId: previous.gameId, levelId: previous.levelId, state: next.state, timing,
          issuedAt: context.league.issuedAt, endedAt: context.now, rttCapMs })
        : null;
      const league = {
        startedAt: iso(timing.startedAt), contactAt: iso(timing.contactAt), pausedMs: timing.pausedMs, pausedSince: iso(timing.pausedSince),
        minRttMs: timing.minRttMs, shownMs: timing.shownMs, mechMs: timing.mechMs, flags: [...new Set(timing.flags)],
        ...(final ? { final: { status: final.status, points: final.points, playTimeMs: final.playTimeMs, elapsedMs: final.elapsedMs,
          metrics: final.metrics, reason: final.reason, endedAt: iso(final.endedAt) } } : {}),
      };
      const committed = await repository.commitLeagueBatch(pool, { ...batch, deviceHash: context.deviceHash, league });
      if (committed.status !== "applied") throw leagueError(committed.status === "rate_limited" ? "rate_limited" : "unavailable");
      if (final) {
        const status = committed.resultStatus;
        context.out.result = { status, points: status === "completed" ? final.points : null, playTimeMs: final.playTimeMs,
          reason: status === "completed" ? null : (committed.resultReason ?? final.reason) };
      }
      return { n: committed.n };
    },
  };
}

/*
  pool: the database pool (per request on Workers). keys: createRoundKeys(...). poolKeys: Circuit pool
  keys or null. now(): the server clock in ms. rttCapMs: the C76 cap of the network correction.
*/
function createLeagueService({ pool, keys, poolKeys = null, now = Date.now, rttCapMs = 150, onPoolEvent } = {}) {
  const store = createLeagueStore(pool, { rttCapMs });
  const rounds = createRoundProtocolService({ store, keys, poolKeys, onPoolEvent });
  const context = (deviceHash, extra = {}) => {
    if (!deviceHash) throw leagueError("player_not_found");
    return { deviceHash, now: now(), out: {}, ...extra };
  };
  // A browser-measured round trip of its previous request: it can only lower the play time it is given by up to the cap.
  const readRtt = (value) => (value === undefined ? null : Number.isInteger(value) && value >= 0 && value <= 60_000 ? value : undefined);

  return {
    /* body { game, level } → 201 the round's first view and roundId; league: { status, attemptsLeft at this level, expiresAt }. */
    async open(deviceHash, body) {
      if (!isPlainObject(body) || !hasOnly(body, ["game", "level"]) || !GAMES.includes(body.game) || !LEVELS.includes(body.level)) throw leagueError("bad_request");
      const ctx = context(deviceHash);
      const opened = await rounds.open(deviceHash, body.game, body.level, ctx);
      return { ...opened, league: { status: "open", attemptsLeft: ctx.out.attemptsLeft, expiresAt: iso(ctx.out.expiresAt) } };
    },

    /* body { actions, rttMs? } → the next view; at the end, league: { status, points, playTimeMs, reason }. */
    async play(deviceHash, roundId, body) {
      if (!isPlainObject(body) || !hasOnly(body, ["actions", "rttMs"])) throw leagueError("bad_request");
      const rttMs = readRtt(body.rttMs);
      if (rttMs === undefined) throw leagueError("bad_request");
      const ctx = context(deviceHash, { rttMs });
      const played = await rounds.play(deviceHash, roundId, body.actions, ctx);
      return ctx.out.result ? { ...played, league: ctx.out.result } : played;
    },

    /* The round again (after a reload or a lost connection), with its League status. */
    async view(deviceHash, roundId) {
      const ctx = context(deviceHash);
      const viewed = await rounds.view(deviceHash, roundId, ctx);
      const { status, points, playTimeMs, reason, expiresAt } = ctx.league;
      return { ...viewed, league: { status, points, playTimeMs, reason, expiresAt: iso(expiresAt) } };
    },

    /* The rounds left (the weekly rule, migration 034: used is 5 minus them) and the player's bests, per game and level; the open round if any. */
    async status(deviceHash) {
      const ctx = context(deviceHash);
      const rows = await repository.leagueStatus(pool, { deviceHash, now: ctx.now });
      if (!rows.length) throw leagueError("player_not_found");
      return {
        levels: rows.map((row) => ({ game: row.game, level: row.level, attemptsLeft: Math.max(0, 5 - row.used),
          best: row.best_points === null ? null : { points: row.best_points, playTimeMs: row.best_play_time_ms }, openRound: row.open_round })),
      };
    },
  };
}

module.exports = { createLeagueService, createLeagueStore, GAMES, LEVELS };
