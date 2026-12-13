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
    triggers: [triggers.scheduled({ schedule: "17 * * * *" })],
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
      // League players (nickname and Player Code). Without the secret only /api/arcade/players answers 503.
      ...(settings.ENABLE_LEAGUE === "true" ? { PLAYER_IDENTITY_SECRET: bindings.secret() } : {}),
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
