const service = require("../services/dashboardLookupService");

function createDashboardLookupController(pool) {
  return {
    competitions: async (_request, response) => response.json({ data: await service.competitions(pool) }),
    projectCategories: async (_request, response) => response.json({ data: await service.projectCategories(pool) }),
  };
}

module.exports = { createDashboardLookupController };
