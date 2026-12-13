/*
  Arcade World Map geometry (no browser APIs, so it can be tested). Three compositions of one world
  with six places, in layout units (the SVG viewBox):
    wide   1440 × 920   landscape screens: two rows (Robo Factory and Robo Pairs in front; Robo Recall,
                        Circuit Rush, Robo Snake and Face Lab behind); the road runs along the front
                        row, turns at the right and comes back along the back row
    tall    800 × 1890  portrait screens 600 px wide or more: the places alternate right and left and
                        the road winds between them; the page scrolls
    trail   390 × 2154  portrait screens under 600 px (phones): one place per stop; scrolling walks the path
  Robo Snake joined as the sixth place: on the wide map it stands on the back row between Circuit
  Rush and Face Lab, where the road already passed (that stretch is split at its gate); on the tall
  map and the trail it is one more stop at the end of the road. So each composition keeps its own
  road order (route.order), which is also the reading and keyboard order.
  Every building is a 400 × 320 drawing placed at { x, y, w } (its height is w × 0.8). The world is a
  picture: it is never mirrored in Arabic. Text follows the language.
  The six games are keyed by their ids from data/games.js, so the world reads the existing catalogue
  and progress. UPCOMING_SITES are places on the map only: they are not games yet, so they have no
  page, no levels and no stars (see ArcadeWorld.jsx).
*/

export const BUILDING_RATIO = 0.8;
export const SHORT_SCREEN_HEIGHT = 600; // same threshold as Robo Factory's Slim bars
export const PORTRAIT_PHONE_MAX_WIDTH = 600;
export const MAX_SKY_CROP = 120; // layout units of sky the wide composition may leave out
export const WIDE_MAX_WIDTH = 2560; // the world spans the page; the land picture is 2160 px wide
export const TALL_MAX_SCALE = 1.2; // the tall world grows to 960 px at most
export const TRAIL_MAX_WIDTH = 600;
export const UPCOMING_SITES = Object.freeze([]);

const freeze = (value) => Object.freeze(value);

