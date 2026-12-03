const config = require("./config/env");
const { port } = config;
const { connectDatabase, pool } = require("./database/pool");
const { createApp } = require("./app");
const { cleanup } = require("./database/visitorAnalyticsRepository");
const app = createApp({ ...config, pool });

let server;
let isClosing = false;
let cleanupTimer;
let ongoingCleanup;

function pruneAnalytics() {
  if (ongoingCleanup) return;
  ongoingCleanup = cleanup(pool, config.analytics).catch(error => {
    console.error("Visitor analytics cleanup failed.", error.code || "cleanup_error");
  }).finally(() => { ongoingCleanup = undefined; });
}

async function start() {
  try {
    await connectDatabase();
    server = app.listen(port, () => {
      console.log(`RoboTactic API is running on port ${port}`);
    });
    if (config.analytics) {
      pruneAnalytics();
      cleanupTimer = setInterval(pruneAnalytics, 60 * 60 * 1000);
      cleanupTimer.unref();
    }
  } catch (error) {
    console.error(
      "Unable to start the API because the PostgreSQL connection failed.",
      error.code || "database_configuration_error",
    );
    await pool.end().catch(() => {});
    process.exitCode = 1;
  }
}

async function shutdown(signal) {
  if (isClosing) return;
  isClosing = true;
  clearInterval(cleanupTimer);
  console.log(`Received ${signal}; closing the API.`);

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await ongoingCleanup;
    await pool.end();
  } catch (error) {
    console.error("Error while closing the API.", error.code || "shutdown_error");
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

start();
