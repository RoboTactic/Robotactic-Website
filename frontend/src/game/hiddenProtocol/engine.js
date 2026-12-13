/*
  HIDDEN PROTOCOL: the game's rules, with no drawing, sound or DOM. Everything here is a plain
  function of (game, level, input, dt), so the same code runs in the page, in the tests and in
  the solver that proves each level can be finished.

  Units are pixels and seconds. The world is a grid of 16px tiles; the player is a 12px ball.
*/
export const T = 16;
export const VIEW_W = 320;
export const VIEW_H = 176;
export const STEP = 1 / 60;
export const MAX_INTEGRITY = 3;

export const PHYS = Object.freeze({
  gravity: 980, maxFall: 330, run: 108, accel: 950, airAccel: 640, friction: 1200,
  jump: 288, jumpCut: 0.45, coyote: 0.09, buffer: 0.11, lowGravity: 0.45, invulnerable: 0.4,
});
const BALL = 12;
const HALF = BALL / 2;

const GLITCH_CYCLE = 2.8;
const GLITCH_SOLID = 1.7;
const LASER_CYCLE = 2.4;
const LASER_ON = 1.2;

const ITEM_TILES = { o: 'core', k: 'key', t: 'token', B: 'breakerA', b: 'breakerB', C: 'checkpoint' };

const cycle = (t, length, phase) => (((t / length + phase) % 1) + 1) % 1;
// A glitch tile is solid for the first part of its cycle; `warning` covers the last moments before it drops.
export const glitchState = (char, t) => {
  const at = cycle(t, GLITCH_CYCLE, char === 'g' ? 0.5 : 0) * GLITCH_CYCLE;
  return { solid: at < GLITCH_SOLID, warning: at > GLITCH_SOLID - 0.4 && at < GLITCH_SOLID };
};
export const laserOn = (phase, t) => cycle(t, LASER_CYCLE, phase) * LASER_CYCLE < LASER_ON;
const triangle = (u) => (u < 0.5 ? u * 2 : 2 - u * 2);
export const platformAt = (platform, t) => {
  const k = triangle(cycle(t, platform.period, platform.phase || 0));
  return { x: platform.x + platform.dx * k, y: platform.y + platform.dy * k, w: platform.w, h: platform.h };
};
export const sweeperAt = (sweeper, t) => sweeper.x + sweeper.dx * triangle(cycle(t, sweeper.period, sweeper.phase || 0));

/* Turn a level definition (rows of characters plus moving parts in tile units) into the static
   level the engine reads: a grid of structure only, with every item lifted out into a list. */
export function parseLevel(definition) {
  const rows = definition.rows;
  const h = rows.length;
  const w = rows[0].length;
  if (rows.some((row) => row.length !== w)) throw new Error(`Level "${definition.name}" has rows of different lengths.`);
  const grid = rows.map((row) => row.split(''));
  const items = [];
  const lasers = [];
  let start = null;
  let exit = null;
  for (let ty = 0; ty < h; ty += 1) {
    for (let tx = 0; tx < w; tx += 1) {
      const char = grid[ty][tx];
      const centre = { x: tx * T + T / 2, y: ty * T + T / 2 };
      if (ITEM_TILES[char]) { items.push({ type: ITEM_TILES[char], ...centre }); grid[ty][tx] = '.'; }
      else if (char === 'S') { start = centre; grid[ty][tx] = '.'; }
      else if (char === 'E') { exit = centre; grid[ty][tx] = '.'; }
      else if (char === 'L' || char === 'l') lasers.push({ tx, ty, phase: char === 'l' ? 0.5 : 0 });
    }
  }
  if (!start || !exit) throw new Error(`Level "${definition.name}" needs a start (S) and an exit (E).`);
  // A laser beam runs down from its emitter to the first structure below it.
  for (const laser of lasers) {
    let end = laser.ty + 1;
    while (end < h && grid[end][laser.tx] === '.') end += 1;
    laser.x = laser.tx * T + T / 2;
    laser.y0 = (laser.ty + 1) * T;
    laser.y1 = end * T;
    grid[laser.ty][laser.tx] = '#';
  }
  const px = (list = []) => list.map((entry) => ({ ...entry, x: entry.x * T, y: entry.y * T, w: (entry.w || 0) * T, h: (entry.h || 0) * T, dx: (entry.dx || 0) * T, dy: (entry.dy || 0) * T }));
  const platforms = px(definition.platforms).map((platform) => ({ ...platform, h: 8 }));
  const sweepers = px(definition.sweepers);
  const count = (type) => items.filter((item) => item.type === type).length;
  return {
    id: definition.id, name: definition.name, security: definition.security, hint: definition.hint,
    w, h, grid: grid.map((row) => row.join('')), items, lasers, platforms, sweepers, start, exit,
    totals: { cores: count('core'), keys: count('key'), tokens: count('token') },
  };
}

