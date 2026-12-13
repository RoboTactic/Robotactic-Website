const { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } = require("node:crypto");

/*
  The Circuit Rush pool key (RELEASE-PLAN.md decision 2): one symmetric key, held by the API and by the
  operator's generator, never by the database.

    encryption key = HKDF-SHA256(pool secret, "robotactic", "rt-circuit-pool-enc-v1")
    dedup key      = HKDF-SHA256(pool secret, "robotactic", "rt-circuit-pool-dedup-v1")
    key check      = HKDF-SHA256(pool secret, "robotactic", "rt-circuit-pool-check-v1"), 16 bytes, hex
    dedup tag      = HMAC-SHA256(dedup key, canonical board text)
    record         = iv(12), ct = AES-256-GCM(encryption key, board text, AAD) ‖ tag(16)
    AAD            = "rt-circuit-pool-v1|" level "|" key id "|" dedup tag (hex)

  Only holders of the pool secret can write a record the API accepts: the GCM tag authenticates the
  board, its level, its key id and its dedup tag together. The key check is not secret; it lets the API
  refuse a misconfigured key before it can set any board aside as unreadable.
*/
const SALT = Buffer.from("robotactic");
const MIN_SECRET_BYTES = 32;
const KEY_ID = /^p[0-9]{1,4}$/;
const LEVELS = ["master", "legend"];

class PoolRecordError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "PoolRecordError";
    this.reason = reason; // 'decrypt' | 'key'
  }
}

const derive = (secret, info, length = 32) => Buffer.from(hkdfSync("sha256", secret, SALT, info, length));
const keyCheckOf = (secret) => derive(Buffer.from(secret), "rt-circuit-pool-check-v1", 16).toString("hex");
const aadOf = (level, keyId, dedupTag) => Buffer.from(`rt-circuit-pool-v1|${level}|${keyId}|${Buffer.from(dedupTag).toString("hex")}`);

/*
  keys: [{ id: 'p1', secret, check }]. A key is usable only when its secret is at least 32 bytes and
  its configured check matches; others are listed in `unusable` (with a reason) and never used.
*/
function createPoolKeys(keys = []) {
  const usable = new Map();
  const unusable = [];
  for (const { id, secret, check } of keys) {
    if (typeof id !== "string" || !KEY_ID.test(id)) { unusable.push({ id, reason: "bad_id" }); continue; }
    const bytes = secret ? Buffer.from(String(secret)) : Buffer.alloc(0);
    if (bytes.length < MIN_SECRET_BYTES) { unusable.push({ id, reason: "missing_secret" }); continue; }
    const expected = Buffer.from(keyCheckOf(bytes));
    const given = Buffer.from(String(check || ""));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) { unusable.push({ id, reason: "check_mismatch" }); continue; }
    usable.set(id, { enc: derive(bytes, "rt-circuit-pool-enc-v1"), dedup: derive(bytes, "rt-circuit-pool-dedup-v1") });
  }
  const of = (id) => {
    const key = usable.get(id);
    if (!key) throw new PoolRecordError("key");
    return key;
  };
  return {
    usableKeyIds: () => [...usable.keys()],
    unusable: () => unusable.map((entry) => ({ ...entry })),

    dedupTag: (keyId, text) => createHmac("sha256", of(keyId).dedup).update(text).digest(),

    /* → { level, dedupTag, iv, ct } for the board text (already validated by the caller). */
    encrypt(keyId, level, text) {
      if (!LEVELS.includes(level)) throw new Error("Pool boards are Master or Legend boards.");
      const dedupTag = createHmac("sha256", of(keyId).dedup).update(text).digest();
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", of(keyId).enc, iv);
      cipher.setAAD(aadOf(level, keyId, dedupTag));
      const ct = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
      return { level, dedupTag, iv, ct };
    },

    /* → the board text, or PoolRecordError('decrypt'|'key'). */
    decrypt({ keyId, level, dedupTag, iv, ct }) {
      const key = of(keyId);
      try {
        const bytes = Buffer.from(ct);
        if (bytes.length < 17 || Buffer.from(iv).length !== 12) throw new Error("short");
        const decipher = createDecipheriv("aes-256-gcm", key.enc, Buffer.from(iv));
        decipher.setAAD(aadOf(level, keyId, dedupTag));
        decipher.setAuthTag(bytes.subarray(bytes.length - 16));
        return Buffer.concat([decipher.update(bytes.subarray(0, bytes.length - 16)), decipher.final()]).toString("utf8");
      } catch {
        throw new PoolRecordError("decrypt");
      }
    },
  };
}

/*
  From the environment: CIRCUIT_POOL_KEY, CIRCUIT_POOL_KEY_ID, CIRCUIT_POOL_KEY_CHECK, and during a
  rotation the same three with _PREVIOUS (CIRCUIT_POOL_PREVIOUS_KEY, …). → the pool keys, or null when
  no key is configured at all (Circuit Master and Legend rounds are then unavailable).
*/
function loadPoolKeys(env = process.env) {
  const entries = [];
  for (const prefix of ["CIRCUIT_POOL", "CIRCUIT_POOL_PREVIOUS"]) {
    if (env[`${prefix}_KEY`] || env[`${prefix}_KEY_ID`]) {
      entries.push({ id: env[`${prefix}_KEY_ID`], secret: env[`${prefix}_KEY`], check: env[`${prefix}_KEY_CHECK`] });
    }
  }
  return entries.length ? createPoolKeys(entries) : null;
}

module.exports = { createPoolKeys, loadPoolKeys, keyCheckOf, PoolRecordError, MIN_SECRET_BYTES };
