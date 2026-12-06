const service = require("../services/recognitionService");

// Members of the Month. Authorization (Super Admin) is applied by the router; the public handlers
// return published periods only.
function createRecognitionController(pool) {
  return {
    publicIndex: async (_request, response) => response.json({ data: await service.publicIndex(pool) }),
    publicPeriod: async (request, response) => response.json({ data: await service.publicPeriod(pool, request.params.slug) }),
    list: async (_request, response) => response.json({ data: await service.list(pool) }),
    options: async (_request, response) => response.json({ data: await service.options(pool) }),
    get: async (request, response) => response.json({ data: await service.get(pool, request.params.id) }),
    create: async (request, response) => response.status(201).json({ data: await service.create(pool, request.body) }),
    update: async (request, response) => response.json({ data: await service.update(pool, request.params.id, request.body) }),
    publish: async (request, response) => response.json({ data: await service.publish(pool, request.params.id) }),
    unpublish: async (request, response) => response.json({ data: await service.unpublish(pool, request.params.id) }),
    remove: async (request, response) => {
      await service.remove(pool, request.params.id);
      response.status(204).end();
    },
  };
}

module.exports = { createRecognitionController };
