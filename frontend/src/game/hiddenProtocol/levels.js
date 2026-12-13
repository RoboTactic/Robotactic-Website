import { parseLevel } from './engine.js';

/*
  The five sectors of HIDDEN PROTOCOL. Each level is written as a short script that lays the world
  out from left to right, one stretch at a time, so a stretch can be read (and changed) on its own.

  Rows run 0 (top) to 10 (bottom); the floor's surface is row 9. The ball clears two tiles going
  up and about three tiles across, so steps are at most two high and gaps at most three wide,
  except inside a low-gravity zone.

  Tiles:  # structure   ^ data spikes   o data core   k encryption key   t system token
          D security lock (opens with every key)      W / w firewall     B / b its breaker
          L / l laser gate (two timings)              G / g glitch tile (two timings)
          z low-gravity zone   C checkpoint   S start   E exit (opens with every data core)
*/
const ROWS = 11;
const FLOOR = 9;

function layout(script) {
  const columns = [];
  const platforms = [];
  const sweepers = [];
  const b = {
    columns(width) { const at = columns.length; for (let i = 0; i < width; i += 1) columns.push(Array(ROWS).fill('.')); return at; },
    set(x, y, tile) { columns[x][y] = tile; return b; },
    rect(x, y, width, height, tile) { for (let i = 0; i < width; i += 1) for (let j = 0; j < height; j += 1) columns[x + i][y + j] = tile; return b; },
    ground(width) { const at = b.columns(width); b.rect(at, FLOOR, width, 2, '#'); return at; },
    gap(width) { return b.columns(width); },
    // A full-height barrier with a doorway of `tile` in its lower part.
    gate(x, tile, opening = 3) { b.rect(x, 0, 1, FLOOR - opening, '#'); b.rect(x, FLOOR - opening, 1, opening, tile); return b; },
    platform(platform) { platforms.push(platform); return b; },
    sweeper(sweeper) { sweepers.push(sweeper); return b; },
    exit(x) { b.set(x, 8, 'E'); b.rect(x + 2, 0, 1, FLOOR, '#'); return b; },
  };
  script(b);
  return { rows: Array.from({ length: ROWS }, (_, y) => columns.map((column) => column[y]).join('')), platforms, sweepers };
}

