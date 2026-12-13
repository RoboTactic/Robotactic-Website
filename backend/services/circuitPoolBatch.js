const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { pathToFileURL } = require("node:url");

/*
  Builds encrypted Circuit Rush pool batches (RELEASE-PLAN.md stage B). Runs on the operator's machine
  only, never in the API. Each board comes from the game's unchanged generator, driven by the operating
  system's cryptographic random source: there is no seed, so no board can be regenerated or enumerated.
  Every board is checked against the rules and against the boards the app's bundle ships, then
  encrypted with the pool key. Plain boards exist only in memory.
*/
const rules = () => import(pathToFileURL(path.join(__dirname, "../../frontend/src/arcade/games/circuit/rules.js")));
const pool = () => import(pathToFileURL(path.join(__dirname, "../../frontend/src/arcade/protocol/circuitPool.js")));

/* [0, 1) from the cryptographic source, read in blocks. */
function cryptoRandom() {
  let block = Buffer.alloc(0);
  let at = 0;
  return () => {
    if (at + 4 > block.length) { block = randomBytes(4096); at = 0; }
    const value = block.readUInt32BE(at) / 4294967296;
    at += 4;
    return value;
  };
}

const BATCH_ID = /^[a-z0-9-]{1,36}$/;
const MAX_PER_FILE = 500;

/*
  → { files: [{ batchId, keyId, records }], generated, rejected, duplicates }, records as base64.
  batchId is a prefix; files are numbered '<prefix>-001', '-002', … with at most 500 records each.
*/
async function buildPoolBatches({ level, count, poolKeys, keyId, batchId, random = cryptoRandom(), onProgress }) {
  if (!["master", "legend"].includes(level)) throw new Error("The pool holds Master and Legend boards only.");
  if (!Number.isInteger(count) || count < 1 || count > 100_000) throw new Error("Count must be a whole number from 1 to 100,000.");
  if (typeof batchId !== "string" || !BATCH_ID.test(batchId)) throw new Error("The batch id must be 1–36 lowercase letters, digits or hyphens.");
  if (!poolKeys.usableKeyIds().includes(keyId)) throw new Error("The pool key is not usable (missing secret or wrong check).");
  const { generateBoard } = await rules();
  const { canonicalBoard, validateCircuitBoard, isBundledBoard } = await pool();
  const seen = new Set();
  const records = [];
  let rejected = 0;
  let duplicates = 0;
  while (records.length < count) {
    let board;
    try { board = generateBoard(level, random); } catch { rejected += 1; continue; }
    if (!validateCircuitBoard(level, board).ok || isBundledBoard(level, board)) { rejected += 1; continue; }
    const text = canonicalBoard(board);
    const record = poolKeys.encrypt(keyId, level, text);
    const tag = record.dedupTag.toString("hex");
    if (seen.has(tag)) { duplicates += 1; continue; }
    seen.add(tag);
    records.push({ level, dedupTag: record.dedupTag.toString("base64"), iv: record.iv.toString("base64"), ct: record.ct.toString("base64") });
    onProgress?.(records.length, count);
  }
  const files = [];
  for (let start = 0; start < records.length; start += MAX_PER_FILE) {
    files.push({ batchId: `${batchId}-${String(files.length + 1).padStart(3, "0")}`, keyId, records: records.slice(start, start + MAX_PER_FILE) });
  }
  return { files, generated: records.length, rejected, duplicates };
}

module.exports = { buildPoolBatches, cryptoRandom };
