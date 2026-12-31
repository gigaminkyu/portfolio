// TALISMAN: ASHES OF JOSEON — procedural Web Audio (rain / wind / night drone ambience, sword, talisman, bell, moktak, boss)
// Master -> DynamicsCompressor -> Analyser -> destination. All gains stay under the compressor ceiling (no clipping).
import { clamp } from './util.js';

export class AudioSys {
  constructor() {
    this.ctx = null; this.ready = false; this.muted = false;
    this.peak = 0; this.peakEver = 0; this.played = 0;
    this.analyser = null; this.buf = null;
    this.masterLevel = 0.8;
    this.duckT = 0;
  }

  init() {
    if (this.ready) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const ctx = this.ctx;
      this.master = ctx.createGain(); this.master.gain.value = this.masterLevel;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.knee.value = 10; this.comp.ratio.value = 14;
      this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
      this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 1024;
      this.master.connect(this.comp); this.comp.connect(this.analyser); this.analyser.connect(ctx.destination);
      this._peakBuf = new Float32Array(this.analyser.fftSize);

      const len = ctx.sampleRate * 2;
      this.buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // ambience bus (ducked under heavy impacts)
      this.amb = ctx.createGain(); this.amb.gain.value = 1.0; this.amb.connect(this.master);

      // rain: hiss layer + patter layer
      const mkLoop = (type, f0, q, gain) => {
        const s = ctx.createBufferSource(); s.buffer = this.buf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = f0; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = gain;
        s.connect(f); f.connect(g); g.connect(this.amb); s.start();
        return { g, f };
      };
      this.rainHi = mkLoop('highpass', 1800, 0.4, 0.085);
      this.rainMid = mkLoop('bandpass', 3800, 0.5, 0.055);
      this.wind = mkLoop('bandpass', 240, 0.6, 0.065);
      this.rumble = mkLoop('lowpass', 110, 0.7, 0.05);

      // night drone (detuned low sines)
      this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0.05;
      for (const [f, g] of [[55, 0.5], [82.4, 0.32], [110.2, 0.2], [164.8, 0.08]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const og = ctx.createGain(); og.gain.value = g;
        o.connect(og); og.connect(this.droneGain); o.start();
      }
      this.droneGain.connect(this.amb);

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

  duck(amount = 0.45, time = 0.35) { this.duckT = Math.max(this.duckT, time); this.duckLevel = amount; }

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
    const src = ctx.createBufferSource(); src.buffer = this.buf; src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q;
    filt.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = this._envGain(t0, peak, attack, dur, dest || this.master);
    src.connect(filt); filt.connect(g);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
    this.played++;
  }

  update(dt, s = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (this.duckT > 0) this.duckT -= dt;
    const ambT = this.duckT > 0 ? (this.duckLevel ?? 0.45) : 1;
    this.amb.gain.setTargetAtTime(ambT, t, 0.06);
    // rain intensity rises during the boss wave, wind breathes slowly
    const boss = s.boss ? 1 : 0;
    this.rainHi.g.gain.setTargetAtTime(0.07 + boss * 0.035, t, 0.4);
    this.rainMid.g.gain.setTargetAtTime(0.05 + boss * 0.02, t, 0.4);
    const wt = 0.05 + 0.03 * Math.sin(t * 0.27) + 0.015 * Math.sin(t * 0.61);
    this.wind.g.gain.setTargetAtTime(wt, t, 0.8);
    this.wind.f.frequency.setTargetAtTime(220 + 70 * Math.sin(t * 0.19), t, 0.8);
    this.droneGain.gain.setTargetAtTime(0.04 + boss * 0.03, t, 0.6);
    this.analyser.getFloatTimeDomainData(this._peakBuf);
    let pk = 0;
    for (let i = 0; i < this._peakBuf.length; i++) { const v = Math.abs(this._peakBuf[i]); if (v > pk) pk = v; }
    this.peak = pk;
    if (pk > this.peakEver) this.peakEver = pk;
  }

  // ── combat foley ──
  swing(idx = 0) {
    if (idx >= 2) {
      this.noise(0.24, 'bandpass', 520, 1700, 1.1, 0.26, 0.02);
      this.tone('sine', 120, 52, 0.2, 0.1, 0.01);
    } else {
      this.noise(0.15, 'bandpass', 900 + idx * 240, 2300, 1.2, 0.2, 0.012);
      this.tone('sine', 190, 88, 0.1, 0.05, 0.006);
    }
  }
  hit(heavy = false) {
    if (heavy) {
      this.tone('square', 150, 42, 0.2, 0.26, 0.003);
      this.noise(0.16, 'bandpass', 2300, 260, 0.8, 0.32, 0.003);
      this.tone('triangle', 980, 320, 0.12, 0.11, 0.002);
    } else {
      this.tone('square', 170, 62, 0.12, 0.17, 0.003);
      this.noise(0.11, 'bandpass', 2600, 420, 0.9, 0.24, 0.003);
      this.tone('triangle', 1300, 620, 0.07, 0.07, 0.002);
    }
  }
  talismanThrow() {
    this.noise(0.16, 'highpass', 2600, 1200, 0.6, 0.1, 0.01);
    this.tone('triangle', 680, 880, 0.12, 0.06, 0.01);
  }
  talismanFuse() {
    this.noise(0.42, 'bandpass', 1500, 4200, 1.2, 0.085, 0.3);
    this.tone('sawtooth', 1100, 2100, 0.32, 0.028, 0.28);
  }
  talismanBoom() {
    this.duck(0.5, 0.3);
    this.tone('sine', 125, 32, 0.62, 0.46, 0.004);
    this.noise(0.55, 'lowpass', 2600, 110, 0.5, 0.4, 0.005);
    this.noise(0.24, 'highpass', 3600, 1500, 0.6, 0.17, 0.004);
    this.tone('triangle', 760, 220, 0.2, 0.07, 0.004);
  }
  draw() {
    // reverse inhale -> steel leaving the lacquered scabbard
    this.noise(0.14, 'bandpass', 380, 3600, 1.6, 0.16, 0.09);
    this.tone('sawtooth', 2400, 5400, 0.18, 0.12, 0.1);
    this.tone('sine', 3800, 2900, 0.46, 0.075, 0.1);
    this.noise(0.3, 'highpass', 4200, 1700, 0.7, 0.22, 0.1);
    this.tone('sine', 95, 40, 0.38, 0.26, 0.1);
    this.duck(0.55, 0.35);
  }
  drawHit() {
    this.noise(0.3, 'bandpass', 3600, 560, 0.8, 0.32, 0.004);
    this.tone('sine', 170, 38, 0.34, 0.34, 0.003);
    this.tone('triangle', 1520, 880, 0.26, 0.1, 0.003);
  }
  dash() {
    this.noise(0.22, 'bandpass', 680, 2100, 0.9, 0.17, 0.02);
    this.tone('sine', 300, 150, 0.16, 0.05, 0.01);
  }
  // ── v4.4 #4 perfect timing: parry attempt / normal parry / PERFECT (high bell + low thump) ──
  parrySwing() {
    this.parryAttemptCount = (this.parryAttemptCount || 0) + 1;
    this.noise(0.12, 'bandpass', 1400, 600, 1.3, 0.12, 0.01);
    this.tone('triangle', 520, 780, 0.1, 0.05, 0.01);
  }
  parry() {
    this.parryCount = (this.parryCount || 0) + 1;
    this.noise(0.1, 'bandpass', 2100, 700, 1.1, 0.24, 0.002);
    this.tone('triangle', 880, 1320, 0.14, 0.1, 0.003);
    this.tone('sine', 180, 70, 0.16, 0.2, 0.003);
  }
  /** v4.4 PERFECT: a high bell slice (1568/2093 Hz) layered over a low chest thump (104→44 Hz) + steel snap. */
  perfect() {
    this.perfectCount = (this.perfectCount || 0) + 1;
    this.lastPerfect = { hi: 1568, mid: 2093, lo: 104, at: this.ctx ? +this.ctx.currentTime.toFixed(3) : 0 };
    this.duck(0.35, 0.22);
    // high
    this.tone('triangle', 1568, 1568, 0.26, 0.17, 0.002);
    this.tone('sine', 2093, 2637, 0.3, 0.11, 0.002, 0.012);
    this.noise(0.05, 'highpass', 4200, 2600, 0.8, 0.2, 0.002);
    // low
    this.tone('sine', 104, 42, 0.3, 0.4, 0.002);
    this.noise(0.14, 'lowpass', 900, 130, 0.7, 0.26, 0.003);
  }
  /** v4.4 #8 MEND: a warm rising triad as SPIRIT is spent on vitality instead of a skill. */
  mend() {
    this.mendCount = (this.mendCount || 0) + 1;
    this.tone('sine', 392, 523, 0.4, 0.1, 0.04);
    this.tone('triangle', 784, 1046, 0.34, 0.06, 0.06);
    this.noise(0.3, 'bandpass', 520, 1400, 0.8, 0.07, 0.08);
  }
  hurt() {
    this.tone('square', 200, 80, 0.24, 0.12, 0.004);
    this.noise(0.22, 'bandpass', 720, 240, 0.8, 0.22, 0.004);
  }
  kill() {
    this.tone('sine', 640, 180, 0.42, 0.1, 0.01);
    this.noise(0.4, 'bandpass', 2500, 600, 1.3, 0.12, 0.02);
    this.tone('triangle', 1250, 820, 0.2, 0.05, 0.006);
  }
  ghoulGrowl() {
    this.tone('sawtooth', 74, 52, 0.5, 0.1, 0.08);
    this.noise(0.46, 'bandpass', 230, 140, 1.4, 0.11, 0.08);
  }
  wraithWhisper() {
    this.noise(0.55, 'bandpass', 1500, 680, 2.2, 0.075, 0.12);
    this.tone('sine', 540, 370, 0.5, 0.035, 0.1);
  }
  spawnMist() { this.noise(0.55, 'bandpass', 420, 1400, 0.8, 0.14, 0.12); }
  fireCast() {
    this.noise(0.32, 'bandpass', 900, 320, 0.9, 0.2, 0.01);
    this.tone('sawtooth', 210, 105, 0.3, 0.1, 0.01);
  }
  fireballHit() {
    this.noise(0.24, 'bandpass', 1300, 340, 0.8, 0.2, 0.004);
    this.tone('sine', 190, 70, 0.22, 0.14, 0.004);
  }
  bossRoar() {
    this.duck(0.4, 0.9);
    this.tone('sawtooth', 64, 36, 1.3, 0.28, 0.08);
    this.tone('sawtooth', 96, 47, 1.1, 0.15, 0.1);
    this.noise(1.15, 'bandpass', 280, 110, 1.4, 0.26, 0.1);
    this.tone('sine', 44, 30, 1.0, 0.3, 0.08);
  }
  bossSlam() {
    this.duck(0.4, 0.4);
    this.tone('sine', 88, 28, 0.75, 0.54, 0.004);
    this.noise(0.5, 'lowpass', 1900, 90, 0.5, 0.42, 0.004);
    this.noise(0.3, 'bandpass', 620, 150, 0.7, 0.2, 0.004);
  }
  bossCharge() {
    this.noise(0.62, 'bandpass', 280, 1300, 0.9, 0.24, 0.06);
    this.tone('sawtooth', 105, 180, 0.55, 0.1, 0.06);
  }
  bell() {
    this.tone('sine', 220, 220, 2.2, 0.17, 0.006);
    this.tone('sine', 330.5, 330.5, 1.8, 0.11, 0.006);
    this.tone('sine', 441, 441, 1.4, 0.07, 0.006);
    this.tone('sine', 587, 587, 0.9, 0.04, 0.006);
  }
  moktak() {
    this.tone('triangle', 460, 330, 0.09, 0.18, 0.003);
    this.noise(0.05, 'bandpass', 1300, 900, 1.0, 0.1, 0.002);
  }
  waveClear() {
    this.tone('sine', 196, 196, 1.6, 0.16, 0.01);
    this.tone('sine', 293.7, 293.7, 1.4, 0.11, 0.01, 0.08);
    this.tone('sine', 392, 392, 1.2, 0.09, 0.01, 0.16);
    this.tone('sine', 587.3, 587.3, 1.0, 0.06, 0.01, 0.24);
  }
  cardPick() {
    this.tone('triangle', 660, 660, 0.16, 0.09, 0.006);
    this.tone('triangle', 990, 990, 0.24, 0.08, 0.006, 0.07);
    this.tone('sine', 1320, 1320, 0.3, 0.05, 0.006, 0.14);
  }
  pickup(rarity = 'common') {
    if (rarity === 'epic') {
      this.tone('triangle', 784, 784, 0.2, 0.1, 0.005); this.tone('triangle', 1175, 1175, 0.3, 0.1, 0.005, 0.08); this.tone('sine', 1568, 1568, 0.45, 0.08, 0.005, 0.16);
    } else if (rarity === 'rare') {
      this.tone('triangle', 587, 587, 0.16, 0.085, 0.005); this.tone('triangle', 880, 880, 0.26, 0.08, 0.005, 0.07);
    } else {
      this.tone('triangle', 523, 523, 0.1, 0.06, 0.004); this.tone('sine', 784, 784, 0.14, 0.045, 0.004, 0.04);
    }
  }
  ember() { this.tone('sine', 1320 + Math.random() * 200, 1760, 0.08, 0.03, 0.003); }
  victory() {
    this.duck(0.4, 1.6);
    this.tone('sine', 110, 110, 3.2, 0.26, 0.01);
    this.tone('sine', 165, 165, 2.8, 0.16, 0.01);
    this.tone('sine', 220, 220, 2.4, 0.11, 0.01);
    this.tone('sine', 330, 330, 2.0, 0.08, 0.01, 0.1);
    this.tone('triangle', 660, 660, 1.6, 0.05, 0.01, 0.3);
  }
  death() {
    this.tone('sine', 220, 50, 1.4, 0.22, 0.02);
    this.noise(1.1, 'lowpass', 520, 80, 0.6, 0.18, 0.05);
  }
  uiClick() { this.tone('triangle', 880, 660, 0.07, 0.06, 0.004); }
}
