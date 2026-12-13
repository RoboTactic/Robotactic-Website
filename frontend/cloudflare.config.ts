import { bindings, defineConfig, triggers } from "cf/config";
import { loadEnv } from "vite";

const settings = { ...loadEnv("cloudflare", import.meta.dirname, ""), ...process.env };

export default defineConfig({
  worker: {
    name: "robotactic",
    entrypoint: "../backend/worker.mjs",
    compatibilityDate: "2026-11-09",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    previewUrls: false,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api", "/api/*"],
    },
    // Hourly upkeep (analytics and League), and every 5 minutes the League's publication check: it takes the day's
    // leaderboard copy once the time saved in the Dashboard schedule (default 00:00 Riyadh) has come.
    triggers: [triggers.scheduled({ schedule: "17 * * * *" }), triggers.scheduled({ schedule: "*/5 * * * *" })],
    // Custom CPU limits require Workers Paid. Keep password hashing unchanged on Free.
    ...(settings.WORKERS_PAID_PLAN === "true" ? { limits: { cpuMs: 1000 } } : {}),
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, invocationLogs: false },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
    env: {
      ASSETS: bindings.assets(),
      HYPERDRIVE: bindings.hyperdrive({
        id: settings.HYPERDRIVE_ID || "REPLACE_WITH_HYPERDRIVE_ID",
      }),
      CORS_ORIGINS: bindings.text(settings.CORS_ORIGINS || ""),
      SUPABASE_URL: bindings.text(settings.SUPABASE_URL || ""),
      AUTH_TOKEN_SECRET: bindings.secret(),
      // Preview can run without image uploads; never supply a placeholder secret.
      ...(settings.ENABLE_IMAGE_UPLOADS === "true" ? { SUPABASE_SECRET_KEY: bindings.secret() } : {}),
      // Arcade Face Lab sessions. Without the secret only Face Lab answers 503; never supply a placeholder.
      ...(settings.ENABLE_FACE_LAB === "true" ? { ARCADE_SESSION_SECRET: bindings.secret() } : {}),
      // League (players, competitive rounds, Circuit pool, leaderboards). Names only: every value is set as a
      // Worker secret or a build variable, never here. Without a secret its part answers 503 (fail closed);
      // scripts/checkCloudflareConfig.mjs refuses to deploy an incomplete League configuration.
      ...(settings.ENABLE_LEAGUE === "true" ? {
        // The runtime half of G.2 decision 4: the League answers as available only when this is "true" and its
        // secrets are set; the public build flag VITE_ENABLE_LEAGUE must match ENABLE_LEAGUE (deploy check).
        LEAGUE_ENABLED: bindings.text("true"),
        // League reads: 600 a minute per network (G.2 decision 7).
        LEAGUE_READ_LIMITER: bindings.rateLimit({ namespace: "1005", simple: { limit: 600, period: 60 } }),
        PLAYER_IDENTITY_SECRET: bindings.secret(),
        ROUND_CONTENT_SECRET: bindings.secret(),
        ROUND_CONTENT_KEY_VERSION: bindings.text(settings.ROUND_CONTENT_KEY_VERSION || "1"),
        // Only during a round-secret rotation (version above 1): the previous secret, for one round lifetime.
        ...(Number(settings.ROUND_CONTENT_KEY_VERSION || "1") > 1 ? { ROUND_CONTENT_SECRET_PREVIOUS: bindings.secret() } : {}),
        CIRCUIT_POOL_KEY: bindings.secret(),
        CIRCUIT_POOL_KEY_ID: bindings.text(settings.CIRCUIT_POOL_KEY_ID || ""),
        CIRCUIT_POOL_KEY_CHECK: bindings.text(settings.CIRCUIT_POOL_KEY_CHECK || ""),
        // Only during a pool-key rotation: the previous key, until its boards are used or retired.
        ...(settings.CIRCUIT_POOL_PREVIOUS_KEY_ID ? {
          CIRCUIT_POOL_PREVIOUS_KEY: bindings.secret(),
          CIRCUIT_POOL_PREVIOUS_KEY_ID: bindings.text(settings.CIRCUIT_POOL_PREVIOUS_KEY_ID),
          CIRCUIT_POOL_PREVIOUS_KEY_CHECK: bindings.text(settings.CIRCUIT_POOL_PREVIOUS_KEY_CHECK || ""),
        } : {}),
      } : {}),
      LOGIN_RATE_LIMITER: bindings.rateLimit({ namespace: "1001", simple: { limit: 5, period: 60 } }),
      ADMIN_RATE_LIMITER: bindings.rateLimit({ namespace: "1002", simple: { limit: 60, period: 60 } }),
      ANALYTICS_NETWORK_LIMITER: bindings.rateLimit({ namespace: "1003",
        simple: { limit: Number(settings.ANALYTICS_NETWORK_LIMIT || 240), period: 60 } }),
      ANALYTICS_GLOBAL_LIMITER: bindings.rateLimit({ namespace: "1004",
        simple: { limit: Number(settings.ANALYTICS_GLOBAL_LIMIT || 3000), period: 60 } }),
      ANALYTICS_TIMEZONE: bindings.text(settings.ANALYTICS_TIMEZONE || "Asia/Riyadh"),
      ANALYTICS_DEDUP_DAYS: bindings.text(settings.ANALYTICS_DEDUP_DAYS || "90"),
      ANALYTICS_AGGREGATE_DAYS: bindings.text(settings.ANALYTICS_AGGREGATE_DAYS || "400"),
    },
  },
});
