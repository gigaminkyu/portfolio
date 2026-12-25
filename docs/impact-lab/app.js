/* Impact Lab — demo app for hitfeel.js
 * Canvas 2D, zero dependencies. World is 1280×720, scaled to the canvas.
 */
import { HitFeel, SquashBody, Spring } from './hitfeel.js';

/* ------------------------------------------------------------------ *
 *  Constants
 * ------------------------------------------------------------------ */
const W = 1280, H = 720, GROUND = 568;
const WALL_L = 88, WALL_R = 1192;
const DUMMY_HOME = 830;
const STANDOFF_DEFAULT = 188;
const TAU = Math.PI * 2;
const GRAV = 2600;
const TELE_DUR = 0.82, STRIKE_DUR = 0.14, RECOVER_DUR = 0.42;
const REACH = 226;
const BUFFER_TIME = 0.12;        // 120 ms input buffer

const PAPER = '#F2EAD9';
const PAPER_D = '#E4D7BD';
const INK = '#17130E';
const ACCENT = '#D9381E';
const BRASS = '#B98422';
const BONE = '#FBF6EC';
const WHITE_HOT = '#FFFCF4';

const DISPLAY = '"Anton", "Impact", "Haettenschweiler", "Arial Narrow Bold", "Arial Narrow", sans-serif';
const MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

/* ------------------------------------------------------------------ *
 *  Small helpers
 * ------------------------------------------------------------------ */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function note(msg) { S.log.push(`${S.time.toFixed(2)} ${msg}`); if (S.log.length > 60) S.log.shift(); }
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t) => t * t * t;
const easeInQuad = (t) => t * t;
const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

const rgbCache = new Map();
function hexToRgb(h) {
  let c = rgbCache.get(h);
  if (!c) { const n = parseInt(h.slice(1), 16); c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; rgbCache.set(h, c); }
  return c;
}
function mixHex(a, b, t) {
  if (t <= 0) return a;
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

/* ------------------------------------------------------------------ *
 *  DOM
 * ------------------------------------------------------------------ */
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const bestEl = document.getElementById('bestVal');
const readoutEl = document.getElementById('readout');
const muteBtn = document.getElementById('muteBtn');
const abBtn = document.getElementById('abBtn');
const tuneBtn = document.getElementById('tuneBtn');
const tuneBody = document.getElementById('tuneBody');
const presetSeg = document.getElementById('presetSeg');
const layerInputs = [...document.querySelectorAll('#switches input')];
const touchButtons = [...document.querySelectorAll('#touchBar button')];

/* ------------------------------------------------------------------ *
 *  Hit-feel kit
 * ------------------------------------------------------------------ */
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const hf = new HitFeel({
  preset: 'arcade',
  groundY: GROUND,
  motionScale: reducedMotion ? 0.4 : 1,
  palette: { accent: ACCENT, ink: INK, paper: PAPER, hot: BRASS },
});

/* ------------------------------------------------------------------ *
 *  State
 * ------------------------------------------------------------------ */
const S = {
  time: 0,
  inputs: 0,
  standoff: STANDOFF_DEFAULT,
  combo: 0, comboT: 0, comboTMax: 1.75, comboPop: 1, best: 0,
  parries: 0, counters: 0, bounces: 0, walls: 0, kos: 0, hurts: 0, whiffs: 0,
  floaters: [], dust: [], embers: [], smears: [], cracks: [], scuffs: [], wallCracks: [], log: [],
  stamp: null, hintT: 7,
  flashTarget: 'dummy',
  keys: { left: false, right: false },
};

const fighter = {
  x: DUMMY_HOME - STANDOFF_DEFAULT, facing: 1,
  act: null, buffer: null, staggerT: 0,
  hp: 100, lastHurtT: -9,
  squash: new SquashBody(30, 0.32),
  recoil: new Spring(11, 0.34),
  pose: null,
};

const dummy = {
  x: DUMMY_HOME, homeX: DUMMY_HOME, h: 0, vy: 0, vx: 0,
  hp: 260, maxHp: 260, ghost: 260, ghostDelay: 0,
  phase: 'idle', timer: 2.4, teleT: 0, strikeT: 0, recT: 0, struck: false, beep2: false,
  staggerT: 0, stunned: false,
  tilt: new Spring(5.2, 0.11),
  squash: new SquashBody(24, 0.36),
  koT: 0, alpha: 1, spawnT: 1, broken: false, bounces: 0,
};

/* ------------------------------------------------------------------ *
 *  Attack table
 * ------------------------------------------------------------------ */
const ATTACKS = {
  jab:     { label: 'JAB',     weight: 'light', startup: 0.06, active: 0.05, total: 0.28, cancelAt: 0.14, dmg: 8 },
  breaker: { label: 'BREAKER', weight: 'heavy', startup: 0.22, active: 0.07, total: 0.60, cancelAt: 0.31, dmg: 30 },
  slam:    { label: 'SLAM',    weight: 'slam',  startup: 0.24, active: 0.07, total: 0.78, cancelAt: 0.56, dmg: 46 },
  parry:   { label: 'PARRY',   weight: 'parry', startup: 0.0,  active: 0.34, total: 0.50, cancelAt: 0.28, dmg: 10 },
};
const CANCEL = {
  jab: ['jab', 'breaker', 'slam', 'parry'],
  breaker: ['slam', 'jab', 'parry'],
  slam: ['parry'],
  parry: ['jab', 'breaker', 'slam', 'parry'],
};

/* ------------------------------------------------------------------ *
 *  Audio unlock (first gesture)
 * ------------------------------------------------------------------ */
let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) { hf.unlock(); return; }
  audioUnlocked = true;
  hf.unlock();
}
window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
window.addEventListener('keydown', unlockAudio, { capture: true });

/* ------------------------------------------------------------------ *
 *  UI wiring
 * ------------------------------------------------------------------ */
function syncLayerUi() {
  const L = hf.layers;
  for (const inp of layerInputs) inp.checked = !!L[inp.dataset.layer];
  const on = Object.values(L).filter(Boolean).length;
  abBtn.classList.toggle('on', on === 5);
  abBtn.classList.toggle('off', on === 0);
  abBtn.classList.toggle('mixed', on > 0 && on < 5);
  abBtn.querySelector('b').textContent = on === 5 ? 'ON' : on === 0 ? 'OFF' : 'MIXED';
  abBtn.setAttribute('aria-pressed', on === 5 ? 'true' : 'false');
  muteBtn.textContent = L.sfx ? 'SFX ON' : 'SFX OFF';
  muteBtn.setAttribute('aria-pressed', L.sfx ? 'false' : 'true');
}
for (const inp of layerInputs) {
  inp.addEventListener('change', () => {
    hf.setLayer(inp.dataset.layer, inp.checked);
    if (inp.dataset.layer === 'sfx' && inp.checked) unlockAudio();
    syncLayerUi();
  });
}
abBtn.addEventListener('click', () => {
  const allOn = Object.values(hf.layers).every(Boolean);
  hf.setAllLayers(!allOn);
  if (!allOn) unlockAudio();
  syncLayerUi();
});
muteBtn.addEventListener('click', () => {
  hf.setLayer('sfx', !hf.layers.sfx);
  if (hf.layers.sfx) unlockAudio();
  syncLayerUi();
});
presetSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-preset]');
  if (!btn) return;
  if (hf.setPreset(btn.dataset.preset)) {
    for (const b of presetSeg.querySelectorAll('button')) b.setAttribute('aria-checked', String(b === btn));
  }
});
function setTuneOpen(open) {
  tuneBody.hidden = !open;
  tuneBtn.setAttribute('aria-expanded', String(open));
}
tuneBtn.addEventListener('click', () => setTuneOpen(tuneBody.hidden));
if (window.innerWidth < 760) { setTuneOpen(false); S.hintT = 0; }
syncLayerUi();

/* ------------------------------------------------------------------ *
 *  Input
 * ------------------------------------------------------------------ */
const KEYMAP = { j: 'jab', z: 'jab', k: 'breaker', x: 'breaker', u: 'slam', ' ': 'slam', l: 'parry', c: 'parry' };
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'm') { hf.setLayer('sfx', !hf.layers.sfx); if (hf.layers.sfx) unlockAudio(); syncLayerUi(); return; }
  if (k === 'a' || k === 'arrowleft') { S.keys.left = true; e.preventDefault(); return; }
  if (k === 'd' || k === 'arrowright') { S.keys.right = true; e.preventDefault(); return; }
  const act = KEYMAP[k];
  if (act) {
    e.preventDefault();
    if (!e.repeat) tryAttack(act);
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'a' || k === 'arrowleft') S.keys.left = false;
  if (k === 'd' || k === 'arrowright') S.keys.right = false;
});
window.addEventListener('blur', () => { S.keys.left = S.keys.right = false; });

