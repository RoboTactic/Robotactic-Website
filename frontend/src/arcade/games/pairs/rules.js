import { createRng, shuffle } from '../../services/rng.js';

/*
  Robo Pairs Classic rules (D6–D10, D27, D28): plain data and a reducer (next state from state +
  action), no browser APIs. Tiles are identified by their slot on the board; a slot never moves.
  A turn is two tiles turned over, or one Scan. Matched tiles leave the board and their slots stay
  empty, so the grid never changes shape.
*/

/* The robot-part set (names are what screen readers say for each tile). */
export const PAIRS_PARTS = Object.freeze({
  camera: Object.freeze(['كاميرا', 'Camera']),
  wheel: Object.freeze(['عجلة', 'Wheel']),
  solar: Object.freeze(['لوح شمسي', 'Solar panel']),
  claw: Object.freeze(['ذراع إمساك', 'Gripper']),
  battery: Object.freeze(['بطارية', 'Battery']),
  led: Object.freeze(['مصباح LED', 'LED']),
  plate: Object.freeze(['لوحة الهيكل', 'Shell plate']),
  sensor: Object.freeze(['حسّاس مسافة', 'Distance sensor']),
  gear: Object.freeze(['ترس', 'Gear']),
  motor: Object.freeze(['محرّك', 'Motor']),
  chip: Object.freeze(['شريحة إلكترونية', 'Microchip']),
  servo: Object.freeze(['محرّك سيرفو', 'Servo']),
  antenna: Object.freeze(['هوائي', 'Antenna']),
  propeller: Object.freeze(['مروحة', 'Propeller']),
  speaker: Object.freeze(['سمّاعة', 'Speaker']),
  magnet: Object.freeze(['مغناطيس', 'Magnet']),
});

/* Special tiles (D8, D9, D10a). Clock exists only in the timed mode, which is not part of Classic. */
export const PAIRS_SPECIALS = Object.freeze({
  joker: Object.freeze(['الجوكر', 'Joker']),
  shuffle: Object.freeze(['الخلّاط', 'Shuffle']),
});

/* What a tile shows: a part, the Joker or a Shuffle tile. */
export const tileName = (face) => PAIRS_PARTS[face] ?? PAIRS_SPECIALS[face];
export const isSpecial = (face) => Object.hasOwn(PAIRS_SPECIALS, face);

/*
  Levels (D6 grids, D10a-1 Classic contents). columns × rows is the same at every screen size and
  never more than 5 columns. Expert look-alikes are distinct part shapes, never tints.
    Trainee  4×4 = 16 tiles: 8 part pairs (no special tiles; Scan only)
    Engineer 4×5 = 20 tiles: 9 part pairs + 1 Shuffle pair
    Expert   5×5 = 25 tiles: 11 part pairs + 1 Shuffle pair + 1 Joker
    Master   5×6 = 30 tiles: 14 part pairs + 1 Shuffle pair
    Legend   5×7 = 35 tiles: 16 part pairs + 1 Shuffle pair + 1 Joker
*/
export const PAIRS_LEVELS = Object.freeze({
  trainee: Object.freeze({
    columns: 4, rows: 4, shuffle: false, joker: false,
    parts: Object.freeze(['camera', 'wheel', 'solar', 'claw', 'battery', 'led', 'plate', 'sensor']),
  }),
  engineer: Object.freeze({
    columns: 4, rows: 5, shuffle: true, joker: false,
    parts: Object.freeze(['camera', 'wheel', 'solar', 'claw', 'battery', 'led', 'plate', 'sensor', 'chip']),
  }),
  expert: Object.freeze({
    columns: 5, rows: 5, shuffle: true, joker: true,
    parts: Object.freeze(['camera', 'wheel', 'gear', 'solar', 'battery', 'motor', 'led', 'antenna', 'sensor', 'chip', 'servo']),
    lookAlikes: Object.freeze([['wheel', 'gear'], ['battery', 'motor'], ['led', 'antenna'], ['chip', 'servo']]),
  }),
  master: Object.freeze({
    columns: 5, rows: 6, shuffle: true, joker: false,
    parts: Object.freeze(['camera', 'wheel', 'gear', 'solar', 'claw', 'battery', 'motor', 'led', 'antenna', 'plate', 'sensor', 'chip', 'servo', 'propeller']),
    lookAlikes: Object.freeze([['wheel', 'gear'], ['battery', 'motor'], ['led', 'antenna'], ['chip', 'servo'], ['plate', 'solar']]),
  }),
  legend: Object.freeze({
    columns: 5, rows: 7, shuffle: true, joker: true,
    parts: Object.freeze(['camera', 'wheel', 'gear', 'solar', 'claw', 'battery', 'motor', 'led', 'antenna', 'plate', 'sensor', 'chip', 'servo', 'propeller', 'speaker', 'magnet']),
    lookAlikes: Object.freeze([['wheel', 'gear'], ['battery', 'motor'], ['led', 'antenna'], ['chip', 'servo'], ['plate', 'solar'], ['speaker', 'camera']]),
  }),
});

