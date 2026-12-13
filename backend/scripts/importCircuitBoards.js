require("dotenv").config();

const fs = require("node:fs");
const { Client } = require("pg");
const { getDatabaseConnectionOptions } = require("../config/databaseSsl");

/*
  Operator tool: imports encrypted Circuit Rush pool files into the database (RELEASE-PLAN.md stage B).

    node scripts/importCircuitBoards.js --confirm-host <database host> <file.json> [<file.json> …]

  Connects with DATABASE_URL as an administrator that may SET ROLE arcade_round_owner, and calls
  arcade_round.import_circuit_boards once per file (each file is one batch and can be imported once).
  --confirm-host must name the database's host exactly, so a file is never imported into the wrong
  database by accident. Importing into any non-local database needs its own approval.
*/
const argv = process.argv.slice(2);
const hostAt = argv.indexOf("--confirm-host");
const confirmHost = hostAt >= 0 ? argv[hostAt + 1] : null;
const files = argv.filter((arg, i) => arg !== "--confirm-host" && i !== hostAt + 1);

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL first.");
  const host = new URL(url).hostname;
  if (!confirmHost || confirmHost !== host) throw new Error("Pass --confirm-host with the database's host name.");
  if (!files.length) throw new Error("Name at least one pool file.");
  const client = new Client({ ...getDatabaseConnectionOptions(url), connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query("SET ROLE arcade_round_owner");
    for (const file of files) {
      const batch = JSON.parse(fs.readFileSync(file, "utf8"));
      const { rows: [row] } = await client.query("SELECT * FROM arcade_round.import_circuit_boards($1::jsonb)", [JSON.stringify(batch)]);
      console.log(`${batch.batchId}: ${row.inserted} imported, ${row.duplicates} duplicates skipped.`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  // P0001 carries a fixed code; anything else is reported without connection details.
  console.error(error.code === "P0001" ? `Refused: ${error.message}` : error.message.replace(/postgres(ql)?:\/\/\S+/g, "<database>"));
  process.exitCode = 1;
});