for (const btn of touchButtons) {
  const act = btn.dataset.act;
  const down = (e) => { e.preventDefault(); unlockAudio(); btn.classList.add('down'); tryAttack(act); };
  const up = () => btn.classList.remove('down');
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

function startAttack(type) {
  fighter.act = { type, t: 0, hit: false };
  fighter.buffer = null;
  fighter.slamAnchor = null;
  if (type === 'parry') hf.beep(1500, 0.035, { gain: 0.03, type: 'triangle', to: 2100 });
  else hf.playWhoosh(ATTACKS[type].weight);
  if (S.hintT > 1.2) S.hintT = 1.2;
}

function tryAttack(type) {
  const f = fighter;
  if (f.staggerT > 0.14) return false;
  S.inputs++;
  if (!f.act) { startAttack(type); return true; }
  const A = ATTACKS[f.act.type];
  if (f.act.t >= A.cancelAt && CANCEL[f.act.type].includes(type)) { startAttack(type); return true; }
  f.buffer = { type, t: BUFFER_TIME };   // buffered: fires the instant a cancel/end opens
  return false;
}

/* ------------------------------------------------------------------ *
 *  Readout (DOM)
 * ------------------------------------------------------------------ */
function setReadout(label, dmg, ev, counter) {
  const bits = [];
  bits.push(dmg > 0 ? `${dmg} DMG` : '');
  bits.push(ev.hitstop > 0 ? `HITSTOP ${Math.round(ev.hitstop)} ms` : 'HITSTOP off');
  bits.push(ev.shake > 0 ? `SHAKE ${Math.round(ev.shake)} px` : 'SHAKE off');
  bits.push(ev.zoom > 1.0005 ? `ZOOM ×${ev.zoom.toFixed(3)}` : 'ZOOM off');
  bits.push(ev.sparks > 0 ? `${ev.sparks} SPARKS` : 'FX off');
  bits.push(ev.sfx ? 'SFX on' : 'SFX off');
  readoutEl.textContent = `${counter ? 'COUNTER · ' : ''}${label} — ${bits.filter(Boolean).join(' · ')}`;
}

/* ------------------------------------------------------------------ *
 *  Effects helpers
 * ------------------------------------------------------------------ */
function addDamage(x, y, n, crit) {
  S.floaters.push({
    kind: 'dmg', x: clamp(x + rand(-12, 12), 90, 930), y, vy: -240, vx: rand(-16, 16),
    life: crit ? 0.95 : 0.78, max: crit ? 0.95 : 0.78, text: String(n), crit: !!crit,
  });
}
function addTag(x, y, text, tone) {
  for (let i = S.floaters.length - 1; i >= 0; i--) if (S.floaters[i].kind === 'tag') S.floaters.splice(i, 1);
  S.floaters.push({ kind: 'tag', x: clamp(x, 200, 880), y: clamp(y, 60, H - 60), vy: 0, vx: 0, life: 0.9, max: 0.9, text, tone });
}
function addDust(x, y, n, { dir = 0, power = 1, spread = 24 } = {}) {
  for (let i = 0; i < n; i++) {
    const l = rand(0.38, 0.72);
    S.dust.push({
      x: x + rand(-spread, spread), y: y - rand(2, 14),
      vx: dir * rand(50, 170) * power + rand(-36, 36), vy: -rand(14, 70) * power,
      r: rand(7, 17), vr: rand(24, 54), life: l, max: l, tone: Math.random() < 0.5 ? 0 : 1,
    });
  }
}
function addDustBurst(x, y, n, dir, power = 1) {
  for (let i = 0; i < n; i++) {
    const side = dir === 0 ? (i % 2 ? 1 : -1) : dir;
    const l = rand(0.45, 0.85);
    S.dust.push({
      x: x + rand(-10, 10), y: y - rand(0, 10),
      vx: side * rand(110, 330) * power + rand(-30, 30), vy: -rand(20, 140) * power,
      r: rand(8, 19), vr: rand(28, 64), life: l, max: l, tone: Math.random() < 0.5 ? 0 : 1,
    });
  }
}
function addEmbers(x, y, n) {
  for (let i = 0; i < n; i++) {
    const l = rand(0.45, 1.05);
    S.embers.push({
      x: x + rand(-18, 18), y: y + rand(-18, 18), vx: rand(-160, 160), vy: -rand(20, 190),
      life: l, max: l, s: rand(3, 7), rot: rand(0, TAU), vr: rand(-9, 9),
      color: Math.random() < 0.55 ? ACCENT : BRASS,
    });
  }
}
function addCrack(x, y, scale = 1) {
  const lines = [];
  const n = 4 + Math.floor(Math.random() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand(-0.3, 0.3) + Math.PI;
    const len = rand(26, 64) * scale;
    const pts = [[0, 0]];
    let px = 0, py = 0;
    for (let j = 1; j <= 3; j++) {
      px += (Math.cos(a) * len) / 3 + rand(-6, 6);
      py += (Math.sin(a) * len) / 3 * 0.22 + rand(-4, 4);
      pts.push([px, py]);
    }
    lines.push({ pts, w: rand(2, 4) });
  }
  const l = rand(12, 16);
  S.cracks.push({ x, y, lines, life: l, max: l, blot: rand(9, 16) * scale });
  if (S.cracks.length > 40) S.cracks.shift();
}
function addScuff(x, y, dir, len) {
  const l = rand(6, 9);
  S.scuffs.push({ x, y, dir: dir || 1, len, life: l, max: l, seed: Math.random() });
  if (S.scuffs.length > 40) S.scuffs.shift();
}
function addWallCrack(side, y) {
  const lines = [];
  for (let i = 0; i < 5; i++) {
    const pts = [[0, 0]];
    let a = rand(-1.0, 1.0) + (i % 2 ? 0.45 : -0.45);
    let px = 0, py = 0;
    for (let j = 0; j < 4; j++) {
      const seg = rand(12, 26);
      px += -side * Math.cos(a) * seg;
      py += Math.sin(a) * seg * 0.8 + rand(-6, 6);
      pts.push([px, py]);
      a += rand(-0.45, 0.45);
    }
    lines.push({ pts, w: rand(2, 3.6) });
  }
  const l = rand(12, 16);
  S.wallCracks.push({ side, y, lines, life: l, max: l });
  if (S.wallCracks.length > 16) S.wallCracks.shift();
}

/* ------------------------------------------------------------------ *
 *  Game logic
 * ------------------------------------------------------------------ */
function dummyCenter() { return [dummy.x, GROUND - dummy.h - 207]; }

function parryActive() {
  const a = fighter.act;
  return !!a && a.type === 'parry' && a.t <= ATTACKS.parry.active;
}

function spawnSmear(type) {
  const f = fighter;
  const p = computeFighterPose();
  f.pose = p;
  const dir = f.facing;
  const W = (pt) => [f.x + dir * FSC * (p.step + pt[0]), GROUND + FSC * (p.yOff + pt[1])];
  const sh = W(p.shF);
  let prev, tgt;
  if (type === 'slam') { prev = W([18, -226]); tgt = W(p.handF); }
  else {
    const am = aimLocal(f, p.yOff, type); if (type === 'breaker') am[1] -= 14;
    prev = W(p.handF); tgt = W(am);
  }
  const a0 = Math.atan2(prev[1] - sh[1], prev[0] - sh[0]);
  const a1 = Math.atan2(tgt[1] - sh[1], tgt[0] - sh[0]);
  const R = Math.max(96, Math.hypot(tgt[0] - sh[0], tgt[1] - sh[1]));

  if (type === 'jab') {
    S.smears.push({ kind: 'streak', cx: sh[0], cy: sh[1], len: R, angle: a1, t: 0, dur: 0.13, alpha: 0.78, color: INK, edge: ACCENT });
  } else if (type === 'breaker') {
    // crescent sweeping upward into the rising fist
    S.smears.push({ kind: 'arc', cx: sh[0], cy: sh[1], r0: R * 0.62, r1: R * 1.12, lo: a1, hi: a1 + 0.95, t: 0, dur: 0.18, alpha: 0.62, color: INK, edge: ACCENT });
  } else if (type === 'slam') {
    let s0 = a0, s1 = a1;
    if (s1 - s0 > Math.PI) s0 += TAU; else if (s1 - s0 < -Math.PI) s0 -= TAU;
    S.smears.push({ kind: 'arc', cx: sh[0], cy: sh[1], r0: R * 0.62, r1: R * 1.04, lo: Math.min(s0, s1), hi: Math.max(s0, s1) + 0.2, t: 0, dur: 0.22, alpha: 0.4, color: INK, edge: ACCENT });
  }
}

function applyDamage(cx, cy, dmg, crit, fx, fy) {
  const d = dummy;
  d.hp = Math.max(0, d.hp - dmg);
  d.ghostDelay = 0.38;
  addDamage(fx, fy, dmg, crit);
  if (!d.broken && d.hp > 0 && d.hp <= d.maxHp * 0.5) {
    d.broken = true;
    addTag(cx, cy - 150, 'BREAK!', 'break');
    hf.beep(240, 0.14, { gain: 0.07, type: 'sawtooth', to: 90 });
  }
  return d.hp <= 0 && d.phase !== 'ko';
}

function doHit(type) {
  const A = ATTACKS[type], f = fighter, d = dummy, dir = f.facing, w = A.weight;
  const [cx, cy] = dummyCenter();
  f.pose = computeFighterPose();                       // pose at the exact hit frame
  if (type === 'slam' && f.pose.slamContact) f.slamAnchor = f.pose.slamContact;
  let ix, iy, angle = 0;
  if (type === 'slam') { ix = f.x + dir * f.pose.fistWX; iy = GROUND + f.pose.fistWY; angle = 1.15; }
  else { ix = cx - dir * 44; iy = cy + rand(-1, 1) * (type === 'jab' ? 24 : 12); }

  const air = d.h > 3;
  note(`hit:${type}${air ? ':air' : ''} hp=${d.hp}`);
  const counter = d.phase === 'tele' || d.phase === 'strike' || d.phase === 'recover' || (d.counterWin > 0 && d.phase === 'stun');

  S.combo += 1; S.comboT = S.comboTMax; S.comboPop = 1.42;
  if (S.combo > S.best) { S.best = S.combo; bestEl.textContent = '×' + S.best; }
  if (counter) S.counters += 1;

  let dmg = A.dmg;
  if (counter) dmg = Math.round(dmg * 1.25);

  const Wt = hf.weights[w];
  const ov = counter ? {
    hitstop: Wt.hitstop * 1.3, zoomPunch: Wt.zoomPunch * 1.6, shakeAmp: Wt.shakeAmp * 1.22,
    burst: Math.round(Wt.burst * 1.5), sparks: Math.round(Wt.sparks * 1.65), sparkSpeed: Wt.sparkSpeed * 1.15,
    screenFlash: Math.min(0.72, Wt.screenFlash + 0.18), invert: Math.max(Wt.invert, 36),
    knockback: Wt.knockback * 1.12, squashTarget: Math.min(0.6, Wt.squashTarget * 1.15),
  } : null;

  S.flashTarget = 'dummy';
  const ev = hf.triggerHit({ weight: w, x: ix, y: iy, dir, angle, combo: S.combo, target: d.squash, attacker: f.squash, overrides: ov, pitch: counter ? 1.07 : 1 });

  // state + physics
  d.phase = 'stun'; d.stunned = false; d.counterWin = 0; d.teleT = 0; d.beep2 = false;
  d.staggerT = Math.max(d.staggerT, type === 'jab' ? 0.34 : type === 'breaker' ? 0.55 : 0.7);

  let tag = null;
  if (type === 'jab') {
    if (air) { d.vy = Math.max(d.vy, 340); d.vx += dir * 90; }
    else d.vx += dir * 300;
  } else if (type === 'breaker') {
    if (air) { d.vy = Math.max(d.vy, 560); d.vx += dir * 240; tag = 'JUGGLE'; }
    else { d.vy = 900; d.vx = dir * 470; d.h = Math.max(d.h, 0.01); d.bounces = 0; tag = 'LAUNCH'; }
  } else if (type === 'slam') {
    if (air) { d.vy = -1500; d.vx = dir * 240; tag = 'SPIKE'; }
    else { d.vx += dir * 340; tag = 'SLAM'; }
  }
  if (counter) tag = 'COUNTER';

  d.tilt.kick(dir * ev.knockback.x * 0.00050);

  // dust / marks
  if (type === 'slam' && !air) {
    addCrack(d.x, GROUND, 1.1);
    addDustBurst(d.x, GROUND, 14, 0, 1.25);
    addScuff(d.x, GROUND, dir, 90);
    d.tilt.kick(dir * 0.6);
  } else {
    addDust(d.x - dir * 8, GROUND, air ? 0 : 3, { dir, power: 0.55 });
    if (!air) addScuff(d.x, GROUND, dir, type === 'breaker' ? 46 : 22);
  }
  if (type !== 'jab') addEmbers(ix, iy, type === 'slam' ? 12 : 7);

  const dead = applyDamage(cx, cy, dmg, counter, ix + dir * (S.combo % 2 ? -30 : 30), iy - 24);
  if (tag) addTag(cx, cy - 142, tag, counter ? 'counter' : 'launch');
  setReadout(A.label, dmg, ev, counter);
  if (dead) doKO(dir);
}

function doParry() {
  const f = fighter, d = dummy, dir = f.facing;
  S.parries += 1;
  note('PARRY');
  S.combo += 1; S.comboT = S.comboTMax; S.comboPop = 1.48;
  if (S.combo > S.best) { S.best = S.combo; bestEl.textContent = '×' + S.best; }

  const ix = f.x + dir * 62, iy = GROUND - 148;
  const [cx, cy] = dummyCenter();
  S.flashTarget = 'dummy';
  const ev = hf.triggerHit({
    weight: 'parry', x: ix, y: iy, dir, angle: dir > 0 ? -0.82 : Math.PI + 0.82,
    combo: S.combo, target: d.squash, attacker: f.squash,
  });

  d.phase = 'stun'; d.stunned = true; d.staggerT = 1.2; d.counterWin = 1.2; d.teleT = 0; d.strikeT = 0;
  d.tilt.kick(dir * 1.5);
  d.vx = dir * 120;

  addTag(cx, cy - 146, 'PARRY!', 'parry');
  addEmbers(ix, iy, 12);
  addDust(d.x, GROUND, 4, { dir: -dir, power: 0.7 });
  const dead = applyDamage(cx, cy, 10, false, ix + dir * 22, iy - 30);
  setReadout('PARRY', 10, ev, false);
  if (dead) doKO(dir);
}

function doHurt() {
  const f = fighter, d = dummy;
  const dir = f.facing;           // dummy sits on this side of the fighter
  const hd = -dir;                // the punch travels toward the fighter
  S.combo = 0; S.comboT = 0; S.hurts += 1;
  note('HURT');
  f.hp -= 16; f.lastHurtT = S.time; f.staggerT = 0.34; f.act = null; f.buffer = null;
  f.recoil.kick(-dir * 34 * 11);
  S.flashTarget = 'fighter';
  const ev = hf.triggerHit({ weight: 'hurt', x: f.x + dir * 44, y: GROUND - 150, dir: hd, combo: 0, target: f.squash });
  addDamage(f.x + dir * 26, GROUND - 210, 16, true);
  addDust(f.x, GROUND, 4, { dir: -dir, power: 0.6 });
  setReadout('HURT', 16, ev, false);
  if (f.hp <= 0) { f.hp = 100; addTag(f.x, GROUND - 270, 'GUARD BROKEN', 'wall'); }
}

function doKO(dir) {
  const d = dummy, f = fighter;
  S.kos += 1;
  const [cx, cy] = dummyCenter();
  S.flashTarget = 'dummy';
  const ev = hf.triggerHit({ weight: 'ko', x: cx, y: cy, dir, angle: 0, combo: S.combo, target: d.squash, attacker: f.squash });
  note('KO');
  d.phase = 'ko'; d.koT = 0; d.staggerT = 0; d.stunned = false; d.teleT = 0; d.counterWin = 0;
  d.vy = Math.max(d.vy, 0) + 620; d.vx = dir * 470; d.h = Math.max(d.h, 1); d.bounces = 99;
  d.tilt.kick(dir * 2.6);
  S.stamp = { text: 'KO', t: 0, dur: 1.35 };
  addEmbers(cx, cy, 18);
  addDustBurst(d.x, GROUND, 14, dir, 1.4);
  setReadout('KO', 0, ev, false);
}

function respawnDummy() {
  const d = dummy;
  d.x = d.homeX; d.h = 0; d.vy = 0; d.vx = 0; d.hp = d.maxHp; d.ghost = d.maxHp; d.ghostDelay = 0;
  d.broken = false; d.phase = 'idle'; d.staggerT = 0; d.stunned = false; d.counterWin = 0;
  d.timer = 2.4; d.alpha = 1; d.spawnT = 0; d.tilt.reset(); d.squash.reset(); d.bounces = 0;
  d.teleT = 0; d.strikeT = 0; d.recT = 0; d.beep2 = false;
}

function groundBounce(impact) {
  const d = dummy;
  note(`BOUNCE v=${impact.toFixed(0)} x=${d.x.toFixed(0)}`);
  const dir = d.vx >= 0 ? 1 : -1;
  d.vy = Math.max(470, impact * 0.55);
  d.h = 0.01;
  d.vx *= 0.72;
  d.bounces += 1;
  d.phase = 'stun'; d.stunned = false; d.staggerT = Math.max(d.staggerT, 0.25);
  S.bounces += 1;
  S.combo += 1; S.comboT = S.comboTMax; S.comboPop = 1.34;
  if (S.combo > S.best) { S.best = S.combo; bestEl.textContent = '×' + S.best; }

  const dmg = 6;
  S.flashTarget = 'dummy';
  const ev = hf.triggerHit({
    weight: 'light', x: d.x, y: GROUND - 4, dir, angle: Math.PI / 2, combo: S.combo, target: d.squash,
    overrides: { hitstop: 42, zoomPunch: 0.018, shakeAmp: 10, screenFlash: 0.08, sparks: 6, debris: 0, burst: 52, burstDur: 100, flash: 0.08, knockback: 0 },
  });
  d.tilt.kick(dir * 0.6);
  addTag(d.x, GROUND - 322, 'BOUNCE', 'bounce');
  addCrack(d.x, GROUND, 0.75);
  addDustBurst(d.x, GROUND, 10, 0, 0.9);
  addEmbers(d.x, GROUND - 10, 5);
  addScuff(d.x, GROUND, dir, 60);
  const dead = applyDamage(d.x, GROUND - 207, dmg, false, d.x + (S.combo % 2 ? -34 : 34), GROUND - 104);
  setReadout('BOUNCE', dmg, ev, false);
  if (dead) doKO(dir);
}

function wallSplat(side) {
  const d = dummy;
  note(`WALLSPLAT side=${side} h=${d.h.toFixed(0)}`);
  S.walls += 1;
  S.combo += 1; S.comboT = S.comboTMax; S.comboPop = 1.36;
  if (S.combo > S.best) { S.best = S.combo; bestEl.textContent = '×' + S.best; }
  const cy = GROUND - d.h - 207;
  const wallX = side > 0 ? WALL_R : WALL_L;
  d.vx = -side * Math.max(300, Math.abs(d.vx) * 0.55);
  d.vy = Math.max(d.vy * 0.5 + 140, 300);
  d.h = Math.max(d.h, 0.01);
  d.bounces = 0; d.phase = 'stun'; d.staggerT = Math.max(d.staggerT, 0.35); d.stunned = false;
  S.flashTarget = 'dummy';
  const ev = hf.triggerHit({
    weight: 'heavy', x: wallX - side * 10, y: cy, dir: -side, angle: side > 0 ? Math.PI - 0.35 : 0.35, combo: S.combo,
    overrides: { hitstop: 115, zoomPunch: 0.032, shakeAmp: 15, screenFlash: 0.24, burst: 76, sparks: 12, debris: 8, flash: 0.1, knockback: 0 },
  });
  d.tilt.kick(-side * 1.6);
  addWallCrack(side, cy);
  addDustBurst(wallX - side * 16, cy, 12, -side, 1.1);
  addTag(wallX - side * 110, cy - 100, 'WALL SPLAT', 'wall');
  addScuff(wallX - side * 70, GROUND, -side, 60);
  const dead = applyDamage(d.x, cy, 8, true, d.x - side * 4, cy - 34);
  setReadout('WALL SPLAT', 8, ev, true);
  if (dead) doKO(-side);
}

function startTele() {
  const d = dummy;
  note(`tele x=${d.x.toFixed(0)} fx=${fighter.x.toFixed(0)}`);
  d.phase = 'tele'; d.teleT = 0; d.beep2 = false;
  hf.beep(760, 0.05, { gain: 0.045, type: 'square' });
  if (S.hintT > 1.2) S.hintT = 1.2;
}

function resolveDummyStrike() {
  const d = dummy, f = fighter;
  const dist = Math.abs(f.x - d.x);
  note(`strike dist=${dist.toFixed(0)} parryActive=${parryActive()} act=${f.act ? f.act.type + ':' + f.act.t.toFixed(2) : 'none'}`);
  if (dist > REACH) { S.whiffs += 1; return; }   // stepped out of range
  if (parryActive()) doParry();
  else doHurt();
}

function wallCheck() {
  const d = dummy;
  const half = 62;
  let side = 0;
  if (d.x > WALL_R - half) { d.x = WALL_R - half; side = 1; }
  else if (d.x < WALL_L + half) { d.x = WALL_L + half; side = -1; }
  if (!side) return;
  if (d.phase === 'ko') { d.vx *= -0.3; return; }
  if (Math.abs(d.vx) > 120) wallSplat(side);
  else d.vx = 0;
}

/* ------------------------------------------------------------------ *
 *  Update
 * ------------------------------------------------------------------ */
function updateGame(dt) {
  S.time += dt;
  const f = fighter, d = dummy;

  // stance: A / D step in / out
  const stepDir = (S.keys.right ? 1 : 0) - (S.keys.left ? 1 : 0);
  if (stepDir) S.standoff = clamp(S.standoff - stepDir * 150 * dt, 158, 252);

  // combo timer
  if (S.combo > 0) { S.comboT -= dt; if (S.comboT <= 0) { S.combo = 0; S.comboT = 0; } }
  S.comboPop += (1 - S.comboPop) * Math.min(1, dt * 16);
  if (S.hintT > 0) S.hintT -= dt;

  // ---- fighter
  f.staggerT = Math.max(0, f.staggerT - dt);
  f.squash.update(dt); f.recoil.update(dt);
  if (S.time - f.lastHurtT > 2.4 && f.hp < 100) f.hp = Math.min(100, f.hp + 12 * dt);

  if (f.buffer) { f.buffer.t -= dt; if (f.buffer.t <= 0) f.buffer = null; }
  if (f.act) {
    const A = ATTACKS[f.act.type];
    f.act.t += dt;
    if (f.act.type !== 'parry' && !f.act.hit && f.act.t >= A.startup) {
      f.act.hit = true;
      spawnSmear(f.act.type);
      doHit(f.act.type);
    }
    if (f.act) {
      if (f.buffer && f.act.t >= A.cancelAt && CANCEL[f.act.type].includes(f.buffer.type)) {
        startAttack(f.buffer.type);
      } else if (f.act.t >= A.total) {
        f.act = null;
        if (f.buffer) startAttack(f.buffer.type);
      }
    }
  }

  // facing (only when free) + auto spacing
  const dx = d.x - f.x;
  if (!f.act && Math.abs(dx) > 24) f.facing = dx >= 0 ? 1 : -1;
  if (d.phase !== 'ko' || d.koT < 0.25) {
    const targetX = clamp(d.x - f.facing * (S.standoff - (d.h > 2 ? 14 : 0)), WALL_L + 46, WALL_R - 46);
    const want = targetX - f.x;
    f.x += clamp(want * Math.min(1, dt * 9), -1200 * dt, 1200 * dt);
  }

  // ---- dummy timers
  d.tilt.update(dt); d.squash.update(dt);
  if (d.spawnT < 1) d.spawnT = Math.min(1, d.spawnT + dt * 4.5);
  if (d.counterWin > 0) d.counterWin -= dt;
  if (d.ghostDelay > 0) d.ghostDelay -= dt;
  else if (d.ghost > d.hp) d.ghost = Math.max(d.hp, d.ghost - d.maxHp * 0.9 * dt);

  if (d.phase === 'ko') {
    d.koT += dt;
    d.alpha = 1 - clamp((d.koT - 0.1) / 0.5, 0, 1);
    updateDummyPhysics(dt);
    if (d.koT >= 1.9) respawnDummy();
  } else {
    if (d.staggerT > 0) d.staggerT = Math.max(0, d.staggerT - dt);
    updateDummyPhysics(dt);

    if (d.phase === 'stun' && d.staggerT <= 0 && d.h <= 0.01) {
      d.phase = 'idle'; d.stunned = false; d.counterWin = 0;
      d.timer = 0.85 + Math.random() * 0.75;
    }
    if (d.phase === 'idle') {
      if (d.h <= 0.01) {
        d.timer -= dt;
        if (d.timer <= 0) startTele();
      }
    } else if (d.phase === 'tele') {
      d.teleT += dt;
      if (!d.beep2 && d.teleT >= TELE_DUR * 0.58) { d.beep2 = true; hf.beep(1040, 0.045, { gain: 0.05, type: 'square' }); }
      if (d.teleT >= TELE_DUR) { d.phase = 'strike'; d.strikeT = 0; d.struck = false; }
    } else if (d.phase === 'strike') {
      d.strikeT += dt;
      if (!d.struck && d.strikeT >= 0.055) { d.struck = true; resolveDummyStrike(); }
      if (d.phase === 'strike' && d.strikeT >= STRIKE_DUR) { d.phase = 'recover'; d.recT = 0; }
    } else if (d.phase === 'recover') {
      d.recT += dt;
      if (d.recT >= RECOVER_DUR) { d.phase = 'idle'; d.timer = 1.35 + Math.random() * 1.0; }
    }
  }

  // ---- effects
  for (let i = S.floaters.length - 1; i >= 0; i--) {
    const fl = S.floaters[i];
    fl.life -= dt;
    if (fl.life <= 0) { S.floaters.splice(i, 1); continue; }
    if (fl.kind === 'dmg') { fl.vy += 420 * dt; fl.x += fl.vx * dt; fl.y += fl.vy * dt; }
    else fl.y -= 24 * dt;
  }
  for (let i = S.dust.length - 1; i >= 0; i--) {
    const p = S.dust[i];
    p.life -= dt;
    if (p.life <= 0) { S.dust.splice(i, 1); continue; }
    const dg = Math.exp(-3.2 * dt);
    p.vx *= dg; p.vy *= dg;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.r += p.vr * dt; p.vr *= Math.exp(-2.2 * dt);
  }
  for (let i = S.embers.length - 1; i >= 0; i--) {
    const e = S.embers[i];
    e.life -= dt;
    if (e.life <= 0) { S.embers.splice(i, 1); continue; }
    e.vy -= 150 * dt; e.vx *= Math.exp(-1.6 * dt);
    e.x += e.vx * dt; e.y += e.vy * dt; e.rot += e.vr * dt;
  }
  for (let i = S.smears.length - 1; i >= 0; i--) {
    S.smears[i].t += dt;
    if (S.smears[i].t >= S.smears[i].dur) S.smears.splice(i, 1);
  }
  for (const key of ['cracks', 'scuffs', 'wallCracks']) {
    const arr = S[key];
    for (let i = arr.length - 1; i >= 0; i--) { arr[i].life -= dt; if (arr[i].life <= 0) arr.splice(i, 1); }
  }
  if (S.stamp) { S.stamp.t += dt; if (S.stamp.t >= S.stamp.dur) S.stamp = null; }

  // pose for next render (and for the next spawnSmear)
  f.pose = computeFighterPose();
}

function updateDummyPhysics(dt) {
  const d = dummy;
  const air = d.h > 0 || d.vy > 0;
  if (air) {
    d.vy -= GRAV * dt;
    d.h += d.vy * dt;
    d.x += d.vx * dt;
    d.vx *= Math.exp(-0.35 * dt);
    wallCheck();
    if (d.h <= 0) {
      d.h = 0;
      if (d.phase === 'ko') { d.vy = 0; d.vx *= 0.4; }
      else if (d.vy < -430 && d.bounces < 3) {
        groundBounce(-d.vy);
      } else {
        d.vy = 0; d.bounces = 0;
        addDustBurst(d.x, GROUND, 6, 0, 0.7);
        d.squash.kick(-0.12, 0.1);
        if (d.phase === 'stun' && d.staggerT > 0.12) d.staggerT = 0.12;
      }
    }
  } else {
    if (Math.abs(d.vx) > 0.5) {
      const sgn = Math.sign(d.vx);
      const nv = Math.abs(d.vx) - 2300 * dt;
      d.vx = nv > 0 ? sgn * nv : 0;
      d.x += d.vx * dt;
      if (Math.abs(d.vx) > 200 && Math.random() < dt * 30) addDust(d.x, GROUND, 1, { dir: -sgn, power: 0.4 });
      wallCheck();
    } else d.vx = 0;
    // rail return when the combo has fully ended
    if (d.phase === 'idle' && S.combo === 0 && Math.abs(d.homeX - d.x) > 1) {
      d.x += clamp(d.homeX - d.x, -240 * dt, 240 * dt);
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Fighter pose (local coords, facing right; flipped at draw time)
 * ------------------------------------------------------------------ */
const FSC = 1.15;                               // fighter draw scale (pose units → world units)
const ARM = { upper: 46, fore: 48, reach: 90 };  // reach = upper + fore − 4: elbows never lock straight

/** Two-bone arm IK: clamp the glove to arm reach and place the elbow. */
function ikArm(sh, hand, bend = 1) {
  let dx = hand[0] - sh[0], dy = hand[1] - sh[1];
  let d = Math.hypot(dx, dy);
  if (d < 1e-3) { dx = 0.01; dy = 0; d = 0.01; }
  const r = Math.min(d, ARM.reach);
  const ux = dx / d, uy = dy / d;
  const a = (ARM.upper * ARM.upper - ARM.fore * ARM.fore + r * r) / (2 * r);
  const h = Math.sqrt(Math.max(0, ARM.upper * ARM.upper - a * a));
  return {
    elbow: [sh[0] + ux * a - uy * h * bend, sh[1] + uy * a + ux * h * bend],
    hand: [sh[0] + ux * r, sh[1] + uy * r],
    clamped: d > ARM.reach + 0.5,
  };
}

/** Rotate a torso-local point around the hip by (lean, torsoX) — same math the renderer uses. */
function torsoRot(lean, torsoX) {
  const hip = [0, -84];
  const c = Math.cos(lean), s = Math.sin(lean);
  return (x, y) => {
    const dx = x - hip[0], dy = y - hip[1];
    return [hip[0] + torsoX + dx * c - dy * s, hip[1] + dx * s + dy * c];
  };
}

/** Solve both arms for a pose and record where the lead fist really lands (world units). */
function finishPose(p) {
  if (!p.step) p.step = 0;
  const rot = torsoRot(p.lean, p.torsoX);
  p.shR = rot(-16, -140); p.shF = rot(30, -142);
  const fr = ikArm(p.shF, p.front, 1);
  const rr = ikArm(p.shR, p.rear, 1);
  p.elbowF = fr.elbow; p.handF = fr.hand; p.handFClamped = fr.clamped;
  p.elbowR = rr.elbow; p.handR = rr.hand; p.handRClamped = rr.clamped;
  p.fistWX = FSC * (p.step + p.handF[0]);     // relative to fighter x, in facing direction
  p.fistWY = FSC * (p.yOff + p.handF[1]);     // relative to GROUND
  return p;
}

/** Desired contact point on the dummy, converted into pose space (pre-1.15 scale). */
function aimLocal(f, yOff, type) {
  const d = dummy, dir = f.facing;
  const cx = d.x, cy = GROUND - d.h - 207;
  const wx = cx - dir * (type === 'slam' ? 34 : 40);
  const wy = cy - (type === 'slam' ? 52 : 4);
  const lx = (wx - f.x) * dir / FSC;
  const ly = (wy - GROUND) / FSC - yOff;
  return [lx, ly];
}

/* SLAM contact solve: the fighter leaps so the hammer-fist meets the dummy's
 * upper face at full (but not locked) arm reach. The bigger the dummy's height
 * (air spike), the higher the leap — the pose itself is the same. */
function slamContact(f) {
  const d = dummy, dir = f.facing;
  const cx = d.x, cy = GROUND - d.h - 207;
  const wx = cx - dir * 34, wy = cy - 52;
  const ax = (wx - f.x) * dir / FSC;      // pose-space x without the lunge step
  const ay = (wy - GROUND) / FSC;         // pose-space y without yOff
  const step = 18, lean = 0.34, torsoX = 20;
  const sh = torsoRot(lean, torsoX)(30, -142);
  const R = ARM.reach - 4;
  const dx = clamp(ax - step - sh[0], -(R - 8), R - 8);
  const hUp = Math.sqrt(Math.max(0, R * R - dx * dx));
  const jump = clamp(-(ay - sh[1]) - hUp, 0, 300);
  const yOff = -jump;
  return {
    step, lean, torsoX, jump, yOff,
    hand: [ax - step, ay - yOff],          // pose-space fist target at contact
    rear: [-36, -124],
  };
}

function computeFighterPose() {
  const f = fighter, t = S.time;
  const bob = Math.sin(t * 2.6) * 2.2;
  const restF = [70, -148 + bob], restR = [24, -170 + bob];
  const p = {
    yOff: 0, lean: 0, torsoX: 0, step: 0,
    front: [restF[0], restF[1]], rear: [restR[0], restR[1]],
    frontFoot: [42, -6], rearFoot: [-46, -6], guard: 0,
  };
  if (f.staggerT > 0) {
    const k = clamp(f.staggerT / 0.34, 0, 1);
    p.lean = -0.3 * k; p.torsoX = -18 * k;
    p.front = [44, -116]; p.rear = [4, -114]; p.rearFoot = [-54, -6];
    return finishPose(p);
  }
  const act = f.act;
  if (!act) return finishPose(p);

  const A = ATTACKS[act.type], tt = act.t;
  if (act.type === 'jab') {
    const coil = [34, -150];
    if (tt < A.startup) {
      const u = easeOutQuad(clamp(tt / A.startup, 0, 1));
      p.front = mix2(restF, coil, u); p.lean = -0.08 * u; p.torsoX = -5 * u; p.rear = mix2(restR, [4, -132], u);
    } else {
      const aim = aimLocal(f, 0, 'jab');
      const e = easeOutCubic(clamp((tt - A.startup) / 0.055, 0, 1));
      const b = easeInOutCubic(clamp((tt - A.startup - 0.08) / (A.total - A.startup - 0.08), 0, 1));
      p.front = mix2(mix2(coil, aim, e), restF, b);
      p.lean = -0.08 + 0.24 * e - 0.16 * b;
      p.torsoX = -5 + 21 * e - 16 * b;
      p.step = 10 * e * (1 - b);
      p.rear = mix2([4, -132], [0, -124], e);
      p.frontFoot = [42 + 14 * e * (1 - b), -6];
    }
  } else if (act.type === 'breaker') {
    const coil = [14, -96];
    if (tt < A.startup) {
      const u = easeInOutCubic(clamp(tt / A.startup, 0, 1));
      p.front = mix2(restF, coil, u); p.rear = mix2(restR, [0, -120], u);
      p.lean = 0.17 * u; p.torsoX = -8 * u; p.yOff = 12 * u;
      p.frontFoot = [38, -6]; p.rearFoot = [-48, -6];
    } else {
      const aim = aimLocal(f, 0, 'breaker'); aim[1] -= 14;
      const e = easeOutCubic(clamp((tt - A.startup) / 0.06, 0, 1));
      const b = easeInOutCubic(clamp((tt - A.startup - 0.09) / (A.total - A.startup - 0.09), 0, 1));
      p.front = mix2(mix2(coil, aim, e), restF, b);
      p.lean = 0.17 - 0.44 * e + 0.27 * b;
      p.torsoX = -8 + 36 * e - 28 * b;
      p.yOff = 12 - 24 * e + 12 * b;
      p.step = 14 * e * (1 - b);
      p.rear = mix2([0, -120], [-4, -108], e);
      p.frontFoot = [42 + 12 * e * (1 - b), -6];
    }
  } else if (act.type === 'slam') {
    const c = slamContact(f);
    p.slamContact = c;
    if (tt < A.startup) {
      const u = clamp(tt / A.startup, 0, 1);
      const crouch = 9 * Math.sin(Math.PI * clamp(u / 0.2, 0, 1));
      const rise = easeOutCubic(clamp((u - 0.1) / 0.9, 0, 1));     // explosive leap, apex at contact
      const wind = easeOutCubic(clamp(u / 0.5, 0, 1));             // arms wind up overhead
      const swing = easeInCubic(clamp((u - 0.58) / 0.42, 0, 1));   // hammer comes down over the last ~0.1 s
      p.yOff = -c.jump * rise + crouch;
      p.lean = lerp(-0.22 * wind, c.lean, swing);
      p.torsoX = lerp(-6 * wind, c.torsoX, swing);
      p.step = lerp(2 * wind, c.step, swing);
      p.front = mix2(mix2(restF, [18, -226], wind), c.hand, swing);
      p.rear = mix2(mix2(restR, [10, -168], wind), c.rear, swing);
      p.frontFoot = mix2([30, -6 - 16 * wind], [58, -6], swing);
      p.rearFoot = mix2([-34, -6 - 8 * wind], [-52, -6], swing);
    } else {
      const a = f.slamAnchor || c;
      const k = tt - A.startup;
      const fall = easeInQuad(clamp(k / 0.14, 0, 1));               // drop back to the floor
      p.yOff = a.yOff * (1 - fall);
      const b = easeInOutCubic(clamp((k - 0.12) / (A.total - A.startup - 0.12), 0, 1));
      p.front = mix2(a.hand, restF, b);
      p.rear = mix2(a.rear, restR, b);
      p.lean = lerp(a.lean, 0, b);
      p.torsoX = lerp(a.torsoX, 0, b);
      p.step = lerp(a.step, 0, b);
      p.frontFoot = mix2([58, -6], [42, -6], b); p.rearFoot = [-52, -6];
    }
  } else if (act.type === 'parry') {
    const g = [36, -170], r = [16, -140];
    if (tt < A.active) {
      const e = easeOutCubic(clamp(tt / 0.05, 0, 1));
      const fade = clamp((A.active - tt) / 0.06, 0, 1);
      p.front = mix2(restF, g, e); p.rear = mix2(restR, r, e);
      p.lean = -0.1 * e; p.torsoX = -4 * e; p.yOff = 5 * e;
      p.guard = e * fade;
    } else {
      const b = easeInOutCubic(clamp((tt - A.active) / (A.total - A.active), 0, 1));
      p.front = mix2(g, restF, b); p.rear = mix2(r, restR, b);
      p.lean = -0.1 * (1 - b); p.yOff = 5 * (1 - b);
    }
  }
  return finishPose(p);
}

/* ------------------------------------------------------------------ *
 *  Render
 * ------------------------------------------------------------------ */
let SCALE = 1, DPR = 1;

function resize() {
  const cw = canvas.clientWidth || 640;
  DPR = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(cw * DPR);
  const h = Math.round((cw * 9 / 16) * DPR);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  SCALE = w / W;
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);

function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); }

function drawBackdrop() {
  ctx.fillStyle = PAPER;
  ctx.fillRect(-500, -500, W + 1000, H + 1000);

  // ghost wordmark printed on the wall
  ctx.save();
  ctx.font = `400 196px ${DISPLAY}`;
  ctx.fillStyle = 'rgba(23,19,14,0.055)';
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('IMPACT', 110, 306);
  ctx.restore();

  // vermilion training disc
  ctx.fillStyle = ACCENT;
  circle(905, 318, 238); ctx.fill();
  // target print on the disc
  ctx.strokeStyle = 'rgba(251,246,236,0.55)'; ctx.lineWidth = 3;
  circle(905, 318, 150); ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(905 - 190, 318); ctx.lineTo(905 + 190, 318); ctx.moveTo(905, 318 - 190); ctx.lineTo(905, 318 + 190); ctx.stroke();
  // ink arc accent on disc edge
  ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(905, 318, 264, -0.62, 0.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(905, 318, 264, 2.5, 2.9); ctx.stroke();

  // wall seams
  ctx.strokeStyle = 'rgba(23,19,14,0.07)'; ctx.lineWidth = 2;
  for (const x of [300, 1120]) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, GROUND); ctx.stroke(); }

  // top ruler
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(WALL_L, 58); ctx.lineTo(WALL_R, 58); ctx.stroke();
  ctx.font = `11px ${MONO}`; ctx.fillStyle = 'rgba(23,19,14,0.55)';
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  let idx = 0;
  for (let x = WALL_L; x <= WALL_R + 1; x += 32, idx++) {
    const major = idx % 5 === 0;
    ctx.beginPath(); ctx.moveTo(x, 58); ctx.lineTo(x, major ? 70 : 64); ctx.stroke();
    if (major && idx > 0 && idx < 30) ctx.fillText(String(idx / 5).padStart(2, '0'), x, 74);
  }

  // arena walls
  ctx.fillStyle = INK;
  ctx.fillRect(WALL_L - 16, 58, 16, GROUND - 58);
  ctx.fillRect(WALL_R, 58, 16, GROUND - 58);
  ctx.fillStyle = ACCENT;
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(WALL_L - 16, GROUND - 22 - i * 18, 16, 8);
    ctx.fillRect(WALL_R, GROUND - 22 - i * 18, 16, 8);
  }

  // floor
  ctx.fillStyle = PAPER_D;
  ctx.fillRect(-500, GROUND, W + 1000, H - GROUND + 500);
  ctx.strokeStyle = 'rgba(23,19,14,0.08)'; ctx.lineWidth = 2;
  for (const y of [GROUND + 40, GROUND + 90, GROUND + 152]) {
    ctx.beginPath(); ctx.moveTo(-500, y); ctx.lineTo(W + 500, y); ctx.stroke();
  }
  for (const x of [WALL_L, 430, 640, 850, WALL_R]) {
    ctx.beginPath(); ctx.moveTo(x, GROUND); ctx.lineTo(x + (x - 640) * 0.3, H + 200); ctx.stroke();
  }
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(WALL_L - 16, GROUND); ctx.lineTo(WALL_R + 16, GROUND); ctx.stroke();
}

