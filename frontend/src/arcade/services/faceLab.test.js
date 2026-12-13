import test from 'node:test';
import assert from 'node:assert/strict';
import { FaceLabApiError, checkRobot, createRound, resumeRound } from './faceLabApi.js';
import { clearFaceLabRound, clearFaceLabRounds, readFaceLabRound, saveFaceLabRound } from './faceLabSession.js';

/* A fetch stand-in that records requests and answers with one scripted response. */
function fakeFetch(status, body, { fail = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (fail) throw new TypeError('Failed to fetch');
    return { ok: status >= 200 && status < 300, status, json: async () => (body === undefined ? Promise.reject(new Error('no json')) : body) };
  };
  return { calls, fetchImpl };
}

const ROUND = '0b6f9d2e-0c7a-4c55-9b1e-6a1f4f7f3c21';

test('Face Lab API: requests carry only the level, check number and robot indexes; responses are checked', async () => {
  const created = fakeFetch(201, { roundId: ROUND, startRobot: [0, 2, 1] });
  assert.deepEqual(await createRound('trainee', { fetchImpl: created.fetchImpl, base: '/api' }), { roundId: ROUND, startRobot: [0, 2, 1] });
  assert.equal(created.calls[0].url, '/api/arcade/face-lab/rounds');
  assert.equal(created.calls[0].init.method, 'POST');
  assert.equal(created.calls[0].init.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(created.calls[0].init.body), { level: 'trainee' });

  const checked = fakeFetch(200, { correct: 2 });
  assert.deepEqual(await checkRobot(ROUND, 3, [1, 1, 0], { fetchImpl: checked.fetchImpl, base: '/api' }), { correct: 2 });
  assert.equal(checked.calls[0].url, `/api/arcade/face-lab/rounds/${ROUND}/checks`);
  assert.deepEqual(JSON.parse(checked.calls[0].init.body), { checkNumber: 3, robot: [1, 1, 0] }, 'no notes, no other fields');

  const resumed = fakeFetch(200, { startRobot: [0, 0, 1], history: [{ robot: [1, 1, 0], correct: 2, extra: 'ignored' }] });
  assert.deepEqual(await resumeRound(ROUND, 'trainee', { fetchImpl: resumed.fetchImpl, base: '/api' }),
    { startRobot: [0, 0, 1], history: [{ robot: [1, 1, 0], correct: 2 }] });
  assert.equal(resumed.calls[0].url, `/api/arcade/face-lab/rounds/${ROUND}?level=trainee`);

  await assert.rejects(createRound('trainee', { fetchImpl: fakeFetch(201, { roundId: 'x', startRobot: [0] }).fetchImpl }), { code: 'unavailable' });
  await assert.rejects(checkRobot(ROUND, 1, [0, 0, 0], { fetchImpl: fakeFetch(200, { correct: '2' }).fetchImpl }), { code: 'unavailable' });
});

test('Face Lab API: errors become known codes; a network failure is offline; unknown codes are unavailable', async () => {
  for (const [status, body, code] of [
    [423, { code: 'check_limit', message: 'x' }, 'check_limit'], [410, { code: 'round_expired' }, 'round_expired'],
    [429, { code: 'too_fast' }, 'too_fast'], [503, { code: 'unavailable' }, 'unavailable'], [500, { message: 'Internal server error' }, 'unavailable'],
    [502, undefined, 'unavailable'], [418, { code: 'not_a_code' }, 'unavailable'],
  ]) {
    const error = await checkRobot(ROUND, 1, [0, 0, 0], { fetchImpl: fakeFetch(status, body).fetchImpl }).catch((caught) => caught);
    assert.ok(error instanceof FaceLabApiError);
    assert.equal(error.code, code, `${status}`);
    assert.equal(error.status, status);
  }
  await assert.rejects(createRound('trainee', { fetchImpl: fakeFetch(0, null, { fail: true }).fetchImpl }), { code: 'offline', status: 0 });
});

test('Face Lab tab storage: one round per level, unreadable entries ignored, Reset clears every level and nothing else', () => {
  const data = new Map([['robotactic-arcade', '{"version":1}'], ['other-key', 'x']]);
  const storage = {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
  const use = () => storage;
  saveFaceLabRound('trainee', { roundId: ROUND, notes: { eyes: { happy: 'x' } } }, use);
  saveFaceLabRound('expert', { roundId: ROUND, notes: {} }, use);
  assert.deepEqual(readFaceLabRound('trainee', use), { roundId: ROUND, notes: { eyes: { happy: 'x' } } });
  data.set('robotactic-arcade.face-lab.engineer', '{broken');
  assert.equal(readFaceLabRound('engineer', use), null);
  clearFaceLabRound('expert', use);
  assert.equal(readFaceLabRound('expert', use), null);
  clearFaceLabRounds(use);
  assert.deepEqual([...data.keys()].sort(), ['other-key', 'robotactic-arcade']);
  assert.equal(readFaceLabRound('trainee', () => { throw new Error('SecurityError'); }), null, 'blocked storage never throws');
  assert.doesNotThrow(() => clearFaceLabRounds(() => null));
});
