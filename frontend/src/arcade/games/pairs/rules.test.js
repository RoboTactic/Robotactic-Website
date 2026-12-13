import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../services/rng.js';
import {
  PAIRS_LEVELS, PAIRS_PARTS, PAIRS_RANKS, PAIRS_SPECIALS, SCAN_REVEAL_MS, SHUFFLE_ANIMATION_MS, STAR_TURN_TARGETS,
  accuracy, createPairsGame, isFaceUp, pairsReducer, pairsToFind, rankForStars, remainingTiles, starTargets,
  starsForTurns, tileName,
} from './rules.js';

const LEVEL_IDS = ['trainee', 'engineer', 'expert', 'master', 'legend'];
const flip = (state, ...indexes) => indexes.reduce((s, index) => pairsReducer(s, { type: 'flip', index }), state);
const act = (state, type) => pairsReducer(state, { type });
const slotsOf = (state, face) => state.cards.filter((card) => !card.matched && card.face === face).map((card) => card.id);
const deal = (levelId, seed = 1) => createPairsGame(levelId, createRng(seed));
const facesOf = (state) => state.cards.map((card) => card.face);
const count = (items, value) => items.filter((item) => item === value).length;
const sortNumbers = (list) => [...list].sort((p, q) => p - q);

/* Two hidden part tiles that do not match (a guaranteed miss). */
function missPair(state) {
  const [a] = slotsOf(state, PAIRS_LEVELS[state.levelId].parts[0]);
  const [b] = slotsOf(state, PAIRS_LEVELS[state.levelId].parts[1]);
  return [a, b];
}

/* Matches every pair of the given faces, in order. */
const matchAll = (state, faces) => faces.reduce((s, face) => flip(s, ...slotsOf(s, face)), state);

// ── Boards ──────────────────────────────────────────────────────────────────

test('D6/D10a-1: each level deals its approved grid and contents, with no Clock and no start preview', () => {
  const expected = {
    trainee: { columns: 4, rows: 4, tiles: 16, parts: 8, shuffle: 0, joker: 0, pairs: 8 },
    engineer: { columns: 4, rows: 5, tiles: 20, parts: 9, shuffle: 2, joker: 0, pairs: 10 },
    expert: { columns: 5, rows: 5, tiles: 25, parts: 11, shuffle: 2, joker: 1, pairs: 12 },
    master: { columns: 5, rows: 6, tiles: 30, parts: 14, shuffle: 2, joker: 0, pairs: 15 },
    legend: { columns: 5, rows: 7, tiles: 35, parts: 16, shuffle: 2, joker: 1, pairs: 17 },
  };
  for (const levelId of LEVEL_IDS) {
    const want = expected[levelId];
    for (const seed of [1, 2, 3, 99]) {
      const state = deal(levelId, seed);
      const faces = facesOf(state);
      assert.equal(state.columns, want.columns); assert.equal(state.rows, want.rows);
      assert.ok(state.columns <= 5, 'never more than 5 columns');
      assert.equal(state.cards.length, want.tiles);
      assert.equal(state.columns * state.rows, want.tiles, 'the grid is exactly full');
      assert.equal(PAIRS_LEVELS[levelId].parts.length, want.parts);
      assert.equal(new Set(PAIRS_LEVELS[levelId].parts).size, want.parts);
      for (const partId of PAIRS_LEVELS[levelId].parts) assert.equal(count(faces, partId), 2, `${levelId}: ${partId}`);
      assert.equal(count(faces, 'shuffle'), want.shuffle);
      assert.equal(count(faces, 'joker'), want.joker);
      assert.equal(count(faces, 'clock'), 0, 'no Clock in Classic');
      assert.equal(state.pairs, want.pairs); assert.equal(pairsToFind(levelId), want.pairs);
      assert.ok(faces.every((face) => tileName(face)), 'every tile has a spoken name');
      assert.equal(state.phase, 'ready', 'no preview phase');
      assert.ok(state.cards.every((_, index) => !isFaceUp(state, index)), 'every tile starts face down');
      assert.equal(state.turns, 0); assert.equal(state.scan, 'ready');
    }
    assert.equal(PAIRS_LEVELS[levelId].previewMs, undefined, 'the Trainee start preview is gone');
  }
  const { lookAlikes, parts } = PAIRS_LEVELS.expert;
  assert.ok(lookAlikes.flat().every((partId) => parts.includes(partId) && PAIRS_PARTS[partId]), 'look-alikes are real, distinct parts');
  assert.equal(new Set(lookAlikes.flat()).size, 8);
  assert.deepEqual(Object.keys(PAIRS_SPECIALS).sort(), ['joker', 'shuffle']);
  assert.equal(SCAN_REVEAL_MS, 2000);
  assert.equal(SHUFFLE_ANIMATION_MS, 700);
});

