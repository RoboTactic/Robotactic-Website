const test = require("node:test");
const assert = require("node:assert/strict");
const { planPeriod, checkSelections, missingParts, buildView } = require("../services/recognitionService");
const { matchAnnouncement, matchDepartment } = require("../services/recognitionMatching");
const { normalizeName, matchName } = require("../utils/arabicNames");
const initial = require("../database/recognitionInitialPeriod");

// A small fictional team: two regular departments and a single-slot one.
const member = (id, name_ar, name_en, committee_ar = "لجنة", extra = {}) => ({ id, name_ar, name_en, role_ar: null, role_en: null, is_lead: false, committee_ar, committee_en: "Committee", is_general: false, ...extra });
const departments = [
  { id: 1, icon: "globe", name_ar: "قسم السفراء", name_en: "Ambassadors Department", slots: 1, members: [member(10, "سارة خالد النجار", "Sara Khalid Alnajjar", "أعضاء القسم", { is_general: true }), member(11, "هدى سعيد العمري", "Huda Saeed Alomari")] },
  { id: 2, icon: "megaphone", name_ar: "قسم التسويق", name_en: "Media & Marketing", slots: 2, members: [member(20, "ريم أحمد الحربي", "Reem Ahmed Alharbi"), member(21, "نورة فهد محمد الشهري", "Noura Fahad Mohammed Alshehri"), member(22, "ليلى حسن القرني", "Layla Hassan Alqarni")] },
  { id: 3, icon: "chip", name_ar: "القسم التقني", name_en: "Technical Department", slots: 2, members: [member(30, "عمر علي الزهراني", "Omar Ali Alzahrani"), member(31, "ماجد سعد العتيبي", "Majed Saad Alotaibi"), member(32, "ماجد سعد العتيبي", "Majed S. Alotaibi")] },
];

test("a period is described by its months: one combined edition, not one per month", () => {
  assert.deepEqual(planPeriod("2026-10", "2026-11"), {
    slug: "2026-10-11", period_start: "2026-10-01", period_end: "2026-11-30",
    label_ar: "أكتوبر – نوفمبر 2026", label_en: "October–November 2026",
  });
  assert.deepEqual(planPeriod("2027-02"), { slug: "2027-02", period_start: "2027-02-01", period_end: "2027-02-28", label_ar: "فبراير 2027", label_en: "February 2027" });
  assert.equal(planPeriod("2028-02").period_end, "2028-02-29", "leap year");
  const crossYear = planPeriod("2026-12", "2027-01");
  assert.deepEqual([crossYear.slug, crossYear.label_ar, crossYear.label_en, crossYear.period_end],
    ["2026-12-2027-01", "ديسمبر 2026 – يناير 2027", "December 2026 – January 2027", "2027-01-31"]);
  for (const [start, end] of [["2026-13"], ["2026-1"], ["October"], [202610], ["2026-11", "2026-10"], ["2026-01", "2027-01"], ["1999-05"]]) {
    assert.throws(() => planPeriod(start, end), { statusCode: 400 }, `${start} ${end}`);
  }
});

test("Arabic names are compared without diacritics, hamza, tatweel or spacing differences", () => {
  assert.equal(normalizeName("  لَيان   أحمد‏ الغامدي "), normalizeName("ليان احمد الغامدي"));
  assert.equal(normalizeName("منى"), normalizeName("مني"));
  assert.equal(normalizeName("مـحـمـد"), normalizeName("محمد"));
  assert.notEqual(normalizeName("ليان محمد"), normalizeName("ليان أحمد"));
  const people = departments[1].members;
  assert.equal(matchName("ريم احمد الحربي", people).status, "exact", "hamza");
  assert.equal(matchName("REEM  ahmed alharbi", people).matches[0].id, 20, "English name, any case");
  const near = matchName("نورة فهد الشهري", people);
  assert.deepEqual([near.status, near.matches.map((m) => m.id)], ["near", [21]], "extra middle name is near, not exact");
  assert.equal(matchName("الشهري نورة فهد", people).status, "none", "different word order is not a match");
  assert.equal(matchName("نورة فهد", people).status, "none", "a missing family name is not a match");
  assert.equal(matchName("ماجد سعد العتيبي", departments[2].members).status, "ambiguous", "two records with the same name");
  assert.equal(matchName("شخص غير موجود", people).status, "none");
  assert.equal(matchName("   ", people).status, "none");
});

