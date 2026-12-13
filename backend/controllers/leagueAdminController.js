const service = require("../services/leagueAdminService");

// League admin tools. Authorization (scope "league") is applied by the router.
function createLeagueAdminController(pool) {
  return {
    players: async (request, response) => response.json({ data: await service.players(pool, request.query) }),
    results: async (request, response) => response.json({ data: await service.results(pool, request.query) }),
    setHidden: async (request, response) => response.json({ data: await service.setHidden(pool, request.admin, request.params.id, request.body) }),
    rename: async (request, response) => response.json({ data: await service.rename(pool, request.admin, request.params.id, request.body) }),
    exclude: async (request, response) => response.json({ data: await service.exclude(pool, request.admin, request.params.id, request.body) }),
    audit: async (_request, response) => response.json({ data: await service.audit(pool) }),
  };
}

module.exports = { createLeagueAdminController };
