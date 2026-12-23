import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BARS, BEATS_PER_BAR, barNotes } from './musicScore.js';

const KEY = new Set([7, 9, 11, 0, 2, 4, 6]); // G major / E minor
const bars = Array.from({ length: BARS }, (_, bar) => barNotes(bar));

test('every note of the music is in the key of the game sounds and starts inside its bar', () => {
  for (const note of bars.flat()) {
    if (note.voice !== 'tick') assert.ok(KEY.has(note.midi % 12), `midi ${note.midi}`);
    assert.ok(note.at >= 0 && note.at < BEATS_PER_BAR && note.length > 0);
  }
});

test('the music stays well under the game sounds, even if every note of a bar met at its peak', () => {
  for (const notes of bars) assert.ok(notes.reduce((sum, note) => sum + note.level, 0) < 0.55);
  for (const note of bars.flat()) assert.ok(note.level <= 0.07);
});

test('calm music keeps only the chords and bass, so Robo Recall’s signals are never confused with a melody', () => {
  for (let bar = 0; bar < BARS; bar += 1) {
    const voices = new Set(barNotes(bar, { calm: true }).map((note) => note.voice));
    assert.deepEqual([...voices].sort(), ['bass', 'pad']);
  }
});

test('the loop comes round to its first bar', () => {
  assert.deepEqual(barNotes(BARS), barNotes(0));
});
