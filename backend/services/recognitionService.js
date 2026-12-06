const repository = require("../database/recognitionRepository");
const { publicContentCache } = require("./publicContentCache");
const { httpError } = require("../utils/httpError");

/*
  Members of the Month and Department of the Month.

  A period covers whole months and is a draft until published. A draft links to live team records;
  publishing freezes what the public sees into a snapshot, so the archive never changes when the
  team structure does. Rules:
  - each department recognizes a fixed number of members (two; one for Ambassadors), all of whom
    must belong to that department;
  - a member appears at most once in a period;
  - a period has at most one Department of the Month;
  - a period is published only when every department is complete and the department is chosen;
  - a published period is not edited in place: it is unpublished first.
*/
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MAX_MESSAGE = 1000;

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const pad = (value) => String(value).padStart(2, "0");

function safeId(value, message = "A valid record id is required.") {
  if (!/^\d+$/.test(String(value)) || Number(value) < 1 || !Number.isSafeInteger(Number(value))) throw httpError(400, message);
  return Number(value);
}

function parseMonth(value, field) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw httpError(400, `${field} must be a month written as YYYY-MM.`);
  const [year, month] = value.split("-").map(Number);
  if (year < 2020 || year > 2100) throw httpError(400, `${field} must be between 2020 and 2100.`);
  return { year, month, index: year * 12 + month - 1 };
}

// The dates, address and bilingual label of a period from its first and last month.
function planPeriod(startMonth, endMonth = startMonth) {
  const start = parseMonth(startMonth, "start_month");
  const end = parseMonth(endMonth, "end_month");
  if (end.index < start.index) throw httpError(400, "The last month cannot be before the first month.");
  if (end.index - start.index > 11) throw httpError(400, "A recognition period covers at most 12 months.");
  const single = start.index === end.index;
  const sameYear = start.year === end.year;
  const lastDay = new Date(Date.UTC(end.year, end.month, 0)).getUTCDate();
  const [arStart, arEnd, enStart, enEnd] = [MONTHS_AR[start.month - 1], MONTHS_AR[end.month - 1], MONTHS_EN[start.month - 1], MONTHS_EN[end.month - 1]];
  return {
    slug: single ? `${start.year}-${pad(start.month)}`
      : sameYear ? `${start.year}-${pad(start.month)}-${pad(end.month)}`
        : `${start.year}-${pad(start.month)}-${end.year}-${pad(end.month)}`,
    period_start: `${start.year}-${pad(start.month)}-01`,
    period_end: `${end.year}-${pad(end.month)}-${pad(lastDay)}`,
    label_ar: single ? `${arStart} ${start.year}` : sameYear ? `${arStart} – ${arEnd} ${start.year}` : `${arStart} ${start.year} – ${arEnd} ${end.year}`,
    label_en: single ? `${enStart} ${start.year}` : sameYear ? `${enStart}–${enEnd} ${start.year}` : `${enStart} ${start.year} – ${enEnd} ${end.year}`,
  };
}

