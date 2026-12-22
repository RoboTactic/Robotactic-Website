/*
  The League's server calls (RELEASE-PLAN.md stages C–E): the player on this device
  (/api/arcade/players) and competitive rounds (/api/arcade/league). The device is the HttpOnly
  rt_player cookie, which the browser sends itself; nothing here reads or stores it.
  The screens never send a score, a result or a time the server trusts: only actions, and the round
  trip of the previous request (which can only lower the player's own network correction).
  Every failure is a LeagueApiError with one of the API's codes, or 'offline' when the server could
  not be reached.
*/
const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export class LeagueApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = 'LeagueApiError';
    this.code = code;
    this.status = status;
  }
}

const KNOWN_CODES = new Set([
  'bad_request', 'origin_not_allowed', 'nickname_invalid', 'nickname_taken', 'already_registered', 'device_has_player',
  'player_not_found', 'restore_failed', 'rate_limited', 'unavailable', 'competition_closed', 'attempts_exhausted',
  'unknown_game', 'unknown_level', 'round_not_found', 'round_expired', 'round_complete', 'replayed_action', 'out_of_order',
  'bad_action', 'too_many_actions', 'content_unavailable', 'not_configured', 'storage_full', 'storage_busy',
  'counter_missing', 'round_invalid', 'too_many_rounds',
]);

async function request(path, { method = 'GET', body, fetchImpl = globalThis.fetch, base = API_BASE_URL } = {}) {
  let response;
  try {
    response = await fetchImpl(`${base}/arcade${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new LeagueApiError('offline');
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new LeagueApiError(KNOWN_CODES.has(data?.code) ? data.code : 'unavailable', response.status);
  return data;
}

const isUuid = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const isRound = (data) => isUuid(data?.roundId) && Number.isInteger(data?.n) && typeof data?.done === 'boolean' && data?.view && typeof data.view === 'object';
const round = (data) => { if (!isRound(data)) throw new LeagueApiError('unavailable'); return data; };

/* ── The player (stage C) ── */
export const currentPlayer = (options) => request('/players/me', options).then((data) => data.player);
export const createPlayer = (nickname, options) => request('/players', { ...options, method: 'POST', body: { nickname } });
export const restorePlayer = (nickname, playerCode, options) => request('/players/restore', { ...options, method: 'POST', body: { nickname, playerCode } }).then((data) => data.player);

/* ── Leaderboards (migration 033): one game ranked by its total (each player's best result at each level, added up), live
   until the closing copy; `you` is this device's player's row ── */
export const leagueBoard = (game, options) => request(`/league/game-board?game=${encodeURIComponent(game)}`, options);
/* This device's player's own overall standing in a game, ranked live like the boards (status no_player: none here). */
export const leagueStanding = (game, options) => request(`/league/standing?game=${encodeURIComponent(game)}`, options);
/* This device's player's own card (best place, today, streak, perfect rounds), or null without a player. */
export const leagueMe = (options) => request('/league/me', options).then((data) => data.player);
/* The official results of a game (F-2a): its podium once final, else podium null. */
export const leagueFinal = (game, options) => request(`/league/final?game=${encodeURIComponent(game)}`, options);

/* ── Competitive rounds (stage D) ── */
export const leagueStatus = (options) => request('/league/status', options);
export const openLeagueRound = (game, level, options) => request('/league/rounds', { ...options, method: 'POST', body: { game, level } }).then(round);
export const viewLeagueRound = (roundId, options) => request(`/league/rounds/${encodeURIComponent(roundId)}`, options).then(round);
export const playLeagueRound = (roundId, actions, rttMs, options) => request(`/league/rounds/${encodeURIComponent(roundId)}/actions`, {
  ...options, method: 'POST', body: rttMs === null || rttMs === undefined ? { actions } : { actions, rttMs },
}).then(round);
