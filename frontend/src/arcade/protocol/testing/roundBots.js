/*
  Test players for server-held rounds (used by the protocol tests only; nothing in the app imports
  this file). Each plays one round to its end through the engine and hands every response to
  `check` so the tests can inspect it.

  Robo Factory, Robo Snake, Circuit Rush and Face Lab play only from what the server sent: the
  streamed games keep their own copy of the round, built from revealed content, exactly as a
  device would, and must stay equal to the server's view at every sync. Robo Pairs and Robo Recall
  are memory games: their players read the server's round (a perfect memory) to choose actions,
  while still sending them one by one through the protocol.
*/
import * as roundEngine from '../roundEngine.js';
import { FACTORY_STATIONS, createFactoryGame, factoryReducer, isTwoValue, partValues, revealOrders, robotAt } from '../../games/factory/rules.js';
import { solve } from '../../games/circuit/rules.js';
import { DIRECTIONS, createSnakeGame, inArena, isObstacle, isFinished as snakeFinished, snakeReducer, withOrbSeeds } from '../../games/snake/rules.js';
import { FACELAB_LEVELS, robotToIndexes } from '../../games/facelab/rules.js';

const omit = (object, keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/*
  Every player takes an optional `engine` ({ openRound, playActions }), the real one by default. A test
  passes a wrapper to record the batches a player sends, so they can be replayed through a service.
*/

/* One action at a time (stepped games). */
function stepper(gameId, levelId, draw, check, { openRound, playActions } = roundEngine) {
  let { round, response } = openRound(gameId, levelId, draw);
  check(response, round);
  let n = 0;
  return {
    get round() { return round; },
    get response() { return response; },
    send(fields) {
      n += 1;
      ({ round, response } = playActions(round, [{ n, ...fields }], draw));
      check(response, round);
      return response;
    },
  };
}

function playPairs(levelId, draw, check, { engine = roundEngine } = {}) {
  const game = stepper('robo-pairs', levelId, draw, check, engine);
  for (let guard = 0; guard < 500 && !game.response.done; guard += 1) {
    const { cards, faceUp } = game.round.state;
    if (faceUp.length === 2) { game.send({ type: 'hideMiss' }); continue; }
    const left = cards.filter((card) => !card.matched);
    const first = faceUp.length === 1 ? cards[faceUp[0]] : left[0];
    if (faceUp.length === 0) { game.send({ type: 'flip', index: first.id }); continue; }
    // The Joker takes any tile; any other tile takes its partner.
    const second = first.face === 'joker' ? left.find((card) => card.id !== first.id) : left.find((card) => card.id !== first.id && card.face === first.face) ?? left.find((card) => card.face === 'joker');
    game.send({ type: 'flip', index: second.id });
  }
  return game.response;
}

function playRecall(levelId, draw, check, { engine = roundEngine } = {}) {
  const game = stepper('robo-recall', levelId, draw, check, engine);
  let at = 0;
  for (let guard = 0; guard < 5000 && !game.response.done; guard += 1) {
    const state = game.round.state;
    at += 400;
    if (state.phase === 'ready') game.send({ type: 'start' });
    else if (state.phase === 'demo') game.send({ type: 'demoNext', index: state.demoIndex, at });
    else if (state.phase === 'input') game.send({ type: 'press', signal: state.sequence[state.inputIndex], index: state.inputIndex, at });
    else if (state.phase === 'cleared') game.send({ type: 'next' });
    else game.send({ type: 'retry' });
  }
  return game.response;
}

/* Circuit Rush: the board is on the screen, so the player solves the board it was sent. */
function playCircuit(levelId, draw, check, { engine = roundEngine } = {}) {
  const game = stepper('circuit-rush', levelId, draw, check, engine);
  const plan = solve(game.response.view.board);
  let at = 0;
  for (const { index, turns } of plan.turns) {
    for (let i = 0; i < turns && !game.response.done; i += 1) { at += 700; game.send({ type: 'turn', index, at }); }
  }
  return game.response;
}

/* Face Lab: one part at a time, from the number of right parts each check reports. */
function playFaceLab(levelId, draw, check, { engine = roundEngine } = {}) {
  const game = stepper('face-lab', levelId, draw, check, engine);
  const counts = Object.values(FACELAB_LEVELS[levelId].parts).map((options) => options.length);
  const tried = new Set();
  let at = 0;
  const ask = (indexes) => {
    tried.add(indexes.join());
    at += 1500;
    const response = game.send({ type: 'check', robot: indexes, at });
    return response.view.checks.at(-1).correct;
  };
  let base = robotToIndexes(levelId, game.response.view.robot);
  let right = ask(base);
  for (let part = 0; part < counts.length && !game.response.done; part += 1) {
    for (let option = 0; option < counts[part] && !game.response.done; option += 1) {
      if (option === base[part]) continue;
      const candidate = base.map((value, i) => (i === part ? option : value));
      if (tried.has(candidate.join())) continue;
      const correct = ask(candidate);
      if (correct > right) { base = candidate; right = correct; break; }
      if (correct < right) break; // the part was already right
    }
  }
  return game.response;
}

/* Robo Factory: the device's own copy, fed only the orders the server revealed. */
function playFactory(levelId, draw, check, { onSync, engine: { openRound, playActions } = roundEngine } = {}) {
  let { round, response } = openRound('robo-factory', levelId, draw);
  check(response, round);
  let local = revealOrders(createFactoryGame(levelId, null, { orders: [], revealed: true }), response.reveal?.orders ?? {});
  onSync?.(local, response, round);
  let n = 0;
  let at = 0;
  for (let guard = 0; guard < 1000 && !response.done; guard += 1) {
    const batch = [];
    const act = (fields) => { n += 1; batch.push({ n, ...fields }); local = factoryReducer(local, fields); };
    for (const station of FACTORY_STATIONS) {
      const robot = robotAt(local, station);
      if (!robot) continue;
      if (robot.order === null) throw new Error(`Robot ${robot.id} is on the belt before its order was revealed`);
      const want = robot.order[station];
      for (const option of isTwoValue(want) ? partValues(want) : [want]) act({ type: 'fit', station, option, progress: 0.2 });
    }
    at += 1000;
    act(local.belt === 'manual' ? { type: 'advance', from: local.step, by: 'auto', at } : { type: 'advance', from: local.step, at });
    ({ round, response } = playActions(round, batch, draw));
    check(response, round);
    local = revealOrders(local, response.reveal?.orders ?? {});
    onSync?.(local, response, round);
  }
  return response;
}

/* Steers by the shortest safe path to the orb (as the Snake rules test's player does). */
function snakeMove(state) {
  const { size } = state;
  const body = new Set(state.snake.slice(0, -1).map((c) => `${c.x},${c.y}`));
  const head = state.snake[0];
  const free = (c) => inArena(size, c) && !isObstacle(state.levelId, c) && !body.has(`${c.x},${c.y}`);
  const dirs = Object.entries(DIRECTIONS).filter(([dir]) => dir !== { up: 'down', down: 'up', left: 'right', right: 'left' }[state.dir]);
  const room = (start) => {
    const seen = new Set([`${start.x},${start.y}`]); const todo = [start];
    while (todo.length && seen.size < 60) { const c = todo.pop(); for (const m of Object.values(DIRECTIONS)) { const next = { x: c.x + m.x, y: c.y + m.y }; const k = `${next.x},${next.y}`; if (free(next) && !seen.has(k)) { seen.add(k); todo.push(next); } } }
    return seen.size;
  };
  if (state.orb) {
    const prev = new Map([[`${head.x},${head.y}`, null]]); const todo = [head];
    while (todo.length) {
      const c = todo.shift();
      if (c.x === state.orb.x && c.y === state.orb.y) {
        let step = c; while (prev.get(`${step.x},${step.y}`) && prev.get(`${step.x},${step.y}`) !== head) step = prev.get(`${step.x},${step.y}`);
        const found = dirs.find(([, m]) => head.x + m.x === step.x && head.y + m.y === step.y);
        if (found && room(step) > state.snake.length) return found[0];
        break;
      }
      for (const [, m] of c === head ? dirs : Object.entries(DIRECTIONS)) {
        const next = { x: c.x + m.x, y: c.y + m.y }; const k = `${next.x},${next.y}`;
        if (free(next) && !prev.has(k)) { prev.set(k, c); todo.push(next); }
      }
    }
  }
  const options = dirs.map(([dir, m]) => [dir, { x: head.x + m.x, y: head.y + m.y }]).filter(([, c]) => free(c));
  options.sort((a, b) => room(b[1]) - room(a[1]));
  return options[0]?.[0] ?? state.dir;
}

/* Robo Snake: the device's own copy, with the orb seeds the server revealed; it syncs when an orb is placed. */
function playSnake(levelId, draw, check, { onSync, batchLimit = 120, engine: { openRound, playActions } = roundEngine } = {}) {
  let { round, response } = openRound('robo-snake', levelId, draw);
  check(response, round);
  let local = createSnakeGame(levelId, null, { orbSeeds: response.reveal.orbSeeds });
  onSync?.(local, response, round);
  let n = 0;
  let batch = [];
  const act = (fields) => { n += 1; batch.push({ n, ...fields }); local = snakeReducer(local, fields); };
  const sync = () => {
    ({ round, response } = playActions(round, batch, draw));
    batch = [];
    check(response, round);
    if (response.reveal?.orbSeeds) local = withOrbSeeds(local, response.reveal.orbSeeds);
    onSync?.(local, response, round);
  };
  const first = snakeMove(local);
  act({ type: 'turn', dir: first === 'left' ? 'up' : first });
  for (let guard = 0; guard < 6000 && !snakeFinished(local); guard += 1) {
    const orbs = local.orbs;
    act({ type: 'turn', dir: snakeMove(local) });
    act({ type: 'tick' });
    if (local.orbs !== orbs || batch.length >= batchLimit || snakeFinished(local)) sync();
  }
  if (batch.length) sync();
  return response;
}

export const ROUND_BOTS = Object.freeze({
  'robo-pairs': playPairs,
  'robo-recall': playRecall,
  'circuit-rush': playCircuit,
  'face-lab': playFaceLab,
  'robo-factory': playFactory,
  'robo-snake': playSnake,
});
export { omit };
