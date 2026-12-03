/*
  Arcade World Map geometry (no browser APIs, so it can be tested). Three approved compositions of
  one world, in layout units (the SVG viewBox):
    wide   1440 × 810   landscape screens: desktops, tablets on their side, phones held sideways
    tall    800 × 880   portrait screens 600 px wide or more (tablets held upright)
    trail   390 × 1170  portrait screens under 600 px (phones): scrolling walks the path
  Every building is a 400 × 320 drawing placed at { x, y, w } (its height is w × 0.8). The world is a
  picture: it is never mirrored in Arabic. Text follows the language.
  Keys are the game ids from data/games.js, so the world reads the existing catalogue and progress.
*/

export const BUILDING_RATIO = 0.8;
export const SHORT_SCREEN_HEIGHT = 600; // same threshold as Robo Factory's Slim bars
export const PORTRAIT_PHONE_MAX_WIDTH = 600;
export const MAX_SKY_CROP = 120; // layout units of sky the wide composition may leave out
export const WIDE_MAX_WIDTH = 1920;
export const TALL_MAX_SCALE = 1.2; // the tall world grows to 960 px at most
export const TRAIL_MAX_WIDTH = 600;
export const MIN_WIDE_SCALE = 0.25;

const freeze = (value) => Object.freeze(value);

export const COMPOSITIONS = freeze({
  wide: freeze({
    width: 1440, height: 810,
    // Short landscape screens show only this band: from Robo Pairs' card crown to the signs.
    shortBand: freeze([140, 724]),
    buildings: freeze({ 'robo-factory': freeze({ x: 164, y: 172, w: 384 }), 'robo-pairs': freeze({ x: 596, y: 150, w: 328 }), 'face-lab': freeze({ x: 988, y: 286, w: 384 }) }),
    mascot: freeze({ normal: freeze({ x: 44, y: 556, w: 176 }), short: freeze({ x: 16, y: 536, w: 124 }) }),
    bubble: freeze({ x: 238, y: 600, max: 0.17 }),
    route: freeze({
      segments: freeze(['M720 840 C 690 720 490 610 356 500', 'M356 500 C 456 528 566 520 596 466 C 626 422 690 425 760 425', 'M760 425 C 860 425 930 470 990 545 C 1040 605 1110 618 1180 615']),
      widths: freeze([60, 44, 50]), plaza: freeze({ cx: 1182, cy: 622, rx: 86, ry: 22 }),
    }),
  }),
  tall: freeze({
    width: 800, height: 880,
    buildings: freeze({ 'robo-factory': freeze({ x: 376, y: 24, w: 404 }), 'robo-pairs': freeze({ x: 36, y: 300, w: 350 }), 'face-lab': freeze({ x: 404, y: 478, w: 376 }) }),
    mascot: freeze({ normal: freeze({ x: 36, y: 44, w: 140 }) }),
    bubble: freeze({ x: 188, y: 58, max: 0.24 }),
    route: freeze({
      segments: freeze(['M120 250 C 230 252 330 270 372 318 C 404 356 470 368 578 368', 'M578 368 C 480 380 420 420 400 480 C 384 530 360 596 211 600', 'M211 600 C 110 610 80 690 150 750 C 220 806 420 800 592 795']),
      widths: freeze([36, 36, 38]), plaza: freeze({ cx: 594, cy: 800, rx: 80, ry: 18 }),
    }),
  }),
  trail: freeze({
    width: 390, height: 1170,
    buildings: freeze({ 'robo-factory': freeze({ x: 30, y: 150, w: 310 }), 'robo-pairs': freeze({ x: 60, y: 478, w: 310 }), 'face-lab': freeze({ x: 24, y: 796, w: 320 }) }),
    mascot: freeze({ normal: freeze({ x: 12, y: 16, w: 96 }) }),
    bubble: freeze({ x: 118, y: 20, max: 0.66 }),
    route: freeze({
      segments: freeze(['M104 150 C 250 150 372 190 364 270 C 356 350 320 412 185 414', 'M185 414 C 60 420 26 480 30 560 C 34 650 70 736 215 742', 'M215 742 C 340 748 366 800 362 880 C 358 970 330 1064 184 1070']),
      widths: freeze([32, 32, 32]), plaza: freeze({ cx: 184, cy: 1078, rx: 64, ry: 14 }),
    }),
  }),
});

