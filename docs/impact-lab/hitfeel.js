/*!
 * hitfeel.js — Hit-Feel Juice Kit v1.2.0
 * MIT License · zero dependencies · ES module
 *
 * Five layers of 2D hit feel in one small module:
 *   1. hitstop  — freeze frames scaled by hit weight (+ slow-mo, invert frames, super-freeze)
 *   2. shake    — directional spring-damped camera shake + zoom punch
 *   3. flash    — entity flash timer, screen tint, sparks, debris, starburst, afterimages, knockback
 *   4. squash   — spring squash & stretch bodies for attacker and target
 *   5. sfx      — procedural Web Audio hits (thump / body / crack / ring / sub / sweep / whoosh)
 *
 * v1.2.0 adds the special-move layer: three skill weights (blitz / upper / burst),
 * superFreeze() + afterimage() primitives for cut-ins and dash trails, a meterFull()
 * chime cue, and four new synthesised events (blitz, upper, burst, meterFull).
 *
 * Quick start:
 *   import { HitFeel, SquashBody } from './hitfeel.js';
 *   const hf = new HitFeel({ preset: 'arcade' });
 *   const target = new SquashBody();
 *   // on first pointerdown/keydown: hf.unlock();
 *   // every frame:
 *   const dt = hf.update(rawDt);            // 0 while hitstop is active
 *   target.update(dt);
 *   // on a hit:
 *   hf.triggerHit({ weight: 'heavy', x: 830, y: 330, dir: 1, combo: 4, target });
 *   // draw:
 *   const cam = hf.camera;                  // { x, y, zoom, rot, pivotX, pivotY }
 *   ctx.save(); ctx.translate(cam.x, cam.y); ... zoom/rotate around pivot ...;
 *   drawWorld(); hf.draw(ctx); ctx.restore();
 *   const flash = hf.flash;                 // 0..1, lerp your entity toward white with this
 *   const tint = hf.screenFlash;            // 0..1, optional full-screen accent tint
 *   const invert = hf.invert;               // 0 or 1, draw a white rect in 'difference' mode
 */

export const VERSION = '1.2.0';
export const LAYERS = ['hitstop', 'shake', 'flash', 'squash', 'sfx'];
/** Hit weights shipped in BASE_WEIGHTS (v1.2.0 adds the three skill weights). */
export const WEIGHTS = ['light', 'heavy', 'slam', 'parry', 'ko', 'hurt', 'blitz', 'upper', 'burst'];
/** Sound events synthesised outside the per-weight layer table (see SoundKit.playEvent). */
export const SFX_EVENTS = ['blitz', 'upper', 'burst', 'burstCharge', 'meterFull'];

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

/* ------------------------------------------------------------------ *
 *  Weight table — every number the kit uses, per hit weight.
 *  px units are "world units" (the demo uses a 1280×720 world).
 * ------------------------------------------------------------------ */

