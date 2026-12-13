/*
  SAMPLE DATA ONLY — player-journey prototype (/arcade/league-journey, dev server only).
  One made-up player, Falcon_7, in the situations the journey must show. Every number is invented to show
  the design: in the real competition, points, positions and availability come from the server.
  Competitive points follow L17/L9: each level 0–1,000, a game's total is the sum of the three level bests.
*/
import { BOARDS } from '../mockData.js';

export const PLAYER_NICK = 'Falcon_7';
export const SAMPLE_RECOVERY_CODE = 'RT7K-92QF-XW4M'; // shown once at registration (C17); this one is made up
export const DEMO_GAME = 'robo-snake';

/* Names the sample treats as taken: every player on the sample boards, and a few reserved names (an
   example of the reserved list the design recommends in §11.3; the real list is not decided). */
export const RESERVED_NAMES = Object.freeze(['RoboTactic', 'روبوتاكتيك', 'Admin', 'مشرف', 'Organizer', 'منظم']);
export const TAKEN_NAMES = Object.freeze([...new Set(Object.values(BOARDS).flatMap((board) => board.map((entry) => entry.nick)))].concat(RESERVED_NAMES));

/* The player's own status per game (C32: their exact position, privately; it follows the daily update, C66). */
export const SCENARIOS = Object.freeze({
  noScore: Object.freeze({}),
  outside: Object.freeze({
    'robo-snake': Object.freeze({ points: 2140, rank: 14, prevRank: 19, levels: Object.freeze({ trainee: 860, engineer: 720, expert: 560 }) }),
    'circuit-rush': Object.freeze({ points: 1320, rank: 27, prevRank: 27, levels: Object.freeze({ trainee: 910, engineer: 410, expert: 0 }) }),
  }),
  inside: Object.freeze({
    'robo-snake': Object.freeze({ points: 2720, rank: 6, prevRank: 14, levels: Object.freeze({ trainee: 860, engineer: 910, expert: 950 }) }),
    'circuit-rush': Object.freeze({ points: 1320, rank: 28, prevRank: 27, levels: Object.freeze({ trainee: 910, engineer: 410, expert: 0 }) }),
  }),
});

/* One competitive round just finished (step 8): Robo Snake, Engineer. */
export const LAST_ROUND = Object.freeze({
  gameId: 'robo-snake', levelId: 'engineer',
  points: 870, previousBest: 720, // a new best for this level: the game total rises by 150
  totalBefore: 2140, publishedRank: 14, tenthPoints: 2510,
  roundsLeftToday: 3, roundsPerDay: 5, // C59
});

export const NEXT_UPDATE = Object.freeze(['اليوم ٠٠:٠٠ بتوقيت الرياض (بعد ٥ س ٢٠ د)', 'Tonight 00:00 Riyadh time (in 5 h 20 min)']);
