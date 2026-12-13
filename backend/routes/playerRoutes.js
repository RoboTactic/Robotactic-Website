const express = require("express");
const service = require("../services/playerService");
const { playerError } = require("../config/playerErrors");
const { createIdentityKeys, deviceCookieOptions, DEVICE_COOKIE } = require("../services/playerIdentity");
const { requireTrustedOrigin } = require("../middleware/requireTrustedOrigin");
const { logServerError } = require("../middleware/errorHandler");

/*
  League players (RELEASE-PLAN.md stage C), under /api/arcade/players:
    POST /           { nickname }              → 201 { player: { nickname }, playerCode }  (the only time the code is sent)
    GET  /me                                   → 200 { player: { nickname } } | 404 player_not_found
    POST /restore    { nickname, playerCode }  → 200 { player: { nickname } } | 401 restore_failed
    POST /forget                               → 204 (this device no longer holds the player)
  Without PLAYER_IDENTITY_SECRET every route answers 503 unavailable. Every response is no-store.
*/
function createPlayerRoutes({ pool, corsOrigins, identitySecret }) {
  const router = express.Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  if (!identitySecret) {
    router.use((_request, _response, next) => next(playerError("unavailable")));
  } else {
    const identity = createIdentityKeys(identitySecret);
    const verifyOrigin = requireTrustedOrigin(corsOrigins);
    const checkOrigin = (request, response, next) => verifyOrigin(request, response, (error) => next(error ? playerError("origin_not_allowed") : undefined));
    const device = (request) => identity.readDevice(request.cookies?.[DEVICE_COOKIE]);
    // A device for this request: the valid cookie's, or a new one (set on the response).
    const ensureDevice = (request, response) => {
      const hash = device(request);
      if (hash) return hash;
      const created = identity.newDevice();
      response.cookie(DEVICE_COOKIE, created.cookie, deviceCookieOptions());
      return created.hash;
    };
    const network = (request) => identity.networkKey(request.ip);
    const handle = (task) => async (request, response, next) => { try { await task(request, response); } catch (error) { next(error); } };

    router.post("/", checkOrigin, handle(async (request, response) => {
      const created = await service.create(pool, identity, { deviceHash: ensureDevice(request, response), networkKey: network(request) }, request.body);
      response.status(201).json(created);
    }));
    router.get("/me", handle(async (request, response) => {
      response.json(await service.current(pool, device(request)));
    }));
    router.post("/restore", checkOrigin, handle(async (request, response) => {
      response.json(await service.restore(pool, identity, { deviceHash: ensureDevice(request, response), networkKey: network(request) }, request.body));
    }));
    router.post("/forget", checkOrigin, handle(async (request, response) => {
      await service.forget(pool, device(request));
      response.status(204).end();
    }));
  }
  // Unknown failures become 503 unavailable; only safe codes are logged (never a body, so never a code).
  router.use((error, request, response, _next) => {
    if (!error?.playerCode) {
      logServerError(error, request);
      error = playerError("unavailable");
    }
    if (error.playerCode === "rate_limited") response.set("Retry-After", "3600");
    response.status(error.statusCode).json({ code: error.playerCode, message: error.message });
  });
  return router;
}

module.exports = { createPlayerRoutes };
