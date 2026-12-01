import {
  createDefaultRecord, describeResult, normalizeRecord, recordLevelResult, resetProgress, updateSettings,
} from '../domain/progress.js';
import { createArcadeStorage } from '../services/arcadeStorage.js';

/*
  The Arcade's single source of state: the progress record plus two facts for the UI.
    persistent — the last read or write reached browser storage (false → progress lasts for this visit only)
    recovered  — saved data existed but could not be read, so the Arcade started fresh
  Snapshots are immutable and replaced on every change, which is what useSyncExternalStore needs.
  Saved text is only ever parsed as JSON and normalised; nothing from storage reaches the DOM as HTML.
*/
export function createArcadeStore(storage = createArcadeStorage()) {
  const listeners = new Set();
  let snapshot = load();

  function load() {
    const { available, value } = storage.read();
    if (value === null) return { record: createDefaultRecord(), persistent: available, recovered: false };

    let parsed;
    try { parsed = JSON.parse(value); } catch { parsed = undefined; } // unreadable text is handled as "recovered" below
    const { record, recovered } = normalizeRecord(parsed);
    // Replace unreadable data once, so the visitor sees the notice on this visit only.
    const persistent = recovered ? storage.write(JSON.stringify(record)) : available;
    return { record, persistent, recovered };
  }

  const emit = () => { for (const listener of listeners) listener(); };

  function commit(record) {
    if (record === snapshot.record) return;
    snapshot = { ...snapshot, record, persistent: storage.write(JSON.stringify(record)) };
    emit();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setSound: (on) => commit(updateSettings(snapshot.record, { sound: on })),
    setReducedMotion: (on) => commit(updateSettings(snapshot.record, { reducedMotion: on })),
    setSlowBelt: (on) => commit(updateSettings(snapshot.record, { slowBelt: on })),
    /* result: { stars, bests } — see domain/progress.js. Returns what the result changed, for the results screen. */
    recordLevelResult(gameId, levelId, result) {
      const before = snapshot.record;
      commit(recordLevelResult(before, gameId, levelId, result));
      return describeResult(before, snapshot.record, gameId, levelId, result);
    },
    resetProgress: () => commit(resetProgress(snapshot.record)),
    /* Another tab changed the saved record: read it again. */
    reload() {
      snapshot = load();
      emit();
    },
  };
}
