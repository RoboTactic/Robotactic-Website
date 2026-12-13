/*
  PROTOTYPE LOGIC — one prize per player across all six competition games (C62, C65, C68).
  Follows the recommended allocation in COMPETITIVE-LEAGUE-DESIGN.md §10.6, worked out once from the final boards:
    - round 1 hands out every game's 1st prize, round 2 the 2nd prizes, round 3 the 3rd prizes;
    - in each round a game's prize goes to its highest-ranked player who holds no prize yet;
    - a player on top in several games in the same round keeps the game where their total is higher, then
      the earlier game in the competition order (C65); those other games go on to their next player;
    - a game with no player left keeps that prize empty (null, C21).
  Not modelled: exact ties sharing a prize (C27, C28) and eligibility checks; the sample boards have neither.
  The result is for organisers and tests only: no player-facing screen shows prizes.
*/

/**
 * @param {Record<string, ReadonlyArray<{ nick: string, points: number }>>} boards final boards, best first
 * @param {ReadonlyArray<string>} gameOrder the competition's game order (C1), used by C65
 * @param {number} [places] prizes per game
 * @returns {Record<string, { prizes: Array<string|null>, keptElsewhere?: Record<string, { game: string, place: number }> }>}
 */
export function allocatePrizes(boards, gameOrder, places = 3) {
  const held = new Map(); // nick → { game, place }
  const prizes = Object.fromEntries(gameOrder.map((gameId) => [gameId, Array(places).fill(null)]));

  for (let round = 0; round < places; round += 1) {
    let open = [...gameOrder];
    while (open.length > 0) {
      const claims = new Map(); // nick → games where that player is the next in line this round
      for (const gameId of open) {
        const next = boards[gameId].find((entry) => !held.has(entry.nick));
        if (!next) continue; // nobody left: the prize stays empty (C21)
        if (!claims.has(next.nick)) claims.set(next.nick, []);
        claims.get(next.nick).push({ gameId, points: next.points });
      }
      open = [];
      for (const [nick, games] of claims) {
        games.sort((a, b) => b.points - a.points || gameOrder.indexOf(a.gameId) - gameOrder.indexOf(b.gameId));
        const [kept, ...others] = games;
        prizes[kept.gameId][round] = nick;
        held.set(nick, { game: kept.gameId, place: round + 1 });
        open.push(...others.map((other) => other.gameId)); // these games try their next player, same round
      }
    }
  }

  return Object.fromEntries(gameOrder.map((gameId) => {
    const keptElsewhere = {};
    for (const { nick } of boards[gameId].slice(0, places)) {
      const prize = held.get(nick);
      if (prize && prize.game !== gameId) keptElsewhere[nick] = prize;
    }
    return [gameId, Object.keys(keptElsewhere).length ? { prizes: prizes[gameId], keptElsewhere } : { prizes: prizes[gameId] }];
  }));
}