// Each route has one stretch per place, in the order the road reaches them (route.order).
const FIVE = ['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall'];
export const COMPOSITIONS = freeze({
  wide: freeze({
    width: 1440, height: 920,
    buildings: freeze({
      'robo-factory': freeze({ x: 250, y: 480, w: 360 }), 'robo-pairs': freeze({ x: 830, y: 480, w: 360 }), 'face-lab': freeze({ x: 1080, y: 160, w: 300 }),
      'circuit-rush': freeze({ x: 570, y: 112, w: 300 }), 'robo-recall': freeze({ x: 60, y: 160, w: 300 }),
      'robo-snake': freeze({ x: 860, y: 150, w: 240 }),
    }),
    mascot: freeze({ x: 40, y: 664, w: 170 }),
    bubble: freeze({ x: 36, y: 648, max: 0.16, tail: 'down' }),
    route: freeze({
      segments: freeze([
        'M330 960 C 330 870 340 790 430 776', 'M430 776 C 600 762 820 790 1010 776',
        'M1010 776 C 1200 762 1392 760 1388 610 C 1384 480 1330 420 1230 414',
        'M1230 414 C 1145 409 1063 399 980 389', 'M980 389 C 896 380 810 371 720 370', 'M720 370 C 540 368 380 398 215 414',
      ]),
      widths: freeze([56, 50, 46, 40, 40, 40]), plaza: freeze({ cx: 205, cy: 420, rx: 78, ry: 20 }),
      order: freeze(['robo-factory', 'robo-pairs', 'face-lab', 'robo-snake', 'circuit-rush', 'robo-recall']),
    }),
  }),
  tall: freeze({
    width: 800, height: 1890,
    buildings: freeze({
      'robo-factory': freeze({ x: 420, y: 30, w: 350 }), 'robo-pairs': freeze({ x: 30, y: 300, w: 350 }), 'face-lab': freeze({ x: 420, y: 600, w: 350 }),
      'circuit-rush': freeze({ x: 30, y: 900, w: 350 }), 'robo-recall': freeze({ x: 420, y: 1200, w: 350 }),
      'robo-snake': freeze({ x: 30, y: 1500, w: 350 }),
    }),
    mascot: freeze({ x: 36, y: 44, w: 140 }),
    bubble: freeze({ x: 188, y: 58, max: 0.24 }),
    route: freeze({
      segments: freeze([
        'M120 252 C 250 250 350 262 400 300 C 440 328 520 332 600 330',
        'M600 330 C 700 332 770 390 740 460 C 710 530 560 570 420 590 C 340 600 280 600 205 600',
        'M205 600 C 100 602 30 660 60 740 C 90 820 260 872 400 890 C 480 900 540 900 600 900',
        'M600 900 C 700 902 770 960 740 1040 C 710 1120 560 1170 420 1190 C 340 1200 280 1200 205 1200',
        'M205 1200 C 100 1202 30 1260 60 1340 C 90 1420 260 1472 400 1490 C 480 1500 540 1500 600 1500',
        'M600 1500 C 700 1502 770 1560 740 1640 C 710 1720 560 1770 420 1790 C 340 1800 280 1800 205 1800',
      ]),
      widths: freeze([36, 36, 36, 36, 38, 38]), plaza: freeze({ cx: 207, cy: 1806, rx: 80, ry: 18 }),
      order: freeze([...FIVE, 'robo-snake']),
    }),
  }),
  trail: freeze({
    width: 390, height: 2154,
    buildings: freeze({
      'robo-factory': freeze({ x: 30, y: 150, w: 310 }), 'robo-pairs': freeze({ x: 60, y: 478, w: 310 }), 'face-lab': freeze({ x: 24, y: 796, w: 320 }),
      'circuit-rush': freeze({ x: 60, y: 1134, w: 310 }), 'robo-recall': freeze({ x: 24, y: 1452, w: 320 }),
      'robo-snake': freeze({ x: 60, y: 1790, w: 310 }),
    }),
    mascot: freeze({ x: 12, y: 16, w: 96 }),
    bubble: freeze({ x: 118, y: 20, max: 0.66 }),
    route: freeze({
      segments: freeze([
        'M104 150 C 250 150 372 190 364 270 C 356 350 320 412 185 414', 'M185 414 C 60 420 26 480 30 560 C 34 650 70 736 215 742',
        'M215 742 C 340 748 366 800 362 880 C 358 970 330 1064 184 1070', 'M184 1070 C 60 1076 26 1136 30 1216 C 34 1306 70 1392 215 1398',
        'M215 1398 C 340 1404 366 1456 362 1536 C 358 1626 330 1720 184 1726',
        'M184 1726 C 60 1732 26 1792 30 1872 C 34 1962 70 2048 215 2054',
      ]),
      widths: freeze([32, 32, 32, 32, 32, 32]), plaza: freeze({ cx: 215, cy: 2062, rx: 64, ry: 14 }),
      order: freeze([...FIVE, 'robo-snake']),
    }),
  }),
});

// The order the road reaches the places in a composition: also the reading and keyboard order there.
export const routeOrder = (kind) => COMPOSITIONS[kind].route.order;

// When a composition has no room for the signs (very large text on a small screen), the next one does.
export const NEXT_COMPOSITION = freeze({ wide: 'tall', tall: 'trail', trail: null });

// Tap area of each building inside its own 400 × 320 drawing: the box around the solid part of its
// rendered picture, leaving out the soft shadow, so neighbouring buildings never share empty corners.
export const HIT_AREAS = freeze({
  'robo-factory': freeze({ x: 38, y: 19, w: 328, h: 282 }),
  'robo-pairs': freeze({ x: 24, y: 19, w: 351, h: 282 }),
  'face-lab': freeze({ x: 58, y: 50, w: 287, h: 251 }),
  'circuit-rush': freeze({ x: 39, y: 14, w: 321, h: 287 }),
  'robo-recall': freeze({ x: 70, y: 54, w: 262, h: 247 }),
  'robo-snake': freeze({ x: 26, y: 33, w: 348, h: 268 }),
});
// Every sign hangs under the middle of its building's platform, on the ground line of the drawing.
export const DOOR = freeze({ x: 200, y: 300 });

const MASCOT_RATIO = 864 / 636; // the approved master's own proportions
// The charging dock under the mascot (WorldArt's MascotDock) is 1.18 × the mascot's width and a quarter
// as tall, with 38 % of it below the mascot's box: this is how far it reaches below, as a share of the width.
// The bubble belongs beside the mascot, so it may not hang lower than the dock.
export const DOCK_BELOW_MASCOT = (1.18 / 4) * 0.38;

