/*
  Whether the League's screens are shown (G.2 decision 4). Both must hold:
    - the public build flag VITE_ENABLE_LEAGUE is "true" (the deploy check requires it to equal ENABLE_LEAGUE, which
      declares the Worker's League), and
    - this server answers that its League is configured (GET /api/arcade/league/availability).
  Anything else, a failed or pending check included, hides every League screen and entry point: a partial
  configuration is never shown. Practice and every game's own pages are unaffected. Pure: tested on its own.
*/
export const LEAGUE_BUILD_ENABLED = import.meta.env?.VITE_ENABLE_LEAGUE === 'true';

export function leagueVisible(buildEnabled, available) {
  return buildEnabled === true && available === true;
}
