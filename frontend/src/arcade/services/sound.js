/*
  Short game sounds generated in the browser (Web Audio), so there are no audio files.
  Nothing plays unless the visitor turned sound on; callers check the setting (useArcadeSound).
  Phones let a page make sound only from inside a tap or key press, and stop it again after a call or
  a locked screen, so useArcadeSound calls unlockSound on every tap while sound is on.
  Volumes are set to be heard on a phone speaker; two cues can overlap without clipping (below 0.5).
*/
const CUES = {
  flip: { type: 'triangle', notes: [[740, 0.09]], volume: 0.32 },
  match: { type: 'sine', notes: [[587, 0.09], [880, 0.18]], volume: 0.4 },
  miss: { type: 'triangle', notes: [[262, 0.1], [208, 0.2]], volume: 0.4 },
  win: { type: 'sine', notes: [[523, 0.11], [659, 0.11], [784, 0.11], [1047, 0.3]], volume: 0.42 },
  // Robo Recall: one tone per signal panel (a rising chord, so the order can also be heard), a soft
  // tick for a correct reply and a low buzz for a mistake.
  'signal-green': { type: 'sine', notes: [[392, 0.24]], volume: 0.4 },
  'signal-cyan': { type: 'sine', notes: [[494, 0.24]], volume: 0.4 },
  'signal-yellow': { type: 'sine', notes: [[587, 0.24]], volume: 0.4 },
  'signal-pink': { type: 'sine', notes: [[740, 0.24]], volume: 0.4 },
  error: { type: 'sawtooth', notes: [[196, 0.14], [147, 0.26]], volume: 0.22 },
};

const LATE_MS = 400; // a cue that could not start by then is dropped, so none pile up and play together

let context = null;

/* The one audio context, shared with the background music (music.js). */
export function audioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!context) context = new AudioContextClass();
  return context;
}

/* Call from a tap or key press: starts the audio, or starts it again after the phone stopped it. */
export function unlockSound() {
  const ctx = audioContext();
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); // the next tap tries again
}

export function playCue(name) {
  const cue = CUES[name];
  const ctx = cue ? audioContext() : null;
  if (!ctx) return;
  if (ctx.state === 'running') { schedule(ctx, cue); return; }
  const asked = Date.now();
  ctx.resume().then(() => { if (Date.now() - asked < LATE_MS) schedule(ctx, cue); }).catch(() => {});
}

function schedule(ctx, cue) {
  let at = ctx.currentTime + 0.01;
  for (const [frequency, duration] of cue.notes) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = cue.type;
    oscillator.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(cue.volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.02);
    at += duration * 0.85;
  }
}
