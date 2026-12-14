import { AsyncLocalStorage } from "node:async_hooks";
import { httpServerHandler } from "cloudflare:node";
import pg from "pg";
import appModule from "./app.js";
import analyticsModule from "./config/visitorAnalytics.js";
import analyticsRepository from "./database/visitorAnalyticsRepository.js";
import roundProtocolConfig from "./config/roundProtocol.js";
import circuitPoolKeys from "./services/circuitPoolKeys.js";
import leagueMaintenance from "./services/leagueMaintenance.js";
import leaguePublication from "./services/leaguePublicationService.js";

const { loadAnalyticsConfig, collectionPath, networkKey, isPath } = analyticsModule;

const scope = new AsyncLocalStorage();
let handler;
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

// The League's runtime switch (G.2 decision 4), declared by the build together with ENABLE_LEAGUE.
const leagueOn = (env) => env.LEAGUE_ENABLED === "true";

function apiHandler(env) {
  if (handler) return handler;
  const origins = String(env.CORS_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
  if (Buffer.byteLength(env.AUTH_TOKEN_SECRET || "") < 32 || !origins.length
    || !origins.every(origin => {
      try { const url = new URL(origin); return url.protocol === "https:" && url.origin === origin; }
      catch { return false; }
    })) throw new Error("Invalid API configuration");
  // Face Lab only (same rule as config/env.js): without a secret of at least 32 bytes, Face Lab
  // answers 503 and the rest of the API still runs.
  const arcadeSessionSecret = Buffer.byteLength(env.ARCADE_SESSION_SECRET || "") >= 32
    ? env.ARCADE_SESSION_SECRET : undefined;
  // League players only, the same rule: without the secret, /api/arcade/players answers 503.
  const playerIdentitySecret = Buffer.byteLength(env.PLAYER_IDENTITY_SECRET || "") >= 32
    ? env.PLAYER_IDENTITY_SECRET : undefined;
  // League rounds: without a valid ROUND_CONTENT_SECRET, /api/arcade/league answers 503; without the
  // Circuit pool key only Circuit Master and Legend are unavailable.
  // G.2 decision 4: the League runs only where its build declared it (LEAGUE_ENABLED, set with ENABLE_LEAGUE) and
  // its secrets are valid. Leftover secrets without the flag, or the flag without them, answer unavailable.
  const roundKeys = leagueOn(env) ? roundProtocolConfig.loadRoundKeys(env) : null;
  let poolKeys = null;
  try { poolKeys = circuitPoolKeys.loadPoolKeys(env); } catch { poolKeys = null; }

  const app = appModule.createApp({
    getPool: () => scope.getStore().pool,
    getClientIp: () => scope.getStore().clientIp,
    analytics: settingsForAnalytics(env),
    analyticsEdgeLimited: true,
    leagueReadsEdgeLimited: true,
    authTokenSecret: env.AUTH_TOKEN_SECRET,
    corsOrigins: origins,
    nodeEnv: "production",
    supabaseUrl: env.SUPABASE_URL,
    supabaseSecretKey: env.SUPABASE_SECRET_KEY,
    arcadeSessionSecret,
    playerIdentitySecret,
    roundKeys,
    poolKeys,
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

// The leaderboard publication check (every 5 minutes): the database publishes the day's copy only once the
// schedule's publication time (Dashboard; default 00:00 Riyadh) has come, and never twice a day.
const LEAGUE_PUBLICATION_CRON = "*/5 * * * *";
const codeOf = (error) => (error?.code === "P0001" && /^[a-z_]{1,40}$/.test(error.message) ? error.message : error?.code || "error");
// Counts, the date and the copies' size only. The 15 GB alert and 20 GB ceiling (P-3) are logged as errors.
function logPublication(event, report) {
  console.log(JSON.stringify({ event, ...report }));
  if (report.storage === "alert" || report.storage === "ceiling") {
    console.error(JSON.stringify({ event: "league_snapshot_storage_" + report.storage, snapshotBytes: report.snapshotBytes }));
  }
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const analyticsVisit = request.method === "POST" && isPath(pathname, collectionPath);
    let pool;
    try {
      if (pathname !== "/api" && !pathname.startsWith("/api/")) {
        return await env.ASSETS.fetch(request);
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
      // League reads: 600 a minute per network (G.2 decision 7). The binding is declared with the League; a League
      // that is configured without it fails closed.
      if ((request.method === "GET" || request.method === "HEAD") && /^\/api\/arcade\/league(?:\/|$)/i.test(pathname)) {
        if (env.LEAGUE_READ_LIMITER) {
          if (!(await env.LEAGUE_READ_LIMITER.limit({ key: networkKey(clientIp, env.AUTH_TOKEN_SECRET) })).success) {
            return new Response(JSON.stringify({ code: "rate_limited", message: "Too many requests. Try again in a moment." }), {
              status: 429, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "60" } });
          }
        } else if (leagueOn(env) && roundProtocolConfig.loadRoundKeys(env)) {
          return apiError(503, "Service temporarily unavailable.");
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
      return await scope.run({ pool, clientIp }, () => handle.fetch(request, env, ctx));
    } catch {
      console.error(JSON.stringify({ event: "api_request_failed" }));
      return apiError(503, "Service temporarily unavailable.");
    } finally {
      if (pool) ctx.waitUntil(pool.end().catch(() => {
        console.error(JSON.stringify({ event: "database_cleanup_failed" }));
      }));
    }
  },
  async scheduled(controller, env) {
    const league = leagueOn(env) && Boolean(roundProtocolConfig.loadRoundKeys(env));
    // The publication check takes the day's leaderboard copy when it is due (Stage F-1; schedule, migration 025),
    // and only that. A failure is logged and fails the run; the next check or the hourly upkeep takes it (RD-5).
    if (controller?.cron === LEAGUE_PUBLICATION_CRON) {
      if (!league) return;
      const pool = createPool(env);
      try {
        const report = await leaguePublication.publishScheduled(pool);
        if (report.created) logPublication(report.kind === "closing" ? "league_closing_published" : "league_publication", report);
      } catch (error) {
        console.error(JSON.stringify({ event: "league_publication_failed", code: codeOf(error) }));
        throw error;
      } finally { await pool.end(); }
      return;
    }
    const settings = settingsForAnalytics(env);
    // League upkeep runs only where the League is configured (its round secret is set); it never
    // stops the analytics cleanup, and the analytics cleanup never stops it.
    if (!settings && !league) return;
    const pool = createPool(env);
    let analyticsFailure = null;
    try {
      if (settings) {
        try { await analyticsRepository.cleanup(pool, settings); } catch (error) { analyticsFailure = error; }
      }
      if (league) {
        const report = await leagueMaintenance.runLeagueMaintenance(pool);
        console.log(JSON.stringify({ event: "league_maintenance", ...report }));
        if (report.publication && !report.publication.error) logPublication(report.publication.kind === "closing" && report.publication.created ? "league_closing_published" : "league_publication_catch_up", report.publication);
        // F-2a reminders (D47): a late closing copy, and the once-a-day reminder while results are provisional.
        if (report.finalization?.closingOverdue) console.error(JSON.stringify({ event: "league_closing_overdue" }));
        if (report.finalization?.finalPending) console.warn(JSON.stringify({ event: "league_final_pending", hoursSinceClosing: report.finalization.hoursSinceClosing }));
      }
    } finally { await pool.end(); }
    if (analyticsFailure) throw analyticsFailure; // as before: a failed analytics cleanup fails the run
  },
};
