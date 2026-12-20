const service = require("../services/leagueAdminService");
const schedule = require("../services/leagueScheduleService");

// League admin tools. Authorization (scope "league") is applied by the router.
function createLeagueAdminController(pool) {
  return {
    players: async (request, response) => response.json({ data: await service.players(pool, request.query) }),
    results: async (request, response) => response.json({ data: await service.results(pool, request.query) }),
    setHidden: async (request, response) => response.json({ data: await service.setHidden(pool, request.admin, request.params.id, request.body) }),
    rename: async (request, response) => response.json({ data: await service.rename(pool, request.admin, request.params.id, request.body) }),
    exclude: async (request, response) => response.json({ data: await service.exclude(pool, request.admin, request.params.id, request.body) }),
    // Resets (migration 030): Super Admin only (scope "league-reset", checked by the router).
    resetPlayer: async (request, response) => response.json({ data: await service.resetPlayer(pool, request.admin, request.params.id, request.body) }),
    reset: async (request, response) => response.json({ data: await service.reset(pool, request.admin, request.body) }),
    undoReset: async (request, response) => response.json({ data: await service.undoReset(pool, request.admin, request.params.id, request.body) }),
    resets: async (_request, response) => response.json({ data: await service.resets(pool) }),
    audit: async (_request, response) => response.json({ data: await service.audit(pool) }),
    // The competition schedule: Super Admin only (scope "league-schedule", checked by the router).
    schedule: async (_request, response) => response.json({ data: await schedule.get(pool) }),
    setSchedule: async (request, response) => response.json({ data: await schedule.update(pool, request.admin, request.body) }),
    // Closing and official finalisation (F-2a): Super Admin only (scope "league-finalize", checked by the router).
    finalization: async (_request, response) => response.json({ data: await service.finalization(pool) }),
    finalize: async (request, response) => response.json({ data: await service.finalize(pool, request.admin, request.body) }),
  };
}

module.exports = { createLeagueAdminController };
