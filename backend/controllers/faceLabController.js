const service = require("../services/faceLabService");
const { faceLabError } = require("../config/faceLab");
const { logServerError } = require("../middleware/errorHandler");

// Face Lab responses carry exactly the approved keys; errors are always { code, message }.
function createFaceLabController(pool) {
  const sessionHash = (request) => {
    if (!request.arcadeSession) throw faceLabError("round_not_found");
    return request.arcadeSession.hash;
  };
  return {
    async createRound(request, response, next) {
      try {
        const { hash } = request.ensureArcadeSession();
        const { roundId, startRobot } = await service.createRound(pool, hash, request.body);
        response.status(201).json({ roundId, startRobot });
      } catch (error) { next(error); }
    },
    async check(request, response, next) {
      try {
        const hash = sessionHash(request);
        const { correct } = await service.check(pool, hash, request.params.roundId, request.body);
        response.json({ correct });
      } catch (error) { next(error); }
    },
    async getRound(request, response, next) {
      try {
        const hash = sessionHash(request);
        const { startRobot, history } = await service.getRound(pool, hash, request.params.roundId, request.query);
        response.json({ startRobot, history });
      } catch (error) { next(error); }
    },
    // Unknown failures (database down, bugs) become 503 unavailable; only safe codes are logged.
    handleError(error, request, response, _next) {
      if (!error?.faceLabCode) {
        logServerError(error, request);
        error = faceLabError("unavailable");
      }
      response.status(error.statusCode).json({ code: error.faceLabCode, message: error.message });
    },
  };
}

module.exports = { createFaceLabController };