function drawDecals() {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // floor cracks
  for (const c of S.cracks) {
    const a = Math.min(1, (c.max - c.life) * 8) * clamp(c.life / 2.4, 0, 1);
    ctx.save(); ctx.translate(c.x, c.y); ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(23,19,14,0.20)';
    ctx.beginPath(); ctx.ellipse(0, 2, c.blot * 2.4, c.blot * 0.5, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = INK;
    for (const ln of c.lines) {
      ctx.lineWidth = ln.w; ctx.beginPath();
      ln.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke();
    }
    ctx.restore();
  }
  // sliding scuffs
  for (const s of S.scuffs) {
    const a = Math.min(1, (s.max - s.life) * 6) * clamp(s.life / 2.5, 0, 1);
    ctx.save(); ctx.globalAlpha = a * 0.5; ctx.strokeStyle = INK; ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const y = s.y + 8 + i * 7 + (s.seed * 6);
      const l = s.len * (0.6 + 0.4 * Math.sin(s.seed * 40 + i * 2));
      ctx.beginPath(); ctx.moveTo(s.x - s.dir * l * 0.5, y); ctx.lineTo(s.x + s.dir * l * 0.5, y); ctx.stroke();
    }
    ctx.restore();
  }
  // wall cracks
  for (const w of S.wallCracks) {
    const a = Math.min(1, (w.max - w.life) * 8) * clamp(w.life / 2.4, 0, 1);
    const wx = w.side > 0 ? WALL_R - 2 : WALL_L + 2;
    ctx.save(); ctx.translate(wx, w.y); ctx.globalAlpha = a; ctx.strokeStyle = INK;
    for (const ln of w.lines) {
      ctx.lineWidth = ln.w; ctx.beginPath();
      ln.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke();
    }
    ctx.fillStyle = ACCENT;
    ctx.fillRect(w.side > 0 ? -10 : 0, -3, 10, 6);
    ctx.restore();
  }
}

