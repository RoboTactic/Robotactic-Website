// Test helpers (not a test file): a pool key and real, encrypted pool boards built in memory.
const { randomUUID } = require("node:crypto");
const { createPoolKeys, keyCheckOf } = require("../services/circuitPoolKeys");
const { buildPoolBatches } = require("../services/circuitPoolBatch");

const POOL_SECRET = "fixture-only-circuit-pool-key-of-32-bytes!!";
const poolKeysOf = (entries = [{ id: "p1", secret: POOL_SECRET }]) =>
  createPoolKeys(entries.map((entry) => ({ check: keyCheckOf(entry.secret), ...entry })));

/* → records as the store returns them: { boardId, keyId, level, dedupTag, iv, ct, pick } (Buffers). */
async function poolRecords(poolKeys, { level, count, keyId = "p1", batchId = `fixture-${level}` }) {
  const { files } = await buildPoolBatches({ level, count, poolKeys, keyId, batchId });
  return files.flatMap((file) => file.records.map((record) => ({
    boardId: randomUUID(), keyId: file.keyId, level: record.level, pick: Math.floor(Math.random() * 2 ** 32),
    dedupTag: Buffer.from(record.dedupTag, "base64"), iv: Buffer.from(record.iv, "base64"), ct: Buffer.from(record.ct, "base64"),
  })));
}

module.exports = { POOL_SECRET, poolKeysOf, poolRecords };
