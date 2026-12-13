import { loadEnv } from "vite";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("../frontend/", import.meta.url));
const settings = { ...loadEnv("cloudflare", directory, ""), ...process.env };
const origins = String(settings.CORS_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
const validOrigin = origin => {
  try { const url = new URL(origin); return url.protocol === "https:" && url.origin === origin; }
  catch { return false; }
};
// League: every non-secret part present and well formed, so a deploy cannot run a partial League (the secrets
// themselves are Worker secrets this check never reads).
if (settings.ENABLE_LEAGUE === "true") {
  const version = Number(settings.ROUND_CONTENT_KEY_VERSION || "1");
  const problems = [];
  if (!Number.isInteger(version) || version < 1 || version > 32767) problems.push("ROUND_CONTENT_KEY_VERSION must be a whole number from 1");
  if (!/^p[0-9]{1,4}$/.test(settings.CIRCUIT_POOL_KEY_ID || "")) problems.push("CIRCUIT_POOL_KEY_ID must be p1, p2, …");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(settings.CIRCUIT_POOL_KEY_CHECK || "")) problems.push("CIRCUIT_POOL_KEY_CHECK must be the key check printed by generateCircuitBoards.js --check");
  if (settings.CIRCUIT_POOL_PREVIOUS_KEY_ID && (!/^p[0-9]{1,4}$/.test(settings.CIRCUIT_POOL_PREVIOUS_KEY_ID)
    || settings.CIRCUIT_POOL_PREVIOUS_KEY_ID === settings.CIRCUIT_POOL_KEY_ID || !settings.CIRCUIT_POOL_PREVIOUS_KEY_CHECK)) {
    problems.push("CIRCUIT_POOL_PREVIOUS_KEY_ID must be another p… id with its CIRCUIT_POOL_PREVIOUS_KEY_CHECK");
  }
  if (problems.length) {
    console.error(`ENABLE_LEAGUE=true needs a complete League configuration: ${problems.join("; ")}. See docs/league-operations.md.`);
    process.exitCode = 1;
  }
}
if (!/^[a-f0-9]{32}$/i.test(settings.HYPERDRIVE_ID || "") || !origins.length || !origins.every(validOrigin)) {
  console.error("Set a real HYPERDRIVE_ID and exact HTTPS CORS_ORIGINS in frontend/.env before deploying. See docs/cloudflare-deployment.md.");
  process.exitCode = 1;
}
