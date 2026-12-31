// CHOIR OF ASH — zero-file adaptive Web Audio engine (MIT).
// Vertical-layer procedural score (drone / war drum / arpeggio / formant choir), procedural convolution
// reverb (no IR file), HRTF spatialisation, material impact layers and a measured soft-clip bus.
// No assets, no dependencies. Works on a live AudioContext and on an OfflineAudioContext for rendering tests.

export const BUS_BASE = { amb: 0.50, music: 0.55, sfx: 0.80, ui: 0.50 };
export const MASTER_BASE = 0.75;
export const REVERB_SEND = { amb: 0.18, sfx: 0.22, riposte: 0.30, parry: 0.35 };
export const CLIP_KNEE = 0.82;
export const CLIP_CEIL = 0.87;            // tanh ceiling -> -1.21 dBFS

// state -> layer gains (0..1). Any missing layer is 0.
export const MUSIC_MIX = {
  title:      { drone: 0.25, pulse: 0.00, drum: 0.00, arp: 0.00, choir: 0.00, heart: 0.00, bpm: 72 },
  intro:      { drone: 0.25, pulse: 0.00, drum: 0.00, arp: 0.00, choir: 0.00, heart: 0.00, bpm: 72 },
  p1:         { drone: 0.50, pulse: 0.35, drum: 0.55, arp: 0.15, choir: 0.00, heart: 0.00, bpm: 72 },
  p2:         { drone: 0.60, pulse: 0.55, drum: 0.85, arp: 0.50, choir: 0.70, heart: 0.00, bpm: 84 },
  last_stand: { drone: 0.70, pulse: 0.20, drum: 0.30, arp: 0.30, choir: 0.40, heart: 0.00, bpm: 84, drumHalf: true },
  low_hp:     { drone: 0.50, pulse: 0.00, drum: 0.20, arp: 0.00, choir: 0.10, heart: 0.70, bpm: 72, lowpass: 900 },
  ending_a:   { drone: 0.00, pulse: 0.00, drum: 0.00, arp: 0.00, choir: 0.00, heart: 0.00, bpm: 72 },
  ending_b:   { drone: 0.30, pulse: 0.00, drum: 0.25, arp: 0.00, choir: 0.35, heart: 0.00, bpm: 72, bellOnly: true },
  defeat:     { drone: 0.00, pulse: 0.00, drum: 0.00, arp: 0.00, choir: 0.00, heart: 0.00, bpm: 72, detune: -300 },
};