test("an announced list is matched to existing members only: nothing is guessed or moved", () => {
  const announced = [
    { name_ar: "التسويق والإعلام", name_en: "Marketing & Media", members: ["ريم أحمد الحربي", "نورة فهد الشهري"] },
    { name_ar: "التقني", name_en: "Technical", members: ["عمر علي الزهراني", "ماجد سعد العتيبي", "ريم أحمد الحربي"] },
    { name_ar: "السفراء", name_en: "Ambassadors", members: ["سارة خالد النجار"] },
    { name_ar: "المالية", name_en: "Finance", members: ["أحد الأعضاء"] },
  ];
  const strict = matchAnnouncement(announced, departments);
  assert.deepEqual(strict.report.map((item) => item.status), ["exact", "near", "exact", "ambiguous", "none", "exact", "department_not_found"]);
  assert.deepEqual(strict.members, { 2: [20], 3: [30], 1: [10] }, "only exact matches are used");
  assert.equal(strict.resolved, 3);
  // The name that belongs to Marketing is reported under Technical, not silently selected there.
  assert.equal(strict.report[4].found_in_other_department[0].id, 20);
  assert.equal(strict.report[4].used, false);
  const confirmed = matchAnnouncement(announced, departments, { acceptNear: true });
  assert.deepEqual(confirmed.members[2], [20, 21], "a near match is used only when explicitly accepted");
  assert.deepEqual(confirmed.members[3], [30], "an ambiguous name is never used");
  // One name a person has checked: only that name is accepted, through the record it was confirmed as.
  const checked = matchAnnouncement(announced, departments, { confirmed: { "نورة فهد الشهري": "نورة فهد محمد الشهري" } });
  assert.deepEqual([checked.report[1].status, checked.report[1].used, checked.members[2]], ["confirmed", true, [20, 21]]);
  assert.deepEqual(checked.members[3], [30], "other names are not affected by a confirmation");
  const stale = matchAnnouncement(announced, departments, { confirmed: { "نورة فهد الشهري": "اسم لم يعد مسجلا" } });
  assert.deepEqual([stale.report[1].status, stale.report[1].used], ["none", false], "a confirmation that no longer matches a record is not used");
});

test("the first period is one October–November edition with 13 names in 7 departments and the approved Department of the Month", () => {
  assert.deepEqual([initial.start_month, initial.end_month], ["2026-10", "2026-11"]);
  assert.equal(planPeriod(initial.start_month, initial.end_month).label_en, "October–November 2026");
  assert.equal(initial.departments.length, 7);
  assert.equal(initial.departments.flatMap((item) => item.members).length, 13);
  assert.deepEqual(initial.departments.filter((item) => item.members.length !== 2).map((item) => [item.name_en, item.members.length]), [["Ambassadors", 1]]);
  assert.equal(new Set(initial.departments.flatMap((item) => item.members)).size, 13, "no name twice");
  // Technical Department, approved for this period; given by label, never by id.
  assert.deepEqual(initial.featured_department, { name_ar: "القسم التقني", name_en: "Technical Department" });
  assert.equal(initial.departments.filter((item) => initial.featured_department.name_ar.includes(item.name_ar)).length, 1, "it is one of the seven departments");
  // The English announcement is the approved wording; the Arabic original is untouched.
  assert.equal(initial.message_en, "Congratulations to the outstanding members of October and November across all departments for their remarkable efforts and continued contributions. We’re proud of you and all that you’ve achieved! 🌟👏\nThank you for your dedication. Wishing you continued success as you reach even greater heights, God willing! 🚀✨");
  assert.equal(initial.message_ar, "نبارك لأعضاء شهري أكتوبر ونوفمبر المتميزين في كل قسم على جهودهم الرائعة وعطائهم المستمر، فخورون بكم وبإنجازاتكم 🌟👏\nشكراً لتفانيكم، ومنها للأعلى دائماً بإذن الله 🚀✨");
  assert.ok(!JSON.stringify(initial).match(/"(id|featured_department_id)"/), "no record ids in the data");
  assert.equal(matchDepartment(initial.featured_department, departments).name_en, "Technical Department");
  // A label is used only when it points at exactly one department.
  assert.equal(matchDepartment({ name_ar: "المالية", name_en: "Finance" }, departments), null, "no such department");
  assert.equal(matchDepartment({ name_ar: "قسم", name_en: "Department" }, departments), null, "a label that could be any department");
  assert.equal(matchDepartment(undefined, departments), null);
  assert.match(initial.message_ar, /^نبارك لأعضاء شهري أكتوبر ونوفمبر/);
  const announcedNames = initial.departments.flatMap((item) => item.members);
  assert.ok(Object.keys(initial.confirmed).every((name) => announcedNames.includes(name)), "confirmations refer to announced names");
});

