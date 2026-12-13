const { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } = require("node:crypto");

/*
  League player identity (RELEASE-PLAN.md stage C; C37, C79, C82; D30; release decision 5).

  Player Code: 16 characters from Crockford's base-32 alphabet (80 random bits), shown as
  XXXX-XXXX-XXXX-XXXX. It is shown once, when the player is created, and stored only as
    code hash = HMAC-SHA256(code key, "rt-player-code-v1|" + normalised code)
  where the code key comes from PLAYER_IDENTITY_SECRET, which the database never sees. With 80 bits,
  even someone holding the database and the secret cannot search the codes.

  Device: a signed, HttpOnly cookie `<id>.<expiry>.<HMAC>`; only SHA-256(id) is stored (C82).
  Network: rate limits use HMAC(network key, client IP); no IP is stored.

  Sub-keys (HKDF-SHA256 from PLAYER_IDENTITY_SECRET, salt "robotactic"):
    "rt-player-code-v1", "rt-player-device-v1", "rt-player-network-v1".
*/
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base 32: no I, L, O, U
const CODE_LENGTH = 16;
const MIN_SECRET_BYTES = 32;
const DEVICE_COOKIE = "rt_player";
const DEVICE_TTL_SECONDS = 180 * 24 * 60 * 60;

/* A new Player Code: 10 random bytes = 80 bits, read 5 bits at a time (32 symbols, so no bias). */
function generatePlayerCode(random = randomBytes) {
  const bytes = random(10);
  let bits = 0n;
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
  let code = "";
  for (let i = CODE_LENGTH - 1; i >= 0; i -= 1) code += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return code;
}

const formatPlayerCode = (code) => code.match(/.{4}/g).join("-");

/* What a player typed → the code's canonical form, or null. Case, spaces and hyphens do not matter; O reads as 0, I and L as 1. */
function normalizePlayerCode(input) {
  if (typeof input !== "string" || input.length > 40) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/* C37, as the database checks it; the database is the authority, this only gives early answers. */
const LATIN = /^[A-Za-z0-9_٠-٩]{3,16}$/;
const ARABIC = /^[ء-غف-ي0-9_٠-٩]{3,16}$/;
function nicknameValid(nickname) {
  if (typeof nickname !== "string") return false;
  return (LATIN.test(nickname) && /[A-Za-z]/.test(nickname)) || (ARABIC.test(nickname) && /[ء-غف-ي]/.test(nickname));
}

function createIdentityKeys(secret) {
  if (!secret || Buffer.byteLength(secret) < MIN_SECRET_BYTES) throw new Error("PLAYER_IDENTITY_SECRET must contain at least 32 bytes.");
  const derive = (info) => Buffer.from(hkdfSync("sha256", Buffer.from(secret), Buffer.from("robotactic"), info, 32));
  const codeKey = derive("rt-player-code-v1");
  const deviceKey = derive("rt-player-device-v1");
  const networkKey = derive("rt-player-network-v1");
  const sign = (value) => createHmac("sha256", deviceKey).update(value).digest("base64url");

  return {
    /* The stored form of a code. A string that is not a code still gets a hash (of a fixed marker), so a wrong guess costs the same either way. */
    codeHash(input) {
      const code = normalizePlayerCode(input);
      return createHmac("sha256", codeKey).update(`rt-player-code-v1|${code ?? "\u0000invalid"}`).digest();
    },
    networkKey: (ip) => createHmac("sha256", networkKey).update(String(ip || "unknown")).digest("hex"),

    /* → { cookie, hash, expiresAt } for a new device. */
    newDevice(now = Date.now()) {
      const id = randomBytes(32).toString("base64url");
      const expiry = Math.floor(now / 1000) + DEVICE_TTL_SECONDS;
      return { cookie: `${id}.${expiry}.${sign(`${id}.${expiry}`)}`, hash: createHash("sha256").update(id).digest("hex"), expiresAt: expiry * 1000 };
    },
    /* The device hash of a valid, unexpired cookie, or null (forged, altered, expired or absent). */
    readDevice(value, now = Date.now()) {
      const [id, expiry, signature, extra] = String(value || "").split(".");
      if (!id || !expiry || !signature || extra !== undefined || !/^[A-Za-z0-9_-]{43}$/.test(id) || !/^\d{1,12}$/.test(expiry)) return null;
      const expected = Buffer.from(sign(`${id}.${expiry}`));
      const received = Buffer.from(signature);
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
      if (Number(expiry) * 1000 <= now) return null;
      return createHash("sha256").update(id).digest("hex");
    },
  };
}

// HttpOnly; Secure; SameSite=Strict; only the arcade API reads it.
const deviceCookieOptions = () => ({ httpOnly: true, secure: true, sameSite: "strict", path: "/api/arcade", maxAge: DEVICE_TTL_SECONDS * 1000 });

module.exports = {
  generatePlayerCode, formatPlayerCode, normalizePlayerCode, nicknameValid, createIdentityKeys, deviceCookieOptions,
  DEVICE_COOKIE, DEVICE_TTL_SECONDS, CODE_LENGTH, ALPHABET, MIN_SECRET_BYTES,
};