function message(body, field) {
  const value = body[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw httpError(400, `${field} must be text.`);
  const text = value.trim();
  if (text.length > MAX_MESSAGE) throw httpError(400, `${field} must be ${MAX_MESSAGE} characters or fewer.`);
  return text || null;
}

/*
  Validate the chosen members ({ "<department id>": [member id, ...] }) against the live team
  structure and return the rows to store. Under-filled departments are allowed here (drafts);
  everything else is refused.
*/
function checkSelections(departments, members) {
  if (!isObject(members)) throw httpError(400, "members must list member ids by department id.");
  const seen = new Set();
  const rows = [];
  for (const [key, ids] of Object.entries(members)) {
    const department = departments.find((item) => String(item.id) === key);
    if (!department) throw httpError(400, "A selected department does not exist.");
    if (!Array.isArray(ids)) throw httpError(400, "Each department must list its member ids.");
    if (ids.length > department.slots) {
      throw httpError(400, `${department.name_en} recognizes ${department.slots} member${department.slots === 1 ? "" : "s"} per period.`);
    }
    ids.forEach((value, index) => {
      const id = safeId(value, "A valid member id is required.");
      if (seen.has(id)) throw httpError(400, "The same member cannot be selected twice in one period.");
      seen.add(id);
      if (!department.members.some((member) => member.id === id)) {
        throw httpError(400, `Member ${id} is not a registered member of ${department.name_en}.`);
      }
      rows.push({ department_id: department.id, member_id: id, display_order: index + 1 });
    });
  }
  return rows;
}

// What still stops a period from being published. Empty when it is complete.
function missingParts(departments, rows, featuredDepartmentId) {
  const missing = [];
  if (!departments.some((department) => department.id === featuredDepartmentId)) missing.push({ code: "featured_department" });
  for (const department of departments) {
    const selected = rows.filter((row) => row.department_id === department.id && department.members.some((member) => member.id === row.member_id)).length;
    if (selected !== department.slots) {
      missing.push({ code: "department_members", department_id: department.id, name_ar: department.name_ar, name_en: department.name_en, selected, required: department.slots });
    }
  }
  return missing;
}

// The public shape of a period, built from live records (preview) or stored as the snapshot.
function buildView(period, departments, rows) {
  const featured = departments.find((department) => department.id === period.featured_department_id);
  const view = {
    slug: period.slug, label_ar: period.label_ar, label_en: period.label_en,
    period_start: period.period_start, period_end: period.period_end,
    message_ar: period.message_ar, message_en: period.message_en,
    featured_department: featured ? { id: featured.id, icon: featured.icon, name_ar: featured.name_ar, name_en: featured.name_en } : null,
    departments: departments.map((department) => ({
      id: department.id, icon: department.icon, name_ar: department.name_ar, name_en: department.name_en, slots: department.slots,
      members: rows.filter((row) => row.department_id === department.id)
        .sort((a, b) => a.display_order - b.display_order)
        .map((row) => department.members.find((member) => member.id === row.member_id))
        .filter(Boolean)
        .map((member) => ({
          id: member.id, name_ar: member.name_ar, name_en: member.name_en,
          committee_ar: member.is_general ? null : member.committee_ar, committee_en: member.is_general ? null : member.committee_en,
        })),
    })),
  };
  view.member_count = view.departments.reduce((total, department) => total + department.members.length, 0);
  return view;
}

const monthOf = (date) => date.slice(0, 7);

function conflict(error) {
  // 23505: the same months already exist; 23P01: the months overlap another period.
  if (error?.code === "23505" || error?.code === "23P01") return httpError(409, "Another recognition period already covers these months.");
  return error;
}

async function transaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw conflict(error);
  } finally {
    client.release();
  }
}

// The fields a create or update body may carry, validated. Only the keys present are returned.
function readBody(body, departments, { creating }) {
  if (!isObject(body)) throw httpError(400, "Send the recognition period as an object.");
  const allowed = ["start_month", "end_month", "message_ar", "message_en", "featured_department_id", "members"];
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw httpError(400, `Unsupported field: ${unknown}.`);
  const values = {};
  if (creating || body.start_month !== undefined || body.end_month !== undefined) {
    if (body.start_month === undefined) throw httpError(400, "start_month is required.");
    Object.assign(values, planPeriod(body.start_month, body.end_month ?? body.start_month));
  }
  for (const field of ["message_ar", "message_en"]) if (creating || body[field] !== undefined) values[field] = message(body, field);
  if (creating || body.featured_department_id !== undefined) {
    const id = body.featured_department_id ?? null;
    if (id !== null && !departments.some((department) => department.id === safeId(id, "A valid department id is required."))) {
      throw httpError(400, "The Department of the Month must be an existing department.");
    }
    values.featured_department_id = id === null ? null : Number(id);
  }
  const rows = body.members === undefined ? null : checkSelections(departments, body.members);
  return { values, rows };
}

// Everything the dashboard needs for one period: its fields, selections, what is missing, a preview.
async function detail(db, id) {
  const period = await repository.get(db, id);
  if (!period) throw httpError(404, "Recognition period not found.");
  const departments = await repository.structure(db);
  const rows = await repository.selections(db, id);
  const members = Object.fromEntries(departments.map((department) => [department.id,
    rows.filter((row) => row.department_id === department.id).map((row) => row.member_id)]));
  const missing = missingParts(departments, rows, period.featured_department_id);
  // A published period previews what the public sees (its saved copy); a draft previews live records.
  const preview = (period.status === "published" && await repository.snapshot(db, id)) || buildView(period, departments, rows);
  return {
    ...period, start_month: monthOf(period.period_start), end_month: monthOf(period.period_end),
    members, missing, complete: missing.length === 0, preview,
  };
}

