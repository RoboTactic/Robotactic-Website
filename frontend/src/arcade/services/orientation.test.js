import test from 'node:test';
import assert from 'node:assert/strict';
import { gateShows, getOrientationSnapshot, isPhoneSized, readOrientation } from './orientation.js';

test('phone detection (D13c): touch, short side under 600 px, long side at least 1.5 × the short side', () => {
  for (const [w, h] of [[375, 812], [390, 844], [360, 740], [375, 667], [320, 568], [412, 915]]) {
    assert.equal(isPhoneSized({ coarse: true, screenWidth: w, screenHeight: h }), true, `${w}×${h} portrait`);
    assert.equal(isPhoneSized({ coarse: true, screenWidth: h, screenHeight: w }), true, `${h}×${w} landscape (same device)`);
  }
});

test('never a phone (D13f): tablets, desktops, mouse pointers, foldables open flat, missing data (fail open)', () => {
  assert.equal(isPhoneSized({ coarse: true, screenWidth: 768, screenHeight: 1024 }), false, 'iPad portrait');
  assert.equal(isPhoneSized({ coarse: true, screenWidth: 820, screenHeight: 1180 }), false, 'iPad Air');
  assert.equal(isPhoneSized({ coarse: true, screenWidth: 600, screenHeight: 960 }), false, 'short side 600 is a small tablet');
  assert.equal(isPhoneSized({ coarse: true, screenWidth: 540, screenHeight: 720 }), false, 'aspect 1.33 is tablet-like');
  assert.equal(isPhoneSized({ coarse: false, screenWidth: 375, screenHeight: 812 }), false, 'a desktop window this small (mouse)');
  assert.equal(isPhoneSized({ coarse: false, screenWidth: 1512, screenHeight: 982 }), false, 'laptop');
  assert.equal(isPhoneSized({ coarse: true, screenWidth: 375, screenHeight: 812, segments: 2 }), false, 'dual-screen viewport');
  for (const bad of [{}, { coarse: true }, { coarse: true, screenWidth: 0, screenHeight: 0 }, { coarse: true, screenWidth: NaN, screenHeight: 800 }]) {
    assert.equal(isPhoneSized(bad), false, JSON.stringify(bad));
  }
  assert.deepEqual(readOrientation(null), { phone: false, portrait: false });
  assert.deepEqual(readOrientation({ matchMedia() { throw new Error('blocked'); }, screen: { width: 375, height: 812 } }), { phone: false, portrait: false });
});

test('the gate shows only on a phone held in portrait, unless the player chose to play in portrait (D13a)', () => {
  assert.equal(gateShows({ phone: true, portrait: true, portraitPlay: false }), true);
  assert.equal(gateShows({ phone: true, portrait: false, portraitPlay: false }), false, 'landscape');
  assert.equal(gateShows({ phone: false, portrait: true, portraitPlay: false }), false, 'tablet or desktop in portrait');
  assert.equal(gateShows({ phone: true, portrait: true, portraitPlay: true }), false, 'Play in portrait instead');
  const media = (matches) => (query) => ({ matches: matches[query] ?? false });
  assert.deepEqual(readOrientation({ matchMedia: media({ '(pointer: coarse)': true, '(orientation: portrait)': true }), screen: { width: 390, height: 844 } }),
    { phone: true, portrait: true });
  assert.deepEqual(readOrientation({ matchMedia: media({ '(pointer: coarse)': true }), screen: { width: 844, height: 390 } }),
    { phone: true, portrait: false });
});

test('the snapshot is the same object until something changes (React would warn and re-render otherwise)', () => {
  const first = getOrientationSnapshot();
  assert.equal(getOrientationSnapshot(), first);
  assert.equal(getOrientationSnapshot(), first);
  assert.deepEqual(first, { phone: false, portrait: false, portraitPlay: false });
});
