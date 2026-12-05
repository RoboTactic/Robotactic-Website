const { httpError } = require("../utils/httpError");

// Display order inside one sponsor category. Category and column names are fixed here; ids and
// directions are validated by the service before any query runs.

async function nextOrder(pool, category) {
  const result = await pool.query("SELECT COALESCE(MAX(display_order), 0) + 1 AS next FROM sponsors WHERE category = $1", [category]);
  return Number(result.rows[0].next);
}

// Moves a record one place up (-1) or down (+1) among the records of its category. The category is
// renumbered 1..n first, so missing or duplicate orders never block a move. Rows are locked for the
// transaction, so two editors cannot interleave.
async function move(pool, id, step) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = await client.query("SELECT id, category FROM sponsors WHERE id = $1 FOR UPDATE", [id]);
    if (!target.rowCount) throw httpError(404, "Record not found.");
    const { rows } = await client.query(
      "SELECT id, display_order FROM sponsors WHERE category = $1 ORDER BY display_order ASC NULLS LAST, id ASC FOR UPDATE",
      [target.rows[0].category],
    );
    const ids = rows.map((row) => row.id);
    const from = ids.indexOf(id);
    const to = from + step;
    if (to >= 0 && to < ids.length) [ids[from], ids[to]] = [ids[to], ids[from]];
    for (const [index, rowId] of ids.entries()) {
      const current = rows.find((row) => row.id === rowId);
      if (current.display_order !== index + 1) {
        await client.query("UPDATE sponsors SET display_order = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2", [index + 1, rowId]);
      }
    }
    await client.query("COMMIT");
    // No top-level id: the dashboard cache would otherwise store this answer as the record itself.
    return { category: target.rows[0].category, order: ids };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { nextOrder, move };