function drawShadows() {
  const f = fighter, d = dummy;
  ctx.fillStyle = 'rgba(23,19,14,0.16)';
  const fStep = f.facing * FSC * ((f.pose && f.pose.step) || 0);
  ctx.beginPath(); ctx.ellipse(f.x + f.recoil.x + fStep, GROUND + 4, 68, 10, 0, 0, TAU); ctx.fill();
  if (d.alpha > 0.05) {
    const k = clamp(1 - d.h / 560, 0.35, 1);
    ctx.fillStyle = `rgba(23,19,14,${0.2 * k * d.alpha})`;
    ctx.beginPath(); ctx.ellipse(d.x, GROUND + 4, 76 * k, 11 * k, 0, 0, TAU); ctx.fill();
  }
}

function dummyArmExt() {
  const d = dummy;
  if (d.phase === 'tele') return -0.1 - 0.05 * Math.sin(S.time * 46) * (d.teleT / TELE_DUR);
  if (d.phase === 'strike') return easeOutCubic(clamp(d.strikeT / 0.07, 0, 1));
  if (d.phase === 'recover') return 1 - easeInOutCubic(clamp(d.recT / 0.3, 0, 1));
  return 0;
}

const CRACKS = [
  [[40, -16], [56, -28], [64, -50], [84, -56], [88, -74]],
  [[-42, 12], [-58, 28], [-52, 46], [-68, 62], [-62, 82]],
  [[8, 42], [20, 60], [6, 72], [-12, 84], [-10, 104]],
];

