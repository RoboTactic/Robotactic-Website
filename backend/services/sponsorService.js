const { httpError } = require("../utils/httpError");
const repository = require("../database/sponsorRepository");

function safeId(value) {
  if (!/^\d+$/.test(String(value)) || Number(value) < 1 || !Number.isSafeInteger(Number(value))) throw httpError(400, "A valid record id is required.");
  return Number(value);
}

// Reorder one sponsor within its category: { "direction": "up" | "down" }.
async function move(pool, id, body) {
  const direction = body && typeof body === "object" && !Array.isArray(body) ? body.direction : undefined;
  if (!["up", "down"].includes(direction)) throw httpError(400, "direction must be \"up\" or \"down\".");
  return repository.move(pool, safeId(id), direction === "up" ? -1 : 1);
}

module.exports = { move };
