// One command for the whole database upgrade, in the documented order (docs/league-operations.md §2):
//   1. owner-role scripts for the arcade schemas, once, only when a pending migration needs them;
//   2. pending migrations, in one transaction;
//   3. runtime permissions for robotactic_app (safe to repeat);
//   4. the read-only role audit.
// Runs on the dev branch (DATABASE_URL) first. Production (PRODUCTION_DATABASE_URL) follows only if dev
// passes and the operator types the confirmation word. Never prints connection strings or passwords.
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../.env") });

const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");
const { Client } = require("pg");
const { getDatabaseConnectionOptions } = require("../config/databaseSsl");
const { auditRuntimeRole } = require("./auditRuntimeRole");

const DATABASE_DIR = path.join(__dirname, "..", "database");
const MIGRATIONS_DIR = path.join(DATABASE_DIR, "migrations");
const OWNER_SCRIPTS = [
  { before: "013_arcade_face_lab.sql", role: "arcade_facelab_owner", schema: "arcade", file: "createArcadeFaceLabOwner.sql" },
  { before: "018_arcade_round_storage.sql", role: "arcade_round_owner", schema: "arcade_round", file: "createArcadeRoundOwner.sql" },
];
const CONFIRMATION = "production";

const sql = file => fs.readFileSync(path.join(DATABASE_DIR, file), "utf8");
const endpointOf = url => { try { return new URL(url).hostname.split(".")[0]; } catch { return "invalid URL"; } };

async function connect(url) {
  const client = new Client({ ...getDatabaseConnectionOptions(url, { requireTls: true }),
    connectionTimeoutMillis: 8000, application_name: "robotactic_database_upgrade" });
  client.on("error", () => {});
  await client.connect();
  return client;
}

async function pendingMigrations(client) {
  await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  const applied = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map(row => row.name));
  return fs.readdirSync(MIGRATIONS_DIR).filter(file => /^\d+_[\w-]+\.sql$/.test(file)).sort().filter(name => !applied.has(name));
}

async function exists(client, role, schema) {
  const { rows } = await client.query(`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS role,
    EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $2) AS schema`, [role, schema]);
  return rows[0];
}

async function upgrade(label, url) {
  console.log(`\n=== ${label} (${endpointOf(url)}) ===`);
  const client = await connect(url);
  try {
    const pending = await pendingMigrations(client);
    console.log(pending.length ? `Pending migrations: ${pending.length}` : "No pending migrations.");

    // 1. Owner roles: each script is its own reviewed transaction and refuses to run twice.
    for (const owner of OWNER_SCRIPTS) {
      if (!pending.includes(owner.before)) continue;
      const found = await exists(client, owner.role, owner.schema);
      if (found.role && found.schema) continue;
      if (found.role !== found.schema) throw new Error(`Only part of ${owner.file} is present. Review it manually.`);
      await client.query(sql(owner.file));
      console.log(`Created owner role and schema: ${owner.role}`);
    }

    // 2. Migrations: all or nothing.
    if (pending.length) {
      await client.query("BEGIN");
      try {
        for (const name of pending) {
          await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8"));
          await client.query("RESET ROLE");
          await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
          console.log(`Applied ${name}`);
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      }
    }

    // 3. Runtime permissions: grants are idempotent and existing matching policies are kept.
    const app = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'robotactic_app'");
    if (app.rowCount) {
      await client.query(sql("runtimePermissions.sql"));
      console.log("Runtime permissions for robotactic_app are up to date.");
    } else {
      console.log("robotactic_app does not exist here; skipped runtime permissions.");
    }

    // 4. Read-only audit.
    const report = await auditRuntimeRole(client);
    if (report.findings.length) {
      console.log("Role audit findings:");
      for (const finding of report.findings) console.log(`  - ${finding}`);
      return false;
    }
    console.log("Role audit: no findings.");
    return true;
  } finally {
    await client.end().catch(() => {});
  }
}

async function confirmProduction(url) {
  if (!process.stdin.isTTY) {
    console.log("Production needs an interactive confirmation. Run the command in a terminal.");
    return false;
  }
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(`\nApply to PRODUCTION (${endpointOf(url)})? Back it up in Neon first. Type "${CONFIRMATION}" to continue: `);
    return answer.trim() === CONFIRMATION;
  } finally { prompt.close(); }
}

async function main() {
  const devUrl = process.env.DATABASE_URL;
  const productionUrl = process.env.PRODUCTION_DATABASE_URL;
  if (!devUrl) throw new Error("Set DATABASE_URL (dev branch) in backend/.env.");
  if (productionUrl && endpointOf(productionUrl) === endpointOf(devUrl)) {
    throw new Error("DATABASE_URL and PRODUCTION_DATABASE_URL point to the same endpoint. DATABASE_URL must be the dev branch.");
  }

  if (!await upgrade("Dev branch", devUrl)) {
    console.log("\nStopped: fix the dev branch before touching production.");
    process.exitCode = 1;
    return;
  }
  if (!productionUrl) {
    console.log("\nPRODUCTION_DATABASE_URL is not set; dev only.");
    return;
  }
  if (!await confirmProduction(productionUrl)) {
    console.log("Production was not changed.");
    return;
  }
  if (!await upgrade("Production", productionUrl)) process.exitCode = 1;
  else console.log("\nDone. Refresh the site; no redeploy is needed.");
}

main().catch(error => {
  const code = /^[A-Z0-9_]+$/.test(error.code || "") ? ` (${error.code})` : "";
  console.error(`\nUpgrade failed${code}: ${String(error.message).slice(0, 300)}`);
  console.error("Nothing in the failed step was saved.");
  process.exitCode = 1;
});
