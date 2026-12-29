/* Zero-dependency synthesized sound effects. */
const Sound = (() => {
  let ac, out, noiseBuf, muted = false;
  try { muted = localStorage.getItem('gcr-mute') === '1'; } catch {}
  function ready() {
    if (muted) return false;
    if (!ac) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return false;
      ac = new A(); out = ac.createGain(); out.gain.value = 0.6; out.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return true;
  }
  function env(vol, dur, at) {
    const g = ac.createGain(), t = ac.currentTime + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(out);
    return g;
  }
  function tone(type, f0, f1, dur, vol, at = 0) {
    const o = ac.createOscillator(), t = ac.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(env(vol, dur, at)); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(filter, f0, f1, dur, vol) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), t = ac.currentTime;
    s.buffer = noiseBuf; f.type = filter;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    s.connect(f); f.connect(env(vol, dur, 0)); s.start(t); s.stop(t + dur + 0.02);
  }
  const notes = (list, type, step, vol) => list.forEach((f, i) => tone(type, f, f, step * 2, vol, i * step));
  const fx = {
    jump: () => noise('bandpass', 300, 2200, 0.18, 0.25),
    hit: () => tone('triangle', 620, 240, 0.09, 0.5),
    smash: () => { noise('highpass', 3000, 700, 0.16, 0.7); tone('sawtooth', 220, 50, 0.18, 0.35); },
    drop: () => tone('sine', 330, 190, 0.14, 0.25),
    set: () => tone('sine', 440, 660, 0.14, 0.3),
    net: () => { tone('square', 140, 90, 0.08, 0.18); noise('lowpass', 900, 200, 0.1, 0.3); },
    power: () => notes([523, 784, 1046, 1568], 'square', 0.05, 0.14),
    point: () => notes([523, 659, 784, 1046], 'triangle', 0.08, 0.3),
    victory: () => notes([523, 659, 784, 659, 784, 1046], 'square', 0.12, 0.18),
    defeat: () => notes([392, 330, 262, 196], 'sawtooth', 0.18, 0.16),
  };
  return {
    play(name) { if (fx[name] && ready()) fx[name](); },
    unlock() { ready(); },
    get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('gcr-mute', muted ? '1' : '0'); } catch {} return muted; }
  };
})();
