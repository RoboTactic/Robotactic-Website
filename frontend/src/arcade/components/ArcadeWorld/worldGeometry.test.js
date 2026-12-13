import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCADE_GAMES } from '../../data/games.js';
import {
  BUILDING_RATIO, COMPOSITIONS, HIT_AREAS, MAX_SKY_CROP, NEXT_COMPOSITION, UPCOMING_SITES, boxesOverlap, buildingBox,
  cropLimitForHeading, hitBox, isShortLandscape, mascotBox, pickComposition, routeOrder, signAnchor, stageSize, viewFor,
} from './worldGeometry.js';

const KINDS = Object.keys(COMPOSITIONS);
const GAME_IDS = ARCADE_GAMES.map((game) => game.id);
const IDS = [...GAME_IDS, ...UPCOMING_SITES]; // every place on the map

test('every composition places exactly six places: the six catalogue games', () => {
  assert.equal(IDS.length, 6);
  assert.deepEqual(GAME_IDS, ['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake'], 'the catalogue');
  assert.deepEqual([...UPCOMING_SITES], [], 'no place is left waiting for its game');
  for (const id of UPCOMING_SITES) assert.ok(!GAME_IDS.includes(id), `${id} is a place on the map, not a game in the catalogue`);
  for (const kind of KINDS) assert.deepEqual(Object.keys(COMPOSITIONS[kind].buildings).sort(), [...IDS].sort(), kind);
  assert.deepEqual(Object.keys(HIT_AREAS).sort(), [...IDS].sort());
});

test('the road reaches the six games, one stretch each, in each composition’s own order', () => {
  // Robo Snake stands on the back row of the wide map, between Face Lab and Circuit Rush; elsewhere it is the last stop.
  assert.deepEqual(routeOrder('wide'), ['robo-factory', 'robo-pairs', 'face-lab', 'robo-snake', 'circuit-rush', 'robo-recall']);
  assert.deepEqual(routeOrder('tall'), IDS);
  assert.deepEqual(routeOrder('trail'), IDS);
  for (const kind of KINDS) {
    assert.deepEqual([...routeOrder(kind)].sort(), [...IDS].sort(), `${kind}: every place once`);
    const { segments, widths } = COMPOSITIONS[kind].route;
    assert.equal(segments.length, IDS.length, kind); assert.equal(widths.length, IDS.length, kind);
    // each stretch starts where the one before it ends, so the road is one line
    segments.slice(1).forEach((d, i) => assert.equal(d.match(/^M(\S+ \S+)/)[1], segments[i].match(/(\S+ \S+)$/)[1], `${kind} stretch ${i + 2}`));
  }
});