test('deals are reproducible from a seed and differ between seeds', () => {
  const order = (seed) => facesOf(deal('expert', seed)).join();
  assert.equal(order(42), order(42));
  assert.notEqual(order(42), order(43));
  assert.equal(deal('expert', 42).shuffleSeed, deal('expert', 42).shuffleSeed);
});

test('the deal puts the Joker in every slot about equally often', () => {
  const counts = new Array(25).fill(0);
  const rng = createRng(99);
  const rounds = 10000;
  for (let i = 0; i < rounds; i += 1) {
    createPairsGame('expert', rng).cards.forEach((card, index) => { if (card.face === 'joker') counts[index] += 1; });
  }
  const expected = rounds / 25;
  for (const value of counts) assert.ok(Math.abs(value - expected) / expected < 0.2, `${value} vs ${expected}`);
});

// ── Turns ───────────────────────────────────────────────────────────────────

test('a match removes both tiles in one turn; a miss counts one turn and shows both until hidden', () => {
  let state = deal('engineer', 5);
  const [a, b] = slotsOf(state, 'camera');
  const [c] = slotsOf(state, 'wheel');

  state = flip(state, a);
  assert.equal(state.phase, 'playing');
  assert.equal(state.turns, 0, 'one tile is not a turn yet');
  assert.deepEqual(state.event, { type: 'flip', cards: [a], face: 'camera', seq: 1 });

  state = flip(state, c);
  assert.equal(state.turns, 1); assert.equal(state.misses, 1);
  assert.equal(state.event.type, 'miss');
  assert.ok(isFaceUp(state, a) && isFaceUp(state, c));
  state = act(state, 'hideMiss');
  assert.ok(!isFaceUp(state, a) && !isFaceUp(state, c));

  state = flip(state, a, b);
  assert.equal(state.turns, 2); assert.equal(state.matchedPairs, 1);
  assert.equal(state.event.type, 'match');
  assert.ok(state.cards[a].matched && state.cards[b].matched, 'matched tiles leave the board');
  assert.ok(!isFaceUp(state, a) && !isFaceUp(state, b), 'their slots are empty');
  assert.equal(remainingTiles(state), 18);
  assert.equal(state.cards.length, 20, 'the grid keeps its slots');
  assert.deepEqual(state.faceUp, []);
});

test('flipping a third tile while a miss is showing turns the missed pair back and starts a new turn', () => {
  let state = deal('engineer', 8);
  const [a] = slotsOf(state, 'camera');
  const [b] = slotsOf(state, 'wheel');
  const [c] = slotsOf(state, 'solar');
  state = flip(state, a, b, c);
  assert.deepEqual(state.faceUp, [c]);
  assert.equal(state.turns, 1);
  assert.equal(act(state, 'hideMiss'), state, 'a late timer cannot hide the new tile');
});

test('tapping one of the two missed tiles keeps it up as the first tile of a new turn', () => {
  let state = deal('engineer', 8);
  const [a, a2] = slotsOf(state, 'camera');
  const [b] = slotsOf(state, 'wheel');
  state = flip(state, a, b, a);
  assert.deepEqual(state.faceUp, [a]);
  assert.equal(state.turns, 1);
  state = flip(state, a2);
  assert.equal(state.event.type, 'match');
  assert.equal(state.turns, 2);
});

test('repeated, matched, out-of-range and post-win flips change nothing', () => {
  let state = deal('trainee', 9);
  const [a, b] = slotsOf(state, 'battery');
  state = flip(state, a);
  assert.equal(flip(state, a), state, 'the same tile twice');
  state = flip(state, b);
  assert.equal(flip(state, a), state, 'a matched (empty) slot');
  assert.equal(flip(state, 99), state, 'no such slot');
  assert.equal(flip(state, -1), state, 'no such slot');
  assert.equal(pairsReducer(state, { type: 'unknown' }), state);
});

