import { AsyncLocalStorage } from "node:async_hooks";
import { httpServerHandler } from "cloudflare:node";
import pg from "pg";
import appModule from "./app.js";
import analyticsModule from "./config/visitorAnalytics.js";
import accessModule from "./middleware/visitorAnalyticsAccess.js";
import analyticsRepository from "./database/visitorAnalyticsRepository.js";

const { loadAnalyticsConfig, collectionPath, reportPath, dashboardPath, networkKey, isPath } = analyticsModule;

const scope = new AsyncLocalStorage();
let handler;
let hasAccess;
let analyticsSettings;

function settingsForAnalytics(env) {
  if (analyticsSettings === undefined) analyticsSettings = loadAnalyticsConfig(env);
  return analyticsSettings;
}

function createPool(env) {
  const pool = new pg.Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 5,
    connectionTimeoutMillis: 5000, idleTimeoutMillis: 1000 });
  pool.on("error", error => console.error(JSON.stringify({ event: "database_connection_error",
    code: typeof error?.code === "string" ? error.code.slice(0, 40) : undefined })));
  return pool;
}

function apiHandler(env) {
  if (handler) return handler;
  const origins = String(env.CORS_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
  if (Buffer.byteLength(env.AUTH_TOKEN_SECRET || "") < 32 || !origins.length
    || !origins.every(origin => {
      try { const url = new URL(origin); return url.protocol === "https:" && url.origin === origin; }
      catch { return false; }
    })) throw new Error("Invalid API configuration");

  const app = appModule.createApp({
    getPool: () => scope.getStore().pool,
    getClientIp: () => scope.getStore().clientIp,
    getHostingAccess: () => scope.getStore().hostingAccess,
    analytics: settingsForAnalytics(env),
    analyticsEdgeLimited: true,
    authTokenSecret: env.AUTH_TOKEN_SECRET,
    corsOrigins: origins,
    nodeEnv: "production",
    supabaseUrl: env.SUPABASE_URL,
    supabaseSecretKey: env.SUPABASE_SECRET_KEY,
  });
  app.listen(3000);
  handler = httpServerHandler({ port: 3000 });
  return handler;
}

function apiError(status, message) {
  return Response.json({ message }, { status, headers: {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    ...(status === 429 ? { "Retry-After": "60" } : {}),
  } });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const analyticsPage = isPath(pathname, dashboardPath);
    const analyticsReport = isPath(pathname, reportPath);
    const analyticsVisit = request.method === "POST" && isPath(pathname, collectionPath);
    let pool;
    let hostingAccess = false;
    try {
      if (analyticsPage || analyticsReport) {
        const settings = settingsForAnalytics(env);
        if (!settings?.accessTeam) return apiError(403, "Visitor analytics requires private access.");
        hasAccess ||= accessModule.createAccessVerifier(settings);
        hostingAccess = await hasAccess(request.headers.get("Cf-Access-Jwt-Assertion"));
        if (!hostingAccess) return apiError(403, "Visitor analytics requires private access.");
      }
      if (pathname !== "/api" && !pathname.startsWith("/api/")) {
        const asset = await env.ASSETS.fetch(request);
        if (!analyticsPage) return asset;
        const response = new Response(asset.body, asset);
        response.headers.set("Cache-Control", "private, no-store");
        return response;
      }
      if (!env.HYPERDRIVE?.connectionString) return apiError(503, "Service temporarily unavailable.");
      const handle = apiHandler(env);
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      if (analyticsVisit) {
        if (!env.ANALYTICS_NETWORK_LIMITER || !env.ANALYTICS_GLOBAL_LIMITER) {
          return apiError(503, "Service temporarily unavailable.");
        }
        const key = networkKey(clientIp, env.AUTH_TOKEN_SECRET);
        if (!(await env.ANALYTICS_NETWORK_LIMITER.limit({ key })).success
          || !(await env.ANALYTICS_GLOBAL_LIMITER.limit({ key: "visits" })).success) {
          return apiError(429, "Too many requests. Try again later.");
        }
      }
      const limiter = request.method === "POST" && /^\/api\/auth\/login\/?$/i.test(pathname)
        ? env.LOGIN_RATE_LIMITER
        : /^\/api\/admin(?:\/|$)/i.test(pathname) && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)
          ? env.ADMIN_RATE_LIMITER : null;
      if (limiter) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clientIp));
        const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        if (!(await limiter.limit({ key })).success) return apiError(429, "Too many requests. Try again later.");
      }
      // Hyperdrive maintains the remote connection pool; JS sockets remain request-local.
      pool = createPool(env);
      return await scope.run({ pool, clientIp, hostingAccess }, () => handle.fetch(request, env, ctx));
    } catch {
      console.error(JSON.stringify({ event: "api_request_failed" }));
      return apiError(503, "Service temporarily unavailable.");
    } finally {
      if (pool) ctx.waitUntil(pool.end().catch(() => {
        console.error(JSON.stringify({ event: "database_cleanup_failed" }));
      }));
    }
  },
  async scheduled(_controller, env) {
    const settings = settingsForAnalytics(env);
    if (!settings) return;
    const pool = createPool(env);
    try { await analyticsRepository.cleanup(pool, settings); }
    finally { await pool.end(); }
  },
};