function drawDummy() {
  const d = dummy;
  if (d.alpha <= 0.01) return;
  ctx.save();
  ctx.translate(d.x, GROUND);
  if (d.spawnT < 1) { const s = 0.55 + 0.45 * easeOutCubic(d.spawnT); ctx.scale(s, s); }
  ctx.globalAlpha = d.alpha;

  // base plate (stays flat on the floor)
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-78, 0); ctx.lineTo(-46, -24); ctx.lineTo(46, -24); ctx.lineTo(78, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = ACCENT; ctx.fillRect(-24, -15, 48, 6);
  ctx.fillStyle = BONE;
  ctx.fillRect(-54, -12, 6, 6); ctx.fillRect(48, -12, 6, 6);

  ctx.save();
  ctx.translate(0, -12); ctx.rotate(d.tilt.x); ctx.translate(0, 12);

  // post + coil slashes
  ctx.fillStyle = INK; ctx.fillRect(-13, -136, 26, 114);
  ctx.strokeStyle = BONE; ctx.lineWidth = 4; ctx.lineCap = 'butt';
  for (const cy of [-42, -60, -78]) { ctx.beginPath(); ctx.moveTo(-13, cy); ctx.lineTo(13, cy + 6); ctx.stroke(); }
  // collar
  ctx.fillStyle = INK; rr(-28, -148, 56, 20, 5); ctx.fill();

  // pennant flag (bone so it reads over the vermilion disc)
  const wave = Math.sin(S.time * 5.4) * 5;
  ctx.fillStyle = INK; ctx.fillRect(21, -338, 5, 62);
  ctx.fillStyle = BONE; ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(26, -336); ctx.quadraticCurveTo(48, -332 + wave, 66, -322 + wave); ctx.lineTo(26, -306); ctx.closePath(); ctx.fill(); ctx.stroke();

  // body (squash around centre y = -207)
  const flRaw = S.flashTarget === 'dummy' ? hf.flash : 0;
  const fl = flRaw > 0.42 ? 1 : 0;   // crisp silhouette flash, not a slow gray fade
  const bodyCol = fl ? WHITE_HOT : INK;
  const paperCol = fl ? INK : BONE;
  const ringCol = fl ? INK : (d.broken ? ACCENT : PAPER);
  const cy0 = -207;
  ctx.save();
  ctx.translate(0, cy0); ctx.scale(d.squash.scaleX, d.squash.scaleY); ctx.translate(0, -cy0);

  ctx.fillStyle = bodyCol; rr(-60, -284, 120, 154, 9); ctx.fill();
  // top serial plate
  ctx.fillStyle = paperCol; ctx.fillRect(-46, -274, 30, 5); ctx.fillRect(34, -274, 12, 5);
  // target face
  ctx.fillStyle = paperCol; circle(0, cy0, 43); ctx.fill();
  ctx.fillStyle = ringCol; circle(0, cy0, 27); ctx.fill();
  ctx.fillStyle = paperCol; circle(0, cy0, 10); ctx.fill();
  ctx.strokeStyle = paperCol; ctx.lineWidth = 5; ctx.lineCap = 'butt';
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 48, cy0 + Math.sin(a) * 48);
    ctx.lineTo(Math.cos(a) * 57, cy0 + Math.sin(a) * 57);
    ctx.stroke();
  }
  // corner bolts
  ctx.fillStyle = paperCol;
  for (const [bx, by] of [[-47, -269], [47, -269], [-47, -145], [47, -145]]) ctx.fillRect(bx - 4, by - 4, 8, 8);
  // armour cracks by damage
  const ratio = d.hp / d.maxHp;
  const nCracks = ratio < 0.25 ? 3 : ratio < 0.5 ? 2 : ratio < 0.75 ? 1 : 0;
  ctx.strokeStyle = fl > 0.5 ? INK : BONE; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (let i = 0; i < nCracks; i++) {
    ctx.beginPath();
    CRACKS[i].forEach((p, j) => (j ? ctx.lineTo(p[0], cy0 + p[1] + 0) : ctx.moveTo(p[0], cy0 + p[1])));
    ctx.stroke();
  }
  ctx.restore();

  // piston arm (aims at the fighter)
  {
    const side = Math.sign(fighter.x - d.x) || -1;
    const ext = dummyArmExt();
    const sh = [side * 58, -215];
    const len = 6 + ext * 140;
    const jitter = d.phase === 'tele' ? Math.sin(S.time * 46) * 1.6 : 0;
    const fist = [sh[0] + side * len, sh[1] + jitter];
    ctx.strokeStyle = INK; ctx.lineWidth = 20; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sh[0], sh[1]); ctx.lineTo(fist[0], fist[1]); ctx.stroke();
    ctx.fillStyle = INK; rr(side > 0 ? 48 : -76, -234, 28, 38, 5); ctx.fill();
    ctx.save(); ctx.translate(fist[0], fist[1]);
    ctx.fillStyle = ACCENT; rr(-22, -22, 44, 44, 8); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 3; rr(-22, -22, 44, 44, 8); ctx.stroke();
    ctx.fillStyle = BONE; ctx.fillRect(side > 0 ? 10 : -18, -16, 8, 32);
    ctx.restore();
  }

  ctx.restore(); // tilt

  // stun orbit (after parry)
  if (d.stunned) {
    const a0 = S.time * 7;
    ctx.fillStyle = ACCENT;
    for (let i = 0; i < 3; i++) {
      const a = a0 + (i * TAU) / 3;
      circle(Math.cos(a) * 34, -352 + Math.sin(a) * 9, 6); ctx.fill();
    }
  }
  ctx.restore();
}

