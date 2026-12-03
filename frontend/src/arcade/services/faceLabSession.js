/*
  Face Lab's resumable round in this browser tab (sessionStorage): the round id, elapsed time and
  the player's own notes. Notes never leave the browser and are never part of a request (D11a-1).
  One entry per level; closing the tab ends it. Storage that is missing or throws is ignored.
*/
const PREFIX = 'robotactic-arcade.face-lab.';

const tabStorage = () => {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
};

export function readFaceLabRound(levelId, getStorage = tabStorage) {
  try {
    const value = JSON.parse(getStorage()?.getItem(PREFIX + levelId) ?? 'null');
    if (!value || typeof value !== 'object' || typeof value.roundId !== 'string') return null;
    return value;
  } catch {
    return null;
  }
}

export function saveFaceLabRound(levelId, value, getStorage = tabStorage) {
  try { getStorage()?.setItem(PREFIX + levelId, JSON.stringify(value)); } catch { /* progress still works in memory */ }
}

export function clearFaceLabRound(levelId, getStorage = tabStorage) {
  try { getStorage()?.removeItem(PREFIX + levelId); } catch { /* nothing saved */ }
}

/* Reset Progress: every level's saved round and notes in this tab. */
export function clearFaceLabRounds(getStorage = tabStorage) {
  try {
    const storage = getStorage();
    if (!storage) return;
    const keys = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch { /* nothing saved */ }
}
