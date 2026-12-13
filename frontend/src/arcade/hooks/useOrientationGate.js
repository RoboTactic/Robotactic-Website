import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  choosePortraitPlay, gateShows, getOrientationSnapshot, getServerOrientationSnapshot, subscribeOrientation,
} from '../services/orientation.js';

/*
  The rotate screen for one game screen (D13, D13b). `active` is true while a phone is held in
  portrait during a round (`enabled` is false once the round is over, so results are never
  covered). Each game treats `active` like a hidden tab: its timers and inputs stop. When the
  player turns back to landscape during a round, `onReturn` runs once — the games open their
  Pause dialog there, with Resume focused, and never resume by themselves (D13b).
*/
export function useOrientationGate({ enabled = true, inProgress = false, onReturn } = {}) {
  const view = useSyncExternalStore(subscribeOrientation, getOrientationSnapshot, getServerOrientationSnapshot);
  const active = enabled && gateShows(view);
  const previous = useRef(active);
  const latestReturn = useRef(onReturn);
  latestReturn.current = onReturn;
  useEffect(() => {
    if (previous.current && !active && inProgress) latestReturn.current?.();
    previous.current = active;
  }, [active, inProgress]);
  return { active, playInPortrait: choosePortraitPlay };
}
