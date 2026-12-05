const service = require("../services/sponsorService");

// Sponsors use the shared admin content routes for create, read, update and delete; only
// reordering needs its own endpoint. Authorization (Super Admin) is applied by the router.
function createSponsorController(pool) {
  return {
    move: async (request, response) => response.json({ data: await service.move(pool, request.params.id, request.body) }),
  };
}

module.exports = { createSponsorController };
