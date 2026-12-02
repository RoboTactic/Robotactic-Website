const { networkKey } = require("../config/visitorAnalytics");

function createLocalAnalyticsLimiter(config, secret) {
  let minute;
  let total = 0;
  const networks = new Map();
  return (request, response, next) => {
    const currentMinute = Math.floor(Date.now() / 60_000);
    if (minute !== currentMinute) {
      minute = currentMinute;
      total = 0;
      networks.clear();
    }
    const key = networkKey(request.ip, secret);
    const count = networks.get(key) || 0;
    if (count >= config.networkLimit || total >= config.globalLimit) {
      response.set("Retry-After", "60").status(429).json({ message: "Too many requests. Try again later." });
      return;
    }
    networks.set(key, count + 1);
    total++;
    next();
  };
}

module.exports = { createLocalAnalyticsLimiter };
