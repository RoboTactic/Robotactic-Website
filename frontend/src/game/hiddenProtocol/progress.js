/*
  What the game remembers between visits: how far the operator has got, the best run of each
  sector and whether sound is muted. It lives in this browser only (localStorage); nothing is sent
  anywhere and no account is involved. Every read is checked, so a damaged value starts fresh.
*/
export const PROGRESS_KEY = 'robotactic-hidden-protocol-v1';

export const emptyProgress = () => ({ unlocked: 1, best: {}, finished: false, muted: false });

export function normalizeProgress(value, totalLevels) {
  const fresh = emptyProgress();
  if (!value || typeof value !== 'object') return fresh;
  const unlocked = Number.isInteger(value.unlocked) ? Math.max(1, Math.min(totalLevels, value.unlocked)) : 1;
  const best = {};
  if (value.best && typeof value.best === 'object') {
    for (let id = 1; id <= totalLevels; id += 1) {
      const entry = value.best[id];
      if (entry && Number.isFinite(entry.seconds) && entry.seconds > 0 && Number.isInteger(entry.hits) && entry.hits >= 0) best[id] = { seconds: entry.seconds, hits: entry.hits };
    }
  }
  return { unlocked, best, finished: value.finished === true, muted: value.muted === true };
}

export function readProgress(storage, totalLevels) {
  try { return normalizeProgress(JSON.parse(storage.getItem(PROGRESS_KEY)), totalLevels); }
  catch { return emptyProgress(); }
}
export function saveProgress(storage, progress) {
  try { storage.setItem(PROGRESS_KEY, JSON.stringify(progress)); return true; }
  catch { return false; } // private mode or a full store: the game still plays, it just forgets
}

// Finishing a sector opens the next one and keeps the faster run.
export function completeLevel(progress, levelId, run, totalLevels) {
  const previous = progress.best[levelId];
  const better = !previous || run.seconds < previous.seconds;
  return {
    ...progress,
    unlocked: Math.max(progress.unlocked, Math.min(totalLevels, levelId + 1)),
    finished: progress.finished || levelId === totalLevels,
    best: { ...progress.best, [levelId]: better ? { seconds: run.seconds, hits: run.hits } : previous },
  };
}

export const formatSeconds = (seconds) => {
  const whole = Math.max(0, Math.round(seconds * 10) / 10);
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${(whole % 60).toFixed(1).padStart(4, '0')}`;
};
