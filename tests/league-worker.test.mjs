import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

/*
  The League's server-side timing and points in the Workers runtime (workerd, nodejs_compat): every game
  on every level, played and scored inside a Worker, must give exactly what Node gives. The code under
  test is bundled from its sources here (the same files the API imports), so no build is needed.
*/
const require = createRequire(import.meta.url);
const esbuild = require(require.resolve("esbuild", { paths: [fileURLToPath(new URL("../frontend/", import.meta.url))] }));
const simulation = fileURLToPath(new URL("../frontend/src/arcade/protocol/testing/leagueSimulation.js", import.meta.url));

test("League timing and points: the Workers runtime gives Node's results for six games × five levels", { timeout: 300_000 }, async () => {
  const { simulateLeague } = await import(simulation);
  const inNode = simulateLeague();
  const built = await esbuild.build({
    stdin: { contents: `import { simulateLeague } from ${JSON.stringify(simulation)};
      export default { async fetch() { return Response.json(simulateLeague()); } };`, resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "js" },
    bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent",
  });
  const worker = new Miniflare(convertV4MiniflareOptions({ compatibilityDate: "2026-11-09", compatibilityFlags: ["nodejs_compat"], modules: true,
    script: built.outputFiles[0].text }));
  try {
    const response = await worker.dispatchFetch("https://league.test/");
    const inWorker = await response.json();
    assert.equal(inWorker.length, 30);
    assert.deepEqual(inWorker, inNode);
    assert.ok(inWorker.every((result) => result.status === "completed"));
  } finally { await worker.dispose(); }
});
