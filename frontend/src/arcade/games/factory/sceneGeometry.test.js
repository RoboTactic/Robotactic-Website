import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../services/rng.js';
import { FACTORY_STATIONS, createFactoryGame, factoryReducer, robotAt, robotsOnBelt } from './rules.js';
import { SHORT_SCREEN_HEIGHT, dockSlot, isShortScreen, layoutFor, robotIdentity, sceneLayout } from './sceneGeometry.js';
import { SPEECH_MS, reactionFor, speaksOn } from './mascotSpeech.js';

const LAYOUTS = ['wave', 'u'];
const each = (fn) => { for (const kind of LAYOUTS) for (const rtl of [false, true]) fn(sceneLayout(kind, { rtl }), `${kind}${rtl ? ' (Arabic)' : ''}`); };
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('layout: the U on portrait phones (under 600 px wide), the wave everywhere else', () => {
  assert.equal(layoutFor(320), 'u');
  assert.equal(layoutFor(599), 'u');
  assert.equal(layoutFor(600), 'wave');
  assert.equal(layoutFor(1200), 'wave');
});

test('a screen held in landscape always gets the wave, however narrow (568 × 320); portrait phones keep the U', () => {
  assert.equal(layoutFor(568, { landscape: true }), 'wave');
  assert.equal(layoutFor(320, { landscape: true }), 'wave');
  assert.equal(layoutFor(568, { landscape: false }), 'u');
  assert.equal(layoutFor(320), 'u');
});

test('Slim bars below 600 px of screen height; the approved layout from 600 px up', () => {
  assert.equal(SHORT_SCREEN_HEIGHT, 600);
  for (const height of [320, 375, 390, 568, 599]) assert.equal(isShortScreen(height), true, `${height} px`);
  for (const height of [600, 664, 667, 745, 844, 900]) assert.equal(isShortScreen(height), false, `${height} px`);
});

test('taller screens: the whole scene is in view and nothing moves (the approved layout)', () => {
  each((layout, name) => {
    assert.deepEqual(layout.view, { x: 0, y: 0, width: layout.width, height: layout.height }, name);
    assert.equal(layout.short, false, name);
  });
  assert.equal(sceneLayout('wave').art.y, 530);
  assert.equal(sceneLayout('u').art.y, 456 + 64);
});

test('short screens: the cropped view still holds every robot, tag, sign, ring, preview, the hatch, the gate, the mascot and the art label', () => {
  for (const kind of LAYOUTS) for (const rtl of [false, true]) {
    const layout = sceneLayout(kind, { rtl, short: true }), name = `${kind}${rtl ? ' (Arabic)' : ''}`;
    const { view } = layout, top = view.y, bottom = view.y + view.height;
    assert.ok(view.height < layout.height && view.width === layout.width, `${name}: a smaller view, the full width`);
    const within = (y0, y1, what) => assert.ok(y0 >= top && y1 <= bottom, `${name}: ${what} (${y0.toFixed(1)}–${y1.toFixed(1)} in ${top}–${bottom})`);
    layout.nodes.forEach(([, y], i) => {
      const sign = layout.signBox(i), tag = layout.tagBox(i);
      within(sign.y, sign.y + sign.height, `sign ${i + 1}`);
      within(y - layout.arch.height - layout.arch.ring - layout.arch.ringStroke / 2, y, `time ring ${i + 1}`);
      within(y + layout.robot.base - layout.robot.height, y + layout.robot.base, `robot at station ${i + 1}`);
      within(tag.y, tag.y + tag.height, `order tag ${i + 1}`);
    });
    const { next, hatch, gate, mascot, bubble, art } = layout;
    if (next.kind === 'cards') within(next.y - next.gap, next.y + next.height, 'both preview cards');
    else within(next.label[1] - 13, next.y + next.gap + next.cell * 1.6, 'next-up label and tags');
    within(hatch.y, hatch.y + hatch.height, 'hatch');
    within(gate.base - gate.height, gate.base, 'gate');
    within(mascot.y, mascot.y + mascot.width * 864 / 636, 'mascot');
    within(bubble.y, bubble.y + bubble.height, 'speech bubble');
    within(art.y, art.y + 24, 'art label');
    const full = sceneLayout(kind, { rtl });
    assert.deepEqual(layout.nodes, full.nodes, `${name}: the path and stations themselves don't move`);
    assert.equal(layout.d, full.d, `${name}: same path`);
  }
});

