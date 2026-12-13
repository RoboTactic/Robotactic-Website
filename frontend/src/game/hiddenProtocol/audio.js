/*
  Every sound in HIDDEN PROTOCOL, made here with the Web Audio API: no audio files, nothing taken
  from any other game. The context is created on the player's first action (browsers refuse sound
  before one), and `setMuted` silences everything at once.
*/
const SOUNDS = {
  jump: [{ type: 'square', from: 240, to: 560, time: 0.09, gain: 0.07 }],
  land: [{ type: 'noise', time: 0.05, gain: 0.06, filter: 500 }],
  core: [{ type: 'square', from: 880, to: 880, time: 0.06, gain: 0.07 }, { type: 'square', from: 1320, to: 1320, time: 0.1, gain: 0.07, delay: 0.06 }],
  'cores-complete': [{ type: 'square', from: 880, to: 880, time: 0.07, gain: 0.07 }, { type: 'square', from: 1175, to: 1175, time: 0.07, gain: 0.07, delay: 0.07 }, { type: 'square', from: 1760, to: 1760, time: 0.18, gain: 0.07, delay: 0.14 }],
  key: [{ type: 'triangle', from: 660, to: 990, time: 0.16, gain: 0.1 }, { type: 'triangle', from: 990, to: 1480, time: 0.16, gain: 0.08, delay: 0.1 }],
  token: [{ type: 'triangle', from: 520, to: 1040, time: 0.2, gain: 0.1 }],
  unlock: [{ type: 'sawtooth', from: 110, to: 440, time: 0.35, gain: 0.07, filter: 1400 }, { type: 'square', from: 660, to: 660, time: 0.12, gain: 0.05, delay: 0.3 }],
  checkpoint: [{ type: 'sine', from: 520, to: 780, time: 0.14, gain: 0.1 }],
  hit: [{ type: 'noise', time: 0.22, gain: 0.14, filter: 1800 }, { type: 'sawtooth', from: 320, to: 60, time: 0.3, gain: 0.09 }],
  gameover: [{ type: 'sawtooth', from: 300, to: 50, time: 0.7, gain: 0.09, filter: 900 }, { type: 'noise', time: 0.5, gain: 0.07, filter: 700, delay: 0.1 }],
  complete: [523, 659, 784, 1047].map((note, i) => ({ type: 'square', from: note, to: note, time: 0.12, gain: 0.07, delay: i * 0.1 })),
  transition: [{ type: 'noise', time: 0.45, gain: 0.08, filter: 2600 }, { type: 'sawtooth', from: 60, to: 900, time: 0.45, gain: 0.04 }],
  alert: [{ type: 'square', from: 520, to: 520, time: 0.09, gain: 0.06 }, { type: 'square', from: 390, to: 390, time: 0.14, gain: 0.06, delay: 0.11 }],
  ui: [{ type: 'square', from: 700, to: 700, time: 0.03, gain: 0.05 }],
  type: [{ type: 'square', from: 1400, to: 1400, time: 0.012, gain: 0.025 }],
  message: [{ type: 'sine', from: 98, to: 98, time: 1.4, gain: 0.16 }, { type: 'triangle', from: 392, to: 392, time: 1.1, gain: 0.07, delay: 0.05 }, { type: 'triangle', from: 587, to: 587, time: 1.1, gain: 0.05, delay: 0.25 }],
};

export function createAudio() {
  let context = null;
  let master = null;
  let ambient = null;
  let muted = false;

  function unlock() {
    if (context) { if (context.state === 'suspended') context.resume(); return; }
    const AudioContextClass = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioContextClass) return;
    context = new AudioContextClass();
    master = context.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(context.destination);
  }

  function voice({ type, from, to, time, gain, delay = 0, filter }) {
    const start = context.currentTime + delay;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + time);
    let source;
    if (type === 'noise') {
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * time), context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      source = context.createBufferSource();
      source.buffer = buffer;
    } else {
      source = context.createOscillator();
      source.type = type;
      source.frequency.setValueAtTime(from, start);
      if (to !== from) source.frequency.exponentialRampToValueAtTime(to, start + time);
    }
    let node = source;
    if (filter) { const lowpass = context.createBiquadFilter(); lowpass.type = 'lowpass'; lowpass.frequency.value = filter; node.connect(lowpass); node = lowpass; }
    node.connect(envelope);
    envelope.connect(master);
    source.start(start);
    source.stop(start + time + 0.02);
  }

  function play(name) {
    if (!context || muted || !SOUNDS[name]) return;
    SOUNDS[name].forEach(voice);
  }

  // A low digital hum under the game: two detuned drones and a slow filtered hiss.
  function startAmbient() {
    if (!context || ambient) return;
    const gain = context.createGain();
    gain.gain.value = 0.035;
    gain.connect(master);
    const drones = [55, 82.7].map((frequency) => { const osc = context.createOscillator(); osc.type = 'triangle'; osc.frequency.value = frequency; osc.connect(gain); osc.start(); return osc; });
    const wobble = context.createOscillator();
    const depth = context.createGain();
    wobble.frequency.value = 0.12; depth.gain.value = 0.015;
    wobble.connect(depth); depth.connect(gain.gain); wobble.start();
    ambient = { gain, nodes: [...drones, wobble] };
  }
  function stopAmbient() {
    if (!ambient) return;
    ambient.nodes.forEach((node) => { try { node.stop(); } catch { /* already stopped */ } });
    ambient.gain.disconnect();
    ambient = null;
  }

  function setMuted(next) { muted = next; if (master) master.gain.value = muted ? 0 : 1; }
  function close() { stopAmbient(); if (context) context.close().catch(() => {}); context = null; master = null; }

  return { unlock, play, startAmbient, stopAmbient, setMuted, close, get ready() { return Boolean(context); } };
}