export const BASE_WEIGHTS = {
  light: {
    hitstop: 55, slowmo: 0, slowmoScale: 0.25, invert: 0,
    screenFlash: 0.08, flash: 0.07,
    shakeAmp: 5, shakeFreq: 52, shakeZeta: 0.3, shakeRot: 0.0015,
    zoomPunch: 0.010, zoomFreq: 55, zoomZeta: 0.5,
    sparks: 7, sparkSpeed: 760, sparkSpread: 0.5, sparkLife: 0.24,
    debris: 0, debrisSpeed: 700,
    burst: 30, burstDur: 80,
    knockback: 210,
    squashTarget: 0.22, squashAttacker: 0.10,
    pitch: 1.14, comboStep: 0.22, variation: 0.05,
    sfx: {
      thump: [175, 74, 0.085, 0.26, 2.2], body: [660, 1.3, 0.055, 0.16], crack: [4200, 0.028, 0.24],
      ring: null, sub: null, sweep: null, whoosh: [480, 1600, 0.065, 0.05],
    },
  },
  heavy: {
    hitstop: 110, slowmo: 0, slowmoScale: 0.25, invert: 0,
    screenFlash: 0.16, flash: 0.10,
    shakeAmp: 11, shakeFreq: 42, shakeZeta: 0.26, shakeRot: 0.004,
    zoomPunch: 0.030, zoomFreq: 46, zoomZeta: 0.46,
    sparks: 13, sparkSpeed: 1050, sparkSpread: 0.62, sparkLife: 0.34,
    debris: 6, debrisSpeed: 780,
    burst: 66, burstDur: 110,
    knockback: 400,
    squashTarget: 0.34, squashAttacker: 0.16,
    pitch: 0.92, comboStep: 0.2, variation: 0.04,
    sfx: {
      thump: [140, 46, 0.21, 0.39, 3.2], body: [450, 0.9, 0.13, 0.26], crack: [2800, 0.045, 0.33],
      ring: [560, 0.30, 0.055], sub: null, sweep: null, whoosh: [270, 950, 0.12, 0.08],
    },
  },
  slam: {
    hitstop: 165, slowmo: 0, slowmoScale: 0.25, invert: 0,
    screenFlash: 0.26, flash: 0.12,
    shakeAmp: 18, shakeFreq: 36, shakeZeta: 0.3, shakeRot: 0.007,
    zoomPunch: 0.05, zoomFreq: 40, zoomZeta: 0.5,
    sparks: 18, sparkSpeed: 1300, sparkSpread: 0.85, sparkLife: 0.42,
    debris: 18, debrisSpeed: 900,
    burst: 108, burstDur: 150,
    knockback: 560,
    squashTarget: 0.42, squashAttacker: 0.22,
    pitch: 0.78, comboStep: 0.18, variation: 0.04,
    sfx: {
      thump: [124, 42, 0.30, 0.40, 3.4], body: [300, 0.85, 0.20, 0.37], crack: [1900, 0.055, 0.43],
      ring: [360, 0.45, 0.078], sub: [76, 34, 0.48, 0.175], sweep: null, whoosh: [190, 560, 0.2, 0.11],
    },
  },
  parry: {
    hitstop: 210, slowmo: 520, slowmoScale: 0.2, invert: 90,
    screenFlash: 0.42, flash: 0.14,
    shakeAmp: 10, shakeFreq: 60, shakeZeta: 0.2, shakeRot: 0.005,
    zoomPunch: 0.04, zoomFreq: 52, zoomZeta: 0.4,
    sparks: 18, sparkSpeed: 1250, sparkSpread: 1.5, sparkLife: 0.38,
    debris: 0, debrisSpeed: 700,
    burst: 124, burstDur: 140,
    knockback: 300,
    squashTarget: 0.3, squashAttacker: 0.18,
    pitch: 1.55, comboStep: 0.24, variation: 0.03,
    sfx: {
      thump: [230, 120, 0.07, 0.38, 1.8], body: [900, 1.2, 0.07, 0.33], crack: [3400, 0.028, 0.55],
      ring: [1000, 0.5, 0.27], sub: null, sweep: [900, 3000, 0.16, 0.20], whoosh: null,
    },
  },
  ko: {
    hitstop: 280, slowmo: 900, slowmoScale: 0.12, invert: 110,
    screenFlash: 0.6, flash: 0.2,
    shakeAmp: 24, shakeFreq: 30, shakeZeta: 0.24, shakeRot: 0.009,
    zoomPunch: 0.07, zoomFreq: 34, zoomZeta: 0.5,
    sparks: 28, sparkSpeed: 1500, sparkSpread: 3.2, sparkLife: 0.7,
    debris: 28, debrisSpeed: 1050,
    burst: 170, burstDur: 200,
    knockback: 760,
    squashTarget: 0.5, squashAttacker: 0.25,
    pitch: 0.7, comboStep: 0.2, variation: 0.03,
    sfx: {
      thump: [140, 34, 0.46, 0.40, 3.6], body: [320, 0.8, 0.28, 0.32], crack: [2300, 0.06, 0.43],
      ring: [400, 0.85, 0.099], sub: [88, 30, 0.8, 0.25], sweep: [320, 2200, 0.5, 0.115], whoosh: null,
    },
  },
  hurt: {
    hitstop: 75, slowmo: 0, slowmoScale: 0.25, invert: 0,
    screenFlash: 0.26, flash: 0.1,
    shakeAmp: 9, shakeFreq: 44, shakeZeta: 0.3, shakeRot: 0.004,
    zoomPunch: 0.018, zoomFreq: 44, zoomZeta: 0.5,
    sparks: 5, sparkSpeed: 620, sparkSpread: 0.6, sparkLife: 0.2,
    debris: 0, debrisSpeed: 700,
    burst: 26, burstDur: 80,
    knockback: 260,
    squashTarget: 0.2, squashAttacker: 0.18,
    pitch: 0.8, comboStep: 0, variation: 0.05,
    sfx: {
      thump: [130, 52, 0.16, 0.35, 2.8], body: [380, 0.9, 0.1, 0.19], crack: [2200, 0.04, 0.235],
      ring: null, sub: null, sweep: null, whoosh: null,
    },
  },

  /* ---- v1.2.0 skill weights ------------------------------------------------
   * These carry the signature moves. Their `sfx.event` dispatches to a dedicated
   * synthesised voice (SoundKit.playEvent); `sfx.whoosh` is the swing/dash air. */
  blitz: {
    hitstop: 34, slowmo: 0, slowmoScale: 0.25, invert: 0,
    screenFlash: 0.06, flash: 0.06,
    shakeAmp: 4, shakeFreq: 64, shakeZeta: 0.3, shakeRot: 0.002,
    zoomPunch: 0.008, zoomFreq: 62, zoomZeta: 0.5,
    sparks: 5, sparkSpeed: 820, sparkSpread: 0.42, sparkLife: 0.2,
    debris: 0, debrisSpeed: 700,
    burst: 34, burstDur: 80,
    knockback: 110,
    squashTarget: 0.16, squashAttacker: 0.08,
    pitch: 1.16, comboStep: 0.16, variation: 0.05,
    sfx: { event: 'blitz', whoosh: [560, 2100, 0.07, 0.07] },
  },
  upper: {
    hitstop: 150, slowmo: 200, slowmoScale: 0.32, invert: 0,
    screenFlash: 0.24, flash: 0.12,
    shakeAmp: 15, shakeFreq: 38, shakeZeta: 0.28, shakeRot: 0.005,
    zoomPunch: 0.046, zoomFreq: 34, zoomZeta: 0.5,
    sparks: 20, sparkSpeed: 1400, sparkSpread: 0.5, sparkLife: 0.5,
    debris: 8, debrisSpeed: 900,
    burst: 112, burstDur: 190,
    knockback: 180,
    squashTarget: 0.38, squashAttacker: 0.2,
    pitch: 1.0, comboStep: 0.2, variation: 0.03,
    sfx: { event: 'upper', whoosh: [210, 820, 0.16, 0.08] },
  },
  burst: {
    hitstop: 185, slowmo: 560, slowmoScale: 0.2, invert: 80,
    screenFlash: 0.56, flash: 0.16,
    shakeAmp: 28, shakeFreq: 26, shakeZeta: 0.24, shakeRot: 0.011,
    zoomPunch: 0.082, zoomFreq: 28, zoomZeta: 0.5,
    sparks: 34, sparkSpeed: 1700, sparkSpread: 1.6, sparkLife: 0.76,
    debris: 26, debrisSpeed: 1150,
    burst: 320, burstDur: 420,
    knockback: 1200,
    squashTarget: 0.5, squashAttacker: 0.25,
    pitch: 1.0, comboStep: 0.2, variation: 0.02,
    sfx: { event: 'burst', whoosh: null },
  },
};

/* ------------------------------------------------------------------ *
 *  Presets — multiplier patches over BASE_WEIGHTS.
 * ------------------------------------------------------------------ */