function drawTelegraph() {
  const d = dummy;
  if (d.phase !== 'tele') return;
  const u = clamp(d.teleT / TELE_DUR, 0, 1);
  const cx = d.x, cy = GROUND - d.h - 207;
  const R = lerp(158, 46, easeInCubic(u));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = ACCENT; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
  ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.globalAlpha = 0.6;
  ctx.beginPath(); ctx.arc(0, 0, 46, 0, TAU); ctx.stroke();
  ctx.globalAlpha = 1;
  // closing wedges
  ctx.strokeStyle = ACCENT; ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + S.time * 2.4;
    ctx.beginPath(); ctx.arc(0, 0, R + 12, a, a + 0.32); ctx.stroke();
  }
  ctx.restore();

  // "!" warning plate above the HP bar
  const bx = clamp(d.x, WALL_L + 40, WALL_R - 40);
  const sc = 1 + 0.25 * Math.max(0, 1 - u * 6);
  ctx.save();
  ctx.translate(bx, 122); ctx.rotate(Math.sin(S.time * 34) * 0.05); ctx.scale(sc, sc);
  ctx.fillStyle = ACCENT; ctx.fillRect(-13, -34, 26, 34);
  ctx.fillStyle = BONE; ctx.font = `400 32px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('!', 0, -14);
  ctx.restore();
}

function drawSmears() {
  for (const m of S.smears) {
    const k = clamp(m.t / m.dur, 0, 1);
    const a = Math.pow(1 - k, 1.45);
    ctx.save();
    ctx.translate(m.cx, m.cy);
    if (m.kind === 'arc') {
      ctx.globalAlpha = a * (m.alpha ?? 0.72);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(0, 0, m.r1, m.lo, m.hi);
      ctx.arc(0, 0, m.r0, m.hi, m.lo, true);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = a;
      ctx.strokeStyle = m.edge; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, m.r1 - 2, m.lo, m.hi); ctx.stroke();
    } else {
      const L = m.len, kk = 0.55 + 0.45 * (1 - k);
      ctx.rotate(m.angle);
      ctx.globalAlpha = a * (m.alpha ?? 0.78);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(L * (1 - 0.72 * kk), 0);
      ctx.quadraticCurveTo(L * 0.74, -4, L * 1.04, -22);
      ctx.lineTo(L * 1.16, 0);
      ctx.lineTo(L * 1.04, 22);
      ctx.quadraticCurveTo(L * 0.74, 4, L * (1 - 0.72 * kk), 0);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = a;
      ctx.strokeStyle = m.edge; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(L * 0.7, -16); ctx.lineTo(L * 1.04, -22); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawFighter() {
  const f = fighter, p = f.pose;
  if (!p) return;
  const fl = S.flashTarget === 'fighter' ? hf.flash : 0;
  const ink = mixHex(INK, WHITE_HOT, fl * 0.9);
  const acc = mixHex(ACCENT, WHITE_HOT, fl * 0.55);
  const bone = mixHex(BONE, INK, fl * 0.7);

  ctx.save();
  ctx.translate(f.x + f.recoil.x, GROUND);
  ctx.scale(f.squash.scaleX, f.squash.scaleY);
  ctx.scale(f.facing * FSC, FSC);
  ctx.translate(p.step || 0, 0);
  ctx.translate(0, p.yOff);

  const hip = [0, -84];
  const rot = (x, y) => {
    const dx = x - hip[0], dy = y - hip[1];
    const c = Math.cos(p.lean), s = Math.sin(p.lean);
    return [hip[0] + p.torsoX + dx * c - dy * s, hip[1] + dx * s + dy * c];
  };

  // legs
  ctx.strokeStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const leg = (foot, width, kneeOut, hx) => {
    const hy = -80;
    const mx = (hx + foot[0]) / 2 + kneeOut, my = (hy + foot[1]) / 2;
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(mx, my - 4, foot[0], foot[1]); ctx.stroke();
  };
  leg(p.rearFoot, 21, -12, -10);
  leg(p.frontFoot, 24, 12, 10);
  ctx.fillStyle = ink;
  rr(p.rearFoot[0] - 16, p.rearFoot[1] - 12, 42, 14, 4); ctx.fill();
  rr(p.frontFoot[0] - 14, p.frontFoot[1] - 12, 46, 14, 4); ctx.fill();

  const shR = p.shR || rot(-16, -140);
  const shF = p.shF || rot(30, -142);

  // belt tail (secondary motion)
  const bp = rot(-26, -90);
  const sway = Math.sin(S.time * 7.5) * 4;
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.moveTo(bp[0] + 2, bp[1] - 2);
  ctx.lineTo(bp[0] - 30, bp[1] + 8 + sway);
  ctx.lineTo(bp[0] - 24, bp[1] + 21 + sway);
  ctx.lineTo(bp[0] + 4, bp[1] + 8);
  ctx.closePath(); ctx.fill();

  // rear arm (behind the torso) — upper arm + forearm, solved with 2-bone IK
  if (p.elbowR) {
    ctx.strokeStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = 19;
    ctx.beginPath(); ctx.moveTo(shR[0], shR[1]); ctx.lineTo(p.elbowR[0], p.elbowR[1]); ctx.stroke();
    ctx.lineWidth = 16;
    ctx.beginPath(); ctx.moveTo(p.elbowR[0], p.elbowR[1]); ctx.lineTo(p.handR[0], p.handR[1]); ctx.stroke();
  }

  // torso group (rotates around the hip)
  ctx.save();
  ctx.translate(hip[0] + p.torsoX, hip[1]); ctx.rotate(p.lean); ctx.translate(-hip[0], -hip[1]);
  ctx.fillStyle = ink; rr(-28, -100, 60, 32, 9); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-25, -88); ctx.lineTo(31, -88); ctx.lineTo(43, -148);
  ctx.quadraticCurveTo(44, -157, 34, -158); ctx.lineTo(-12, -161);
  ctx.quadraticCurveTo(-23, -160, -23, -150); ctx.closePath(); ctx.fill();
  // lapel slash
  ctx.strokeStyle = bone; ctx.lineWidth = 5; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(30, -144); ctx.lineTo(-2, -102); ctx.stroke();
  // shoulder pin + belt
  ctx.fillStyle = BRASS; circle(25, -146, 6); ctx.fill();
  ctx.fillStyle = acc; ctx.fillRect(-28, -98, 60, 10);
  ctx.restore();

  // head
  const hp = rot(8, -186);
  ctx.save();
  ctx.translate(hp[0], hp[1]); ctx.rotate(p.lean * 0.55);
  ctx.fillStyle = ink; rr(-23, -23, 46, 46, 10); ctx.fill();
  ctx.fillStyle = bone; rr(-2, -13, 24, 9, 2); ctx.fill();
  ctx.fillStyle = acc; ctx.fillRect(-23, -21, 46, 7);
  const tw = Math.sin(S.time * 8) * 5;
  ctx.beginPath(); ctx.moveTo(-23, -20); ctx.lineTo(-23 - 34, -28 + tw); ctx.lineTo(-23 - 30, -16 + tw); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-23, -15); ctx.lineTo(-23 - 38, -6 - tw); ctx.lineTo(-23 - 17, -4 - tw); ctx.closePath(); ctx.fill();
  ctx.restore();

  // rear glove — chin guard, drawn in front of the torso
  {
    const [rx, ry] = p.handR || p.rear;
    ctx.fillStyle = acc; rr(rx - 15, ry - 15, 30, 30, 7); ctx.fill();
    ctx.fillStyle = bone; ctx.fillRect(rx - 15, ry - 3, 30, 3.5);
  }

  // front arm + glove (lead hand) — shoulder → elbow → glove
  {
    const [fx, fy] = p.handF || p.front;
    if (p.elbowF) {
      ctx.strokeStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.lineWidth = 22;
      ctx.beginPath(); ctx.moveTo(shF[0], shF[1]); ctx.lineTo(p.elbowF[0], p.elbowF[1]); ctx.stroke();
      ctx.fillStyle = ink; circle(shF[0], shF[1], 14); ctx.fill();
      ctx.lineWidth = 18;
      ctx.beginPath(); ctx.moveTo(p.elbowF[0], p.elbowF[1]); ctx.lineTo(fx, fy); ctx.stroke();
    } else {
      ctx.strokeStyle = ink; ctx.lineWidth = 22; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shF[0], shF[1]); ctx.lineTo(fx, fy); ctx.stroke();
    }
    ctx.save(); ctx.translate(fx, fy);
    ctx.fillStyle = acc; rr(-19, -19, 38, 38, 8); ctx.fill();
    ctx.fillStyle = bone; ctx.fillRect(-19, -5, 38, 4);
    ctx.restore();
  }

  // parry guard arc
  if (p.guard > 0.01) {
    ctx.save();
    ctx.globalAlpha = p.guard;
    ctx.strokeStyle = ACCENT; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(shF[0] + 18, shF[1] + 6, 70, -1.05, 1.0); ctx.stroke();
    ctx.strokeStyle = BONE; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(shF[0] + 18, shF[1] + 6, 80, -0.9, 0.85); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawDust() {
  for (const p of S.dust) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a * a * 0.6;
    ctx.fillStyle = p.tone ? '#9C8E76' : '#CFC1A6';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawEmbers() {
  for (const e of S.embers) {
    const a = clamp(e.life / e.max, 0, 1);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(e.x, e.y); ctx.rotate(e.rot);
    ctx.fillStyle = e.color; ctx.fillRect(-e.s / 2, -e.s / 2, e.s, e.s * 0.72);
    ctx.restore();
  }
}

function drawFloaters() {
  for (const fl of S.floaters) {
    const a = clamp(fl.life / (fl.kind === 'dmg' ? 0.24 : 0.3), 0, 1);
    const age = fl.max - fl.life;
    ctx.save(); ctx.globalAlpha = a;
    if (fl.kind === 'dmg') {
      const pop = 1 + 0.55 * Math.exp(-age * 20);
      ctx.translate(fl.x, fl.y); ctx.scale(pop, pop);
      ctx.font = `400 ${fl.crit ? 80 : 58}px ${DISPLAY}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = PAPER;
      ctx.strokeText(fl.text, 0, 0);
      ctx.fillStyle = fl.crit ? ACCENT : INK;
      ctx.fillText(fl.text, 0, 0);
    } else {
      const pop = 1 + 0.3 * Math.exp(-age * 26);
      ctx.translate(fl.x, fl.y); ctx.scale(pop, pop); ctx.rotate(-0.035);
      ctx.font = `400 30px ${DISPLAY}`;
      const tw = ctx.measureText(fl.text).width;
      const pw = tw + 28, ph = 42, sk = 8;
      ctx.fillStyle = (fl.tone === 'wall' || fl.tone === 'bounce') ? INK : ACCENT;
      ctx.beginPath();
      ctx.moveTo(-pw / 2 + sk, -ph / 2); ctx.lineTo(pw / 2 + sk, -ph / 2);
      ctx.lineTo(pw / 2 - sk, ph / 2); ctx.lineTo(-pw / 2 - sk, ph / 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = BONE; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fl.text, 0, 2);
    }
    ctx.restore();
  }
}