async function list(pool) {
  const [periods, departments] = await Promise.all([repository.list(pool), repository.structure(pool)]);
  const required = departments.reduce((total, department) => total + department.slots, 0);
  return periods.map(({ featured_icon, featured_name_ar, featured_name_en, ...period }) => ({
    ...period, required_count: required,
    featured_department: period.featured_department_id
      ? { id: period.featured_department_id, icon: featured_icon, name_ar: featured_name_ar, name_en: featured_name_en } : null,
  }));
}

// Departments, their slot counts and their registered members, for the selection form.
async function options(pool) {
  const departments = await repository.structure(pool);
  return {
    departments: departments.map((department) => ({
      id: department.id, icon: department.icon, name_ar: department.name_ar, name_en: department.name_en, slots: department.slots,
      members: department.members.map((member) => ({
        id: member.id, name_ar: member.name_ar, name_en: member.name_en, role_ar: member.role_ar, role_en: member.role_en,
        committee_ar: member.is_general ? null : member.committee_ar, committee_en: member.is_general ? null : member.committee_en,
      })),
    })),
  };
}

const get = (pool, id) => detail(pool, safeId(id));

async function create(pool, body) {
  return transaction(pool, async (db) => {
    const departments = await repository.structure(db);
    const { values, rows } = readBody(body, departments, { creating: true });
    const id = await repository.insert(db, values);
    if (rows) await repository.replaceSelections(db, id, rows);
    return detail(db, id);
  });
}

async function update(pool, id, body) {
  const periodId = safeId(id);
  return transaction(pool, async (db) => {
    const period = await repository.get(db, periodId, { lock: true });
    if (!period) throw httpError(404, "Recognition period not found.");
    if (period.status !== "draft") throw httpError(409, "Unpublish this period before editing it.");
    const departments = await repository.structure(db);
    const { values, rows } = readBody(body, departments, { creating: false });
    await repository.update(db, periodId, values);
    if (rows) await repository.replaceSelections(db, periodId, rows);
    return detail(db, periodId);
  });
}

async function publish(pool, id) {
  const periodId = safeId(id);
  return transaction(pool, async (db) => {
    const period = await repository.get(db, periodId, { lock: true });
    if (!period) throw httpError(404, "Recognition period not found.");
    if (period.status === "published") throw httpError(409, "This period is already published.");
    const departments = await repository.structure(db);
    const rows = await repository.selections(db, periodId);
    const missing = missingParts(departments, rows, period.featured_department_id);
    // The dashboard reads what is missing from the period itself (see detail()).
    if (missing.length) throw httpError(409, "This period is incomplete and cannot be published yet.");
    await repository.publish(db, periodId, buildView(period, departments, rows));
    return detail(db, periodId);
  });
}

async function unpublish(pool, id) {
  const periodId = safeId(id);
  return transaction(pool, async (db) => {
    const period = await repository.get(db, periodId, { lock: true });
    if (!period) throw httpError(404, "Recognition period not found.");
    if (period.status !== "published") throw httpError(409, "This period is not published.");
    await repository.unpublish(db, periodId);
    return detail(db, periodId);
  });
}

async function remove(pool, id) {
  const periodId = safeId(id);
  return transaction(pool, async (db) => {
    const period = await repository.get(db, periodId, { lock: true });
    if (!period) throw httpError(404, "Recognition period not found.");
    if (period.status !== "draft") throw httpError(409, "Unpublish this period before deleting it.");
    await repository.remove(db, periodId);
  });
}

const publicView = (row) => ({ ...row.snapshot, published_at: row.published_at });
const summary = ({ slug, label_ar, label_en, period_start, period_end, member_count, featured_department }) =>
  ({ slug, label_ar, label_en, period_start, period_end, member_count, featured_department });

// Public: the latest published period in full, and every published period as an archive entry.
async function publicIndex(pool) {
  return publicContentCache(pool).read("recognition", async () => {
    const rows = await repository.published(pool);
    return { current: rows[0] ? publicView(rows[0]) : null, archive: rows.map((row) => summary(row.snapshot)) };
  });
}

// Public: one published period by its address, exactly as it was published.
async function publicPeriod(pool, slug) {
  if (typeof slug !== "string" || !/^[0-9-]{7,20}$/.test(slug)) throw httpError(404, "Content not found.");
  const rows = await publicContentCache(pool).read("recognition:periods", () => repository.published(pool));
  const row = rows.find((item) => item.slug === slug);
  if (!row) throw httpError(404, "Content not found.");
  return publicView(row);
}

module.exports = {
  planPeriod, checkSelections, missingParts, buildView,
  list, options, get, create, update, publish, unpublish, remove, publicIndex, publicPeriod,
};
