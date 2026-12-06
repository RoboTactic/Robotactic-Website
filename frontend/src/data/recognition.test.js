import test from 'node:test';
import assert from 'node:assert/strict';
import { RECOGNITION_PREVIEW_NOTICE, archiveEntries, buildPreview, chosenIds, membersLabel, missingParts, periodLabel, recognitionCount, recognitionText, shownDepartments, toggleMember } from './recognition.js';

const person = (id, name_ar, name_en, committee_ar = 'لجنة') => ({ id, name_ar, name_en, committee_ar, committee_en: 'Committee', role_ar: null, role_en: null });
const ambassadors = { id: 1, icon: 'globe', name_ar: 'قسم السفراء', name_en: 'Ambassadors Department', slots: 1, members: [person(10, 'سارة', 'Sara', null), person(11, 'هدى', 'Huda', null)] };
const marketing = { id: 2, icon: 'megaphone', name_ar: 'قسم التسويق', name_en: 'Media & Marketing', slots: 2, members: [person(20, 'ريم', 'Reem'), person(21, 'نورة', 'Noura'), person(22, 'ليلى', 'Layla')] };
const technical = { id: 3, icon: 'chip', name_ar: 'القسم التقني', name_en: 'Technical Department', slots: 2, members: [person(30, 'عمر', 'Omar'), person(31, 'ماجد', 'Majed')] };
const departments = [ambassadors, marketing, technical];

test('the period label matches the server: a combined edition is one label', () => {
  assert.deepEqual(periodLabel('2026-10', '2026-11'), ['أكتوبر – نوفمبر 2026', 'October–November 2026']);
  assert.deepEqual(periodLabel('2027-02'), ['فبراير 2027', 'February 2027']);
  assert.deepEqual(periodLabel('2026-12', '2027-01'), ['ديسمبر 2026 – يناير 2027', 'December 2026 – January 2027']);
  for (const [start, end] of [['', ''], ['2026-13', '2026-13'], ['2026-11', '2026-10'], ['2026-01', '2027-01'], [undefined, undefined]]) assert.equal(periodLabel(start, end), null);
});

test('choosing members respects the department limit, membership and no repeats', () => {
  let members = {};
  members = toggleMember(members, marketing, 20);
  members = toggleMember(members, marketing, 21);
  assert.deepEqual(members, { 2: [20, 21] });
  assert.equal(toggleMember(members, marketing, 22), members, 'a third member is refused in a two-member department');
  members = toggleMember(members, ambassadors, 10);
  assert.equal(toggleMember(members, ambassadors, 11), members, 'Ambassadors recognizes exactly one');
  assert.equal(toggleMember(members, technical, 20), members, 'a member of another department is refused');
  assert.equal(toggleMember({ 2: [20] }, { ...technical, members: [...technical.members, person(20, 'ريم', 'Reem')] }, 20)[3], undefined, 'nobody is chosen twice in a period');
  assert.deepEqual(toggleMember(members, marketing, 20), { 2: [21], 1: [10] }, 'choosing again releases the member');
  assert.deepEqual([...chosenIds(members)].sort(), [10, 20, 21]);
  assert.deepEqual(toggleMember(toggleMember({}, ambassadors, 10), ambassadors, 10), {}, 'choosing then releasing leaves the selection as it was');
});

test('a period is complete only with every department filled and a Department of the Month', () => {
  const full = { 1: [10], 2: [20, 21], 3: [30, 31] };
  assert.deepEqual(missingParts(departments, full, 2), []);
  assert.deepEqual(missingParts(departments, full, null), [{ code: 'featured_department' }]);
  assert.deepEqual(missingParts(departments, { 2: [20], 3: [30, 31] }, 3).map((item) => [item.department_id, item.selected, item.required]), [[1, 0, 1], [2, 1, 2]]);
  assert.equal(missingParts(departments, {}, null).length, 4);
});

