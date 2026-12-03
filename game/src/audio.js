// audio.js — every sound is synthesised with WebAudio: no audio files.
// Engine hum follows speed, skids are filtered noise, the start lights
// beep, and the finish plays a short fanfare. Nothing loads over the network.

export function makeAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let skidSrc = null;
  let skidGain = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // Engine: two detuned saws through a low-pass, pitch follows speed.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.value = 83;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(filter);
    osc2.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engineOsc.start();
    osc2.start();
    engineOsc._twin = osc2;
    engineOsc._filter = filter;
    // Skid: looped noise through a band-pass.
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    skidSrc = ctx.createBufferSource();
    skidSrc.buffer = buf;
    skidSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 1.2;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSrc.connect(bp);
    bp.connect(skidGain);
    skidGain.connect(ctx.destination);
    skidSrc.start();
  }

  function beep(freq, when, dur, vol = 0.18, type = 'sine') {
    if (!ctx || muted) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, ctx.currentTime + when);
    g.gain.linearRampToValueAtTime(vol, ctx.currentTime + when + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + when + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(ctx.currentTime + when);
    o.stop(ctx.currentTime + when + dur + 0.05);
  }

  return {
    unlock() {
      ensure();
      if (ctx && ctx.state === 'suspended') ctx.resume();
      started = true;
    },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (engineGain) engineGain.gain.value = 0;
      if (skidGain) skidGain.gain.value = 0;
      return muted;
    },
    /** Call every frame with the player's speed (0..1) and drift state. */
    engine(speed01, drifting, racing) {
      if (!ctx || muted || !started) return;
      const t = ctx.currentTime;
      const target = racing ? 0.05 + speed01 * 0.075 : 0;
      engineGain.gain.setTargetAtTime(target, t, 0.08);
      const f = 52 + speed01 * 165;
      engineOsc.frequency.setTargetAtTime(f, t, 0.06);
      engineOsc._twin.frequency.setTargetAtTime(f * 1.494, t, 0.06);
      engineOsc._filter.frequency.setTargetAtTime(500 + speed01 * 1600, t, 0.1);
      skidGain.gain.setTargetAtTime(drifting ? 0.055 : 0, t, 0.05);
    },
    countBeep(final) {
      beep(final ? 880 : 440, 0, final ? 0.5 : 0.16, final ? 0.22 : 0.16, 'square');
    },
    lapChime() {
      beep(660, 0, 0.12, 0.16);
      beep(880, 0.1, 0.2, 0.16);
    },
    finishFanfare() {
      [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.14, 0.32, 0.18, 'triangle'));
    },
    scrape() {
      beep(180, 0, 0.08, 0.1, 'sawtooth');
    },
  };
}
