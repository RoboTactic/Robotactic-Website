/*
  When a Classic shift's moving belt may run (D26, reusing the shared timer rules): only on the
  timed levels (Engineer, Expert), once the shift has started and until it ends, and never while
  Pause (or the leave confirmation) is open, Settings is open or the tab is hidden. A hidden tab
  opens Pause, and Pause stays open when the tab is visible again, so the belt restarts only when
  the player chooses Resume: never by itself. Plain functions, so they can be tested without React.
*/
export function beltRunning({ belt, started, finished, paused, settingsOpen, hidden }) {
  return belt === 'auto' && Boolean(started) && !finished && !paused && !settingsOpen && !hidden;
}

/* The pause mode after the tab's visibility changes: hidden opens Pause (unless a pause or leave
   window is already open); becoming visible again changes nothing. */
export function pauseModeOnVisibility(mode, { hidden, started, finished }) {
  return hidden && started && !finished ? (mode ?? 'pause') : mode;
}
