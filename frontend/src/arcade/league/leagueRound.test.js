/*
  The League round client (stage E): order, numbering, lost replies, refused actions and stopped rounds,
  against a fake server that keeps n the way the real one does.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { LeagueApiError } from './leagueApi.js';
import { createLeagueRound } from './leagueRound.js';

const opening = { roundId: '00000000-0000-4000-8000-000000000001', n: 0, done: false, view: { moves: 0 }, league: { status: 'open', attemptsLeft: 4 } };

/* A server that applies numbered batches; `faults` returns an error code (or 'lost': applied, reply lost) per call. */
function fakeServer({ faults = () => null, refuse = () => false } = {}) {
  const server = { n: 0, batches: [], calls: 0, rtts: [] };
  const view = () => ({ roundId: opening.roundId, n: server.n, done: server.n >= 100, view: { moves: server.n } });
  server.api = {
    async play(_id, actions, rttMs) {
      server.calls += 1;
      server.rtts.push(rttMs);
      const fault = faults(server.calls, actions);
      if (fault && fault !== 'lost') throw new LeagueApiError(fault);
      if (actions[0].n <= server.n) throw new LeagueApiError('replayed_action', 409);
      if (actions[0].n !== server.n + 1) throw new LeagueApiError('out_of_order', 409);
      if (refuse(actions)) throw new LeagueApiError('bad_action', 422);
      server.n = actions.at(-1).n;
      server.batches.push(actions);
      if (fault === 'lost') throw new LeagueApiError('offline');
      return view();
    },
    async view() { return view(); },
  };
  return server;
}
const fast = { backoffMs: () => 0, now: (() => { let t = 0; return () => (t += 7); })() };

test('batches go in order, numbered from what the server confirmed, with the last round trip', async () => {
  const server = fakeServer();
  const client = createLeagueRound(opening, { api: server.api, ...fast });
  await Promise.all([client.send([{ type: 'a' }]), client.send([{ type: 'b' }, { type: 'c' }]), client.send([{ type: 'd' }])]);
  assert.deepEqual(server.batches.map((batch) => batch.map((action) => `${action.n}${action.type}`)), [['1a'], ['2b', '3c'], ['4d']]);
  assert.equal(client.latest.n, 4);
  assert.equal(server.rtts[0], null, 'no round trip before the first reply');
  assert.ok(server.rtts.slice(1).every((value) => Number.isInteger(value) && value >= 0));
  assert.equal(client.latest.league.attemptsLeft, 4, 'the opening’s League fields are kept');
});

test('a lost reply is resolved by reading the round back: never applied twice', async () => {
  const server = fakeServer({ faults: (call) => (call === 2 ? 'lost' : null) });
  const client = createLeagueRound(opening, { api: server.api, ...fast });
  await client.send([{ type: 'a' }]);
  const response = await client.send([{ type: 'b' }]);
  assert.equal(response.n, 2);
  assert.equal(server.batches.length, 2);
  await client.send([{ type: 'c' }]);
  assert.deepEqual(server.batches.map((batch) => batch[0].n), [1, 2, 3]);
});

test('offline before arriving: the same batch is sent again', async () => {
  const server = fakeServer({ faults: (call) => (call <= 2 ? 'offline' : null) });
  const client = createLeagueRound(opening, { api: server.api, ...fast });
  const response = await client.send([{ type: 'a' }]);
  assert.equal(response.n, 1);
  assert.equal(server.calls, 3);
});

test('a refused action keeps the server’s view; the next batch is numbered without a gap', async () => {
  const server = fakeServer({ refuse: (actions) => actions[0].type === 'bad' });
  const client = createLeagueRound(opening, { api: server.api, ...fast });
  const notices = [];
  client.subscribe((_latest, _error, kind) => { if (kind) notices.push(kind); });
  await client.send([{ type: 'a' }]);
  await assert.rejects(client.send([{ type: 'bad' }]), (error) => error.code === 'bad_action' && error.rejected);
  await client.send([{ type: 'b' }]);
  assert.deepEqual(server.batches.map((batch) => `${batch[0].n}${batch[0].type}`), ['1a', '2b']);
  assert.deepEqual(notices, ['rejected']);
});

test('an expired round stops the client and tells its listeners', async () => {
  const server = fakeServer({ faults: (call) => (call === 2 ? 'round_expired' : null) });
  const client = createLeagueRound(opening, { api: server.api, ...fast });
  const errors = [];
  client.subscribe((_latest, error) => { if (error) errors.push(error.code); });
  await client.send([{ type: 'a' }]);
  await assert.rejects(client.send([{ type: 'b' }]), /round_expired/);
  await assert.rejects(client.send([{ type: 'c' }]), /round_expired/);
  assert.deepEqual(errors, ['round_expired']);
  assert.equal(client.stopped.code, 'round_expired');
});

test('offline for good: after the retries the client stops instead of guessing', async () => {
  const server = fakeServer({ faults: () => 'offline' });
  server.api.view = async () => { throw new LeagueApiError('offline'); };
  const client = createLeagueRound(opening, { api: server.api, ...fast });
  await assert.rejects(client.send([{ type: 'a' }]), /offline/);
  assert.equal(client.stopped.code, 'offline');
});