export function createGame(level) {
  return {
    t: 0, state: 'play', integrity: MAX_INTEGRITY, cores: 0, keys: 0, tokens: 0, deaths: 0,
    taken: level.items.map(() => 0), doorsOpen: level.totals.keys === 0, firewallA: true, firewallB: true,
    checkpoint: { ...level.start },
    ball: { x: level.start.x, y: level.start.y, vx: 0, vy: 0, onGround: false, onPlatform: -1, coyote: 0, buffer: 0, invulnerable: 0, facing: 1, lowGravity: false },
    events: [],
  };
}
export const cloneGame = (game) => ({ ...game, taken: game.taken.slice(), checkpoint: { ...game.checkpoint }, ball: { ...game.ball }, events: [] });

const tileAt = (level, tx, ty) => (ty < 0 || ty >= level.h || tx < 0 || tx >= level.w ? null : level.grid[ty][tx]);
function solidTile(level, game, tx, ty) {
  if (tx < 0 || tx >= level.w) return true; // the level's side walls
  const char = tileAt(level, tx, ty);
  if (!char || char === '.' || char === '^' || char === 'z') return false;
  if (char === '#') return true;
  if (char === 'D') return !game.doorsOpen;
  if (char === 'W') return game.firewallA;
  if (char === 'w') return game.firewallB;
  if (char === 'G' || char === 'g') return glitchState(char, game.t).solid;
  return false;
}
const overlaps = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

// The solid boxes the ball can touch right now: nearby tiles and every moving platform.
function solidsNear(level, game, left, top) {
  const boxes = [];
  const tx0 = Math.floor(left / T) - 1;
  const ty0 = Math.floor(top / T) - 1;
  for (let ty = ty0; ty <= ty0 + 3; ty += 1) for (let tx = tx0; tx <= tx0 + 3; tx += 1) if (solidTile(level, game, tx, ty)) boxes.push({ x: tx * T, y: ty * T, w: T, h: T, platform: -1 });
  level.platforms.forEach((platform, index) => { const at = platformAt(platform, game.t); boxes.push({ ...at, platform: index }); });
  return boxes;
}

function hurt(game, level) {
  const { ball } = game;
  if (ball.invulnerable > 0 || game.state !== 'play') return;
  game.integrity -= 1;
  game.deaths += 1;
  game.events.push('hit');
  if (game.integrity <= 0) { game.state = 'gameover'; game.events.push('gameover'); return; }
  Object.assign(ball, { x: game.checkpoint.x, y: game.checkpoint.y, vx: 0, vy: 0, onGround: false, onPlatform: -1, coyote: 0, buffer: 0, invulnerable: PHYS.invulnerable });
}

/* Advance the game by one fixed step. `input` is { left, right, jump, jumpPressed }: `jump` is the
   button held, `jumpPressed` is true only on the step it went down. What happened is appended to
   game.events for the page to turn into sound and effects; the caller empties that list. */