test('one continuous path: it passes every station in order, from the hatch to the gate', () => {
  each((layout, name) => {
    for (const [x, y] of layout.nodes) {
      const nearest = Math.min(...layout.samples.map((p) => Math.hypot(p.x - x, p.y - y)));
      assert.ok(nearest < 0.75, `${name}: station on the path (${nearest.toFixed(2)})`);
    }
    for (let i = 1; i < layout.nodeLengths.length; i += 1) assert.ok(layout.nodeLengths[i] > layout.nodeLengths[i - 1] + 50, `${name}: stations in order along the path`);
    assert.ok(layout.nodeLengths[0] > 40 && layout.length - layout.nodeLengths[3] > 40, `${name}: the path starts before station 1 and goes on past station 4 to the gate`);
    const start = layout.pointAt(0), end = layout.pointAt(layout.length);
    const hatch = [layout.hatch.x + layout.hatch.width / 2, layout.hatch.y + layout.hatch.height / 2];
    const gate = [layout.gate.x + layout.gate.width / 2, layout.gate.base - layout.gate.height / 2];
    const distance = (p, [x, y]) => Math.hypot(p.x - x, p.y - y);
    assert.ok(distance(start, hatch) < distance(start, gate), `${name}: the path starts at the hatch`);
    assert.ok(distance(end, gate) < distance(end, hatch), `${name}: the path ends at the gate`);
  });
});

test('Arabic mirrors the scene: every station and the path run right to left', () => {
  for (const kind of LAYOUTS) {
    const ltr = sceneLayout(kind), rtl = sceneLayout(kind, { rtl: true });
    ltr.nodes.forEach(([x, y], i) => assert.deepEqual(rtl.nodes[i], [ltr.width - x, y]));
    assert.ok(Math.abs(rtl.length - ltr.length) < 1);
    assert.equal(rtl.hatch.x, ltr.width - ltr.hatch.x - ltr.hatch.width);
  }
  const wave = sceneLayout('wave', { rtl: true });
  assert.ok(wave.nodes[0][0] > wave.nodes[3][0], 'station 1 is on the right');
});

test('a robot glides along the path: its route starts and ends exactly at the stations', () => {
  each((layout, name) => {
    for (let i = 0; i < 3; i += 1) {
      const route = layout.route(layout.nodeLengths[i], layout.nodeLengths[i + 1]);
      assert.ok(Math.hypot(route[0].x - layout.nodes[i][0], route[0].y - layout.nodes[i][1]) < 0.75, name);
      assert.ok(Math.hypot(route.at(-1).x - layout.nodes[i + 1][0], route.at(-1).y - layout.nodes[i + 1][1]) < 0.75, name);
    }
  });
});

test('each robot fits inside its station arch, under the sign', () => {
  each((layout, name) => {
    const { arch, robot } = layout;
    const robotWidth = robot.height * 200 / 252;
    assert.ok(robotWidth < arch.width - arch.stroke, `${name}: robot narrower than the arch opening`);
    for (const [, y] of layout.nodes) {
      const robotTop = y + robot.base - robot.height, archTop = y - arch.height;
      assert.ok(robotTop > archTop + arch.sign[1] / 2, `${name}: the robot's head stays under the sign`);
    }
  });
});

test('order tags never overlap: not each other (robots two stations apart), signs, the next lane or the edge', () => {
  each((layout, name) => {
    for (let i = 0; i < 4; i += 1) {
      const tag = layout.tagBox(i);
      assert.ok(tag.x >= 0 && tag.x + tag.width <= layout.width && tag.y + tag.height <= layout.height, `${name}: tag ${i + 1} inside the scene`);
      for (let j = 0; j < 4; j += 1) assert.ok(!overlaps(tag, layout.signBox(j)), `${name}: tag ${i + 1} clear of sign ${j + 1}`);
      if (i + 2 < 4) assert.ok(!overlaps(tag, layout.tagBox(i + 2)), `${name}: tags ${i + 1} and ${i + 3} (Expert's two robots) apart`);
    }
  });
});