export const PRESETS = {
  arcade: { label: 'Arcade', mult: {} },
  'heavy-melee': {
    label: 'Heavy Melee',
    mult: {
      hitstop: 1.45, slowmo: 1.2, flash: 1.15, screenFlash: 1.2,
      shakeAmp: 1.35, shakeFreq: 0.9, shakeZeta: 1.1, shakeRot: 1.25,
      zoomPunch: 1.3, zoomFreq: 0.9,
      sparks: 1.25, sparkSpeed: 1.05, sparkLife: 1.15,
      debris: 1.5, burst: 1.2,
      knockback: 1.35, squashTarget: 1.2, squashAttacker: 1.15,
      pitch: 0.86, variation: 1.1,
    },
    perWeight: {
      parry: { hitstop: 1.05, shakeAmp: 0.9 },
      light: { hitstop: 1.1 },
    },
  },
  'crisp-parry': {
    label: 'Crisp Parry',
    mult: {
      hitstop: 0.72, invert: 1.3, flash: 0.8, screenFlash: 0.9,
      shakeAmp: 0.75, shakeFreq: 1.25, shakeZeta: 0.9,
      zoomPunch: 1.2, zoomFreq: 1.25,
      sparks: 1.1, sparkSpeed: 1.15, sparkLife: 0.85,
      debris: 0.5, burst: 1.05,
      knockback: 0.85, squashTarget: 0.9, squashAttacker: 1.0,
      pitch: 1.22, comboStep: 1.15, variation: 0.75,
    },
    perWeight: {
      parry: { hitstop: 1.15, slowmo: 1.25, invert: 1.2, zoomPunch: 1.15 },
      ko: { hitstop: 0.9 },
    },
  },
};

