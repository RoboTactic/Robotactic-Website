const { httpError } = require("../utils/httpError");
const repository = require("../database/leagueBoardRepository");
const audit = require("../database/adminAuditRepository");

/*
  League admin tools (RELEASE-PLAN.md stage F; release decisions 6 and 11). The router has already
  checked the admin's role (scope "league": Super Admin or Competition Manager; excluding a result needs
  "league-exclude": Super Admin only, G.2 decision 3). Every body and
  parameter is checked here; the database checks again and writes the audit row in the same
  transaction as the change. The audit holds the admin's account id, never a player's device or code.
*/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FILTERS = ["flagged", "rejected", "excluded", "all"];
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnly = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const id = (value) => { if (typeof value !== "string" || !UUID.test(value)) throw httpError(400, "The request is not valid."); return value.toLowerCase(); };
const body = (value, keys) => { if (!isPlainObject(value) || !hasOnly(value, keys)) throw httpError(400, "The request is not valid."); return value; };
const adminRef = (admin) => String(admin.id);
const STATUS = {
  player_not_found: [404, "This player was not found."],
  round_not_found: [404, "This result was not found."],
  nickname_invalid: [422, "Use 3–16 Arabic or English letters, digits or _, without mixing the two scripts."],
  nickname_taken: [409, "This nickname is taken or reserved."],
  reason_required: [422, "Write a reason of 5 to 300 characters."],
  already_excluded: [409, "This result is already excluded."],
  not_completed: [409, "Only a completed result can be excluded."],
};
const done = (status) => { if (status === "done") return { ok: true }; const [code, message] = STATUS[status] ?? [500, "Internal server error"]; throw httpError(code, message); };

module.exports = {
  players: (pool, query) => {
    const q = typeof query.q === "string" ? query.q.normalize("NFC").slice(0, 32) : "";
    return repository.players(pool, { query: q, limit: 50 });
  },
  results: (pool, query) => {
    const filter = query.filter ?? "flagged";
    if (!FILTERS.includes(filter)) throw httpError(400, "The request is not valid.");
    return repository.results(pool, { filter, limit: 100 });
  },
  async setHidden(pool, admin, playerId, value) {
    const { hidden } = body(value, ["hidden"]);
    if (typeof hidden !== "boolean") throw httpError(400, "The request is not valid.");
    return done(await repository.setHidden(pool, { adminRef: adminRef(admin), playerId: id(playerId), hidden }));
  },
  async rename(pool, admin, playerId, value) {
    const { nickname } = body(value, ["nickname"]);
    if (typeof nickname !== "string" || nickname.length > 64) throw httpError(400, "The request is not valid.");
    return done(await repository.rename(pool, { adminRef: adminRef(admin), playerId: id(playerId), nickname: nickname.normalize("NFC").trim() }));
  },
  // Final and Super Admin only (G.2 decision 3; the router checks scope "league-exclude"). The exclusion, its
  // League audit row and its row in the general append-only audit log commit together or not at all.
  async exclude(pool, admin, roundId, value) {
    const { reason } = body(value, ["reason"]);
    if (typeof reason !== "string" || reason.length > 300) throw httpError(422, STATUS.reason_required[1]);
    const round = id(roundId);
    const text = reason.normalize("NFC");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const status = await repository.exclude(client, { adminRef: adminRef(admin), roundId: round, reason: text });
      if (status === "done") {
        await audit.record(client, { actor: admin, action: "league_result_excluded", targetType: "league_result", targetId: round, detail: { reason: text.trim() } });
      }
      await client.query("COMMIT");
      return done(status);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  },
  audit: (pool) => repository.audit(pool, { limit: 100 }),
};