test('finding every pair wins, with the turns, misses and accuracy that were played', () => {
  let state = deal('trainee', 11);
  state = flip(state, ...missPair(state)); // one miss
  state = matchAll(state, PAIRS_LEVELS.trainee.parts);
  assert.equal(state.phase, 'won');
  assert.equal(state.event.type, 'won');
  assert.equal(state.turns, 9); assert.equal(state.misses, 1); assert.equal(state.matches, 8);
  assert.equal(accuracy(state), 89);
  assert.ok(state.cards.every((card) => card.matched), 'the board is clear');
  assert.equal(flip(state, 0), state);
  assert.equal(act(state, 'scan'), state, 'no Scan after the win');
});

// ── Scan (D7, D27) ──────────────────────────────────────────────────────────

test('Scan costs exactly one turn, shows every face-down tile and blocks tiles until the reveal ends', () => {
  for (const levelId of LEVEL_IDS) {
    let state = deal(levelId, 21);
    state = flip(state, ...slotsOf(state, PAIRS_LEVELS[levelId].parts[2])); // one pair gone
    const before = state;
    state = act(state, 'scan');
    assert.equal(state.turns, before.turns + 1, 'exactly one turn');
    assert.equal(state.scan, 'revealing');
    assert.equal(state.event.type, 'scan');
    assert.deepEqual(state.cards, before.cards, 'Scan never changes tiles or positions');
    state.cards.forEach((card, index) => assert.equal(isFaceUp(state, index), !card.matched, `${levelId} slot ${index}`));
    assert.equal(flip(state, slotsOf(state, PAIRS_LEVELS[levelId].parts[0])[0]), state, 'tiles are not interactive during the reveal');
    assert.equal(act(state, 'scan'), state, 'no second Scan while revealing');
    state = act(state, 'endScan');
    assert.equal(state.scan, 'used');
    assert.ok(state.cards.every((_, index) => !isFaceUp(state, index)), 'the reveal ends face down');
    assert.equal(act(state, 'scan'), state, 'one Scan per round');
    assert.equal(act(state, 'endScan'), state, 'a late timer changes nothing');
    assert.equal(state.turns, before.turns + 1);
  }
});

test('Scan can open a round (it counts its turn and starts play)', () => {
  const state = act(deal('trainee', 4), 'scan');
  assert.equal(state.phase, 'playing');
  assert.equal(state.turns, 1);
});

test('Scan closes an open tile and a displayed miss at no extra cost', () => {
  let state = deal('engineer', 13);
  const [a] = slotsOf(state, 'camera');
  state = flip(state, a);
  state = act(state, 'scan');
  assert.deepEqual(state.faceUp, []); assert.equal(state.turns, 1, 'the open tile is closed for free');
  assert.deepEqual(state.event.closed, [a]);

  let miss = deal('engineer', 13);
  miss = flip(miss, ...missPair(miss));
  assert.equal(miss.turns, 1);
  miss = act(miss, 'scan');
  assert.deepEqual(miss.faceUp, []); assert.equal(miss.turns, 2, 'the miss turn plus the Scan, nothing more');
  miss = act(miss, 'endScan');
  assert.equal(act(miss, 'hideMiss'), miss, 'the old miss cannot be hidden twice');
  assert.ok(miss.cards.every((_, index) => !isFaceUp(miss, index)));
});

test('Scan closes an open Joker cleanly, and the Joker still works afterwards', () => {
  let state = deal('expert', 17);
  const [joker] = slotsOf(state, 'joker');
  state = flip(state, joker);
  state = act(state, 'scan');
  assert.deepEqual(state.faceUp, []);
  state = act(state, 'endScan');
  assert.ok(!isFaceUp(state, joker));
  const [x, partner] = slotsOf(state, 'camera');
  state = flip(state, joker, x);
  assert.ok(state.cards[joker].matched && state.cards[x].matched && state.cards[partner].matched);
  assert.equal(state.turns, 2);
});

// ── Joker (D8, D10a-2, D27) ─────────────────────────────────────────────────

