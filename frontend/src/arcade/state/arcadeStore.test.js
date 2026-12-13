import test from 'node:test';
import assert from 'node:assert/strict';
import { createArcadeStore } from './arcadeStore.js';
import { ARCADE_STORAGE_KEY, createArcadeStorage } from '../services/arcadeStorage.js';
import { createDefaultRecord, getLevelStates, getTotalStars } from '../domain/progress.js';

/* A Web Storage stand-in: a Map, optionally failing on read or write. */
function memoryStorage({ failRead = false, failWrite = false } = {}) {
  const data = new Map();
  return {
    data,
    getItem(key) { if (failRead) throw new Error('SecurityError'); return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { if (failWrite) throw new Error('QuotaExceededError'); data.set(key, String(value)); },
  };
}
const storeOver = (storage) => createArcadeStore(createArcadeStorage({ getStorage: () => storage }));
const saved = (storage) => JSON.parse(storage.data.get(ARCADE_STORAGE_KEY));

test('first visit: defaults, nothing written until something changes, and changes are saved', () => {
  const storage = memoryStorage();
  const store = storeOver(storage);
  assert.deepEqual(store.getSnapshot(), { record: createDefaultRecord(), persistent: true, recovered: false });
  assert.equal(storage.data.size, 0);

  store.setSound(true);
  store.recordLevelResult('robo-pairs', 'trainee', { stars: 2 });
  assert.equal(saved(storage).settings.sound, true);
  assert.equal(saved(storage).progress['robo-pairs'].trainee.stars, 2);
});

test('progress and settings survive a reload (a new store over the same storage)', () => {
  const storage = memoryStorage();
  const first = storeOver(storage);
  first.recordLevelResult('face-lab', 'trainee', { stars: 1 });
  first.recordLevelResult('face-lab', 'engineer', { stars: 3 });
  first.setReducedMotion(true);

  const second = storeOver(storage).getSnapshot();
  assert.equal(second.recovered, false);
  assert.equal(second.record.settings.reducedMotion, true);
  assert.deepEqual(getLevelStates(second.record, 'face-lab').map((l) => l.status), ['completed', 'completed', 'open', 'locked', 'locked']);
  assert.equal(getTotalStars(second.record), 4);
});

test('corrupted saved text starts fresh, is reported once, and is replaced', () => {
  for (const text of ['{not json', '"just a string"', '[]', '{"version":99}', '']) {
    const storage = memoryStorage();
    storage.data.set(ARCADE_STORAGE_KEY, text);
    const snapshot = storeOver(storage).getSnapshot();
    assert.equal(snapshot.recovered, true, text);
    assert.deepEqual(snapshot.record, createDefaultRecord());
    assert.deepEqual(saved(storage), createDefaultRecord(), 'the unreadable text is replaced');
    assert.equal(storeOver(storage).getSnapshot().recovered, false, 'the next visit is clean');
  }
});

test('storage that throws on read keeps the Arcade working in memory and says so', () => {
  const store = storeOver(memoryStorage({ failRead: true, failWrite: true }));
  assert.equal(store.getSnapshot().persistent, false);
  store.recordLevelResult('robo-factory', 'trainee', { stars: 3 });
  assert.equal(getTotalStars(store.getSnapshot().record), 3, 'progress still counts for this visit');
  assert.equal(store.getSnapshot().persistent, false);
});

test('a missing storage object and a full quota are both reported as not saved', () => {
  const missing = createArcadeStore(createArcadeStorage({ getStorage: () => null }));
  assert.equal(missing.getSnapshot().persistent, false);

  const full = storeOver(memoryStorage({ failWrite: true }));
  assert.equal(full.getSnapshot().persistent, true, 'reading works');
  full.setSound(true);
  assert.equal(full.getSnapshot().persistent, false, 'the failed write is reported');
  assert.equal(full.getSnapshot().record.settings.sound, true);
});

test('listeners hear changes, no-op actions do not notify, and unsubscribe works', () => {
  const store = storeOver(memoryStorage());
  let calls = 0;
  const stop = store.subscribe(() => { calls += 1; });
  const before = store.getSnapshot();
  store.setSound(false); // already off
  store.recordLevelResult('robo-pairs', 'expert', { stars: 3 }); // locked
  assert.equal(calls, 0);
  assert.equal(store.getSnapshot(), before, 'the snapshot keeps its identity when nothing changed');

  store.resetProgress(); // progress already empty, but reset always writes a fresh progress object
  store.setSound(true);
  assert.ok(calls >= 1);
  stop();
  const after = calls;
  store.setSound(false);
  assert.equal(calls, after);
});

test('reload picks up a change saved by another tab', () => {
  const storage = memoryStorage();
  const tabA = storeOver(storage);
  const tabB = storeOver(storage);
  tabA.recordLevelResult('robo-factory', 'trainee', { stars: 2 });
  assert.equal(getTotalStars(tabB.getSnapshot().record), 0);
  tabB.reload();
  assert.equal(getTotalStars(tabB.getSnapshot().record), 2);
});

test('unreadable saved text is copied to the backup key before it is replaced', () => {
  const storage = memoryStorage();
  storage.data.set(ARCADE_STORAGE_KEY, '{not json');
  storeOver(storage);
  assert.equal(storage.data.get(`${ARCADE_STORAGE_KEY}.backup`), '{not json');
  assert.deepEqual(saved(storage), createDefaultRecord());

  // When the backup cannot be written, the unreadable text is left in place.
  const full = memoryStorage();
  full.data.set(ARCADE_STORAGE_KEY, '{not json');
  const setItem = full.setItem.bind(full);
  full.setItem = (key, value) => { if (key.endsWith('.backup')) throw new Error('QuotaExceededError'); setItem(key, value); };
  const snapshot = storeOver(full).getSnapshot();
  assert.equal(snapshot.recovered, true);
  assert.equal(snapshot.persistent, false);
  assert.equal(full.data.get(ARCADE_STORAGE_KEY), '{not json');
});
