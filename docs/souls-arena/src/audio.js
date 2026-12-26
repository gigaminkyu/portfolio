// Procedural Web Audio SFX — no sample files. Every sound is synthesized on demand:
// swing whooshes, steel hits, pillar shatters, parry clang, roll wind, fire crackle, bells.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.comp = null;
    this.noiseBuf = null;
    this.muted = false;
    this.ready = false;
  }

  init() {
    if (this.ready) { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -16; this.comp.knee.value = 18; this.comp.ratio.value = 5;
      this.comp.attack.value = 0.003; this.comp.release.value = 0.18;
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      // 1.5s white noise buffer reused by everything
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.ready = true;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (e) { this.ready = false; }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
  }

  _ok() { return this.ready && this.ctx && this.ctx.state !== 'closed' && !this.muted; }
  _t() { return this.ctx.currentTime; }

  _env(g, t0, attack, peak, decay) {
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  _noise({ dur = 0.2, type = 'bandpass', freq = 1000, freqEnd = null, q = 1.0, gain = 0.5, attack = 0.005, delay = 0 }) {
    if (!this._ok()) return;
    try {
      const t0 = this._t() + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = this.ctx.createBiquadFilter();
      f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
      if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = this.ctx.createGain();
      this._env(g, t0, attack, gain, dur);
      src.connect(f); f.connect(g); g.connect(this.comp);
      src.start(t0, Math.random() * 0.4); src.stop(t0 + dur + 0.06);
    } catch (e) { /* silent */ }
  }

  _tone({ type = 'sine', freq = 200, freqEnd = null, dur = 0.2, gain = 0.4, attack = 0.004, delay = 0, detune = 0 }) {
    if (!this._ok()) return;
    try {
      const t0 = this._t() + delay;
      const o = this.ctx.createOscillator();
      o.type = type; o.frequency.setValueAtTime(freq, t0); o.detune.value = detune;
      if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = this.ctx.createGain();
      this._env(g, t0, attack, gain, dur);
      o.connect(g); g.connect(this.comp);
      o.start(t0); o.stop(t0 + dur + 0.08);
    } catch (e) { /* silent */ }
  }

  // ------------------------------------------------------------- combat
  swing(heavy = false) {
    this._noise({ dur: heavy ? 0.22 : 0.13, type: 'bandpass', freq: heavy ? 1300 : 2100, freqEnd: heavy ? 260 : 480, q: 1.6, gain: heavy ? 0.34 : 0.24, attack: 0.02 });
  }

  hit(heavy = false) {
    const t = heavy ? 1.0 : 1.0;
    this._tone({ type: 'sine', freq: heavy ? 118 : 170, freqEnd: heavy ? 38 : 58, dur: heavy ? 0.22 : 0.13, gain: 0.62 * t });
    this._tone({ type: 'triangle', freq: heavy ? 520 : 760, freqEnd: 180, dur: 0.07, gain: 0.22 });
    this._noise({ dur: heavy ? 0.16 : 0.09, type: 'lowpass', freq: heavy ? 1400 : 2100, freqEnd: 220, q: 0.8, gain: heavy ? 0.42 : 0.3 });
    this._noise({ dur: 0.03, type: 'highpass', freq: 3600, q: 0.5, gain: 0.18 });
  }

  heavyHit() { this.hit(true); this._tone({ type: 'sine', freq: 62, freqEnd: 28, dur: 0.35, gain: 0.5 }); }

  parry() {
    // steel on steel: inharmonic partials + sharp transient
    const partials = [1180, 1870, 2640, 3410, 4720];
    partials.forEach((f, i) => {
      this._tone({ type: i % 2 ? 'triangle' : 'sine', freq: f * (1 + (Math.random() - 0.5) * 0.02), dur: 0.42 - i * 0.05, gain: 0.22 - i * 0.03, attack: 0.002 });
      this._tone({ type: 'sine', freq: f * 2.76, dur: 0.12, gain: 0.05, attack: 0.001 });
    });
    this._noise({ dur: 0.045, type: 'highpass', freq: 2400, q: 0.6, gain: 0.5, attack: 0.001 });
    this._tone({ type: 'sine', freq: 130, freqEnd: 60, dur: 0.12, gain: 0.3 });
  }

  parryFail() {
    this._tone({ type: 'triangle', freq: 320, freqEnd: 140, dur: 0.12, gain: 0.25 });
    this._noise({ dur: 0.08, type: 'lowpass', freq: 700, gain: 0.25 });
  }

  roll() {
    this._noise({ dur: 0.26, type: 'bandpass', freq: 620, freqEnd: 130, q: 1.1, gain: 0.3, attack: 0.03 });
    this._tone({ type: 'sine', freq: 90, freqEnd: 50, dur: 0.12, gain: 0.22 });
  }

  step() { this._noise({ dur: 0.05, type: 'lowpass', freq: 240, q: 0.5, gain: 0.07 }); }

  leap() {
    this._noise({ dur: 0.22, type: 'bandpass', freq: 500, freqEnd: 1600, q: 1.4, gain: 0.3, attack: 0.015 });
    this._tone({ type: 'sine', freq: 110, freqEnd: 55, dur: 0.14, gain: 0.32 });
  }

  plunge() {
    this._noise({ dur: 0.2, type: 'bandpass', freq: 1900, freqEnd: 300, q: 1.2, gain: 0.35, attack: 0.01 });
    this._tone({ type: 'sine', freq: 140, freqEnd: 32, dur: 0.4, gain: 0.7, delay: 0.16 });
    this._noise({ dur: 0.3, type: 'lowpass', freq: 900, freqEnd: 120, q: 0.7, gain: 0.5, delay: 0.16 });
  }

  vault() {
    this._noise({ dur: 0.18, type: 'bandpass', freq: 420, freqEnd: 900, q: 1.0, gain: 0.2, attack: 0.03 });
    this._noise({ dur: 0.07, type: 'lowpass', freq: 260, q: 0.6, gain: 0.22, delay: 0.36 });
  }

  shatter(big = true) {
    // stone crack + boom + tumbling shards
    this._noise({ dur: big ? 0.5 : 0.25, type: 'lowpass', freq: big ? 1600 : 1100, freqEnd: 90, q: 0.7, gain: big ? 0.72 : 0.45, attack: 0.002 });
    this._noise({ dur: 0.06, type: 'highpass', freq: 1500, q: 0.5, gain: 0.4, attack: 0.001 });
    this._tone({ type: 'sine', freq: big ? 78 : 110, freqEnd: 26, dur: big ? 0.55 : 0.3, gain: big ? 0.7 : 0.4 });
    const n = big ? 7 : 4;
    for (let i = 0; i < n; i++) {
      const f = 340 + Math.random() * 900;
      this._tone({ type: 'triangle', freq: f, freqEnd: f * 0.55, dur: 0.07 + Math.random() * 0.06, gain: 0.12 + Math.random() * 0.08, delay: 0.03 + i * (0.035 + Math.random() * 0.05) });
    }
  }

  woodBreak() {
    this._noise({ dur: 0.14, type: 'bandpass', freq: 900, freqEnd: 300, q: 1.3, gain: 0.4, attack: 0.002 });
    for (let i = 0; i < 3; i++) this._tone({ type: 'triangle', freq: 260 + Math.random() * 240, freqEnd: 90, dur: 0.07, gain: 0.2, delay: i * 0.03 });
  }

  fireIgnite() {
    this._noise({ dur: 0.45, type: 'bandpass', freq: 300, freqEnd: 900, q: 0.9, gain: 0.4, attack: 0.05 });
    this._noise({ dur: 0.6, type: 'highpass', freq: 2600, q: 0.5, gain: 0.1, attack: 0.08, delay: 0.05 });
    this._tone({ type: 'sine', freq: 84, freqEnd: 40, dur: 0.3, gain: 0.35 });
  }

  burnTick() {
    this._noise({ dur: 0.14, type: 'bandpass', freq: 2300, freqEnd: 1400, q: 0.8, gain: 0.16, attack: 0.01 });
  }

  roar() {
    this._tone({ type: 'sawtooth', freq: 64, freqEnd: 48, dur: 0.9, gain: 0.32, attack: 0.08 });
    this._tone({ type: 'sawtooth', freq: 97, freqEnd: 70, dur: 0.85, gain: 0.2, attack: 0.1, detune: 12 });
    this._noise({ dur: 0.9, type: 'lowpass', freq: 500, freqEnd: 180, q: 0.9, gain: 0.34, attack: 0.1 });
  }

  telegraph() {
    this._tone({ type: 'sine', freq: 72, freqEnd: 92, dur: 0.35, gain: 0.22, attack: 0.12 });
  }

  slam() {
    this._tone({ type: 'sine', freq: 96, freqEnd: 24, dur: 0.6, gain: 0.75 });
    this._noise({ dur: 0.5, type: 'lowpass', freq: 1100, freqEnd: 70, q: 0.7, gain: 0.65, attack: 0.002 });
  }

  playerHurt() {
    this._tone({ type: 'triangle', freq: 190, freqEnd: 70, dur: 0.18, gain: 0.4 });
    this._noise({ dur: 0.12, type: 'lowpass', freq: 900, freqEnd: 200, q: 0.7, gain: 0.4 });
  }

  estus() {
    [523, 659, 784, 1047].forEach((f, i) => this._tone({ type: 'sine', freq: f, dur: 0.5, gain: 0.16, attack: 0.01, delay: i * 0.055 }));
    this._noise({ dur: 0.3, type: 'highpass', freq: 4200, q: 0.5, gain: 0.05, attack: 0.05 });
  }

  noStamina() {
    this._tone({ type: 'triangle', freq: 210, freqEnd: 150, dur: 0.09, gain: 0.16 });
  }

  chargeGo() {
    this._noise({ dur: 0.7, type: 'bandpass', freq: 180, freqEnd: 420, q: 0.9, gain: 0.42, attack: 0.04 });
    this._tone({ type: 'sine', freq: 82, freqEnd: 46, dur: 0.7, gain: 0.4, attack: 0.05 });
  }

  pillarRedirect() {
    this.shatter(true);
    this._tone({ type: 'sine', freq: 220, freqEnd: 98, dur: 0.6, gain: 0.34, delay: 0.05 });
    this._tone({ type: 'sine', freq: 330, freqEnd: 160, dur: 0.5, gain: 0.2, delay: 0.2 });
  }

  stagger() {
    this._tone({ type: 'sine', freq: 196, freqEnd: 98, dur: 0.9, gain: 0.36, attack: 0.02 });
    this._tone({ type: 'triangle', freq: 392, dur: 1.1, gain: 0.12, delay: 0.05 });
    this._noise({ dur: 0.5, type: 'lowpass', freq: 600, freqEnd: 120, gain: 0.28 });
  }

  victory() {
    [196, 261.6, 329.6, 392, 523.3].forEach((f, i) => this._tone({ type: 'sine', freq: f, dur: 2.6, gain: 0.16, attack: 0.02, delay: i * 0.12 }));
    this._tone({ type: 'sine', freq: 65.4, dur: 2.2, gain: 0.32, attack: 0.05 });
  }

  defeat() {
    this._tone({ type: 'sine', freq: 110, freqEnd: 52, dur: 2.4, gain: 0.42, attack: 0.05 });
    this._tone({ type: 'triangle', freq: 82.4, freqEnd: 41, dur: 2.6, gain: 0.25, attack: 0.1 });
    this._noise({ dur: 1.6, type: 'lowpass', freq: 300, freqEnd: 60, q: 0.6, gain: 0.2, attack: 0.2 });
  }
}
