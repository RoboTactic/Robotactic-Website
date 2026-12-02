const { createHmac } = require("node:crypto");

const collectionPath = "/api/public/analytics/visits";
const reportPath = "/api/admin/visitor-analytics";
const dashboardPath = "/dashboard/visitor-analytics";
const HALF_HOUR = 30 * 60 * 1000;

function analyticsInteger(value, fallback, min, max) {
  const number = value === undefined || value === "" ? fallback : Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error("Invalid visitor analytics limits or retention.");
  }
  return number;
}

function analyticsConfig(env, { local = false } = {}) {
  const timezone = env.ANALYTICS_TIMEZONE || "Asia/Riyadh";
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(timezone)) {
    throw new Error("Invalid visitor analytics reporting timezone.");
  }
  new Intl.DateTimeFormat("en", { timeZone: timezone });
  const accessTeam = env.ANALYTICS_ACCESS_TEAM || "";
  const accessAudience = env.ANALYTICS_ACCESS_AUD || "";
  const accessConfigured = /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(accessTeam)
    && /^[a-f0-9]{64}$/.test(accessAudience);
  return {
    timezone,
    dedupDays: analyticsInteger(env.ANALYTICS_DEDUP_DAYS, 90, 1, 3650),
    aggregateDays: analyticsInteger(env.ANALYTICS_AGGREGATE_DAYS, 400, 1, 3650),
    networkLimit: analyticsInteger(env.ANALYTICS_NETWORK_LIMIT, 240, 1, 100000),
    globalLimit: analyticsInteger(env.ANALYTICS_GLOBAL_LIMIT, 3000, 1, 100000),
    accessTeam: accessConfigured ? accessTeam : "",
    accessAudience: accessConfigured ? accessAudience : "",
    local,
  };
}

function loadAnalyticsConfig(env, options) {
  try { return analyticsConfig(env, options); }
  catch {
    console.error("Invalid visitor analytics configuration. Analytics is disabled.");
    return null;
  }
}

function networkKey(ip, secret) {
  // URL normalizes IPv6 spellings. Use the shared /64 prefix so rotating interface addresses
  // cannot reset the limit. No IP or network key reaches the analytics database.
  let network = ip || "unknown";
  if (network.startsWith("::ffff:") && network.includes(".")) network = network.slice(7);
  if (network.includes(":")) {
    try {
      const host = new URL(`http://[${network}]`).hostname.slice(1, -1);
      const [before, after] = host.split("::");
      const first = before ? before.split(":") : [];
      const last = after ? after.split(":") : [];
      network = (after === undefined ? first : [
        ...first, ...Array(8 - first.length - last.length).fill("0"), ...last,
      ]).slice(0, 4).join(":");
    } catch { network = "unknown"; }
  }
  return createHmac("sha256", secret).update(`analytics-network:${network}`).digest("hex");
}

function isPath(pathname, path) {
  try { return decodeURIComponent(pathname).replace(/\/{2,}/g, "/").replace(/\/$/, "").toLowerCase() === path; }
  catch { return false; }
}

module.exports = { analyticsConfig, loadAnalyticsConfig, collectionPath, reportPath, dashboardPath, HALF_HOUR, isPath, networkKey };
