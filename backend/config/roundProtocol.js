const { createRoundKeys, MIN_SECRET_BYTES } = require("../services/roundKeys");

/*
  Configuration of server-held rounds (RELEASE-PLAN.md stage A). Secrets come from the environment
  only; nothing here has a default secret.

    ROUND_CONTENT_SECRET            random, at least 32 bytes
    ROUND_CONTENT_KEY_VERSION       whole number, 1 when unset; raised by one at each rotation
    ROUND_CONTENT_SECRET_PREVIOUS   the secret of (version − 1), kept for one round lifetime after a rotation

  Without a valid ROUND_CONTENT_SECRET the round service is not created (fail closed): the caller
  gets null and must answer "unavailable", as Face Lab does without its own secret.
*/
function loadRoundKeys(env = process.env) {
  const secret = env.ROUND_CONTENT_SECRET;
  if (!secret || Buffer.byteLength(secret) < MIN_SECRET_BYTES) return null;
  const current = env.ROUND_CONTENT_KEY_VERSION === undefined || env.ROUND_CONTENT_KEY_VERSION === ""
    ? 1 : Number(env.ROUND_CONTENT_KEY_VERSION);
  if (!Number.isInteger(current) || current < 1 || current > 32767) return null;
  const previous = env.ROUND_CONTENT_SECRET_PREVIOUS;
  const secrets = { [current]: secret };
  if (previous && current > 1) {
    if (Buffer.byteLength(previous) < MIN_SECRET_BYTES) return null;
    secrets[current - 1] = previous;
  }
  return createRoundKeys({ secrets, current });
}

module.exports = { loadRoundKeys };
