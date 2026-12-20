const express = require("express");
const healthRoutes = require("./healthRoutes");
const { createPublicContentController } = require("../controllers/publicContentController");
const { createAdminContentController } = require("../controllers/adminContentController");
const { createAdminUserController } = require("../controllers/adminUserController");
const { createImageController } = require("../controllers/imageController");
const { createDashboardStatsController } = require("../controllers/dashboardStatsController");
const { createDashboardLookupController } = require("../controllers/dashboardLookupController");
const { createAuthController } = require("../controllers/authController");
const { authenticate } = require("../middleware/authenticate");
const { authorize } = require("../middleware/authorize");
const { requireTrustedOrigin } = require("../middleware/requireTrustedOrigin");
const { rateLimitAdminWrites } = require("../middleware/rateLimitAdminWrites");
const { invalidatePublicContent } = require('../middleware/invalidatePublicContent');

const { createAboutController } = require("../controllers/aboutController");
const { createSectionVisibilityController } = require("../controllers/sectionVisibilityController");
const { requirePublicSection } = require("../middleware/requirePublicSection");
const { createEventSettingsController } = require("../controllers/eventSettingsController");
const { createTeamStructureController } = require("../controllers/teamStructureController");
const { createVisitorAnalyticsController } = require("../controllers/visitorAnalyticsController");
const { createSponsorController } = require("../controllers/sponsorController");
const { createRecognitionController } = require("../controllers/recognitionController");
const { createArcadeRoutes } = require("./arcadeRoutes");
const { createPlayerRoutes } = require("./playerRoutes");
const { createLeagueRoutes } = require("./leagueRoutes");
const { createLeagueAdminController } = require("../controllers/leagueAdminController");
const { createFeatureVisibilityController } = require("../controllers/featureVisibilityController");

const CONTENT_SCOPES = {
  competitions: "competitions", teams: "teams", workshops: "workshops",
  projects: "projects", announcements: "announcements", "team-members": "team-members",
  sponsors: "sponsors",
};