export function stepGame(game, level, input, dt = STEP) {
  if (game.state !== 'play') return game;
  const { ball } = game;
  const before = level.platforms.map((platform) => platformAt(platform, game.t));
  game.t += dt;

  // Ride the platform the ball is standing on.
  if (ball.onPlatform >= 0) {
    const now = platformAt(level.platforms[ball.onPlatform], game.t);
    ball.x += now.x - before[ball.onPlatform].x;
    ball.y += now.y - before[ball.onPlatform].y;
  }

  const centreTile = tileAt(level, Math.floor(ball.x / T), Math.floor(ball.y / T));
  ball.lowGravity = centreTile === 'z';

  // Run.
  const direction = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (direction) {
    ball.facing = direction;
    ball.vx += direction * (ball.onGround ? PHYS.accel : PHYS.airAccel) * dt;
    ball.vx = Math.max(-PHYS.run, Math.min(PHYS.run, ball.vx));
  } else if (ball.onGround) {
    const slow = PHYS.friction * dt;
    ball.vx = Math.abs(ball.vx) <= slow ? 0 : ball.vx - Math.sign(ball.vx) * slow;
  }

  // Jump: a press is remembered for a moment, and the ground is forgiven for a moment after leaving it.
  ball.buffer = input.jumpPressed ? PHYS.buffer : Math.max(0, ball.buffer - dt);
  ball.coyote = ball.onGround ? PHYS.coyote : Math.max(0, ball.coyote - dt);
  if (ball.buffer > 0 && ball.coyote > 0) {
    ball.vy = -PHYS.jump;
    ball.buffer = 0; ball.coyote = 0; ball.onGround = false; ball.onPlatform = -1;
    game.events.push('jump');
  }
  if (!input.jump && ball.vy < -PHYS.jump * PHYS.jumpCut && !ball.lowGravity) ball.vy = -PHYS.jump * PHYS.jumpCut; // a short press is a short hop
  ball.vy = Math.min(PHYS.maxFall, ball.vy + PHYS.gravity * (ball.lowGravity ? PHYS.lowGravity : 1) * dt);

  // Move sideways, then up or down, stopping at whatever is solid.
  ball.x += ball.vx * dt;
  for (const box of solidsNear(level, game, ball.x - HALF, ball.y - HALF)) {
    if (!overlaps(ball.x - HALF, ball.y - HALF, BALL, BALL, box.x, box.y, box.w, box.h)) continue;
    if (box.platform >= 0 && ball.y + HALF - 3 <= box.y) continue; // standing on it, not beside it
    ball.x = ball.x < box.x + box.w / 2 ? box.x - HALF : box.x + box.w + HALF;
    ball.vx = 0;
  }
  const fallSpeed = ball.vy;
  const wasOnGround = ball.onGround;
  ball.y += ball.vy * dt;
  ball.onGround = false;
  ball.onPlatform = -1;
  for (const box of solidsNear(level, game, ball.x - HALF, ball.y - HALF)) {
    if (!overlaps(ball.x - HALF, ball.y - HALF, BALL, BALL, box.x, box.y, box.w, box.h)) continue;
    if (ball.vy >= 0 && ball.y < box.y + box.h / 2) { ball.y = box.y - HALF; ball.onGround = true; ball.onPlatform = box.platform; }
    else if (box.platform < 0) ball.y = box.y + box.h + HALF;
    else continue;
    ball.vy = 0;
  }
  if (ball.onGround && !wasOnGround && fallSpeed > 150) game.events.push('land');
  ball.invulnerable = Math.max(0, ball.invulnerable - dt);

  // Collect, switch and save.
  level.items.forEach((item, index) => {
    if (game.taken[index] && item.type !== 'checkpoint') return;
    if (Math.abs(item.x - ball.x) > 11 || Math.abs(item.y - ball.y) > 11) return;
    if (item.type === 'checkpoint') {
      if (game.checkpoint.x !== item.x || game.checkpoint.y !== item.y) { game.checkpoint = { x: item.x, y: item.y }; game.taken[index] = 1; game.events.push('checkpoint'); }
      return;
    }
    game.taken[index] = 1;
    if (item.type === 'core') { game.cores += 1; game.events.push(game.cores === level.totals.cores ? 'cores-complete' : 'core'); }
    else if (item.type === 'key') { game.keys += 1; game.events.push('key'); if (game.keys === level.totals.keys) { game.doorsOpen = true; game.events.push('unlock'); } }
    else if (item.type === 'token') { game.tokens += 1; game.integrity = Math.min(MAX_INTEGRITY, game.integrity + 1); game.events.push('token'); }
    else if (item.type === 'breakerA') { game.firewallA = false; game.events.push('unlock'); }
    else if (item.type === 'breakerB') { game.firewallB = false; game.events.push('unlock'); }
  });

  // Whatever hurts.
  const left = ball.x - HALF + 2;
  const top = ball.y - HALF + 2;
  const size = BALL - 4;
  let hit = ball.y - HALF > level.h * T + 8; // fell into a gap
  for (let ty = Math.floor(top / T); ty <= Math.floor((top + size) / T) && !hit; ty += 1) {
    for (let tx = Math.floor(left / T); tx <= Math.floor((left + size) / T); tx += 1) {
      if (tileAt(level, tx, ty) === '^' && overlaps(left, top, size, size, tx * T + 2, ty * T + 7, T - 4, T - 7)) hit = true;
    }
  }
  for (const laser of level.lasers) if (!hit && laserOn(laser.phase, game.t) && overlaps(left, top, size, size, laser.x - 2, laser.y0, 4, laser.y1 - laser.y0)) hit = true;
  for (const sweeper of level.sweepers) if (!hit && overlaps(left, top, size, size, sweeperAt(sweeper, game.t) - 2, sweeper.y, 4, sweeper.h)) hit = true;
  if (hit) { if (ball.y - HALF > level.h * T + 8) ball.invulnerable = 0; hurt(game, level); return game; }

  // The exit opens once every data core is collected.
  if (game.cores === level.totals.cores && Math.abs(level.exit.x - ball.x) < 10 && Math.abs(level.exit.y - ball.y) < 12) { game.state = 'complete'; game.events.push('complete'); }
  return game;
}

// What the heads-up display needs, in one place.
export const progressOf = (game, level) => Math.max(0, Math.min(1, (game.ball.x - level.start.x) / Math.max(1, level.exit.x - level.start.x)));
