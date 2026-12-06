/*
  Stars of the Month: the rules the dashboard form applies while choosing, and the shape the
  public page draws. The server enforces the same rules (backend/services/recognitionService.js);
  these keep the form honest before a save and build the live preview.
*/
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

// [Arabic, English] month names, January first, for the period selects.
export const RECOGNITION_MONTHS = MONTHS_AR.map((name, index) => [name, MONTHS_EN[index]]);

// [Arabic, English] label of a period from its first and last month ("YYYY-MM"); null while invalid.
export function periodLabel(startMonth, endMonth = startMonth) {
  const start = MONTH.exec(startMonth || '');
  const end = MONTH.exec(endMonth || startMonth || '');
  if (!start || !end) return null;
  const [startYear, startIndex, endYear, endIndex] = [Number(start[1]), Number(start[2]) - 1, Number(end[1]), Number(end[2]) - 1];
  const span = (endYear * 12 + endIndex) - (startYear * 12 + startIndex);
  if (span < 0 || span > 11) return null;
  if (span === 0) return [`${MONTHS_AR[startIndex]} ${startYear}`, `${MONTHS_EN[startIndex]} ${startYear}`];
  if (startYear === endYear) return [`${MONTHS_AR[startIndex]} – ${MONTHS_AR[endIndex]} ${startYear}`, `${MONTHS_EN[startIndex]}–${MONTHS_EN[endIndex]} ${startYear}`];
  return [`${MONTHS_AR[startIndex]} ${startYear} – ${MONTHS_AR[endIndex]} ${endYear}`, `${MONTHS_EN[startIndex]} ${startYear} – ${MONTHS_EN[endIndex]} ${endYear}`];
}

const chosenIn = (members, department) => members?.[department.id] || [];

// Everyone already chosen in the period, in any department.
export const chosenIds = (members) => new Set(Object.values(members || {}).flat());

/*
  Choose or release one member. A department never goes over its number of places, a member is
  never chosen twice, and only the department's own registered members can be chosen: in those
  cases the selection comes back unchanged.
*/
export function toggleMember(members, department, memberId) {
  const current = chosenIn(members, department);
  if (current.includes(memberId)) {
    // No empty entry is left behind: an untouched form and one put back as it was are the same.
    const next = { ...members, [department.id]: current.filter((id) => id !== memberId) };
    if (!next[department.id].length) delete next[department.id];
    return next;
  }
  if (current.length >= department.slots) return members;
  if (!department.members.some((member) => member.id === memberId)) return members;
  if (chosenIds(members).has(memberId)) return members;
  return { ...members, [department.id]: [...current, memberId] };
}

// What still stops publishing, in display order. Empty when the period is complete.
export function missingParts(departments, members, featuredDepartmentId) {
  const missing = [];
  if (!departments.some((department) => department.id === featuredDepartmentId)) missing.push({ code: 'featured_department' });
  for (const department of departments) {
    const selected = chosenIn(members, department).filter((id) => department.members.some((member) => member.id === id)).length;
    if (selected !== department.slots) missing.push({ code: 'department_members', department_id: department.id, name_ar: department.name_ar, name_en: department.name_en, selected, required: department.slots });
  }
  return missing;
}

// The public shape of a period from what is chosen in the form, for the preview before saving.
export function buildPreview({ start_month, end_month, message_ar, message_en, featured_department_id, members }, departments) {
  const label = periodLabel(start_month, end_month) || ['', ''];
  const featured = departments.find((department) => department.id === featured_department_id);
  const view = {
    label_ar: label[0], label_en: label[1], message_ar: message_ar?.trim() || null, message_en: message_en?.trim() || null,
    featured_department: featured ? { id: featured.id, icon: featured.icon, name_ar: featured.name_ar, name_en: featured.name_en } : null,
    departments: departments.map((department) => ({
      id: department.id, icon: department.icon, name_ar: department.name_ar, name_en: department.name_en, slots: department.slots,
      members: chosenIn(members, department).map((id) => department.members.find((member) => member.id === id)).filter(Boolean)
        .map(({ id, name_ar, name_en, committee_ar, committee_en }) => ({ id, name_ar, name_en, committee_ar, committee_en })),
    })),
  };
  view.member_count = view.departments.reduce((total, department) => total + department.members.length, 0);
  return view;
}

/*
  The departments the page shows, in their own order. Every department is drawn with the same
  card, whatever its number of members: no department or member is given a larger or separate
  presentation. Departments without a chosen member are left out, except in the dashboard preview
  (includeEmpty), which shows the places still to fill.
*/
export function shownDepartments(departments, { includeEmpty = false } = {}) {
  return (departments || []).filter((department) => includeEmpty || department.members.length > 0);
}

// The preview notice of the recognition view ([Arabic, English]): shown between the hero and the
// Department of the Month while a period is not published yet, never on a published period.
export const RECOGNITION_PREVIEW_NOTICE = {
  label: ['وضع المعاينة', 'PREVIEW MODE'],
  title: ['معاينة تكريم الفريق', 'A Preview of Team Recognition'],
  description: ['الأسماء والأقسام المعروضة في هذه الصفحة تجريبية، ولا تمثل تكريمًا فعليًا.', 'Names and department selections shown on this page are illustrative and do not represent actual recognition.'],
};

// «13 عضوًا» / "13 members", with Arabic number agreement.
export function membersLabel(count, language) {
  if (language === 'en') return `${count} ${count === 1 ? 'member' : 'members'}`;
  return count === 1 ? 'عضو واحد' : count === 2 ? 'عضوان' : count <= 10 ? `${count} أعضاء` : `${count} عضوًا`;
}

// «13 عضوًا من 7 أقسام» / "13 members across 7 departments".
export function recognitionCount(memberCount, departmentCount, language) {
  if (language === 'en') return `${membersLabel(memberCount, 'en')} across ${departmentCount} ${departmentCount === 1 ? 'department' : 'departments'}`;
  const departments = departmentCount === 1 ? 'قسم واحد' : departmentCount === 2 ? 'قسمين' : departmentCount <= 10 ? `${departmentCount} أقسام` : `${departmentCount} قسمًا`;
  return `${membersLabel(memberCount, 'ar')} من ${departments}`;
}

/*
  What the Recognition Archive lists. While only one period has ever been published there is no
  archive to show (no empty section, no list of one): the page is that period alone. From the
  second published period on, the archive lists every published period, newest first, and the
  earlier ones can be opened from it. Nothing here invents a period: it only reads what was published.
*/
export const archiveEntries = (archive) => (Array.isArray(archive) && archive.length > 1 ? archive : []);

// A member or department field in the active language, falling back to the other one.
export const recognitionText = (record, field, language) => (language === 'en'
  ? record?.[`${field}_en`] || record?.[`${field}_ar`]
  : record?.[`${field}_ar`] || record?.[`${field}_en`]) || '';
