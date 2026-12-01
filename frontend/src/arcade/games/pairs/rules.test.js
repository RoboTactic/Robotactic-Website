import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../services/rng.js';
import {
  PAIRS_LEVELS, PAIRS_PARTS, accuracy, createPairsGame, isFaceUp, pairsReducer, starTargets, starsForMoves,
} from './rules.js';

const LEVEL_IDS = ['trainee', 'engineer', 'expert'];
const play = (state, ...indexes) => indexes.reduce((s, index) => pairsReducer(s, { type: 'flip', index }), state);
const positionsOf = (state, partId) => state.cards.filter((card) => card.partId === partId).map((card) => card.id);
const ready = (levelId, seed = 1) => pairsReducer(createPairsGame(levelId, createRng(seed)), { type: 'endPreview' });

test('each level deals the approved number of cards: every part exactly twice, names for every part', () => {
  for (const [levelId, cards, preview] of [['trainee', 12, 2000], ['engineer', 16, 0], ['expert', 24, 0]]) {
    const state = createPairsGame(levelId, createRng(7));
    assert.equal(state.cards.length, cards);
    assert.equal(PAIRS_LEVELS[levelId].previewMs, preview);
    assert.equal(new Set(PAIRS_LEVELS[levelId].parts).size, state.pairs);
    for (const partId of PAIRS_LEVELS[levelId].parts) {
      assert.equal(positionsOf(state, partId).length, 2, `${levelId}: ${partId}`);
      assert.ok(PAIRS_PARTS[partId], `${partId} has a spoken name`);
    }
    const { compact, wide } = PAIRS_LEVELS[levelId].columns;
    assert.equal(cards % compact, 0); assert.equal(cards % wide, 0);
  }
  assert.ok(PAIRS_LEVELS.expert.lookAlikes.flat().every((partId) => PAIRS_LEVELS.expert.parts.includes(partId)));
});

test('shuffles are reproducible from a seed and differ between seeds', () => {
  const order = (seed) => createPairsGame('expert', createRng(seed)).cards.map((card) => card.partId).join();
  assert.equal(order(42), order(42));
  assert.notEqual(order(42), order(43));
});

test('the shuffle puts each part in every position about equally often', () => {
  const counts = new Array(12).fill(0);
  const rng = createRng(99);
  const rounds = 6000;
  for (let i = 0; i < rounds; i += 1) {
    createPairsGame('trainee', rng).cards.forEach((card, index) => { if (card.partId === 'camera') counts[index] += 1; });
  }
  const expected = (rounds * 2) / 12;
  for (const count of counts) assert.ok(Math.abs(count - expected) / expected < 0.1, `${count} vs ${expected}`);
});

test('Trainee starts with every card shown; no card can be flipped until the preview ends', () => {
  const start = createPairsGame('trainee', createRng(3));
  assert.equal(start.phase, 'preview');
  assert.ok(start.cards.every((_, index) => isFaceUp(start, index)));
  assert.equal(play(start, 0), start, 'flips during the preview are ignored');
  const afterPreview = pairsReducer(start, { type: 'endPreview' });
  assert.equal(afterPreview.phase, 'ready');
  assert.ok(afterPreview.cards.every((_, index) => !isFaceUp(afterPreview, index)));
  assert.equal(createPairsGame('engineer', createRng(3)).phase, 'ready', 'no preview on Engineer');
});

test('a match counts one move and keeps both cards up; a miss counts one move and shows both until hidden', () => {
  let state = ready('engineer', 5);
  const [a, b] = positionsOf(state, 'camera');
  const [c] = positionsOf(state, 'wheel');

  state = play(state, a);
  assert.equal(state.phase, 'playing');
  assert.equal(state.moves, 0, 'one card is not a move yet');
  assert.deepEqual(state.event, { type: 'flip', cards: [a], partId: 'camera', seq: 1 });

  state = play(state, c);
  assert.equal(state.moves, 1); assert.equal(state.misses, 1);
  assert.equal(state.event.type, 'miss');
  assert.ok(isFaceUp(state, a) && isFaceUp(state, c));
  state = pairsReducer(state, { type: 'hideMiss' });
  assert.ok(!isFaceUp(state, a) && !isFaceUp(state, c));

  state = play(state, a, b);
  assert.equal(state.moves, 2); assert.equal(state.matchedPairs, 1);
  assert.equal(state.event.type, 'match');
  assert.ok(state.cards[a].matched && state.cards[b].matched);
  assert.deepEqual(state.faceUp, []);
});

