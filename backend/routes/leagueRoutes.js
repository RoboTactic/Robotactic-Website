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
    GET  /availability                        → 200 { available, open, startsAt, endsAt } (configured on this server; the competition is running now; its dates, null until set; no cookie needed)
    GET  /me                                  → 200 { player: null | { nickname, best: { place, game, level } | null, today: { <game>: { used, best } },
                                                streak, bestStreak, perfectRounds } } this device's player's own card (migration 032)
    GET  /status                              → 200 { levels: [{ game, level, attemptsLeft, best, openRound }] }
    GET  /board?game=&level=                  → 200 { game, level, publishedAt, windowState, publishTime, rows: [{ place, nickname, hidden, deleted,
                                                points, playTimeMs, movement, you }], you }
                                                one game at one of the five levels (required; the game's total is /game-board), from the
                                                results as they are now (asOf), from the closing copy on from that copy (migration 031);
                                                movement against the latest daily copy (publishedAt): places up to 10, all ties at 10th
                                                included; public, nicknames only; `you` is this device's player's row even below
    GET  /game-board?game=                    → 200 { game, asOf, publishedAt, windowState, publishTime, rows: [{ place, nickname, hidden, deleted,
                                                points, playTimeMs, levelsPlayed, movement, you }], you }
                                                the website's leaderboard (migration 033): one game ranked by its total, the sum of
                                                each player's best result at each level (up to 5000), then total play time; places up
                                                to 10, ties at 10th included; live until the closing copy, then that copy, and once
                                                final the official copy with its frozen names: places 1–3 only (D45: places 4 and
                                                below are not published) and the caller's own row (publishedAt: when it became official)
    GET  /standing?game=                      → 200 { game, publishedAt, publishTime, status: ok | no_player | not_published | no_result,
                                                place, totalPoints, playTimeMs, levelsPlayed, movement }
                                                this device's player's own overall place and game total, ranked the same way (OD-2);
                                                never another player's
                                              Both also carry { results: live | closing_pending | provisional | final, publication:
                                                { kind: daily | closing, publishedAt }, finalizedAt } (F-2a, migration 029). After
                                                finalisation the standing is the official one; the level boards keep the closing copy.
    GET  /final?game=                         → 200 { game, results, finalizedAt, podium: [{ place, nickname, hidden, deleted, totalPoints,
                                                playTimeMs }] | null } the official podium (places 1–3, ties shared), only once final
    POST /rounds               { game, level }  → 201 the round's first view, { roundId, league: { attemptsLeft } }
    GET  /rounds/:roundId                     → 200 the round again, { league: { status, points, playTimeMs, reason } }
    POST /rounds/:roundId/actions { actions, rttMs? } → 200 the next view; at the end, { league: { status, points, playTimeMs, reason } }
  Without PLAYER_IDENTITY_SECRET or ROUND_CONTENT_SECRET every route answers 503 unavailable. The
  competition itself stays closed until an operator sets its window (migration 021). No-store responses.
*/
// The results' state for every board and standing response (F-2a, docs/league-f2a-decisions.md §3):
// live | closing_pending | provisional | final, the kind of copy the level boards show, and when results became official.
const resultsOf = (latest) => ({ results: latest.results, publication: { kind: latest.kind, publishedAt: latest.publishedAt }, finalizedAt: latest.finalizedAt });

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
  // `open`: the competition is running, so normal play counts. A database failure only means "not open".
  router.get("/availability", async (_request, response) => {
    const available = Boolean(identitySecret && roundKeys);
    const closed = { open: false, startsAt: null, endsAt: null };
    response.json({ available, ...(available ? await boards.competitionWindow(pool).catch(() => closed) : closed) });
  });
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
    router.get("/me", handle(async (request, response) => {
      const deviceHash = device(request);
      response.json({ player: deviceHash ? await boards.playerSummary(pool, { deviceHash, now: now ? now() : Date.now() }) : null });
    }));
    router.get("/board", handle(async (request, response) => {
      const { game, level } = request.query;
      if (!GAMES.includes(game) || !LEVELS.includes(level)) throw leagueError("bad_request");
      const [latest, rows] = await Promise.all([boards.latestPublication(pool), boards.publishedBoard(pool, { game, level, deviceHash: device(request) })]);
      response.json({ game, level, asOf: new Date(), publishedAt: latest.publishedAt, windowState: latest.windowState, publishTime: latest.publishTime,
        ...resultsOf(latest), rows: rows.filter((row) => row.place <= 10), you: rows.find((row) => row.you) ?? null });
    }));
    // The website's leaderboard (migration 033): one game by its total. After finalisation it is the official copy,
    // places 1–3 only (D45), with the caller's own row.
    router.get("/game-board", handle(async (request, response) => {
      const { game } = request.query;
      if (!GAMES.includes(game)) throw leagueError("bad_request");
      const [latest, rows] = await Promise.all([boards.latestPublication(pool), boards.publishedGameBoard(pool, { game, deviceHash: device(request) })]);
      response.json({ game, asOf: new Date(), publishedAt: latest.results === "final" ? latest.finalizedAt : latest.publishedAt, windowState: latest.windowState,
        publishTime: latest.publishTime, ...resultsOf(latest), rows: rows.filter((row) => row.place <= (latest.results === "final" ? 3 : 10)), you: rows.find((row) => row.you) ?? null });
    }));
    // The official results of one game (F-2a, migration 029; D45): its podium, places 1–3 with ties shared, frozen
    // names. Before finalisation: no podium (the closing copy is provisional and never shows one).
    router.get("/final", handle(async (request, response) => {
      const { game } = request.query;
      if (!GAMES.includes(game)) throw leagueError("bad_request");
      const latest = await boards.latestPublication(pool);
      const podium = latest.results === "final" ? await boards.finalPodium(pool, { game }) : null;
      response.json({ game, results: latest.results, finalizedAt: latest.finalizedAt, podium });
    }));
    router.get("/standing", handle(async (request, response) => {
      const { game } = request.query;
      if (!GAMES.includes(game)) throw leagueError("bad_request");
      const [latest, mine] = await Promise.all([boards.latestPublication(pool), boards.standing(pool, { game, deviceHash: device(request) })]);
      // After finalisation the player's own place is the official one (the official copy), dated by finalisation.
      response.json({ game, publishedAt: latest.results === "final" ? latest.finalizedAt : latest.publishedAt, publishTime: latest.publishTime,
        ...resultsOf(latest), ...mine });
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
