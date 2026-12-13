import { TRAINEE_AUTO_MOVE_MS } from './rules.js';

/*
  Trainee's automatic move: once the right part is fitted, the belt moves on by itself after
  TRAINEE_AUTO_MOVE_MS. The pending move lives in the game state (rules.js: state.autoMove); this
  file only decides when it may run and times it, without React, so it can be tested with a fake
  clock (traineeBelt.test.js) and used as is by the screen.
*/

/* The pending move while the belt may move: not paused, Settings closed, the tab visible, the shift on. */
export function pendingAutoMove(state, { paused = false, settingsOpen = false, hidden = false } = {}) {
  if (state.belt !== 'manual' || state.phase !== 'playing' || paused || settingsOpen || hidden) return null;
  return state.autoMove;
}

/*
  One timeout at a time for the pending move. sync(pending, onDue) is called whenever the pending
  move may have changed:
    - the same pending move as before: nothing changes (a tap on an empty tray keeps the wait going);
    - a new one (the right part fitted again, or Resume after a pause): a fresh full wait starts;
    - none (a wrong part, a move, pause, Settings, a hidden tab): the wait stops.
  When the wait is over, onDue(pending) is called once; the reducer then ignores it if the belt
  has already moved for that step.
*/
export function createAutoMoveTimer({ schedule = (fn, ms) => window.setTimeout(fn, ms), cancel = (handle) => window.clearTimeout(handle) } = {}) {
  let handle = null;
  let current = null;
  const stop = () => {
    if (handle !== null) cancel(handle);
    handle = null;
    current = null;
  };
  return {
    sync(pending, onDue) {
      if (pending === current) return;
      stop();
      if (!pending) return;
      current = pending;
      handle = schedule(() => { handle = null; onDue(pending); }, TRAINEE_AUTO_MOVE_MS);
    },
    stop,
  };
}
