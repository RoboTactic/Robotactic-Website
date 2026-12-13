const { networkKey } = require("../config/visitorAnalytics");

/*
  League read protection (G.2 decision 7): at most 600 League reads (GET and HEAD under /api/arcade/league) per
  minute per network. On Cloudflare the Worker enforces it before the app with the LEAGUE_READ_LIMITER binding
  (worker.mjs); this in-memory fixed window does the same for the Node server. The network is the client's
  address as the server sees it (CF-Connecting-IP on the Worker; the socket address in Node, never a header the
  client sets), reduced to its /64 for IPv6 and keyed with the server secret, so no address is kept.
  No cache is added (decision 7).
*/
const LEAGUE_READS_PER_MINUTE = 600;

function createLeagueReadLimiter({ secret, limit = LEAGUE_READS_PER_MINUTE, windowMs = 60_000, now = Date.now } = {}) {
  let window = null;
  const counts = new Map();
  return {
    limit,
    // true when this network may read once more in the current window
    take(ip) {
      const current = Math.floor(now() / windowMs);
      if (window !== current) { window = current; counts.clear(); }
      const key = networkKey(ip, secret);
      const used = counts.get(key) || 0;
      if (used >= limit) return false;
      counts.set(key, used + 1);
      return true;
    },
  };
}

module.exports = { createLeagueReadLimiter, LEAGUE_READS_PER_MINUTE };
