/*
  The Arcade developer test tool is opt-in twice over:
    1. only on the local dev server (import.meta.env.DEV is true), and
    2. only when explicitly switched on: VITE_ARCADE_DEVTOOLS=true npm run dev
  Production builds set DEV to false, so the tool and its code are removed from the bundle.
*/
export const isArcadeDevToolsEnabled = (env) => env?.DEV === true && env?.VITE_ARCADE_DEVTOOLS === 'true';
