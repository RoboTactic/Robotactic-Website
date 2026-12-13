import { LeagueApiError, playLeagueRound, viewLeagueRound } from './leagueApi.js';

/*
  One competitive round on this device: the server's latest response, and the actions on their way.
  - Batches go one at a time, in order. Each is numbered when it leaves, from the last number the
    server confirmed, so a refused batch never leaves a gap for the next one.
  - A lost reply (offline, busy) is resolved by reading the round back: if the server already applied
    the batch, its view is taken; if not, the batch is sent again (at most RETRIES times).
  - A refused action (bad_action) reads the round back and reports `rejected`; the server's view stays
    the truth. An ended, expired or unknown round stops the client: every later send fails with it.
  - The round trip of each request is sent with the next one (the server uses the smallest, capped).
  Nothing here holds a score: results come only from the server's response.
*/
export const RETRIES = 3;
const TRANSIENT = new Set(['offline', 'storage_busy', 'unavailable', 'rate_limited']);
export const TERMINAL = new Set(['round_expired', 'round_not_found', 'round_complete', 'player_not_found', 'round_invalid', 'too_many_actions']);
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export function createLeagueRound(opening, {
  api = { play: playLeagueRound, view: viewLeagueRound }, now = () => performance.now(), backoffMs = (attempt) => 300 * 2 ** attempt,
} = {}) {
  const roundId = opening.roundId;
  let latest = opening;
  let rttMs = null;
  let stopped = null;
  let queue = Promise.resolve();
  const listeners = new Set();
  const take = (response) => {
    // League fields (attempts, expiry) come with the opening and views; keep them across plays.
    latest = { ...response, league: { ...latest.league, ...response.league } };
    for (const listener of listeners) listener(latest);
    return latest;
  };
  const notice = (kind) => { for (const listener of listeners) listener(latest, null, kind); };
  const stop = (error) => { stopped = error; for (const listener of listeners) listener(latest, error); throw error; };

  async function readBack() {
    for (let attempt = 0; ; attempt += 1) {
      try { return await api.view(roundId); } catch (error) {
        if (TERMINAL.has(error.code) || attempt >= RETRIES || !TRANSIENT.has(error.code)) throw error;
        await wait(backoffMs(attempt));
      }
    }
  }

  async function deliver(fields) {
    if (stopped) throw stopped;
    const first = latest.n + 1;
    const actions = fields.map((action, i) => ({ ...action, n: first + i }));
    const last = first + actions.length - 1;
    for (let attempt = 0; ; attempt += 1) {
      const started = now();
      try {
        const response = await api.play(roundId, actions, rttMs);
        rttMs = Math.max(0, Math.round(now() - started));
        return take(response);
      } catch (error) {
        if (TERMINAL.has(error.code)) return stop(error);
        if (error.code === 'bad_action' || error.code === 'out_of_order' || error.code === 'replayed_action' || TRANSIENT.has(error.code)) {
          if (TRANSIENT.has(error.code)) await wait(backoffMs(attempt));
          let view;
          try { view = await readBack(); } catch (readError) { return stop(readError); }
          if (view.n >= last) return take(view); // it was applied: the reply was lost
          if (error.code === 'bad_action') { take(view); notice('rejected'); throw Object.assign(new LeagueApiError('bad_action', 422), { rejected: true }); }
          if (view.n !== latest.n) { take(view); throw Object.assign(new LeagueApiError('out_of_order', 409), { rejected: true }); }
          if (attempt >= RETRIES) return stop(error);
          continue; // not applied: send the same batch again
        }
        return stop(error);
      }
    }
  }

  return {
    roundId,
    get latest() { return latest; },
    get stopped() { return stopped; },
    /* Queues one batch of actions (without numbers). → the server's response after it. */
    send(fields) {
      const result = queue.then(() => deliver(fields));
      queue = result.catch(() => {});
      return result;
    },
    /* Reads the round again (after a reload or a lost connection). */
    async refresh() { return take(await readBack()); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
