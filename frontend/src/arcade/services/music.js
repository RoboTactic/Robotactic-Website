import { audioContext } from './sound.js';
import { BARS, BEATS_PER_BAR, BPM, barNotes } from './musicScore.js';

/*
  Plays the background music (musicScore.js) with Web Audio, so there is no audio file to download.
  A timer writes each bar just before it is due. While the browser holds the audio back (no tap yet,
  or a phone call), nothing is written; the music begins once a tap has unlocked it.
*/
const BEAT = 60 / BPM;
const VOLUME = 1.6; // heard on a phone speaker, and still about half as loud as a game cue
const AHEAD_S = 0.4;
const TICK_MS = 120;
const FADE_IN_S = 1.2;
const FADE_OUT_S = 0.35;

let nextBar = 0; // kept between games and pauses, so the music goes on instead of starting over
let noise = null;

const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);

function noiseBuffer(ctx) {
  if (noise) return noise;
  noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.1), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return noise;
}

function playNote(ctx, out, note, barStart) {
  const start = barStart + note.at * BEAT;
  const end = start + note.length * BEAT;
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  let source;
  if (note.voice === 'tick') {
    source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    filter.type = 'highpass';
    filter.frequency.value = 6000;
  } else {
    source = ctx.createOscillator();
    source.type = note.voice === 'pad' ? 'sawtooth' : 'triangle';
    source.frequency.value = frequency(note.midi);
    filter.type = 'lowpass';
    filter.frequency.value = note.voice === 'pad' ? 900 : 2400;
  }
  gain.gain.setValueAtTime(0.0001, start);
  if (note.voice === 'pad') {
    gain.gain.linearRampToValueAtTime(note.level, start + 0.7);
    gain.gain.setValueAtTime(note.level, end - 0.5);
    gain.gain.linearRampToValueAtTime(0.0001, end + 0.4); // overlaps the next chord
  } else {
    gain.gain.exponentialRampToValueAtTime(note.level, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
  }
  source.connect(filter).connect(gain).connect(out);
  source.start(start);
  source.stop(end + 0.45);
  return source;
}

/* Starts the music and returns the function that fades it out. */
export function startMusic({ calm = false } = {}) {
  const ctx = audioContext();
  if (!ctx) return () => {};
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(ctx.destination);
  const sources = new Set();
  let barAt = null; // when the next bar begins, on the audio clock

  const write = () => {
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (barAt === null) {
      out.gain.setValueAtTime(0.0001, now);
      out.gain.linearRampToValueAtTime(VOLUME, now + FADE_IN_S);
    }
    if (barAt === null || barAt < now) barAt = now + 0.05; // the start, or a timer the browser held back
    while (barAt < now + AHEAD_S) {
      for (const note of barNotes(nextBar, { calm })) {
        const source = playNote(ctx, out, note, barAt);
        sources.add(source);
        source.onended = () => sources.delete(source);
      }
      nextBar = (nextBar + 1) % BARS;
      barAt += BEATS_PER_BAR * BEAT;
    }
  };
  write();
  const timer = setInterval(write, TICK_MS);

  return () => {
    clearInterval(timer);
    const now = ctx.currentTime;
    out.gain.cancelScheduledValues(now);
    out.gain.setTargetAtTime(0, now, FADE_OUT_S / 4);
    sources.forEach((source) => source.stop(now + FADE_OUT_S));
    setTimeout(() => out.disconnect(), FADE_OUT_S * 1000 + 100);
  };
}
