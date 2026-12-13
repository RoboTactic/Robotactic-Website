const { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } = require("node:crypto");

/*
  Keys for server-held rounds (RELEASE-PLAN.md stage A; STAGE-3-TECHNICAL-DESIGN.md §3.4, §3.5).
  Nothing here is ever stored or returned: a round's key is derived again on every request from the
  server secret and the round's id, and the round's state is encrypted before it goes to the database.

    content key [v]  = HKDF-SHA256(secret v, "robotactic", "rt-round-content-v1")
    state key   [v]  = HKDF-SHA256(secret v, "robotactic", "rt-round-state-v1")
    round key        = HMAC-SHA256(content key [v], "round|" + round id)
    stored state     = iv(12) ‖ AES-256-GCM(state key [v], round as JSON, AAD) ‖ tag(16)
    AAD              = [round id, game, level, key version, action number, log hash]

  The AAD ties a stored state to its round and its step, so a state cannot be moved to another round
  or paired with another action number or log. It does not stop someone who can write the database
  from restoring an earlier, matching set of rows (design §3.5): that is not claimed.
*/
const SALT = Buffer.from("robotactic");
const MIN_SECRET_BYTES = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

class RoundStateError extends Error {
  constructor(message) {
    super(message);
    this.name = "RoundStateError";
  }
}

/* JSON with object keys in a fixed (sorted) order, so the same value always hashes the same. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/*
  secrets: { [version]: secret } with the current version and, during a rotation, the previous one.
  Throws when the current secret is missing or shorter than 32 bytes: the round service must not start.
*/
function createRoundKeys({ secrets, current }) {
  if (!Number.isInteger(current) || current < 1 || current > 32767) throw new Error("The round key version must be a whole number from 1 to 32767.");
  const derived = new Map();
  for (const [version, secret] of Object.entries(secrets || {})) {
    if (secret === undefined || secret === null || secret === "") continue;
    const bytes = Buffer.isBuffer(secret) ? secret : Buffer.from(String(secret));
    if (bytes.length < MIN_SECRET_BYTES) throw new Error("A round content secret must contain at least 32 bytes.");
    derived.set(Number(version), {
      content: Buffer.from(hkdfSync("sha256", bytes, SALT, "rt-round-content-v1", 32)),
      state: Buffer.from(hkdfSync("sha256", bytes, SALT, "rt-round-state-v1", 32)),
    });
  }
  if (!derived.has(current)) throw new Error("The round content secret is not configured.");

  const of = (version) => {
    const keys = derived.get(version);
    if (!keys) throw new RoundStateError("unknown key version");
    return keys;
  };
  const roundId = (id) => { if (typeof id !== "string" || !UUID.test(id)) throw new RoundStateError("bad round id"); return id; };
  const aad = (id, { gameId, levelId, n, logHash }, version) =>
    Buffer.from(JSON.stringify([roundId(id), gameId, levelId, version, n, Buffer.from(logHash).toString("hex")]));

  return {
    current,
    knows: (version) => derived.has(version),

    /* The round's content key. Never leaves the service. */
    roundKey: (version, id) => createHmac("sha256", of(version).content).update(`round|${roundId(id)}`).digest(),

    /* A running hash of the round's action log: start value, then one step per batch. */
    initialLogHash: (id) => createHash("sha256").update(`rt-log-v1|${roundId(id)}`).digest(),
    nextLogHash: (previous, actions) => createHash("sha256").update(Buffer.from(previous)).update(canonicalJson(actions)).digest(),

    /* → the bytes to store. meta: { gameId, levelId, n, logHash } as stored beside them. */
    sealState(version, id, meta, round) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", of(version).state, iv);
      cipher.setAAD(aad(id, meta, version));
      const body = Buffer.concat([cipher.update(JSON.stringify(round), "utf8"), cipher.final()]);
      return Buffer.concat([iv, body, cipher.getAuthTag()]);
    },

    /* → the round, or RoundStateError when the bytes do not belong to this round and step, or were changed. */
    openState(version, id, meta, stored) {
      const bytes = Buffer.from(stored);
      if (bytes.length < 29) throw new RoundStateError("state too short");
      try {
        const decipher = createDecipheriv("aes-256-gcm", of(version).state, bytes.subarray(0, 12));
        decipher.setAAD(aad(id, meta, version));
        decipher.setAuthTag(bytes.subarray(bytes.length - 16));
        const text = Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString("utf8");
        return JSON.parse(text);
      } catch (error) {
        if (error instanceof RoundStateError) throw error;
        throw new RoundStateError("state rejected");
      }
    },
  };
}

module.exports = { createRoundKeys, canonicalJson, RoundStateError, MIN_SECRET_BYTES };
