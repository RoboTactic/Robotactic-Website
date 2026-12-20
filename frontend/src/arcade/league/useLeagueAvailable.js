import { useEffect, useState } from 'react';
import { LEAGUE_BUILD_ENABLED, leagueVisible } from './leagueFeature';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

const NO_DATES = Object.freeze({ startsAt: null, endsAt: null });
const OFF = Object.freeze({ available: false, open: false, ...NO_DATES });
const PENDING = Object.freeze({ available: null, open: false, ...NO_DATES });

// One check per page load, shared by every League entry point. Fails safe: any error means "not available".
let check = null;
function availability() {
  if (!check) {
    check = fetch(`${API_BASE_URL}/arcade/league/availability`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => ({ available: data?.available === true, open: data?.available === true && data.open === true, startsAt: data?.startsAt ?? null, endsAt: data?.endsAt ?? null }), () => OFF);
  }
  return check;
}

// { available, open, startsAt, endsAt }. available: true shows the League, false hides it, null is still checking.
// open: the competition is running, so play counts. startsAt, endsAt: its dates (ISO) or null.
export function useLeague() {
  const [state, setState] = useState(LEAGUE_BUILD_ENABLED ? PENDING : OFF);
  useEffect(() => {
    if (!LEAGUE_BUILD_ENABLED) return undefined;
    let active = true;
    availability().then((value) => { if (active) setState({ ...value, available: leagueVisible(LEAGUE_BUILD_ENABLED, value.available) }); });
    return () => { active = false; };
  }, []);
  return state;
}
export const useLeagueAvailable = () => useLeague().available;
