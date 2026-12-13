require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const { createPoolKeys, keyCheckOf } = require("../services/circuitPoolKeys");
const { buildPoolBatches } = require("../services/circuitPoolBatch");

/*
  Operator tool: generates encrypted Circuit Rush pool files (RELEASE-PLAN.md stage B).

    node scripts/generateCircuitBoards.js --level master --count 1000 --batch master-2026-12-14 --out <folder>
    node scripts/generateCircuitBoards.js --check        prints the key check for the configured pool key

  Needs CIRCUIT_POOL_KEY (at least 32 random bytes) and CIRCUIT_POOL_KEY_ID (p1, p2, …) in the
  environment. The output folder must be outside the repository; files hold ciphertext only and are
  deleted after import. The key check is not secret: set it as CIRCUIT_POOL_KEY_CHECK beside the key.
*/
const repository = path.resolve(__dirname, "..", "..");
const args = Object.fromEntries(process.argv.slice(2).map((arg, i, all) => (arg.startsWith("--")
  ? [arg.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true] : null)).filter(Boolean));

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function main() {
  const secret = process.env.CIRCUIT_POOL_KEY;
  const keyId = process.env.CIRCUIT_POOL_KEY_ID;
  if (!secret || Buffer.byteLength(secret) < 32 || !/^p[0-9]{1,4}$/.test(keyId || "")) {
    fail("Set CIRCUIT_POOL_KEY (at least 32 random bytes) and CIRCUIT_POOL_KEY_ID (p1, p2, …) first.");
  }
  if (args.check) {
    console.log(`CIRCUIT_POOL_KEY_CHECK=${keyCheckOf(secret)}`);
    return;
  }
  const out = path.resolve(String(args.out || ""));
  if (!args.out || out === repository || out.startsWith(repository + path.sep)) fail("--out must be a folder outside the repository.");
  const count = Number(args.count);
  const poolKeys = createPoolKeys([{ id: keyId, secret, check: keyCheckOf(secret) }]);
  const started = Date.now();
  const result = await buildPoolBatches({ level: String(args.level), count, poolKeys, keyId, batchId: String(args.batch || ""),
    onProgress: (done, total) => { if (done % 50 === 0 || done === total) process.stdout.write(`\r${done}/${total} boards`); } });
  process.stdout.write("\n");
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  for (const file of result.files) {
    const target = path.join(out, `${file.batchId}.json`);
    if (fs.existsSync(target)) fail(`${target} already exists; nothing more was written.`);
    fs.writeFileSync(target, JSON.stringify(file), { mode: 0o600, flag: "wx" });
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${result.generated} boards in ${result.files.length} file(s), ${seconds} s; ${result.rejected} rejected, ${result.duplicates} duplicates dropped.`);
}

main().catch((error) => fail(error.message));
