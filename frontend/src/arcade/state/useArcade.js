import { useSyncExternalStore } from 'react';
import { createArcadeStore } from './arcadeStore.js';
import { ARCADE_STORAGE_KEY } from '../services/arcadeStorage.js';

/*
  React bindings for the Arcade store. The store is created on first use (when the lazy Arcade
  route mounts), so the rest of the site never reads Arcade storage.
*/
let store = null;

function getArcadeStore() {
  if (!store) {
    store = createArcadeStore();
    // Keep several open tabs in step: another tab saved or cleared the record.
    window.addEventListener('storage', (event) => {
      if (event.key === ARCADE_STORAGE_KEY || event.key === null) store.reload();
    });
  }
  return store;
}

/* → { record, persistent, recovered, actions } */
export function useArcade() {
  const arcade = getArcadeStore();
  const snapshot = useSyncExternalStore(arcade.subscribe, arcade.getSnapshot);
  return { ...snapshot, actions: arcade };
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const subscribeToMotionPreference = (onChange) => {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const readMotionPreference = () => window.matchMedia(REDUCED_MOTION_QUERY).matches;

/* The device asks for reduced motion (live: follows a change in the system setting). */
export const useSystemReducedMotion = () => useSyncExternalStore(subscribeToMotionPreference, readMotionPreference, () => false);

/* Motion is reduced when the visitor chose it in the Arcade settings or the device asks for it. */
export function useReducedMotion() {
  const { record } = useArcade();
  const system = useSystemReducedMotion();
  return record.settings.reducedMotion || system;
}