const DRUM_PATTERN = [1, 0, 1, 1, 0, 1, 0, 1];     // 8ths
const ARP_MOTIF = [0, 3, 5, 7];                     // semitones above D3, 16ths
const D1 = 36.71, D2 = 73.42, A1 = 55.0, D3 = 146.83, F3 = 174.61, A3 = 220.0;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class ChoirOfAsh {
  constructor(opts = {}) {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.userVolume = 1;
    this.state = 'title';
    this.bpm = 72;
    this.offline = false;
    this.nodes = {};
    this.layers = {};
    this.loops = [];
    this.schedulerId = null;
    this._stepIdx = 0;
    this.nextNoteTime = 0;
    this._lookahead = 0.12;
    this._tickMs = 25;
    this.mix = { ...MUSIC_MIX.title };
    this.musicDuck = 0;
    this.reverbAmount = 1;
    this.drumsStarted = false;
  }

  // ------------------------------------------------------------------ graph
  init(ctx = null) {
    if (this.ready) { if (this.ctx && this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume().catch(() => {}); return true; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = ctx || (AC ? new AC() : null);
      if (!ctx) return false;
      this.ctx = ctx;
      this._build();
      this.ready = true;
      if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume().catch(() => {});
      return true;
    } catch (e) { this.ready = false; return false; }
  }

  /** Build the whole graph on an OfflineAudioContext (render/measure tests). */
  initOffline(offlineCtx) {
    this.offline = true;
    this.ctx = offlineCtx;
    this._build();
    this.ready = true;
    return true;
  }

  _build() {
    const ctx = this.ctx;
    // 1.5 s shared white-noise buffer
    const len = Math.floor(ctx.sampleRate * 1.5);
    const nbuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const nd = nbuf.getChannelData(0);
    for (let i = 0; i < len; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nbuf;

    // measured bus: buses -> master -> compressor(-6 dBFS, knee 8, 4:1, 1 ms / 100 ms) -> soft clip -> out
    const master = ctx.createGain(); master.gain.value = MASTER_BASE * this.userVolume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6; comp.knee.value = 8; comp.ratio.value = 4;
    comp.attack.value = 0.001; comp.release.value = 0.10;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeClipCurve(); shaper.oversample = '2x';
    master.connect(comp); comp.connect(shaper); shaper.connect(ctx.destination);

    const bus = (name, gain) => { const g = ctx.createGain(); g.gain.value = gain; g.connect(master); return g; };
    const amb = bus('amb', BUS_BASE.amb);
    const music = bus('music', BUS_BASE.music);
    const sfx = bus('sfx', BUS_BASE.sfx);
    const ui = bus('ui', BUS_BASE.ui);

    // music low-pass (low-HP muffle) sits between the layer sum and the music bus
    const musicLp = ctx.createBiquadFilter(); musicLp.type = 'lowpass'; musicLp.frequency.value = 18000; musicLp.Q.value = 0.4;
    const musicSum = ctx.createGain(); musicSum.gain.value = 1;
    musicSum.connect(musicLp); musicLp.connect(music);

    // procedural convolution reverb: stereo noise 1.9 s, exp decay tau 0.45 s, early reflections, LP 5 kHz
    const convolver = ctx.createConvolver();
    convolver.buffer = makeImpulse(ctx, 1.9, 0.45, 5000);
    const revOut = ctx.createGain(); revOut.gain.value = 0.9;
    convolver.connect(revOut); revOut.connect(master);
    const send = (name, g, amount) => { const s = ctx.createGain(); s.gain.value = amount; g.connect(s); s.connect(convolver); return s; };
    const ambSend = send('amb', amb, REVERB_SEND.amb);
    const sfxSend = send('sfx', sfx, REVERB_SEND.sfx);
    const musicSend = send('music', music, 0.12);

    // sfx dry node (all one-shots land here) + a parry riposte send bus
    const sfxIn = ctx.createGain(); sfxIn.gain.value = 1; sfxIn.connect(sfx);
    const riposteSend = ctx.createGain(); riposteSend.gain.value = REVERB_SEND.riposte; riposteSend.connect(convolver);

    // 2.6 s pink-ish noise for the wind loop
    const amb1 = amb;

    this.nodes = { master, comp, shaper, amb, music, sfx, ui, musicLp, musicSum, convolver, ambSend, sfxSend, musicSend, sfxIn, riposteSend };

    this._buildAmbience(amb1);
    this._buildMusicLayers(musicSum);
  }

  // ------------------------------------------------------------------ ambience (wind / hall resonance / crackle)
  _buildAmbience(amb) {
    const ctx = this.ctx;
    // wind: band-passed noise 180-420 Hz with a 0.11 Hz LFO, gain 0.08
    const wind = ctx.createBufferSource(); wind.buffer = this.noiseBuf; wind.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 300; bp.Q.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lfoG = ctx.createGain(); lfoG.gain.value = 110; lfo.connect(lfoG); lfoG.connect(bp.frequency);
    const wg = ctx.createGain(); wg.gain.value = 0.08;
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.07; const lfo2g = ctx.createGain(); lfo2g.gain.value = 0.03;
    lfo2.connect(lfo2g); lfo2g.connect(wg.gain);
    wind.connect(bp); bp.connect(wg); wg.connect(amb);
    wind.start(0); lfo.start(0); lfo2.start(0);
    this.loops.push(wind, lfo, lfo2);

    // hall resonance bed: D1 55 Hz sine + filtered noise
    const bed = ctx.createOscillator(); bed.type = 'sine'; bed.frequency.value = 55;
    const bg = ctx.createGain(); bg.gain.value = 0.05; bed.connect(bg); bg.connect(amb); bed.start(0);
    const nd = ctx.createBufferSource(); nd.buffer = this.noiseBuf; nd.loop = true;
    const nl = ctx.createBiquadFilter(); nl.type = 'lowpass'; nl.frequency.value = 140;
    const ng = ctx.createGain(); ng.gain.value = 0.09; nd.connect(nl); nl.connect(ng); ng.connect(amb); nd.start(0);
    this.loops.push(bed, nd);

    // a continuous fire-crackle noise (gated by crackleLevel from tickCrackle)
    const cr = ctx.createBufferSource(); cr.buffer = this.noiseBuf; cr.loop = true;
    const chp = ctx.createBiquadFilter(); chp.type = 'bandpass'; chp.frequency.value = 2400; chp.Q.value = 0.7;
    const cg = ctx.createGain(); cg.gain.value = 0;
    cr.connect(chp); chp.connect(cg); cg.connect(amb); cr.start(0);
    this.loops.push(cr);
    this.nodes.crackleGain = cg; this.nodes.windGain = wg;
  }

  /** Per-frame ambience driver: keeps the ember crackle bed alive and spatialises bursts near fires. */
  tickAmbience(dt, fires = []) {
    if (!this.ready) return;
    const g = this.nodes.crackleGain;
    if (!g) return;
    let target = 0.0;
    for (const f of fires) target += 0.035 * (f.on === false ? 0 : 1);
    g.gain.value = clamp(target, 0, 0.14);
  }

  // ------------------------------------------------------------------ music layers
  _buildMusicLayers(dest) {
    const ctx = this.ctx;
    const mk = (name) => { const g = ctx.createGain(); g.gain.value = 0; g.connect(dest); return g; };

    // drone: D1 + D2 saw -> LP 240
    const droneG = mk('drone');
    const dLp = ctx.createBiquadFilter(); dLp.type = 'lowpass'; dLp.frequency.value = 240; dLp.Q.value = 0.8;
    dLp.connect(droneG);
    const dOsc1 = ctx.createOscillator(); dOsc1.type = 'sawtooth'; dOsc1.frequency.value = D1;
    const dOsc2 = ctx.createOscillator(); dOsc2.type = 'sawtooth'; dOsc2.frequency.value = D2; dOsc2.detune.value = 5;
    const dOsc3 = ctx.createOscillator(); dOsc3.type = 'sawtooth'; dOsc3.frequency.value = D2 * 1.005;
    const dg1 = ctx.createGain(); dg1.gain.value = 0.5; dOsc1.connect(dg1); dg1.connect(dLp);
    const dg2 = ctx.createGain(); dg2.gain.value = 0.32; dOsc2.connect(dg2); dg2.connect(dLp);
    const dg3 = ctx.createGain(); dg3.gain.value = 0.22; dOsc3.connect(dg3); dg3.connect(dLp);
    dOsc1.start(0); dOsc2.start(0); dOsc3.start(0);
    this.loops.push(dOsc1, dOsc2, dOsc3);

    // pulse: 55 Hz sine pinged on 8ths -> amplitude LFO drives the rhythm
    const pulseG = mk('pulse');
    const pOsc = ctx.createOscillator(); pOsc.type = 'sine'; pOsc.frequency.value = A1;
    const pAmp = ctx.createGain(); pAmp.gain.value = 0.0;
    const pLfo = ctx.createOscillator(); pLfo.type = 'sine'; pLfo.frequency.value = (72 / 60) * 2; // 8th rate
    const pLfoG = ctx.createGain(); pLfoG.gain.value = 0.5;
    const pDc = ctx.createConstantSource ? ctx.createConstantSource() : null;
    if (pDc) { pDc.offset.value = 0.5; pDc.connect(pAmp.gain); pDc.start(0); this.loops.push(pDc); }
    else pAmp.gain.value = 0.5;
    pLfo.connect(pLfoG); pLfoG.connect(pAmp.gain);
    pOsc.connect(pAmp); pAmp.connect(pulseG); pOsc.start(0); pLfo.start(0);
    this.loops.push(pOsc, pLfo);

    // heart (low HP): 48 Hz slow pulse
    const heartG = mk('heart');
    const hOsc = ctx.createOscillator(); hOsc.type = 'sine'; hOsc.frequency.value = 48;
    const hAmp = ctx.createGain(); hAmp.gain.value = 0.45;
    const hLfo = ctx.createOscillator(); hLfo.type = 'sine'; hLfo.frequency.value = 1.12;
    const hLfoG = ctx.createGain(); hLfoG.gain.value = 0.45;
    hLfo.connect(hLfoG); hLfoG.connect(hAmp.gain);
    hOsc.connect(hAmp); hAmp.connect(heartG); hOsc.start(0); hLfo.start(0);
    this.loops.push(hOsc, hLfo);

    // drum / arp / choir / bell one-shot destination gains (notes are scheduled into these)
    const drumG = mk('drum');
    const arpG = mk('arp');
    const choirG = mk('choir');
    const bellG = mk('bell'); bellG.gain.value = 1; bellG.connect(dest);

    // choir: saw chord D3-F3-A3 +-4 cent -> 3 formant band-passes (600 / 1040 / 2250, Q 7), slow attack
    const choirIn = ctx.createGain(); choirIn.gain.value = 0.16;
    const formants = [[600, 1.0], [1040, 0.7], [2250, 0.35]].map(([f, g]) => {
      const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 7;
      const gg = ctx.createGain(); gg.gain.value = g; choirIn.connect(b); b.connect(gg); gg.connect(choirG); return b;
    });
    const chord = [[D3, -4], [D3, 4], [F3, -3], [F3, 3], [A3, -4], [A3, 4]];
    const cOscs = [];
    for (const [f, det] of chord) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      const g = ctx.createGain(); g.gain.value = 0.16; o.connect(g); g.connect(choirIn); o.start(0); cOscs.push(o);
    }
    this.loops.push(...cOscs);

    this.layers = { drone: droneG, pulse: pulseG, heart: heartG, drum: drumG, arp: arpG, choir: choirG, bell: bellG, droneLp: dLp, pLfo };
    this.mixNodes = { formants, cOscs };
  }

  // ------------------------------------------------------------------ state
  setMusicState(state) {
    if (!MUSIC_MIX[state]) return;
    if (this.state === state && this.ready) return;
    this.state = state;
    const m = MUSIC_MIX[state];
    this.bpm = m.bpm || 72;
    this.mix = m;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const set = (node, v, tc = 0.12) => {
      if (!node) return;
      try { node.gain.cancelScheduledValues(t); node.gain.setTargetAtTime(v, t, tc); } catch (e) { node.gain.value = v; }
    };
    set(this.layers.drone, m.drone, 0.25);
    set(this.layers.pulse, m.pulse, 0.15);
    set(this.layers.heart, m.heart, 0.15);
    set(this.layers.drum, m.drum, 0.12);
    set(this.layers.arp, m.arp, 0.15);
    set(this.layers.choir, m.choir, 0.4);
    if (this.layers.pLfo) this.layers.pLfo.frequency.value = (this.bpm / 60) * 2;
    if (this.layers.droneLp) this.layers.droneLp.frequency.value = m.lowpass ? m.lowpass : 240;
    if (this.nodes.musicLp) this.nodes.musicLp.frequency.value = m.lowpass ? m.lowpass : 18000;
    const det = m.detune || 0;
    for (const o of this.mixNodes ? this.mixNodes.cOscs : []) { try { o.detune.setTargetAtTime(det, t, 0.1); } catch (e) { /* */ } }
    if (state === 'ending_a') this.playBell(146.83, 0.6); // D
    if (state === 'ending_b') this.playBell(220, 0.35);  // A
    if (state === 'defeat' && this.layers.drum) set(this.layers.drum, 0, 0.05);
  }

  /** 120 ms music duck after parry / heavy event. */
  duck(amount = 0.3, hold = 0.12) {
    if (!this.ready || this.offline) return;
    const g = this.nodes.music; if (!g) return;
    const t = this.ctx.currentTime;
    // v4 telemetry: last duck depth / hold / time (verified by tools/verify.py)
    this.lastDuck = { amount, hold, at: t, db: 20 * Math.log10(Math.max(0.01, amount)) };
    this.duckCount = (this.duckCount || 0) + 1;
    try {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(BUS_BASE.music * this.musicDuckFactor(), t);
      g.gain.linearRampToValueAtTime(BUS_BASE.music * this.musicDuckFactor() * amount, t + 0.015);
      g.gain.setValueAtTime(BUS_BASE.music * this.musicDuckFactor() * amount, t + hold);
      g.gain.linearRampToValueAtTime(BUS_BASE.music * this.musicDuckFactor(), t + hold + 0.25);
    } catch (e) { /* */ }
  }
  musicDuckFactor() { return (this.nodes.music ? this.nodes.music.gain.value / BUS_BASE.music : 1) || 1; }

  setVolume(v) { this.userVolume = clamp(v, 0, 1.5); if (this.nodes.master) this.nodes.master.gain.value = this.muted ? 0 : MASTER_BASE * this.userVolume; }
  setMuted(m) { this.muted = !!m; this.setVolume(this.userVolume); }

  // ------------------------------------------------------------------ scheduler
  start() {
    if (!this.ready || this.schedulerId !== null) return;
    if (this.offline) return;
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this._stepIdx = 0;
    this.schedulerId = setInterval(() => this._scheduler(), this._tickMs);
  }
  stop() { if (this.schedulerId !== null) { clearInterval(this.schedulerId); this.schedulerId = null; } }

  _scheduler() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (this.nextNoteTime < now - 0.4) this.nextNoteTime = now + 0.05; // tab was asleep
    while (this.nextNoteTime < now + this._lookahead) {
      this._playStep(this._stepIdx, this.nextNoteTime);
      this.nextNoteTime += (60 / this.bpm) / 4;        // 16th note
      this._stepIdx++;
    }
  }

  /** Schedules one 16th step: war-drum 8th pattern + arpeggio 16th motif (+ sparse bell). */
  _playStep(step, t) {
    const m = this.mix;
    if (m.drum > 0) {
      if (step % 2 === 0) {
        const idx = (step / 2) % 8;
        if (DRUM_PATTERN[idx]) {
          if (!(m.drumHalf && idx % 2 === 1)) this._drum(t, idx === 0 ? 1.0 : 0.72);
        }
      }
    }
    if (m.arp > 0 && step % 2 === 1) {
      const n = ARP_MOTIF[(Math.floor(step / 2)) % ARP_MOTIF.length];
      this._arp(t, n, 0.5);
    }
    if (m.bellOnly && step % 16 === 0) this.playBell(293.66, 0.18);
  }

  _drum(t, vel = 1) {
    const ctx = this.ctx, out = this.layers.drum;
    if (!out) return;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(62, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.9 * vel), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4);
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.playbackRate.value = 1.0;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 180; f.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.28 * vel, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    n.connect(f); f.connect(ng); ng.connect(out); n.start(t, Math.random() * 0.4); n.stop(t + 0.16);
  }

  _arp(t, semi, vel = 1) {
    const ctx = this.ctx, out = this.layers.arp;
    if (!out) return;
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.value = D3 * Math.pow(2, semi / 12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.34 * vel), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.26);
  }

  /** Bell: sine 587 + 880 (or arbitrary base frequencies). */
  playBell(freq = 587.33, gain = 0.22) {
    if (!this.ready) return;
    const ctx = this.ctx, out = this.layers.bell || this.nodes.music;
    const t = ctx.currentTime + 0.01;
    for (const [f, gk] of [[freq, 1], [freq * 1.5, 0.55]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * gk), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.7);
    }
  }

  /** Pre-schedules the full score for [0, seconds] on the offline context. */
  scheduleOffline(seconds) {
    const m = MUSIC_MIX[this.state] || MUSIC_MIX.p1;
    this.mix = m; this.bpm = m.bpm || 72;
    const set = (node, v) => { if (node) { node.gain.value = 0; node.gain.setValueAtTime(0, 0); node.gain.linearRampToValueAtTime(v, 0.5); } };
    set(this.layers.drone, m.drone); set(this.layers.pulse, m.pulse); set(this.layers.heart, m.heart);
    set(this.layers.drum, m.drum); set(this.layers.arp, m.arp); set(this.layers.choir, m.choir);
    if (this.layers.pLfo) this.layers.pLfo.frequency.value = (this.bpm / 60) * 2;
    if (this.nodes.musicLp) this.nodes.musicLp.frequency.value = m.lowpass ? m.lowpass : 18000;
    const dt = (60 / this.bpm) / 4;
    const steps = Math.floor(seconds / dt);
    for (let s = 0; s < steps; s++) this._playStep(s, s * dt + 0.02);
    if (this.state === 'ending_a' || this.state === 'ending_b') this.playBell(146.83, 0.4);
  }

  // ------------------------------------------------------------------ one-shots (sfx bus + reverb send)
  _sfxGain() { return this.nodes.sfxIn || null; }
  _ok() { return this.ready && this.ctx && this.ctx.state !== 'closed' && !this.muted; }
  _t() { return this.ctx.currentTime; }

  _env(g, t0, attack, peak, decay) {
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  _noise({ dur = 0.2, type = 'bandpass', freq = 1000, freqEnd = null, q = 1.0, gain = 0.5, attack = 0.005, delay = 0, dest = null, send = false }) {
    if (!this._ok()) return;
    try {
      const t0 = this._t() + delay;
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
      if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = this.ctx.createGain(); this._env(g, t0, attack, gain, dur);
      src.connect(f); f.connect(g); g.connect(dest || this._sfxGain());
      if (send && this.nodes.sfxSend) { const sg = this.ctx.createGain(); sg.gain.value = 0.5; g.connect(sg); sg.connect(this.nodes.convolver); }
      src.start(t0, Math.random() * 0.4); src.stop(t0 + dur + 0.06);
    } catch (e) { /* silent */ }
  }

  _tone({ type = 'sine', freq = 200, freqEnd = null, dur = 0.2, gain = 0.4, attack = 0.004, delay = 0, detune = 0, dest = null, send = false }) {
    if (!this._ok()) return;
    try {
      const t0 = this._t() + delay;
      const o = this.ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(freq, t0); o.detune.value = detune;
      if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = this.ctx.createGain(); this._env(g, t0, attack, gain, dur);
      o.connect(g); g.connect(dest || this._sfxGain());
      if (send && this.nodes.convolver) { const sg = this.ctx.createGain(); sg.gain.value = 0.5; g.connect(sg); sg.connect(this.nodes.convolver); }
      o.start(t0); o.stop(t0 + dur + 0.08);
    } catch (e) { /* silent */ }
  }

  // ------------------------------------------------------------------ spatial (HRTF panner)
  createPanner(x = 0, y = 0, z = 0) {
    if (!this.ready) return null;
    try {
      const p = this.ctx.createPanner();
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
      p.refDistance = 2; p.rolloffFactor = 1.4; p.maxDistance = 40;
      if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
      else p.setPosition(x, y, z);
      p.connect(this._sfxGain());
      return p;
    } catch (e) { return null; }
  }
  movePanner(p, x, y, z) {
    if (!p) return;
    try { if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z); } catch (e) { /* */ }
  }
  setListener(pos, forward, up) {
    if (!this.ready || !this.ctx.listener) return;
    const L = this.ctx.listener;
    try {
      if (L.positionX) {
        L.positionX.value = pos.x; L.positionY.value = pos.y; L.positionZ.value = pos.z;
        L.forwardX.value = forward.x; L.forwardY.value = forward.y; L.forwardZ.value = forward.z;
        L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z;
      } else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z); }
    } catch (e) { /* */ }
  }

  /** Spatial one-shot: stone shatter, roar, or a brazier crackle burst at a world position. */
  spatialSound(kind, x, y, z, opts = {}) {
    if (!this._ok()) return;
    const p = this.createPanner(x, y, z);
    if (!p) return;
    const g = this.ctx.createGain(); g.gain.value = 1; g.connect(p);
    try {
      if (kind === 'shatter') this._stoneBurst(this._t(), opts.big !== false, g);
      else if (kind === 'roar') this.roar({ dest: g });
      else if (kind === 'crackle') this._crackleBurst(this._t(), g);
      else if (kind === 'eruption') this._eruption(this._t(), g);
    } catch (e) { /* */ }
    setTimeout(() => { try { p.disconnect(); g.disconnect(); } catch (e) { /* */ } }, 2500);
  }

  _stoneBurst(t0, big, dest) {
    this._noiseAt(t0, { dur: big ? 0.5 : 0.25, type: 'lowpass', freq: big ? 1600 : 1100, freqEnd: 90, q: 0.7, gain: big ? 0.7 : 0.45, attack: 0.002, dest });
    this._noiseAt(t0, { dur: 0.06, type: 'highpass', freq: 1500, q: 0.5, gain: 0.4, attack: 0.001, dest });
    this._toneAt(t0, { type: 'sine', freq: big ? 78 : 110, freqEnd: 26, dur: big ? 0.55 : 0.3, gain: big ? 0.7 : 0.4, dest });
    for (let i = 0; i < (big ? 6 : 3); i++) {
      const f = 340 + Math.random() * 900;
      this._toneAt(t0 + 0.03 + i * 0.05, { type: 'triangle', freq: f, freqEnd: f * 0.55, dur: 0.08, gain: 0.12, dest });
    }
  }
  _crackleBurst(t0, dest) {
    for (let i = 0; i < 3; i++) {
      this._noiseAt(t0 + i * 0.03 + Math.random() * 0.02, { dur: 0.03, type: 'bandpass', freq: 1800 + Math.random() * 1800, q: 1.2, gain: 0.12, attack: 0.001, dest });
    }
  }
  _eruption(t0, dest) {
    this._noiseAt(t0, { dur: 0.6, type: 'bandpass', freq: 220, freqEnd: 1400, q: 0.8, gain: 0.5, attack: 0.05, dest });
    this._toneAt(t0, { type: 'sine', freq: 92, freqEnd: 36, dur: 0.55, gain: 0.5, dest });
  }
  _noiseAt(t0, { dur = 0.2, type = 'bandpass', freq = 1000, freqEnd = null, q = 1, gain = 0.5, attack = 0.005, dest = null }) {
    try {
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
      if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = this.ctx.createGain(); this._env(g, t0, attack, gain, dur);
      src.connect(f); f.connect(g); g.connect(dest || this._sfxGain());
      src.start(t0, Math.random() * 0.4); src.stop(t0 + dur + 0.06);
    } catch (e) { /* */ }
  }
  _toneAt(t0, { type = 'sine', freq = 200, freqEnd = null, dur = 0.2, gain = 0.4, attack = 0.004, dest = null }) {
    try {
      const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = this.ctx.createGain(); this._env(g, t0, attack, gain, dur);
      o.connect(g); g.connect(dest || this._sfxGain());
      o.start(t0); o.stop(t0 + dur + 0.08);
    } catch (e) { /* */ }
  }

  // ------------------------------------------------------------------ material impacts (3-layer: contact / body / follow-through)
  /** hitMaterial(kind, { heavy, pitch, comboStep }) — kind: armor | stone | wood | iron | hurt */
  hitMaterial(kind = 'armor', opts = {}) {
    this.lastHit = { kind, heavy: !!opts.heavy, pitch: opts.pitch || 1, at: this.ctx ? this.ctx.currentTime : 0 };
    if (!this._ok()) return;
    const heavy = !!opts.heavy;
    const jitter = 1 + (Math.random() - 0.5) * 0.08;            // +-4%
    const step = clamp(opts.comboStep || 0, 0, 12);
    const p = (opts.pitch || 1) * jitter * Math.pow(2, step / 12);
    const dest = this._sfxGain();
    const t = this._t();
    if (kind === 'stone') {
      this._noise({ dur: heavy ? 0.2 : 0.12, type: 'lowpass', freq: 900 * p, freqEnd: 120, q: 0.7, gain: heavy ? 0.5 : 0.36, dest });
      this._noise({ dur: 0.03, type: 'highpass', freq: 2400, q: 0.5, gain: 0.22, dest });
      this._tone({ type: 'sine', freq: 120 * p, freqEnd: 44, dur: 0.14, gain: 0.4, dest });
      return;
    }
    if (kind === 'wood') {
      this._noise({ dur: 0.12, type: 'bandpass', freq: 900 * p, freqEnd: 300, q: 1.4, gain: 0.42, dest });
      for (let i = 0; i < 3; i++) this._tone({ type: 'triangle', freq: (240 + Math.random() * 160) * p, freqEnd: 90, dur: 0.06, gain: 0.2, delay: i * 0.02, dest });
      return;
    }
    if (kind === 'iron') {
      [620, 930, 1480, 2110].forEach((f, i) => this._toneAt(t, { type: i % 2 ? 'triangle' : 'sine', freq: f * p, dur: 0.2 - i * 0.03, gain: 0.16 - i * 0.025, dest }));
      this._noise({ dur: 0.05, type: 'highpass', freq: 2600, q: 0.6, gain: 0.3, dest });
      this._tone({ type: 'sine', freq: 110, freqEnd: 55, dur: 0.12, gain: 0.25, dest });
      return;
    }
    if (kind === 'hurt') {
      this._tone({ type: 'triangle', freq: 190 * p, freqEnd: 70, dur: 0.18, gain: 0.4, dest });
      this._noise({ dur: 0.12, type: 'lowpass', freq: 900 * p, freqEnd: 200, q: 0.7, gain: 0.4, dest });
      return;
    }
    // armor (boss): thump + triangle body + band-passed noise + ring partials (ring capped at 250 ms)
    this._tone({ type: 'sine', freq: (heavy ? 118 : 170) * p, freqEnd: (heavy ? 38 : 58) * p, dur: heavy ? 0.22 : 0.13, gain: 0.62, dest });
    this._tone({ type: 'triangle', freq: (heavy ? 520 : 760) * p, freqEnd: 180 * p, dur: 0.07, gain: 0.22, dest });
    this._noise({ dur: heavy ? 0.16 : 0.09, type: 'lowpass', freq: (heavy ? 1400 : 2100) * p, freqEnd: 220, q: 0.8, gain: heavy ? 0.42 : 0.3, dest });
    this._noise({ dur: 0.03, type: 'highpass', freq: 3600, q: 0.5, gain: 0.18, dest });
    const ringCap = 0.25;
    [1180, 1870, 2640, 3410].forEach((f, i) => this._toneAt(t, { type: i % 2 ? 'triangle' : 'sine', freq: f * p, dur: Math.min(ringCap, 0.25 - i * 0.04), gain: 0.1 - i * 0.02, dest }));
    if (heavy) this._tone({ type: 'sine', freq: 62 * p, freqEnd: 28, dur: 0.35, gain: 0.5, dest });
  }

  // ------------------------------------------------------------------ telegraphs (4 distinct tells)
  telegraph(kind = 'sweep') {
    if (!this._ok()) return;
    if (kind === 'sweep') {
      this._noise({ dur: 0.36, type: 'bandpass', freq: 420, freqEnd: 140, q: 1.6, gain: 0.26, attack: 0.08 });
      this._tone({ type: 'sawtooth', freq: 96, freqEnd: 70, dur: 0.34, gain: 0.2, attack: 0.1 });
    } else if (kind === 'slam') {
      this._tone({ type: 'sine', freq: 58, freqEnd: 128, dur: 0.55, gain: 0.34, attack: 0.15 });
      this._tone({ type: 'triangle', freq: 116, freqEnd: 256, dur: 0.5, gain: 0.12, attack: 0.15 });
    } else if (kind === 'charge') {
      this._tone({ type: 'sawtooth', freq: 110, freqEnd: 96, dur: 0.5, gain: 0.24, attack: 0.06 });
      this._noise({ dur: 0.5, type: 'bandpass', freq: 300, q: 1.2, gain: 0.14, attack: 0.1 });
    } else if (kind === 'whirl') {
      this._noise({ dur: 0.6, type: 'highpass', freq: 1800, freqEnd: 3200, q: 0.6, gain: 0.16, attack: 0.2 });
      this._tone({ type: 'triangle', freq: 196, freqEnd: 220, dur: 0.55, gain: 0.14, attack: 0.2 });
    } else {
      this._tone({ type: 'sine', freq: 72, freqEnd: 92, dur: 0.35, gain: 0.22, attack: 0.12 });
    }
  }

  // ------------------------------------------------------------------ legacy game SFX (same names the game calls)
  swing(heavy = false) {
    this._noise({ dur: heavy ? 0.22 : 0.13, type: 'bandpass', freq: heavy ? 1300 : 2100, freqEnd: heavy ? 260 : 480, q: 1.6, gain: heavy ? 0.34 : 0.24, attack: 0.02 });
  }
  hit(heavy = false, pitch = 1) { this.hitMaterial('armor', { heavy, pitch }); }
  heavyHit(pitch = 1) { this.hitMaterial('armor', { heavy: true, pitch }); }
  thrust() {
    this._noise({ dur: 0.3, type: 'bandpass', freq: 2600, freqEnd: 320, q: 1.3, gain: 0.4, attack: 0.008 });
    this._tone({ type: 'sawtooth', freq: 180, freqEnd: 70, dur: 0.26, gain: 0.22 });
    this._noise({ dur: 0.4, type: 'highpass', freq: 3200, q: 0.6, gain: 0.12, delay: 0.03 });
  }
  sunder() {
    this._noise({ dur: 0.09, type: 'highpass', freq: 2000, q: 0.5, gain: 0.5, attack: 0.001 });
    this._tone({ type: 'square', freq: 1400, freqEnd: 220, dur: 0.09, gain: 0.2 });
    this._tone({ type: 'sine', freq: 110, freqEnd: 24, dur: 0.62, gain: 0.8, delay: 0.14 });
    this._noise({ dur: 0.55, type: 'lowpass', freq: 1300, freqEnd: 70, q: 0.7, gain: 0.7, delay: 0.14 });
    this._tone({ type: 'sine', freq: 392, freqEnd: 98, dur: 0.5, gain: 0.16, delay: 0.02 });
  }
  riposte() {
    if (!this._ok()) return;
    const dest = this._sfxGain();
    this._noise({ dur: 0.06, type: 'highpass', freq: 2600, q: 0.5, gain: 0.55, attack: 0.001 });
    [980, 1560, 2340, 3120, 4190].forEach((f, i) => this._tone({ type: i % 2 ? 'triangle' : 'sine', freq: f, dur: 0.62 - i * 0.06, gain: 0.24 - i * 0.03, attack: 0.002 }));
    this._tone({ type: 'sine', freq: 150, freqEnd: 30, dur: 0.5, gain: 0.78 });
    this._noise({ dur: 0.4, type: 'lowpass', freq: 1800, freqEnd: 110, q: 0.8, gain: 0.55 });
    this._tone({ type: 'sine', freq: 523.3, dur: 1.0, gain: 0.14, delay: 0.05 });
    this._tone({ type: 'sine', freq: 784, dur: 0.9, gain: 0.09, delay: 0.08 });
    if (this.nodes.riposteSend) {
      this._tone({ type: 'sine', freq: 150, freqEnd: 30, dur: 0.5, gain: 0.4, dest: this.nodes.riposteSend });
      this._tone({ type: 'sine', freq: 523.3, dur: 1.0, gain: 0.2, delay: 0.05, dest: this.nodes.riposteSend });
    }
    this.duck(0.18, 0.14);
  }
  cinder() {
    this._noise({ dur: 0.5, type: 'bandpass', freq: 240, freqEnd: 1500, q: 0.8, gain: 0.5, attack: 0.06 });
    this._noise({ dur: 0.7, type: 'highpass', freq: 2800, q: 0.5, gain: 0.14, attack: 0.1, delay: 0.08 });
    this._tone({ type: 'sawtooth', freq: 92, freqEnd: 46, dur: 0.55, gain: 0.34, attack: 0.04 });
  }
  lance() {
    this._noise({ dur: 0.22, type: 'bandpass', freq: 3200, freqEnd: 700, q: 2.2, gain: 0.45, attack: 0.004 });
    this._tone({ type: 'sawtooth', freq: 620, freqEnd: 140, dur: 0.26, gain: 0.22 });
    this._tone({ type: 'sine', freq: 74, freqEnd: 36, dur: 0.3, gain: 0.5 });
  }
  chain() {
    this._tone({ type: 'triangle', freq: 659, dur: 0.18, gain: 0.2 });
    this._tone({ type: 'triangle', freq: 988, dur: 0.26, gain: 0.22, delay: 0.07 });
    this._tone({ type: 'sine', freq: 1319, dur: 0.3, gain: 0.1, delay: 0.12 });
  }
  emberReady() {
    this._tone({ type: 'sine', freq: 880, dur: 0.5, gain: 0.14, attack: 0.01 });
    this._tone({ type: 'sine', freq: 1320, dur: 0.45, gain: 0.07, delay: 0.04 });
  }
  parry() {
    this.lastBell = { freq: 1568, at: this.ctx ? this.ctx.currentTime : 0 };
    if (!this._ok()) return;
    const partials = [1180, 1870, 2640, 3410, 4720];
    partials.forEach((f, i) => {
      this._tone({ type: i % 2 ? 'triangle' : 'sine', freq: f * (1 + (Math.random() - 0.5) * 0.02), dur: 0.42 - i * 0.05, gain: 0.22 - i * 0.03, attack: 0.002, send: true });
      this._tone({ type: 'sine', freq: f * 2.76, dur: 0.12, gain: 0.05, attack: 0.001 });
    });
    this._noise({ dur: 0.045, type: 'highpass', freq: 2400, q: 0.6, gain: 0.5, attack: 0.001 });
    this._tone({ type: 'sine', freq: 130, freqEnd: 60, dur: 0.12, gain: 0.3 });
    // v4: sharp bell over the chord + a ~-10.5 dB choir duck (0.30) for 0.16 s
    this._tone({ type: 'sine', freq: 1568, dur: 0.55, gain: 0.14, attack: 0.001, send: true });
    this._tone({ type: 'triangle', freq: 2349, dur: 0.3, gain: 0.06, attack: 0.001, send: true });
    this.duck(0.30, 0.16);
  }
  parryFail() { this._tone({ type: 'triangle', freq: 320, freqEnd: 140, dur: 0.12, gain: 0.25 }); this._noise({ dur: 0.08, type: 'lowpass', freq: 700, gain: 0.25 }); }
  /** v4.4 #4 PERFECT parry: a high bell slice over a low chest thump (high + low layered strike), short choir duck. */
  perfectParry() {
    this.perfectParryCount = (this.perfectParryCount || 0) + 1;
    this.lastPerfectParry = { hi: 2093, mid: 2794, lo: 104, at: this.ctx ? +this.ctx.currentTime.toFixed(3) : 0 };
    if (!this._ok()) return;
    // high: bright sharp partials (a beat brighter than the normal parry's 1568 Hz bell)
    this._tone({ type: 'sine', freq: 2093, dur: 0.34, gain: 0.16, attack: 0.001, send: true });
    this._tone({ type: 'triangle', freq: 2793.8, dur: 0.22, gain: 0.09, attack: 0.001, send: true });
    this._tone({ type: 'sine', freq: 4186, dur: 0.12, gain: 0.04, attack: 0.001 });
    this._noise({ dur: 0.035, type: 'highpass', freq: 3200, q: 0.7, gain: 0.42, attack: 0.001 });
    // low: sub thump under the ring
    this._tone({ type: 'sine', freq: 104, freqEnd: 46, dur: 0.2, gain: 0.44, attack: 0.002 });
    this._noise({ dur: 0.09, type: 'lowpass', freq: 820, freqEnd: 120, q: 0.6, gain: 0.3, attack: 0.002 });
    this.duck(0.26, 0.18);
  }
  /** v4.4 #8 MEND: warm rising triad — the same EMBER gauge spent on survival instead of a skill. */
  mend() {
    this.mendCount = (this.mendCount || 0) + 1;
    if (!this._ok()) return;
    [392, 523.3, 659.3].forEach((f, i) => this._tone({ type: 'sine', freq: f, dur: 0.5, gain: 0.14, attack: 0.02, delay: i * 0.06, send: true }));
    this._noise({ dur: 0.34, type: 'bandpass', freq: 520, freqEnd: 1500, q: 0.8, gain: 0.1, attack: 0.08 });
  }
  roll() { this._noise({ dur: 0.26, type: 'bandpass', freq: 620, freqEnd: 130, q: 1.1, gain: 0.3, attack: 0.03 }); this._tone({ type: 'sine', freq: 90, freqEnd: 50, dur: 0.12, gain: 0.22 }); }
  /** v4 dodge: low cloth-and-stone snap — short air cut + boot scuff, no tumble rumble. */
  quickstep() {
    this._noise({ dur: 0.14, type: 'bandpass', freq: 1400, freqEnd: 420, q: 1.8, gain: 0.3, attack: 0.006 });
    this._noise({ dur: 0.2, type: 'bandpass', freq: 520, freqEnd: 180, q: 1.0, gain: 0.2, attack: 0.02, delay: 0.03 });
    this._tone({ type: 'sine', freq: 96, freqEnd: 48, dur: 0.1, gain: 0.26 });
  }
  /** v4 perfect dodge: the hall holds its breath — breath/wind snap + choir duck. */
  perfectDodge() {
    this.duck(0.25, 0.2);
    this._noise({ dur: 0.32, type: 'highpass', freq: 2800, freqEnd: 900, q: 0.7, gain: 0.34, attack: 0.01 });
    this._noise({ dur: 0.5, type: 'bandpass', freq: 380, freqEnd: 120, q: 1.2, gain: 0.22, attack: 0.06, delay: 0.02 });
    this._tone({ type: 'sine', freq: 1320, dur: 0.42, gain: 0.12, attack: 0.002, send: true });
    this._tone({ type: 'sine', freq: 1760, dur: 0.36, gain: 0.08, delay: 0.03, send: true });
    this._tone({ type: 'sine', freq: 70, freqEnd: 40, dur: 0.18, gain: 0.3 });
  }
  /** v4 counter-step slash: riposte-lite — sharp steel cut, low thump and a short ring. */
  counterStep() {
    this._noise({ dur: 0.24, type: 'bandpass', freq: 3000, freqEnd: 500, q: 1.5, gain: 0.45, attack: 0.004 });
    this._tone({ type: 'sine', freq: 120, freqEnd: 42, dur: 0.3, gain: 0.55 });
    [1180, 1870, 2640].forEach((f, i) => this._tone({ type: i % 2 ? 'triangle' : 'sine', freq: f, dur: 0.34 - i * 0.05, gain: 0.16 - i * 0.03, attack: 0.001 }));
    this.duck(0.35, 0.12);
  }
  step() { this._noise({ dur: 0.05, type: 'lowpass', freq: 240, q: 0.5, gain: 0.07, dest: this.nodes.amb }); }
  leap() { this._noise({ dur: 0.22, type: 'bandpass', freq: 500, freqEnd: 1600, q: 1.4, gain: 0.3, attack: 0.015 }); this._tone({ type: 'sine', freq: 110, freqEnd: 55, dur: 0.14, gain: 0.32 }); }
  plunge() {
    this._noise({ dur: 0.2, type: 'bandpass', freq: 1900, freqEnd: 300, q: 1.2, gain: 0.35, attack: 0.01 });
    this._tone({ type: 'sine', freq: 140, freqEnd: 32, dur: 0.4, gain: 0.7, delay: 0.16 });
    this._noise({ dur: 0.3, type: 'lowpass', freq: 900, freqEnd: 120, q: 0.7, gain: 0.5, delay: 0.16 });
  }
  vault() { this._noise({ dur: 0.18, type: 'bandpass', freq: 420, freqEnd: 900, q: 1.0, gain: 0.2, attack: 0.03 }); this._noise({ dur: 0.07, type: 'lowpass', freq: 260, q: 0.6, gain: 0.22, delay: 0.36 }); }
  shatter(big = true) {
    if (!this._ok()) return;
    this._stoneBurst(this._t(), big, this._sfxGain());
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
  burnTick() { this._noise({ dur: 0.14, type: 'bandpass', freq: 2300, freqEnd: 1400, q: 0.8, gain: 0.16, attack: 0.01 }); }
  roar(opts = {}) {
    const dest = opts.dest || this._sfxGain();
    this._tone({ type: 'sawtooth', freq: 64, freqEnd: 48, dur: 0.9, gain: 0.32, attack: 0.08, dest });
    this._tone({ type: 'sawtooth', freq: 97, freqEnd: 70, dur: 0.85, gain: 0.2, attack: 0.1, detune: 12, dest });
    this._noise({ dur: 0.9, type: 'lowpass', freq: 500, freqEnd: 180, q: 0.9, gain: 0.34, attack: 0.1, dest });
  }
  slam() {
    this._tone({ type: 'sine', freq: 96, freqEnd: 24, dur: 0.6, gain: 0.75 });
    this._noise({ dur: 0.5, type: 'lowpass', freq: 1100, freqEnd: 70, q: 0.7, gain: 0.65, attack: 0.002 });
  }
  playerHurt() { this.hitMaterial('hurt'); }
  estus() {
    [523, 659, 784, 1047].forEach((f, i) => this._tone({ type: 'sine', freq: f, dur: 0.5, gain: 0.16, attack: 0.01, delay: i * 0.055 }));
    this._noise({ dur: 0.3, type: 'highpass', freq: 4200, q: 0.5, gain: 0.05, attack: 0.05 });
  }
  noStamina() { this._tone({ type: 'triangle', freq: 210, freqEnd: 150, dur: 0.09, gain: 0.16, dest: this.nodes.ui || this._sfxGain() }); }
  chargeGo() { this._noise({ dur: 0.7, type: 'bandpass', freq: 180, freqEnd: 420, q: 0.9, gain: 0.42, attack: 0.04 }); this._tone({ type: 'sine', freq: 82, freqEnd: 46, dur: 0.7, gain: 0.4, attack: 0.05 }); }
  pillarRedirect() { this.shatter(true); this._tone({ type: 'sine', freq: 220, freqEnd: 98, dur: 0.6, gain: 0.34, delay: 0.05 }); this._tone({ type: 'sine', freq: 330, freqEnd: 160, dur: 0.5, gain: 0.2, delay: 0.2 }); }
  stagger() { this._tone({ type: 'sine', freq: 196, freqEnd: 98, dur: 0.9, gain: 0.36, attack: 0.02 }); this._tone({ type: 'triangle', freq: 392, dur: 1.1, gain: 0.12, delay: 0.05 }); this._noise({ dur: 0.5, type: 'lowpass', freq: 600, freqEnd: 120, gain: 0.28 }); }
  victory() {
    [196, 261.6, 329.6, 392, 523.3].forEach((f, i) => this._tone({ type: 'sine', freq: f, dur: 2.6, gain: 0.16, attack: 0.02, delay: i * 0.12 }));
    this._tone({ type: 'sine', freq: 65.4, dur: 2.2, gain: 0.32, attack: 0.05 });
  }
  defeat() {
    this._tone({ type: 'sine', freq: 110, freqEnd: 52, dur: 2.4, gain: 0.42, attack: 0.05 });
    this._tone({ type: 'triangle', freq: 82.4, freqEnd: 41, dur: 2.6, gain: 0.25, attack: 0.1 });
    this._noise({ dur: 1.6, type: 'lowpass', freq: 300, freqEnd: 60, q: 0.6, gain: 0.2, attack: 0.2 });
  }
  uiClick() { this._tone({ type: 'triangle', freq: 660, dur: 0.06, gain: 0.12, dest: this.nodes.ui || this._sfxGain() }); }
  choirStab() {
    // riposte / finisher: bright formant chord hit
    [D3, F3, A3, 293.66].forEach((f, i) => this._tone({ type: 'sawtooth', freq: f, dur: 1.1, gain: 0.09, attack: 0.02, delay: i * 0.01, send: true }));
    this.playBell(440, 0.2);
  }
}

