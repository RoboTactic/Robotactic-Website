import { T, VIEW_H, VIEW_W, glitchState, laserOn, platformAt, sweeperAt } from './engine.js';

/*
  Draws HIDDEN PROTOCOL on a canvas: a 320x176 pixel world scaled up by a whole number, so every
  pixel stays square. All art is drawn here in code (no image files): the grid and data streams
  behind, the structure, the hazards, the items and the ball. Nothing in this file changes the game.
*/
export const COLORS = Object.freeze({
  bg: '#050A0F', navy: '#101D2B', steel: '#16283A', steelDark: '#0B1622', green: '#16A66A', lime: '#B6F23A',
  text: '#A8FFB0', red: '#FF3B45', redDark: '#9C1622', redLight: '#FF9297', cyan: '#31D9F2', white: '#F5F7F5',
});
const C = COLORS;

// The ball: a 13x13 pixel orb. Each row is [first column, width].
const ORB = [[4, 5], [2, 9], [1, 11], [1, 11], [0, 13], [0, 13], [0, 13], [0, 13], [0, 13], [1, 11], [1, 11], [2, 9], [4, 5]];
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export function createEffects() {
  return { camera: { x: 0 }, particles: [], squash: 0, stretch: 0, shake: 0, flash: 0, time: 0, corrupt: 0, nextCorrupt: 3 };
}

// Turn what the engine reported into things to look at.
export function applyEvents(fx, events, game) {
  const { ball } = game;
  const burst = (color, count, speed) => {
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + hash(fx.time * 60 + i) * 0.8;
      fx.particles.push({ x: ball.x, y: ball.y, vx: Math.cos(angle) * speed * (0.5 + hash(i + fx.time)), vy: Math.sin(angle) * speed * (0.5 + hash(i * 3 + fx.time)) - 20, life: 0.5, color });
    }
  };
  for (const event of events) {
    if (event === 'jump') fx.stretch = 1;
    else if (event === 'land') { fx.squash = 1; fx.particles.push({ x: ball.x - 4, y: ball.y + 6, vx: -30, vy: -12, life: 0.25, color: C.text }, { x: ball.x + 4, y: ball.y + 6, vx: 30, vy: -12, life: 0.25, color: C.text }); }
    else if (event === 'core' || event === 'cores-complete') burst(C.lime, 10, 70);
    else if (event === 'key' || event === 'token') burst(C.cyan, 10, 70);
    else if (event === 'unlock' || event === 'checkpoint') { burst(C.cyan, 14, 90); fx.flash = 0.25; }
    else if (event === 'hit' || event === 'gameover') { burst(C.red, 18, 110); fx.shake = 0.35; fx.flash = 0.3; fx.corrupt = 0.3; }
    else if (event === 'complete') { burst(C.lime, 24, 120); fx.flash = 0.4; }
  }
}

