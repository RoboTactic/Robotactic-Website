const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { readSession, createSession, cookieOptions } = require("../middleware/arcadeSession");
const { createArcadeLimiter } = require("../middleware/rateLimitArcade");
const { createArcadeRoutes } = require("../routes/arcadeRoutes");
const service = require("../services/faceLabService");
const { FACE_LAB_LEVELS, ERRORS, faceLabError } = require("../config/faceLab");

const secret = "fixture-only-secret-with-at-least-32-bytes";
const codeOf = (fn) => { try { fn(); } catch (error) { return error.faceLabCode; } return null; };

test("Face Lab level shapes match the game's levels", async () => {
  const rules = await import(pathToFileURL(path.join(__dirname, "../../frontend/src/arcade/games/facelab/rules.js")));
  for (const [level, counts] of Object.entries(FACE_LAB_LEVELS)) {
    assert.deepEqual(Object.values(rules.FACELAB_LEVELS[level].parts).map((options) => options.length), [...counts]);
  }
  assert.deepEqual(Object.keys(rules.FACELAB_LEVELS).sort(), Object.keys(FACE_LAB_LEVELS).sort());
});

test("Face Lab check requests are validated before the database", () => {
  assert.deepEqual(service.readCheck({ checkNumber: 1, robot: [0, 1, 2] }), { checkNumber: 1, robot: [0, 1, 2] });
  assert.deepEqual(service.readCheck({ checkNumber: 61, robot: [4, 4, 4, 4, 4] }).checkNumber, 61);
  for (const body of [
    null, [], { checkNumber: 0, robot: [0, 0, 0] }, { checkNumber: -1, robot: [0, 0, 0] },
    { checkNumber: 62, robot: [0, 0, 0] }, { checkNumber: 1.5, robot: [0, 0, 0] }, { checkNumber: "1", robot: [0, 0, 0] },
    { checkNumber: 1, robot: [0, 0] }, { checkNumber: 1, robot: [0, 0, 3] }, { checkNumber: 1, robot: [0, -1, 0] },
    { checkNumber: 1, robot: ["0", 0, 0] }, { checkNumber: 1, robot: [0, 0, 0], answer: [0, 0, 0] },
    { checkNumber: 1, robot: [0, 0, 0, 0, 0, 0] }, { checkNumber: 1 },
  ]) assert.equal(codeOf(() => service.readCheck(body)), "bad_request", JSON.stringify(body));
});

test("Face Lab session cookies are signed, expire and store only a hash", () => {
  const now = Date.UTC(2026, 11, 3);
  const session = createSession(secret, now);
  assert.match(session.hash, /^[0-9a-f]{64}$/);
  assert.ok(!session.cookie.includes(session.hash));
  assert.deepEqual(readSession(session.cookie, secret, now), { hash: session.hash, expiresAt: session.expiresAt });
  assert.equal(session.expiresAt - now, 24 * 60 * 60 * 1000);
  assert.equal(readSession(session.cookie, secret, session.expiresAt), null, "expired");
  assert.equal(readSession(session.cookie, `${secret}-other`, now), null, "other secret");
  const [id, expiry, signature] = session.cookie.split(".");
  assert.equal(readSession(`${id}.${Number(expiry) + 999}.${signature}`, secret, now), null, "extended expiry");
  assert.equal(readSession(`${id}.${expiry}`, secret, now), null);
  assert.equal(readSession(`${session.cookie}.x`, secret, now), null);
  assert.equal(readSession(undefined, secret, now), null);
  assert.deepEqual(cookieOptions(), {
    httpOnly: true, secure: true, sameSite: "strict", path: "/api/arcade", maxAge: 24 * 60 * 60 * 1000,
  });
});

test("Face Lab limiter allows the per-minute budget per network key and then answers rate_limited", () => {
  const limiter = createArcadeLimiter(3, secret);
  const response = { headers: {}, set(name, value) { this.headers[name] = value; } };
  const run = (ip) => { let result; limiter({ ip }, response, (error) => { result = error?.faceLabCode || "ok"; }); return result; };
  assert.deepEqual([run("203.0.113.5"), run("203.0.113.5"), run("203.0.113.5"), run("203.0.113.5")], ["ok", "ok", "ok", "rate_limited"]);
  assert.equal(run("198.51.100.7"), "ok");
  assert.equal(response.headers["Retry-After"], "60");
});

test("Face Lab errors use the approved codes and statuses", () => {
  assert.deepEqual(Object.keys(ERRORS).sort(), ["bad_request", "check_conflict", "check_limit", "origin_not_allowed",
    "out_of_order", "rate_limited", "repeat_robot", "round_expired", "round_not_found", "round_solved", "too_fast", "unavailable"]);
  assert.equal(faceLabError("check_limit").statusCode, 423);
  assert.equal(faceLabError("not_a_code").faceLabCode, "unavailable");
});

test("without ARCADE_SESSION_SECRET only Face Lab answers 503 unavailable", async () => {
  const router = createArcadeRoutes({ pool: null, corsOrigins: [], arcadeSessionSecret: undefined });
  const result = await new Promise((resolve) => {
    const response = {
      statusCode: 0, status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); }, setHeader() {}, getHeader() {},
    };
    router({ method: "POST", url: "/face-lab/rounds", headers: {}, body: { level: "trainee" } }, response, () => resolve(null));
  });
  assert.deepEqual(result, { status: 503, body: { code: "unavailable", message: ERRORS.unavailable[1] } });
});
