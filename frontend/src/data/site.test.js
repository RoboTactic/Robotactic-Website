import test from 'node:test';
import assert from 'node:assert/strict';
import { linkCovers, navLinks, secondaryPages } from './site.js';
import { publicSections, isPublicPathVisible } from './publicSections.js';

test('the main navigation is the approved links, in order, in both languages, with Games after Competitions', () => {
  assert.deepEqual(navLinks.map((link) => [link.path, link.label, link.labelEn]), [
    ['/', 'الرئيسية', 'Home'], ['/about', 'من نحن', 'About Us'], ['/competitions', 'المسابقات', 'Competitions'],
    ['/arcade', 'الألعاب', 'Games'], ['/workshops', 'الورش', 'Workshops'], ['/projects', 'معرض المشاريع', 'Project Showcase'], ['/team', 'الفريق', 'Team'],
  ]);
});

test('Timeline and Sponsors are not top-level links but stay known pages', () => {
  const top = navLinks.map((link) => link.path);
  const secondary = secondaryPages.map((link) => link.path);
  assert.deepEqual([...secondary].sort(), ['/sponsors', '/timeline']);
  assert.ok(secondary.every((path) => !top.includes(path)), 'none of them is a top-level link');
  assert.equal(new Set([...top, ...secondary]).size, top.length + secondary.length, 'no path twice');
  assert.ok(secondaryPages.every((link) => link.label && link.labelEn));
});

test('Stars of the Month is not a top-level link: it sits under Team, which stays lit on its pages', () => {
  assert.ok(!navLinks.some((link) => link.path.startsWith('/recognition')), 'no top-level recognition link');
  const team = navLinks.find((link) => link.path === '/team');
  for (const pathname of ['/recognition', '/recognition/', '/Recognition', '/recognition/2026-10-11']) assert.equal(linkCovers(team, pathname), true, pathname);
  for (const pathname of ['/', '/team', '/recognitions', '/competitions', '/dashboard/recognition', '', undefined]) assert.equal(linkCovers(team, pathname), false, String(pathname));
  for (const link of navLinks.filter((item) => item !== team)) assert.equal(linkCovers(link, '/recognition'), false, `${link.path} does not cover it`);
});

test('the recognition page does not depend on any section switch', () => {
  const allOn = Object.fromEntries(publicSections.map((item) => [item.key, true]));
  const allOff = Object.fromEntries(publicSections.map((item) => [item.key, false]));
  for (const flags of [allOn, allOff, {}, null]) {
    assert.equal(isPublicPathVisible(flags, '/recognition'), true);
    assert.equal(isPublicPathVisible(flags, '/recognition/2026-10-11'), true, 'archived periods too');
  }
});
