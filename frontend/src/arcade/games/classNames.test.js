import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
  The Arcade's games share the page with the site's own styles. A game class that the site also
  styles with `pointer-events: none` makes the game ignore mouse and touch (Circuit Rush's round
  screen once used `circuit`, which the decorative CircuitPattern turns off). Keyboard tests do not
  catch it, so this test compares the names directly.
*/
const SRC = fileURLToPath(new URL('../../', import.meta.url));
const GAMES = fileURLToPath(new URL('./', import.meta.url));

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (name === 'node_modules') return [];
  return statSync(path).isDirectory() ? walk(path) : [path];
});

/* Classes the site (outside the Arcade) turns off for the pointer, from rules whose selector is one plain class. */
function siteClassesWithoutPointer() {
  const off = new Set();
  for (const file of walk(SRC).filter((path) => path.endsWith('.css') && !relative(SRC, path).startsWith('arcade'))) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/pointer-events\s*:\s*none/.test(body)) continue;
      for (const selector of selectors.split(',').map((item) => item.trim())) {
        const plain = selector.match(/^\.([\w-]+)$/);
        if (plain) off.add(plain[1]);
      }
    }
  }
  return off;
}

/* Every class name written literally in the games' screens (quoted or in a template string). */
function gameClasses() {
  const used = new Map();
  for (const file of walk(GAMES).filter((path) => path.endsWith('.jsx'))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/className=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)) {
      const value = match[1] ?? match[2] ?? match[3] ?? '';
      for (const name of value.split(/\s+/).filter((item) => /^[\w-]+$/.test(item))) used.set(name, relative(GAMES, file));
    }
  }
  return used;
}

test('no game screen uses a class that the site turns off for mouse and touch', () => {
  const off = siteClassesWithoutPointer();
  assert.ok(off.has('circuit'), 'the check reads the site styles (CircuitPattern turns .circuit off)');
  const clashes = [...gameClasses()].filter(([name]) => off.has(name)).map(([name, file]) => `${name} in ${file}`);
  assert.deepEqual(clashes, []);
});
