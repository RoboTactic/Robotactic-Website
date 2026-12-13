/*
  A pausable stopwatch as plain values, so the game screen can stop it for pause, settings or a
  hidden tab and tests can drive it with a fake clock. `now` is a millisecond timestamp
  (performance.now() in the browser).
*/
export const createStopwatch = () => ({ elapsed: 0, startedAt: null });

export const startStopwatch = (watch, now) => (watch.startedAt === null ? { ...watch, startedAt: now } : watch);

export const stopStopwatch = (watch, now) => (watch.startedAt === null
  ? watch
  : { elapsed: watch.elapsed + Math.max(0, now - watch.startedAt), startedAt: null });

export const readStopwatch = (watch, now) => watch.elapsed + (watch.startedAt === null ? 0 : Math.max(0, now - watch.startedAt));

/* 48 210 ms → "0:48"; 3 725 000 ms → "62:05". Western digits in both languages, like the rest of the site. */
export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
