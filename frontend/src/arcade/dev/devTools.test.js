import test from 'node:test';
import assert from 'node:assert/strict';
import { isArcadeDevToolsEnabled } from './devTools.js';

test('the developer test tool needs both the dev server and the explicit switch', () => {
  assert.equal(isArcadeDevToolsEnabled({ DEV: true, VITE_ARCADE_DEVTOOLS: 'true' }), true);
  for (const env of [
    { DEV: true }, // normal dev server visit
    { DEV: true, VITE_ARCADE_DEVTOOLS: 'false' },
    { DEV: true, VITE_ARCADE_DEVTOOLS: '1' },
    { DEV: false, VITE_ARCADE_DEVTOOLS: 'true' }, // production build, even if the variable leaks in
    { PROD: true, VITE_ARCADE_DEVTOOLS: 'true' },
    {}, undefined, null,
  ]) assert.equal(isArcadeDevToolsEnabled(env), false, JSON.stringify(env));
});