test('upcoming orders stay clear of the first arch; the mascot sits on the gate', () => {
  each((layout, name) => {
    const arch0 = layout.nodes[0][0], halfOpening = layout.arch.width / 2 + layout.arch.stroke / 2;
    const archEdge = layout.rtl ? arch0 + halfOpening : arch0 - halfOpening;
    if (layout.next.kind === 'cards') {
      const right = layout.next.x + layout.next.width, left = layout.next.x;
      assert.ok(layout.rtl ? left - archEdge >= 4 : archEdge - right >= 4, `${name}: preview cards at least 4 units from the first arch`);
      assert.ok(layout.next.y - layout.next.gap >= 0, `${name}: both preview cards inside the scene`);
    } else {
      const width = layout.next.cell * 4.6 + 38;
      const near = layout.rtl ? layout.next.x - width : layout.next.x + width;
      assert.ok(layout.rtl ? near - archEdge >= 4 : archEdge - near >= 4, `${name}: next-up tags clear of the first arch`);
    }
    const { mascot, gate } = layout;
    const mascotBottom = mascot.y + mascot.width * 864 / 636;
    assert.ok(Math.abs(mascotBottom - (gate.base - gate.height)) <= 6, `${name}: the mascot sits on the gate roof`);
    assert.ok(mascot.x >= gate.x - 6 && mascot.x + mascot.width <= gate.x + gate.width + 6, `${name}: the mascot is above the gate`);
  });
});

test('Expert colours: odd robot numbers lime, even emerald; Trainee and Engineer always lime', () => {
  assert.deepEqual([0, 1, 2, 3].map((id) => robotIdentity('expert', id)), ['lime', 'emerald', 'lime', 'emerald']);
  for (const levelId of ['trainee', 'engineer']) assert.ok([0, 1, 2, 3, 4].every((id) => robotIdentity(levelId, id) === 'lime'));
});

test('Expert docks: the two robots are always in different halves, with different colours, for a whole shift', () => {
  let state = createFactoryGame('expert', createRng(12));
  let checked = 0;
  while (state.phase === 'playing') {
    const robots = robotsOnBelt(state);
    if (robots.length === 2) {
      assert.notEqual(dockSlot(robots[0].pos), dockSlot(robots[1].pos), `step ${state.step}: one robot per dock`);
      assert.notEqual(robotIdentity('expert', robots[0].id), robotIdentity('expert', robots[1].id), `step ${state.step}: two colours`);
      checked += 1;
    }
    for (const station of FACTORY_STATIONS) { const robot = robotAt(state, station); if (robot) state = factoryReducer(state, { type: 'fit', station, option: robot.order[station], progress: 0.2 }); }
    state = factoryReducer(state, { type: 'advance' });
  }
  assert.ok(checked > 10);
  assert.deepEqual([0, 1, 2, 3].map(dockSlot), [0, 0, 1, 1]);
});

test('mascot: an opening line everywhere; after a ship it speaks only on desktop Trainee and Engineer; never at the end', () => {
  for (const levelId of ['trainee', 'engineer', 'expert', 'master', 'legend']) for (const layout of LAYOUTS) assert.equal(speaksOn('start', { levelId, layout }), true);
  assert.equal(speaksOn('ship', { levelId: 'trainee', layout: 'wave' }), true);
  assert.equal(speaksOn('ship', { levelId: 'engineer', layout: 'wave' }), true);
  assert.equal(speaksOn('ship', { levelId: 'expert', layout: 'wave' }), false);
  for (const levelId of ['trainee', 'engineer', 'expert', 'master', 'legend']) assert.equal(speaksOn('ship', { levelId, layout: 'u' }), false);
  for (const levelId of ['trainee', 'engineer', 'expert', 'master', 'legend']) assert.equal(speaksOn('end', { levelId, layout: 'wave' }), false);
  assert.ok(SPEECH_MS.ship <= 1500, 'a ship line is brief');
  assert.equal(reactionFor([{ correct: true }]), 'blink');
  assert.equal(reactionFor([{ correct: false }]), 'off');
});
