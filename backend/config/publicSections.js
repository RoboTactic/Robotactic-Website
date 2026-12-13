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
  // The Games section (migration 027): Super Admin only, like each game's own visibility. Works with it: a game is
  // listed only while this is visible AND the game is Public; direct game URLs always work.
  games: 'feature-visibility',
  // Hidden Protocol (migration 028): Super Admin only; independent of Games. It controls the footer Easter egg entry
  // only, together with Hacker Mode's own state (the entry shows while this is visible AND that state is Public).
  hidden_protocol: 'feature-visibility',
});

module.exports = { PUBLIC_SECTIONS };
