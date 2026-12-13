const { httpError } = require("../utils/httpError");
const { ROLE_DEFAULTS } = require("../config/roleScopes");
const audit = require("./adminAuditRepository");

/*
  Admin accounts. Every change to who can do what is written to the admin audit log in the same transaction
  (Private Preview decision D-G): creation and deletion, role, section permissions, activation and password
  resets (that a reset happened, never the password or its hash).
*/
const permissionsOf = async (client, id) => (await client.query("SELECT scope FROM admin_user_permissions WHERE user_id = $1 ORDER BY scope", [id])).rows.map((row) => row.scope);
async function auditPermissionChanges(client, actor, target, before, after) {
  const base = { actor, targetType: "admin_user", targetId: target.id, targetLabel: target.login_name };
  if (before.role_code !== after.role_code) await audit.record(client, { ...base, action: "admin_role_changed", detail: { from: before.role_code, to: after.role_code } });
  const granted = after.permissions.filter((scope) => !before.permissions.includes(scope));
  const revoked = before.permissions.filter((scope) => !after.permissions.includes(scope));
  if (granted.length) await audit.record(client, { ...base, action: "admin_permission_granted", detail: { scopes: granted } });
  if (revoked.length) await audit.record(client, { ...base, action: "admin_permission_revoked", detail: { scopes: revoked } });
  if (before.is_active !== after.is_active) await audit.record(client, { ...base, action: after.is_active ? "admin_activated" : "admin_deactivated" });
}

const USER_FIELDS = "id, full_name, login_name, email, phone, role_code, is_active, created_at, updated_at";
const RETURN_FIELDS = `${USER_FIELDS}, COALESCE((SELECT array_agg(scope ORDER BY scope) FROM admin_user_permissions WHERE user_id = admin_users.id), ARRAY[]::varchar[]) AS permissions`;
const MUTABLE_FIELDS = new Set(["full_name", "login_name", "email", "phone", "role_code", "is_active", "password_hash"]);

async function list(pool) {
  const { rows } = await pool.query(`SELECT ${RETURN_FIELDS} FROM admin_users ORDER BY id ASC`);
  return rows;
}

async function get(pool, idValue) {
  const id = safeId(idValue);
  const { rows } = await pool.query(`SELECT ${RETURN_FIELDS} FROM admin_users WHERE id = $1`, [id]);
  if (!rows.length) throw httpError(404, "User not found.");
  return rows[0];
}

async function create(pool, values, actor) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`
      INSERT INTO admin_users (full_name, login_name, email, phone, role_code, password_hash)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id
    `, [values.full_name, values.login_name, values.email, values.phone, values.role_code, values.password_hash]);
    const id = rows[0].id;
    await replacePermissions(client, id, values.permissions);
    const created = await client.query(`SELECT ${RETURN_FIELDS} FROM admin_users WHERE id = $1`, [id]);
    await audit.record(client, { actor, action: "admin_created", targetType: "admin_user", targetId: id, targetLabel: values.login_name,
      detail: { role: values.role_code, scopes: values.permissions } });
    await client.query("COMMIT");
    return created.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function replacePermissions(client, id, permissions) {
  await client.query("DELETE FROM admin_user_permissions WHERE user_id = $1", [id]);
  if (permissions.length) await client.query("INSERT INTO admin_user_permissions (user_id, scope) SELECT $1, unnest($2::varchar[])", [id, permissions]);
}

function safeId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw httpError(400, "A valid user id is required.");
  return id;
}

async function update(pool, actor, idValue, values) {
  const actorId = actor.id;
  const id = safeId(idValue);
  const { permissions, ...columns } = values;
  const entries = Object.entries(columns);
  if ((!entries.length && permissions === undefined) || entries.some(([key]) => !MUTABLE_FIELDS.has(key))) throw httpError(400, "Provide supported user fields to update.");
  if (Number(actorId) === id && values.is_active === false) throw httpError(400, "You cannot deactivate your own account.");
  const assignments = entries.map(([key], index) => `${key} = $${index + 1}`);
  const params = entries.map(([, value]) => value);
  params.push(id);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(725184301)");
    const existing = await client.query("SELECT login_name, role_code, is_active FROM admin_users WHERE id = $1 FOR UPDATE", [id]);
    if (!existing.rowCount) throw httpError(404, "User not found.");
    const before = { ...existing.rows[0], permissions: await permissionsOf(client, id) };
    const nextRole = values.role_code ?? existing.rows[0].role_code;
    const nextActive = values.is_active ?? existing.rows[0].is_active;
    if (existing.rows[0].is_active && existing.rows[0].role_code === "super_admin" && (nextRole !== "super_admin" || !nextActive)) {
      const total = await client.query("SELECT COUNT(*)::int AS count FROM admin_users WHERE role_code = 'super_admin' AND is_active = TRUE");
      if (total.rows[0].count <= 1) throw httpError(400, "At least one active Super Admin must remain.");
    }
    if (nextRole === "super_admin" && permissions?.length) throw httpError(400, "Super Admin already has access to every section.");
    if (entries.length) await client.query(`UPDATE admin_users SET ${assignments.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.length}`, params);
    else await client.query("UPDATE admin_users SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id]);
    if (permissions !== undefined || (values.role_code !== undefined && values.role_code !== existing.rows[0].role_code)) {
      await replacePermissions(client, id, nextRole === "super_admin" ? [] : permissions ?? ROLE_DEFAULTS[nextRole]);
    }
    const { rows } = await client.query(`SELECT ${RETURN_FIELDS} FROM admin_users WHERE id = $1`, [id]);
    const after = rows[0];
    await auditPermissionChanges(client, actor, { id, login_name: after.login_name }, before,
      { role_code: after.role_code, is_active: after.is_active, permissions: [...after.permissions] });
    if (values.password_hash !== undefined) await audit.record(client, { actor, action: "admin_password_reset", targetType: "admin_user", targetId: id, targetLabel: after.login_name });
    await client.query("COMMIT");
    return rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function remove(pool, actor, idValue) {
  const actorId = actor.id;
  const id = safeId(idValue);
  if (Number(actorId) === id) throw httpError(400, "You cannot delete your own account.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(725184301)");
    const target = await client.query("SELECT login_name, role_code, is_active FROM admin_users WHERE id = $1 FOR UPDATE", [id]);
    if (!target.rowCount) throw httpError(404, "User not found.");
    if (target.rows[0].role_code === "super_admin" && target.rows[0].is_active) {
      const count = await client.query("SELECT COUNT(*)::int AS count FROM admin_users WHERE role_code = 'super_admin' AND is_active = TRUE");
      if (count.rows[0].count <= 1) throw httpError(400, "At least one active Super Admin must remain.");
    }
    await client.query("DELETE FROM admin_users WHERE id = $1", [id]);
    await audit.record(client, { actor, action: "admin_deleted", targetType: "admin_user", targetId: id, targetLabel: target.rows[0].login_name,
      detail: { role: target.rows[0].role_code } });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { list, get, create, update, remove };
