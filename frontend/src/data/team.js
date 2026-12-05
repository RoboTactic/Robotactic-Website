/* RoboTactic organizing structure.
   Executive leadership and the Website Committee are fixed here. The other departments, their
   leaders, committees and committee members are managed from the dashboard («الفريق») and arrive
   from GET /api/public/team; presentTeam() turns that response into the shape the Team page renders.
   Every text is an [Arabic, English] pair (resolved with useLanguage().t). No photos, bios or contact
   details by design. */
import { ICONS } from '../components/Icon/icons.js';

export const ROLES = {
  director: ['الرئيس', 'Director'],
  coDirector: ['نائب الرئيس', 'Co-Director'],
  generalManager: ['المدير العام', 'General Manager'],
  viceGeneralManager: ['نائب المدير العام', 'Vice General Manager'],
};

/* Executive leadership, top tier first. */
export const leadershipTiers = [
  { key: 'director', members: [{ role: ROLES.director, name: ['راشد آل حوته', 'Rashed Al Hota'] }] },
  {
    key: 'co-directors',
    members: [
      { role: ROLES.coDirector, name: ['سديم الجهني', 'Sadeem Aljehani'] },
      { role: ROLES.coDirector, name: ['سارة الزهراني', 'Sarah Alzahrani'] },
    ],
  },
  {
    key: 'management',
    members: [
      { role: ROLES.generalManager, name: ['نواف حسين الغامدي', 'Nawaf Alghamdi'] },
      { role: ROLES.viceGeneralManager, name: ['أسعد صدقه', 'Assad Sdaqh'] },
    ],
  },
];

/* Website Committee: drawn on its own in the chart (it is not one of the department nodes fed by
   the leadership trunk), with its full line shown inside the block: the General Manager on top
   (identified by that title, he is not a committee lead), then the two committee leads, then the
   members. The two leads are co-leads at exactly the same level: same title (the Arabic agrees with
   each person), neither is a deputy, and the members report to both as one shared group. */
export const websiteCommittee = {
  name: ['لجنة الموقع', 'Website Committee'],
  about: ['تنفيذ وتطوير الموقع', 'Website Design & Development'],
  manager: { role: ROLES.generalManager, name: ['نواف حسين الغامدي', 'Nawaf Hussein Alghamdi'] },
  leaders: [
    { role: ['قائد لجنة الموقع', 'Website Committee Lead'], name: ['عبد الله السيروان', 'Abdullah Alseyrawan'] },
    { role: ['قائدة لجنة الموقع', 'Website Committee Lead'], name: ['ليان الحربي', 'Layan Alharbi'] },
  ],
  leadersTitle: ['قائدا لجنة الموقع', 'Website Committee co-leads'],
  membersTitle: ['أعضاء اللجنة', 'Committee Members'],
  members: [['صالح باحكيم', 'Saleh Bahakim'], ['معتز السيد', 'Motaz Alsayed'], ['شيماء وهيب', 'Shaima Waheeb']],
};

/* «3 أعضاء» / "3 people", with Arabic number agreement: 2 → عضوان, 3–10 → أعضاء, otherwise عضوًا. */
export const peopleCount = (n) => [
  n === 1 ? 'عضو واحد' : n === 2 ? 'عضوان' : n <= 10 ? `${n} أعضاء` : `${n} عضوًا`,
  `${n} ${n === 1 ? 'person' : 'people'}`,
];

const pairOf = (record, key) => [record?.[`${key}_ar`] || record?.[`${key}_en`] || '', record?.[`${key}_en`] || record?.[`${key}_ar`] || ''];
/* A deputy title («نائب …», "Vice …") gets the quieter highlight in the members dialog. */
export const isViceRole = (role) => /^نائب/.test(role?.[0] ?? '') || /^vice\b/i.test(role?.[1] ?? '');

/* Committees the public Team page does not list among a department's committees. The Website
   Committee has its own block (websiteCommittee, above), so the copy of it stored under the Technical
   Department is left out and nobody is listed twice. Matched by name (Arabic or English), because a committee has no stable key across databases.
   The committee and its members stay in the database, and the dashboard («الفريق») still shows and
   manages them; the page's committee and member counts follow what is listed. If the committee is
   renamed in the dashboard it is listed again; to bring it back on purpose, remove its entry here. */
const UNLISTED_COMMITTEES = [['لجنة الموقع', 'Website Committee']];
const sameName = (a, b) => String(a ?? '').trim().toLocaleLowerCase() === b.toLocaleLowerCase();
export const isListedCommittee = (committee) => !UNLISTED_COMMITTEES.some(([ar, en]) => sameName(committee?.name_ar, ar) || sameName(committee?.name_en, en));

/* API tree → view model. Unknown icons fall back to the generic team icon. */
export function presentTeam(tree) {
  return (Array.isArray(tree) ? tree : []).map((d) => ({
    key: `department-${d.id}`,
    icon: ICONS[d.icon] ? d.icon : 'users',
    name: pairOf(d, 'name'),
    leaders: (d.leaders ?? []).map((l) => ({ key: `leader-${l.id}`, role: pairOf(l, 'role'), name: pairOf(l, 'name') })),
    committees: (d.committees ?? []).filter(isListedCommittee).map((c) => ({
      key: `committee-${c.id}`,
      name: pairOf(c, 'name'),
      unassigned: Boolean(c.is_general),
      rows: (c.members ?? []).map((m) => {
        const role = m.is_lead ? pairOf(m, 'role') : null;
        return { key: `member-${m.id}`, name: pairOf(m, 'name'), role, lead: Boolean(m.is_lead), vice: Boolean(m.is_lead) && isViceRole(role) };
      }),
    })),
  }));
}

export const committeeSize = (c) => c.rows.length;
export const committeeHeadcount = (dept) => dept.committees.reduce((n, c) => n + committeeSize(c), 0);
/* Real committees only: the department's general members group is not counted. */
export const committeeCount = (dept) => dept.committees.filter((c) => !c.unassigned).length;
/* Leader styling for the first leader and for any co-lead with the same title (e.g. two Program Leaders). */
export const isPrimaryLeader = (dept, index) => index === 0 || dept.leaders[index].role[1] === dept.leaders[0]?.role[1];
