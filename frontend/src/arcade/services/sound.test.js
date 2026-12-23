import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

/* A stand-in for the browser's audio: counts the notes started and lets a test hold back resume(). */
let started;
let peak;
let ctx;
let letResume;

class FakeContext {
  constructor() { ctx = this; this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
  resume() { return new Promise((resolve) => { letResume = () => { this.state = 'running'; resolve(); }; }); }
  createOscillator() {
    return { frequency: { setValueAtTime() {} }, connect: (node) => node, start: () => { started += 1; }, stop() {} };
  }
  createGain() {
    const ramp = (value) => { peak = Math.max(peak, value); };
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime: ramp }, connect: (node) => node };
  }
}

let sound;
let copy = 0;
beforeEach(async () => {
  started = 0; peak = 0; ctx = null;
  globalThis.window = { AudioContext: FakeContext };
  copy += 1;
  sound = await import(`./sound.js?copy=${copy}`); // a fresh module: it keeps one context
});
afterEach(() => { delete globalThis.window; });
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

test('a cue asked for while the audio is starting plays as soon as it has started', async () => {
  sound.playCue('match');
  assert.equal(started, 0);
  letResume(); await settle();
  assert.equal(started, 2);
});

test('a cue that waited too long is dropped, so blocked cues never play all at once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  sound.playCue('signal-green');
  t.mock.timers.tick(1000);
  letResume(); await settle();
  assert.equal(started, 0);
  sound.playCue('signal-green');
  assert.equal(started, 1);
});

test('a tap starts the audio again after the phone interrupted it', async () => {
  sound.unlockSound(); letResume(); await settle();
  ctx.state = 'interrupted'; // iOS, after a call or a locked screen
  sound.unlockSound(); letResume(); await settle();
  assert.equal(ctx.state, 'running');
});

test('every cue is loud enough for a phone speaker, and two together do not clip', async () => {
  sound.unlockSound(); letResume(); await settle();
  for (const name of ['flip', 'match', 'miss', 'win', 'signal-green', 'signal-cyan', 'signal-yellow', 'signal-pink', 'error']) {
    peak = 0;
    sound.playCue(name);
    assert.ok(peak >= 0.2 && peak < 0.5, `${name}: ${peak}`);
  }
});

test('an unknown cue, or a browser without Web Audio, is silent and does not throw', () => {
  sound.playCue('nothing');
  globalThis.window = {};
  sound.playCue('flip');
  sound.unlockSound();
  assert.equal(started, 0);
});
