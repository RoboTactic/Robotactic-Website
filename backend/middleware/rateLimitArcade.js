const { networkKey } = require("../config/visitorAnalytics");
const { faceLabError } = require("../config/faceLab");

// Fixed one-minute window per client-network key (an HMAC of the IP; raw IPs are never kept).
function createArcadeLimiter(limit, secret) {
  let minute;
  const counts = new Map();
  return function limitArcade(request, response, next) {
    const currentMinute = Math.floor(Date.now() / 60_000);
    if (minute !== currentMinute) {
      minute = currentMinute;
      counts.clear();
    }
    const key = networkKey(request.ip, secret);
    const count = counts.get(key) || 0;
    if (count >= limit) {
      response.set("Retry-After", "60");
      return next(faceLabError("rate_limited"));
    }
    counts.set(key, count + 1);
    next();
  };
}

module.exports = { createArcadeLimiter };
