import { shuffle } from '../../services/rng.js';

/*
  Robo Pairs rules: plain data and a reducer (next state from state + action), no browser APIs.
  A move is one turn of two cards. Cards are identified by their position on the board.
*/

/* The robot-part set (names are what screen readers say for each card). */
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
});

/*
  Levels (approved proposal): Trainee 12 cards with a 2-second preview, Engineer 16 cards,
  Expert 24 cards including look-alike parts (wheel/gear, battery/motor, LED/antenna, chip/servo).
  columns: compact = phones and small tablets, wide = 768 px and up.
*/
export const PAIRS_LEVELS = Object.freeze({
  trainee: Object.freeze({
    pairs: 6, previewMs: 2000, columns: Object.freeze({ compact: 4, wide: 4 }),
    parts: Object.freeze(['camera', 'wheel', 'solar', 'claw', 'battery', 'led']),
  }),
  engineer: Object.freeze({
    pairs: 8, previewMs: 0, columns: Object.freeze({ compact: 4, wide: 4 }),
    parts: Object.freeze(['camera', 'wheel', 'solar', 'claw', 'battery', 'led', 'plate', 'sensor']),
  }),
  expert: Object.freeze({
    pairs: 12, previewMs: 0, columns: Object.freeze({ compact: 4, wide: 6 }),
    parts: Object.freeze(['camera', 'wheel', 'gear', 'solar', 'claw', 'battery', 'motor', 'led', 'antenna', 'sensor', 'chip', 'servo']),
    lookAlikes: Object.freeze([['wheel', 'gear'], ['battery', 'motor'], ['led', 'antenna'], ['chip', 'servo']]),
  }),
});

const levelOf = (levelId) => {
  const level = PAIRS_LEVELS[levelId];
  if (!level) throw new RangeError(`Unknown Robo Pairs level: ${levelId}`);
  return level;
};

/*
  Star targets in moves. The approved proposal set 3★ at pairs + 2 and 2★ at pairs × 1.6.
  Simulation (rules.test.js) showed those make 3★ unreachable on Engineer and Expert even with
  perfect memory (0 of 20 000 rounds), so the targets below are calibrated instead:
    3★ at ≤ 1.5 × pairs (rounded up), 2★ at ≤ 2 × pairs, 1★ for finishing.
  Perfect memory earns 3★ in about 70% / 54% / 31% of rounds on Trainee / Engineer / Expert;
  random flipping earns 1★. Change these two numbers only, and the tests show the new odds.
*/
export const STAR_TARGET_FACTORS = Object.freeze({ three: 1.5, two: 2 });

export function starTargets(levelId) {
  const { pairs } = levelOf(levelId);
  return { three: Math.ceil(pairs * STAR_TARGET_FACTORS.three), two: Math.ceil(pairs * STAR_TARGET_FACTORS.two) };
}

export function starsForMoves(levelId, moves) {
  const { three, two } = starTargets(levelId);
  if (moves <= three) return 3;
  if (moves <= two) return 2;
  return 1;
}

/* Share of moves that found a pair, as a whole percentage (100 = no misses). */
export const accuracy = (pairs, moves) => (moves > 0 ? Math.round((pairs / moves) * 100) : 0);

export function createPairsGame(levelId, rng) {
  const level = levelOf(levelId);
  const deck = shuffle(level.parts.flatMap((partId) => [partId, partId]), rng);
  return {
    levelId,
    pairs: level.pairs,
    cards: deck.map((partId, index) => ({ id: index, partId, matched: false })),
    faceUp: [], // positions turned up and not yet matched (at most two)
    moves: 0,
    misses: 0,
    matchedPairs: 0,
    phase: level.previewMs > 0 ? 'preview' : 'ready', // preview → ready → playing → won
    event: null, // the last thing that happened, for animations, the mascot and announcements
    seq: 0,
  };
}

/* Is the card at `index` showing its face? */
export const isFaceUp = (state, index) => state.phase === 'preview' || state.cards[index].matched || state.faceUp.includes(index);

function flip(state, index) {
  if (state.phase === 'preview' || state.phase === 'won') return state;
  const card = state.cards[index];
  if (!card || card.matched) return state;
  // While a missed pair is still showing, any flip turns that pair back first and starts a new
  // turn, including tapping one of the two shown cards (it stays up as the turn's first card).
  const faceUp = state.faceUp.length === 2 ? [] : state.faceUp;
  if (faceUp.includes(index)) return state;

  const seq = state.seq + 1;
  if (faceUp.length === 0) {
    return { ...state, phase: 'playing', faceUp: [index], event: { type: 'flip', cards: [index], partId: card.partId, seq }, seq };
  }

  const [first] = faceUp;
  const other = state.cards[first];
  const moves = state.moves + 1;
  if (other.partId === card.partId) {
    const cards = state.cards.map((item) => (item.id === first || item.id === index ? { ...item, matched: true } : item));
    const matchedPairs = state.matchedPairs + 1;
    const won = matchedPairs === state.pairs;
    return {
      ...state, cards, faceUp: [], moves, matchedPairs,
      phase: won ? 'won' : 'playing',
      event: { type: won ? 'won' : 'match', cards: [first, index], partId: card.partId, seq },
      seq,
    };
  }
  return {
    ...state, faceUp: [first, index], moves, misses: state.misses + 1,
    event: { type: 'miss', cards: [first, index], parts: [other.partId, card.partId], seq },
    seq,
  };
}

/*
  Actions: { type: 'flip', index } · { type: 'endPreview' } · { type: 'hideMiss' }
  Invalid actions (a matched card, a card already up, any flip during the preview or after the
  win) return the same state, so double taps and key repeats are harmless.
*/
export function pairsReducer(state, action) {
  switch (action.type) {
    case 'flip':
      return flip(state, action.index);
    case 'endPreview':
      return state.phase === 'preview' ? { ...state, phase: 'ready' } : state;
    case 'hideMiss':
      return state.event?.type === 'miss' && state.faceUp.length === 2 ? { ...state, faceUp: [] } : state;
    default:
      return state;
  }
}
