require("dotenv").config();
const { loadAnalyticsConfig } = require("./visitorAnalytics");

const port = Number(process.env.PORT || 3000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const authTokenSecret = process.env.AUTH_TOKEN_SECRET;

if (!authTokenSecret || Buffer.byteLength(authTokenSecret) < 32) {
  throw new Error("AUTH_TOKEN_SECRET must contain at least 32 bytes.");
}

// Face Lab only: without a valid secret, Face Lab answers 503 and the rest of the API still runs.
const arcadeSessionSecret = process.env.ARCADE_SESSION_SECRET;
const arcadeSessionSecretValid = Boolean(arcadeSessionSecret) && Buffer.byteLength(arcadeSessionSecret) >= 32;
if (arcadeSessionSecret && !arcadeSessionSecretValid) {
  console.warn("ARCADE_SESSION_SECRET must contain at least 32 bytes; Face Lab is disabled.");
}

// League players only: without a valid secret, /api/arcade/players answers 503 and the rest still runs.
const playerIdentitySecret = process.env.PLAYER_IDENTITY_SECRET;
const playerIdentitySecretValid = Boolean(playerIdentitySecret) && Buffer.byteLength(playerIdentitySecret) >= 32;
if (playerIdentitySecret && !playerIdentitySecretValid) {
  console.warn("PLAYER_IDENTITY_SECRET must contain at least 32 bytes; League players are disabled.");
}

// League rounds (stage D): without a valid ROUND_CONTENT_SECRET, /api/arcade/league answers 503.
// Circuit Master and Legend also need the pool key (CIRCUIT_POOL_KEY…); without it only those levels are unavailable.
const { loadRoundKeys } = require("./roundProtocol");
const { loadPoolKeys } = require("../services/circuitPoolKeys");
const roundKeys = loadRoundKeys(process.env);
if (process.env.ROUND_CONTENT_SECRET && !roundKeys) console.warn("ROUND_CONTENT_SECRET is not valid; League rounds are disabled.");
let poolKeys = null;
try { poolKeys = loadPoolKeys(process.env); }
catch { console.warn("The Circuit pool key is not valid; Circuit Master and Legend are unavailable in the League."); }

module.exports = {
  nodeEnv: process.env.NODE_ENV || "development",
  port,
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL === "true",
  corsOrigins,
  authTokenSecret,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
  analytics: loadAnalyticsConfig(process.env),
  arcadeSessionSecret: arcadeSessionSecretValid ? arcadeSessionSecret : undefined,
  playerIdentitySecret: playerIdentitySecretValid ? playerIdentitySecret : undefined,
  roundKeys,
  poolKeys,
  // G.2 decision 4: LEAGUE_ENABLED=false turns League rounds off on this server (they answer unavailable).
  leagueEnabled: process.env.LEAGUE_ENABLED !== "false",
};
