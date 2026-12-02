const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { createApp } = require("../app");
const { COOKIE_NAME } = require("../middleware/authenticate");
const { hashPassword } = require("../utils/passwords");

test("changing an admin password revokes that account's existing sessions", async (t) => {
  const origin = "http://localhost:5173";
  const authTokenSecret = randomBytes(48);
  const oldPassword = randomBytes(24).toString("hex");
  const newPassword = randomBytes(24).toString("hex");
  const managerPassword = randomBytes(24).toString("hex");
  const admin = { id: 1, login_name: "test-admin", role_code: "super_admin", password_hash: await hashPassword(oldPassword) };
  const manager = { id: 2, login_name: "test-manager", role_code: "workshop_manager", password_hash: await hashPassword(managerPassword) };
  const pool = {
    async query(sql, [value]) {
      const account = sql.includes("u.login_name = $1")
        ? [admin, manager].find(({ login_name }) => login_name === value)
        : [admin, manager].find(({ id }) => id === value);
      return { rows: account ? [{ ...account }] : [] };
    },
    async connect() {
      return {
        async query(sql, params) {
          if (sql.includes("FOR UPDATE")) return { rowCount: 1, rows: [{ role_code: admin.role_code, is_active: true }] };
          if (sql.startsWith("UPDATE admin_users SET password_hash")) {
            assert.equal(params[1], admin.id);
            admin.password_hash = params[0];
          }
          if (sql.startsWith("SELECT id,")) return { rows: [{ id: admin.id }] };
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const server = createApp({ pool, corsOrigins: [origin], authTokenSecret, nodeEnv: "production", analytics: null }).listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const session = (cookie) => fetch(`${base}/auth/session`, { headers: { Cookie: cookie } });
  const login = (login_name, password) => fetch(`${base}/auth/login`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ login_name, password }),
  });
  async function loginCookie(loginName, password) {
    const response = await login(loginName, password);
    assert.equal(response.status, 200);
    assert.equal(Object.hasOwn((await response.json()).data, "password_hash"), false);
    const [cookie, ...attributes] = response.headers.get("set-cookie").split(";").map(value => value.trim());
    assert.ok(attributes.includes("HttpOnly") && attributes.includes("Secure") && attributes.includes("SameSite=Strict"));
    const claims = JSON.parse(Buffer.from(cookie.slice(COOKIE_NAME.length + 1).split(".")[0], "base64url").toString("utf8"));
    const storedHash = loginName === admin.login_name ? admin.password_hash : manager.password_hash;
    assert.ok(!Object.values(claims).includes(storedHash), "The session cookie must not contain the stored password hash");
    return cookie;
  }

  const firstSession = await loginCookie(admin.login_name, oldPassword);
  const secondSession = await loginCookie(admin.login_name, oldPassword);
  const managerSession = await loginCookie(manager.login_name, managerPassword);
  const before = await session(secondSession);
  assert.equal(before.status, 200);
  assert.equal(Object.hasOwn((await before.json()).data, "password_hash"), false);

  const legacyPayload = Buffer.from(JSON.stringify({
    sub: admin.id, role: admin.role_code, exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url");
  const signature = createHmac("sha256", authTokenSecret).update(legacyPayload).digest("base64url");
  assert.equal((await session(`${COOKIE_NAME}=${legacyPayload}.${signature}`)).status, 401);

  const change = await fetch(`${base}/admin/users/${admin.id}`, {
    method: "PATCH",
    headers: { Cookie: firstSession, Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ password: newPassword }),
  });
  assert.equal(change.status, 200);
  assert.equal((await session(firstSession)).status, 401);
  assert.equal((await session(secondSession)).status, 401);
  assert.equal((await fetch(`${base}/admin/users/${admin.id}`, { headers: { Cookie: secondSession } })).status, 401);
  assert.equal((await fetch(`${base}/admin/users/${admin.id}`, { headers: { Cookie: managerSession } })).status, 403);
  assert.equal((await session(managerSession)).status, 200);
  assert.equal((await login(admin.login_name, oldPassword)).status, 401);
  assert.equal((await session(await loginCookie(admin.login_name, newPassword))).status, 200);
});
