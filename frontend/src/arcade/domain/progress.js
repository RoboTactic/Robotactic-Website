import { ARCADE_GAMES, ARCADE_LEVELS } from '../data/games.js';

/*
  RoboTactic Arcade progress rules. Pure functions, no browser APIs, so they run under node --test.

  One versioned record holds the visitor's settings and, per game and level, the best stars and
  the game's own best results (for Robo Pairs: fewest moves and fastest time):
    { version: 1, settings: { sound, music, reducedMotion, slowBelt, oneRobot },
      progress: { [gameId]: { [levelId]: { stars, best: { [key]: number }, legacyBest? } } },
      rules: { 'robo-pairs': 2 } }
  `best` was added in Phase 2 as an optional field, so Phase 1 records still read as they are.
  Robo Pairs Classic rules version 2 (D6–D28) changed its boards, so bests saved under version 1
  move to a hidden `legacyBest` (never shown, never compared, never deleted except by Reset; D14a).

  Levels open in order inside each game and never across games: Trainee is always open,
  Engineer opens after 1 star in Trainee, and Expert after 1 star in Engineer. A replay keeps
  the best result. Every function returns a new record and never mutates its input.
*/

export const RECORD_VERSION = 1;
export const MAX_STARS_PER_LEVEL = 3;
export const STARS_TO_UNLOCK_NEXT = 1;
export const MAX_TOTAL_STARS = ARCADE_GAMES.length * ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL;
/* Upper bound for any best value (24 h in ms covers moves, times and scores). */
export const MAX_BEST_VALUE = 86_400_000;

/* Sound stays off until the visitor turns it on; music plays only with sound on; reduced motion also follows the device setting;
   slowBelt (Phase 4) halves Robo Factory's belt speed on every level. A record saved before a
   setting existed simply gets its default: nothing else in the record changes. */
export const DEFAULT_SETTINGS = Object.freeze({ sound: false, music: true, reducedMotion: false, slowBelt: false, oneRobot: false });
/* oneRobot (A1): Robo Factory sends one robot at a time; noted on Classic results only (D4). */

/* Classic rules versions whose change moves old bests aside (D14a). */
export const RULES_VERSIONS = Object.freeze({ 'robo-pairs': 2 });
const LEGACY_BEST_GAMES = Object.freeze(['robo-pairs']);

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isValidStars = (value) => Number.isInteger(value) && value >= 0 && value <= MAX_STARS_PER_LEVEL;
const isValidBest = (value) => Number.isInteger(value) && value > 0 && value <= MAX_BEST_VALUE;
const hasLevel = (levelId) => ARCADE_LEVELS.some((level) => level.id === levelId);
const findGame = (gameId) => ARCADE_GAMES.find((game) => game.id === gameId);
const isBetter = (direction, next, current) => current === undefined || (direction === 'lower' ? next < current : next > current);

export function createDefaultProgress() {
  return Object.fromEntries(ARCADE_GAMES.map((game) => [
    game.id,
    Object.fromEntries(ARCADE_LEVELS.map((level) => [level.id, { stars: 0, best: {} }])),
  ]));
}

export function createDefaultRecord() {
  return { version: RECORD_VERSION, settings: { ...DEFAULT_SETTINGS }, progress: createDefaultProgress(), rules: { ...RULES_VERSIONS } };
}

/*
  Rebuilds a record from untrusted saved data. Only known settings, games, levels and best keys
  are read, and only values of the expected type survive (booleans, whole stars 0–3, positive
  whole bests); anything else falls back to its default. A level that the rules would keep locked
  loses its stars and bests, so the Hub never shows a locked level with results.
  `recovered` is true when the data could not be used at all (wrong shape or version).
*/
export function normalizeRecord(raw) {
  const record = createDefaultRecord();
  if (!isPlainObject(raw) || raw.version !== RECORD_VERSION) return { record, recovered: true };

  const settings = isPlainObject(raw.settings) ? raw.settings : {};
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof settings[key] === 'boolean') record.settings[key] = settings[key];
  }

  const savedRules = isPlainObject(raw.rules) ? raw.rules : {};
  const progress = isPlainObject(raw.progress) ? raw.progress : {};
  for (const game of ARCADE_GAMES) {
    const saved = isPlainObject(progress[game.id]) ? progress[game.id] : {};
    const keepsLegacy = LEGACY_BEST_GAMES.includes(game.id);
    const outdated = keepsLegacy && !(Number.isInteger(savedRules[game.id]) && savedRules[game.id] >= RULES_VERSIONS[game.id]);
    let unlocked = true;
    for (const level of ARCADE_LEVELS) {
      const entry = isPlainObject(saved[level.id]) ? saved[level.id] : {};
      const stars = unlocked && isValidStars(entry.stars) ? entry.stars : 0;
      const readBests = (source) => {
        const values = {};
        const from = unlocked && isPlainObject(source) ? source : {};
        for (const key of Object.keys(game.bests)) if (isValidBest(from[key])) values[key] = from[key];
        return values;
      };
      const best = readBests(entry.best);
      const next = { stars, best: outdated ? {} : best };
      if (keepsLegacy) {
        // D14a: bests from the old boards move aside once; an existing legacyBest is kept as it is.
        const legacy = Object.keys(readBests(entry.legacyBest)).length ? readBests(entry.legacyBest) : outdated ? best : {};
        if (Object.keys(legacy).length) next.legacyBest = legacy;
      }
      record.progress[game.id][level.id] = next;
      unlocked = stars >= STARS_TO_UNLOCK_NEXT;
    }
  }
  return { record, recovered: false };
}