/* Which composition a screen gets: landscape → wide (`short` under 600 px tall: the world keeps the
   screen's width and the page scrolls, so five places never shrink to fit a phone held sideways);
   portrait → tall from 600 px wide, trail below. Same rule shape as Robo Factory's layoutFor. */
export function pickComposition(width, height) {
  if (width > height) return { kind: 'wide', short: height < SHORT_SCREEN_HEIGHT };
  return { kind: width < PORTRAIT_PHONE_MAX_WIDTH ? 'trail' : 'tall', short: false };
}

/* Landscape screens under 600 px tall: the heading is kept for screen readers and the stars move into the slim Arcade bar. */
export const isShortLandscape = (width, height) => width > height && height < SHORT_SCREEN_HEIGHT;

export function buildingBox(kind, gameId) {
  const b = COMPOSITIONS[kind].buildings[gameId];
  return { x: b.x, y: b.y, w: b.w, h: b.w * BUILDING_RATIO };
}

export function hitBox(kind, gameId) {
  const b = COMPOSITIONS[kind].buildings[gameId]; const k = b.w / 400; const a = HIT_AREAS[gameId];
  return { x: b.x + a.x * k, y: b.y + a.y * k, w: a.w * k, h: a.h * k };
}

/* Where the sign hangs inside the tap area, as fractions (0–1) of its width and height. */
export function signAnchor(gameId) {
  const a = HIT_AREAS[gameId];
  return { x: (DOOR.x - a.x) / a.w, y: (DOOR.y - a.y) / a.h };
}

export function mascotBox(kind) {
  const m = COMPOSITIONS[kind].mascot;
  return { x: m.x, y: m.y, w: m.w, h: m.w * MASCOT_RATIO };
}

/* The part of the composition on screen: the whole world, minus the sky the wide composition crops. */
export function viewFor(kind, { crop = 0 } = {}) {
  const c = COMPOSITIONS[kind];
  const y = kind === 'wide' ? crop : 0;
  return { y, h: c.height - y };
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/*
  How wide the world is drawn, and how much sky the wide composition leaves out.
    viewportWidth  the page's width; available  the height left under everything above the world
    cropLimit      the most sky the heading allows to be cropped (the heading must stay clear of buildings)
  The world is the page: it always takes the page's width (up to WIDE_MAX_WIDTH) at its own
  proportions, never a narrower, boxed size. On a landscape screen 600 px tall or more it crops up to
  MAX_SKY_CROP of sky so as much of the world as possible fits under the site menu; the page scrolls
  for the rest, as it does on every other screen.
*/
export function stageSize(kind, { viewportWidth, available, short = false, cropLimit = MAX_SKY_CROP }) {
  const c = COMPOSITIONS[kind];
  if (kind === 'wide' && short) return { width: Math.min(viewportWidth, WIDE_MAX_WIDTH), crop: 0 };
  if (kind === 'wide') {
    const width = Math.min(viewportWidth, WIDE_MAX_WIDTH);
    const limit = clamp(Math.floor(cropLimit), 0, MAX_SKY_CROP);
    return { width, crop: clamp(Math.ceil(c.height - available / (width / c.width)), 0, limit) };
  }
  if (kind === 'tall') return { width: Math.min(viewportWidth, c.width * TALL_MAX_SCALE), crop: 0 };
  return { width: Math.min(viewportWidth, TRAIL_MAX_WIDTH), crop: 0 };
}

/*
  The most sky the wide composition may crop while the heading over the sky stays clear of every
  building beneath it. heading: { left, right, bottom } in layout units, where bottom is measured from
  the top of the view and already includes the gap to keep. A building's top on screen is its y minus
  the crop, so the crop may be at most y − bottom. Returns null when even no crop is enough.
*/
export function cropLimitForHeading(heading) {
  let limit = MAX_SKY_CROP;
  for (const gameId of Object.keys(HIT_AREAS)) {
    const box = hitBox('wide', gameId);
    if (box.x + box.w <= heading.left || box.x >= heading.right) continue;
    limit = Math.min(limit, box.y - heading.bottom);
  }
  return limit < 0 ? null : Math.floor(limit);
}

export const boxesOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