test("selections follow each department's limit, membership and the no-duplicates rule", () => {
  // Rows come back by department id; members keep the order they were chosen in.
  assert.deepEqual(checkSelections(departments, { 2: [21, 20], 1: [10] }), [
    { department_id: 1, member_id: 10, display_order: 1 },
    { department_id: 2, member_id: 21, display_order: 1 }, { department_id: 2, member_id: 20, display_order: 2 },
  ]);
  assert.deepEqual(checkSelections(departments, {}), [], "an empty draft is allowed");
  const refused = (members, pattern) => assert.throws(() => checkSelections(departments, members), (error) => error.statusCode === 400 && pattern.test(error.message));
  refused({ 2: [20, 21, 22] }, /recognizes 2 members/);
  refused({ 1: [10, 11] }, /recognizes 1 member per/);
  refused({ 2: [20, 20] }, /cannot be selected twice/);
  refused({ 2: [20], 3: [20] }, /cannot be selected twice/);
  refused({ 3: [20] }, /not a registered member of Technical Department/);
  refused({ 2: [999] }, /not a registered member/);
  refused({ 9: [20] }, /department does not exist/);
  refused({ 2: "20" }, /must list its member ids/);
  refused({ 2: ["x"] }, /valid member id/);
  refused([[20]], /by department id/);
  refused(null, /by department id/);
});

test("a period is complete only with every department filled and one Department of the Month", () => {
  const full = checkSelections(departments, { 1: [10], 2: [20, 21], 3: [30, 31] });
  assert.deepEqual(missingParts(departments, full, 2), []);
  assert.deepEqual(missingParts(departments, full, null), [{ code: "featured_department" }]);
  assert.deepEqual(missingParts(departments, full, 99), [{ code: "featured_department" }], "a department that no longer exists does not count");
  const partial = checkSelections(departments, { 2: [20], 3: [30, 31] });
  assert.deepEqual(missingParts(departments, partial, 3).map((item) => [item.code, item.department_id, item.selected, item.required]),
    [["department_members", 1, 0, 1], ["department_members", 2, 1, 2]]);
});

test("the public view lists departments in order with their chosen members and nothing private", () => {
  const period = { slug: "2026-10-11", label_ar: "أكتوبر – نوفمبر 2026", label_en: "October–November 2026", period_start: "2026-10-01", period_end: "2026-11-30", message_ar: "تهنئة", message_en: null, featured_department_id: 3, status: "draft" };
  const view = buildView(period, departments, checkSelections(departments, { 2: [21, 20], 1: [10], 3: [30, 31] }));
  assert.deepEqual(view.featured_department, { id: 3, icon: "chip", name_ar: "القسم التقني", name_en: "Technical Department" });
  assert.deepEqual(view.departments.map((item) => [item.id, item.slots, item.members.map((m) => m.id)]), [[1, 1, [10]], [2, 2, [21, 20]], [3, 2, [30, 31]]]);
  assert.equal(view.member_count, 5);
  assert.deepEqual(Object.keys(view.departments[1].members[0]).sort(), ["committee_ar", "committee_en", "id", "name_ar", "name_en"]);
  assert.equal(view.departments[0].members[0].committee_ar, null, "the general members group is not shown as a committee");
  assert.equal(buildView({ ...period, featured_department_id: null }, departments, []).featured_department, null);
  assert.ok(!JSON.stringify(view).includes("status"));
});
