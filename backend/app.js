const cors = require("cors");
const express = require("express");
const { createApiRoutes } = require("./routes");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const { analyticsConfig, collectionPath, isPath } = require("./config/visitorAnalytics");
const { createLocalAnalyticsLimiter } = require("./middleware/rateLimitAnalytics");
const { createLeagueReadLimiter } = require("./middleware/rateLimitLeagueReads");

// Shared by the Node server and the Workers HTTP adapter; no startup I/O here.
function createApp({ pool, getPool, getClientIp, analytics, analyticsEdgeLimited = false,
  authTokenSecret, corsOrigins, nodeEnv, supabaseUrl, supabaseSecretKey, arcadeSessionSecret, playerIdentitySecret, roundKeys = null, poolKeys = null, leagueClock,
  leagueReadsEdgeLimited = false, leagueReadLimiter, leagueEnabled = true }) {
  const app = express();
  const analyticsSettings = analytics === undefined ? analyticsConfig({}) : analytics;
  const analyticsLimiter = analyticsSettings && !analyticsEdgeLimited
    ? createLocalAnalyticsLimiter(analyticsSettings, authTokenSecret) : null;
  // League reads (decision 7): one limiter for the app's lifetime; the Worker limits at the edge instead.
  const leagueReads = leagueReadLimiter ?? (leagueReadsEdgeLimited ? null : createLeagueReadLimiter({ secret: authTokenSecret }));
  app.disable("x-powered-by");
  if (getClientIp) app.use((request, _response, next) => {
    Object.defineProperty(request, "ip", { value: getClientIp() });
    next();
  });
  app.use((_request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    if (nodeEnv === "production") response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    next();
  });
  app.use(cors({
    credentials: true,
    origin(origin, callback) { callback(null, !origin || corsOrigins.includes(origin)); },
  }));
  const json = express.json({ limit: "100kb" });
  const visitJson = express.json({ limit: "1kb", inflate: false });
  app.use((request, response, next) => {
    if (request.method !== "POST" || !isPath(request.path, collectionPath)) return json(request, response, next);
    const parse = () => visitJson(request, response, next);
    return analyticsLimiter ? analyticsLimiter(request, response, parse) : parse();
  });
  app.use((request, _response, next) => {
    request.cookies = Object.fromEntries((request.headers.cookie || "").split(";").map((part) => {
      const separator = part.indexOf("=");
      if (separator < 0) return ["", ""];
      const key = part.slice(0, separator).trim();
      try { return [key, decodeURIComponent(part.slice(separator + 1).trim())]; }
      catch { return [key, ""]; }
    }).filter(([key]) => key));
    next();
  });
  const options = { pool, authTokenSecret, corsOrigins, isProduction: nodeEnv === "production",
    analytics: analyticsSettings, arcadeSessionSecret, playerIdentitySecret, roundKeys: leagueEnabled ? roundKeys : null, poolKeys, leagueClock, leagueReads,
    storage: { supabaseUrl, supabaseSecretKey } };
  // Workers pools belong to one request. Never share their sockets or pending queries.
  app.use("/api", getPool
    ? (request, response, next) => createApiRoutes({ ...options, pool: getPool() })(request, response, next)
    : createApiRoutes(options));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
