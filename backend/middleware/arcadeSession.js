const { createHash, createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const { SESSION_COOKIE, SESSION_TTL_SECONDS, ROUND_TTL_SECONDS } = require("../config/faceLab");

// Anonymous Face Lab session: `<id>.<expiry>.<HMAC>` in an HttpOnly cookie. Only SHA-256(id)
// reaches the database; the cookie itself is never stored or logged.
const sign = (value, secret) => createHmac("sha256", secret).update(value).digest("base64url");

function readSession(value, secret, now = Date.now()) {
  const [id, expiry, signature, extra] = String(value || "").split(".");
  if (!id || !expiry || !signature || extra || !/^[A-Za-z0-9_-]{43}$/.test(id) || !/^\d{1,12}$/.test(expiry)) return null;
  const expected = Buffer.from(sign(`${id}.${expiry}`, secret));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  const expiresAt = Number(expiry) * 1000;
  if (expiresAt <= now) return null;
  return { hash: createHash("sha256").update(id).digest("hex"), expiresAt };
}

function createSession(secret, now = Date.now()) {
  const id = randomBytes(32).toString("base64url");
  const expiry = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  const cookie = `${id}.${expiry}.${sign(`${id}.${expiry}`, secret)}`;
  return { cookie, ...readSession(cookie, secret, now) };
}

// Approved flags (D12): HttpOnly; Secure; SameSite=Strict; Path=/api/arcade. Secure is kept
// locally too; Chromium and Firefox accept it on http://localhost.
const cookieOptions = () => ({
  httpOnly: true, secure: true, sameSite: "strict", path: "/api/arcade", maxAge: SESSION_TTL_SECONDS * 1000,
});

function arcadeSession(secret) {
  return function attachArcadeSession(request, response, next) {
    request.arcadeSession = readSession(request.cookies?.[SESSION_COOKIE], secret);
    // New rounds need a session that outlives them; start a fresh one when it would not.
    request.ensureArcadeSession = () => {
      const current = request.arcadeSession;
      if (current && current.expiresAt - Date.now() > ROUND_TTL_SECONDS * 1000) return current;
      const created = createSession(secret);
      response.cookie(SESSION_COOKIE, created.cookie, cookieOptions());
      request.arcadeSession = { hash: created.hash, expiresAt: created.expiresAt };
      return request.arcadeSession;
    };
    next();
  };
}

module.exports = { arcadeSession, readSession, createSession, cookieOptions };