test('Joker with any tile, in either order, removes that tile and its partner in one turn', () => {
  for (const order of ['joker-first', 'tile-first']) {
    let state = deal('expert', 31);
    const [joker] = slotsOf(state, 'joker');
    const [x, partner] = slotsOf(state, 'gear');
    state = order === 'joker-first' ? flip(state, joker, x) : flip(state, x, joker);
    assert.equal(state.turns, 1, order);
    assert.equal(state.event.type, 'match');
    assert.equal(state.event.joker, joker);
    assert.equal(state.event.face, 'gear');
    assert.deepEqual(sortNumbers(state.event.cards), sortNumbers([joker, x, partner]));
    assert.ok([joker, x, partner].every((slot) => state.cards[slot].matched));
    assert.equal(remainingTiles(state), 22);
    assert.equal(state.matchedPairs, 1);
    assert.equal(state.misses, 0);
  }
});

test('Joker with a Shuffle tile, in either order, completes the Shuffle pair and shuffles in one turn', () => {
  for (const order of ['joker-first', 'tile-first']) {
    let state = deal('expert', 37);
    const [joker] = slotsOf(state, 'joker');
    const [s1, s2] = slotsOf(state, 'shuffle');
    state = order === 'joker-first' ? flip(state, joker, s2) : flip(state, s1, joker);
    assert.equal(state.turns, 1);
    assert.equal(state.event.special, 'shuffle');
    assert.ok([joker, s1, s2].every((slot) => state.cards[slot].matched));
    assert.equal(state.shuffled, true);
    assert.equal(state.event.shuffledSlots.length, 22, 'the 22 hidden tiles were permuted');
  }
});

test('a Joker left as the only tile resolves by itself, clears the board and adds no turn', () => {
  let state = deal('expert', 41);
  const parts = PAIRS_LEVELS.expert.parts;
  state = matchAll(state, ['shuffle']); // the Joker may move in the Shuffle
  state = matchAll(state, parts.slice(0, -1));
  assert.equal(state.phase, 'playing');
  assert.equal(remainingTiles(state), 3);
  const turnsBefore = state.turns;
  state = matchAll(state, parts.slice(-1));
  assert.equal(state.phase, 'won');
  assert.equal(state.turns, turnsBefore + 1, 'only the last pair counts; the Joker adds nothing');
  assert.equal(state.turns, 12);
  assert.ok(state.cards.every((card) => card.matched));
  assert.notEqual(state.event.jokerAuto, null);
  assert.equal(state.cards[state.event.jokerAuto].face, 'joker');
  assert.ok(state.event.cards.includes(state.event.jokerAuto));
});

// ── Shuffle (D10a-2) ────────────────────────────────────────────────────────

test('Shuffle permutes only unmatched face-down tiles among their own slots; empty slots stay empty', () => {
  let moved = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    let state = deal('expert', seed);
    state = matchAll(state, ['solar', 'led']);
    state = flip(state, ...missPair(state)); // a miss on display is closed by the next flip
    assert.equal(state.event.type, 'miss');
    const before = state;
    state = matchAll(state, ['shuffle']);
    const hidden = before.cards.filter((card) => !card.matched && card.face !== 'shuffle').map((card) => card.id);
    assert.deepEqual(state.event.shuffledSlots, hidden, 'the permuted slots are exactly the hidden tiles');
    for (const card of state.cards) {
      if (before.cards[card.id].matched || before.cards[card.id].face === 'shuffle') {
        assert.ok(card.matched, 'a removed slot stays empty');
        assert.equal(card.face, before.cards[card.id].face);
      }
    }
    const faces = (cards) => cards.filter((card) => !card.matched && card.face !== 'shuffle').map((card) => card.face).sort();
    assert.deepEqual(faces(state.cards), faces(before.cards), 'the same tiles, in new places');
    assert.equal(state.cards.length, 25);
    assert.ok(state.cards.every((_, index) => !isFaceUp(state, index)), 'nothing is left open');
    if (hidden.some((slot) => state.cards[slot].face !== before.cards[slot].face)) moved += 1;
  }
  assert.ok(moved >= 39, `the permutation moves tiles (${moved}/40)`);
});