// When a composition has no room for the signs (very large text on a small screen), the next one does.
export const NEXT_COMPOSITION = freeze({ wide: 'tall', tall: 'trail', trail: null });

// Tap area of each building inside its own 400 × 320 drawing: the box around the painted shape,
// leaving out the halo and contact shadow, so neighbouring buildings never share empty corners.
export const HIT_AREAS = freeze({
  'robo-factory': freeze({ x: 24, y: 10, w: 352, h: 298 }),
  'robo-pairs': freeze({ x: 52, y: -8, w: 296, h: 312 }),
  'face-lab': freeze({ x: 6, y: 10, w: 366, h: 309 }),
});
// Every sign hangs under its building's door, on the ground line of the drawing.
export const DOOR = freeze({ x: 200, y: 300 });

const MASCOT_RATIO = 864 / 636; // the approved master's own proportions
// The charging dock under the mascot (WorldArt's MascotDock) is 1.18 × the mascot's width and a quarter
// as tall, with 38 % of it below the mascot's box: this is how far it reaches below, as a share of the width.
// The bubble belongs beside the mascot, so it may not hang lower than the dock.
export const DOCK_BELOW_MASCOT = (1.18 / 4) * 0.38;

/* Which composition a screen gets: landscape → wide (a short band under 600 px tall);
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

export function mascotBox(kind, short = false) {
  const m = COMPOSITIONS[kind].mascot[short && kind === 'wide' ? 'short' : 'normal'];
  return { x: m.x, y: m.y, w: m.w, h: m.w * MASCOT_RATIO };
}

/* The part of the composition on screen: the short band, or the whole world minus the cropped sky. */
export function viewFor(kind, { short = false, crop = 0 } = {}) {
  const c = COMPOSITIONS[kind];
  if (kind === 'wide' && short) return { y: c.shortBand[0], h: c.shortBand[1] - c.shortBand[0] };
  const y = kind === 'wide' ? crop : 0;
  return { y, h: c.height - y };
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/*
  How wide the world is drawn, and how much sky the wide composition leaves out.
    viewportWidth  the page's width; available  the height left under everything above the world
    cropLimit      the most sky the heading allows to be cropped (the heading must stay clear of buildings)
    fallback       true when a landscape screen moved to the tall layout: it scrolls instead of shrinking
*/
export function stageSize(kind, { viewportWidth, available, short = false, fallback = false, cropLimit = MAX_SKY_CROP }) {
  const c = COMPOSITIONS[kind];
  if (kind === 'wide' && short) {
    const units = c.shortBand[1] - c.shortBand[0];
    return { width: c.width * Math.max(MIN_WIDE_SCALE, Math.min(viewportWidth / c.width, available / units)), crop: 0 };
  }
  if (kind === 'wide') {
    const scaleW = Math.min(viewportWidth, WIDE_MAX_WIDTH) / c.width;
    const limit = clamp(Math.floor(cropLimit), 0, MAX_SKY_CROP);
    const crop = clamp(Math.ceil(c.height - available / scaleW), 0, limit);
    // Still too tall with all the sky the heading allows to be cropped: size the world to the height.
    const scale = (c.height - crop) * scaleW > available ? Math.max(Math.min(scaleW, MIN_WIDE_SCALE), available / (c.height - crop)) : scaleW;
    return { width: c.width * scale, crop };
  }
  if (kind === 'tall') {
    return { width: fallback ? Math.min(viewportWidth, c.width * TALL_MAX_SCALE) : c.width * Math.max(0.1, Math.min(viewportWidth / c.width, available / c.height, TALL_MAX_SCALE)), crop: 0 };
  }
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
