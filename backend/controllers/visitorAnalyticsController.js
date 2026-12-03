const service = require("../services/visitorAnalyticsService");
const repository = require("../database/visitorAnalyticsRepository");
const { httpError } = require("../utils/httpError");

function createVisitorAnalyticsController(pool, config, secret) {
  return {
    async visit(request, response, next) {
      try {
        if (!config) throw httpError(503, "Visitor analytics is unavailable.");
        if (Object.keys(request.query).length || !request.is("application/json")) {
          throw httpError(400, "Invalid visit request.");
        }
        const visit = service.normalizeVisit(request.body, request.get("user-agent"), secret);
        if (visit) await repository.record(pool, visit, config.timezone);
        response.status(204).end();
      } catch (error) { next(error); }
    },
    async report(request, response, next) {
      try {
        if (!config) throw httpError(503, "Visitor analytics is unavailable.");
        response.json({ data: await service.report(pool, request.query, config) });
      } catch (error) { next(error); }
    },
  };
}

module.exports = { createVisitorAnalyticsController };
