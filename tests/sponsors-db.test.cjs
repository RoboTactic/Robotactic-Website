const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// Sponsors & Success Partners, end to end: the real Express app on a disposable local PostgreSQL
// cluster, through the restricted runtime role and the reviewed grants. Never reads .env or
// DATABASE_URL; nothing here touches a shared database.
const bin = process.env.PG_TEST_BIN || "";
const executable = (name) => path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const root = path.resolve(__dirname, "..");
const readSql = (name) => fs.readFileSync(path.join(root, "backend/database", name), "utf8");
const migrations = fs.readdirSync(path.join(root, "backend/database/migrations")).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort();
const ORIGIN = "http://127.0.0.1:5999";

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("sponsors are managed by Super Admin only and the public sees published records only", { timeout: 120_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-sponsors-test-"));
  const data = path.join(directory, "data");
  const passwordFile = path.join(directory, "bootstrap-password");
  const ownerPassword = randomBytes(32).toString("base64url");
  const appPassword = randomBytes(32).toString("base64url");
  const port = await freePort();
  const run = (name, args) => execFileSync(executable(name), args, { windowsHide: true, stdio: "ignore", timeout: 40_000 });
  fs.writeFileSync(passwordFile, ownerPassword, { mode: 0o600 });
  let started = false; let owner; let pool; let server;
  try {
    run("initdb", ["-D", data, "-U", "fixture_owner", "--auth=scram-sha-256", "--pwfile", passwordFile, "--no-locale", "--encoding=UTF8"]);
    fs.unlinkSync(passwordFile);
    started = true;
    run("pg_ctl", ["-D", data, "-l", path.join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start"]);
    owner = new Client({ host: "127.0.0.1", port, user: "fixture_owner", password: ownerPassword, database: "postgres", ssl: false });
    await owner.connect();
    await owner.query("CREATE ROLE anon; CREATE ROLE authenticated;");
    await owner.query(readSql("schema.sql"));
    // A sponsor from before migration 014 must survive it (name, type, level and state are kept).
    // The arcade schemas' non-login owner roles, created before migrations 013 and 018 as the operator procedure does.
    await owner.query(readSql("createArcadeFaceLabOwner.sql"));
    await owner.query(readSql("createArcadeRoundOwner.sql"));
    const migrationsBefore = migrations.filter((name) => name < "014");
    for (const name of migrationsBefore) await owner.query(readSql(`migrations/${name}`));
    await owner.query("INSERT INTO sponsors (name, logo_url, sponsor_type, level, display_order, is_active) VALUES ('راعٍ قديم', 'https://cdn.example.com/old.png', 'partner', 'مستوى قديم', 3, TRUE)");
    for (const name of migrations.filter((item) => item >= "014")) await owner.query(readSql(`migrations/${name}`));
    await owner.query(readSql("createRuntimeRole.sql"));
    await owner.query(readSql("runtimePermissions.sql"));
    await owner.query(`ALTER ROLE robotactic_app LOGIN PASSWORD '${appPassword}'`);

    const { hashPassword } = require("../backend/utils/passwords");
    const superPassword = randomBytes(18).toString("base64url");
    const managerPassword = randomBytes(18).toString("base64url");
    await owner.query("INSERT INTO admin_users (full_name, login_name, role_code, password_hash) VALUES ('Fixture Super', 'fixture_super', 'super_admin', $1), ('Fixture Manager', 'fixture_manager', 'competition_manager', $2)",
      [await hashPassword(superPassword), await hashPassword(managerPassword)]);
    await owner.query("INSERT INTO admin_user_permissions (user_id, scope) SELECT id, 'competitions' FROM admin_users WHERE login_name = 'fixture_manager'");

    pool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 4 });
    const { createApp } = require("../backend/app");
    const app = createApp({ pool, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "test", analytics: null });
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;

    const request = async (method, route, { body, cookie, origin = ORIGIN, raw, type } = {}) => {
      const headers = {};
      if (origin) headers.Origin = origin;
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (raw) headers["Content-Type"] = type;
      const response = await fetch(base + route, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null, setCookie: response.headers.get("set-cookie") };
    };
    const login = async (loginName, password) => {
      const result = await request("POST", "/auth/login", { body: { login_name: loginName, password } });
      assert.equal(result.status, 200, `login ${loginName}`);
      return result.setCookie.split(";")[0];
    };
    const superCookie = await login("fixture_super", superPassword);
    const managerCookie = await login("fixture_manager", managerPassword);
    const publicList = async () => (await request("GET", "/public/sponsors", { origin: null })).body.data;
    const base64Png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    await t.test("migration 014 keeps existing sponsors", async () => {
      const { rows } = await owner.query("SELECT name_ar, name_en, category, sponsorship_tier_ar, display_order, is_published, is_demo, logo_url FROM sponsors");
      assert.deepEqual(rows, [{ name_ar: "راعٍ قديم", name_en: "راعٍ قديم", category: "community_partner", sponsorship_tier_ar: "مستوى قديم", display_order: 3, is_published: true, is_demo: false, logo_url: "https://cdn.example.com/old.png" }]);
      await owner.query("DELETE FROM sponsors");
    });

    await t.test("the public page is off after migration 015 and only a Super Admin can turn it on; the choice survives a restart", async () => {
      const visibility = async (from = base) => (await (await fetch(`${from}/public/section-visibility`)).json()).data.sponsors;
      assert.deepEqual((await owner.query("SELECT is_visible FROM public_section_visibility WHERE section_key = 'sponsors'")).rows, [{ is_visible: false }], "starts off");
      assert.equal(await visibility(), false);
      assert.equal((await request("GET", "/public/sponsors", { origin: null })).status, 404, "public API closed while off");
      assert.equal((await request("GET", "/admin/sponsors", { cookie: superCookie })).status, 200, "dashboard manager stays open");
      const turnOn = { body: { visible: true } };
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { ...turnOn, cookie: managerCookie })).status, 403, "another role");
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", turnOn)).status, 401, "signed out");
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { ...turnOn, cookie: superCookie, origin: "https://evil.example" })).status, 403, "foreign origin");
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { cookie: superCookie, body: { visible: "yes" } })).status, 400, "boolean only");
      assert.equal(await visibility(), false, "refused attempts change nothing");
      // Through the restricted runtime role and its existing grants on public_section_visibility.
      const saved = await request("PATCH", "/admin/section-visibility/sponsors", { ...turnOn, cookie: superCookie });
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body.data, { section: "sponsors", visible: true });
      assert.equal(await visibility(), true);
      assert.equal((await request("GET", "/public/sponsors", { origin: null })).status, 200);
      // A second server process on fresh connections (a backend restart) reads the same stored choice,
      // for a visitor with no session at all (so sign-out, a refresh or a new browser change nothing).
      const { createApp: createSecondApp } = require("../backend/app");
      const secondPool = new Pool({ host: "127.0.0.1", port, user: "robotactic_app", password: appPassword, database: "postgres", ssl: false, max: 2 });
      const second = await new Promise((resolve) => {
        const listener = createSecondApp({ pool: secondPool, authTokenSecret: randomBytes(32).toString("hex"), corsOrigins: [ORIGIN], nodeEnv: "test", analytics: null }).listen(0, "127.0.0.1", () => resolve(listener));
      });
      try {
        assert.equal(await visibility(`http://127.0.0.1:${second.address().port}/api`), true, "on after restart");
        assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { cookie: superCookie, body: { visible: false } })).status, 200);
        assert.equal(await visibility(`http://127.0.0.1:${second.address().port}/api`), false, "off after restart");
        assert.equal((await fetch(`http://127.0.0.1:${second.address().port}/api/public/sponsors`)).status, 404);
      } finally {
        await new Promise((resolve) => second.close(resolve));
        await secondPool.end().catch(() => {});
      }
      // The other sections are untouched, and the remaining checks run with the page on.
      const others = (await owner.query("SELECT section_key FROM public_section_visibility WHERE section_key <> 'sponsors' AND is_visible ORDER BY 1")).rows.map((row) => row.section_key);
      assert.deepEqual(others, ["about", "announcements", "competitions", "games", "hidden_protocol", "projects", "team", "timeline", "workshops"]);
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { ...turnOn, cookie: superCookie })).status, 200);
    });

    let first; let second; let third;
    await t.test("Super Admin creates drafts; drafts never reach the public", async () => {
      const created = await request("POST", "/admin/sponsors", { cookie: superCookie, body: { name_ar: "شريك أ", name_en: "Partner A", category: "gold_sponsor", website_url: "https://example.com/a", is_demo: true } });
      assert.equal(created.status, 201);
      first = created.body.data;
      assert.equal(first.is_published, false, "new records are drafts by default");
      assert.equal(first.display_order, 1, "first in its category");
      second = (await request("POST", "/admin/sponsors", { cookie: superCookie, body: { name_ar: "شريك ب", name_en: "Partner B", category: "gold_sponsor", is_published: true } })).body.data;
      third = (await request("POST", "/admin/sponsors", { cookie: superCookie, body: { name_ar: "شريك ج", name_en: "Partner C", category: "gold_sponsor", is_published: true, logo_url: "https://cdn.example.com/c.png" } })).body.data;
      assert.deepEqual([second.display_order, third.display_order], [2, 3]);
      assert.deepEqual((await publicList()).map((item) => item.name_en), ["Partner B", "Partner C"]);
    });

    await t.test("required fields, categories, URLs and lengths are validated", async () => {
      const bad = async (body) => (await request("POST", "/admin/sponsors", { cookie: superCookie, body })).status;
      const ok = { name_ar: "اسم", name_en: "Name", category: "main_sponsor" };
      assert.equal(await bad({ name_ar: "اسم", category: "main_sponsor" }), 400, "English name required");
      assert.equal(await bad({ ...ok, name_ar: "   " }), 400, "blank name");
      assert.equal(await bad({ ...ok, category: "diamond_sponsor" }), 400, "unknown category");
      assert.equal(await bad({ ...ok, website_url: "javascript:alert(1)" }), 400, "script URL");
      assert.equal(await bad({ ...ok, website_url: "not a url" }), 400, "invalid URL");
      assert.equal(await bad({ ...ok, logo_url: "http://cdn.example.com/logo.png" }), 400, "logo must be HTTPS");
      assert.equal(await bad({ ...ok, name_en: "x".repeat(201) }), 400, "name too long");
      assert.equal(await bad({ ...ok, description_en: "x".repeat(1001) }), 400, "description too long");
      assert.equal(await bad({ ...ok, is_published: "yes" }), 400, "boolean");
      assert.equal(await bad({ ...ok, id: 5 }), 400, "unsupported field");
      assert.equal(await bad({ ...ok, display_order: 0 }), 400, "positive order");
    });

    await t.test("publish, unpublish, edit and logo replacement update the public list at once", async () => {
      assert.equal((await request("PATCH", `/admin/sponsors/${first.id}`, { cookie: superCookie, body: { is_published: true } })).status, 200);
      assert.deepEqual((await publicList()).map((item) => item.name_en), ["Partner A", "Partner B", "Partner C"]);
      assert.equal((await request("PATCH", `/admin/sponsors/${third.id}`, { cookie: superCookie, body: { logo_url: "https://cdn.example.com/c-v2.png", name_en: "Partner C2" } })).status, 200);
      const replaced = (await publicList()).find((item) => item.id === third.id);
      assert.equal(replaced.logo_url, "https://cdn.example.com/c-v2.png");
      assert.equal(replaced.name_en, "Partner C2");
      assert.equal((await request("PATCH", `/admin/sponsors/${second.id}`, { cookie: superCookie, body: { is_published: false } })).status, 200);
      assert.deepEqual((await publicList()).map((item) => item.name_en), ["Partner A", "Partner C2"]);
      const keys = Object.keys((await publicList())[0]).sort();
      assert.deepEqual(keys, ["category", "description_ar", "description_en", "display_order", "id", "is_demo", "is_featured", "logo_url", "name_ar", "name_en", "sponsorship_tier_ar", "sponsorship_tier_en", "website_url"]);
      assert.equal((await publicList())[0].is_demo, true, "demo records stay marked in public data");
    });

    await t.test("reordering moves a record within its category only", async () => {
      const other = (await request("POST", "/admin/sponsors", { cookie: superCookie, body: { name_ar: "مجتمع", name_en: "Community", category: "community_partner" } })).body.data;
      assert.equal(other.display_order, 1, "orders are counted per category");
      const moved = await request("POST", `/admin/sponsors/${third.id}/move`, { cookie: superCookie, body: { direction: "up" } });
      assert.equal(moved.status, 200);
      assert.deepEqual(moved.body.data.order, [first.id, third.id, second.id]);
      await request("POST", `/admin/sponsors/${third.id}/move`, { cookie: superCookie, body: { direction: "up" } });
      const top = await request("POST", `/admin/sponsors/${third.id}/move`, { cookie: superCookie, body: { direction: "up" } });
      assert.deepEqual(top.body.data.order, [third.id, first.id, second.id], "already first: stays first");
      const { rows } = await owner.query("SELECT id, display_order FROM sponsors WHERE category = 'gold_sponsor' ORDER BY display_order");
      assert.deepEqual(rows.map((row) => [row.id, row.display_order]), [[third.id, 1], [first.id, 2], [second.id, 3]]);
      assert.equal((await owner.query("SELECT display_order FROM sponsors WHERE id = $1", [other.id])).rows[0].display_order, 1);
      assert.equal((await request("POST", `/admin/sponsors/${third.id}/move`, { cookie: superCookie, body: { direction: "sideways" } })).status, 400);
      assert.equal((await request("POST", "/admin/sponsors/999999/move", { cookie: superCookie, body: { direction: "up" } })).status, 404);
    });

    await t.test("logo uploads use the shared image endpoint and fail clearly without storage", async () => {
      const png = Buffer.from(base64Png, "base64");
      const noStorage = await request("POST", "/admin/images/sponsors", { cookie: superCookie, raw: png, type: "image/png" });
      assert.equal(noStorage.status, 503, "storage is not configured in this fixture");
      const svg = await request("POST", "/admin/images/sponsors", { cookie: superCookie, raw: Buffer.from("<svg/>"), type: "image/svg+xml" });
      assert.equal(svg.status, 415, "SVG and other types are refused");
      const fake = await request("POST", "/admin/images/sponsors", { cookie: superCookie, raw: Buffer.from("not a png"), type: "image/png" });
      assert.equal(fake.status, 400, "content must match the declared type");
    });

    await t.test("other roles, signed-out visitors and foreign origins cannot change anything", async () => {
      const before = (await owner.query("SELECT id, name_en, is_published, display_order, updated_at FROM sponsors ORDER BY id")).rows;
      const attempts = [
        ["GET", "/admin/sponsors"], ["GET", `/admin/sponsors/${first.id}`],
        ["POST", "/admin/sponsors", { name_ar: "x", name_en: "x", category: "main_sponsor" }],
        ["PATCH", `/admin/sponsors/${first.id}`, { is_published: false }],
        ["DELETE", `/admin/sponsors/${first.id}`], ["POST", `/admin/sponsors/${first.id}/move`, { direction: "down" }],
      ];
      for (const [method, route, body] of attempts) {
        assert.equal((await request(method, route, { cookie: managerCookie, body })).status, 403, `manager ${method} ${route}`);
        assert.equal((await request(method, route, { body })).status, 401, `signed out ${method} ${route}`);
      }
      assert.equal((await request("POST", "/admin/images/sponsors", { cookie: managerCookie, raw: Buffer.from(base64Png, "base64"), type: "image/png" })).status, 403);
      assert.equal((await request("PATCH", `/admin/sponsors/${first.id}`, { cookie: superCookie, origin: "https://evil.example", body: { is_published: false } })).status, 403, "foreign origin");
      assert.equal((await request("PATCH", `/admin/sponsors/${first.id}`, { cookie: superCookie, origin: null, body: { is_published: false } })).status, 403, "missing origin");
      assert.equal((await request("POST", "/public/sponsors", { body: { name_en: "x" } })).status, 404, "no public write route");
      assert.deepEqual((await owner.query("SELECT id, name_en, is_published, display_order, updated_at FROM sponsors ORDER BY id")).rows, before);
      const managerStats = (await request("GET", "/admin/stats", { cookie: managerCookie })).body.data;
      assert.equal(Object.hasOwn(managerStats, "sponsors"), false, "counts only for Super Admin");
      assert.equal((await request("GET", "/admin/stats", { cookie: superCookie })).body.data.sponsors, before.length);
    });

    await t.test("turning the page off hides published records too, without changing any record", async () => {
      const before = (await owner.query("SELECT id, name_en, is_published, display_order, updated_at FROM sponsors ORDER BY id")).rows;
      assert.ok(before.some((row) => row.is_published), "there are published records");
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { cookie: superCookie, body: { visible: false } })).status, 200);
      assert.equal((await request("GET", "/public/sponsors", { origin: null })).status, 404);
      assert.equal((await request("GET", "/admin/sponsors", { cookie: superCookie })).body.data.length, before.length, "manager still lists every record");
      assert.deepEqual((await owner.query("SELECT id, name_en, is_published, display_order, updated_at FROM sponsors ORDER BY id")).rows, before);
      assert.equal((await request("PATCH", "/admin/section-visibility/sponsors", { cookie: superCookie, body: { visible: true } })).status, 200);
      assert.deepEqual((await publicList()).map((item) => item.name_en), before.filter((row) => row.is_published).sort((a, b) => a.display_order - b.display_order).map((row) => row.name_en), "published/draft rules unchanged");
    });

    await t.test("deleting removes the record and the public list follows", async () => {
      assert.equal((await request("DELETE", `/admin/sponsors/${first.id}`, { cookie: superCookie })).status, 204);
      assert.equal((await request("GET", `/admin/sponsors/${first.id}`, { cookie: superCookie })).status, 404);
      assert.equal((await request("DELETE", `/admin/sponsors/${first.id}`, { cookie: superCookie })).status, 404);
      assert.deepEqual((await publicList()).map((item) => item.name_en), ["Partner C2"]);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
