/*
  PROTOTYPE · the visitor on the sample leaderboard (dev server only, no backend).
  Lets a tester play a game and see where they would stand among the sample players. Their points come
  from the best scores the Arcade already keeps on this device: the sum of the best score of each of the
  game's three levels (the rule the sample boards describe). Robo Pairs and Face Lab keep moves and
  checks, not a score, and the competition's points formula for them is still open (design U13), so on
  those boards the visitor cannot be placed yet. Pure functions: no browser APIs.
*/
import { ARCADE_GAMES, ARCADE_LEVELS } from '../../data/games.js';

export const NICK_MIN = 2;
export const NICK_MAX = 16;
/* Letters (Arabic or Latin), digits, underscore and single spaces between words. */
const NICK_PATTERN = /^[\p{L}\p{N}_]+(?: [\p{L}\p{N}_]+)*$/u;

/* A nickname as typed, cleaned for the board: trimmed, inner spaces collapsed. null when not usable. */
export function cleanNick(raw) {
  if (typeof raw !== 'string') return null;
  const nick = raw.trim().replace(/\s+/g, ' ');
  const length = Array.from(nick).length;
  if (length < NICK_MIN || length > NICK_MAX || !NICK_PATTERN.test(nick)) return null;
  return nick;
}

/* Whether a game keeps a score the competition can rank by. */
export const isRankable = (gameId) => Boolean(ARCADE_GAMES.find((game) => game.id === gameId)?.bests.score);

/* The visitor's points in a game: the sum of their best score per level. null when the game keeps no score. */
export function playerPoints(record, gameId) {
  if (!isRankable(gameId)) return null;
  const progress = record?.progress?.[gameId] ?? {};
  return ARCADE_LEVELS.reduce((sum, level) => sum + (progress[level.id]?.best?.score ?? 0), 0);
}

/*
  The board with the visitor placed by points (a tie goes to the player who got there first, the sample
  player). → { entries: the Top `limit`, rank: the visitor's position (1-based) or null when they have
  no points yet }. Entries keep their own fields; the visitor's entry has `you: true` and is new today.
*/
export function placePlayer(board, player, limit = 10) {
  if (!player || !player.nick || !(player.points > 0)) return { entries: board.slice(0, limit), rank: null };
  const others = board.filter((entry) => entry.nick !== player.nick);
  let index = others.findIndex((entry) => entry.points < player.points);
  if (index < 0) index = others.length;
  const you = Object.freeze({ nick: player.nick, points: player.points, prev: null, you: true });
  const all = [...others.slice(0, index), you, ...others.slice(index)];
  return { entries: all.slice(0, limit), rank: index + 1 };
}