test('flipping a third card while a miss is showing turns the missed pair back and starts a new turn', () => {
  let state = ready('engineer', 8);
  const [a] = positionsOf(state, 'camera');
  const [b] = positionsOf(state, 'wheel');
  const [c] = positionsOf(state, 'solar');
  state = play(state, a, b, c);
  assert.deepEqual(state.faceUp, [c]);
  assert.equal(state.moves, 1);
  assert.equal(pairsReducer(state, { type: 'hideMiss' }), state, 'a late timer cannot hide the new card');
});

test('tapping one of the two missed cards keeps it up as the first card of a new turn', () => {
  let state = ready('engineer', 8);
  const [a, a2] = positionsOf(state, 'camera');
  const [b] = positionsOf(state, 'wheel');
  state = play(state, a, b, a);
  assert.deepEqual(state.faceUp, [a]);
  assert.equal(state.moves, 1);
  state = play(state, a2);
  assert.equal(state.event.type, 'match');
  assert.equal(state.moves, 2);
});

test('repeated, matched, out-of-range and post-win flips change nothing', () => {
  let state = ready('trainee', 9);
  const [a, b] = positionsOf(state, 'battery');
  state = play(state, a);
  assert.equal(play(state, a), state, 'the same card twice');
  state = play(state, b);
  assert.equal(play(state, a), state, 'a matched card');
  assert.equal(play(state, 99), state, 'no such card');
  assert.equal(pairsReducer(state, { type: 'unknown' }), state);
});

test('finding every pair wins, with the moves, misses and accuracy that were played', () => {
  let state = ready('trainee', 11);
  const [x] = positionsOf(state, 'camera');
  const [y] = positionsOf(state, 'wheel');
  state = play(state, x, y); // one miss
  for (const partId of PAIRS_LEVELS.trainee.parts) state = play(state, ...positionsOf(state, partId));
  assert.equal(state.phase, 'won');
  assert.equal(state.event.type, 'won');
  assert.equal(state.moves, 7); assert.equal(state.misses, 1);
  assert.equal(accuracy(state.pairs, state.moves), 86);
  const won = state;
  assert.equal(play(won, 0), won);
});

test('star targets: 3★ at ≤ 1.5 × pairs, 2★ at ≤ 2 × pairs, 1★ for finishing', () => {
  assert.deepEqual(starTargets('trainee'), { three: 9, two: 12 });
  assert.deepEqual(starTargets('engineer'), { three: 12, two: 16 });
  assert.deepEqual(starTargets('expert'), { three: 18, two: 24 });
  assert.equal(starsForMoves('trainee', 6), 3);
  assert.equal(starsForMoves('trainee', 9), 3);
  assert.equal(starsForMoves('trainee', 10), 2);
  assert.equal(starsForMoves('trainee', 12), 2);
  assert.equal(starsForMoves('trainee', 13), 1);
  assert.equal(starsForMoves('expert', 500), 1, 'finishing always earns a star, so every level can be passed');
  assert.throws(() => starTargets('master'), RangeError);
});

