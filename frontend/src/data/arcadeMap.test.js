import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCADE_MAP_PATH, ARCADE_MAP_SECTION, arcadeMapChoice, arcadeMapNoIndex, arcadeMapSaveRequest } from './arcadeMap.js';
import { isPublicPathVisible, publicSections } from './publicSections.js';

const all = (value) => Object.fromEntries(publicSections.map((section) => [section.key, value]));

test('the Arcade map card uses the existing Games section setting and endpoint', () => {
  assert.equal(ARCADE_MAP_SECTION, 'games');
  assert.equal(ARCADE_MAP_PATH, '/arcade');
  assert.ok(publicSections.some((section) => section.key === ARCADE_MAP_SECTION && section.path === ARCADE_MAP_PATH));
  assert.deepEqual(arcadeMapSaveRequest('hidden'), { path: '/admin/section-visibility/games', method: 'PATCH', body: { visible: false } });
  assert.deepEqual(arcadeMapSaveRequest('shown'), { path: '/admin/section-visibility/games', method: 'PATCH', body: { visible: true } });
  assert.throws(() => arcadeMapSaveRequest(null));
  assert.throws(() => arcadeMapSaveRequest('public'), 'never a game state');
});

test('the card reads the saved setting: shown, hidden, or not read yet; a missing row counts as hidden', () => {
  assert.equal(arcadeMapChoice(null), null, 'before the setting is read (or after a failed read)');
  assert.equal(arcadeMapChoice(undefined), null);
  assert.equal(arcadeMapChoice({ ...all(true) }), 'shown');
  assert.equal(arcadeMapChoice({ ...all(true), games: false }), 'hidden');
  assert.equal(arcadeMapChoice({ competitions: true }), 'hidden', 'no games row: hidden, as on the server');
  assert.equal(arcadeMapChoice({ ...all(false), games: true }), 'shown', 'only the games row counts');
});

test('noindex: added while the map is hidden or the setting could not be read, never while it loads, removed when shown', () => {
  assert.equal(arcadeMapNoIndex({ loading: true, data: null }), false, 'nothing decided while loading');
  assert.equal(arcadeMapNoIndex({ loading: false, data: { ...all(true), games: false } }), true, 'hidden: noindex');
  assert.equal(arcadeMapNoIndex({ loading: false, data: all(true) }), false, 'shown: no noindex');
  assert.equal(arcadeMapNoIndex({ loading: false, data: null }), true, 'a failed load: noindex (the page still opens)');
  assert.equal(arcadeMapNoIndex({ loading: false, data: { ...all(false), games: true } }), false, 'other sections never matter');
  assert.equal(arcadeMapNoIndex({ loading: false, data: { ...all(true), games: false, hidden_protocol: true } }), true);
});

test('hiding the map hides only its entry points: no game page and no other page depends on it', () => {
  const hidden = { ...all(true), games: false };
  assert.equal(isPublicPathVisible(hidden, '/arcade'), false, 'the Games link and buttons to /arcade');
  for (const path of ['/arcade/robo-factory', '/arcade/robo-pairs/trainee', '/arcade/league', '/arcade/face-lab/legend/league', '/', '/about', '/competitions']) {
    assert.equal(isPublicPathVisible(hidden, path), true, path);
  }
});
