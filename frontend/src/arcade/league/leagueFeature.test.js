import test from 'node:test';
import assert from 'node:assert/strict';
import { leagueVisible } from './leagueFeature.js';

// G.2 decision 4: League screens only with the build flag on AND the server configured; anything else hides them.
test('shown only when the build flag is on and the server answers available', () => {
  assert.equal(leagueVisible(true, true), true);
  assert.equal(leagueVisible(false, true), false, 'build flag off (missing or disabled configuration)');
  assert.equal(leagueVisible(true, false), false, 'flag on but the server is not configured (mismatch)');
  assert.equal(leagueVisible(true, null), false, 'still checking or the check failed');
  assert.equal(leagueVisible(undefined, undefined), false);
});
