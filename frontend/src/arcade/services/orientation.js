/*
  Phone-in-portrait detection for the Arcade's rotate screen (D13, D13c, D13f).

  A phone is: a coarse (touch) pointer, a screen whose short side is under 600 px and whose long
  side is at least 1.5 times the short side, and not a device whose viewport spans two screen
  segments (foldables open flat). Anything missing or inconsistent → not a phone (fail open), so
  tablets, desktops and unusual devices are never gated. Portrait is the viewport's own
  orientation, so a desktop window or a tablet never trips it.

  One shared store serves every game: listeners are added when the first game subscribes and
  removed when the last one leaves. "Play in portrait instead" (D13a) is kept in memory for this
  visit only; nothing is written to the saved Arcade record.
*/
export const PHONE_SHORT_SIDE_MAX = 600;
export const PHONE_MIN_ASPECT = 1.5;

/* Pure: is this a phone-sized touch device? (screen size in CSS px) */
export function isPhoneSized({ coarse, screenWidth, screenHeight, segments = 1 }) {
  const short = Math.min(screenWidth, screenHeight);
  const long = Math.max(screenWidth, screenHeight);
  if (!coarse || !Number.isFinite(short) || !Number.isFinite(long) || short <= 0) return false;
  if (segments > 1) return false;
  return short < PHONE_SHORT_SIDE_MAX && long / short >= PHONE_MIN_ASPECT;
}

/* Pure: should the rotate screen show? */
export const gateShows = ({ phone, portrait, portraitPlay }) => Boolean(phone && portrait && !portraitPlay);

function segmentCount(win) {
  const fromViewport = win.visualViewport?.segments?.length;
  if (Number.isInteger(fromViewport) && fromViewport > 0) return fromViewport;
  const two = ['(horizontal-viewport-segments: 2)', '(vertical-viewport-segments: 2)'].some((query) => win.matchMedia?.(query).matches);
  return two ? 2 : 1;
}

/* Reads the device once; never throws (fail open). */
export function readOrientation(win = typeof window === 'undefined' ? null : window) {
  try {
    if (!win?.matchMedia || !win.screen) return { phone: false, portrait: false };
    const phone = isPhoneSized({
      coarse: win.matchMedia('(pointer: coarse)').matches,
      screenWidth: win.screen.width,
      screenHeight: win.screen.height,
      segments: segmentCount(win),
    });
    return { phone, portrait: win.matchMedia('(orientation: portrait)').matches };
  } catch {
    return { phone: false, portrait: false };
  }
}

/* ── The shared store (useSyncExternalStore) ─────────────────────────────── */
const SERVER_SNAPSHOT = Object.freeze({ phone: false, portrait: false, portraitPlay: false });
const listeners = new Set();
let portraitPlay = false;
let snapshot = SERVER_SNAPSHOT;
let detach = null;

/* Reads the device again; the snapshot object changes only when a value does (useSyncExternalStore
   needs the same object back while nothing has changed). */
function update() {
  const next = { ...readOrientation(), portraitPlay };
  if (next.phone === snapshot.phone && next.portrait === snapshot.portrait && next.portraitPlay === snapshot.portraitPlay) return false;
  snapshot = Object.freeze(next);
  return true;
}

function refresh() {
  if (!update()) return;
  for (const listener of listeners) listener();
}

function attach() {
  const win = window;
  const queries = ['(orientation: portrait)', '(pointer: coarse)'].map((query) => win.matchMedia(query));
  for (const query of queries) query.addEventListener?.('change', refresh);
  win.addEventListener('resize', refresh);
  win.addEventListener('orientationchange', refresh);
  win.visualViewport?.addEventListener('resize', refresh);
  return () => {
    for (const query of queries) query.removeEventListener?.('change', refresh);
    win.removeEventListener('resize', refresh);
    win.removeEventListener('orientationchange', refresh);
    win.visualViewport?.removeEventListener('resize', refresh);
  };
}

export function subscribeOrientation(listener) {
  listeners.add(listener);
  if (!detach && typeof window !== 'undefined') {
    try { detach = attach(); } catch { detach = () => {}; }
    refresh();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && detach) { detach(); detach = null; }
  };
}

export function getOrientationSnapshot() {
  if (!detach) update();
  return snapshot;
}

export const getServerOrientationSnapshot = () => SERVER_SNAPSHOT;

/* "Play in portrait instead": the rotate screen stays away for the rest of this visit. */
export function choosePortraitPlay() {
  portraitPlay = true;
  snapshot = Object.freeze({ ...snapshot, portraitPlay: true });
  for (const listener of listeners) listener();
}
