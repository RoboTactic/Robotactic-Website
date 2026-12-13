import { MAX_INTEGRITY, STEP, cloneGame, createGame, stepGame } from './engine.js';

/*
  Proves a level can be finished, by playing it. A beam search tries the six things a player can
  do (wait, run either way, jump, run and jump either way) a few frames at a time, through the same
  stepGame the page uses, and keeps the attempts that are furthest along. An attempt that takes any
  damage is dropped, so a solution is a clean run; it comes back as the list of actions that played
  it, so it can be played again step for step (driverFor). Used by the tests; never loaded by the page.
*/
const ACTIONS = [{}, { right: true }, { left: true }, { right: true, jump: true }, { left: true, jump: true }, { jump: true }];
const REQUIRED = new Set(['core', 'key', 'breakerA', 'breakerB']);

export function solveLevel(level, { beam = 160, frames = 6, maxSeconds = 150 } = {}) {
  const objectives = level.items.map((item, index) => ({ ...item, index })).filter((item) => REQUIRED.has(item.type)).sort((a, b) => a.x - b.x);
  const reached = (game) => objectives.reduce((count, item) => count + game.taken[item.index], 0);
  const score = (game) => {
    if (game.state === 'complete') return Infinity;
    const next = objectives.find((item) => !game.taken[item.index]) || level.exit;
    return reached(game) * 1e5 - Math.abs(next.x - game.ball.x) - 0.6 * Math.abs(next.y - game.ball.y);
  };
  const key = (game) => `${reached(game)}|${Math.round(game.ball.x / 3)}|${Math.round(game.ball.y / 3)}|${Math.round(game.ball.vy / 70)}|${Math.round(game.ball.vx / 50)}|${Math.floor(game.t * 4) % 72}`;

  let nodes = [{ game: createGame(level), held: false, path: null }];
  const actionsOf = (path) => { const list = []; for (let at = path; at; at = at.previous) list.push(at.action); return list.reverse(); };
  const limit = Math.ceil(maxSeconds / (frames * STEP));
  for (let step = 0; step < limit; step += 1) {
    const next = new Map();
    for (const node of nodes) {
      for (let index = 0; index < ACTIONS.length; index += 1) {
        const action = ACTIONS[index];
        const path = { action: index, previous: node.path };
        const game = cloneGame(node.game);
        let held = node.held;
        for (let frame = 0; frame < frames && game.state === 'play'; frame += 1) {
          stepGame(game, level, { ...action, jumpPressed: Boolean(action.jump) && !held }, STEP);
          held = Boolean(action.jump);
          game.events.length = 0;
        }
        if (game.state === 'complete') return { solved: true, seconds: game.t, frames, actions: actionsOf(path) };
        if (game.state !== 'play' || game.integrity < MAX_INTEGRITY) continue;
        const id = key(game);
        const value = score(game);
        const seen = next.get(id);
        if (!seen || value > seen.value) next.set(id, { game, held, value, path });
      }
    }
    nodes = [...next.values()].sort((a, b) => b.value - a.value).slice(0, beam);
    if (!nodes.length) break;
  }
  const best = nodes[0]?.game;
  return { solved: false, seconds: best?.t ?? 0, reached: best ? reached(best) : 0, of: objectives.length, at: best ? Math.round(best.ball.x / 16) : null };
}

// The input for each step of a solved run: what the solver held, replayed against the game clock.
export function driverFor({ actions, frames }) {
  const at = (frame) => ACTIONS[actions[Math.min(actions.length - 1, Math.floor(frame / frames))]];
  return (game) => {
    const frame = Math.round(game.t / STEP);
    const action = at(frame);
    return { left: Boolean(action.left), right: Boolean(action.right), jump: Boolean(action.jump), jumpPressed: Boolean(action.jump) && !(frame > 0 && at(frame - 1).jump) };
  };
}
