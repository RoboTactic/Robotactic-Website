export const publicSections = [
  { key: 'competitions', resource: 'competitions', path: '/competitions', label: ['المسابقات', 'Competitions'] },
  { key: 'workshops', resource: 'workshops', path: '/workshops', label: ['ورش العمل', 'Workshops'] },
  { key: 'projects', resource: 'projects', path: '/projects', label: ['معرض المشاريع', 'Project showcase'] },
  // Games (Super Admin only; Dashboard → Game visibility): the Arcade map's visibility on the website. `path` marks
  // its public entry points (the Games link and any button to /arcade), which show only while this is visible; it
  // never blocks a page: /arcade and every game open by their direct links in every state (the map is marked noindex
  // while this is hidden). The games inside the map follow only their own state (Public / Private Preview / Hidden).
  { key: 'games', resource: 'feature-visibility', path: '/arcade', exact: true, label: ['الألعاب', 'Games'] },
  // Hidden Protocol (Super Admin only), independent of Games: no page of its own; it controls the footer Easter egg
  // entry, which shows while this is visible AND Hacker Mode's own state is Public (applied by the server's list).
  { key: 'hidden_protocol', resource: 'feature-visibility', label: ['البروتوكول المخفي', 'Hidden Protocol'] },
  { key: 'announcements', resource: 'announcements', label: ['الإعلانات', 'Announcements'] },
  { key: 'about', resource: 'about', path: '/about', label: ['من نحن', 'About Us'] },
  { key: 'team', resource: 'team-members', path: '/team', label: ['الفريق', 'Team'] },
  { key: 'timeline', resource: 'site-visibility', path: '/timeline', label: ['الجدول الزمني', 'Timeline'] },
  // The whole Sponsors & Success Partners page (Super Admin only; off until enabled). Separate from
  // each sponsor record's own published/draft state. `switchLabel` gives it an ON/OFF switch in the
  // dashboard, and `note` is shown beside it.
  {
    key: 'sponsors', resource: 'sponsors', path: '/sponsors', label: ['الرعاة وشركاء النجاح', 'Sponsors & Success Partners'],
    switchLabel: ['عرض الرعاة وشركاء النجاح', 'Show Sponsors & Success Partners'],
    note: [
      'يتحكم هذا الخيار في ظهور الصفحة كاملة للزوار وفي قسمها بالصفحة الرئيسية. حالة «منشور / مسودة» خاصة بكل جهة على حدة ولا تتغير هنا.',
      'This controls whether the whole page, and its section on the Home page, is available to visitors. Published / Draft belongs to each record and is not changed here.',
    ],
  },
];

export function isSectionVisible(visibility, section) {
  return visibility?.[section] === true;
}

export function isPublicPathVisible(visibility, path) {
  let pathname = String(path || '/').split(/[?#]/)[0];
  try { pathname = decodeURIComponent(pathname); } catch { /* Keep malformed URLs unavailable to the route table. */ }
  pathname = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const section = publicSections.find(item => item.path && (pathname === item.path || (!item.exact && pathname.startsWith(`${item.path}/`))));
  return !section || isSectionVisible(visibility, section.key);
}

export function canManageVisibility(admin, section) {
  if (!admin) return false;
  if (admin.role_code === 'super_admin') return true;
  return !['about', 'team-members', 'site-visibility', 'sponsors', 'feature-visibility'].includes(section.resource) && admin.permissions?.includes(section.resource) === true;
}
