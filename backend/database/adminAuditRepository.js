/*
  The general admin audit log (migration 024): append-only. Rows are written with the client of the change's own
  transaction, so a change and its audit row commit or roll back together. Never a password, a hash, a token, a
  device or an IP.
*/
async function record(client, { actor, action, targetType, targetId, targetLabel = null, detail = {} }) {
  await client.query(`INSERT INTO admin_audit_log (actor_id, actor_login, action, target_type, target_id, target_label, detail)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
  [actor.id, actor.login_name, action, targetType, String(targetId), targetLabel, JSON.stringify(detail)]);
}

async function list(pool, { limit = 100 } = {}) {
  const { rows } = await pool.query(`SELECT id, at, actor_id, actor_login, action, target_type, target_id, target_label, detail
    FROM admin_audit_log ORDER BY at DESC, id DESC LIMIT $1`, [Math.min(Math.max(Number(limit) || 100, 1), 200)]);
  return rows.map((row) => ({ id: Number(row.id), at: row.at, actorId: row.actor_id, actorLogin: row.actor_login, action: row.action,
    targetType: row.target_type, targetId: row.target_id, targetLabel: row.target_label, detail: row.detail }));
}

// The admin who made the latest change of one action, as the log recorded it (login name and full name at the time).
async function latestActor(pool, action) {
  const { rows: [row] } = await pool.query(`SELECT a.actor_login, u.full_name FROM admin_audit_log AS a LEFT JOIN admin_users AS u ON u.id = a.actor_id
    WHERE a.action = $1 ORDER BY a.at DESC, a.id DESC LIMIT 1`, [action]);
  return row ? { login: row.actor_login, name: row.full_name ?? null } : null;
}

module.exports = { record, list, latestActor };
