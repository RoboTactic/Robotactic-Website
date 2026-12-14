const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {
  generatePlayerCode, formatPlayerCode, normalizePlayerCode, nicknameValid, createIdentityKeys, ALPHABET, CODE_LENGTH,
} = require("../services/playerIdentity");
const { createPlayerRoutes } = require("../routes/playerRoutes");

const SECRET = "fixture-only-player-identity-secret-32-bytes!";

test("Player Codes: 16 symbols of Crockford base 32 (80 bits), unbiased, no repeats in 50,000", () => {
  assert.equal(ALPHABET.length, 32);
  assert.ok(![..."ILOU"].some((c) => ALPHABET.includes(c)), "no I, L, O or U");
  const seen = new Set();
  const counts = new Map([...ALPHABET].map((c) => [c, 0]));
  for (let i = 0; i < 50_000; i += 1) {
    const code = generatePlayerCode();
    assert.equal(code.length, CODE_LENGTH);
    assert.ok(!seen.has(code));
    seen.add(code);
    for (const c of code) counts.set(c, counts.get(c) + 1);
  }
  // 800,000 symbols over 32 values: each expected 25,000; a biased draw would stray far further than 3%.
  for (const [symbol, count] of counts) assert.ok(Math.abs(count - 25_000) < 750, `${symbol}: ${count}`);
  // Every bit pattern is reachable: all zeros and all ones.
  assert.equal(generatePlayerCode(() => Buffer.alloc(10, 0)), "0".repeat(16));
  assert.equal(generatePlayerCode(() => Buffer.alloc(10, 255)), "Z".repeat(16));
  assert.equal(formatPlayerCode("0123456789ABCDEF"), "0123-4567-89AB-CDEF");
});

test("a typed code is read the forgiving way, and anything else is not a code", () => {
  assert.equal(normalizePlayerCode("abcd-efgh-jkmn-pqrs"), "ABCDEFGHJKMNPQRS");
  assert.equal(normalizePlayerCode(" ABCD EFGH JKMN PQRS "), "ABCDEFGHJKMNPQRS");
  assert.equal(normalizePlayerCode("O1I1-L000-0000-0000"), "0111100000000000", "O reads as 0; I and L as 1");
  for (const bad of ["", "ABCD", "ABCD-EFGH-JKMN-PQRSX", "ABCD-EFGH-JKMN-PQRU", "ABCD-EFGH-JKMN-PQR!", null, 5, "x".repeat(41)]) {
    assert.equal(normalizePlayerCode(bad), null, String(bad));
  }
});

test("code hashes are keyed by the server secret; malformed input is hashed too and never matches a code", () => {
  const keys = createIdentityKeys(SECRET);
  const code = generatePlayerCode();
  assert.equal(keys.codeHash(code).length, 32);
  assert.deepEqual(keys.codeHash(code), keys.codeHash(formatPlayerCode(code).toLowerCase()), "the same code typed differently");
  assert.notDeepEqual(keys.codeHash(code), createIdentityKeys("another-fixture-identity-secret-of-32-bytes").codeHash(code), "another secret, another hash");
  assert.notDeepEqual(keys.codeHash(code), require("node:crypto").createHash("sha256").update(code).digest(), "not a plain hash");
  assert.deepEqual(keys.codeHash("not a code"), keys.codeHash("also not a code"), "every malformed input hashes the same");
  assert.notDeepEqual(keys.codeHash("not a code"), keys.codeHash(code));
  assert.throws(() => createIdentityKeys("short"), /at least 32 bytes/);
  assert.throws(() => createIdentityKeys(undefined), /at least 32 bytes/);
});

test("device cookies: only the server can make one; altered, forged or expired cookies are no device", () => {
  const keys = createIdentityKeys(SECRET);
  const device = keys.newDevice(1_000_000);
  assert.match(device.hash, /^[0-9a-f]{64}$/);
  assert.equal(keys.readDevice(device.cookie, 1_000_000), device.hash);
  const [id, expiry, signature] = device.cookie.split(".");
  assert.equal(keys.readDevice(`${id}.${Number(expiry) + 1}.${signature}`, 1_000_000), null, "a longer expiry");
  assert.equal(keys.readDevice(`${"A".repeat(43)}.${expiry}.${signature}`, 1_000_000), null, "another id");
  assert.equal(keys.readDevice(`${id}.${expiry}.${signature.slice(0, -1)}x`, 1_000_000), null);
  assert.equal(keys.readDevice(`${device.cookie}.extra`, 1_000_000), null);
  assert.equal(keys.readDevice(device.cookie, device.expiresAt), null, "expired");
  assert.equal(createIdentityKeys("another-fixture-identity-secret-of-32-bytes").readDevice(device.cookie, 1_000_000), null, "another server's cookie");
  for (const junk of [undefined, "", "a.b.c", "x".repeat(500)]) assert.equal(keys.readDevice(junk), null);
  assert.notEqual(keys.networkKey("203.0.113.5"), keys.networkKey("203.0.113.6"));
  assert.ok(!keys.networkKey("203.0.113.5").includes("203"), "no IP in the key");
});

test("nicknames follow C37: Arabic or English letters, digits and underscore, 3–16, scripts not mixed", () => {
  for (const ok of ["Ali", "robot_42", "Zx9", "A".repeat(16), "أحمد", "سارة_٢", "ليان22", "روبوت_1", "abc٣"]) assert.ok(nicknameValid(ok), ok);
  for (const bad of ["Al", "A".repeat(17), "ali-b", "ali b", "Aliأحمد", "123", "___", "٣٣٣", "émile", "Ali!", "", null, "ﷲ", "😀ali"]) assert.ok(!nicknameValid(bad), String(bad));
});

test("without its secret, every player route answers 503 and sends no-store", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/arcade/players", createPlayerRoutes({ pool: null, corsOrigins: ["https://robotactic.example.com"], identitySecret: undefined }));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  try {
    for (const [method, path] of [["GET", "/me"], ["POST", "/"], ["POST", "/restore"], ["POST", "/forget"]]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/arcade/players${path}`, { method, headers: { "Content-Type": "application/json" }, body: method === "POST" ? "{}" : undefined });
      assert.equal(response.status, 503, path);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), { code: "unavailable", message: "Players are not available right now." });
    }
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
