import { loadEnv } from "vite";
import { fileURLToPath } from "node:url";
import { leagueConfigProblems } from "./leagueConfigCheck.mjs";

const directory = fileURLToPath(new URL("../frontend/", import.meta.url));
const settings = { ...loadEnv("cloudflare", directory, ""), ...process.env };
const origins = String(settings.CORS_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
const validOrigin = origin => {
  try { const url = new URL(origin); return url.protocol === "https:" && url.origin === origin; }
  catch { return false; }
};
// League (scripts/leagueConfigCheck.mjs): the build flags match (G.2 decision 4), and with the League on every
// non-secret part is present and well formed (the secrets themselves are Worker secrets this check never reads).
const leagueProblems = leagueConfigProblems(settings);
if (leagueProblems.length) {
  console.error(`The League configuration is not consistent: ${leagueProblems.join("; ")}. See docs/league-operations.md.`);
  process.exitCode = 1;
}
if (!/^[a-f0-9]{32}$/i.test(settings.HYPERDRIVE_ID || "") || !origins.length || !origins.every(validOrigin)) {
  console.error("Set a real HYPERDRIVE_ID and exact HTTPS CORS_ORIGINS in frontend/.env before deploying. See docs/cloudflare-deployment.md.");
  process.exitCode = 1;
}
