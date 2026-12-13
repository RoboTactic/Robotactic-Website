const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { Client, Pool } = require("../backend/node_modules/pg");

// Members of the Month, end to end: the real Express app on a disposable local PostgreSQL cluster
// built from the project's own schema, migrations and team seed, through the restricted runtime
// role and the reviewed grants. Never reads .env or DATABASE_URL; nothing here touches a shared
// database.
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

test("recognition periods are chosen from registered members, published complete, and archived as published", { timeout: 120_000 }, async (t) => {
  assert.ok(bin && fs.existsSync(executable("initdb")), "Set PG_TEST_BIN to a local PostgreSQL bin directory.");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "robotactic-recognition-test-"));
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
    // The arcade schemas' non-login owner roles, created before migrations 013 and 018 as the operator procedure does.
    await owner.query(readSql("createArcadeFaceLabOwner.sql"));
    await owner.query(readSql("createArcadeRoundOwner.sql"));
    for (const name of migrations) await owner.query(readSql(`migrations/${name}`));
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

    const request = async (method, route, { body, cookie, origin = ORIGIN } = {}) => {
      const headers = {};
      if (origin) headers.Origin = origin;
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(base + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
    const admin = (method, route, body) => request(method, `/admin/recognition${route}`, { cookie: superCookie, body });
    const publicGet = (route = "") => request("GET", `/public/recognition${route}`, { origin: null });

    const repository = require("../backend/database/recognitionRepository");
    const { matchAnnouncement, matchDepartment } = require("../backend/services/recognitionMatching");
    const initial = require("../backend/database/recognitionInitialPeriod");
    const memberCount = async () => (await owner.query("SELECT COUNT(*)::int AS count FROM team_committee_members")).rows[0].count;
    const membersBefore = await memberCount();
    let options; let match; let draft; const byName = {};

    await t.test("every department recognizes two members, Ambassadors one; the rules are read-only for the app", async () => {
      options = (await admin("GET", "/options")).body.data;
      assert.equal(options.departments.length, 7);
      for (const department of options.departments) byName[department.name_en] = department;
      assert.deepEqual(options.departments.filter((item) => item.slots !== 2).map((item) => [item.name_ar, item.slots]), [["قسم السفراء", 1]]);
      assert.ok(options.departments.every((item) => item.members.length >= item.slots), "every department has enough registered members");
      await assert.rejects(pool.query("UPDATE recognition_department_rules SET member_slots = 5"), { code: "42501" });
      await assert.rejects(pool.query("INSERT INTO recognition_department_rules (department_id, member_slots) VALUES (2, 5)"), { code: "42501" });
      await assert.rejects(pool.query("UPDATE recognition_periods SET created_at = CURRENT_TIMESTAMP"), { code: "42501" }, "only the listed columns can be written");
      await assert.rejects(owner.query("SET ROLE anon; SELECT 1 FROM recognition_periods").finally(() => owner.query("RESET ROLE")), { code: "42501" });
    });

    await t.test("only a Super Admin reaches the manager; nothing is public before a period is published", async () => {
      for (const [method, route] of [["GET", ""], ["GET", "/options"], ["POST", ""], ["GET", "/1"], ["PATCH", "/1"], ["POST", "/1/publish"], ["POST", "/1/unpublish"], ["DELETE", "/1"]]) {
        const body = ["POST", "PATCH"].includes(method) ? { start_month: "2026-10" } : undefined;
        assert.equal((await request(method, `/admin/recognition${route}`, { body })).status, 401, `signed out ${method} ${route}`);
        assert.equal((await request(method, `/admin/recognition${route}`, { body, cookie: managerCookie })).status, 403, `other role ${method} ${route}`);
      }
      assert.equal((await request("POST", "/admin/recognition", { cookie: superCookie, origin: "https://evil.example", body: { start_month: "2026-10" } })).status, 403, "foreign origin");
      assert.deepEqual((await publicGet()).body.data, { current: null, archive: [] });
      assert.equal((await publicGet("/2026-10-11")).status, 404);
      assert.deepEqual((await admin("GET", "")).body.data, []);
    });

    await t.test("the 13 announced names match existing members: 12 exactly, 1 only once a person confirms it", async () => {
      match = matchAnnouncement(initial.departments, await repository.structure(owner));
      assert.equal(match.total, 13);
      assert.ok(match.report.every((item) => item.department), "all seven department labels found");
      assert.deepEqual([...new Set(match.report.map((item) => item.department.name_en))].sort(),
        ["Ambassadors Department", "Human Resources", "Media & Marketing", "Planning Department", "Programs Department", "Public Relations", "Technical Department"]);
      const unresolved = match.report.filter((item) => item.status !== "exact");
      assert.deepEqual(unresolved.map((item) => [item.name, item.status, item.used, item.matches.map((m) => m.name_ar)]),
        [["رحمت الله عبدالقهار الرحماني", "near", false, ["رحمت الله عبدالقهار مولاداد الرحماني"]]]);
      assert.equal(match.resolved, 12);
      // «ليان أحمد الغامدي» is stored without the hamza and still matches exactly one record.
      const hamza = match.report.find((item) => item.name === "ليان أحمد الغامدي");
      assert.deepEqual([hamza.status, hamza.matches.length, hamza.matches[0].name_ar], ["exact", 1, "ليان احمد الغامدي"]);
      assert.equal(new Set(match.report.flatMap((item) => item.matches.map((m) => m.id))).size, 13, "thirteen different member records");
      // With the confirmation recorded for that one name, all thirteen resolve to existing members.
      const withConfirmation = matchAnnouncement(initial.departments, await repository.structure(owner), { confirmed: initial.confirmed });
      assert.deepEqual([withConfirmation.resolved, withConfirmation.total], [13, 13]);
      assert.deepEqual(withConfirmation.report.filter((item) => item.status !== "exact").map((item) => [item.name, item.status, item.used, item.matches.map((m) => m.name_ar)]),
        [["رحمت الله عبدالقهار الرحماني", "confirmed", true, ["رحمت الله عبدالقهار مولاداد الرحماني"]]]);
      assert.deepEqual(Object.values(withConfirmation.members).map((ids) => ids.length).sort(), [1, 2, 2, 2, 2, 2, 2]);
      assert.equal(new Set(Object.values(withConfirmation.members).flat()).size, 13);
      // The approved Department of the Month resolves to exactly one existing department.
      const approved = matchDepartment(initial.featured_department, await repository.structure(owner));
      assert.deepEqual([approved.name_ar, approved.name_en], ["القسم التقني", "Technical Department"]);
    });

    // The steps below build the draft in stages (first without a Department of the Month) to exercise the rules.
    await t.test("a draft of the first period can be saved before its Department of the Month is set", async () => {
      const created = await admin("POST", "", { start_month: initial.start_month, end_month: initial.end_month, message_ar: initial.message_ar, message_en: initial.message_en, members: match.members });
      assert.equal(created.status, 201);
      draft = created.body.data;
      assert.deepEqual([draft.slug, draft.label_ar, draft.label_en, draft.period_start, draft.period_end, draft.status, draft.featured_department_id],
        ["2026-10-11", "أكتوبر – نوفمبر 2026", "October–November 2026", "2026-10-01", "2026-11-30", "draft", null]);
      assert.equal(draft.message_ar, initial.message_ar);
      assert.equal(draft.preview.member_count, 12);
      assert.equal(draft.preview.featured_department, null);
      assert.equal(draft.complete, false);
      assert.deepEqual(draft.missing.map((item) => [item.code, item.name_en ?? null, item.selected ?? null, item.required ?? null]),
        [["featured_department", null, null, null], ["department_members", "Public Relations", 1, 2]]);
      assert.equal(await memberCount(), membersBefore, "no member record was created");
      assert.deepEqual((await owner.query("SELECT COUNT(*)::int AS periods FROM recognition_periods")).rows, [{ periods: 1 }], "one combined edition, not two months");
      const listed = (await admin("GET", "")).body.data;
      assert.deepEqual(listed.map((item) => [item.slug, item.status, item.member_count, item.required_count, item.featured_department]), [["2026-10-11", "draft", 12, 13, null]]);
      // A draft is never public.
      assert.deepEqual((await publicGet()).body.data, { current: null, archive: [] });
      assert.equal((await publicGet("/2026-10-11")).status, 404);
    });

    await t.test("an incomplete period cannot be published", async () => {
      const refused = await admin("POST", `/${draft.id}/publish`);
      assert.equal(refused.status, 409);
      assert.match(refused.body.message || refused.body.error || JSON.stringify(refused.body), /incomplete/);
      // Complete members but still no Department of the Month: refused as well.
      const near = match.report.find((item) => item.status === "near");
      const members = { ...match.members, [near.department.id]: [...match.members[near.department.id], near.matches[0].id] };
      const filled = await admin("PATCH", `/${draft.id}`, { members });
      assert.equal(filled.status, 200);
      assert.deepEqual(filled.body.data.missing, [{ code: "featured_department" }]);
      assert.equal((await admin("POST", `/${draft.id}/publish`)).status, 409);
      assert.equal((await owner.query("SELECT status FROM recognition_periods")).rows[0].status, "draft");
      draft = filled.body.data;
    });

    await t.test("selection rules: department limits, own-department members only, nobody twice", async () => {
      const hr = byName["Human Resources"]; const pr = byName["Public Relations"]; const ambassadors = byName["Ambassadors Department"];
      const saved = draft.members;
      const attempt = async (members, pattern, label) => {
        const result = await admin("PATCH", `/${draft.id}`, { members: { ...saved, ...members } });
        assert.equal(result.status, 400, label);
        assert.match(JSON.stringify(result.body), pattern, label);
      };
      const spareHr = hr.members.find((member) => !saved[hr.id].includes(member.id));
      const spareAmbassador = ambassadors.members.find((member) => !saved[ambassadors.id].includes(member.id));
      await attempt({ [hr.id]: [...saved[hr.id], spareHr.id] }, /recognizes 2 members/, "a third member in a regular department");
      await attempt({ [ambassadors.id]: [...saved[ambassadors.id], spareAmbassador.id] }, /recognizes 1 member per/, "a second Ambassador");
      await attempt({ [hr.id]: [saved[hr.id][0], saved[hr.id][0]] }, /selected twice/, "the same member twice");
      await attempt({ [hr.id]: [saved[hr.id][0], saved[pr.id][0]] }, /selected twice|not a registered member/, "a member of another department who is already chosen");
      await attempt({ [hr.id]: [saved[hr.id][0], pr.members.find((member) => !saved[pr.id].includes(member.id)).id] }, /not a registered member of Human Resources/, "a member of another department");
      await attempt({ [hr.id]: [999999] }, /not a registered member/, "a member that does not exist");
      await attempt({ 999999: [saved[hr.id][0]] }, /department does not exist/, "a department that does not exist");
      for (const [body, label] of [[{ featured_department_id: 999999 }, "unknown department of the month"], [{ featured_department_id: [1, 2] }, "two departments of the month"],
        [{ status: "published" }, "status is not editable"], [{ snapshot: {} }, "snapshot is not editable"], [{ start_month: "2026-11", end_month: "2026-10" }, "months reversed"]]) {
        assert.equal((await admin("PATCH", `/${draft.id}`, body)).status, 400, label);
      }
      assert.deepEqual((await admin("GET", `/${draft.id}`)).body.data.members, saved, "refused attempts change nothing");
      // The database refuses a repeated member as well, whatever the application does.
      await assert.rejects(owner.query("INSERT INTO recognition_period_members (period_id, member_id, department_id, display_order) VALUES ($1, $2, $3, 9)", [draft.id, saved[hr.id][0], hr.id]), { code: "23505" });
    });

    await t.test("the same months cannot be recognized twice", async () => {
      for (const [start, end] of [["2026-10", "2026-11"], ["2026-11", "2026-11"], ["2026-10", "2026-10"], ["2026-09", "2026-10"], ["2026-11", "2026-12"], ["2026-01", "2026-12"]]) {
        const result = await admin("POST", "", { start_month: start, end_month: end });
        assert.equal(result.status, 409, `${start} to ${end}`);
        assert.match(JSON.stringify(result.body), /already covers these months/);
      }
      const other = await admin("POST", "", { start_month: "2026-09" });
      assert.equal(other.status, 201, "a month outside the period is fine");
      assert.equal((await admin("PATCH", `/${other.body.data.id}`, { start_month: "2026-09", end_month: "2026-10" })).status, 409, "a draft cannot grow into another period");
      assert.equal((await admin("DELETE", `/${other.body.data.id}`)).status, 204, "a draft can be deleted");
      assert.equal((await admin("GET", `/${other.body.data.id}`)).status, 404);
    });

    // From here the test plays the administrator: it picks a Department of the Month (Planning,
    // an arbitrary choice for the fixture only) so the remaining rules can be exercised.
    let published;
    await t.test("a complete period is published and becomes public exactly as chosen", async () => {
      const planning = byName["Planning Department"];
      const chosen = await admin("PATCH", `/${draft.id}`, { featured_department_id: planning.id });
      assert.equal(chosen.status, 200);
      assert.deepEqual([chosen.body.data.complete, chosen.body.data.missing], [true, []]);
      const result = await admin("POST", `/${draft.id}/publish`);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.status, "published");
      const index = (await publicGet()).body.data;
      published = index.current;
      assert.deepEqual([published.slug, published.label_en, published.member_count, published.featured_department.name_en], ["2026-10-11", "October–November 2026", 13, "Planning Department"]);
      assert.deepEqual(published.departments.map((item) => item.members.length).sort(), [1, 2, 2, 2, 2, 2, 2]);
      assert.deepEqual(published.departments.find((item) => item.name_en === "Ambassadors Department").members.map((m) => m.name_ar), ["جنى زيد المالكي"]);
      assert.deepEqual(published.departments.flatMap((item) => item.members.map((m) => m.name_ar)).sort(), [
        "بدر فهد الجعيد", "تهاني ماجد الغامدي", "تولين محمود العطوي", "جنى زيد المالكي", "رحمت الله عبدالقهار مولاداد الرحماني", "رنيم هشام بامفلح",
        "شذى عمر باعربي", "كرم عصام مغربل", "لبنى محمد هديش", "ليان احمد الغامدي", "ليان عمر البقمي", "ليان محمد صيقل", "محمد علي سلت"].sort());
      assert.deepEqual(index.archive.map((item) => [item.slug, item.member_count, item.featured_department.name_en]), [["2026-10-11", 13, "Planning Department"]]);
      assert.deepEqual((await publicGet("/2026-10-11")).body.data, published);
      assert.ok(!/status|snapshot|created_at|role_/.test(JSON.stringify(index)), "no internal fields in the public response");
      for (const slug of ["/2026-10", "/2026-11", "/nope", "/2026-10-11%27--"]) assert.equal((await publicGet(slug)).status, 404, slug);
      assert.equal((await request("GET", "/admin/stats", { cookie: superCookie })).body.data.recognition, 1);
    });

    await t.test("a published period is not edited or deleted in place", async () => {
      assert.equal((await admin("PATCH", `/${draft.id}`, { message_ar: "تغيير" })).status, 409);
      assert.equal((await admin("DELETE", `/${draft.id}`)).status, 409);
      assert.equal((await admin("POST", `/${draft.id}/publish`)).status, 409, "already published");
      assert.deepEqual((await publicGet("/2026-10-11")).body.data, published);
      // The database keeps "published" and its saved copy together.
      await assert.rejects(owner.query("UPDATE recognition_periods SET snapshot = NULL WHERE id = $1", [draft.id]), { code: "23514" });
    });

    await t.test("the archive keeps each period as published when the team changes afterwards", async () => {
      const planning = byName["Planning Department"];
      const renamed = published.departments.find((item) => item.id === planning.id).members[0];
      const removed = published.departments.find((item) => item.name_en === "Technical Department").members[0];
      await owner.query("UPDATE team_committee_members SET name_ar = 'اسم جديد بعد النشر', name_en = 'Renamed After Publishing' WHERE id = $1", [renamed.id]);
      await owner.query("UPDATE team_departments SET name_ar = 'قسم التخطيط الجديد', name_en = 'New Planning' WHERE id = $1", [planning.id]);
      // Removed in the Team manager (through the app's own restricted role), like a real edit.
      assert.equal((await request("DELETE", `/admin/team/members/${removed.id}`, { cookie: superCookie })).status, 200, "the Team manager can still remove a recognized member");
      assert.deepEqual((await owner.query("SELECT 1 FROM team_committee_members WHERE id = $1", [removed.id])).rows, []);

      // A later period, created after the changes, shows the new names. Creating it also clears the
      // public cache, so the reads below come from the database, not from memory.
      const fresh = (await admin("GET", "/options")).body.data.departments;
      assert.ok(fresh.find((item) => item.id === planning.id).members.some((m) => m.name_en === "Renamed After Publishing"), "the manager lists live records");
      const members = Object.fromEntries(fresh.map((item) => [item.id, item.members.slice(-item.slots).map((m) => m.id)]));
      const december = await admin("POST", "", { start_month: "2026-12", members, featured_department_id: fresh[0].id, message_ar: "تهنئة ديسمبر" });
      assert.equal(december.status, 201);
      assert.equal((await admin("POST", `/${december.body.data.id}/publish`)).status, 200);

      const index = (await publicGet()).body.data;
      assert.equal(index.current.slug, "2026-12", "the newest published period is the current one");
      assert.deepEqual(index.archive.map((item) => [item.slug, item.featured_department.name_en]), [["2026-12", fresh[0].name_en], ["2026-10-11", "Planning Department"]]);
      assert.equal(index.current.departments.find((item) => item.id === planning.id).name_en, "New Planning");
      const archived = (await publicGet("/2026-10-11")).body.data;
      assert.deepEqual(archived, published, "October–November is still exactly what was published");
      const { published_at: _publishedAt, ...savedCopy } = published;
      assert.deepEqual((await admin("GET", `/${draft.id}`)).body.data.preview, savedCopy, "the dashboard previews a published period as the public sees it");
      assert.ok(archived.departments.some((item) => item.members.some((m) => m.id === removed.id)), "a member removed from the team stays in the published period");
      assert.notDeepEqual((await publicGet("/2026-12")).body.data.departments, archived.departments, "each period shows its own data");
    });

    await t.test("unpublishing takes a period off the public site and returns it to a live draft", async () => {
      const result = await admin("POST", `/${draft.id}/unpublish`);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.status, "draft");
      // Back to live records: the member removed from the team is gone, so the draft is incomplete again.
      assert.deepEqual(result.body.data.missing.map((item) => [item.code, item.selected, item.required]), [["department_members", 1, 2]]);
      assert.equal((await publicGet("/2026-10-11")).status, 404);
      assert.deepEqual((await publicGet()).body.data.archive.map((item) => item.slug), ["2026-12"]);
      assert.equal((await admin("POST", `/${draft.id}/unpublish`)).status, 409, "already a draft");
      assert.equal((await admin("PATCH", `/${draft.id}`, { message_en: "Edited as a draft" })).status, 200, "drafts are editable");
      assert.equal(await memberCount(), membersBefore - 1, "only the test's own deletion changed the team");
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (owner) await owner.end().catch(() => {});
    if (started) { try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch { /* already stopped */ } }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
