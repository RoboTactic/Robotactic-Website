import { useEffect, useState } from 'react';
import { LEAGUE_BUILD_ENABLED, leagueVisible } from './leagueFeature';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

// One check per page load, shared by every League entry point. Fails safe: any error means "not available".
let check = null;
function availability() {
  if (!check) {
    check = fetch(`${API_BASE_URL}/arcade/league/availability`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data?.available === true, () => false);
  }
  return check;
}

// true: show the League; false: hide it; null: still checking (render nothing League-related yet).
export function useLeagueAvailable() {
  const [available, setAvailable] = useState(LEAGUE_BUILD_ENABLED ? null : false);
  useEffect(() => {
    if (!LEAGUE_BUILD_ENABLED) return undefined;
    let active = true;
    availability().then((value) => { if (active) setAvailable(leagueVisible(LEAGUE_BUILD_ENABLED, value)); });
    return () => { active = false; };
  }, []);
  return available;
}
