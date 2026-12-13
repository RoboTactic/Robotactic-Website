/*
  Robo Factory scene geometry (no browser APIs, so it can be tested). Two approved layouts:
    wave  desktop, tablets and landscape phones: one winding path from the start hatch, through
          four station arches, to the shipping gate.
    u     portrait phones: the same path folded into two lanes (stations 1–2 on the top lane,
          3–4 on the bottom lane), so each station is about twice as wide.
  Coordinates are scene units (the SVG viewBox). The scene scales as a whole to fit the screen, so
  these sizes are the largest the robots and arches get. Arabic mirrors every position (the path
  runs right to left); the robots, their faces and the text are never mirrored.
*/

export const STATION_COUNT = 4;

const WAVE = {
  width: 1200, height: 560,
  path: { kind: 'curve', points: [[4, 404], [76, 404], [245, 388], [475, 428], [705, 388], [935, 428], [1120, 408], [1198, 408]] },
  nodes: [[245, 388], [475, 428], [705, 388], [935, 428]],
  track: 34, chevronGap: 46,
  arch: { width: 210, height: 330, stroke: 16, sign: [132, 38], label: 15, ring: 16.5, ringStroke: 6 },
  robot: { height: 240, base: 8 }, // Nawaf layout: as large as the arch opening allows (sceneGeometry.test.js)
  tag: { cell: 40, top: 32 },
  hatch: { x: 10, y: 316, width: 64, height: 132 },
  gate: { x: 1076, base: 422, width: 96, height: 172, stroke: 14 },
  mascot: { x: 1091, y: 164, width: 66 }, // sits on the exit gate
  bubble: { edge: 1083, y: 190, height: 38, text: 14.5 },
  pop: { x: 1124, y: 238 },
  next: { kind: 'tags', x: 8, y: 160, gap: 36, cell: 17, label: [12, 150] },
  art: { x: 20, y: 530, width: 196 },
  beams: true,
  // Short screens (Slim bars): the view leaves out the empty margins above the signs and below the
  // tags; the style-frame label moves up into it.
  short: { view: { y: 28, height: 520 }, art: { y: 520 } },
};

const L1 = 206, L2 = 456;
const U = {
  width: 374, height: 556,
  path: { kind: 'segments', segments: [
    { t: 'L', a: [6, L1], b: [322, L1] }, { t: 'Q', a: [322, L1], c: [354, L1], b: [354, L1 + 32] },
    { t: 'L', a: [354, L1 + 32], b: [354, L2 - 32] }, { t: 'Q', a: [354, L2 - 32], c: [354, L2], b: [322, L2] },
    { t: 'L', a: [322, L2], b: [6, L2] },
  ] },
  nodes: [[108, L1], [266, L1], [266, L2], [108, L2]],
  track: 24, chevronGap: 34,
  // Timer ring: about 30 px across at full size (approved).
  arch: { width: 128, height: 170, stroke: 11, sign: [104, 28], label: 12.5, ring: 13, ringStroke: 4 },
  robot: { height: 140, base: 6 },
  tag: { cell: 27, top: 22 },
  hatch: { x: 4, y: L1 - 62, width: 28, height: 78 },
  gate: { x: 4, base: L2 + 12, width: 30, height: 96, stroke: 8 },
  mascot: { x: 5, y: L2 + 12 - 96 - 37 + 3, width: 27 },
  bubble: { start: 40, y: 394, height: 30, text: 13 },
  pop: { x: 48, y: L2 - 64 },
  // Upcoming robots: small preview cards by the hatch, kept clear of the first arch.
  next: { kind: 'cards', x: 3, y: L1 - 62 - 8 - 42, gap: 48, width: 30, height: 42 },
  art: { x: 12, y: L2 + 64, width: 188 },
  beams: false,
  short: { view: { y: 16, height: 530 }, art: {} },
};

const LAYOUTS = { wave: WAVE, u: U };

