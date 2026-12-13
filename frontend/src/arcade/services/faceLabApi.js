/*
  Face Lab's server scanner (D12): the hidden robot lives only in the database. These calls send
  the level, a check number and the player's robot as option indexes, and get back only
  { roundId, startRobot }, { correct } or { startRobot, history }. Notes are never sent.
  Every failure becomes a FaceLabApiError with one of the API's codes, or 'offline' when the
  server could not be reached.
*/
const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export class FaceLabApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = 'FaceLabApiError';
    this.code = code;
    this.status = status;
  }
}

const KNOWN_CODES = new Set(['bad_request', 'origin_not_allowed', 'round_not_found', 'round_expired', 'check_conflict',
  'out_of_order', 'repeat_robot', 'round_solved', 'check_limit', 'too_fast', 'rate_limited', 'unavailable']);

async function request(path, { method = 'GET', body, fetchImpl = globalThis.fetch, base = API_BASE_URL } = {}) {
  let response;
  try {
    response = await fetchImpl(`${base}/arcade/face-lab${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new FaceLabApiError('offline');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = KNOWN_CODES.has(data?.code) ? data.code : 'unavailable';
    throw new FaceLabApiError(code, response.status);
  }
  return data;
}

const isIndexes = (value) => Array.isArray(value) && value.every((option) => Number.isInteger(option) && option >= 0);
const isUuid = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);

export async function createRound(level, options) {
  const data = await request('/rounds', { ...options, method: 'POST', body: { level } });
  if (!isUuid(data?.roundId) || !isIndexes(data?.startRobot)) throw new FaceLabApiError('unavailable');
  return { roundId: data.roundId, startRobot: data.startRobot };
}

export async function checkRobot(roundId, checkNumber, robot, options) {
  const data = await request(`/rounds/${encodeURIComponent(roundId)}/checks`, { ...options, method: 'POST', body: { checkNumber, robot } });
  if (!Number.isInteger(data?.correct) || data.correct < 0) throw new FaceLabApiError('unavailable');
  return { correct: data.correct };
}

export async function resumeRound(roundId, level, options) {
  const data = await request(`/rounds/${encodeURIComponent(roundId)}?level=${encodeURIComponent(level)}`, options);
  const history = Array.isArray(data?.history) ? data.history : null;
  if (!isIndexes(data?.startRobot) || !history || !history.every((entry) => isIndexes(entry?.robot) && Number.isInteger(entry?.correct))) {
    throw new FaceLabApiError('unavailable');
  }
  return { startRobot: data.startRobot, history: history.map(({ robot, correct }) => ({ robot, correct })) };
}