// ------------------------------------------------------------------ helpers (pure)
export function makeClipCurve(n = 1024) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    c[i] = a <= CLIP_KNEE ? x : Math.sign(x) * (CLIP_KNEE + (CLIP_CEIL - CLIP_KNEE) * Math.tanh((a - CLIP_KNEE) / (CLIP_CEIL - CLIP_KNEE)));
  }
  return c;
}

/** Procedural stereo impulse response: decaying noise + early reflections, low-passed ~5 kHz. */
export function makeImpulse(ctx, seconds = 1.9, tau = 0.45, lp = 5000) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    const a = 1 - Math.exp(-2 * Math.PI * lp / sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.exp(-t / tau);
      const white = Math.random() * 2 - 1;
      last += a * (white - last);                       // one-pole LP
      d[i] = last * env * 0.55;
    }
    // early reflections 12-40 ms
    for (let k = 0; k < 6; k++) {
      const idx = Math.floor((0.012 + Math.random() * 0.028) * sr);
      if (idx < len) d[idx] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.06);
    }
    // fade tail to zero
    for (let i = Math.max(0, len - 512); i < len; i++) d[i] *= (len - i) / 512;
  }
  return buf;
}

/** Measure an AudioBuffer: peak dBFS, RMS dBFS, crest dB, clipped sample count. */
export function measureBuffer(buf) {
  let peak = 0, sum = 0, clipped = 0, n = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) {
      const v = Math.abs(d[i]);
      if (v > peak) peak = v;
      if (v >= 0.999) clipped++;
      sum += d[i] * d[i]; n++;
    }
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  return {
    peak, peakDb: 20 * Math.log10(Math.max(peak, 1e-9)), rms, rmsDb: 20 * Math.log10(Math.max(rms, 1e-9)),
    crestDb: 20 * Math.log10(Math.max(peak, 1e-9) / Math.max(rms, 1e-9)), clipped, samples: n, seconds: buf.duration,
  };
}