test('Shuffle happens at most once per board and only for the match that completes it', () => {
  let state = deal('engineer', 7);
  state = matchAll(state, ['shuffle']);
  assert.equal(state.shuffled, true);
  assert.equal(state.event.shuffledSlots.length, 18);
  const afterShuffle = facesOf(state);
  state = matchAll(state, ['camera']);
  assert.deepEqual(state.event.shuffledSlots, [], 'later matches never shuffle');
  assert.deepEqual(facesOf(state), afterShuffle, 'later matches move nothing');

  // The guard holds even for a board that somehow had a second Shuffle pair.
  let crafted = deal('engineer', 7);
  const [c1, c2] = slotsOf(crafted, 'camera');
  crafted = { ...crafted, shuffled: true, cards: crafted.cards.map((card) => (card.id === c1 || card.id === c2 ? { ...card, face: 'shuffle' } : card)) };
  const before = facesOf(crafted);
  crafted = flip(crafted, c1, c2);
  assert.deepEqual(crafted.event.shuffledSlots, []);
  assert.deepEqual(facesOf(crafted), before);
});

test('Shuffle is reproducible: the same seed and inputs always give the same new layout', () => {
  const run = (seed) => matchAll(deal('expert', seed), ['wheel', 'shuffle']);
  assert.deepEqual(run(55), run(55));
  assert.notDeepEqual(facesOf(run(55)), facesOf(run(56)));
});

test('Shuffle as the last pair clears the board without a reshuffle', () => {
  let state = deal('engineer', 3);
  state = matchAll(state, PAIRS_LEVELS.engineer.parts);
  assert.equal(remainingTiles(state), 2);
  state = matchAll(state, ['shuffle']);
  assert.equal(state.phase, 'won');
  assert.deepEqual(state.event.shuffledSlots, []);
  assert.equal(state.turns, 10);
});

test('Shuffle that leaves only the Joker resolves it by itself and clears the board', () => {
  for (const jokerUsedFirst of [false, true]) {
    let state = deal('expert', 5);
    const parts = PAIRS_LEVELS.expert.parts;
    if (jokerUsedFirst) {
      // Joker + a part, then the Shuffle pair is last: nothing is hidden, the board clears.
      state = matchAll(state, parts.slice(0, -1));
      state = flip(state, slotsOf(state, 'joker')[0], slotsOf(state, parts.at(-1))[0]);
      state = matchAll(state, ['shuffle']);
      assert.equal(state.event.jokerAuto, null);
    } else {
      state = matchAll(state, parts);
      assert.equal(remainingTiles(state), 3);
      state = matchAll(state, ['shuffle']);
      assert.notEqual(state.event.jokerAuto, null, 'the lone Joker resolves');
    }
    assert.equal(state.phase, 'won');
    assert.deepEqual(state.event.shuffledSlots, []);
    assert.equal(state.turns, 12, 'the Joker resolving by itself adds no turn');
  }
});

test('Shuffle with one hidden pair left may swap the two tiles, and play continues normally', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    let state = deal('engineer', seed);
    state = matchAll(state, PAIRS_LEVELS.engineer.parts.slice(0, -1));
    const [a, b] = slotsOf(state, PAIRS_LEVELS.engineer.parts.at(-1));
    state = matchAll(state, ['shuffle']);
    assert.equal(state.phase, 'playing');
    assert.deepEqual(state.event.shuffledSlots, sortNumbers([a, b]));
    assert.equal(state.cards[a].face, state.cards[b].face, 'the last two tiles are still a pair');
    state = flip(state, a, b);
    assert.equal(state.phase, 'won');
  }
});

// ── Stars (D28, provisional) and ranks (D10b-1) ─────────────────────────────

test('D28 star targets, checked on both sides of every boundary; any cleared board earns 1★', () => {
  assert.deepEqual(STAR_TURN_TARGETS, {
    trainee: { three: 11, two: 14 }, engineer: { three: 15, two: 20 }, expert: { three: 18, two: 25 },
    master: { three: 23, two: 32 }, legend: { three: 26, two: 36 },
  });
  for (const levelId of LEVEL_IDS) assert.deepEqual(starTargets(levelId), STAR_TURN_TARGETS[levelId]);
  const cases = [
    ['trainee', 11, 3], ['trainee', 12, 2], ['trainee', 14, 2], ['trainee', 15, 1],
    ['engineer', 15, 3], ['engineer', 16, 2], ['engineer', 20, 2], ['engineer', 21, 1],
    ['expert', 18, 3], ['expert', 19, 2], ['expert', 25, 2], ['expert', 26, 1],
    ['master', 23, 3], ['master', 24, 2], ['master', 32, 2], ['master', 33, 1],
    ['legend', 26, 3], ['legend', 27, 2], ['legend', 36, 2], ['legend', 37, 1],
    ['trainee', 8, 3], ['expert', 500, 1],
  ];
  for (const [levelId, turns, stars] of cases) assert.equal(starsForTurns(levelId, turns), stars, `${levelId} ${turns}`);
  assert.throws(() => starTargets('grandmaster'), RangeError);
});

