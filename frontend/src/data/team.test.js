import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, committeeCount, committeeHeadcount, committeeSize, isListedCommittee, isPrimaryLeader, isViceRole, leadershipTiers, peopleCount, presentTeam, websiteCommittee } from './team.js';

const pair = (value) => Array.isArray(value) && value.length === 2 && value.every((s) => typeof s === 'string' && s.trim());

// Shape of GET /api/public/team (fictional names).
const tree = [{
  id: 4, icon: 'calendar', name_ar: 'قسم البرامج', name_en: 'Programs Department',
  leaders: [
    { id: 1, role_ar: 'قائد', role_en: 'Program Leader', name_ar: 'أ', name_en: 'A' },
    { id: 2, role_ar: 'قائد', role_en: 'Program Leader', name_ar: 'ب', name_en: 'B' },
  ],
  committees: [
    { id: 10, name_ar: 'لجنة البرمجان', name_en: 'Hackathon', is_general: false, members: [
      { id: 100, name_ar: 'ج', name_en: 'C', role_ar: 'المشرف', role_en: 'Supervisor', is_lead: true },
      { id: 101, name_ar: 'د', name_en: 'D', role_ar: 'نائب المشرف', role_en: 'Vice Supervisor', is_lead: true },
      { id: 102, name_ar: 'هـ', name_en: 'E', role_ar: null, role_en: null, is_lead: false },
    ] },
    { id: 11, name_ar: 'أعضاء القسم', name_en: 'Department Members', is_general: true, members: [
      { id: 103, name_ar: 'و', name_en: '', role_ar: null, role_en: null, is_lead: false },
    ] },
  ],
}, { id: 5, icon: 'retired-icon', name_ar: 'قسم', name_en: 'Dept', leaders: [], committees: [] }];

test('executive leadership: five people in three tiers with the official titles', () => {
  assert.equal(leadershipTiers.flatMap((t) => t.members).length, 5);
  assert.deepEqual(leadershipTiers[0].members.map((m) => m.role), [ROLES.director]);
  assert.deepEqual(leadershipTiers[1].members.map((m) => m.role), [ROLES.coDirector, ROLES.coDirector]);
  assert.deepEqual(leadershipTiers[2].members.map((m) => m.role), [ROLES.generalManager, ROLES.viceGeneralManager]);
  for (const m of leadershipTiers.flatMap((t) => t.members)) { assert.ok(pair(m.name)); assert.ok(pair(m.role)); }
  assert.ok(leadershipTiers.flatMap((t) => t.members).every((m) => !/Alj[ou]hani/.test(m.name[1])), 'الجهني is spelled Aljehani');
});

test('presentTeam turns the API tree into bilingual department cards and committee rows', () => {
  const [programs, empty] = presentTeam(tree);
  assert.equal(programs.key, 'department-4');
  assert.deepEqual(programs.name, ['قسم البرامج', 'Programs Department']);
  assert.deepEqual(programs.leaders.map((l) => l.role), [['قائد', 'Program Leader'], ['قائد', 'Program Leader']]);
  // Two co-leads with the same title are both styled as leaders.
  assert.deepEqual(programs.leaders.map((_l, i) => isPrimaryLeader(programs, i)), [true, true]);
  const [hackathon, general] = programs.committees;
  assert.deepEqual(hackathon.rows.map((r) => [r.lead, r.vice, r.role]), [
    [true, false, ['المشرف', 'Supervisor']], [true, true, ['نائب المشرف', 'Vice Supervisor']], [false, false, null],
  ]);
  assert.equal(general.unassigned, true);
  // A missing translation falls back to the other language instead of rendering blank.
  assert.deepEqual(general.rows[0].name, ['و', 'و']);
  assert.equal(committeeSize(hackathon), 3);
  assert.equal(committeeHeadcount(programs), 4);
  assert.equal(committeeCount(programs), 1);
  assert.equal(empty.icon, 'users');
  assert.deepEqual(empty.committees, []);
});

test('presentTeam tolerates a missing or malformed response', () => {
  for (const value of [null, undefined, {}, 'x']) assert.deepEqual(presentTeam(value), []);
});

