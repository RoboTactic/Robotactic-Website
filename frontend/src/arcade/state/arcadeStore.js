import {
  createDefaultRecord, describeResult, normalizeRecord, recordLevelResult, resetProgress, updateSettings,
} from '../domain/progress.js';
import { createArcadeStorage } from '../services/arcadeStorage.js';
import { clearFaceLabRounds } from '../services/faceLabSession.js';
import { playCue } from '../services/sound.js';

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
    // Copy unreadable data to the backup key first; replace it only once that copy is saved,
    // so the visitor sees the notice on this visit only and nothing is lost unseen.
    const persistent = recovered
      ? storage.writeBackup(value) && storage.write(JSON.stringify(record))
      : available;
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
    /* Turning sound on plays a short chime at once, so the visitor hears that it works. */
    setSound(on) {
      commit(updateSettings(snapshot.record, { sound: on }));
      if (on) playCue('match');
    },
    setMusic: (on) => commit(updateSettings(snapshot.record, { music: on })),
    setReducedMotion: (on) => commit(updateSettings(snapshot.record, { reducedMotion: on })),
    setSlowBelt: (on) => commit(updateSettings(snapshot.record, { slowBelt: on })),
    setOneRobot: (on) => commit(updateSettings(snapshot.record, { oneRobot: on })),
    /* result: { stars, bests } — see domain/progress.js. Returns what the result changed, for the results screen. */
    recordLevelResult(gameId, levelId, result) {
      const before = snapshot.record;
      commit(recordLevelResult(before, gameId, levelId, result));
      return describeResult(before, snapshot.record, gameId, levelId, result);
    },
    /* Also clears every saved Face Lab round and its notes in this tab (D23, D11a-1). */
    resetProgress() {
      commit(resetProgress(snapshot.record));
      clearFaceLabRounds();
    },
    /* Another tab changed the saved record: read it again. */
    reload() {
      snapshot = load();
      emit();
    },
  };
}