test('a Scan counts as one turn towards the stars', () => {
  let state = act(deal('trainee', 6), 'scan');
  state = act(state, 'endScan');
  state = flip(state, ...missPair(state), ...missPair(state)); // two misses
  state = act(state, 'hideMiss');
  state = matchAll(state, PAIRS_LEVELS.trainee.parts);
  assert.equal(state.turns, 1 + 2 + 8);
  assert.equal(starsForTurns('trainee', state.turns), 3);
  assert.equal(starsForTurns('trainee', state.turns + 1), 2, 'one more turn would cost the third star');
});

test('D10b-1 ranks from the total of best Classic stars over five levels, boundaries 5/6 and 10/11', () => {
  const name = (stars) => rankForStars(stars).name[1];
  assert.equal(name(0), 'Junior Detective');
  assert.equal(name(5), 'Junior Detective');
  assert.equal(name(6), 'Skilled Detective');
  assert.equal(name(10), 'Skilled Detective');
  assert.equal(name(11), 'Memory Master');
  assert.equal(name(15), 'Memory Master');
  assert.deepEqual(PAIRS_RANKS.map((rank) => rank.name[0]), ['محقّق مبتدئ', 'محقّق ماهر', 'أستاذ الذاكرة']);
  assert.deepEqual(PAIRS_RANKS.map((rank) => rank.tier), [1, 2, 3]);
  for (const bad of [-1, 16, 2.5, '4', undefined]) assert.throws(() => rankForStars(bad), RangeError);
});

// ── Determinism and "every game ends" ───────────────────────────────────────

/*
  A random player that drives the real reducer. It remembers each tile it sees with probability
  `memory`, takes a pair it knows (using the Joker with a known tile), presses Scan at random
  moments, ends the reveal and hides misses at random times, and sometimes sends actions that must
  be ignored (flips during the reveal, a second Scan, flips on empty slots).
*/
function chooseAction(state, rng, memory, known) {
  const open = state.cards.filter((card) => !card.matched).map((card) => card.id);
  if (state.scan === 'revealing') {
    if (rng() < 0.6) return { type: 'endScan' };
    return rng() < 0.5 ? { type: 'flip', index: open[Math.floor(rng() * open.length)] } : { type: 'scan' };
  }
  if (state.scan === 'ready' && rng() < 0.08) return { type: 'scan' };
  if (rng() < 0.03) return { type: 'flip', index: Math.floor(rng() * state.cards.length) }; // maybe an empty slot
  const missShowing = state.event?.type === 'miss' && state.faceUp.length === 2;
  if (missShowing && rng() < 0.5) return { type: 'hideMiss' };
  const current = missShowing ? [] : state.faceUp;
  const candidates = open.filter((index) => !current.includes(index));
  if (rng() < memory && current.length === 1) {
    const want = state.cards[current[0]].face;
    const partner = [...known].find(([index, face]) => index !== current[0] && !state.cards[index].matched
      && (face === want || face === 'joker' || want === 'joker'));
    if (partner) return { type: 'flip', index: partner[0] };
  }
  if (rng() < memory && current.length === 0) {
    const seen = new Map();
    for (const [index, face] of known) {
      if (state.cards[index].matched) continue;
      if (seen.has(face)) return { type: 'flip', index: seen.get(face) };
      seen.set(face, index);
    }
  }
  return { type: 'flip', index: candidates[Math.floor(rng() * candidates.length)] };
}

/* Every action that changes the state from here (stops at the first when `any`). */
function progressingActions(state, any = false) {
  const actions = [{ type: 'scan' }, { type: 'endScan' }, { type: 'hideMiss' }, ...state.cards.map((_, index) => ({ type: 'flip', index }))];
  const found = [];
  for (const action of actions) {
    if (pairsReducer(state, action) !== state) { found.push(action); if (any) break; }
  }
  return found;
}

