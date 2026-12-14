import test from 'node:test';
import assert from 'node:assert/strict';
import { publicSections, isPublicPathVisible, isSectionVisible, canManageVisibility } from './publicSections.js';
import { navLinks, registerCta } from './site.js';

test('hiding a section removes navigation and registration targets while preserving Home and dashboard access', () => {
  const flags = Object.fromEntries(publicSections.map(item => [item.key, true]));
  for (const section of publicSections.filter(item => item.path)) {
    const hidden = { ...flags, [section.key]: false };
    const links = navLinks.filter(link => isPublicPathVisible(hidden, link.path));
    assert.ok(!links.some(link => link.path === section.path));
    assert.ok(links.some(link => link.path === '/'));
    assert.equal(isPublicPathVisible(hidden, section.path.toUpperCase() + '/?preview=1'), false);
    // An `exact` section (Games) hides only its own page: pages under it (each game's) stay reachable.
    assert.equal(isPublicPathVisible(hidden, section.path + '/details'), section.exact === true);
    assert.equal(isPublicPathVisible(hidden, '/dashboard/' + section.resource), true);
    assert.equal(isPublicPathVisible(flags, section.path), true);
  }
  assert.equal(isPublicPathVisible({ ...flags, competitions: false }, registerCta.path), false);
  assert.equal(isPublicPathVisible({ workshops: false }, '/work%73hops'), false);
});

test('loading and unavailable settings never expose optional public sections', () => {
  for (const data of [null, undefined, {}, { projects: 'true' }]) {
    assert.equal(isSectionVisible(data, 'projects'), false);
    assert.equal(isPublicPathVisible(data, '/projects'), false);
    assert.equal(isPublicPathVisible(data, '/'), true);
  }
});

test('visibility controls respect the editor permissions and reserve About, Team, Timeline and Sponsors for Super Admin', () => {
  for (const section of publicSections) {
    assert.equal(canManageVisibility({ role_code: 'super_admin' }, section), true);
    assert.equal(canManageVisibility(null, section), false);
    assert.equal(canManageVisibility({ role_code: 'team_member', permissions: [] }, section), false);
  }
  const manager = { role_code: 'workshop_manager', permissions: ['workshops', 'about', 'team-members', 'site-visibility', 'sponsors'] };
  assert.deepEqual(publicSections.filter(section => canManageVisibility(manager, section)).map(item => item.key), ['workshops']);
});

test('the Sponsors page is hidden unless its setting is exactly true, and its Home section follows it', () => {
  const others = Object.fromEntries(publicSections.filter(item => item.key !== 'sponsors').map(item => [item.key, true]));
  // The page has no top-level menu link; Home shows its section while the setting is on.
  const homeSection = flags => isSectionVisible(flags, 'sponsors');
  assert.ok(!navLinks.some(link => link.path === '/sponsors'));
  // Off, missing (a server that has not been migrated yet) or malformed: no page and no link.
  for (const flags of [{ ...others, sponsors: false }, others, { ...others, sponsors: 'true' }, { ...others, sponsors: 1 }, null]) {
    assert.equal(isPublicPathVisible(flags, '/sponsors'), false);
    assert.equal(isPublicPathVisible(flags, '/Sponsors/'), false);
    assert.equal(homeSection(flags), false);
  }
  const on = { ...others, sponsors: true };
  assert.equal(isPublicPathVisible(on, '/sponsors'), true);
  assert.equal(homeSection(on), true);
  // The dashboard's Sponsors manager is not a public path and stays reachable either way.
  assert.equal(isPublicPathVisible({ ...others, sponsors: false }, '/dashboard/sponsors'), true);
  // Turning Sponsors off leaves every other page and link alone.
  const off = { ...others, sponsors: false };
  assert.deepEqual(navLinks.filter(link => isPublicPathVisible(off, link.path)).map(link => link.path), navLinks.map(link => link.path).filter(path => path !== '/sponsors'));
  const section = publicSections.find(item => item.key === 'sponsors');
  assert.ok(section.switchLabel.every(Boolean) && section.note.every(Boolean));
});

// /arcade is "visible" here in the sense of its public entry points (the Games link, buttons to /arcade, and the map's
// noindex while hidden). No route is blocked by it: /arcade and every game open by their direct links in every state.
test('Games controls only the Arcade map entry points (the Games link), never a page: no game page depends on it', () => {
  const games = publicSections.find(section => section.key === 'games');
  assert.deepEqual([games.path, games.exact, games.resource], ['/arcade', true, 'feature-visibility']);
  const hidden = { ...Object.fromEntries(publicSections.map(section => [section.key, true])), games: false };
  assert.equal(isPublicPathVisible(hidden, '/arcade'), false);
  assert.equal(isPublicPathVisible(hidden, '/Arcade/'), false);
  for (const path of ['/arcade/robo-snake', '/arcade/robo-snake/trainee', '/arcade/face-lab/legend/league', '/arcade/league']) {
    assert.equal(isPublicPathVisible(hidden, path), true, path);
  }
  assert.equal(isPublicPathVisible({ ...hidden, games: true }, '/arcade'), true);
  assert.equal(canManageVisibility({ role_code: 'super_admin' }, games), true);
  assert.equal(canManageVisibility({ role_code: 'competition_manager', permissions: ['feature-visibility', 'competitions'] }, games), false, 'Super Admin only');
});

test('Hidden Protocol is its own section, independent of Games, with no page to hide', () => {
  const hp = publicSections.find(section => section.key === 'hidden_protocol');
  assert.deepEqual([hp.path, hp.resource, hp.label], [undefined, 'feature-visibility', ['البروتوكول المخفي', 'Hidden Protocol']]);
  const flags = Object.fromEntries(publicSections.map(section => [section.key, true]));
  const off = { ...flags, hidden_protocol: false };
  for (const path of ['/', '/arcade', '/arcade/robo-snake', '/hidden-protocol', '/about']) assert.equal(isPublicPathVisible(off, path), true, path);
  assert.equal(isPublicPathVisible({ ...off, games: false }, '/arcade'), false, 'Games keeps its own setting');
  assert.equal(isPublicPathVisible({ ...flags, games: false }, '/arcade/robo-snake'), true);
  assert.equal(canManageVisibility({ role_code: 'competition_manager', permissions: ['feature-visibility'] }, hp), false, 'Super Admin only');
  assert.equal(canManageVisibility({ role_code: 'super_admin' }, hp), true);
});
