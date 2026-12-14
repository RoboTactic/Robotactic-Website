import { isPublicPathVisible } from './publicSections.js';

/*
  The Arcade map's visibility on the website (product owner, 14 December 2026): the existing Games section setting
  (`games` in public_section_visibility, migration 027). It controls only the website's entry points to /arcade and
  the map's noindex; the map itself always opens by its direct link. These small decisions are shared by the map
  (ArcadeApp.jsx) and the Dashboard card (FeatureVisibility.jsx), and tested in arcadeMap.test.js.
*/
export const ARCADE_MAP_SECTION = 'games';
export const ARCADE_MAP_PATH = '/arcade';

// Ask search engines not to index the map while it is hidden from the website. Not while the setting is still
// loading; a failed load counts as hidden (no data), so the map is never advertised by mistake. Discovery only:
// the page always renders.
export function arcadeMapNoIndex({ loading, data }) {
  return !loading && !isPublicPathVisible(data, ARCADE_MAP_PATH);
}

// The Dashboard card's choice for the saved setting: 'shown', 'hidden', or null before it is read. A missing row
// counts as hidden, as on the server ("missing configuration never exposes an unpublished section").
export function arcadeMapChoice(sections) {
  if (!sections || typeof sections !== 'object') return null;
  return sections[ARCADE_MAP_SECTION] === true ? 'shown' : 'hidden';
}

// The existing endpoint and body the card saves with (the server checks sign-in, Super Admin scope and the site
// origin, and writes the audit row).
export function arcadeMapSaveRequest(choice) {
  if (choice !== 'shown' && choice !== 'hidden') throw new Error('Choose shown or hidden.');
  return { path: `/admin/section-visibility/${ARCADE_MAP_SECTION}`, method: 'PATCH', body: { visible: choice === 'shown' } };
}