function createApiRoutes({ pool, authTokenSecret, corsOrigins, isProduction, storage, analytics, arcadeSessionSecret, playerIdentitySecret, roundKeys, poolKeys, leagueClock, leagueReads = null }) {
  const router = express.Router();
  const publicRouter = express.Router();
  const adminRouter = express.Router();
  const authRouter = express.Router();
  const aboutController = createAboutController(pool);
  const visibilityController = createSectionVisibilityController(pool);
  const eventSettingsController = createEventSettingsController(pool);
  const teamController = createTeamStructureController(pool);
  const publicController = createPublicContentController(pool);
  const contentController = createAdminContentController(pool);
  const userController = createAdminUserController(pool);
  const imageController = createImageController(storage);
  const statsController = createDashboardStatsController(pool);
  const lookupController = createDashboardLookupController(pool);
  const sponsorController = createSponsorController(pool);
  const recognitionController = createRecognitionController(pool);
  const authController = createAuthController({ pool, tokenSecret: authTokenSecret, isProduction });
  const requireAuth = authenticate({ pool, tokenSecret: authTokenSecret, isProduction });
  const checkOrigin = requireTrustedOrigin(corsOrigins);
  const visitorAnalytics = createVisitorAnalyticsController(pool, analytics, authTokenSecret);

  router.use("/health", healthRoutes);
  router.use("/arcade/players", createPlayerRoutes({ pool, corsOrigins, identitySecret: playerIdentitySecret }));
  router.use("/arcade/league", createLeagueRoutes({ pool, corsOrigins, identitySecret: playerIdentitySecret, roundKeys, poolKeys, now: leagueClock, readLimiter: leagueReads }));
  router.use("/arcade", createArcadeRoutes({ pool, corsOrigins, arcadeSessionSecret }));

  publicRouter.get("/section-visibility", visibilityController.get);
  // Which games (and Hacker Mode) the website lists: discovery only. A game's own page asks for its state to show
  // the Private Preview notice and noindex; no game's direct URL depends on either answer.
  const featureVisibility = createFeatureVisibilityController(pool);
  publicRouter.get("/feature-visibility", featureVisibility.publicList);
  publicRouter.get("/feature-visibility/:feature", featureVisibility.publicState);
  publicRouter.get("/about", requirePublicSection(pool, "about"), aboutController.publicGet);
  publicRouter.get("/team", requirePublicSection(pool, "team"), teamController.publicGet);
  publicRouter.get("/team-members", requirePublicSection(pool, "team"), publicController.teamMembers);
  publicRouter.get("/site-settings", publicController.siteSettings);
  publicRouter.get("/competitions", requirePublicSection(pool, "competitions"), publicController.competitions);
  publicRouter.get("/workshops", requirePublicSection(pool, "workshops"), publicController.workshops);
  publicRouter.get("/projects", requirePublicSection(pool, "projects"), publicController.projects);
  publicRouter.get("/announcements", requirePublicSection(pool, "announcements"), publicController.announcements);
  publicRouter.get("/timeline-events", requirePublicSection(pool, "timeline"), publicController.timelineEvents);
  publicRouter.get("/sponsors", requirePublicSection(pool, "sponsors"), publicController.sponsors);
  publicRouter.get("/faqs", publicController.faqs);
  // Members of the Month: published periods only (the latest, the archive, one period by address).
  publicRouter.get("/recognition", recognitionController.publicIndex);
  publicRouter.get("/recognition/:slug", recognitionController.publicPeriod);
  publicRouter.post("/analytics/visits", checkOrigin, visitorAnalytics.visit);
  router.use("/public", publicRouter);

  authRouter.get("/login-options", authController.loginOptions);
  authRouter.post("/login", checkOrigin, authController.login);
  authRouter.post("/logout", checkOrigin, requireAuth, authController.logout);
  authRouter.get("/session", requireAuth, authController.session);
  router.use("/auth", authRouter);

  adminRouter.use(requireAuth);
  adminRouter.use(checkOriginOnWrite(corsOrigins));
  adminRouter.use(rateLimitAdminWrites);
  adminRouter.use(invalidatePublicContent(pool));

  adminRouter.get("/stats", authorize("dashboard"), statsController.get);
  adminRouter.get("/visitor-analytics", authorize("visitor-analytics"), visitorAnalytics.report);
  adminRouter.get("/section-visibility", authorize("dashboard"), visibilityController.get);
  adminRouter.get("/feature-visibility", authorize("feature-visibility"), featureVisibility.list);
  adminRouter.patch("/feature-visibility/:feature", authorize("feature-visibility"), featureVisibility.update);
  adminRouter.get("/audit", authorize("audit"), featureVisibility.audit);
  adminRouter.patch("/section-visibility/:section", authorize("dashboard"), visibilityController.update);
  adminRouter.get("/site-settings", authorize("site-visibility"), eventSettingsController.getStart);
  adminRouter.patch("/site-settings/event-start", authorize("site-visibility"), eventSettingsController.updateStart);
  adminRouter.get("/lookups/competitions", authorize("teams"), lookupController.competitions);
  adminRouter.get("/lookups/project-categories", authorize("projects"), lookupController.projectCategories);

  adminRouter.post("/images/:resource", (request, _response, next) => {
    if (!["competitions", "workshops", "projects", "announcements", "about", "team-members", "sponsors"].includes(request.params.resource)) {
      return next(require("../utils/httpError").httpError(404, "Route not found."));
    }
    return authorize(request.params.resource)(request, _response, next);
  }, express.raw({ type: "*/*", limit: "5mb" }), imageController.upload);

  adminRouter.get("/about", authorize("about"), aboutController.get);
  adminRouter.patch("/about", authorize("about"), aboutController.update);

  // Organizing team: departments, their leaders, committees and committee members (Super Admin).
  const teamRouter = express.Router();
  teamRouter.use(authorize("team"));
  teamRouter.get("/", teamController.get);
  teamRouter.post("/departments", teamController.createDepartment);
  teamRouter.post("/departments/:parentId/leaders", teamController.createChild("leaders"));
  teamRouter.post("/departments/:parentId/committees", teamController.createChild("committees"));
  teamRouter.post("/committees/:parentId/members", teamController.createChild("members"));
  teamRouter.patch("/:kind/:id", teamController.update);
  teamRouter.delete("/:kind/:id", teamController.remove);
  teamRouter.post("/:kind/:id/move", teamController.move);
  adminRouter.use("/team", teamRouter);

  // Members of the Month: recognition periods chosen from the registered team members (Super Admin).
  const recognitionRouter = express.Router();
  recognitionRouter.use(authorize("recognition"));
  recognitionRouter.get("/", recognitionController.list);
  recognitionRouter.get("/options", recognitionController.options);
  recognitionRouter.post("/", recognitionController.create);
  recognitionRouter.get("/:id", recognitionController.get);
  recognitionRouter.patch("/:id", recognitionController.update);
  recognitionRouter.post("/:id/publish", recognitionController.publish);
  recognitionRouter.post("/:id/unpublish", recognitionController.unpublish);
  recognitionRouter.delete("/:id", recognitionController.remove);
  adminRouter.use("/recognition", recognitionRouter);

  // League admin tools (stage F): hide or rename a nickname, review flagged results, exclude a result
  // with a reason. Super Admin and Competition Manager only; every change is audited in the database.
  const leagueAdmin = createLeagueAdminController(pool);
  const leagueAdminRouter = express.Router();
  leagueAdminRouter.use(authorize("league"));
  leagueAdminRouter.get("/players", leagueAdmin.players);
  leagueAdminRouter.post("/players/:id/hidden", leagueAdmin.setHidden);
  leagueAdminRouter.post("/players/:id/rename", leagueAdmin.rename);
  leagueAdminRouter.get("/results", leagueAdmin.results);
  // Excluding a result is final and Super Admin only (G.2 decision 3), checked here on the server.
  leagueAdminRouter.post("/results/:id/exclude", authorize("league-exclude"), leagueAdmin.exclude);
  leagueAdminRouter.get("/audit", leagueAdmin.audit);
  leagueAdminRouter.get("/schedule", authorize("league-schedule"), leagueAdmin.schedule);
  leagueAdminRouter.put("/schedule", authorize("league-schedule"), leagueAdmin.setSchedule);
  // Closing and official results (F-2a, C90): the review and the finalisation are Super Admin only, on the server.
  leagueAdminRouter.get("/finalization", authorize("league-finalize"), leagueAdmin.finalization);
  leagueAdminRouter.post("/finalize", authorize("league-finalize"), leagueAdmin.finalize);
  // Resets (migration 030): taking out one player's results, or every player, result and daily copy, and undoing it. Super Admin only.
  leagueAdminRouter.post("/players/:id/reset", authorize("league-reset"), leagueAdmin.resetPlayer);
  leagueAdminRouter.post("/reset", authorize("league-reset"), leagueAdmin.reset);
  leagueAdminRouter.get("/resets", authorize("league-reset"), leagueAdmin.resets);
  leagueAdminRouter.post("/resets/:id/undo", authorize("league-reset"), leagueAdmin.undoReset);
  adminRouter.use("/league", leagueAdminRouter);

  for (const [resource, scope] of Object.entries(CONTENT_SCOPES)) {
    const resourceRouter = express.Router();
    resourceRouter.use(authorize(scope));
    resourceRouter.get("/", contentController.list(resource));
    resourceRouter.post("/", contentController.create(resource));
    resourceRouter.get("/:id", contentController.get(resource));
    resourceRouter.patch("/:id", contentController.update(resource));
    resourceRouter.delete("/:id", contentController.remove(resource));
    // Sponsors: move one record up or down within its category (display order).
    if (resource === "sponsors") resourceRouter.post("/:id/move", sponsorController.move);
    adminRouter.use(`/${resource}`, resourceRouter);
  }

  const adminUsers = express.Router();
  adminUsers.use(authorize("users"));
  adminUsers.get("/", userController.list);
  adminUsers.post("/", userController.create);
  adminUsers.get("/:id", userController.get);
  adminUsers.patch("/:id", userController.update);
  adminUsers.delete("/:id", userController.remove);
  adminRouter.use("/users", adminUsers);

  router.use("/admin", adminRouter);
  return router;
}

function checkOriginOnWrite(origins) {
  const verify = requireTrustedOrigin(origins);
  return (request, response, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return verify(request, response, next);
    next();
  };
}

module.exports = { createApiRoutes };
