/*
  The League part of the deploy check (scripts/checkCloudflareConfig.mjs), kept pure so it is tested
  (tests/league-config.test.mjs). Never reads a secret.
  - G.2 decision 4: the public build flag VITE_ENABLE_LEAGUE (shows the League screens) must equal ENABLE_LEAGUE (declares
    the Worker's League bindings, its runtime switch LEAGUE_ENABLED and its secrets). A mismatch would ship League
    screens without a League, or a League nobody can reach.
  - With the League on, every non-secret part is present and well formed, so a deploy cannot run a partial League.
*/
export function leagueConfigProblems(settings) {
  const problems = [];
  const server = settings.ENABLE_LEAGUE === "true";
  const browser = settings.VITE_ENABLE_LEAGUE === "true";
  if (server !== browser) problems.push(`VITE_ENABLE_LEAGUE (${browser}) must equal ENABLE_LEAGUE (${server})`);
  if (!server) return problems;
  const version = Number(settings.ROUND_CONTENT_KEY_VERSION || "1");
  if (!Number.isInteger(version) || version < 1 || version > 32767) problems.push("ROUND_CONTENT_KEY_VERSION must be a whole number from 1");
  if (!/^p[0-9]{1,4}$/.test(settings.CIRCUIT_POOL_KEY_ID || "")) problems.push("CIRCUIT_POOL_KEY_ID must be p1, p2, …");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(settings.CIRCUIT_POOL_KEY_CHECK || "")) problems.push("CIRCUIT_POOL_KEY_CHECK must be the key check printed by generateCircuitBoards.js --check");
  if (settings.CIRCUIT_POOL_PREVIOUS_KEY_ID && (!/^p[0-9]{1,4}$/.test(settings.CIRCUIT_POOL_PREVIOUS_KEY_ID)
    || settings.CIRCUIT_POOL_PREVIOUS_KEY_ID === settings.CIRCUIT_POOL_KEY_ID || !settings.CIRCUIT_POOL_PREVIOUS_KEY_CHECK)) {
    problems.push("CIRCUIT_POOL_PREVIOUS_KEY_ID must be another p… id with its CIRCUIT_POOL_PREVIOUS_KEY_CHECK");
  }
  return problems;
}