/* Scan (D7, D27): one use per round, one turn, every face-down tile shown for exactly 2.0 s. */
export const SCAN_REVEAL_MS = 2000;

/*
  Shuffle presentation (D10a-3): PROPOSED defaults, provisional until the Pairs visual gate.
  0.7 s animation (instant with reduced motion); tiles and Scan are disabled while it plays.
*/
export const SHUFFLE_ANIMATION_MS = 700;

/*
  ⚠ D28 star targets: PROVISIONAL PLAYTEST VALUES, not final release values. Counted in turns
  (a Scan is one turn; the Joker resolving by itself is none). 1★ for any cleared board.
  Final calibration replaces these numbers after real-player playtests; change them here only.
*/
export const STAR_TURN_TARGETS = Object.freeze({
  trainee: Object.freeze({ three: 11, two: 14 }),
  engineer: Object.freeze({ three: 15, two: 20 }),
  expert: Object.freeze({ three: 18, two: 25 }),
  master: Object.freeze({ three: 23, two: 32 }),
  legend: Object.freeze({ three: 26, two: 36 }),
});

/*
  Ranks (D10b-1): one label for Robo Pairs as a whole, from the total of best Classic stars across
  its five levels (0–15). Display only: computed for the Classic results screen, never stored.
  Arabic wording is provisional (D10b-2, pending the copy review).
*/
export const PAIRS_RANKS = Object.freeze([
  Object.freeze({ id: 'junior', minStars: 0, tier: 1, name: Object.freeze(['محقّق مبتدئ', 'Junior Detective']) }),
  Object.freeze({ id: 'skilled', minStars: 6, tier: 2, name: Object.freeze(['محقّق ماهر', 'Skilled Detective']) }),
  Object.freeze({ id: 'master', minStars: 11, tier: 3, name: Object.freeze(['أستاذ الذاكرة', 'Memory Master']) }),
]);
export const MAX_RANK_STARS = 15;

export function rankForStars(totalStars) {
  if (!Number.isInteger(totalStars) || totalStars < 0 || totalStars > MAX_RANK_STARS) {
    throw new RangeError(`Robo Pairs rank needs a whole star total from 0 to ${MAX_RANK_STARS}`);
  }
  return PAIRS_RANKS.filter((rank) => totalStars >= rank.minStars).pop();
}

const levelOf = (levelId) => {
  const level = PAIRS_LEVELS[levelId];
  if (!level) throw new RangeError(`Unknown Robo Pairs level: ${levelId}`);
  return level;
};

/* Pairs to find on a level: part pairs plus the Shuffle pair (the Joker is a single tile). */
export const pairsToFind = (levelId) => {
  const level = levelOf(levelId);
  return level.parts.length + (level.shuffle ? 1 : 0);
};

export function starTargets(levelId) {
  levelOf(levelId);
  return { ...STAR_TURN_TARGETS[levelId] };
}

export function starsForTurns(levelId, turns) {
  const { three, two } = starTargets(levelId);
  if (turns <= three) return 3;
  if (turns <= two) return 2;
  return 1;
}

/* Share of tile turns that removed tiles, as a whole percentage (a Scan is not a guess). */
export const accuracy = ({ matches, misses }) => (matches + misses > 0 ? Math.round((matches / (matches + misses)) * 100) : 0);

/*
  A new board. The deck is dealt from the round's seeded RNG, and one more value from it seeds the
  Shuffle, so the reducer stays pure and a seed plus the same inputs always replays the same round.
*/
export function createPairsGame(levelId, rng) {
  const level = levelOf(levelId);
  const tiles = [
    ...level.parts.flatMap((partId) => [partId, partId]),
    ...(level.shuffle ? ['shuffle', 'shuffle'] : []),
    ...(level.joker ? ['joker'] : []),
  ];
  const deck = shuffle(tiles, rng);
  return {
    levelId,
    columns: level.columns,
    rows: level.rows,
    pairs: pairsToFind(levelId),
    cards: deck.map((face, index) => ({ id: index, face, matched: false })), // matched = left the board
    faceUp: [], // slots turned up this turn (at most two); a missed pair stays here until hidden
    turns: 0, // tile turns + Scan; saved as the `moves` best
    matches: 0,
    misses: 0,
    matchedPairs: 0,
    scan: 'ready', // ready → revealing → used (one Scan per round)
    shuffled: false, // the Shuffle triggers at most once per board
    shuffleSeed: Math.floor(rng() * 4294967296),
    phase: 'ready', // ready → playing → won
    event: null, // the last thing that happened, for animations, the mascot and announcements
    seq: 0,
  };
}

/* Is the tile in `index` showing its face? (A matched tile has left the board.) */
export const isFaceUp = (state, index) => {
  const card = state.cards[index];
  return Boolean(card) && !card.matched && (state.scan === 'revealing' || state.faceUp.includes(index));
};

