const SECTION_SCOPES = Object.freeze(["competitions", "teams", "workshops", "projects", "announcements", "visitor-analytics"]);
const ROLE_DEFAULTS = Object.freeze({
  super_admin: SECTION_SCOPES,
  competition_manager: ["competitions", "teams"],
  workshop_manager: ["workshops"],
  team_member: [],
});

function hasScope(admin, scope) {
  if (!admin) return false;
  if (["about", "team", "team-members", "site-visibility", "sponsors", "recognition"].includes(scope)) return admin.role_code === "super_admin";
  if (scope === "dashboard") return true;
  if (scope === "users") return admin.role_code === "super_admin";
  // League admin tools (stage F): the competition's managers only.
  if (scope === "league") return ["super_admin", "competition_manager"].includes(admin.role_code);
  if (!SECTION_SCOPES.includes(scope)) return false;
  return admin.role_code === "super_admin" || admin.permissions?.includes(scope) === true;
}

module.exports = { SECTION_SCOPES, ROLE_DEFAULTS, hasScope };
