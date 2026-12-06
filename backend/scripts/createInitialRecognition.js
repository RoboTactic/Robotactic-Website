// Prepares the first recognition period (October–November 2026) as a DRAFT from the announced names.
//
//   node scripts/createInitialRecognition.js                 dry run: only prints how each name matches
//   node scripts/createInitialRecognition.js --apply         creates the draft with the exact matches
//   node scripts/createInitialRecognition.js --apply --accept-near
//                                                            also uses names that match one record
//                                                            except for extra middle names or spacing
//
// Names a person has already confirmed (recognitionInitialPeriod.js, `confirmed`) are used when the
// registered name they point to matches exactly one member of the department.
// The approved Department of the Month (recognitionInitialPeriod.js, `featured_department`) is set when
// its label matches exactly one department; otherwise it is left empty, to be chosen in the dashboard.
// It never creates a member and never publishes: publishing is done by a Super Admin in the dashboard.
// Names that are not used stay empty in the draft, to be chosen in the dashboard.
const { connectDatabase, pool } = require("../database/pool");
const repository = require("../database/recognitionRepository");
const service = require("../services/recognitionService");
const { matchAnnouncement, matchDepartment } = require("../services/recognitionMatching");
const initial = require("../database/recognitionInitialPeriod");

const NOTES = {
  exact: "exact match",
  confirmed: "confirmed by a person as this record",
  near: "one similar record: needs a person to confirm",
  ambiguous: "several records match: choose in the dashboard",
  none: "no matching member in this department",
  department_not_found: "department not found",
  department_ambiguous: "several departments match",
};

async function main() {
  const apply = process.argv.includes("--apply");
  const acceptNear = process.argv.includes("--accept-near");
  await connectDatabase();
  const departments = await repository.structure(pool);
  const result = matchAnnouncement(initial.departments, departments, { acceptNear, confirmed: initial.confirmed });
  for (const item of result.report) {
    const target = item.matches.map((member) => `#${member.id} ${member.name_ar}`).join(" | ") || "-";
    console.log(`${item.used ? "USE " : "SKIP"} ${item.department_label} / ${item.name}  ->  ${target}  (${NOTES[item.status]})`);
  }
  console.log(`\n${result.resolved} of ${result.total} names will be used.`);
  const featured = matchDepartment(initial.featured_department, departments);
  console.log(featured
    ? `Department of the Month: ${initial.featured_department.name_ar}  ->  #${featured.id} ${featured.name_ar} (approved)`
    : `Department of the Month: ${initial.featured_department?.name_ar || "-"}  ->  no single matching department: it will be left empty`);
  if (!apply) {
    console.log("Dry run: nothing was written. Add --apply to create the draft.");
    return;
  }
  const period = await service.create(pool, {
    start_month: initial.start_month, end_month: initial.end_month,
    message_ar: initial.message_ar, message_en: initial.message_en, members: result.members,
    featured_department_id: featured ? featured.id : null,
  });
  console.log(`Draft created: ${period.label_en} (id ${period.id}). ${period.complete ? "It is complete" : "It is not complete yet"}; it is not published.`);
}

main().catch((error) => {
  console.error(error.statusCode ? error.message : "Could not prepare the recognition period.", error.code || "");
  process.exitCode = 1;
}).finally(() => pool.end().catch(() => {}));
