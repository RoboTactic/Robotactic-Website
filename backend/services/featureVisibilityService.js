const repository = require("../database/featureVisibilityRepository");
const audit = require("../database/adminAuditRepository");
const { httpError } = require("../utils/httpError");
const sectionVisibility = require("../database/sectionVisibilityRepository");

/*
  Game and Hacker Mode visibility (Private Preview, revision 5; decisions D-A to D-G). Visibility controls
  DISCOVERY only: which games the public website lists. It never controls access: every game's direct URL works
  for anyone in every state, and nothing here is consulted to open one. Private Preview is not confidential.
  Only Super Admin changes a state (the router checks scope "feature-visibility"); every change is confirmed,
  and audited in the same transaction. Hiding a game while a League competition is open needs a second,
  warning confirmation (D-E) and changes nothing in the League.
*/
const FEATURES = Object.freeze(["robo-factory", "robo-pairs", "face-lab", "circuit-rush", "robo-recall", "robo-snake", "hidden-protocol"]);
const STATES = Object.freeze(["public", "private_preview", "hidden"]);

const feature = (value) => { if (!FEATURES.includes(value)) throw httpError(404, "Feature not found."); return value; };

// The League competition is open now (the League's own report; any failure counts as open, to warn rather than not).
async function competitionOpen(pool) {
  try {
    const { rows } = await pool.query("SELECT window_state FROM arcade_round.league_publication_latest()");
    return rows[0]?.window_state === "open";
  } catch {
    return true;
  }
}

module.exports = {
  FEATURES,
  STATES,
  // What the website lists: Public features, minus Hacker Mode while the Hidden Protocol section is hidden (migration
  // 028). The six games are listed by their own state only: the Games section (migration 027) controls only the public
  // entry points to the Arcade map (the Games link and buttons to /arcade), never the games inside the map, which
  // opens by its direct link in every state (product owner, 14 December 2026). Discovery only: no direct URL depends
  // on this.
  async listPublic(pool) {
    const [keys, hiddenProtocolShown] = await Promise.all([repository.listPublic(pool),
      sectionVisibility.isVisible(pool, "hidden_protocol")]);
    return keys.filter((key) => (key === "hidden-protocol" ? hiddenProtocolShown : true));
  },
  async stateOf(pool, value) {
    return { feature: feature(value), state: (await repository.stateOf(pool, value)) ?? "public" };
  },
  listAll: (pool) => repository.listAll(pool),
  async update(pool, admin, value, body) {
    const key = feature(value);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((k) => !["state", "confirm", "confirmCompetition"].includes(k))) {
      throw httpError(400, "Provide state and confirm only.");
    }
    if (!STATES.includes(body.state)) throw httpError(400, "Choose public, private_preview or hidden.");
    if (body.confirm !== true) throw httpError(400, "Confirm the change.");
    if (body.confirmCompetition !== undefined && typeof body.confirmCompetition !== "boolean") throw httpError(400, "confirmCompetition must be true or false.");
    const current = await repository.stateOf(pool, key);
    const leavesDiscovery = current === "public" && body.state !== "public" && key !== "hidden-protocol";
    const open = leavesDiscovery ? await competitionOpen(pool) : false;
    if (open && body.confirmCompetition !== true) {
      throw httpError(409, "A League competition is open. Players can still play this game by link and its results stay; confirm to remove it from the public lists.");
    }
    const result = await repository.setState(pool, { feature: key, state: body.state, actor: admin, detail: open ? { competitionOpen: true } : {} });
    if (!result) throw httpError(404, "Feature not found.");
    return { feature: key, state: result.to, changed: result.changed };
  },
  audit: (pool) => audit.list(pool, { limit: 100 }),
};
