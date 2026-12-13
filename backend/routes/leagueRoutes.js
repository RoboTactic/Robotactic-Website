const express = require("express");
const { createLeagueService, GAMES, LEVELS } = require("../services/leagueService");
const boards = require("../database/leagueBoardRepository");
const { leagueError } = require("../config/leagueErrors");
const { createIdentityKeys, DEVICE_COOKIE } = require("../services/playerIdentity");
const { requireTrustedOrigin } = require("../middleware/requireTrustedOrigin");
const { logServerError } = require("../middleware/errorHandler");

/*
  Competitive League rounds (RELEASE-PLAN.md stage D), under /api/arcade/league. Every route needs the
  League player's device cookie (stage C); the database finds the player from it.
    GET  /status                              → 200 { levels: [{ game, level, attemptsLeft, best, openRound }] }
    GET  /board?game=&level=                  → 200 { game, level, rows: [{ place, nickname, hidden, points, playTimeMs, you }], you }
                                                the Top 10 of a game at a level, or over all levels (level=all); public, nicknames only;
                                                `you` is this device's player's place even below the Top 10 (no cookie: null)
    POST /rounds               { game, level }  → 201 the round's first view, { roundId, league: { attemptsLeft } }
    GET  /rounds/:roundId                     → 200 the round again, { league: { status, points, playTimeMs, reason } }
    POST /rounds/:roundId/actions { actions, rttMs? } → 200 the next view; at the end, { league: { status, points, playTimeMs, reason } }
  Without PLAYER_IDENTITY_SECRET or ROUND_CONTENT_SECRET every route answers 503 unavailable. The
  competition itself stays closed until an operator sets its window (migration 021). No-store responses.
*/
const BOARD_SIZE = 10; // C49: a leaderboard shows the Top 10

function createLeagueRoutes({ pool, corsOrigins, identitySecret, roundKeys, poolKeys = null, now }) {
  const router = express.Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  if (!identitySecret || !roundKeys) {
    router.use((_request, _response, next) => next(leagueError("unavailable")));
  } else {
    const identity = createIdentityKeys(identitySecret);
    const service = createLeagueService({ pool, keys: roundKeys, poolKeys, ...(now ? { now } : {}) });
    const verifyOrigin = requireTrustedOrigin(corsOrigins);
    const checkOrigin = (request, response, next) => verifyOrigin(request, response, (error) => next(error ? leagueError("origin_not_allowed") : undefined));
    const device = (request) => identity.readDevice(request.cookies?.[DEVICE_COOKIE]);
    const handle = (task) => async (request, response, next) => { try { await task(request, response); } catch (error) { next(error); } };

    router.get("/status", handle(async (request, response) => { response.json(await service.status(device(request))); }));
    router.get("/board", handle(async (request, response) => {
      const { game, level = "all" } = request.query;
      if (!GAMES.includes(game) || (level !== "all" && !LEVELS.includes(level))) throw leagueError("bad_request");
      const rows = await boards.board(pool, { game, level: level === "all" ? null : level, deviceHash: device(request), limit: BOARD_SIZE });
      response.json({ game, level, rows: rows.filter((row) => row.place <= BOARD_SIZE), you: rows.find((row) => row.you) ?? null });
    }));
    router.post("/rounds", checkOrigin, handle(async (request, response) => {
      response.status(201).json(await service.open(device(request), request.body));
    }));
    router.get("/rounds/:roundId", handle(async (request, response) => {
      response.json(await service.view(device(request), request.params.roundId));
    }));
    router.post("/rounds/:roundId/actions", checkOrigin, handle(async (request, response) => {
      response.json(await service.play(device(request), request.params.roundId, request.body));
    }));
  }
  // Unknown failures become 503 unavailable; only safe codes are logged, never a body.
  router.use((error, request, response, _next) => {
    if (!error?.roundCode) {
      logServerError(error, request);
      error = leagueError("unavailable");
    }
    if (error.roundCode === "rate_limited") response.set("Retry-After", "60");
    response.status(error.statusCode).json({ code: error.roundCode, message: error.message });
  });
  return router;
}

module.exports = { createLeagueRoutes };
