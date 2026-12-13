import test from 'node:test';
import assert from 'node:assert/strict';
import { beltRunning, pauseModeOnVisibility } from './shiftClock.js';

const PLAYING = { belt: 'auto', started: true, finished: false, paused: false, settingsOpen: false, hidden: false };

test('D26: the moving belt runs only on timed levels, once started, until the shift ends, and never while paused, in Settings or hidden', () => {
  assert.equal(beltRunning(PLAYING), true);
  assert.equal(beltRunning({ ...PLAYING, belt: 'manual' }), false, 'Trainee has no moving belt');
  assert.equal(beltRunning({ ...PLAYING, started: false }), false, 'before Start shift');
  assert.equal(beltRunning({ ...PLAYING, finished: true }), false, 'after the shift');
  for (const flag of ['paused', 'settingsOpen', 'hidden']) assert.equal(beltRunning({ ...PLAYING, [flag]: true }), false, flag);
});

test('D26: a hidden tab opens Pause; the tab becoming visible again never resumes; only Resume (closing Pause) restarts the belt', () => {
  const run = (ui, mode) => beltRunning({ ...PLAYING, ...ui, paused: mode !== null });
  let mode = null;
  mode = pauseModeOnVisibility(mode, { hidden: true, started: true, finished: false });
  assert.equal(mode, 'pause', 'hidden: Pause opens');
  assert.equal(run({ hidden: true }, mode), false);
  mode = pauseModeOnVisibility(mode, { hidden: false, started: true, finished: false });
  assert.equal(mode, 'pause', 'visible again: still paused');
  assert.equal(run({ hidden: false }, mode), false, 'the belt does not restart by itself');
  mode = null; // Resume
  assert.equal(run({ hidden: false }, mode), true, 'Resume restarts it');
  // The leave confirmation stays as it is; nothing opens before the start or after the end.
  assert.equal(pauseModeOnVisibility('leave', { hidden: true, started: true, finished: false }), 'leave');
  assert.equal(pauseModeOnVisibility(null, { hidden: true, started: false, finished: false }), null);
  assert.equal(pauseModeOnVisibility(null, { hidden: true, started: true, finished: true }), null);
});