export function updateEffects(fx, game, level, dt, reducedMotion) {
  fx.time += dt;
  const target = Math.max(0, Math.min(level.w * T - VIEW_W, game.ball.x - VIEW_W / 2 + game.ball.facing * 22));
  fx.camera.x += (target - fx.camera.x) * Math.min(1, dt * 7);
  fx.squash = Math.max(0, fx.squash - dt * 6);
  fx.stretch = Math.max(0, fx.stretch - dt * 5);
  fx.shake = reducedMotion ? 0 : Math.max(0, fx.shake - dt);
  fx.flash = Math.max(0, fx.flash - dt);
  // Digital corruption: a brief tear across the picture after a hit, and now and then by itself from sector 03 on.
  fx.corrupt = reducedMotion ? 0 : Math.max(0, fx.corrupt - dt);
  if (level.id >= 3 && !reducedMotion) { fx.nextCorrupt -= dt; if (fx.nextCorrupt <= 0) { fx.corrupt = 0.16; fx.nextCorrupt = (level.id === 3 ? 3.5 : 6) + hash(fx.time) * 4; } }
  for (const p of fx.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 220 * dt; p.life -= dt; }
  fx.particles = fx.particles.filter((p) => p.life > 0);
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let scale = 1;
  const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

  function resize() {
    // The stage's laid-out size, not its bounding box: a transition may be skewing it at this moment.
    const stage = canvas.parentElement;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const fit = Math.min(stage.clientWidth / VIEW_W, stage.clientHeight / VIEW_H);
    scale = Math.max(1, Math.floor(fit * ratio));
    canvas.width = VIEW_W * scale;
    canvas.height = VIEW_H * scale;
    // Shown at the largest size that fits; the backing store keeps whole pixels.
    canvas.style.width = `${Math.floor(VIEW_W * fit)}px`;
    canvas.style.height = `${Math.floor(VIEW_H * fit)}px`;
    ctx.imageSmoothingEnabled = false;
  }

  function background(camX, time) {
    rect(0, 0, VIEW_W, VIEW_H, C.bg);
    // Far towers with a few status lights.
    for (let i = 0; i < 14; i += 1) {
      const x = ((i * 53 - camX * 0.25) % (VIEW_W + 60) + VIEW_W + 60) % (VIEW_W + 60) - 30;
      const h = 40 + hash(i) * 70;
      rect(x, VIEW_H - h, 22, h, '#08131C');
      if (Math.floor(time * 1.5 + i) % 3 !== 0) rect(x + 4 + (i % 3) * 5, VIEW_H - h + 6 + (i % 4) * 9, 2, 2, i % 2 ? C.cyan : C.green);
    }
    // The grid.
    ctx.fillStyle = 'rgba(22,166,106,0.13)';
    const offset = (camX * 0.5) % 32;
    for (let x = -offset; x < VIEW_W; x += 32) ctx.fillRect(Math.round(x), 0, 1, VIEW_H);
    for (let y = 0; y < VIEW_H; y += 32) ctx.fillRect(0, y, VIEW_W, 1);
    // Data streams: short runs of glyph-sized pixels falling in fixed columns.
    for (let i = 0; i < 9; i += 1) {
      const x = ((i * 41 - camX * 0.7) % (VIEW_W + 40) + VIEW_W + 40) % (VIEW_W + 40) - 20;
      const head = ((time * (22 + hash(i) * 26) + hash(i * 7) * 200) % (VIEW_H + 60)) - 30;
      for (let k = 0; k < 6; k += 1) rect(x, head - k * 6, 2, 3, `rgba(168,255,176,${0.22 - k * 0.035})`);
    }
  }

  function tiles(level, game, camX, time) {
    const first = Math.max(0, Math.floor(camX / T));
    const last = Math.min(level.w - 1, Math.floor((camX + VIEW_W) / T));
    const at = (tx, ty) => (ty < 0 || ty >= level.h || tx < 0 || tx >= level.w ? '.' : level.grid[ty][tx]);
    for (let ty = 0; ty < level.h; ty += 1) {
      for (let tx = first; tx <= last; tx += 1) {
        const char = level.grid[ty][tx];
        if (char === '.') continue;
        const x = tx * T - camX;
        const y = ty * T;
        if (char === '#') {
          rect(x, y, T, T, C.steel);
          rect(x, y + T - 2, T, 2, C.steelDark);
          if ((tx + ty) % 3 === 0) rect(x + 3, y + 6, 2, 2, C.navy);
          if (at(tx, ty - 1) !== '#') { rect(x, y, T, 2, C.green); if (tx % 2 === 0) rect(x + 6, y, 3, 1, C.lime); }
        } else if (char === '^') {
          for (let i = 0; i < 3; i += 1) { const sx = x + 1 + i * 5; rect(sx + 1, y + 7, 2, 3, C.redLight); rect(sx, y + 10, 4, 6, C.red); }
          if (Math.floor(time * 8) % 5 === 0) rect(x + 7, y + 6, 2, 1, C.white);
        } else if (char === 'D') {
          if (game.doorsOpen) { rect(x + 7, y, 2, T, 'rgba(49,217,242,0.18)'); continue; }
          rect(x + 3, y, 10, T, '#0D3440'); rect(x + 3, y, 2, T, C.cyan); rect(x + 11, y, 2, T, C.cyan);
          if (ty % 2 === 0) { rect(x + 6, y + 5, 4, 5, C.cyan); rect(x + 7, y + 3, 2, 2, C.cyan); }
        } else if (char === 'W' || char === 'w') {
          const active = char === 'W' ? game.firewallA : game.firewallB;
          if (!active) { rect(x + 7, y, 2, T, 'rgba(255,59,69,0.16)'); continue; }
          rect(x + 2, y, 12, T, C.redDark);
          const shift = Math.floor(time * 10 + tx) % 8;
          for (let k = -8; k < T; k += 8) { rect(x + 2, y + ((k + shift) % T + T) % T, 12, 1, C.red); rect(x + 4 + ((ty + Math.floor(time * 6)) % 2) * 5, y + ((k + shift + 4) % T + T) % T, 3, 2, '#FFB347'); }
        } else if (char === 'G' || char === 'g') {
          const state = glitchState(char, game.t);
          if (!state.solid) { if (Math.floor(time * 12 + tx) % 3 === 0) rect(x + hash(tx + Math.floor(time * 12)) * 10, y + 2, 5, 1, 'rgba(49,217,242,0.5)'); continue; }
          if (state.warning && Math.floor(time * 16) % 2 === 0) continue;
          rect(x, y, T, 8, '#0E3A3F'); rect(x, y, T, 2, C.cyan); rect(x + 2, y + 4, 4, 2, C.lime); rect(x + 9, y + 4, 5, 2, C.cyan);
        } else if (char === 'z') {
          rect(x, y, T, T, 'rgba(49,217,242,0.07)');
          const rise = ((time * 14 + hash(tx * 9 + ty) * 16) % 16);
          if ((tx + ty) % 2 === 0) rect(x + 4 + (tx % 3) * 3, y + 15 - rise, 1, 2, 'rgba(49,217,242,0.55)');
        }
      }
    }
  }

  function hazards(level, game, camX, time) {
    for (const laser of level.lasers) {
      const x = laser.x - camX;
      if (x < -8 || x > VIEW_W + 8) continue;
      rect(x - 3, laser.y0 - 5, 6, 5, C.redDark); rect(x - 1, laser.y0 - 2, 2, 2, C.redLight);
      if (laserOn(laser.phase, game.t)) { rect(x - 3, laser.y0, 6, laser.y1 - laser.y0, 'rgba(255,59,69,0.22)'); rect(x - 1, laser.y0, 2, laser.y1 - laser.y0, Math.floor(time * 20) % 2 ? C.red : C.redLight); }
      else for (let y = laser.y0 + 2; y < laser.y1; y += 6) rect(x, y, 1, 2, laserOn(laser.phase, game.t + 0.35) && Math.floor(time * 14) % 2 ? C.red : 'rgba(255,59,69,0.3)');
    }
    for (const sweeper of level.sweepers) {
      const x = sweeperAt(sweeper, game.t) - camX;
      rect(sweeper.x - camX, sweeper.y - 3, sweeper.dx, 1, 'rgba(255,59,69,0.35)');
      rect(x - 4, sweeper.y - 6, 8, 6, C.redDark); rect(x - 1, sweeper.y - 2, 2, 2, C.redLight);
      rect(x - 3, sweeper.y, 6, sweeper.h, 'rgba(255,59,69,0.22)'); rect(x - 1, sweeper.y, 2, sweeper.h, Math.floor(time * 20) % 2 ? C.red : C.redLight);
    }
    for (const platform of level.platforms) {
      const p = platformAt(platform, game.t);
      const x = p.x - camX;
      rect(x, p.y, p.w, 8, C.steel); rect(x, p.y, p.w, 2, C.cyan); rect(x, p.y + 6, p.w, 2, C.steelDark);
      for (let k = 4; k < p.w - 2; k += 10) rect(x + k, p.y + 3, 3, 2, Math.floor(time * 4 + k) % 2 ? C.lime : C.green);
    }
  }

  function items(level, game, camX, time) {
    level.items.forEach((item, index) => {
      const x = item.x - camX;
      if (x < -12 || x > VIEW_W + 12) return;
      const bob = Math.round(Math.sin(time * 4 + index) * 1.5);
      if (item.type === 'checkpoint') {
        const active = game.checkpoint.x === item.x && game.checkpoint.y === item.y;
        rect(x - 1, item.y - 6, 2, 14, C.steel); rect(x - 4, item.y - 9, 8, 6, active ? C.cyan : C.navy); rect(x - 3, item.y - 8, 6, 4, active ? '#0D3440' : C.steelDark);
        if (active && Math.floor(time * 3) % 2) rect(x - 1, item.y - 7, 2, 2, C.lime);
        return;
      }
      if (game.taken[index]) {
        if (item.type.startsWith('breaker')) { rect(x - 5, item.y + 2, 10, 6, C.steel); rect(x - 2, item.y - 1, 4, 3, C.green); }
        return;
      }
      const y = item.y + bob;
      if (item.type === 'core') {
        rect(x - 6, y - 6, 12, 12, 'rgba(182,242,58,0.14)');
        rect(x - 1, y - 5, 2, 10, C.lime); rect(x - 3, y - 3, 6, 6, C.lime); rect(x - 5, y - 1, 10, 2, C.lime); rect(x - 1, y - 1, 2, 2, C.white);
      } else if (item.type === 'key') {
        rect(x - 6, y - 6, 12, 12, 'rgba(49,217,242,0.14)');
        rect(x - 5, y - 4, 6, 6, C.cyan); rect(x - 3, y - 2, 2, 2, C.bg); rect(x + 1, y - 2, 6, 2, C.cyan); rect(x + 3, y, 2, 3, C.cyan); rect(x + 6, y, 1, 2, C.cyan);
      } else if (item.type === 'token') {
        rect(x - 4, y - 5, 8, 10, C.text); rect(x - 5, y - 3, 10, 6, C.text); rect(x - 2, y - 3, 4, 1, C.bg); rect(x - 1, y - 2, 2, 5, C.bg);
      } else if (item.type.startsWith('breaker')) {
        rect(x - 5, item.y + 2, 10, 6, C.steel); rect(x - 5, item.y + 2, 10, 1, C.red); rect(x - 1, item.y - 5 + (Math.floor(time * 3) % 2), 2, 7, C.red); rect(x - 2, item.y - 7 + (Math.floor(time * 3) % 2), 4, 3, C.redLight);
      }
    });
    // The exit: locked red until every core is collected, then an open lime gate.
    const open = game.cores === level.totals.cores;
    const x = level.exit.x - camX;
    const color = open ? C.lime : C.red;
    rect(x - 8, level.exit.y - 16, 2, 24, color); rect(x + 6, level.exit.y - 16, 2, 24, color); rect(x - 8, level.exit.y - 18, 16, 2, color);
    if (open) for (let k = 0; k < 4; k += 1) rect(x - 6, level.exit.y - 14 + ((k * 6 + Math.floor(time * 20)) % 22), 12, 1, `rgba(182,242,58,${0.7 - k * 0.14})`);
    else { rect(x - 3, level.exit.y - 6, 6, 6, C.red); rect(x - 2, level.exit.y - 9, 4, 3, C.redDark); rect(x - 1, level.exit.y - 4, 2, 2, C.bg); }
  }

  function ball(game, fx, camX) {
    const { ball: b } = game;
    if (b.invulnerable > 0 && Math.floor(fx.time * 14) % 2 === 0) return;
    const sx = 1 + fx.squash * 0.28 - fx.stretch * 0.14;
    const sy = 1 - fx.squash * 0.28 + fx.stretch * 0.2;
    const cx = Math.round(b.x - camX);
    const bottom = Math.round(b.y + 6);
    ORB.forEach(([start, width], row) => {
      const y = bottom - Math.round((13 - row) * sy);
      const h = Math.max(1, Math.round((13 - row) * sy) - Math.round((12 - row) * sy));
      const x = cx + Math.round((start - 6.5) * sx);
      const w = Math.round(width * sx);
      rect(x, y, w, h, row > 9 ? C.redDark : C.red);
      rect(x, y, 1, h, C.redDark); rect(x + w - 1, y, 1, h, C.redDark);
      if (row === 2 || row === 3) rect(x + 2, y, 3, h, C.redLight);
    });
    // A seam that travels round the orb as it rolls, and a lime visor that looks where it is going.
    const turn = Math.sin(b.x / 7);
    rect(cx + Math.round(turn * 5 * sx), bottom - Math.round(10 * sy), 1, Math.round(7 * sy), C.redDark);
    rect(cx + b.facing * 2 - 1, bottom - Math.round(8 * sy), 4, 2, C.lime);
    rect(cx + b.facing * 2 + (b.facing > 0 ? 2 : -1), bottom - Math.round(8 * sy), 1, 1, C.white);
  }

  // Tear a few bands of the finished picture sideways, with a red and a cyan edge.
  function corruption(fx) {
    const seed = Math.floor(fx.time * 18);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 3; i += 1) {
      const y = Math.floor(hash(seed + i * 7) * (VIEW_H - 16));
      const h = 4 + Math.floor(hash(seed + i * 13) * 10);
      const dx = Math.round((hash(seed + i * 29) - 0.5) * 22);
      ctx.drawImage(canvas, 0, y * scale, VIEW_W * scale, h * scale, dx * scale, y * scale, VIEW_W * scale, h * scale);
      ctx.fillStyle = i % 2 ? 'rgba(255,59,69,0.5)' : 'rgba(49,217,242,0.5)';
      ctx.fillRect(0, y * scale, VIEW_W * scale, scale);
    }
  }

  function draw(game, level, fx) {
    const camX = Math.round(fx.camera.x);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (fx.shake > 0) ctx.translate(Math.round((hash(fx.time * 90) - 0.5) * 6 * fx.shake), Math.round((hash(fx.time * 70 + 3) - 0.5) * 6 * fx.shake));
    background(camX, fx.time);
    tiles(level, game, camX, fx.time);
    hazards(level, game, camX, fx.time);
    items(level, game, camX, fx.time);
    ball(game, fx, camX);
    for (const p of fx.particles) rect(p.x - camX, p.y, 2, 2, p.color);
    if (fx.flash > 0) rect(0, 0, VIEW_W, VIEW_H, `rgba(168,255,176,${Math.min(0.35, fx.flash)})`);
    if (fx.corrupt > 0) corruption(fx);
  }

  return { resize, draw };
}