/* Which layout fits a game area of this width (CSS px): the U on portrait phones. A screen held in
   landscape always gets the wave, however narrow (a small phone on its side is 568 px wide). */
export const layoutFor = (width, { landscape = false } = {}) => (width < 600 && !landscape ? 'u' : 'wave');

/* Screens under 600 px tall (the visible height) use Slim bars (approved in review round 2): the top
   bar and the part docks in one row each, and the scene's view without its empty margins. From
   600 px up the approved layout is unchanged. */
export const SHORT_SCREEN_HEIGHT = 600;
export const isShortScreen = (height) => height < SHORT_SCREEN_HEIGHT;

// ── Path sampling ──────────────────────────────────────────────────────────
function catmull(points) {
  const segments = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] ?? p2;
    segments.push({ t: 'C', a: p1, c1: [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2: [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], b: p2 });
  }
  return segments;
}
function at(s, t) {
  const u = 1 - t;
  if (s.t === 'L') return [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
  if (s.t === 'Q') return [0, 1].map((k) => u * u * s.a[k] + 2 * u * t * s.c[k] + t * t * s.b[k]);
  return [0, 1].map((k) => u * u * u * s.a[k] + 3 * u * u * t * s.c1[k] + 3 * u * t * t * s.c2[k] + t * t * t * s.b[k]);
}
const round = (n) => Math.round(n * 10) / 10;
function pathString(segments) {
  let d = `M ${round(segments[0].a[0])} ${round(segments[0].a[1])}`;
  for (const s of segments) {
    if (s.t === 'L') d += ` L ${round(s.b[0])} ${round(s.b[1])}`;
    else if (s.t === 'Q') d += ` Q ${round(s.c[0])} ${round(s.c[1])} ${round(s.b[0])} ${round(s.b[1])}`;
    else d += ` C ${round(s.c1[0])} ${round(s.c1[1])} ${round(s.c2[0])} ${round(s.c2[1])} ${round(s.b[0])} ${round(s.b[1])}`;
  }
  return d;
}
const mirrorPoint = (p, width) => [width - p[0], p[1]];
function mirrorSegment(s, width) {
  const m = (p) => mirrorPoint(p, width);
  if (s.t === 'L') return { t: 'L', a: m(s.a), b: m(s.b) };
  if (s.t === 'Q') return { t: 'Q', a: m(s.a), c: m(s.c), b: m(s.b) };
  return { t: 'C', a: m(s.a), c1: m(s.c1), c2: m(s.c2), b: m(s.b) };
}

/*
  The scene for one layout and reading direction: sizes, positions and the path, with helpers to
  find a point at a distance along the path (robots move along it, trails light up behind them).
*/
export function sceneLayout(kind, { rtl = false, short = false } = {}) {
  const base = LAYOUTS[kind];
  if (!base) throw new RangeError(`Unknown Robo Factory layout: ${kind}`);
  const { width } = base;
  // The part of the scene on screen (the SVG viewBox): all of it, or on short screens the cropped view.
  const view = short ? { x: 0, width, ...base.short.view } : { x: 0, y: 0, width, height: base.height };
  const art = short ? { ...base.art, ...base.short.art } : base.art;
  const mx = (x) => (rtl ? width - x : x);
  let segments = base.path.kind === 'curve' ? catmull(base.path.points) : base.path.segments;
  if (rtl) segments = segments.map((s) => mirrorSegment(s, width));
  const samples = [];
  let length = 0;
  let previous = null;
  for (const s of segments) {
    // About one sample per scene unit, so a station's place on the path is exact to within half a unit.
    const steps = Math.max(24, Math.ceil(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) * 1.2));
    for (let i = previous ? 1 : 0; i <= steps; i += 1) {
      const p = at(s, i / steps);
      if (previous) length += Math.hypot(p[0] - previous[0], p[1] - previous[1]);
      samples.push({ x: p[0], y: p[1], len: length });
      previous = p;
    }
  }
  samples.forEach((p, i) => {
    const next = samples[Math.min(i + 1, samples.length - 1)], prev = samples[Math.max(i - 1, 0)];
    p.angle = Math.atan2(next.y - prev.y, next.x - prev.x) * 180 / Math.PI;
  });
  const nodes = base.nodes.map(([x, y]) => [mx(x), y]);
  const lengthAtPoint = ([x, y]) => samples.reduce((best, p) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(best.x - x, best.y - y) ? p : best)).len;
  const nodeLengths = nodes.map(lengthAtPoint);
  const pointAt = (len) => {
    const L = Math.min(Math.max(len, 0), length);
    let i = samples.findIndex((p) => p.len >= L);
    if (i <= 0) return { ...samples[Math.max(i, 0)] };
    const a = samples[i - 1], b = samples[i], k = (L - a.len) / (b.len - a.len || 1);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: b.angle, len: L };
  };
  // Evenly spaced points from one distance to another, for a robot's move along the curve.
  const route = (from, to, count = 12) => Array.from({ length: count + 1 }, (_, i) => pointAt(from + (to - from) * (i / count)));
  return {
    kind, rtl, short, view, width, height: base.height, d: pathString(segments), length, samples, nodes, nodeLengths, pointAt, route,
    track: base.track, chevronGap: base.chevronGap, arch: base.arch, robot: base.robot, tag: base.tag, beams: base.beams,
    hatch: { ...base.hatch, x: rtl ? width - base.hatch.x - base.hatch.width : base.hatch.x },
    gate: { ...base.gate, x: rtl ? width - base.gate.x - base.gate.width : base.gate.x },
    mascot: { ...base.mascot, x: rtl ? width - base.mascot.x - base.mascot.width : base.mascot.x },
    bubble: base.bubble.edge !== undefined ? { ...base.bubble, edge: mx(base.bubble.edge) } : { ...base.bubble, start: mx(base.bubble.start) },
    pop: { ...base.pop, x: mx(base.pop.x) },
    next: base.next.kind === 'tags'
      ? { ...base.next, x: rtl ? width - base.next.x : base.next.x, label: [mx(base.next.label[0]), base.next.label[1]] }
      : { ...base.next, x: rtl ? width - base.next.x - base.next.width : base.next.x },
    art: { ...art, x: rtl ? width - art.x - art.width : art.x },
    // Where the order tag sits under a robot at a station, and how wide it is.
    tagBox: (nodeIndex) => {
      const { cell, top } = base.tag;
      const pad = cell * 0.18, badge = cell * 0.62;
      const w = badge * 2 + pad * 3 + 4 * cell + 3 * pad * 0.6, h = cell + pad * 2;
      const [x, y] = nodes[nodeIndex];
      return { x: x - w / 2, y: y + top, width: w, height: h, pad, badge };
    },
    signBox: (nodeIndex) => {
      const [x, y] = nodes[nodeIndex];
      const [w, h] = base.arch.sign;
      return { x: x - w / 2, y: y - base.arch.height - h / 2, width: w, height: h };
    },
  };
}

/*
  Expert's two robots each have their own colour (lime for odd robot numbers, RoboTactic emerald
  for even), shown on their arch, trail, order tag and part dock together with their number. On
  Trainee and Engineer the single robot is always lime.
*/
// From Expert up, robots alternate colours so neighbours on a busy belt are told apart.
export const robotIdentity = (levelId, robotId) => (['expert', 'master', 'legend'].includes(levelId) && robotId % 2 === 1 ? 'emerald' : 'lime');

/*
  Which part dock serves a robot: on Expert the two robots are always two stations apart, so one is
  at station 1 or 2 (the first half of the path: left on desktop in English, the top lane on
  phones) and the other at station 3 or 4. Dock 0 serves the first half, dock 1 the second.
*/
export const dockSlot = (pos) => (pos < 2 ? 0 : 1);
