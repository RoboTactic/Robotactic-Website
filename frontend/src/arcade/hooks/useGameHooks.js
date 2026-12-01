import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createStopwatch, readStopwatch, startStopwatch, stopStopwatch } from '../services/stopwatch';
import { playCue } from '../services/sound';
import { useArcade } from '../state/useArcade';

/* Shared by the Arcade layout and game screens: the settings dialog (open state and opener). */
export const ArcadeShellContext = createContext({ settingsOpen: false, openSettings: () => {} });
export const useArcadeShell = () => useContext(ArcadeShellContext);

/* Plays a cue only when the visitor has turned sound on. */
export function useArcadeSound() {
  const { record } = useArcade();
  const enabled = record.settings.sound;
  return useCallback((name) => { if (enabled) playCue(name); }, [enabled]);
}

/*
  Game clock. Runs only while `running` is true and refreshes the shown time twice a second.
  The interval is cleared whenever the clock stops and when the screen unmounts.
  read() gives the exact elapsed time (for saving a result).
*/
export function useStopwatch(running) {
  const watch = useRef(createStopwatch());
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!running) return undefined;
    watch.current = startStopwatch(watch.current, performance.now());
    const tick = window.setInterval(() => setElapsed(readStopwatch(watch.current, performance.now())), 500);
    return () => {
      window.clearInterval(tick);
      watch.current = stopStopwatch(watch.current, performance.now());
      setElapsed(readStopwatch(watch.current, performance.now()));
    };
  }, [running]);

  const read = useCallback(() => readStopwatch(watch.current, performance.now()), []);
  return { elapsed, read };
}

/* Live media query (e.g. the board's column count), following window resizes. */
export function useMediaQuery(query) {
  const subscribe = useCallback((onChange) => {
    const list = window.matchMedia(query);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/* True while the browser tab is hidden. */
const subscribeToVisibility = (onChange) => {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};
export const useDocumentHidden = () => useSyncExternalStore(subscribeToVisibility, () => document.hidden, () => false);