function buildWeights(presetName) {
  const preset = PRESETS[presetName] || PRESETS.arcade;
  const out = {};
  for (const [name, base] of Object.entries(BASE_WEIGHTS)) {
    const w = { ...base, sfx: { ...base.sfx } };
    // skill weights carry a sound *event* (sfx.event) instead of a layer table; their
    // pitch goes through the same preset / combo formula as the other weights.
    for (const [k, m] of Object.entries(preset.mult || {})) {
      if (typeof w[k] === 'number') w[k] *= m;
    }
    const ex = preset.perWeight && preset.perWeight[name];
    if (ex) for (const [k, m] of Object.entries(ex)) if (typeof w[k] === 'number') w[k] *= m;
    out[name] = w;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 *  Spring — damped harmonic oscillator, sub-stepped so it is stable
 *  at whatever dt the game loop hands us.
 * ------------------------------------------------------------------ */

export class Spring {
  constructor(freq = 40, zeta = 0.3, x = 0) {
    this.freq = freq;
    this.zeta = zeta;
    this.x = x;
    this.v = 0;
  }
  /** Add velocity (in x-units per second). */
  kick(dv) { this.v += dv; }
  update(dt) {
    if (dt <= 0) return;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const w = this.freq;
    const c = 2 * this.zeta * this.freq;
    for (let i = 0; i < steps; i++) {
      const a = -w * w * this.x - c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x) < 1e-4 && Math.abs(this.v) < 1e-3) { this.x = 0; this.v = 0; }
  }
  reset(x = 0, v = 0) { this.x = x; this.v = v; }
}

/* ------------------------------------------------------------------ *
 *  SquashBody — two springs (x, y) around 1.0.
 *  scaleX = 1 + x, scaleY = 1 + y.  kick(peakX, peakY) drives it so
 *  the first swing peaks near (peakX, peakY), then overshoots back.
 * ------------------------------------------------------------------ */

export class SquashBody {
  constructor(freq = 28, zeta = 0.34) {
    this.freq = freq;
    this.zeta = zeta;
    this.sx = new Spring(freq, zeta);
    this.sy = new Spring(freq, zeta);
  }
  /** peakX / peakY are the target squash ratios (e.g. -0.3 = 30% compression). */
  kick(peakX, peakY) {
    const g = this.freq * 1.12;
    this.sx.kick(peakX * g);
    this.sy.kick(peakY * g);
  }
  update(dt) { this.sx.update(dt); this.sy.update(dt); }
  get scaleX() { return 1 + this.sx.x; }
  get scaleY() { return 1 + this.sy.x; }
  get valueX() { return this.sx.x; }
  get valueY() { return this.sy.x; }
  reset() { this.sx.reset(); this.sy.reset(); }
}

/* ------------------------------------------------------------------ *
 *  SoundKit — procedural Web Audio hits. No samples, no files.
 *  Layers: low thump (sine drop + soft saturation), mid body (band
 *  noise), transient crack (high-passed noise), inharmonic ring,
 *  sub drop, rising sweep, attack whoosh.
 * ------------------------------------------------------------------ */

class SoundKit {
  constructor({ muted = false, volume = 0.78 } = {}) {
    this.ctx = null;
    this.master = null;
    this.comp = null;
    this.noise = null;
    this.curves = new Map();
    this.muted = muted;
    this.volume = volume;
    this.unlocked = false;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { try { this.ctx = new AC(); } catch { return null; } }
    const c = this.ctx;
    this._buildBus(c, c.destination);

    const len = Math.floor(c.sampleRate * 2);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.unlocked = true;
    if (c.state === 'suspended') c.resume().catch(() => {});
    return c;
  }

  /**
   * Safety limiter curve: identity up to `knee`, then a tanh shoulder that can never
   * pass `ceiling` (full scale 1.0). v1.2.0 adds it after the compressor so stacked
   * skill hits (burst → wall → KO) can never reach full scale, with zero effect on
   * single hits whose peaks sit below the knee.
   */
  _clipCurve(knee = 0.82, ceiling = 0.87) {
    const n = 4096;
    const curve = new Float32Array(n);
    const span = ceiling - knee;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const ax = Math.abs(x);
      curve[i] = ax <= knee ? x : Math.sign(x) * (knee + span * Math.tanh((ax - knee) / span));
    }
    return curve;
  }

  /** Build the output bus: master gain → compressor → soft-clip limiter → destination. */
  _buildBus(c, destination) {
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -6;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.001;
    this.comp.release.value = 0.1;
    this.limiter = c.createWaveShaper();
    this.limiter.curve = this._clipCurve(0.82, 0.87);
    this.master.connect(this.comp);
    this.comp.connect(this.limiter);
    this.limiter.connect(destination);
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  setMuted(m) {
    this.muted = m;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.012);
    }
  }

  _curve(drive) {
    const key = drive.toFixed(2);
    if (this.curves.has(key)) return this.curves.get(key);
    const n = 1024;
    const curve = new Float32Array(n);
    const k = Math.tanh(drive);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(drive * x) / k;
    }
    this.curves.set(key, curve);
    return curve;
  }

  _noiseSource(t, dur) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(t, Math.random() * 1.6);
    src.stop(t + dur + 0.05);
    return src;
  }

  _thump([f0, f1, dur, gain, drive = 3], t, p) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(Math.max(20, f0 * p), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * p), t + dur * 0.85);
    const shaper = c.createWaveShaper();
    shaper.curve = this._curve(drive);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(shaper); shaper.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _body([freq, q, dur, gain], t, p) {
    const c = this.ctx;
    const src = this._noiseSource(t, dur);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = clamp(freq * p, 60, 16000);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  _crack([hp, dur, gain], t, p) {
    const c = this.ctx;
    const src = this._noiseSource(t, dur);
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = clamp(hp * p, 200, 18000);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  _ring([base, dur, gain], t, p) {
    const c = this.ctx;
    const ratios = [1, 1.483, 2.31, 3.62, 4.85];
    const amps = [1, 0.62, 0.44, 0.26, 0.16];
    for (let i = 0; i < ratios.length; i++) {
      const o = c.createOscillator();
      o.type = i % 2 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(clamp(base * ratios[i] * p, 60, 16000), t);
      const g = c.createGain();
      const d = dur * (1 - i * 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * amps[i], t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + d + 0.05);
    }
  }

  _sweep([f0, f1, dur, gain], t, p) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(Math.max(30, f0 * p), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * p), t + dur);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _whoosh([f0, f1, dur, gain], t, p) {
    const c = this.ctx;
    const src = this._noiseSource(t, dur);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(clamp(f0 * p, 60, 16000), t);
    f.frequency.exponentialRampToValueAtTime(clamp(f1 * p, 60, 16000), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  /** Two-note clean chime (sine partials) — used by the meterFull cue. */
  _chime(notes, dur, gain, t, p) {
    const c = this.ctx;
    for (const [freq, delay] of notes) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(clamp(freq * p, 40, 16000), t + delay);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(gain, t + delay + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
      o.connect(g); g.connect(this.master);
      o.start(t + delay); o.stop(t + delay + dur + 0.02);
    }
  }

  /**
   * v1.2.0 sound events — each is a fixed recipe of the same synth layers, so the
   * whole kit stays one procedural graph and can be rendered offline for measuring.
   * `pitch` scales every frequency (preset / combo colour).
   */
  _event(name, t, p) {
    switch (name) {
      case 'blitz':   // tight flurry tap: sharp crack + short mid 'shk' + low tick
        this._crack([5600, 0.018, 0.30], t, p);
        this._body([1500, 1.8, 0.038, 0.26], t, p);
        this._thump([260, 120, 0.055, 0.22, 1.8], t, p);
        this._sweep([760, 2100, 0.05, 0.06], t, p);
        return true;
      case 'upper':   // rising breaker: low thump + sub + up sweep + mid body + ring
        this._thump([220, 56, 0.24, 0.40, 3.0], t, p);
        this._thump([92, 44, 0.34, 0.16, 3.0], t, p);
        this._sweep([230, 1500, 0.22, 0.17], t, p);
        this._body([540, 0.85, 0.15, 0.25], t, p);
        this._crack([2500, 0.042, 0.30], t, p);
        this._ring([640, 0.36, 0.055], t, p);
        return true;
      case 'burst':   // finisher: stacked sub + long ring + big sweep + crack + accents
        this._thump([170, 34, 0.52, 0.36, 3.6], t, p);
        this._thump([96, 30, 0.72, 0.17, 3.2], t, p);
        this._body([300, 0.8, 0.30, 0.32], t, p);
        this._crack([2300, 0.06, 0.42], t, p);
        this._ring([420, 0.80, 0.08], t, p);
        this._sweep([300, 2400, 0.46, 0.115], t, p);
        this._ring([1100, 0.35, 0.05], t, p);
        return true;
      case 'burstCharge':   // pre-freeze suck-in (the 0.28 s cut-in): rising sweep + whoosh + sub
        this._sweep([60, 520, 0.27, 0.11], t, p);
        this._whoosh([300, 2600, 0.27, 0.07], t, p);
        this._thump([70, 46, 0.28, 0.12, 2.4], t, p);
        return true;
      case 'meterFull':   // subtle full-meter chime: clean fifth + tiny air tick
        this._chime([[1046.5, 0], [1568.0, 0.055]], 0.16, 0.075, t, p);
        this._crack([9000, 0.012, 0.05], t, p);
        return true;
      default:
        return false;
    }
  }

  /** Play one named event ('blitz' | 'upper' | 'burst' | 'burstCharge' | 'meterFull'). */
  playEvent(name, pitch = 1, t = null) {
    if (!this.ready) return false;
    const tt = t ?? this.ctx.currentTime + 0.002;
    try { return this._event(name, tt, pitch); } catch { return false; }
  }

  play(sfx, pitch, t = null) {
    if (!this.ready || !sfx) return false;
    const tt = t ?? this.ctx.currentTime + 0.002;
    try {
      if (sfx.event) this._event(sfx.event, tt, pitch);
      if (sfx.thump) this._thump(sfx.thump, tt, pitch);
      if (sfx.sub) this._thump(sfx.sub, tt, pitch);
      if (sfx.body) this._body(sfx.body, tt, pitch);
      if (sfx.crack) this._crack(sfx.crack, tt, pitch);
      if (sfx.ring) this._ring(sfx.ring, tt, pitch);
      if (sfx.sweep) this._sweep(sfx.sweep, tt, pitch);
    } catch { return false; }
    return true;
  }

  whoosh(sfx, pitch, t = null) {
    if (!this.ready || !sfx || !sfx.whoosh) return false;
    const tt = t ?? this.ctx.currentTime + 0.002;
    try { this._whoosh(sfx.whoosh, tt, pitch); } catch { return false; }
    return true;
  }

  beep(freq, dur = 0.05, { gain = 0.05, type = 'square', to = null, at = null } = {}) {
    if (!this.ready) return false;
    const c = this.ctx;
    const t = at ?? c.currentTime + 0.001;
    try {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    } catch { return false; }
    return true;
  }
}

/* ------------------------------------------------------------------ *
 *  HitFeel
 * ------------------------------------------------------------------ */

export class HitFeel {
  constructor(opts = {}) {
    this.preset = PRESETS[opts.preset] ? opts.preset : 'arcade';
    this.layers = { hitstop: true, shake: true, flash: true, squash: true, sfx: true };
    if (opts.layers) Object.assign(this.layers, opts.layers);
    this.palette = { accent: '#E23D1E', ink: '#17140F', paper: '#F4EDDF', hot: '#F2B233', ...(opts.palette || {}) };
    this.groundY = opts.groundY ?? null;
    this.rng = opts.rng || Math.random;
    this.motionScale = opts.motionScale ?? 1; // 0..1 global multiplier for shake + zoom only (reduced motion)

    this.weights = buildWeights(this.preset);
    this.audio = new SoundKit({ muted: !!opts.muted, volume: opts.volume ?? 0.78 });

    // camera springs
    this.shakeX = new Spring(46, 0.3);
    this.shakeY = new Spring(46, 0.3);
    this.shakeRotS = new Spring(40, 0.3);
    this.zoomS = new Spring(48, 0.5);
    this.zoomPivot = { x: 0, y: 0 };

    // timers
    this.hitstopT = 0;        // ms
    this.slowmoT = 0;         // s
    this.slowmoDur = 0;       // s
    this.slowmoScale = 1;
    this.pendingSlowmo = null;
    this.invertT = 0;         // ms
    this.flashT = 0;          // s
    this.flashDur = 0;        // s
    this.screenFlashPeak = 0;
    this.screenFlashT = 0;
    this.screenFlashDur = 1;
    this.screenFlashVal = 0;

    // fx pools
    this.sparks = [];
    this.debris = [];
    this.bursts = [];
    this.afterimages = [];    // v1.2.0 ghost trails (see afterimage / drawAfterimages)

    // v1.2.0 super-freeze (dramatic cut-in pause: skill finishers)
    this.superT = 0;          // ms remaining
    this.superDur = 0;        // ms total
    this.superKind = null;    // e.g. 'burst' — you decide how to draw it

    this.frozen = false;
    this.timeScale = 1;
    this.time = 0;
    this.stats = { hits: 0, lastHit: null, freezes: 0, afterimages: 0 }; 
  }

  /* ---------- setup ---------- */

  unlock() { return this.audio.unlock(); }
  setMuted(m) { this.audio.setMuted(m); }
  get muted() { return this.audio.muted; }

  setLayer(name, on) {
    if (name in this.layers) this.layers[name] = !!on;
    return this.layers;
  }

  setAllLayers(on) {
    for (const k of LAYERS) this.layers[k] = !!on;
    return this.layers;
  }

  setPreset(name) {
    if (!PRESETS[name]) return false;
    this.preset = name;
    this.weights = buildWeights(name);
    return true;
  }

  setMotionScale(v) { this.motionScale = clamp(v, 0, 1); }

  reset() {
    this.hitstopT = 0; this.slowmoT = 0; this.pendingSlowmo = null;
    this.invertT = 0; this.flashT = 0; this.flashDur = 0;
    this.screenFlashPeak = 0; this.screenFlashT = 0; this.screenFlashVal = 0;
    this.shakeX.reset(); this.shakeY.reset(); this.shakeRotS.reset(); this.zoomS.reset();
    this.sparks.length = 0; this.debris.length = 0; this.bursts.length = 0;
    this.afterimages.length = 0;
    this.superT = 0; this.superDur = 0; this.superKind = null;
    this.frozen = false; this.timeScale = 1;
  }

  /* ---------- low-level triggers ---------- */

  triggerHitstop(ms, { slowmo = 0, slowmoScale = 0.25, invert = 0 } = {}) {
    if (!this.layers.hitstop || ms <= 0) return false;
    this.hitstopT = Math.max(this.hitstopT, ms);
    if (slowmo > 0) this.pendingSlowmo = { ms: Math.max(slowmo, this.pendingSlowmo ? this.pendingSlowmo.ms : 0), scale: slowmoScale };
    if (invert > 0) this.invertT = Math.max(this.invertT, invert);
    return true;
  }

  /**
   * Super-freeze — a named, longer freeze you draw yourself (e.g. an ultimate cut-in).
   * It is a hitstop with a label: the game clock returns 0 for `ms`, and while it lasts
   * `superFreezeActive` is true, `superFreezeKind` is your label and `superFreezeK` runs
   * 0 → 1 over its real-time duration so overlays can animate through it.
   * Respects the `hitstop` layer (OFF → returns false, no freeze, no cut-in) and, for the
   * optional extras, the `shake` / `flash` layers.
   * @returns {boolean} true when the freeze was scheduled
   */
  superFreeze({ ms = 280, kind = 'burst', slowmo = 0, slowmoScale = 0.25, invert = 0,
                screenFlash = 0, zoomPunch = 0, zoomFreq = 24, zoomZeta = 0.55, x = null, y = null } = {}) {
    if (!this.layers.hitstop || ms <= 0) return false;
    this.hitstopT = Math.max(this.hitstopT, ms);
    if (ms >= this.superT) { this.superT = ms; this.superDur = ms; this.superKind = kind; }
    if (slowmo > 0) this.pendingSlowmo = { ms: slowmo, scale: slowmoScale };
    // the cut-in owns the frame: clear any invert frame still running (e.g. a Parry invert)
    // so a super freeze always draws in the caller's own palette
    this.invertT = 0;
    if (invert > 0) this.invertT = invert;
    if (zoomPunch > 0) this.triggerZoom({ punch: zoomPunch, freq: zoomFreq, zeta: zoomZeta, x, y });
    if (screenFlash > 0) this.triggerFlash({ screenFlash });
    this.stats.freezes++;
    return true;
  }

  /**
   * Afterimage / ghost trail — push one fading ghost drawn by your own callback.
   * `draw(ctx, alpha)` is called in world space (your camera transform is already applied)
   * with `ctx.globalAlpha` pre-multiplied by the ghost's fade. Respects the `flash` layer.
   * Draw them with `drawAfterimages(ctx)` before your entity so the ghosts sit behind it.
   */
  afterimage({ life = 0.24, alpha = 0.55, draw = null } = {}) {
    if (!this.layers.flash || life <= 0) return false;
    this.afterimages.push({ life, max: life, alpha, draw });
    if (this.afterimages.length > 24) this.afterimages.shift();
    this.stats.afterimages++;
    return true;
  }

  /** Draw the afterimage pool (world space). Call before drawing the entity they ghost. */
  drawAfterimages(ctx) {
    for (const g of this.afterimages) {
      const k = clamp(g.life / g.max, 0, 1);
      ctx.save();
      ctx.globalAlpha *= k * g.alpha;
      if (g.draw) g.draw(ctx, k);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Full-meter cue: a clean chime (sfx layer) + a crisp screen flash (flash layer).
   * @returns {{chime:boolean, flash:boolean}}
   */
  meterFull({ pitch = 1, screenFlash = 0.1 } = {}) {
    const ev = { chime: false, flash: false };
    if (this.layers.sfx) ev.chime = this.audio.playEvent('meterFull', pitch);
    if (this.layers.flash && screenFlash > 0) { this.triggerFlash({ screenFlash }); ev.flash = true; }
    return ev;
  }

  /** Play a named sound event without a hit (respects the sfx layer + mute). */
  playEvent(name, pitch = 1) {
    if (!this.layers.sfx) return false;
    return this.audio.playEvent(name, pitch);
  }

  triggerShake({ amp = 5, freq = 46, zeta = 0.3, rot = 0, angle = 0, spread = 0.28 } = {}) {
    if (!this.layers.shake || amp <= 0) return false;
    const s = this.motionScale;
    this.shakeX.freq = freq; this.shakeX.zeta = zeta;
    this.shakeY.freq = freq * 0.94; this.shakeY.zeta = zeta;
    this.shakeRotS.freq = freq * 0.8; this.shakeRotS.zeta = zeta;
    const a = angle + (this.rng() * 2 - 1) * spread * (spread >= 1.5 ? 0 : 1);
    const v = amp * freq * 1.05 * s;
    this.shakeX.kick(Math.cos(a) * v);
    this.shakeY.kick(Math.sin(a) * v);
    if (rot > 0) this.shakeRotS.kick((this.rng() < 0.5 ? -1 : 1) * rot * (freq * 0.8) * 1.1 * s);
    return true;
  }

  triggerZoom({ punch = 0.02, freq = 48, zeta = 0.5, x = null, y = null } = {}) {
    if (!this.layers.shake || punch <= 0) return false;
    if (x != null) { this.zoomPivot.x = x; this.zoomPivot.y = y ?? this.zoomPivot.y; }
    this.zoomS.freq = freq; this.zoomS.zeta = zeta;
    this.zoomS.kick(punch * freq * 1.1 * this.motionScale);
    return true;
  }

  triggerFlash({ flash = 0.08, screenFlash = 0 } = {}) {
    if (!this.layers.flash) return false;
    if (flash > 0) { this.flashDur = flash; this.flashT = flash; }
    if (screenFlash > 0) {
      this.screenFlashPeak = Math.max(this.screenFlashPeak, screenFlash);
      this.screenFlashT = 0.24;
      this.screenFlashDur = 0.24;
    }
    return true;
  }

  triggerSparks({ x, y, angle = 0, count = 8, speed = 800, spread = 0.5, life = 0.28, colors = null } = {}) {
    if (!this.layers.flash || count <= 0) return false;
    const R = this.rng;
    const pal = colors || [this.palette.accent, this.palette.accent, this.palette.ink, this.palette.hot];
    const radial = spread >= 1.5;
    for (let i = 0; i < count; i++) {
      let a;
      if (radial) a = R() * TAU;
      else {
        const g = (R() + R() + R() - 1.5) / 1.5; // ~[-1,1], bell-shaped
        a = R() < 0.82 ? angle + g * spread * 1.6 : angle + Math.PI + (R() * 2 - 1) * spread;
      }
      const sp = speed * (0.35 + 0.65 * R());
      const l = life * (0.45 + 0.55 * R());
      this.sparks.push({
        x: x + (R() - 0.5) * 12,
        y: y + (R() - 0.5) * 12,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: l, max: l,
        w: 2 + R() * 1.9,
        grav: 900 + R() * 700,
        drag: 4.2,
        color: pal[Math.floor(R() * pal.length)],
      });
    }
    return true;
  }

  triggerDebris({ x, y, angle = 0, count = 6, speed = 800 } = {}) {
    if (!this.layers.flash || count <= 0) return false;
    const R = this.rng;
    const pal = [this.palette.ink, this.palette.ink, this.palette.accent, this.palette.paper];
    for (let i = 0; i < count; i++) {
      const back = R() < 0.28;
      const a = angle + (back ? Math.PI : 0) + (R() * 2 - 1) * 1.05;
      const sp = speed * (0.3 + 0.7 * R());
      const l = 0.7 + R() * 0.7;
      const size = 5 + R() * 9;
      this.debris.push({
        x: x + (R() - 0.5) * 16,
        y: y + (R() - 0.5) * 16,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 180,
        rot: R() * TAU,
        vr: (R() * 2 - 1) * 16,
        size,
        tri: R() < 0.4,
        life: l, max: l,
        color: pal[Math.floor(R() * pal.length)],
      });
    }
    return true;
  }

  triggerBurst({ x, y, radius = 60, dur = 110, angle = 0, spikes = 11, inner = 0.46, color = null } = {}) {
    if (!this.layers.flash || radius <= 0) return false;
    this.bursts.push({
      x, y, radius, dur: dur / 1000, t: 0,
      rot: angle + this.rng() * 0.4,
      spikes, inner,
      color: color || this.palette.accent,
    });
    return true;
  }

  /* ---------- high-level hit ---------- */

  /**
   * Fire every enabled layer for one hit.
   * @param {object} o
   * @param {'light'|'heavy'|'slam'|'parry'|'ko'|'hurt'} o.weight
   * @param {number} o.x  impact point (world units)
   * @param {number} o.y
   * @param {number} [o.dir=1]   +1 hits to the right, -1 to the left
   * @param {number} [o.angle]   explicit impact angle (radians); overrides dir
   * @param {number} [o.combo=0] combo count for pitch escalation
   * @param {number} [o.pitch=1] extra pitch multiplier
   * @param {SquashBody} [o.target]   receives squash (compressed on impact)
   * @param {SquashBody} [o.attacker] receives stretch (extends into the hit)
   * @param {object} [o.overrides]  partial weight fields merged over the weight
   *                                (e.g. counter hits: { hitstop: 140, zoomPunch: 0.045 })
   */
  triggerHit(o = {}) {
    const weightName = this.weights[o.weight] ? o.weight : 'light';
    const base = this.weights[weightName];
    const w = o.overrides ? { ...base, ...o.overrides } : base;
    const x = o.x ?? 0;
    const y = o.y ?? 0;
    const dir = o.dir ?? 1;
    const angle = o.angle ?? (dir < 0 ? Math.PI : 0);
    const combo = o.combo ?? 0;
    const R = this.rng;

    const comboSteps = Math.min(Math.max(combo, 0), 24) * w.comboStep;
    const pitch = w.pitch * (1 + (R() * 2 - 1) * w.variation) * Math.pow(2, comboSteps / 12) * (o.pitch ?? 1);

    const ev = {
      weight: weightName, x, y, dir, angle, combo, pitch,
      layers: { ...this.layers },
      hitstop: 0, slowmo: 0, shake: 0, zoom: 1, flash: 0, screenFlash: 0,
      sparks: 0, debris: 0, burst: 0, knockback: { x: 0, y: 0 }, squash: false, sfx: false,
    };

    // 1 — hitstop (+ slow-mo, invert frames)
    if (this.triggerHitstop(w.hitstop, { slowmo: w.slowmo, slowmoScale: w.slowmoScale, invert: w.invert })) {
      ev.hitstop = w.hitstop;
      ev.slowmo = w.slowmo;
    }

    // 2 — camera: zoom punch + directional shake
    if (this.layers.shake) {
      this.triggerZoom({ punch: w.zoomPunch, freq: w.zoomFreq, zeta: w.zoomZeta, x, y });
      this.triggerShake({ amp: w.shakeAmp, freq: w.shakeFreq, zeta: w.shakeZeta, rot: w.shakeRot, angle, spread: w.sparkSpread > 1.5 ? 3.14 : 0.28 });
      ev.shake = w.shakeAmp;
      ev.zoom = 1 + w.zoomPunch;
    }

    // 3 — flash + particles + burst + knockback
    if (this.layers.flash) {
      this.triggerFlash({ flash: w.flash, screenFlash: w.screenFlash });
      this.triggerBurst({ x, y, radius: w.burst, dur: w.burstDur, angle, color: this.palette.ink });
      this.triggerSparks({ x, y, angle, count: w.sparks, speed: w.sparkSpeed, spread: w.sparkSpread, life: w.sparkLife });
      this.triggerDebris({ x, y, angle, count: w.debris, speed: w.debrisSpeed });
      ev.flash = w.flash;
      ev.screenFlash = w.screenFlash;
      ev.sparks = w.sparks;
      ev.debris = w.debris;
      ev.burst = w.burst;
    }
    ev.knockback = { x: Math.cos(angle) * w.knockback, y: Math.sin(angle) * w.knockback * 0.6 };

    // 4 — squash & stretch
    if (this.layers.squash) {
      if (o.target && o.target.kick) {
        o.target.kick(-w.squashTarget, w.squashTarget * 0.55);
        ev.squash = true;
      }
      if (o.attacker && o.attacker.kick) {
        o.attacker.kick(w.squashAttacker, -w.squashAttacker * 0.5);
        ev.squash = true;
      }
    }

    // 5 — sound
    if (this.layers.sfx) ev.sfx = this.audio.play(w.sfx, pitch);

    this.stats.hits++;
    this.stats.lastHit = ev;
    return ev;
  }

  /** Attack swing sound (no hit). Uses the weight's `whoosh` layer. */
  playWhoosh(weightName = 'light') {
    if (!this.layers.sfx) return false;
    const w = this.weights[weightName] || this.weights.light;
    const pitch = w.pitch * (1 + (this.rng() * 2 - 1) * w.variation);
    return this.audio.whoosh(w.sfx, pitch);
  }

  /** Tiny UI blip (telegraphs, confirms). Respects the sfx layer + mute. */
  beep(freq, dur = 0.05, opts = {}) {
    if (!this.layers.sfx) return false;
    return this.audio.beep(freq, dur, opts);
  }

  /* ---------- frame ---------- */

  /**
   * Advance everything. Returns the game delta in seconds (0 while frozen
   * by hitstop, scaled during slow-mo). Always call this once per frame.
   */
  update(dtReal) {
    dtReal = clamp(dtReal, 0, 1 / 20);
    let left = dtReal;

    let usedFreeze = 0;
    if (this.hitstopT > 0) {
      const used = Math.min(this.hitstopT / 1000, left);
      this.hitstopT -= used * 1000;
      left -= used;
      usedFreeze = used;
      if (this.hitstopT < 1e-6) this.hitstopT = 0;
    }
    if (this.superT > 0) {
      this.superT = Math.max(0, this.superT - usedFreeze * 1000);
      if (this.superT < 1e-6) { this.superT = 0; this.superKind = null; }
    }
    this.frozen = this.hitstopT > 0;

    // slow-mo starts the moment hitstop ends
    if (!this.frozen && this.pendingSlowmo) {
      this.slowmoDur = this.pendingSlowmo.ms / 1000;
      this.slowmoT = this.slowmoDur;
      this.slowmoScale = this.pendingSlowmo.scale;
      this.pendingSlowmo = null;
    }
    let scale = 1;
    if (!this.frozen && this.slowmoT > 0) {
      const k = clamp(this.slowmoT / this.slowmoDur, 0, 1);
      const ramp = k < 0.45 ? k / 0.45 : 1;
      scale = lerp(1, this.slowmoScale, ramp);
      this.slowmoT -= left;
      if (this.slowmoT < 0) this.slowmoT = 0;
    }
    this.timeScale = scale;
    const gameDt = left * scale;
    this.time += dtReal;

    // camera springs run in real time so the frame shakes through hitstop
    this.shakeX.update(dtReal);
    this.shakeY.update(dtReal);
    this.shakeRotS.update(dtReal);
    this.zoomS.update(dtReal);

    // entity flash pauses during freeze, then fades in real time
    if (!this.frozen && this.flashT > 0) {
      this.flashT -= left;
      if (this.flashT < 0) this.flashT = 0;
    }
    if (this.invertT > 0) {
      this.invertT -= left * 1000;
      if (this.invertT < 0) this.invertT = 0;
    }
    if (this.screenFlashT > 0) {
      this.screenFlashT -= dtReal;
      if (this.screenFlashT <= 0) {
        this.screenFlashT = 0;
        this.screenFlashPeak = 0;
        this.screenFlashVal = 0;
      } else {
        const k = clamp(this.screenFlashT / this.screenFlashDur, 0, 1);
        this.screenFlashVal = this.screenFlashPeak * Math.pow(k, 1.5);
      }
    }

    // afterimages fade in real time so a trail keeps clearing even through hitstop
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dtReal;
      if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
    }

    // particles advance in game time (they hang frozen during hitstop)
    const g = gameDt;
    if (g > 0) {
      const sp = this.sparks;
      for (let i = sp.length - 1; i >= 0; i--) {
        const p = sp[i];
        p.life -= g;
        if (p.life <= 0) { sp[i] = sp[sp.length - 1]; sp.pop(); continue; }
        const d = Math.exp(-p.drag * g);
        p.vx *= d; p.vy = p.vy * d + p.grav * g;
        p.x += p.vx * g; p.y += p.vy * g;
      }
      const db = this.debris;
      for (let i = db.length - 1; i >= 0; i--) {
        const p = db[i];
        p.life -= g;
        if (p.life <= 0) { db[i] = db[db.length - 1]; db.pop(); continue; }
        p.vy += 2600 * g;
        p.x += p.vx * g; p.y += p.vy * g;
        p.rot += p.vr * g;
        if (this.groundY != null && p.y > this.groundY && p.vy > 0) {
          p.y = this.groundY;
          p.vy = -p.vy * 0.32;
          p.vx *= 0.55;
          p.vr *= 0.6;
          if (Math.abs(p.vy) < 70) { p.vy = 0; p.vx = 0; p.vr = 0; }
        }
      }
      const bu = this.bursts;
      for (let i = bu.length - 1; i >= 0; i--) {
        bu[i].t += g;
        if (bu[i].t >= bu[i].dur) { bu[i] = bu[bu.length - 1]; bu.pop(); }
      }
    }

    return gameDt;
  }

  /* ---------- readable state ---------- */

  get camera() {
    return {
      x: this.shakeX.x, y: this.shakeY.x,
      zoom: 1 + this.zoomS.x, rot: this.shakeRotS.x,
      pivotX: this.zoomPivot.x, pivotY: this.zoomPivot.y,
    };
  }
  get flash() { return this.flashDur > 0 ? clamp(this.flashT / this.flashDur, 0, 1) : 0; }
  get screenFlash() { return this.screenFlashVal; }
  get invert() { return this.invertT > 0 ? 1 : 0; }
  get hitstopRemaining() { return this.hitstopT; }
  /** v1.2.0 — true while a superFreeze() is running. */
  get superFreezeActive() { return this.superT > 0; }
  /** 0 → 1 real-time progress through the active super freeze (0 when inactive). */
  get superFreezeK() { return this.superT > 0 && this.superDur > 0 ? clamp(1 - this.superT / this.superDur, 0, 1) : 0; }
  get superFreezeKind() { return this.superKind; }

  /* ---------- drawing (call inside your camera transform) ---------- */

  draw(ctx) {
    // bursts: ink starburst + accent outline + bone core + shockwave ring
    for (const b of this.bursts) {
      const k = clamp(b.t / b.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      const R = b.radius * (0.3 + 0.7 * e);
      const a = Math.pow(1 - k, 1.5);
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      // starburst body
      ctx.beginPath();
      const n = b.spikes * 2;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU;
        const rr = i % 2 === 0 ? R : R * b.inner;
        const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = this.palette.accent;
      ctx.lineWidth = 2 + 5 * (1 - k);
      ctx.stroke();
      // shockwave ring
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.18, 0, TAU);
      ctx.strokeStyle = this.palette.accent;
      ctx.lineWidth = Math.max(1.5, 7 * (1 - k));
      ctx.stroke();
      // hot core while young
      if (k < 0.45) {
        const ck = 1 - k / 0.45;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.44 * (0.6 + 0.4 * e), 0, TAU);
        ctx.fillStyle = this.palette.paper;
        ctx.globalAlpha *= ck;
        ctx.fill();
      }
      ctx.restore();
    }

    // debris
    for (const p of this.debris) {
      const a = clamp(p.life / Math.min(0.25, p.max), 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.tri) {
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 0.6);
        ctx.lineTo(p.size * 0.55, p.size * 0.45);
        ctx.lineTo(-p.size * 0.55, p.size * 0.45);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      }
      ctx.restore();
    }

    // sparks (streaks along velocity)
    ctx.lineCap = 'round';
    for (const p of this.sparks) {
      const a = clamp(p.life / p.max, 0, 1);
      const k = 0.018 + 0.012 * a;
      ctx.globalAlpha = a * a * 0.25 + a * 0.75;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.w * (0.5 + 0.5 * a);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * k, p.y - p.vy * k);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

export default HitFeel;
