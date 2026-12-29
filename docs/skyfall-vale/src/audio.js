// Skyfall Vale — procedural Web Audio: ambience, foley, impacts, chimes. Master → compressor → analyser → out (no clipping)
import { clamp, lerp } from './util.js';

export class AudioSys {
  constructor() {
    this.ctx = null; this.ready = false; this.muted = false;
    this.peak = 0; this.peakEver = 0; this.played = 0;
    this.windGain = null; this.fallGain = null; this.glideGain = null; this.analyser = null; this.buf = null;
    this.masterLevel = 0.8;
  }

  init() {
    if (this.ready) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const ctx = this.ctx;
      // master chain: master → compressor → analyser → destination
      this.master = ctx.createGain(); this.master.gain.value = this.masterLevel;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -12; this.comp.knee.value = 10; this.comp.ratio.value = 14;
      this.comp.attack.value = 0.002; this.comp.release.value = 0.18;
      this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 1024;
      this.master.connect(this.comp); this.comp.connect(this.analyser); this.analyser.connect(ctx.destination);
      this._peakBuf = new Float32Array(this.analyser.fftSize);

      // noise buffer (2 s white)
      const len = ctx.sampleRate * 2;
      this.buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // ── ambience: wind ──
      const wSrc = ctx.createBufferSource(); wSrc.buffer = this.buf; wSrc.loop = true;
      const wFilt = ctx.createBiquadFilter(); wFilt.type = 'bandpass'; wFilt.frequency.value = 380; wFilt.Q.value = 0.55;
      const wGain = ctx.createGain(); wGain.gain.value = 0.0;
      wSrc.connect(wFilt); wFilt.connect(wGain); wGain.connect(this.master); wSrc.start();
      this.windGain = wGain; this.windFilter = wFilt;

      // ── ambience: waterfall ──
      const fSrc = ctx.createBufferSource(); fSrc.buffer = this.buf; fSrc.loop = true;
      const fFilt = ctx.createBiquadFilter(); fFilt.type = 'bandpass'; fFilt.frequency.value = 760; fFilt.Q.value = 0.35;
      const fGain = ctx.createGain(); fGain.gain.value = 0.0;
      fSrc.connect(fFilt); fFilt.connect(fGain); fGain.connect(this.master); fSrc.start();
      this.fallGain = fGain; this.fallFilter = fFilt;

      // ── glider rush (high hiss) ──
      const gSrc = ctx.createBufferSource(); gSrc.buffer = this.buf; gSrc.loop = true;
      const gFilt = ctx.createBiquadFilter(); gFilt.type = 'bandpass'; gFilt.frequency.value = 1500; gFilt.Q.value = 0.9;
      const gGain = ctx.createGain(); gGain.gain.value = 0.0;
      gSrc.connect(gFilt); gFilt.connect(gGain); gGain.connect(this.master); gSrc.start();
      this.glideGain = gGain; this.glideFilter = gFilt;

      // soft pad: low drone that follows time of day (two detuned sines)
      this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0.0;
      for (const [f, g] of [[65.4, 0.5], [98.0, 0.3], [130.8, 0.2]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const og = ctx.createGain(); og.gain.value = g;
        o.connect(og); og.connect(this.droneGain); o.start();
      }
      this.droneGain.connect(this.master);

      this.ready = true;
      return true;
    } catch (e) {
      this.ready = false;
      return false;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ready) this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterLevel, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // ── primitives ──
  _envGain(t0, peak, attack, dur, dest = this.master) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + Math.max(0.002, attack));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(attack + 0.02, dur));
    g.connect(dest);
    return g;
  }
  tone(type, f0, f1, dur, peak, attack = 0.005, when = 0, dest = null) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = this._envGain(t0, peak, attack, dur, dest || this.master);
    o.connect(g); o.start(t0); o.stop(t0 + dur + 0.05);
    this.played++;
  }
  noise(dur, type, f0, f1, q, peak, attack = 0.004, when = 0, dest = null) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource(); src.buffer = this.buf;
    src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q;
    filt.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = this._envGain(t0, peak, attack, dur, dest || this.master);
    src.connect(filt); filt.connect(g);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
    this.played++;
  }

  // ── ambience update ──
  update(dt, s) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    // wind: scales with altitude & glide speed
    const windT = clamp(0.05 + s.speed * 0.008 + (s.gliding ? 0.08 : 0) + (s.altitude > 20 ? 0.05 : 0), 0.03, 0.22);
    this.windGain.gain.setTargetAtTime(windT, t, 0.25);
    this.windFilter.frequency.setTargetAtTime(320 + s.speed * 22 + (s.gliding ? 240 : 0), t, 0.25);
    // waterfall: louder when near the fall
    const fallT = clamp(1 - s.distFall / 85, 0, 1);
    this.fallGain.gain.setTargetAtTime(fallT * fallT * 0.34, t, 0.2);
    this.fallFilter.frequency.setTargetAtTime(620 + fallT * 380, t, 0.2);
    // glider rush
    const glideT = s.gliding ? clamp(0.10 + (s.speed - 8) * 0.012, 0.08, 0.28) : 0;
    this.glideGain.gain.setTargetAtTime(glideT, t, 0.12);
    this.glideFilter.frequency.setTargetAtTime(1100 + s.speed * 46, t, 0.15);
    // night drone
    this.droneGain.gain.setTargetAtTime(0.035 + s.night * 0.045, t, 0.6);

    // peak metering
    this.analyser.getFloatTimeDomainData(this._peakBuf);
    let pk = 0;
    for (let i = 0; i < this._peakBuf.length; i++) { const v = Math.abs(this._peakBuf[i]); if (v > pk) pk = v; }
    this.peak = pk;
    if (pk > this.peakEver) this.peakEver = pk;
  }

  // ── foley & events ──
  step(kind = 'grass', vol = 1) {
    if (kind === 'water') { this.noise(0.12, 'bandpass', 1300, 700, 0.8, 0.11 * vol, 0.01); this.noise(0.07, 'highpass', 2400, 2400, 0.5, 0.05 * vol, 0.005); }
    else this.noise(0.075, 'bandpass', 520 + Math.random() * 260, 340, 0.9, 0.085 * vol, 0.006);
  }
  jump() { this.tone('sine', 230, 380, 0.13, 0.08, 0.01); this.noise(0.09, 'highpass', 1500, 900, 0.5, 0.04, 0.005); }
  land(glider) {
    if (glider) {
      this.tone('sine', 130, 42, 0.4, 0.42, 0.004); this.noise(0.3, 'lowpass', 900, 200, 0.6, 0.3, 0.004);
      this.noise(0.18, 'bandpass', 1800, 600, 0.8, 0.12, 0.003, 0.02);
      this.tone('triangle', 520, 300, 0.25, 0.05, 0.01, 0.01); // wing snap
    } else {
      this.tone('sine', 110, 50, 0.16, 0.2, 0.004); this.noise(0.1, 'lowpass', 600, 200, 0.6, 0.1, 0.004);
    }
  }
  roll() { this.noise(0.3, 'bandpass', 300, 720, 0.7, 0.1, 0.03); this.noise(0.18, 'lowpass', 260, 120, 0.5, 0.12, 0.02); }
  swing(idx) {
    if (idx === 2) { this.noise(0.26, 'bandpass', 300, 1500, 1.1, 0.16, 0.03); this.tone('sawtooth', 180, 90, 0.2, 0.03, 0.02); }
    else { this.noise(0.19, 'bandpass', idx === 0 ? 480 : 1500, idx === 0 ? 2300 : 520, 1.3, 0.14, 0.02); }
    this.tone('triangle', 2100, 1500, 0.07, 0.022, 0.004); // steel shing
  }
  hit(heavy = false) {
    const k = heavy ? 1.25 : 1.0;
    this.tone('sine', 150, 46, 0.24 * k, 0.46 * k, 0.003);
    this.tone('triangle', 240, 120, 0.13, 0.16, 0.003);
    this.noise(0.075, 'bandpass', 1900, 1200, 1.2, 0.3 * k, 0.002);
    this.noise(0.16, 'lowpass', 700, 180, 0.7, 0.22 * k, 0.003);
    this.tone('triangle', 860, 620, 0.11, 0.07, 0.002); // stone ring
    if (heavy) this.noise(0.3, 'bandpass', 2600, 900, 1.0, 0.12, 0.004, 0.02);
  }
  hurt() { this.tone('square', 190, 82, 0.22, 0.11, 0.004); this.noise(0.2, 'bandpass', 700, 240, 0.8, 0.2, 0.004); }
  gliderOpen() { this.noise(0.28, 'bandpass', 500, 1400, 0.8, 0.17, 0.02); this.tone('sine', 320, 520, 0.2, 0.04, 0.02); this.noise(0.12, 'highpass', 2600, 1800, 0.5, 0.06, 0.005, 0.01); }
  slam(warden, vol = 1) {
    this.tone('sine', warden ? 88 : 110, 30, warden ? 0.6 : 0.4, 0.56 * vol, 0.004);
    this.noise(warden ? 0.55 : 0.35, 'lowpass', 900, 140, 0.6, 0.42 * vol, 0.004);
    this.noise(0.12, 'bandpass', 2400, 900, 1.0, 0.1 * vol, 0.002);
  }
  golemWake(vol = 1) { this.tone('sawtooth', 62, 84, 0.6, 0.1 * vol, 0.08); this.noise(0.55, 'bandpass', 170, 320, 1.4, 0.16 * vol, 0.12); }
  golemWindup(warden) { this.noise(warden ? 0.66 : 0.52, 'bandpass', 110, 300, 1.6, 0.16, 0.2); this.tone('sawtooth', 70, 110, warden ? 0.66 : 0.52, 0.06, 0.22); }
  golemBreak(warden) {
    this.noise(warden ? 0.8 : 0.5, 'lowpass', 1100, 160, 0.6, 0.42, 0.004);
    this.tone('sine', 160, 38, warden ? 0.7 : 0.45, 0.4, 0.004);
    for (let i = 0; i < 4; i++) this.noise(0.09, 'bandpass', 900 + Math.random() * 1600, 500, 1.4, 0.14, 0.002, 0.08 + i * 0.07);
  }
  roar() {
    this.tone('sawtooth', 74, 46, 1.3, 0.2, 0.08);
    this.tone('sawtooth', 111, 70, 1.2, 0.1, 0.1);
    this.noise(1.2, 'bandpass', 190, 420, 1.1, 0.24, 0.1);
    this.noise(0.5, 'lowpass', 500, 120, 0.6, 0.2, 0.05);
  }
  lanternLit(i = 0) {
    const base = [392.0, 440.0, 523.25][i % 3];
    this.tone('triangle', base, base, 0.8, 0.12, 0.02, 0);
    this.tone('triangle', base * 1.5, base * 1.5, 0.9, 0.09, 0.02, 0.07);
    this.tone('sine', base * 2, base * 2, 1.0, 0.07, 0.02, 0.14);
    this.noise(0.5, 'bandpass', 500, 1500, 0.8, 0.1, 0.1);
  }
  chime() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => { this.tone('triangle', f, f, 0.7, 0.1, 0.01, i * 0.08); this.tone('sine', f * 2, f * 2, 0.5, 0.04, 0.01, i * 0.08); });
  }
  ringPass(i = 0) {
    const base = [659.25, 783.99, 987.77][i % 3];
    this.tone('sine', base, base * 1.5, 0.5, 0.12, 0.015);
    this.tone('triangle', base * 0.75, base * 1.125, 0.6, 0.08, 0.02, 0.02);
    this.noise(0.45, 'bandpass', 900, 2600, 0.8, 0.14, 0.05);
  }
  fanfare() {
    const seq = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568.0];
    seq.forEach((f, i) => { this.tone('triangle', f, f, 0.9, 0.11, 0.012, i * 0.11); this.tone('sine', f, f, 1.2, 0.07, 0.03, i * 0.11); });
    [261.63, 329.63, 392.0, 523.25].forEach((f, i) => this.tone('sine', f, f, 2.6, 0.07, 0.35, 0.6 + i * 0.02));
    this.noise(1.6, 'bandpass', 2500, 6000, 0.6, 0.04, 0.5, 0.62);
  }
  uiClick() { this.tone('triangle', 880, 660, 0.07, 0.06, 0.004); }
  death() { this.tone('sine', 220, 55, 1.2, 0.2, 0.02); this.noise(1.0, 'lowpass', 500, 90, 0.6, 0.18, 0.05); }
}
