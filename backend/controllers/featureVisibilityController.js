const service = require("../services/featureVisibilityService");

// Game and Hacker Mode visibility. Public answers are for display only (never a security check); no-store.
function createFeatureVisibilityController(pool) {
  const noStore = (response) => response.set("Cache-Control", "no-store");
  return {
    publicList: async (_request, response) => { noStore(response); response.json({ data: { public: await service.listPublic(pool) } }); },
    publicState: async (request, response) => { noStore(response); response.json({ data: await service.stateOf(pool, request.params.feature) }); },
    list: async (_request, response) => { noStore(response); response.json({ data: await service.listAll(pool) }); },
    update: async (request, response) => { noStore(response); response.json({ data: await service.update(pool, request.admin, request.params.feature, request.body) }); },
    audit: async (_request, response) => { noStore(response); response.json({ data: await service.audit(pool) }); },
  };
}

module.exports = { createFeatureVisibilityController };