const DEFINITIONS = [
  {
    id: 1, name: 'SYSTEM ENTRY', security: 'LOW', hint: ['تحرّك، اقفز، واجمع كل DATA CORE لفتح المخرج.', 'Move, jump and collect every DATA CORE to open the exit.'],
    script(b) {
      let x = b.ground(10); b.set(x + 2, 8, 'S'); b.set(x + 7, 8, 'o');                 // walk, and pick up the first core
      x = b.ground(6); b.rect(x + 2, 8, 2, 1, '#');                                      // a low step
      b.ground(4); b.gap(2);                                                             // the first gap
      x = b.ground(7); b.set(x + 2, 7, 'o'); b.rect(x + 5, 7, 2, 2, '#');                // a core in the air, then a two-high wall
      x = b.ground(6); b.set(x + 2, 8, 'C');
      x = b.ground(8); b.rect(x + 3, 8, 2, 1, '^');                                      // data spikes
      b.gap(3);
      x = b.ground(12); b.rect(x + 2, 8, 2, 1, '#'); b.rect(x + 5, 6, 3, 1, '#'); b.set(x + 6, 5, 'o'); b.set(x + 10, 8, 't'); // a step up to a ledge
      x = b.ground(8); b.exit(x + 5);
    },
  },
  {
    id: 2, name: 'FIREWALL', security: 'GUARDED', hint: ['المفتاح يفتح القفل، والقاطع يُسقط الجدار الناري. راقب توقيت الليزر.', 'The key opens the lock and the breaker drops the firewall. Watch the laser timing.'],
    script(b) {
      let x = b.ground(8); b.set(x + 2, 8, 'S');
      x = b.ground(9); b.rect(x + 1, 8, 2, 1, '#'); b.rect(x + 4, 6, 3, 1, '#'); b.set(x + 5, 5, 'k');   // the encryption key, up on a ledge
      x = b.ground(7); b.set(x + 2, 8, 'o'); b.gate(x + 4, 'D');                                     // the security lock it opens
      x = b.ground(5); b.set(x + 2, 8, 'C'); b.gap(3);
      x = b.ground(13); b.rect(x + 1, 8, 2, 1, '#'); b.rect(x + 4, 6, 2, 1, '#'); b.set(x + 4, 5, 'B'); // the breaker
      b.gate(x + 9, 'W', 6); b.set(x + 11, 8, 'o');                                                  // the firewall it drops
      x = b.ground(9); b.set(x + 4, 3, 'L'); b.set(x + 7, 8, 'o');                                   // a laser gate
      x = b.ground(5); b.set(x + 2, 8, '^'); b.gap(2);
      x = b.ground(10); b.set(x + 2, 8, 'C'); b.set(x + 5, 3, 'l'); b.set(x + 7, 3, 'L');            // two gates that take turns
      x = b.ground(9); b.set(x + 2, 8, 'o'); b.exit(x + 6);
    },
  },
  {
    id: 3, name: 'DATA CORRUPTION', security: 'UNSTABLE', hint: ['المنصات تتحرك، وبلاطات الـ Glitch تختفي وتعود. في منطقة الخلل تخفّ الجاذبية.', 'Platforms move and glitch tiles drop out and return. Gravity weakens inside a glitch zone.'],
    script(b) {
      let x = b.ground(8); b.set(x + 2, 8, 'S'); b.set(x + 6, 8, 'o');
      x = b.gap(7); b.platform({ x, y: FLOOR, w: 3, dx: 4, dy: 0, period: 4 });                       // a platform that ferries across
      x = b.ground(6); b.set(x + 2, 8, 'C');
      x = b.gap(8); b.rect(x, FLOOR, 2, 1, 'G'); b.rect(x + 3, FLOOR, 2, 1, 'g'); b.rect(x + 6, FLOOR, 2, 1, 'G'); // a glitch bridge
      x = b.ground(6); b.set(x + 2, 8, 'o');
      x = b.gap(3); b.platform({ x, y: FLOOR, w: 3, dx: 0, dy: -4, period: 4.4 });                    // a lift
      x = b.columns(7); b.rect(x, 5, 7, 6, '#'); b.set(x + 3, 4, 'o'); b.set(x + 5, 4, 'C');          // the upper deck
      x = b.ground(14); b.rect(x + 2, 1, 10, 8, 'z'); b.rect(x + 7, 5, 2, 4, '#'); b.set(x + 7, 3, 't'); // a glitch zone: low gravity over a tall wall
      x = b.gap(9); b.platform({ x, y: FLOOR, w: 3, dx: 2, dy: 0, period: 3 }); b.platform({ x: x + 4, y: FLOOR, w: 3, dx: 2, dy: 0, period: 3, phase: 0.5 });
      x = b.ground(9); b.set(x + 2, 8, 'o'); b.exit(x + 6);
    },
  },
  {
    id: 4, name: 'DEEP NETWORK', security: 'HIGH', hint: ['ليزر يمسح الممر، وكل عقبة تحتاج توقيتًا. خذ وقتك ثم تحرّك بثقة.', 'A laser sweeps the corridor and every obstacle needs timing. Wait, then commit.'],
    script(b) {
      let x = b.ground(8); b.set(x + 2, 8, 'S');
      x = b.ground(12); b.sweeper({ x: x + 2, y: 7, h: 2, dx: 8, period: 5 }); b.set(x + 6, 8, 'o');   // a low laser sweeps the floor: jump it as it passes
      x = b.ground(5); b.set(x + 2, 8, 'C');
      x = b.gap(8); b.rect(x + 1, FLOOR, 2, 1, 'G'); b.rect(x + 5, FLOOR, 2, 1, 'g');                 // glitch stepping stones
      x = b.ground(9); b.set(x + 1, 8, 'o'); b.rect(x + 3, 8, 2, 1, '#'); b.rect(x + 6, 6, 2, 1, '#'); b.set(x + 6, 5, 'k'); // the key
      x = b.ground(8); b.set(x + 3, 3, 'L'); b.gate(x + 6, 'D');                                      // a laser right in front of the lock
      x = b.ground(4); b.set(x + 1, 8, 'C');
      x = b.gap(7); b.platform({ x, y: FLOOR, w: 3, dx: 4, dy: 0, period: 3.6 });
      b.ground(3);
      x = b.gap(3); b.platform({ x, y: FLOOR, w: 3, dx: 0, dy: -4, period: 4 });                      // a lift to the deck
      x = b.columns(7); b.rect(x, 5, 7, 6, '#'); b.set(x + 2, 4, 'o'); b.set(x + 5, 4, 'B');          // the breaker is up here
      x = b.ground(9); b.set(x + 1, 8, 'C'); b.gate(x + 4, 'W', 6); b.set(x + 6, 8, 'o');
      x = b.ground(13); b.rect(x + 1, 1, 11, 8, 'z'); b.rect(x + 3, 8, 6, 1, '^');                     // a spike field only a low-gravity jump clears
      x = b.ground(9); b.set(x + 2, 8, 'o'); b.exit(x + 6);
    },
  },
  {
    id: 5, name: 'ROOT ACCESS', security: 'MAXIMUM', hint: ['كل ما تعلّمته، دفعة واحدة: مفتاحان، جداران ناريان، ولا مجال للتسرّع.', 'Everything at once: two keys, two firewalls, and no room to rush.'],
    script(b) {
      let x = b.ground(7); b.set(x + 2, 8, 'S');
      x = b.gap(6); b.rect(x, FLOOR, 2, 1, 'G'); b.rect(x + 4, FLOOR, 2, 1, 'g');
      x = b.ground(11); b.set(x + 1, 8, 'o'); b.set(x + 4, 3, 'L'); b.set(x + 6, 3, 'l'); b.set(x + 8, 3, 'L'); // three gates
      x = b.ground(4); b.set(x + 1, 8, 'C');
      x = b.gap(9); b.platform({ x, y: FLOOR, w: 2, dx: 3, dy: 0, period: 3.2 }); b.platform({ x: x + 5, y: FLOOR, w: 2, dx: 2, dy: 0, period: 2.6, phase: 0.5 });
      x = b.ground(9); b.rect(x + 1, 8, 2, 1, '#'); b.rect(x + 4, 6, 3, 1, '#'); b.set(x + 5, 5, 'k'); b.set(x + 7, 8, '^'); // the first key
      x = b.ground(12); b.sweeper({ x: x + 1, y: 7, h: 2, dx: 10, period: 4.2 }); b.set(x + 5, 8, 'o'); b.set(x + 9, 8, '^');
      x = b.ground(4); b.set(x + 1, 8, 'C');
      x = b.gap(3); b.platform({ x, y: FLOOR, w: 3, dx: 0, dy: -4, period: 4 });
      x = b.columns(9); b.rect(x, 5, 9, 6, '#'); b.set(x + 2, 4, 'B'); b.set(x + 5, 4, '^'); b.set(x + 7, 4, 'k'); // the deck: breaker, spike, second key
      x = b.ground(10); b.gate(x + 3, 'W', 6); b.set(x + 5, 8, 'o'); b.gate(x + 8, 'D');               // the firewall, then the lock
      x = b.ground(4); b.set(x + 1, 8, 'C'); b.set(x + 2, 8, 't');
      x = b.ground(14); b.rect(x + 1, 1, 12, 8, 'z'); b.rect(x + 3, 8, 7, 1, '^'); b.set(x + 6, 4, '#'); b.set(x + 6, 3, 'o'); // a core above the spike field
      x = b.gap(8); b.rect(x + 1, FLOOR, 2, 1, 'g'); b.platform({ x: x + 4, y: FLOOR, w: 2, dx: 2, dy: 0, period: 2.8 });
      x = b.ground(13); b.set(x + 1, 8, 'C'); b.set(x + 2, 8, 'o'); b.set(x + 5, 3, 'l'); b.set(x + 8, 8, '#'); b.rect(x + 10, 6, 2, 1, '#'); b.set(x + 10, 5, 'b'); // the last breaker
      x = b.ground(10); b.gate(x + 2, 'w', 6); b.set(x + 4, 8, 'o'); b.exit(x + 7);
    },
  },
];

export const LEVELS = DEFINITIONS.map(({ script, ...meta }) => parseLevel({ ...meta, ...layout(script) }));