/**
 * Offline render harness: renders a music state (with optional SFX bursts) and returns measurements.
 * usage: const m = await renderState('p2', 8, ['armor', 'stone', 'parry'])
 */
export async function renderState(state, seconds = 8, sfxCalls = [], sampleRate = 44100) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new OAC(2, Math.ceil(sampleRate * seconds), sampleRate);
  const eng = new ChoirOfAsh();
  eng.initOffline(ctx);
  eng.setMusicState(state);
  eng.scheduleOffline(seconds);
  // lay down representative one-shots near the start so the bus/limiter is exercised too
  for (const call of sfxCalls) {
    if (call === 'armor') eng.hitMaterial('armor', { heavy: true });
    else if (call === 'stone') eng.hitMaterial('stone');
    else if (call === 'wood') eng.hitMaterial('wood');
    else if (call === 'iron') eng.hitMaterial('iron');
    else if (call === 'hurt') eng.hitMaterial('hurt');
    else if (call === 'parry') eng.parry();
    else if (call === 'riposte') eng.riposte();
    else if (call === 'sunder') eng.sunder();
    else if (call === 'roar') eng.roar();
    else if (call === 'drum') { eng._drum(ctx.currentTime, 1); }
    else if (call === 'bell') eng.playBell(440, 0.3);
    else if (call === 'quickstep') eng.quickstep();
    else if (call === 'perfectdodge') eng.perfectDodge();
    else if (call === 'counterstep') eng.counterStep();
    else if (call === 'slam') eng.slam();
  }
  const rendered = await ctx.startRendering();
  const m = measureBuffer(rendered);
  m.state = state; m.sfx = sfxCalls.slice();
  return m;
}
