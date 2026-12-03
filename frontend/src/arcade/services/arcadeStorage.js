/*
  Browser storage for the Arcade record (one localStorage key, JSON text).
  Web Storage can be missing or throw (private browsing, blocked site data, a full quota).
  Instead of throwing, every call reports whether storage worked, so the Arcade keeps running
  in memory and can tell the visitor that progress is not being saved.
*/

export const ARCADE_STORAGE_KEY = 'robotactic-arcade';

const browserStorage = () => (typeof window === 'undefined' ? null : window.localStorage);

export function createArcadeStorage({ getStorage = browserStorage, key = ARCADE_STORAGE_KEY } = {}) {
  return {
    key,
    /* → { available, value }: value is the saved text, or null when nothing is saved or storage is unavailable. */
    read() {
      try {
        const storage = getStorage();
        if (!storage) return { available: false, value: null };
        const value = storage.getItem(key);
        return { available: true, value: typeof value === 'string' ? value : null };
      } catch {
        return { available: false, value: null };
      }
    },
    /* → true when the text was saved. */
    write(value) {
      try {
        const storage = getStorage();
        if (!storage) return false;
        storage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    /* Keeps a copy of unreadable saved text at `<key>.backup` before it is replaced. → true when saved. */
    writeBackup(value) {
      try {
        const storage = getStorage();
        if (!storage) return false;
        storage.setItem(`${key}.backup`, value);
        return true;
      } catch {
        return false;
      }
    },
  };
}
