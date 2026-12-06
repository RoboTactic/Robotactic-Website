// Members of the Month: recognition periods, their selected members and the per-department rules.
// Members and departments are the existing team tables; nothing here creates or copies a member.
const columns = (prefix = "") => [
  "id", "slug", "period_start::text AS period_start", "period_end::text AS period_end", "label_ar", "label_en",
  "message_ar", "message_en", "featured_department_id", "status", "published_at", "created_at", "updated_at",
].map((column) => prefix + column).join(", ");

// Departments in display order with how many members each recognizes, and every committee member
// with the department their committee belongs to.
async function structure(db) {
  const departments = await db.query(`
    SELECT d.id, d.icon, d.name_ar, d.name_en, COALESCE(r.member_slots, 2)::int AS slots
    FROM team_departments d LEFT JOIN recognition_department_rules r ON r.department_id = d.id
    ORDER BY d.display_order ASC, d.id ASC`);
  const members = await db.query(`
    SELECT m.id, m.name_ar, m.name_en, m.role_ar, m.role_en, m.is_lead, c.department_id,
      c.name_ar AS committee_ar, c.name_en AS committee_en, c.is_general
    FROM team_committee_members m JOIN team_committees c ON c.id = m.committee_id
    ORDER BY c.display_order ASC, c.id ASC, m.display_order ASC, m.id ASC`);
  return departments.rows.map((department) => ({
    ...department, members: members.rows.filter((member) => member.department_id === department.id),
  }));
}

async function list(db) {
  const { rows } = await db.query(`
    SELECT ${columns("p.")},
      (SELECT COUNT(*) FROM recognition_period_members s WHERE s.period_id = p.id)::int AS member_count,
      d.icon AS featured_icon, d.name_ar AS featured_name_ar, d.name_en AS featured_name_en
    FROM recognition_periods p LEFT JOIN team_departments d ON d.id = p.featured_department_id
    ORDER BY p.period_start DESC, p.id DESC`);
  return rows;
}

async function get(db, id, { lock = false } = {}) {
  const { rows } = await db.query(`SELECT ${columns()} FROM recognition_periods WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [id]);
  return rows[0] || null;
}

async function selections(db, periodId) {
  const { rows } = await db.query(
    "SELECT member_id, department_id, display_order FROM recognition_period_members WHERE period_id = $1 ORDER BY department_id ASC, display_order ASC, id ASC",
    [periodId]);
  return rows;
}

async function insert(db, values) {
  const { rows } = await db.query(`
    INSERT INTO recognition_periods (slug, period_start, period_end, label_ar, label_en, message_ar, message_en, featured_department_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
  [values.slug, values.period_start, values.period_end, values.label_ar, values.label_en, values.message_ar, values.message_en, values.featured_department_id]);
  return rows[0].id;
}

const UPDATABLE = ["slug", "period_start", "period_end", "label_ar", "label_en", "message_ar", "message_en", "featured_department_id"];
async function update(db, id, values) {
  const fields = UPDATABLE.filter((field) => Object.hasOwn(values, field));
  const sets = fields.map((field, index) => `${field} = $${index + 2}`);
  await db.query(`UPDATE recognition_periods SET ${[...sets, "updated_at = CURRENT_TIMESTAMP"].join(", ")} WHERE id = $1`,
    [id, ...fields.map((field) => values[field])]);
}

// The period's selections are replaced as one set (the caller holds the transaction).
async function replaceSelections(db, periodId, rows) {
  await db.query("DELETE FROM recognition_period_members WHERE period_id = $1", [periodId]);
  for (const row of rows) {
    await db.query("INSERT INTO recognition_period_members (period_id, member_id, department_id, display_order) VALUES ($1, $2, $3, $4)",
      [periodId, row.member_id, row.department_id, row.display_order]);
  }
}

async function publish(db, id, snapshot) {
  await db.query(
    "UPDATE recognition_periods SET status = 'published', published_at = CURRENT_TIMESTAMP, snapshot = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [id, JSON.stringify(snapshot)]);
}

async function unpublish(db, id) {
  await db.query("UPDATE recognition_periods SET status = 'draft', published_at = NULL, snapshot = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id]);
}

async function remove(db, id) {
  await db.query("DELETE FROM recognition_periods WHERE id = $1", [id]);
}

// What was frozen when the period was published (null for a draft).
async function snapshot(db, id) {
  const { rows } = await db.query("SELECT snapshot FROM recognition_periods WHERE id = $1", [id]);
  return rows[0]?.snapshot || null;
}

// Published periods only, newest first, as frozen at publication.
async function published(db) {
  const { rows } = await db.query("SELECT slug, published_at, snapshot FROM recognition_periods WHERE status = 'published' ORDER BY period_start DESC, id DESC");
  return rows;
}

module.exports = { structure, list, get, selections, snapshot, insert, update, replaceSelections, publish, unpublish, remove, published };