/*
  Simulated players drive the real reducer. A player remembers each card it has seen with the
  given probability, always takes a pair it knows, and otherwise turns an unseen card.
*/
function simulate(levelId, seed, memory, previewRemembered = 0) {
  const rng = createRng(seed);
  let state = createPairsGame(levelId, rng);
  const known = new Map();
  const remember = (index) => { if (rng() < memory) known.set(index, state.cards[index].partId); };
  if (state.phase === 'preview') {
    const order = state.cards.map((card) => card.id).sort(() => rng() - 0.5).slice(0, previewRemembered);
    for (const index of order) known.set(index, state.cards[index].partId);
    state = pairsReducer(state, { type: 'endPreview' });
  }
  while (state.phase !== 'won') {
    const open = state.cards.filter((card) => !card.matched).map((card) => card.id);
    const unseen = open.filter((index) => !known.has(index));
    const knownPair = () => {
      const seen = new Map();
      for (const [index, partId] of known) {
        if (state.cards[index].matched) continue;
        if (seen.has(partId)) return [seen.get(partId), index];
        seen.set(partId, index);
      }
      return null;
    };
    let pair = knownPair();
    if (!pair) {
      const pool = unseen.length ? unseen : open;
      const first = pool[Math.floor(rng() * pool.length)];
      const partner = [...known].find(([index, partId]) => index !== first && partId === state.cards[first].partId && !state.cards[index].matched);
      const rest = (unseen.length > 1 ? unseen : open).filter((index) => index !== first);
      pair = [first, partner ? partner[0] : rest[Math.floor(rng() * rest.length)]];
    }
    state = play(state, ...pair);
    if (state.event.type === 'miss') { pair.forEach(remember); state = pairsReducer(state, { type: 'hideMiss' }); }
  }
  return state.moves;
}

function starShares(levelId, memory, rounds, previewRemembered = 0) {
  const shares = { 1: 0, 2: 0, 3: 0 };
  for (let seed = 1; seed <= rounds; seed += 1) shares[starsForMoves(levelId, simulate(levelId, seed * 7919, memory, previewRemembered))] += 1;
  return Object.fromEntries(Object.entries(shares).map(([stars, count]) => [stars, count / rounds]));
}

test('fairness: a perfect-memory player can reach 3★ on every level, and harder levels are harder', () => {
  const rounds = 1500;
  const perfect = Object.fromEntries(LEVEL_IDS.map((levelId) => [levelId, starShares(levelId, 1, rounds)]));
  assert.ok(perfect.trainee[3] > 0.55, `Trainee 3★ ${perfect.trainee[3]}`);
  assert.ok(perfect.engineer[3] > 0.4, `Engineer 3★ ${perfect.engineer[3]}`);
  assert.ok(perfect.expert[3] > 0.2, `Expert 3★ ${perfect.expert[3]}`);
  assert.ok(perfect.trainee[3] > perfect.engineer[3] && perfect.engineer[3] > perfect.expert[3], 'difficulty rises with level');
  for (const levelId of LEVEL_IDS) assert.equal(perfect[levelId][1], 0, `${levelId}: perfect memory never drops to 1★`);
});

test('fairness: an average player usually earns 2★ or more, and random flipping earns only 1★', () => {
  const average = starShares('engineer', 0.6, 800);
  assert.ok(average[2] + average[3] > 0.75, `average Engineer ≥2★ ${average[2] + average[3]}`);
  const traineeWithPreview = starShares('trainee', 0.6, 800, 2);
  assert.ok(traineeWithPreview[3] > 0.45, `Trainee preview helps: 3★ ${traineeWithPreview[3]}`);
  for (const levelId of LEVEL_IDS) {
    const random = starShares(levelId, 0, 300);
    assert.ok(random[1] > 0.95, `${levelId}: random 1★ ${random[1]}`);
  }
});

test('the approved thresholds are recorded here for review: 3★ at pairs + 2 is out of reach with perfect memory', () => {
  const rounds = 1500;
  for (const [levelId, pairs] of [['engineer', 8], ['expert', 12]]) {
    let threeStars = 0;
    for (let seed = 1; seed <= rounds; seed += 1) if (simulate(levelId, seed * 7919, 1) <= pairs + 2) threeStars += 1;
    assert.ok(threeStars / rounds < 0.01, `${levelId}: ${threeStars}/${rounds}`);
  }
});