test('the preview has the public shape and keeps the Department of the Month empty until chosen', () => {
  const form = { start_month: '2026-10', end_month: '2026-11', message_ar: ' تهنئة ', message_en: '', featured_department_id: null, members: { 2: [21, 20], 1: [10] } };
  const view = buildPreview(form, departments);
  assert.deepEqual([view.label_ar, view.label_en, view.message_ar, view.message_en, view.featured_department, view.member_count], ['أكتوبر – نوفمبر 2026', 'October–November 2026', 'تهنئة', null, null, 3]);
  assert.deepEqual(view.departments.map((item) => item.members.map((member) => member.id)), [[10], [21, 20], []]);
  assert.deepEqual(Object.keys(view.departments[1].members[0]).sort(), ['committee_ar', 'committee_en', 'id', 'name_ar', 'name_en']);
  assert.equal(buildPreview({ ...form, featured_department_id: 3 }, departments).featured_department.name_en, 'Technical Department');
});

test('every department is listed the same way, in its own order, whatever its number of members', () => {
  const view = (ids) => buildPreview({ start_month: '2026-10', members: ids }, departments).departments;
  const listed = shownDepartments(view({ 1: [10], 2: [20, 21], 3: [30, 31] }));
  assert.deepEqual(listed.map((item) => item.id), [1, 2, 3]);
  // No layout variant of any kind: a one-member department is the same kind of entry as the others.
  assert.deepEqual(listed.map((item) => Object.keys(item).sort().join()), Array(3).fill('icon,id,members,name_ar,name_en,slots'));
  assert.deepEqual(shownDepartments(view({ 2: [20] })).map((item) => item.id), [2], 'departments with nobody chosen are left out');
  assert.deepEqual(shownDepartments(view({ 2: [20] }), { includeEmpty: true }).map((item) => item.id), [1, 2, 3], 'the preview keeps empty departments');
  assert.deepEqual(shownDepartments(undefined), []);
});

test('the archive appears only from the second published period on', () => {
  const first = { slug: '2026-10-11', label_en: 'October–November 2026' };
  const second = { slug: '2026-12', label_en: 'December 2026' };
  assert.deepEqual(archiveEntries([first]), [], 'a first period stands alone: no archive, not even an empty one');
  assert.deepEqual(archiveEntries([]), []);
  assert.deepEqual(archiveEntries(undefined), []);
  assert.deepEqual(archiveEntries(null), []);
  assert.deepEqual(archiveEntries([second, first]), [second, first], 'with a second period, both are listed, newest first, as published');
  assert.equal(archiveEntries([second, first]).length, 2, 'nothing is added to what was published');
});

test('counts and names read naturally in both languages', () => {
  assert.equal(recognitionCount(13, 7, 'ar'), '13 عضوًا من 7 أقسام');
  assert.equal(recognitionCount(13, 7, 'en'), '13 members across 7 departments');
  assert.equal(recognitionCount(1, 1, 'ar'), 'عضو واحد من قسم واحد');
  assert.equal(recognitionCount(2, 2, 'ar'), 'عضوان من قسمين');
  assert.equal(recognitionCount(1, 1, 'en'), '1 member across 1 department');
  assert.deepEqual([membersLabel(12, 'ar'), membersLabel(3, 'ar'), membersLabel(12, 'en')], ['12 عضوًا', '3 أعضاء', '12 members']);
  assert.equal(recognitionText({ name_ar: 'ريم', name_en: 'Reem' }, 'name', 'en'), 'Reem');
  assert.equal(recognitionText({ name_ar: 'ريم', name_en: null }, 'name', 'en'), 'ريم', 'falls back to the other language');
  assert.equal(recognitionText(null, 'name', 'ar'), '');
});

test('the preview notice carries the approved texts in both languages', () => {
  assert.deepEqual(RECOGNITION_PREVIEW_NOTICE, {
    label: ['وضع المعاينة', 'PREVIEW MODE'],
    title: ['معاينة تكريم الفريق', 'A Preview of Team Recognition'],
    description: ['الأسماء والأقسام المعروضة في هذه الصفحة تجريبية، ولا تمثل تكريمًا فعليًا.', 'Names and department selections shown on this page are illustrative and do not represent actual recognition.'],
  });
});