test('screens get the approved composition: landscape wide (marked short under 600 px), upright tablets tall, phones the trail', () => {
  assert.deepEqual(pickComposition(1440, 900), { kind: 'wide', short: false });
  assert.deepEqual(pickComposition(1024, 768), { kind: 'wide', short: false });
  assert.deepEqual(pickComposition(667, 375), { kind: 'wide', short: true }); // keeps the screen's width; the page scrolls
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
    const mascot = mascotBox(kind);
    IDS.forEach((a, i) => {
      const box = hitBox(kind, a); const art = buildingBox(kind, a);
      assert.ok(box.x >= art.x && box.x + box.w <= art.x + art.w, `${kind} ${a} tap area is inside the drawing horizontally`);
      assert.ok(!boxesOverlap(box, mascot), `${kind}: ${a} keeps clear of the mascot`);
      IDS.slice(i + 1).forEach((b) => assert.ok(!boxesOverlap(box, hitBox(kind, b)), `${kind}: ${a} and ${b} tap areas overlap`));
    });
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

test('every place keeps room under its door for its sign, clear of the place in front of it', () => {
  // A sign is about 60 layout units tall at the smallest scale a composition is drawn at.
  for (const kind of KINDS) {
    for (const a of IDS) {
      const box = hitBox(kind, a); const sign = { x: box.x, y: box.y + box.h, w: box.w, h: 60 };
      for (const b of IDS) if (b !== a) assert.ok(!boxesOverlap(sign, hitBox(kind, b)), `${kind}: the sign under ${a} would cover ${b}`);
    }
  }
});

test('signs hang under each door, inside the tap area', () => {
  for (const id of IDS) {
    const a = signAnchor(id);
    assert.ok(a.x > 0.4 && a.x < 0.6, `${id} sign is centred on the door`);
    assert.ok(a.y > 0.9 && a.y <= 1, `${id} sign sits on the ground line`);
  }
});

test('the wide world always spans the page width at its own proportions, cropping sky to fit more of it', () => {
  assert.deepEqual(stageSize('wide', { viewportWidth: 1024, available: 700 }), { width: 1024, crop: 0 });
  const desktop = stageSize('wide', { viewportWidth: 1440, available: 824 });
  assert.equal(desktop.width, 1440, 'no side margins'); assert.equal(desktop.crop, 96);
  const laptop = stageSize('wide', { viewportWidth: 1280, available: 600 });
  assert.equal(laptop.width, 1280, 'a short window scrolls instead of boxing the world'); assert.equal(laptop.crop, MAX_SKY_CROP);
  assert.equal(stageSize('wide', { viewportWidth: 2560, available: 1300 }).width, 2560);
  assert.equal(stageSize('wide', { viewportWidth: 3840, available: 2000 }).width, 2560, 'never past the land picture');
});

test('the heading limits the crop, never the width', () => {
  const limited = stageSize('wide', { viewportWidth: 1440, available: 824, cropLimit: 30 });
  assert.deepEqual(limited, { width: 1440, crop: 30 });
  // Robo Recall's tap area starts at y 200.5: a heading reaching 120 units down over it allows an 80-unit crop.
  assert.equal(cropLimitForHeading({ left: 40, right: 520, bottom: 120 }), 80);
  assert.equal(cropLimitForHeading({ left: 40, right: 520, bottom: 300 }), null);
  assert.equal(cropLimitForHeading({ left: 330, right: 580, bottom: 120 }), 120, 'nothing stands under the heading: only the 120-unit cap applies');
  // Robo Snake's tap area starts at y 169.8: a heading over it reaching 120 units down allows a 49-unit crop.
  assert.equal(cropLimitForHeading({ left: 880, right: 1060, bottom: 120 }), 49);
});

test('every composition keeps the page width and the page scrolls', () => {
  assert.deepEqual(stageSize('wide', { viewportWidth: 667, available: 262, short: true }), { width: 667, crop: 0 });
  assert.deepEqual(viewFor('wide', { crop: 0 }), { y: 0, h: 920 });
  assert.equal(stageSize('tall', { viewportWidth: 768, available: 790 }).width, 768);
  assert.equal(stageSize('tall', { viewportWidth: 1024, available: 2000 }).width, 960);
  assert.equal(stageSize('trail', { viewportWidth: 375, available: 600 }).width, 375);
  assert.equal(stageSize('trail', { viewportWidth: 590, available: 600 }).width, 590);
});

test('places stay large enough to read and tap on the smallest screens', () => {
  for (const [kind, width] of [['trail', 320], ['tall', 600], ['wide', 568]]) {
    const scale = stageSize(kind, { viewportWidth: width, available: 200, short: true }).width / COMPOSITIONS[kind].width;
    for (const id of IDS) {
      const box = hitBox(kind, id);
      assert.ok(box.w * scale >= 60 && box.h * scale >= 60, `${kind} at ${width} px: ${id} is ${Math.round(box.w * scale)} × ${Math.round(box.h * scale)} px`);
    }
  }
});

test('the fallback order always ends in the trail', () => {
  assert.equal(NEXT_COMPOSITION.wide, 'tall');
  assert.equal(NEXT_COMPOSITION.tall, 'trail');
  assert.equal(NEXT_COMPOSITION.trail, null);
});