function drawHud() {
  const d = dummy;

  // ---- target HP (rides above the dummy)
  ctx.textBaseline = 'alphabetic';
  if (d.phase !== 'ko' && d.alpha > 0.5) {
    const bx = clamp(d.x, WALL_L + 128, WALL_R - 128);
    const y = 180, w = 210, h = 12;
    ctx.font = `11px ${MONO}`; ctx.fillStyle = INK;
    ctx.textAlign = 'left'; ctx.fillText('TRAINING UNIT 01', bx - w / 2, y - 8);
    ctx.textAlign = 'right'; ctx.fillText(`${Math.ceil(d.hp)} / ${d.maxHp}`, bx + w / 2, y - 8);
    ctx.fillStyle = PAPER; ctx.fillRect(bx - w / 2, y, w, h);
    ctx.fillStyle = ACCENT; ctx.fillRect(bx - w / 2, y, w * clamp(d.ghost / d.maxHp, 0, 1), h);
    ctx.fillStyle = d.broken ? ACCENT : INK; ctx.fillRect(bx - w / 2, y, w * clamp(d.hp / d.maxHp, 0, 1), h);
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(bx - w / 2, y, w, h);
  }

  // ---- guard HP (bottom-left)
  {
    const x = 46, y = 668, w = 190, h = 10;
    ctx.font = `11px ${MONO}`; ctx.fillStyle = INK; ctx.textAlign = 'left';
    ctx.fillText('GUARD', x, y - 7);
    ctx.textAlign = 'right'; ctx.fillText(String(Math.round(fighter.hp)), x + w, y - 7);
    ctx.fillStyle = PAPER; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = fighter.hp > 35 ? INK : ACCENT; ctx.fillRect(x, y, w * clamp(fighter.hp / 100, 0, 1), h);
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
  }

  // ---- combo plate (top-right, clear of the wall bar)
  if (S.combo >= 2) {
    const pw = 196, ph = 132, px = W - 94 - pw, py = 24;
    ctx.fillStyle = PAPER; ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(px, py, pw, ph);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = `11px ${MONO}`; ctx.fillStyle = INK;
    ctx.fillText('COMBO', px + 14, py + 24);
    const pop = S.comboPop;
    ctx.save();
    ctx.translate(px + pw - 12, py + 106); ctx.scale(pop, pop);
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.font = `400 92px ${DISPLAY}`;
    ctx.fillStyle = S.combo >= 10 ? ACCENT : INK;
    ctx.fillText('×' + S.combo, 0, 0);
    ctx.restore();
    const bw = pw - 28, bxx = px + 14, by = py + ph - 14;
    ctx.fillStyle = 'rgba(23,19,14,0.16)'; ctx.fillRect(bxx, by, bw, 5);
    ctx.fillStyle = ACCENT; ctx.fillRect(bxx, by, bw * clamp(S.comboT / S.comboTMax, 0, 1), 5);
  }

  // ---- KO stamp
  if (S.stamp) {
    const st = S.stamp;
    const inP = easeOutCubic(clamp(st.t / 0.1, 0, 1));
    const sc = 1.9 - 0.9 * inP;
    const alpha = clamp((st.dur - st.t) / 0.3, 0, 1);
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(W / 2, 356); ctx.rotate(-0.06); ctx.scale(sc, sc);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `400 236px ${DISPLAY}`;
    ctx.fillStyle = INK; ctx.fillText(st.text, 9, 9);
    ctx.lineJoin = 'round'; ctx.lineWidth = 16; ctx.strokeStyle = PAPER; ctx.strokeText(st.text, 0, 0);
    ctx.fillStyle = ACCENT; ctx.fillText(st.text, 0, 0);
    ctx.restore();
  }

  // ---- first-run hint
  if (S.hintT > 0) {
    const a = clamp(S.hintT, 0, 1);
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `14px ${MONO}`;
    ctx.fillStyle = `rgba(23,19,14,${0.82 * a})`;
    ctx.fillText('J JAB   ·   K BREAKER (LAUNCH)   ·   U SLAM (SPIKE)   ·   L PARRY', W / 2, GROUND + 86);
    ctx.fillStyle = `rgba(23,19,14,${0.55 * a})`;
    ctx.fillText('CHAIN  J → J → K → U  (GROUND BOUNCE)   ·   HIT THE DUMMY DURING ITS WIND-UP FOR A COUNTER', W / 2, GROUND + 108);
    ctx.restore();
  }
}

