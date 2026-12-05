import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tracked share links are a dashboard-only tool: the public site must not offer a "copy share link"
// control, while the link builder, its campaign parameters and visit recording stay as they are.
const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const root = join(src, '..', '..');
const files = (directory) => readdirSync(directory).flatMap((name) => {
  const path = join(directory, name);
  return statSync(path).isDirectory() ? files(path) : /\.(jsx?|css)$/.test(name) ? [path] : [];
});
const posix = (path) => relative(src, path).split(sep).join('/');
const sources = files(src).filter((path) => !/\.test\.js$/.test(path)).map((path) => ({ path: posix(path), text: readFileSync(path, 'utf8') }));
const dashboard = (file) => file.path.startsWith('pages/Dashboard/');
const helper = 'services/api/visitorAnalytics.js';

test('no public file builds, copies or offers a tracked share link', () => {
  const publicFiles = sources.filter((file) => !dashboard(file) && file.path !== helper);
  assert.ok(publicFiles.length > 50, 'the scan reaches the public source');
  for (const { path, text } of publicFiles) {
    assert.ok(!text.includes('trackedShareLink'), `${path} uses the tracked link builder`);
    assert.ok(!text.includes('navigator.clipboard'), `${path} copies to the clipboard`);
    assert.ok(!/نسخ رابط المشاركة|Copy share link|footer__share/i.test(text), `${path} still offers a share-link control`);
  }
  const footer = sources.find((file) => file.path === 'components/Footer/Footer.jsx').text;
  assert.ok(!/SharePage|useShareablePage/.test(footer), 'the footer has no share control');
});

test('the dashboard keeps the generator, built on the same link builder', () => {
  const generator = sources.find((file) => file.path === 'pages/Dashboard/TrackedShareLinks.jsx').text;
  assert.match(generator, /import \{ trackedShareLink \} from '\.\.\/\.\.\/services\/api\/visitorAnalytics'/);
  assert.match(generator, /trackedShareLink\(window\.location\.origin, page\)/);
  assert.match(generator, /navigator\.clipboard\.writeText\(url\)/);
  assert.match(sources.find((file) => file.path === 'pages/Dashboard/VisitorAnalytics.jsx').text, /<TrackedShareLinks /);
  // Only the dashboard's Visitor Analytics page mounts it.
  assert.deepEqual(sources.filter((file) => /<TrackedShareLinks /.test(file.text)).map((file) => file.path), ['pages/Dashboard/VisitorAnalytics.jsx']);
});

test('tracking parameters, tracked pages and visit recording are unchanged', () => {
  const definition = JSON.parse(readFileSync(join(root, 'shared', 'visitorAnalytics.json'), 'utf8'));
  assert.deepEqual(definition.campaign, { utm_source: 'robotactic', utm_medium: 'share', utm_campaign: 'public_pages' });
  assert.deepEqual(Object.keys(definition.pages), ['/', '/contact', '/about', '/competitions', '/workshops', '/projects', '/team', '/timeline']);
  const builder = sources.find((file) => file.path === helper).text;
  assert.match(builder, /export function trackedShareLink\(origin, page\)/);
  assert.match(builder, /for \(const \[key, value\] of Object\.entries\(definition\.campaign\)\) url\.searchParams\.set\(key, value\);/);
  assert.match(builder, /export function visitSource\(/);
  assert.match(builder, /export async function recordVisit\(/);
  // The public tracker still records visits (it is not a visitor-facing control).
  assert.match(sources.find((file) => file.path === 'services/api/VisitorTracker.jsx').text, /recordVisit\(page, source/);
  assert.match(sources.find((file) => file.path === 'App.jsx').text, /<VisitorTracker \/>/);
});
