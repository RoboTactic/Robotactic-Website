import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCADE_GAMES } from '../../data/games.js';
import {
  BUILDING_RATIO, COMPOSITIONS, HIT_AREAS, MAX_SKY_CROP, NEXT_COMPOSITION, boxesOverlap, buildingBox, cropLimitForHeading,
  hitBox, isShortLandscape, mascotBox, pickComposition, signAnchor, stageSize, viewFor,
} from './worldGeometry.js';

const KINDS = Object.keys(COMPOSITIONS);
const IDS = ARCADE_GAMES.map((game) => game.id);

test('every composition places exactly the three existing games, by their catalogue ids', () => {
  for (const kind of KINDS) assert.deepEqual(Object.keys(COMPOSITIONS[kind].buildings).sort(), [...IDS].sort(), kind);
  assert.deepEqual(Object.keys(HIT_AREAS).sort(), [...IDS].sort());
});

test('screens get the approved composition: landscape wide (a short band under 600 px), upright tablets tall, phones the trail', () => {
  assert.deepEqual(pickComposition(1440, 900), { kind: 'wide', short: false });
  assert.deepEqual(pickComposition(1024, 768), { kind: 'wide', short: false });
  assert.deepEqual(pickComposition(667, 375), { kind: 'wide', short: true });
  assert.deepEqual(pickComposition(568, 320), { kind: 'wide', short: true });
  assert.deepEqual(pickComposition(768, 1024), { kind: 'tall', short: false });
  assert.deepEqual(pickComposition(600, 900), { kind: 'tall', short: false });
  assert.deepEqual(pickComposition(599, 900), { kind: 'trail', short: false });
  assert.deepEqual(pickComposition(375, 812), { kind: 'trail', short: false });
  assert.deepEqual(pickComposition(900, 900), { kind: 'tall', short: false }, 'a square screen is not landscape');
  assert.equal(isShortLandscape(667, 375), true);
  assert.equal(isShortLandscape(375, 568), false);
  assert.equal(isShortLandscape(1440, 900), false);
});

test('tap areas never overlap, stay inside their building, and keep clear of the mascot', () => {
  for (const kind of KINDS) {
    for (const short of kind === 'wide' ? [false, true] : [false]) {
      const mascot = mascotBox(kind, short);
      IDS.forEach((a, i) => {
        const box = hitBox(kind, a); const art = buildingBox(kind, a);
        assert.ok(box.x >= art.x && box.x + box.w <= art.x + art.w, `${kind} ${a} tap area is inside the drawing horizontally`);
        assert.ok(!boxesOverlap(box, mascot), `${kind}${short ? ' short' : ''}: ${a} keeps clear of the mascot`);
        IDS.slice(i + 1).forEach((b) => assert.ok(!boxesOverlap(box, hitBox(kind, b)), `${kind}: ${a} and ${b} tap areas overlap`));
      });
    }
  }
});

test('buildings keep the drawing proportions and stay inside the world', () => {
  for (const kind of KINDS) {
    const c = COMPOSITIONS[kind];
    for (const id of IDS) {
      const b = buildingBox(kind, id);
      assert.equal(b.h, b.w * BUILDING_RATIO);
      assert.ok(b.x >= 0 && b.x + b.w <= c.width && b.y >= 0 && b.y + b.h <= c.height, `${kind} ${id} inside the world`);
    }
    const m = mascotBox(kind);
    assert.ok(m.x >= 0 && m.y >= 0 && m.x + m.w <= c.width && m.y + m.h <= c.height, `${kind}: the mascot is never cropped`);
  }
});

test('the short band keeps every building, its sign line and the mascot whole', () => {
  const view = viewFor('wide', { short: true });
  const mascot = mascotBox('wide', true);
  assert.ok(mascot.y >= view.y && mascot.y + mascot.h <= view.y + view.h, 'mascot inside the band');
  for (const id of IDS) {
    const b = buildingBox('wide', id); const box = hitBox('wide', id);
    assert.ok(box.y >= view.y - 2, `${id} top inside the band`);
    assert.ok(b.y + 300 * (b.w / 400) <= view.y + view.h, `${id} ground line inside the band`);
  }
});

test('signs hang under each door, inside the tap area', () => {
  for (const id of IDS) {
    const a = signAnchor(id);
    assert.ok(a.x > 0.4 && a.x < 0.6, `${id} sign is centred on the door`);
    assert.ok(a.y > 0.9 && a.y <= 1, `${id} sign sits on the ground line`);
  }
});

test('the wide world crops sky (up to 120 units) before it shrinks, and never grows past 1920 px', () => {
  assert.deepEqual(stageSize('wide', { viewportWidth: 1024, available: 639 }), { width: 1024, crop: 0 });
  const desktop = stageSize('wide', { viewportWidth: 1440, available: 759 });
  assert.equal(desktop.width, 1440); assert.equal(desktop.crop, 51);
  const short = stageSize('wide', { viewportWidth: 1440, available: 500 });
  assert.equal(short.crop, MAX_SKY_CROP); assert.ok(Math.abs(short.width - 1440 * 500 / 690) < 0.01);
  assert.equal(stageSize('wide', { viewportWidth: 2560, available: 2000 }).width, 1440 * 1920 / 1440);
});

test('the heading limits the crop: less sky is cropped and the world is sized to the height instead', () => {
  const free = stageSize('wide', { viewportWidth: 1440, available: 759 });
  const limited = stageSize('wide', { viewportWidth: 1440, available: 759, cropLimit: 30 });
  assert.equal(limited.crop, 30);
  assert.ok(limited.width < free.width && Math.abs((810 - 30) * limited.width / 1440 - 759) < 0.01);
  // Robo Factory's tap area starts at y 181.6: a heading reaching 120 units down allows a 61-unit crop.
  assert.equal(cropLimitForHeading({ left: 40, right: 520, bottom: 120 }), 61);
  assert.equal(cropLimitForHeading({ left: 40, right: 520, bottom: 300 }), null);
  assert.equal(cropLimitForHeading({ left: 1100, right: 1400, bottom: 120 }), 120, 'Face Lab sits low enough: only the 120-unit cap applies');
});

test('short landscape screens fit the band to the height; tall fits the screen; the trail fills the width', () => {
  const s = stageSize('wide', { viewportWidth: 667, available: 262, short: true });
  assert.ok(Math.abs(s.width - 1440 * 262 / 584) < 0.01);
  assert.ok(Math.abs(stageSize('tall', { viewportWidth: 768, available: 790 }).width - 800 * 790 / 880) < 0.01);
  assert.equal(stageSize('tall', { viewportWidth: 1024, available: 2000 }).width, 960);
  assert.equal(stageSize('tall', { viewportWidth: 568, available: 100, fallback: true }).width, 568, 'a fallback scrolls instead of shrinking');
  assert.equal(stageSize('trail', { viewportWidth: 375, available: 600 }).width, 375);
  assert.equal(stageSize('trail', { viewportWidth: 590, available: 600 }).width, 590);
});

test('the fallback order always ends in the trail', () => {
  assert.equal(NEXT_COMPOSITION.wide, 'tall');
  assert.equal(NEXT_COMPOSITION.tall, 'trail');
  assert.equal(NEXT_COMPOSITION.trail, null);
});