function render() {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);

  const cam = hf.camera;
  ctx.save();
  ctx.translate(cam.pivotX, cam.pivotY);
  ctx.translate(cam.x, cam.y);
  ctx.rotate(cam.rot);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.pivotX, -cam.pivotY);

  drawBackdrop();
  drawDecals();
  drawShadows();
  drawDummy();
  drawTelegraph();
  drawSmears();
  drawFighter();
  drawDust();
  drawEmbers();
  hf.draw(ctx);
  drawFloaters();
  ctx.restore();

  drawHud();

  // full-screen accent tint (impact flash)
  const sf = hf.screenFlash;
  if (sf > 0.005) {
    ctx.fillStyle = ACCENT;
    ctx.globalAlpha = clamp(sf * 0.5, 0, 0.5);
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
  // invert frame (parry / KO / counter)
  if (hf.invert > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------------ *
 *  Loop
 * ------------------------------------------------------------------ */
let last = performance.now();
let paused = false;               // photo-mode pause (debug hook only)
function frame(now) {
  const raw = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (!paused) {
    const dt = hf.update(raw);     // 0 during hitstop, scaled during slow-mo
    if (dt > 0) updateGame(dt);
  }
  render();
  requestAnimationFrame(frame);
}

resize();
fighter.pose = computeFighterPose();
requestAnimationFrame(frame);

/* ------------------------------------------------------------------ *
 *  Test / debug hook (read-only inspection for automated checks)
 * ------------------------------------------------------------------ */
window.ImpactLab = {
  hf, S, fighter, dummy,
  tryAttack,
  pause: () => { paused = true; },
  resume: () => { paused = false; last = performance.now(); },
  // freeze on one attack frame (photo / pose QA) — type null returns to idle
  previewPose: (type, t = 0, { dummyH = 0, dummyX = null } = {}) => {
    paused = true;
    dummy.h = dummyH; if (dummyX != null) dummy.x = dummyX;
    fighter.staggerT = 0;
    fighter.act = type ? { type, t, hit: true } : null;
    fighter.slamAnchor = null;
    fighter.pose = computeFighterPose();
    render();
    const q = fighter.pose;
    return { step: q.step, yOff: q.yOff, lean: q.lean, handF: q.handF, handR: q.handR, elbowF: q.elbowF, elbowR: q.elbowR,
      shF: q.shF, fistWX: q.fistWX, fistWY: q.fistWY, clampedF: q.handFClamped, clampedR: q.handRClamped,
      armLenF: Math.hypot(q.handF[0] - q.shF[0], q.handF[1] - q.shF[1]) };
  },
  stats: () => ({
    combo: S.combo, best: S.best, hits: hf.stats.hits,
    lastHit: hf.stats.lastHit && {
      weight: hf.stats.lastHit.weight, hitstop: hf.stats.lastHit.hitstop, shake: hf.stats.lastHit.shake,
      zoom: hf.stats.lastHit.zoom, sparks: hf.stats.lastHit.sparks, layerFlags: hf.stats.lastHit.layers,
    },
    parries: S.parries, counters: S.counters, bounces: S.bounces, walls: S.walls, kos: S.kos, hurts: S.hurts, whiffs: S.whiffs,
    dummyHp: dummy.hp, dummyX: dummy.x, dummyH: dummy.h, dummyPhase: dummy.phase,
    fighterX: fighter.x, fighterAct: fighter.act && fighter.act.type, standoff: S.standoff, log: S.log.slice(-16),
    audio: hf.audio.ctx ? hf.audio.ctx.state : 'none',
    layers: { ...hf.layers }, preset: hf.preset,
    camera: hf.camera, frozen: hf.frozen, timeScale: hf.timeScale,
  }),
};