test('deputy titles are recognised in either language', () => {
  assert.equal(isViceRole(['نائب القائد', 'Vice-Leader']), true);
  assert.equal(isViceRole(['', 'Vice Supervisor']), true);
  assert.equal(isViceRole(['المشرف', 'Supervisor']), false);
  assert.equal(isViceRole(null), false);
});

test('the public page does not list the Website Committee, and the counts follow what is listed', () => {
  const member = (id) => ({ id, name_ar: `عضو ${id}`, name_en: `Member ${id}`, is_lead: false });
  const technical = [{
    id: 6, icon: 'chip', name_ar: 'القسم التقني', name_en: 'Technical Department', leaders: [],
    committees: [
      { id: 1, name_ar: 'اللجنة الهندسية', name_en: 'Engineering Committee', is_general: false, members: [member(1), member(2)] },
      { id: 2, name_ar: ' لجنة الموقع ', name_en: 'website committee', is_general: false, members: [member(3), member(4), member(5)] },
      { id: 3, name_ar: 'لجنة مواقع الفعاليات', name_en: 'Event Websites', is_general: false, members: [member(6)] },
    ],
  }];
  const [dept] = presentTeam(technical);
  assert.deepEqual(dept.committees.map((c) => c.name[1]), ['Engineering Committee', 'Event Websites']); // a similar name stays
  assert.equal(committeeCount(dept), 2);
  assert.equal(committeeHeadcount(dept), 3);
  assert.equal(isListedCommittee({ name_ar: 'لجنة الموقع', name_en: '' }), false); // either language is enough
  assert.equal(isListedCommittee({ name_ar: '', name_en: 'Website Committee' }), false);
  assert.equal(isListedCommittee({ name_ar: 'لجنة التصميم', name_en: 'Design' }), true);
  assert.equal(technical[0].committees.length, 3); // the API data itself is not changed
});

test('the Website Committee: the General Manager, then two equal co-leads, then one shared members group', () => {
  const { name, manager, leaders, leadersTitle, membersTitle, members } = websiteCommittee;
  assert.deepEqual(name, ['لجنة الموقع', 'Website Committee']);
  // The General Manager keeps that title here (he is not a committee lead) and is the same person as in the leadership tiers.
  assert.deepEqual(manager.role, ['المدير العام', 'General Manager']);
  assert.deepEqual(manager.name, ['نواف حسين الغامدي', 'Nawaf Hussein Alghamdi']);
  assert.equal(leadershipTiers.flatMap((tier) => tier.members).find((m) => m.role === ROLES.generalManager).name[0], manager.name[0]);
  assert.ok(![...leaders.map((l) => l.name[1]), ...members.map((m) => m[1])].includes(manager.name[1]));
  // Co-leads: the same title for both (the Arabic agrees with each person); nobody is a deputy.
  assert.deepEqual(leaders.map((l) => [l.name[1], l.role[1], l.role[0]]), [
    ['Abdullah Alseyrawan', 'Website Committee Lead', 'قائد لجنة الموقع'],
    ['Layan Alharbi', 'Website Committee Lead', 'قائدة لجنة الموقع'],
  ]);
  assert.ok(leaders.every((l) => !isViceRole(l.role)));
  assert.ok(!/نائب|deputy|vice|قسم|department/i.test(JSON.stringify({ name, leaders, leadersTitle, membersTitle, members })));
  assert.deepEqual(members.map((m) => m[1]), ['Saleh Bahakim', 'Motaz Alsayed', 'Shaima Waheeb']);
  assert.ok(pair(membersTitle) && pair(leadersTitle) && [...leaders.flatMap((l) => [l.role, l.name]), ...members].every(pair));
  // Nobody is both a lead and a member, and there is no nesting: a lead has no members of their own.
  assert.equal(new Set([...leaders.map((l) => l.name[1]), ...members.map((m) => m[1])]).size, 5);
  assert.ok(leaders.every((l) => !('members' in l)));
});

test('people counts agree in Arabic and English', () => {
  assert.deepEqual([1, 2, 3, 10, 11].map((n) => peopleCount(n)[0]), ['عضو واحد', 'عضوان', '3 أعضاء', '10 أعضاء', '11 عضوًا']);
  assert.deepEqual([1, 3].map((n) => peopleCount(n)[1]), ['1 person', '3 people']);
});
