import test from 'node:test';
import assert from 'node:assert/strict';
import { navLinks } from './site.js';
import { publicSections, isPublicPathVisible } from './publicSections.js';

test('Stars of the Month is in the main navigation, right after Competitions, and opens the recognition page', () => {
  const paths = navLinks.map((link) => link.path);
  const at = paths.indexOf('/recognition');
  assert.deepEqual(navLinks[at], { label: 'نجوم الشهر', path: '/recognition', labelEn: 'Stars of the Month' });
  assert.deepEqual([paths[at - 1], paths[at + 1]], ['/competitions', '/workshops']);
  assert.equal(paths.filter((path) => path === '/recognition').length, 1, 'one link, one page');
  assert.equal(new Set(paths).size, paths.length, 'no path twice');
  assert.deepEqual(paths, ['/', '/competitions', '/recognition', '/workshops', '/projects', '/sponsors', '/team', '/timeline', '/about'], 'the rest of the order is unchanged');
});

test('the Stars of the Month link does not depend on any section switch', () => {
  const allOn = Object.fromEntries(publicSections.map((item) => [item.key, true]));
  const allOff = Object.fromEntries(publicSections.map((item) => [item.key, false]));
  for (const flags of [allOn, allOff, {}, null]) {
    assert.equal(isPublicPathVisible(flags, '/recognition'), true);
    assert.equal(isPublicPathVisible(flags, '/recognition/2026-10-11'), true, 'archived periods too');
  }
});
