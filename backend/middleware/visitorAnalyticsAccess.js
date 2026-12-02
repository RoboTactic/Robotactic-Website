const { createPublicKey, verify } = require("node:crypto");
const { httpError } = require("../utils/httpError");

function createAccessVerifier(config) {
  let keyset;
  let validUntil = 0;
  async function keys() {
    if (Date.now() < validUntil) return keyset;
    const response = await fetch(`https://${config.accessTeam}/cdn-cgi/access/certs`, {
      redirect: "error", signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error("Access keys unavailable.");
    keyset = (await response.json()).keys;
    validUntil = Date.now() + 5 * 60 * 1000;
    return keyset;
  }
  return async function hasAccess(token) {
    if (!config.accessTeam || typeof token !== "string" || token.length > 8192
      || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return false;
    try {
      const [header, payload, signature] = token.split(".");
      const { alg, kid } = JSON.parse(Buffer.from(header, "base64url"));
      const { iss, aud, exp, nbf, type } = JSON.parse(Buffer.from(payload, "base64url"));
      const now = Date.now() / 1000;
      if (alg !== "RS256" || typeof kid !== "string" || iss !== `https://${config.accessTeam}`
        || !Array.isArray(aud) || !aud.includes(config.accessAudience) || type !== "app"
        || !Number.isFinite(exp) || exp <= now || (nbf !== undefined && (!Number.isFinite(nbf) || nbf > now))) return false;
      const jwk = (await keys()).find(key => key.kid === kid && key.kty === "RSA");
      return Boolean(jwk && verify("RSA-SHA256", Buffer.from(`${header}.${payload}`),
        createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(signature, "base64url")));
    } catch { return false; }
  };
}

function analyticsAccess({ config, getHostingAccess }) {
  return function requireAnalyticsAccess(request, _response, next) {
    // Local development uses the real socket, ignoring forwarded addresses and Host overrides.
    const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress);
    const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.get("host") || "");
    if (getHostingAccess?.() || (config?.local && loopback && localHost)) return next();
    next(httpError(403, "Visitor analytics requires private access."));
  };
}

module.exports = { analyticsAccess, createAccessVerifier };
