const SECTION_SCOPES = Object.freeze(["competitions", "teams", "workshops", "projects", "announcements", "visitor-analytics"]);
const ROLE_DEFAULTS = Object.freeze({
  super_admin: SECTION_SCOPES,
  competition_manager: ["competitions", "teams"],
  workshop_manager: ["workshops"],
  team_member: [],
});

function hasScope(admin, scope) {
  if (!admin) return false;
  // Super Admin only. "feature-visibility": game and Hacker Mode visibility; "audit": the admin audit log.
  if (["about", "team", "team-members", "site-visibility", "sponsors", "recognition", "feature-visibility", "audit"].includes(scope)) return admin.role_code === "super_admin";
  if (scope === "dashboard") return true;
  if (scope === "users") return admin.role_code === "super_admin";
  // League admin tools (stage F): the competition's managers only.
  if (scope === "league") return ["super_admin", "competition_manager"].includes(admin.role_code);
  // Super Admin only (G.2 decision 3; C36): excluding a League result (final), the competition schedule, and the
  // official finalisation of the results (F-2a, C90/D42), and resetting one player's results or the whole League's.
  if (["league-exclude", "league-schedule", "league-finalize", "league-reset"].includes(scope)) return admin.role_code === "super_admin";
  if (!SECTION_SCOPES.includes(scope)) return false;
  return admin.role_code === "super_admin" || admin.permissions?.includes(scope) === true;
}

module.exports = { SECTION_SCOPES, ROLE_DEFAULTS, hasScope };
