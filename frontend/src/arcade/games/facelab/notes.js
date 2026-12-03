/*
  Face Lab notes (D11a, D11a-1): the player's own ✕ / ✓ marks on options. Pure functions.
  Each option holds one state: none → ✕ (ruled out) → ✓ (possible) → none. Within one face-part
  category only one option may hold ✓: a new ✓ moves it there. ✕ marks are never limited.
  Notes stay in this browser tab (services/faceLabSession.js) and are never sent anywhere.
*/
export const NOTE_STATES = Object.freeze(['none', 'x', 'check']);
const NEXT = Object.freeze({ none: 'x', x: 'check', check: 'none' });

export const noteOf = (notes, part, option) => notes?.[part]?.[option] ?? 'none';

export function cycleNote(notes, part, option) {
  const next = NEXT[noteOf(notes, part, option)];
  const row = { ...(notes[part] ?? {}) };
  if (next === 'check') for (const [other, state] of Object.entries(row)) if (state === 'check') delete row[other];
  if (next === 'none') delete row[option]; else row[option] = next;
  const result = { ...notes, [part]: row };
  if (!Object.keys(row).length) delete result[part];
  return result;
}

/* Rebuilds notes read back from storage: only the level's options, valid states, one ✓ per part. */
export function sanitizeNotes(parts, raw) {
  const notes = {};
  if (!raw || typeof raw !== 'object') return notes;
  for (const [part, options] of Object.entries(parts)) {
    const saved = raw[part];
    if (!saved || typeof saved !== 'object') continue;
    const row = {};
    let checked = false;
    for (const option of options) {
      const state = saved[option];
      if (state === 'x') row[option] = 'x';
      else if (state === 'check' && !checked) { row[option] = 'check'; checked = true; }
    }
    if (Object.keys(row).length) notes[part] = row;
  }
  return notes;
}
