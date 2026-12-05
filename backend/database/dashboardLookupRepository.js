async function competitions(pool) {
  const { rows } = await pool.query("SELECT id, name_ar, name_en FROM competitions ORDER BY id DESC LIMIT 1000");
  return rows;
}

module.exports = { competitions };
