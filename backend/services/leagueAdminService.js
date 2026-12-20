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
  finalized: [409, "The results are official; nothing can be excluded any more."],
  results_closed: [409, "The competition's results are closed; nothing can be reset or brought back any more."],
  reset_not_found: [404, "Reset not found."],
  already_undone: [409, "This reset is already undone."],
  newer_reset: [409, "Undo the newer reset first."],
};
// The official finalisation's refusals (F-2a, migration 029).
const FINALIZE_STATUS = {
  not_closed: [409, "The closing copy has not been taken yet; the results cannot be finalised."],
  stale: [409, "The closing copy changed since this review was loaded. Reload and review again."],
};
const REVIEW_TARGET_HOURS = 72; // D47: an operational target for the review, not a deadline
const iso = (value) => (value ? new Date(value).toISOString() : null);
const done = (status) => { if (status === "done") return { ok: true }; const [code, message] = STATUS[status] ?? [500, "Internal server error"]; throw httpError(code, message); };

// A reset (migration 030) and its row in the general append-only audit log commit together or not at all.
async function runReset(pool, admin, action, targetId, reset) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { status, detail } = await reset(client);
    if (status === "done") await audit.record(client, { actor: admin, action, targetType: "league_results", targetId, detail });
    await client.query("COMMIT");
    return { ...done(status), ...detail };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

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
  // A reset keeps what it takes out, so it can be undone; Super Admin only (scope "league-reset", checked by the router).
  async resetPlayer(pool, admin, playerId, value) {
    if (body(value, ["confirm"]).confirm !== true) throw httpError(400, "Confirm the reset.");
    const player = id(playerId);
    return runReset(pool, admin, "league_player_reset", player, (client) => repository.resetPlayer(client, { adminRef: adminRef(admin), playerId: player }));
  },
  // Body { confirm: "RESET" }: the word the admin typed, so no stray request can delete the League.
  async reset(pool, admin, value) {
    if (body(value, ["confirm"]).confirm !== "RESET") throw httpError(400, "Type RESET to confirm.");
    return runReset(pool, admin, "league_reset", "all", (client) => repository.reset(client, { adminRef: adminRef(admin) }));
  },
  async undoReset(pool, admin, resetId, value) {
    if (body(value, ["confirm"]).confirm !== true) throw httpError(400, "Confirm the undo.");
    if (!/^[1-9]\d{0,14}$/.test(resetId)) throw httpError(400, "Invalid reset.");
    return runReset(pool, admin, "league_reset_undone", resetId, (client) => repository.undoReset(client, { adminRef: adminRef(admin), resetId }));
  },
  resets: (pool) => repository.resets(pool),
  audit: (pool) => repository.audit(pool, { limit: 100 }),
  // Closing and official finalisation (F-2a; scope "league-finalize", Super Admin only, checked by the router):
  // the state, the times, the record and, while provisional, the review preview against the closing copy.
  async finalization(pool) {
    const status = await repository.finalizationStatus(pool);
    const target = status.closedAt ? new Date(new Date(status.closedAt).getTime() + REVIEW_TARGET_HOURS * 3_600_000) : null;
    // Who confirmed the results, by name, from the general audit log's own row (the record keeps the account id).
    const confirmedBy = status.finalizedAt ? await audit.latestActor(pool, "league_results_finalized") : null;
    return { ...status, confirmedBy, endsAt: iso(status.endsAt), graceEnd: iso(status.graceEnd), closingDueAt: iso(status.closingDueAt),
      closedAt: iso(status.closedAt), finalizedAt: iso(status.finalizedAt),
      reviewTargetAt: target ? target.toISOString() : null, reviewTargetHours: REVIEW_TARGET_HOURS,
      reviewOverdue: Boolean(target && status.results === "provisional" && Date.now() > target.getTime()) };
  },
  // Body { closingPublication, note?, confirm: true }: bound to the closing copy the admin reviewed (stale otherwise).
  // The finalisation, its League audit row and its row in the general audit log commit together or not at all. A
  // second request returns the first record and writes nothing (T-FN04).
  async finalize(pool, admin, value) {
    const { closingPublication, note, confirm } = body(value, ["closingPublication", "note", "confirm"]);
    if (confirm !== true) throw httpError(400, "Confirm the finalisation.");
    if (!Number.isSafeInteger(closingPublication) || closingPublication < 1) throw httpError(400, "The request is not valid.");
    if (note !== undefined && (typeof note !== "string" || note.length > 500)) throw httpError(422, "Write a note of at most 500 characters.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await repository.finalize(client, { adminRef: adminRef(admin), expectedClosing: closingPublication, note: note?.normalize("NFC") ?? null });
      if (result.status === "done") {
        await audit.record(client, { actor: admin, action: "league_results_finalized", targetType: "league_results", targetId: result.finalPublication,
          detail: { closingPublication: result.closingPublication, finalPublication: result.finalPublication, checksum: result.inputsChecksum } });
      }
      await client.query("COMMIT");
      if (result.status !== "done" && result.status !== "already_finalized") {
        const [code, message] = FINALIZE_STATUS[result.status] ?? [500, "Internal server error"];
        throw httpError(code, message);
      }
      return { status: result.status, closingPublication: result.closingPublication, finalPublication: result.finalPublication,
        finalizedAt: iso(result.finalizedAt), finalizedBy: result.finalizedBy, inputsChecksum: result.inputsChecksum, reconciliation: result.reconciliation };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  },
};
