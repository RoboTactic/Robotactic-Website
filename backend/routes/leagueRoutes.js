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
    GET  /availability                        → 200 { available } (the League is configured on this server; no cookie needed)
    GET  /status                              → 200 { levels: [{ game, level, attemptsLeft, best, openRound }] }
    GET  /board?game=&level=                  → 200 { game, level, publishedAt, windowState, publishTime, rows: [{ place, nickname, hidden, deleted,
                                                points, playTimeMs, movement, you }], you }
                                                one game at one of the five levels (required: there is no all-levels board), from the
                                                latest daily copy, taken at the schedule's publication time (publishTime, Riyadh; migrations
                                                023, 025, 026): places up to 10, all ties at 10th
                                                included; public, nicknames only; `you` is this device's player's row even below
    GET  /standing?game=                      → 200 { game, publishedAt, publishTime, status: ok | no_player | not_published | no_result,
                                                place, totalPoints, playTimeMs, levelsPlayed, movement }
                                                this device's player's own overall place and game total in the same copy (OD-2);
                                                never another player's
    POST /rounds               { game, level }  → 201 the round's first view, { roundId, league: { attemptsLeft } }
    GET  /rounds/:roundId                     → 200 the round again, { league: { status, points, playTimeMs, reason } }
    POST /rounds/:roundId/actions { actions, rttMs? } → 200 the next view; at the end, { league: { status, points, playTimeMs, reason } }
  Without PLAYER_IDENTITY_SECRET or ROUND_CONTENT_SECRET every route answers 503 unavailable. The
  competition itself stays closed until an operator sets its window (migration 021). No-store responses.
*/
function createLeagueRoutes({ pool, corsOrigins, identitySecret, roundKeys, poolKeys = null, now, readLimiter = null }) {
  const router = express.Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  // 600 reads a minute per network (G.2 decision 7), before anything else: 429 rate_limited, Retry-After 60.
  if (readLimiter) router.use((request, _response, next) => {
    if ((request.method === "GET" || request.method === "HEAD") && !readLimiter.take(request.ip)) return next(leagueError("rate_limited"));
    next();
  });
  // Whether the League is configured on this server (G.2 decision 4): the website shows League screens only when
  // its build flag is on AND this answers true, so a partial configuration is never exposed. No player data.
  router.get("/availability", (_request, response) => { response.json({ available: Boolean(identitySecret && roundKeys) }); });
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
      const { game, level } = request.query;
      if (!GAMES.includes(game) || !LEVELS.includes(level)) throw leagueError("bad_request");
      const [latest, rows] = await Promise.all([boards.latestPublication(pool), boards.publishedBoard(pool, { game, level, deviceHash: device(request) })]);
      response.json({ game, level, publishedAt: latest.publishedAt, windowState: latest.windowState, publishTime: latest.publishTime,
        rows: rows.filter((row) => row.place <= 10), you: rows.find((row) => row.you) ?? null });
    }));
    router.get("/standing", handle(async (request, response) => {
      const { game } = request.query;
      if (!GAMES.includes(game)) throw leagueError("bad_request");
      const [latest, mine] = await Promise.all([boards.latestPublication(pool), boards.standing(pool, { game, deviceHash: device(request) })]);
      response.json({ game, publishedAt: latest.publishedAt, publishTime: latest.publishTime, ...mine });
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
