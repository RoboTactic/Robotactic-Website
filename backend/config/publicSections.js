// Each public section is controlled by the same permission as its editor.
// `sponsors` is the whole Sponsors & Success Partners page (Super Admin only, off until enabled);
// it is separate from each sponsor record's own published/draft state.
const PUBLIC_SECTIONS = Object.freeze({
  competitions: 'competitions',
  workshops: 'workshops',
  projects: 'projects',
  announcements: 'announcements',
  about: 'about',
  team: 'team-members',
  timeline: 'site-visibility',
  sponsors: 'sponsors',
});

module.exports = { PUBLIC_SECTIONS };
