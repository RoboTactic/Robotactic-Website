/*
  SAMPLE DATA ONLY — League leaderboard prototype (/arcade/league-preview, dev server only).
  Nothing here comes from a server; every name, score, date and movement is made up to show the design.
  Text is [ar, en] for useLanguage().t(). Nicknames use one script each (Arabic or English).

  Each board lists players in order. `prev` is the position at the previous daily update
  (null = new in the Top 10 today). Points are the sum of the best competitive score in each of the three levels:
  each level 0–1,000, so 0–3,000 per game (L17), Robo Snake included (its competitive formula is still open, U13).

  One prize per player across the six games (C62). Two players finish in the Top 3 of two games:
    NovaByte  — 1st in Robo Factory, 2nd in Robo Pairs  → keeps the Robo Factory 1st prize;
                in Robo Pairs the players below move up: ريم (3rd) gets the 2nd prize, فهد (4th) the 3rd.
    سارة_تك   — 2nd in Face Lab, 3rd in Robo Recall      → keeps the Face Lab 2nd prize;
                in Robo Recall the 3rd prize goes to Tariq_Dev (4th).
  Every other Top 3 player appears in one game's Top 3 only, so 18 different players receive prizes.
  FINAL_PRIZES is computed by allocatePrizes (prizes.js); mockData.test.js checks the outcome above.
*/

import { ARCADE_GAMES } from '../../data/games.js';
import { allocatePrizes } from './prizes.js';

/* The games in this competition: all six Arcade games (Robo Snake joined on 13 December 2026). */
export const LEAGUE_GAME_IDS = Object.freeze(['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']);
export const LEAGUE_GAMES = Object.freeze(ARCADE_GAMES.filter((game) => LEAGUE_GAME_IDS.includes(game.id)));

export const COMPETITION = Object.freeze({
  name: ['بطولة روبوتاكتيك للألعاب', 'RoboTactic Arcade Championship'],
  starts: ['١ مارس ٢٠٢٧', '1 March 2027'],
  ends: ['٢٠ مارس ٢٠٢٧ · ١٢:٠٠ ظهرًا', '20 March 2027 · 12:00 noon'],
  collection: ['أيام الحدث · منصة روبوتاكتيك', 'Event days · the RoboTactic booth'],
  lastUpdate: ['اليوم · ٦:٠٠ صباحًا', 'Today · 6:00 am'],
  daysLeft: 8,
});

const row = (nick, points, prev) => Object.freeze({ nick, points, prev });

export const BOARDS = Object.freeze({
  'robo-factory': Object.freeze([
    row('NovaByte', 2870, 2), row('لمى', 2815, 1), row('Orbit7', 2760, 3), row('BoltBot', 2690, 6), row('Zain07', 2655, 4),
    row('نورة', 2590, 5), row('Kite', 2540, null), row('ريان', 2480, 7), row('Lumen', 2410, 10), row('جود', 2385, 8),
    row('Sprocket', 2350, 9),
  ]),
  'robo-pairs': Object.freeze([
    row('Zain07', 2910, 1), row('NovaByte', 2840, 3), row('ريم', 2795, 2), row('فهد', 2730, 4), row('Lumen', 2700, 7),
    row('جود', 2655, 5), row('Kite', 2600, 6), row('مها', 2540, null), row('BoltBot', 2495, 9), row('ريان', 2450, 8),
  ]),
  'face-lab': Object.freeze([
    row('عمر', 2945, 1), row('سارة_تك', 2890, 2), row('Echo_9', 2800, 5), row('نورة', 2765, 3), row('Sprocket', 2700, 4),
    row('مها', 2655, 6), row('Kite', 2610, 8), row('BoltBot', 2580, 7), row('جود', 2520, null), row('Zain07', 2490, 9),
  ]),
  'circuit-rush': Object.freeze([
    row('Volt', 2960, 2), row('خالد', 2935, 1), row('PixelPilot', 2880, 3), row('Lumen', 2805, 4), row('ريان', 2770, 6),
    row('نورة', 2700, 5), row('Orbit7', 2660, 7), row('مها', 2600, 9), row('Sprocket', 2555, 8), row('جود', 2500, null),
  ]),
  'robo-recall': Object.freeze([
    row('هيا', 2900, 1), row('MintCore', 2865, 2), row('سارة_تك', 2810, 4), row('Tariq_Dev', 2770, 3), row('Echo_9', 2700, 5),
    row('ريان', 2660, 7), row('لمى', 2620, 6), row('Kite', 2575, null), row('عمر', 2530, 9), row('NovaByte', 2490, 8),
  ]),
  'robo-snake': Object.freeze([
    row('Glitch', 2945, 2), row('دانة', 2900, 1), row('Nyx', 2860, 3), row('Lumen', 2790, 5), row('نورة', 2745, 4),
    row('BoltBot', 2700, 7), row('Echo_9', 2650, 6), row('مها', 2600, null), row('Kite', 2560, 8), row('رهف', 2510, 10),
  ]),
});

/*
  Final prizes per game, worked out by the one-prize-per-player allocation (prizes.js, C62/C65) over the six
  final boards. For organisers and tests only: no player-facing screen shows prizes (product decision).
*/
export const FINAL_PRIZES = Object.freeze(allocatePrizes(BOARDS, LEAGUE_GAME_IDS));
