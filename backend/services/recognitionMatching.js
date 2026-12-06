const { normalizeName, matchName } = require("../utils/arabicNames");

/*
  Match an announced list (department labels with member names) to the existing team structure.
  Used to prepare a draft period from a published announcement without retyping it in the dashboard.
  Nothing is guessed: a department or a name is used only when it matches exactly one record. A name
  that merely resembles one record ("near": extra middle names, different spacing) is reported and
  used only when a person has confirmed it: either that one name (`confirmed`, announced name ->
  registered name, which must then match exactly one member of the department) or, more broadly,
  every near match (`acceptNear`).
*/
const DEPARTMENT_NOISE = new Set(["قسم", "القسم", "department", "dept", "the", "and", "&", "و"]);
const departmentWords = (name) => normalizeName(name).replace(/[&,،]/g, " ").split(" ")
  .map((word) => word.replace(/^و(?=.{3,})/, ""))   // «والإعلام» -> «الإعلام»
  .filter((word) => word && !DEPARTMENT_NOISE.has(word));

// A department label matches a record when one name's words are all contained in the other's,
// in Arabic or in English («التقني» ~ «القسم التقني»; "Marketing & Media" ~ "Media & Marketing").
function departmentMatches(label, department) {
  const contained = (a, b) => a.length > 0 && a.every((word) => b.includes(word));
  return [[label.name_ar, department.name_ar], [label.name_en, department.name_en]].some(([wanted, stored]) => {
    const a = departmentWords(wanted);
    const b = departmentWords(stored);
    return contained(a, b) || contained(b, a);
  });
}

// The one department a label refers to, or null when none or several match (never a guess).
function matchDepartment(label, departments) {
  if (!label) return null;
  const candidates = departments.filter((department) => departmentMatches(label, department));
  return candidates.length === 1 ? candidates[0] : null;
}

function matchAnnouncement(announced, departments, { acceptNear = false, confirmed = {} } = {}) {
  const report = [];
  const members = {};
  for (const label of announced) {
    const candidates = departments.filter((department) => departmentMatches(label, department));
    const department = candidates.length === 1 ? candidates[0] : null;
    for (const name of label.members) {
      const entry = { department_label: label.name_ar, name, department: department ? { id: department.id, name_ar: department.name_ar, name_en: department.name_en } : null };
      if (!department) {
        report.push({ ...entry, status: candidates.length ? "department_ambiguous" : "department_not_found", matches: [] });
        continue;
      }
      const registered = Object.hasOwn(confirmed, name) ? confirmed[name] : null;
      const result = matchName(registered || name, department.members);
      const used = result.status === "exact" || (result.status === "near" && acceptNear);
      const status = registered && result.status === "exact" ? "confirmed" : result.status;
      // A name found only in a different department is reported, never moved.
      const elsewhere = result.status === "none"
        ? departments.filter((other) => other.id !== department.id).flatMap((other) => matchName(name, other.members).matches
          .map((member) => ({ id: member.id, name_ar: member.name_ar, name_en: member.name_en, department_ar: other.name_ar })))
        : [];
      report.push({
        ...entry, status, used,
        matches: result.matches.map((member) => ({ id: member.id, name_ar: member.name_ar, name_en: member.name_en, committee_ar: member.committee_ar })),
        ...(elsewhere.length ? { found_in_other_department: elsewhere } : {}),
      });
      if (used) (members[department.id] ||= []).push(result.matches[0].id);
    }
  }
  return { members, report, resolved: report.filter((item) => item.used).length, total: report.length };
}

module.exports = { matchAnnouncement, matchDepartment, departmentMatches };
