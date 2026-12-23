/*
  The Arcade's background music as data: a slow 16-bar loop in E minor / G major, the key the game
  cues and Robo Recall's four signal tones belong to, so they sit together. Pure, no browser APIs.
  Each note: { voice, midi, at, length, level } — `at` and `length` in beats from the bar's start.
*/
export const BPM = 88;
export const BEATS_PER_BAR = 4;
export const BARS = 16;

/* One chord per bar: a bass note and the three notes above it. */
const EM = { bass: 40, tones: [59, 64, 67] };
const C = { bass: 48, tones: [60, 64, 67] };
const G = { bass: 43, tones: [59, 62, 67] };
const D = { bass: 50, tones: [57, 62, 66] };
const AM = { bass: 45, tones: [57, 60, 64] };
const CHORDS = [EM, C, G, D, EM, C, AM, D, C, G, AM, EM, C, G, D, D];

/* The melody's steps in eighth notes: which chord tone sounds (null = rest). The rests move from bar
   to bar and the last bar of each four is almost empty, so the loop breathes and does not nag. */
const MELODY = [
  [0, null, 1, 2, null, 1, null, 2],
  [null, 2, null, 1, 0, null, 2, null],
  [0, 1, null, 2, null, null, 1, null],
  [2, null, null, null, 1, null, null, null],
];

/* calm: only the soft chords and bass, for a game the player follows by ear (Robo Recall). */
export function barNotes(bar, { calm = false } = {}) {
  const index = bar % BARS;
  const { bass, tones } = CHORDS[index];
  const notes = tones.map((midi) => ({ voice: 'pad', midi, at: 0, length: 4, level: 0.028 }));
  notes.push({ voice: 'bass', midi: bass, at: 0, length: 1.8, level: 0.07 });
  notes.push({ voice: 'bass', midi: bass, at: 2.5, length: 1.2, level: 0.05 });
  if (calm) return notes;
  MELODY[index % MELODY.length].forEach((tone, step) => {
    if (tone === null) return;
    notes.push({ voice: 'pluck', midi: tones[tone] + 12, at: step / 2, length: 0.9, level: step % 4 === 0 ? 0.06 : 0.045 });
  });
  for (const at of [1, 3]) notes.push({ voice: 'tick', midi: 0, at, length: 0.1, level: 0.02 });
  return notes;
}
