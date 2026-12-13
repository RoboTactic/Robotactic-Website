/*
  Short game sounds generated in the browser (Web Audio), so there are no audio files.
  Nothing plays unless the visitor turned sound on; callers check the setting (useArcadeSound).
  The audio context is created on the first cue, which always follows a tap or key press.
*/
const CUES = {
  flip: { type: 'triangle', notes: [[740, 0.05]], volume: 0.06 },
  match: { type: 'sine', notes: [[587, 0.09], [880, 0.14]], volume: 0.1 },
  miss: { type: 'triangle', notes: [[262, 0.1], [208, 0.16]], volume: 0.08 },
  win: { type: 'sine', notes: [[523, 0.11], [659, 0.11], [784, 0.11], [1047, 0.26]], volume: 0.1 },
  // Robo Recall: one tone per signal panel (a rising chord, so the order can also be heard), a soft
  // tick for a correct reply and a low buzz for a mistake.
  'signal-green': { type: 'sine', notes: [[392, 0.24]], volume: 0.09 },
  'signal-cyan': { type: 'sine', notes: [[494, 0.24]], volume: 0.09 },
  'signal-yellow': { type: 'sine', notes: [[587, 0.24]], volume: 0.09 },
  'signal-pink': { type: 'sine', notes: [[740, 0.24]], volume: 0.09 },
  error: { type: 'sawtooth', notes: [[196, 0.14], [147, 0.26]], volume: 0.06 },
};

let context = null;

function audioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!context) context = new AudioContextClass();
  if (context.state === 'suspended') context.resume().catch(() => {}); // the next cue tries again
  return context;
}

export function playCue(name) {
  const cue = CUES[name];
  const ctx = cue ? audioContext() : null;
  if (!ctx) return;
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