function checkStep(before, after, levelId) {
  assert.equal(after.cards.length, before.cards.length, 'tile count never changes');
  for (const card of after.cards) if (before.cards[card.id].matched) assert.ok(card.matched, 'a removed tile never comes back');
  const faces = after.cards.filter((card) => !card.matched).map((card) => card.face);
  for (const face of new Set(faces)) assert.equal(count(faces, face), face === 'joker' ? 1 : 2, `${face} count`);
  if (!PAIRS_LEVELS[levelId].joker) assert.equal(count(faces, 'joker'), 0);
  assert.ok(after.faceUp.length <= 2 && after.faceUp.every((index) => !after.cards[index].matched));
  assert.ok(after.turns === before.turns || after.turns === before.turns + 1, 'at most one turn per action');
  if (after.phase === 'won') assert.equal(faces.length, 0);
  else assert.ok(faces.length > 0, 'an empty board is always a won board');
}

function playRandomGame(levelId, seed, { memory, turnCap }) {
  const rng = createRng(seed ^ 0x5bd1e995);
  let state = createPairsGame(levelId, createRng(seed));
  const known = new Map();
  const log = [];
  let scans = 0;
  let shuffles = 0;
  while (state.phase !== 'won') {
    assert.ok(progressingActions(state, true).length > 0, `${levelId}#${seed}: stuck after ${log.length} actions`);
    const action = chooseAction(state, rng, memory, known);
    const next = pairsReducer(state, action);
    checkStep(state, next, levelId);
    if (next.event !== state.event) {
      if (next.event.type === 'scan') {
        scans += 1;
        for (const card of next.cards) if (!card.matched && rng() < memory) known.set(card.id, card.face);
      }
      if (next.event.shuffledSlots?.length) { shuffles += 1; known.clear(); }
      for (const index of next.event.cards ?? []) if (rng() < memory) known.set(index, next.cards[index].face);
    }
    log.push(action);
    state = next;
    assert.ok(state.turns <= turnCap, `${levelId}#${seed}: over the ${turnCap}-turn cap`);
  }
  assert.ok(scans <= 1, 'one Scan per round');
  assert.ok(shuffles <= 1, 'one Shuffle per board');
  assert.deepEqual(progressingActions(state), [], 'a won board accepts nothing more');
  return { state, log, scans };
}

test('replaying a round with the same seed and inputs gives the same result, step by step', () => {
  for (const levelId of LEVEL_IDS) {
    for (const seed of [2024, 77, 31337]) {
      const { state, log } = playRandomGame(levelId, seed, { memory: 0.7, turnCap: 2000 });
      const replay = log.reduce((s, action) => pairsReducer(s, action), createPairsGame(levelId, createRng(seed)));
      assert.deepEqual(replay, state);
    }
  }
});

/*
  Every game ends (Classic): GAMES_PER_LEVEL random games per level, players from no memory to
  perfect memory, Scan pressed at random moments (sometimes never), the Joker and Shuffle wherever
  the deal puts them. Every reachable state is either won or has an action that changes it, and no
  game reaches the turn cap. The release gate asks for ≥ 100,000 per level (section 7); this count
  keeps the unit suite fast.
*/
test('every game ends: 10,000 random games per level, each state won or with a progressing action', () => {
  const GAMES_PER_LEVEL = 10000;
  const TURN_CAP = 2000;
  for (const levelId of LEVEL_IDS) {
    let longest = 0;
    let scanned = 0;
    for (let game = 1; game <= GAMES_PER_LEVEL; game += 1) {
      const memory = [0, 0.3, 0.6, 1][game % 4];
      const { state, scans } = playRandomGame(levelId, game * 7919 + levelId.length, { memory, turnCap: TURN_CAP });
      assert.equal(state.phase, 'won');
      longest = Math.max(longest, state.turns);
      scanned += scans;
    }
    assert.ok(longest < TURN_CAP, `${levelId}: longest game ${longest} turns`);
    assert.ok(scanned > GAMES_PER_LEVEL / 2, `${levelId}: Scan was exercised (${scanned} games)`);
  }
});
