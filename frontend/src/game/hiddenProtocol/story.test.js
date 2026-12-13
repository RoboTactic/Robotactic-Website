import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP, createGame, stepGame } from './engine.js';
import { LEVELS } from './levels.js';
import { driverFor, solveLevel } from './solver.js';
import { ENDING, INTRO, SECTORS, WELCOME, createStory, storyStep } from './story.js';

const isLine = (value) => typeof value?.text === 'string' && value.text.trim() && /[؀-ۿ]/.test(value.ar) && ['info', 'ok', 'danger'].includes(value.tone);

test('the intro and the ending say the approved lines, in order, each with an Arabic meaning', () => {
  assert.deepEqual(INTRO.map((line) => line.text), ['CONNECTING TO REMOTE SYSTEM...', 'SCANNING SECURITY LAYERS...', 'WARNING: UNKNOWN PROCESS DETECTED', 'VIRUS SIGNATURE FOUND', 'SYSTEM BREACH INITIATED']);
  assert.equal(WELCOME.text, 'WELCOME, OPERATOR_01');
  assert.deepEqual(ENDING.map((line) => line.text), ['ALL SECURITY LAYERS BREACHED', 'ROOT ACCESS GRANTED', 'DECRYPTING FINAL MESSAGE...']);
  for (const line of [...INTRO, WELCOME, ...ENDING]) assert.ok(isLine(line), line.text);
  assert.deepEqual(INTRO.map((line) => line.tone), ['info', 'info', 'danger', 'danger', 'ok'], 'red for the threat, green for the breach');
});

test('every sector has a brief in both languages and its own story lines', () => {
  for (const level of LEVELS) {
    const sector = SECTORS[level.id];
    assert.ok(sector.brief.every((text) => typeof text === 'string' && text.trim()), level.name);
    for (const line of [sector.start, sector.cores, sector.complete, ...sector.progress.map(([, entry]) => entry)]) assert.ok(isLine(line), `${level.name}: ${line?.text}`);
    assert.ok(sector.progress.every(([at], i, all) => at > 0 && at < 1 && (i === 0 || at > all[i - 1][0])), `${level.name}: progress lines in order`);
  }
  assert.equal(new Set(LEVELS.map((level) => SECTORS[level.id].start.text)).size, 5);
});

// Play each sector through with the solver and collect what the system says along the way.
function transcript(level) {
  const game = createGame(level);
  const driver = driverFor(solveLevel(level));
  const story = createStory();
  const said = [];
  while (game.state === 'play') {
    stepGame(game, level, driver(game), STEP);
    said.push(...storyStep(story, level, game, game.events).map((line) => line.text));
    game.events.length = 0;
  }
  return said;
}

test('a full run of each sector tells its story once, from its opening line to the breach', () => {
  const said = Object.fromEntries(LEVELS.map((level) => [level.id, transcript(level)]));
  for (const level of LEVELS) {
    const sector = SECTORS[level.id];
    const lines = said[level.id];
    assert.equal(lines[0], sector.start.text, level.name);
    assert.equal(lines.at(-1), sector.complete.text, level.name);
    for (const [, entry] of sector.progress) assert.equal(lines.filter((text) => text === entry.text).length, 1, `${level.name}: "${entry.text}" once`);
    assert.equal(lines.filter((text) => text === sector.cores.text).length, 1, `${level.name}: the exit opens once`);
    assert.equal(lines.filter((text) => text.startsWith('DATA CORE ACQUIRED')).length, level.totals.cores - 1);
  }
  assert.ok(said[2].includes('SECURITY ALERT: INTRUDER DETECTED') && said[2].includes('FIREWALL BREACHED') && said[2].includes('SECURITY LOCK: OPEN'));
  assert.ok(said[4].includes('SYSTEM INTEGRITY: CRITICAL'));
  assert.ok(said[5].includes('ROOT ACCESS: UNLOCKED') && said[5].filter((text) => text === 'FIREWALL BREACHED').length === 2, 'both firewalls of the last sector');
});

test('being hit is reported, the last point of integrity is a critical warning, and losing ends the line', () => {
  const level = LEVELS[0];
  const game = createGame(level);
  const story = createStory();
  const said = [];
  // Run right and jump blindly: the first sector's gap and spikes do the rest.
  for (let i = 0; i < 60 * 120 && game.state === 'play'; i += 1) {
    stepGame(game, level, { right: true, jump: i % 50 < 6, jumpPressed: i % 50 === 0 }, STEP);
    said.push(...storyStep(story, level, game, game.events));
    game.events.length = 0;
  }
  assert.equal(game.state, 'gameover');
  const texts = said.map((line) => line.text);
  assert.ok(texts.includes('THREAT CONTACT. INTEGRITY -1'));
  assert.ok(texts.includes('OPERATOR INTEGRITY: CRITICAL'));
  assert.equal(texts.at(-1), 'CONNECTION TERMINATED BY SYSTEM');
  assert.ok(said.filter((line) => /INTEGRITY|TERMINATED/.test(line.text)).every((line) => line.tone === 'danger'));
});
