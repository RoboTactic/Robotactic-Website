const audit = require("./adminAuditRepository");

/*
  Game and Hacker Mode visibility (migration 024). Discovery only: nothing here is consulted to open a game.
*/
async function listPublic(pool) {
  const { rows } = await pool.query("SELECT feature_key FROM feature_visibility WHERE state = 'public' ORDER BY feature_key");
  return rows.map((row) => row.feature_key);
}

async function stateOf(pool, feature) {
  const { rows } = await pool.query("SELECT state FROM feature_visibility WHERE feature_key = $1", [feature]);
  return rows[0]?.state ?? null;
}

// Every feature with its last change (time and admin), for the Dashboard.
async function listAll(pool) {
  const { rows } = await pool.query(`SELECT v.feature_key, v.kind, v.state, v.updated_at,
      (SELECT jsonb_build_object('at', a.at, 'actorLogin', a.actor_login, 'from', a.detail->>'from', 'to', a.detail->>'to')
         FROM admin_audit_log a WHERE a.target_type = 'feature' AND a.target_id = v.feature_key AND a.action = 'visibility_changed'
         ORDER BY a.at DESC, a.id DESC LIMIT 1) AS last_change
    FROM feature_visibility v ORDER BY v.kind, v.feature_key`);
  return rows.map((row) => ({ feature: row.feature_key, kind: row.kind, state: row.state, updatedAt: row.updated_at, lastChange: row.last_change }));
}

// Changes one feature's state and writes its audit row in the same transaction (D-G). → { from, to, changed }.
async function setState(pool, { feature, state, actor, detail }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT state FROM feature_visibility WHERE feature_key = $1 FOR UPDATE", [feature]);
    if (!rows.length) { await client.query("ROLLBACK"); return null; }
    const from = rows[0].state;
    if (from === state) { await client.query("COMMIT"); return { from, to: state, changed: false }; }
    await client.query("UPDATE feature_visibility SET state = $2, updated_at = CURRENT_TIMESTAMP, updated_by = $3 WHERE feature_key = $1", [feature, state, actor.id]);
    await audit.record(client, { actor, action: "visibility_changed", targetType: "feature", targetId: feature, targetLabel: feature, detail: { from, to: state, ...detail } });
    await client.query("COMMIT");
    return { from, to: state, changed: true };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { listPublic, stateOf, listAll, setState };