/* The five levels of one game, in order, with what the screens need to draw them. */
export function getLevelStates(record, gameId) {
  if (!findGame(gameId)) throw new RangeError(`Unknown Arcade game: ${gameId}`);
  const progress = record.progress[gameId];
  return ARCADE_LEVELS.map((level, index) => {
    const previous = index > 0 ? ARCADE_LEVELS[index - 1] : null;
    const unlocked = !previous || progress[previous.id].stars >= STARS_TO_UNLOCK_NEXT;
    const { stars, best = {} } = progress[level.id];
    return {
      id: level.id,
      name: level.name,
      index,
      stars,
      best: { ...best },
      unlocked,
      status: !unlocked ? 'locked' : stars > 0 ? 'completed' : 'open',
      requires: previous, // the level whose star opens this one (null for Trainee)
      next: ARCADE_LEVELS[index + 1] ?? null,
    };
  });
}

export const getGameStars = (record, gameId) => ARCADE_LEVELS.reduce((sum, level) => sum + record.progress[gameId][level.id].stars, 0);

export const getTotalStars = (record) => ARCADE_GAMES.reduce((sum, game) => sum + getGameStars(record, game.id), 0);

/*
  Saves a finished level: { stars, bests: { moves: 14, timeMs: 48210 } }.
  Keeps the best stars and, separately, each best result in the game's own direction. A result
  for a locked level is ignored (the record comes back unchanged), because a locked level cannot
  be played. Unknown games, levels, best keys or invalid values are programming errors and throw.
*/
export function recordLevelResult(record, gameId, levelId, result) {
  const game = findGame(gameId);
  if (!game) throw new RangeError(`Unknown Arcade game: ${gameId}`);
  if (!hasLevel(levelId)) throw new RangeError(`Unknown Arcade level: ${levelId}`);
  const { stars, bests = {} } = isPlainObject(result) ? result : {};
  if (!isValidStars(stars)) throw new RangeError(`Stars must be a whole number from 0 to ${MAX_STARS_PER_LEVEL}`);
  for (const [key, value] of Object.entries(bests)) {
    if (!Object.hasOwn(game.bests, key)) throw new RangeError(`${gameId} keeps no best "${key}"`);
    if (!isValidBest(value)) throw new RangeError(`Best "${key}" must be a whole number from 1 to ${MAX_BEST_VALUE}`);
  }

  const level = getLevelStates(record, gameId).find((item) => item.id === levelId);
  if (!level.unlocked) return record;

  const best = { ...level.best };
  let changed = stars > level.stars;
  for (const [key, value] of Object.entries(bests)) {
    if (isBetter(game.bests[key], value, best[key])) { best[key] = value; changed = true; }
  }
  if (!changed) return record;
  return {
    ...record,
    progress: {
      ...record.progress,
      [gameId]: { ...record.progress[gameId], [levelId]: { ...record.progress[gameId][levelId], stars: Math.max(stars, level.stars), best } },
    },
  };
}

/*
  What a saved result changed, for the results screen: the stars earned this time, whether the
  level's stars went up, which bests are new, and the level this result unlocked (if any).
*/
export function describeResult(before, after, gameId, levelId, result) {
  const was = getLevelStates(before, gameId);
  const now = getLevelStates(after, gameId);
  const index = now.findIndex((level) => level.id === levelId);
  const previous = was[index];
  const newBests = Object.keys(result.bests ?? {}).filter((key) => now[index].best[key] === result.bests[key]
    && previous.best[key] !== result.bests[key]);
  const unlocked = now.find((level, i) => level.unlocked && !was[i].unlocked) ?? null;
  return {
    stars: result.stars,
    previousStars: previous.stars,
    improvedStars: now[index].stars > previous.stars,
    firstClear: previous.stars === 0 && now[index].stars > 0,
    newBests,
    best: now[index].best,
    unlocked,
    next: now[index + 1] ?? null,
  };
}

/* Clears every game's stars, bests and legacy bests and keeps the settings (D23). */
export const resetProgress = (record) => ({ ...record, progress: createDefaultProgress() });

/* Applies known boolean settings only; returns the same record when nothing changes. */
export function updateSettings(record, patch) {
  const next = { ...record.settings };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof patch?.[key] === 'boolean') next[key] = patch[key];
  }
  const changed = Object.keys(DEFAULT_SETTINGS).some((key) => next[key] !== record.settings[key]);
  return changed ? { ...record, settings: next } : record;
}
