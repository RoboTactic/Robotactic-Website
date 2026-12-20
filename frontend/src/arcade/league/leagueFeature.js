/*
  Whether the League's screens are shown (G.2 decision 4). Both must hold:
    - the public build flag VITE_ENABLE_LEAGUE is "true" (the deploy check requires it to equal ENABLE_LEAGUE, which
      declares the Worker's League), and
    - this server answers that its League is configured (GET /api/arcade/league/availability).
  Anything else, a failed or pending check included, hides every League screen and entry point: a partial
  configuration is never shown. Practice and every game's own pages are unaffected. Pure: tested on its own.
*/
export const LEAGUE_BUILD_ENABLED = import.meta.env?.VITE_ENABLE_LEAGUE === 'true';

/*
  What a game sheet opens as. While the competition is running, play counts by default: no one has to choose the League
  first. A choice (the address's ?mode=, or the last one of this visit) wins. `available` is null while it is checked.
*/
export function arcadeMode(choice, { available, open }) {
  if (available === false || choice === 'practice') return 'practice';
  if (available === null || choice === 'league') return 'league'; // pending: the League side shows "Loading…"
  return open ? 'league' : 'practice';
}

export function leagueVisible(buildEnabled, available) {
  return buildEnabled === true && available === true;
}