export const remainingTiles = (state) => state.cards.filter((card) => !card.matched).length;

const removeTiles = (cards, slots) => cards.map((card) => (slots.includes(card.id) ? { ...card, matched: true } : card));

/*
  After a match: the Shuffle (if this match completed it), then the Joker resolving by itself if it
  is the only tile left, then the win. No tile is open at this point (the match ended the turn).
*/
function afterMatch(state, cards, face) {
  let next = cards;
  let shuffledSlots = [];
  let shuffled = state.shuffled;
  if (face === 'shuffle' && !shuffled) {
    shuffled = true;
    // Every unmatched face-down tile (the Joker too) is permuted among the slots those tiles hold.
    const slots = next.filter((card) => !card.matched).map((card) => card.id);
    if (slots.length > 1) {
      const faces = shuffle(slots.map((slot) => next[slot].face), createRng(state.shuffleSeed));
      next = next.map((card) => {
        const at = slots.indexOf(card.id);
        return at === -1 ? card : { ...card, face: faces[at] };
      });
      shuffledSlots = slots;
    }
  }
  const left = next.filter((card) => !card.matched);
  let jokerAuto = null;
  if (left.length === 1 && left[0].face === 'joker') {
    jokerAuto = left[0].id; // D8/D27: clears the board and adds no turn
    next = removeTiles(next, [jokerAuto]);
  }
  return { cards: next, shuffled, shuffledSlots, jokerAuto, won: next.every((card) => card.matched) };
}

function flip(state, index) {
  if (state.phase === 'won' || state.scan === 'revealing') return state;
  const card = state.cards[index];
  if (!card || card.matched) return state;
  // While a missed pair is still showing, any flip turns that pair back first and starts a new
  // turn, including tapping one of the two shown tiles (it stays up as the turn's first tile).
  const faceUp = state.faceUp.length === 2 ? [] : state.faceUp;
  if (faceUp.includes(index)) return state;

  const seq = state.seq + 1;
  if (faceUp.length === 0) {
    return { ...state, phase: 'playing', faceUp: [index], event: { type: 'flip', cards: [index], face: card.face, seq }, seq };
  }

  const [first] = faceUp;
  const other = state.cards[first];
  const turns = state.turns + 1;
  let removed = null;
  let face = null;
  let joker = null;
  if (other.face === 'joker' || card.face === 'joker') {
    // D8: the Joker with any tile (either order) removes that tile and its partner this turn.
    joker = other.face === 'joker' ? first : index;
    const chosen = joker === first ? index : first;
    face = state.cards[chosen].face;
    const partner = state.cards.findIndex((item) => item.id !== chosen && !item.matched && item.face === face);
    removed = [chosen, partner, joker].filter((slot) => slot >= 0);
  } else if (other.face === card.face) {
    face = card.face;
    removed = [first, index];
  }

  if (!removed) {
    return {
      ...state, faceUp: [first, index], turns, misses: state.misses + 1,
      event: { type: 'miss', cards: [first, index], faces: [other.face, card.face], seq },
      seq,
    };
  }

  const result = afterMatch(state, removeTiles(state.cards, removed), face);
  return {
    ...state,
    cards: result.cards,
    faceUp: [],
    turns,
    matches: state.matches + 1,
    matchedPairs: state.matchedPairs + 1,
    shuffled: result.shuffled,
    phase: result.won ? 'won' : 'playing',
    event: {
      type: result.won ? 'won' : 'match',
      cards: result.jokerAuto === null ? removed : [...removed, result.jokerAuto],
      face,
      joker,
      jokerAuto: result.jokerAuto,
      special: face === 'shuffle' ? 'shuffle' : null,
      shuffledSlots: result.shuffledSlots,
      seq,
    },
    seq,
  };
}

/* D27: Scan first closes any open tile (an open Joker too) and any displayed miss, at no extra cost. */
function scan(state) {
  if (state.phase === 'won' || state.scan !== 'ready') return state;
  const seq = state.seq + 1;
  return {
    ...state, phase: 'playing', faceUp: [], scan: 'revealing', turns: state.turns + 1,
    event: { type: 'scan', closed: state.faceUp, seq }, seq,
  };
}

/*
  Actions: { type: 'flip', index } · { type: 'scan' } · { type: 'endScan' } · { type: 'hideMiss' }
  Invalid actions (a matched tile, a tile already up, any flip during the Scan reveal or after the
  win, a second Scan) return the same state, so double taps and key repeats are harmless.
  The round screen sends endScan after SCAN_REVEAL_MS of unpaused time.
*/
export function pairsReducer(state, action) {
  switch (action.type) {
    case 'flip':
      return flip(state, action.index);
    case 'scan':
      return scan(state);
    case 'endScan':
      return state.scan === 'revealing' ? { ...state, scan: 'used' } : state;
    case 'hideMiss':
      return state.event?.type === 'miss' && state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
    default:
      return state;
  }
}
