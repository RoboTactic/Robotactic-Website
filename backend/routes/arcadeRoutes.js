const express = require("express");
const { createFaceLabController } = require("../controllers/faceLabController");
const { arcadeSession } = require("../middleware/arcadeSession");
const { createArcadeLimiter } = require("../middleware/rateLimitArcade");
const { requireTrustedOrigin } = require("../middleware/requireTrustedOrigin");
const { LIMITS, faceLabError } = require("../config/faceLab");

// RoboTactic Arcade public game API. Without ARCADE_SESSION_SECRET only Face Lab is unavailable.
function createArcadeRoutes({ pool, corsOrigins, arcadeSessionSecret }) {
  const router = express.Router();
  const faceLab = express.Router();
  const controller = createFaceLabController(pool);
  const verifyOrigin = requireTrustedOrigin(corsOrigins);
  const checkOrigin = (request, response, next) =>
    verifyOrigin(request, response, (error) => next(error ? faceLabError("origin_not_allowed") : undefined));

  if (arcadeSessionSecret) {
    const roundLimiter = createArcadeLimiter(LIMITS.roundsPerMinute, arcadeSessionSecret);
    const checkLimiter = createArcadeLimiter(LIMITS.checksPerMinute, arcadeSessionSecret);
    faceLab.use(arcadeSession(arcadeSessionSecret));
    faceLab.post("/rounds", checkOrigin, roundLimiter, controller.createRound);
    faceLab.post("/rounds/:roundId/checks", checkOrigin, checkLimiter, controller.check);
    faceLab.get("/rounds/:roundId", controller.getRound);
  } else {
    faceLab.use((_request, _response, next) => next(faceLabError("unavailable")));
  }
  faceLab.use(controller.handleError);
  router.use("/face-lab", faceLab);
  return router;
}

module.exports = { createArcadeRoutes };
