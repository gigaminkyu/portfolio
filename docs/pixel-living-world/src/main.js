// main.js — boot, fixed-step simulation, input, HUD, particles, audio.
// PIXEL LIVING WORLD · pure HTML5 canvas · no libraries, no sprites, no images.

import { PaletteLUT, BIOME_KEYS, BIOME_META, SWATCH_SLOTS, validatePalettes } from './palettes.js';
import { World, CHUNK_COUNT, CHUNK_W, hash2, clamp, mod } from './chunks.js';
import { Renderer, LAYERS, LAYER_COUNT } from './renderer.js';
import { Player, SPRINT } from './player.js';
import { Spider } from './spider.js';
import { windAt, buildLaundry } from './cloth.js';

// ---------------------------------------------------------------- DOM refs
const $ = (id) => document.getElementById(id);
const appEl = $('app');
const stage = $('stage');
const ctx = stage.getContext('2d');
const btnLayers = $('btnLayers');
const btnChunks = $('btnChunks');
const btnSfx = $('btnSfx');
const btnPause = $('btnPause');
const modeNote = $('modeNote');
const layerTicksEl = $('layerTicks');
const hintEl = $('hint');
const biomeSeg = $('biomeSeg');
const biomeNow = $('biomeNow');
const swatchHost = $('swatches');
const chunkPanel = $('chunkPanel');
const chunkStrip = $('chunkStrip');
const recycledVal = $('recycledVal');
const pauseOverlay = $('pauseOverlay');
const touchEl = $('touch');

// ---------------------------------------------------------------- core objects
let W = 320, H = 180, GY = 133, SCALE = 4;
const pal = new PaletteLUT();
const weights = { summer: 1, autumn: 0, snow: 0, ice: 0, lava: 0 };
const AUTO_ORDER = ['summer', 'autumn', 'snow', 'ice', 'lava'];

let world = null, player = null, spider = null, renderer = null;
let camX = 0, explodeCam = 0;
let time = 0;
let targetBiome = 'summer';
let autoIdx = 0, autoTimer = 0;
const state = { auto: false, exploded: false, paused: false, chunkHud: true, sfx: false };

const input = { left: false, right: false, sprint: false, jumpHeld: false, jumpQueued: false };

// ---------------------------------------------------------------- tiny audio
class Sfx {
  constructor() { this.enabled = false; this.ac = null; this.master = null; this.comp = null; }
  unlock() {
    if (this.ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ac = new AC();
      this.comp = this.ac.createDynamicsCompressor();
      this.comp.threshold.value = -20; this.comp.knee.value = 18; this.comp.ratio.value = 10;
      this.comp.attack.value = 0.003; this.comp.release.value = 0.12;
      this.master = this.ac.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.comp);
      this.comp.connect(this.ac.destination);
    } catch (e) { this.ac = null; }
  }
  setEnabled(on) {
    this.enabled = on;
    if (on) { this.unlock(); if (this.ac && this.ac.state === 'suspended') this.ac.resume(); }
  }
  tone(freq, freqTo, dur, type, gain, delay) {
    if (!this.enabled || !this.ac) return;
    try {
      const t0 = this.ac.currentTime + (delay || 0);
      const o = this.ac.createOscillator();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t0);
      if (freqTo && freqTo !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t0 + dur);
      const g = this.ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio is optional */ }
  }
  whoosh() {
    if (!this.enabled || !this.ac) return;
    try {
      const t0 = this.ac.currentTime;
      const len = Math.floor(this.ac.sampleRate * 0.14);
      const buf = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ac.createBufferSource(); src.buffer = buf;
      const f = this.ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 950; f.Q.value = 0.8;
      const g = this.ac.createGain(); g.gain.value = 0.07;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0);
    } catch (e) { /* ignore */ }
  }
  jump() { this.tone(300, 640, 0.11, 'square', 0.05); }
  land(impact) { this.tone(150, 62, 0.09, 'triangle', clamp(Math.abs(impact) / 900, 0.03, 0.085)); }
  step() { this.tone(170 + Math.random() * 30, 110, 0.03, 'triangle', 0.018); }
  recycle() { this.tone(420, 560, 0.05, 'square', 0.024); }
  biome() {
    this.tone(392, 392, 0.08, 'square', 0.028);
    this.tone(523, 523, 0.09, 'square', 0.028, 0.07);
    this.tone(659, 659, 0.13, 'square', 0.028, 0.14);
  }
}
const sfx = new Sfx();

// ---------------------------------------------------------------- particles
class Particles {
  constructor() { this.list = []; }

  spawn(p) { if (this.list.length < 260) this.list.push(p); }

  addDust(wx, wy, count, power, dir) {
    for (let i = 0; i < count; i++) {
      this.spawn({
        type: 'dust', world: true,
        x: wx + (Math.random() - 0.5) * 6, y: wy - Math.random() * 2,
        vx: (dir || 0) * (8 + Math.random() * 26) * power + (Math.random() - 0.5) * 14,
        vy: -(4 + Math.random() * 16) * power,
        life: 0.3 + Math.random() * 0.3, max: 0.6, size: Math.random() < 0.4 ? 2 : 1,
      });
    }
  }

  update(h, S) {
    const { W, H, feat: F, time: t, camX: cx } = S;
    const wind = windAt(t);
    const countBy = { flake: 0, ember: 0, leaf: 0, dust: 0 };
    for (const p of this.list) countBy[p.type]++;

    const flakeTarget = Math.round(F.snow * 78);
    const emberTarget = Math.round(F.lava * 46);
    const leafTarget = Math.round(F.autumn * 14);
    let added = 0;
    while (countBy.flake < flakeTarget && added < 3) {
      added++;
      this.spawn({
        type: 'flake', x: Math.random() * (W + 24) - 12, y: -2 - Math.random() * 8,
        vx: wind * 0.4 + (Math.random() - 0.5) * 5, vy: 14 + Math.random() * 16,
        life: 20, max: 20, size: Math.random() < 0.22 ? 2 : 1, seed: Math.random() * 10, sway: 1.5 + Math.random() * 2,
      });
    }
    added = 0;
    while (countBy.ember < emberTarget && added < 2) {
      added++;
      this.spawn({
        type: 'ember', x: Math.random() * W, y: H * (0.62 + Math.random() * 0.34),
        vx: wind * 0.35 + (Math.random() - 0.5) * 8, vy: -(9 + Math.random() * 18),
        life: 1.6 + Math.random() * 2.2, max: 3.8, size: Math.random() < 0.3 ? 2 : 1, seed: Math.random() * 10, sway: 2 + Math.random() * 3,
      });
    }
    added = 0;
    while (countBy.leaf < leafTarget && added < 1) {
      added++;
      this.spawn({
        type: 'leaf', x: Math.random() * W, y: -3 - Math.random() * 20,
        vx: wind * 0.8 + 6, vy: 9 + Math.random() * 10,
        life: 14, max: 14, size: 2, seed: Math.random() * 10, sway: 3 + Math.random() * 3,
      });
    }

    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= h;
      let dead = p.life <= 0;
      if (p.type === 'flake') {
        p.x += (p.vx + Math.sin(t * p.sway + p.seed) * 5) * h;
        p.y += p.vy * h;
        if (p.y > H + 3) dead = true;
      } else if (p.type === 'ember') {
        p.x += (p.vx + Math.sin(t * p.sway + p.seed) * 7) * h;
        p.y += p.vy * h;
        p.vy -= 2 * h;
      } else if (p.type === 'leaf') {
        p.x += (p.vx + Math.sin(t * p.sway + p.seed) * 14) * h;
        p.y += (p.vy + Math.cos(t * 2 + p.seed) * 4) * h;
        if (p.y > H - 4) dead = true;
      } else {
        p.x += p.vx * h; p.y += p.vy * h; p.vy += 26 * h;
      }
      if (dead || (p.x < -30 && !p.world) || p.x > W + 30) {
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
      }
    }
  }

  draw(c, S) {
    const { css: C, camX: cx, time: t } = S;
    if (!this.list.length) return;
    c.save();
    for (const p of this.list) {
      if (p.type === 'flake') {
        c.globalAlpha = 0.85;
        c.fillStyle = C.flk;
        c.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      } else if (p.type === 'ember') {
        const fl = 0.55 + 0.45 * Math.sin(t * 18 + p.seed * 5);
        c.globalAlpha = Math.max(0.1, fl * Math.min(1, p.life / 0.8));
        c.fillStyle = fl > 0.62 ? C.emberP : C.ember;
        c.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      } else if (p.type === 'leaf') {
        c.globalAlpha = 0.9;
        const flip = Math.sin(t * 6 + p.seed * 3) > 0 ? 2 : 1;
        c.fillStyle = Math.sin(t * 3 + p.seed) > 0 ? C.canopyLit : C.canopyHi;
        c.fillRect(Math.round(p.x), Math.round(p.y), flip, 1);
        c.fillStyle = C.canopyDark;
        c.fillRect(Math.round(p.x), Math.round(p.y) + 1, 1, 1);
      } else {
        const k = clamp(p.life / p.max, 0, 1);
        c.globalAlpha = k * 0.8;
        c.fillStyle = C.dust;
        const sz = p.size + (k < 0.5 ? 1 : 0);
        c.fillRect(Math.round(p.x - cx), Math.round(p.y), sz, sz);
      }
    }
    c.restore();
  }
}
const particles = new Particles();

// ---------------------------------------------------------------- HUD build
const swatchEls = [];
const chunkBoxes = [];
let hudOrderSig = '';
let hudTimer = 0;
let paletteDirty = true;

for (const slot of SWATCH_SLOTS) {
  const s = document.createElement('span');
  s.dataset.slot = slot;
  swatchHost.appendChild(s);
  swatchEls.push(s);
}
for (let i = 0; i < CHUNK_COUNT; i++) {
  const box = document.createElement('div');
  box.className = 'chunk-box';
  box.dataset.id = String(i);
  const cid = document.createElement('span');
  cid.className = 'cid';
  cid.textContent = 'C' + i;
  const cv = document.createElement('canvas');
  cv.width = 30; cv.height = 10;
  box.appendChild(cid); box.appendChild(cv);
  chunkStrip.appendChild(box);
  chunkBoxes.push({ box, cv, cx: cv.getContext('2d'), lastGen: -1, lastBiome: -1 });
}
const tickEls = [];
LAYERS.forEach((L, i) => {
  const li = document.createElement('li');
  li.className = 'ltick';
  li.innerHTML = `<span class="chip"><span class="tid">L${String(i).padStart(2, '0')}</span><span class="tname">${L.name}</span><span class="tpx">×${L.parallax.toFixed(2)}</span></span>`;
  layerTicksEl.appendChild(li);
  tickEls.push(li);
});

function biomeSig() {
  // quantised weights signature so mini canvases only redraw when the palette actually moves
  return BIOME_KEYS.map((k) => Math.round(weights[k] * 20)).join(',');
}

function drawChunkMini(cb, chunk, css) {
  const c = cb.cx;
  c.clearRect(0, 0, 30, 10);
  c.fillStyle = css.groundMid;
  for (let x = 0; x < 30; x++) {
    const lx = (x / 29) * CHUNK_W;
    const h = chunk.hAt(lx);
    const y = Math.max(1, Math.min(9, Math.round(5 + h * 0.55)));
    c.fillRect(x, y, 1, 10 - y);
  }
  c.fillStyle = css.groundTop;
  for (let x = 0; x < 30; x++) {
    const lx = (x / 29) * CHUNK_W;
    const y = Math.max(1, Math.min(9, Math.round(5 + chunk.hAt(lx) * 0.55)));
    c.fillRect(x, y, 1, 1);
  }
  if (chunk.pond) {
    c.fillStyle = css.water2;
    const p = chunk.pond;
    for (let x = 0; x < 30; x++) {
      const lx = (x / 29) * CHUNK_W;
      if (lx > p.x && lx < p.x + p.w) c.fillRect(x, 6, 1, 1);
    }
    c.fillStyle = css.ice;
    for (let x = 0; x < 30; x++) {
      const lx = (x / 29) * CHUNK_W;
      if (lx > p.x + 1 && lx < p.x + p.w - 1 && x % 3 === 0 && weights.ice > 0.5) c.fillRect(x, 5, 1, 1);
    }
  }
  if (chunk.fissure) {
    c.fillStyle = weights.lava > 0.35 ? css.lava4 : css.crack;
    const f = chunk.fissure;
    for (let x = 0; x < 30; x++) {
      const lx = (x / 29) * CHUNK_W;
      if (lx > f.x0 && lx < f.x1) c.fillRect(x, 8, 1, 1);
    }
  }
  if (chunk.laundry) {
    c.fillStyle = css.clothA;
    const l = chunk.laundry;
    for (let x = 0; x < 30; x++) {
      const lx = (x / 29) * CHUNK_W;
      if (lx > l.x0 && lx < l.x1) c.fillRect(x, 2, 1, 1);
    }
  }
  if (chunk.trees && chunk.trees.length) {
    c.fillStyle = css.canopyMid;
    for (const t of chunk.trees) c.fillRect(Math.round((t.x / CHUNK_W) * 29), 3, 1, 1);
  }
}

function updateChunkHud(force) {
  if (!world) return;
  const ordered = world.ordered();
  const sig = ordered.map((c) => c.id).join(',');
  if (sig !== hudOrderSig) {
    for (const c of ordered) chunkStrip.appendChild(chunkBoxes[c.id].box);
    hudOrderSig = sig;
  }
  const psig = biomeSig();
  const active = world.chunkAt(player.x);
  for (const c of ordered) {
    const cb = chunkBoxes[c.id];
    if (cb.lastGen !== c.gen || cb.lastBiome !== psig) {
      const first = cb.lastGen === -1;
      cb.lastGen = c.gen;
      cb.lastBiome = psig;
      drawChunkMini(cb, c, pal.css);
      if (!first && c.gen > 1) {
        cb.box.classList.remove('flash');
        void cb.box.offsetWidth;
        cb.box.classList.add('flash');
      }
    }
    cb.box.classList.toggle('active', c === active);
  }
  recycledVal.textContent = String(world.recycledCount).padStart(2, '0');
}

function updateSwatches() {
  for (const el of swatchEls) {
    const c = pal.css[el.dataset.slot];
    if (el._c !== c) { el._c = c; el.style.background = c; }
  }
}

function currentBiome() {
  let best = 'summer', bv = -1;
  for (const k of BIOME_KEYS) { if (weights[k] > bv) { bv = weights[k]; best = k; } }
  return best;
}

function syncBiomeUi() {
  const btns = biomeSeg.querySelectorAll('button');
  for (const b of btns) {
    const key = b.dataset.biome;
    const on = state.auto ? key === 'auto' : key === targetBiome;
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  const cur = currentBiome();
  biomeNow.textContent = (state.auto ? 'AUTO · ' : '') + BIOME_META[cur].label + ' ' + Math.round(weights[cur] * 100) + '%';
}

function positionTicks() {
  if (!renderer) return;
  const topEl = document.querySelector('.hud-top');
  let topPx = topEl ? topEl.getBoundingClientRect().bottom : 0;
  if (modeNote && !modeNote.hidden) topPx = Math.max(topPx, modeNote.getBoundingClientRect().bottom + 4);
  const rTop = Math.ceil((topPx + 2) / SCALE) + 1;
  let botPx = 4;
  if (biomePanel) botPx = Math.max(botPx, window.innerHeight - biomePanel.getBoundingClientRect().top + 4);
  const rBot = Math.ceil((botPx + 1) / SCALE) + 1;
  renderer.setExplodeReserve(rTop, rBot);
  const lay = renderer.explodeLayout();
  for (let i = 0; i < LAYER_COUNT; i++) {
    const el = tickEls[i];
    el.style.top = (lay.rows[i].top / H * 100) + '%';
    el.style.height = (lay.rows[i].h / H * 100) + '%';
  }
  renderer.strips = null;
}

// ---------------------------------------------------------------- sizing
function resize() {
  const cw = Math.max(280, window.innerWidth);
  const ch = Math.max(280, window.innerHeight);
  let scale;
  if (cw >= 700) scale = Math.max(2, Math.round(cw / 320));
  else scale = Math.max(2, Math.round(cw / 132));
  const lw = Math.max(96, Math.ceil(cw / scale));
  const lh = Math.ceil(ch / scale);
  SCALE = scale;
  const changed = lw !== W || lh !== H;
  W = lw; H = lh;
  const newGY = Math.round(H * 0.74);
  stage.width = W; stage.height = H;
  stage.style.width = (W * scale) + 'px';
  stage.style.height = (H * scale) + 'px';
  ctx.imageSmoothingEnabled = false;
  const gyChanged = newGY !== GY;
  GY = newGY;
  if (renderer) renderer.setSize(W, H, GY);
  if (world && (changed || gyChanged)) {
    world.GY = GY;
    for (const c of world.chunks) {
      c.GY = GY;
      c.laundryLine = c.laundry ? buildLaundry(c) : null;
    }
    if (player) { player.y = GY + world.terrainH(player.x); }
    if (spider) {
      spider.bodyY = GY + world.terrainH(spider.x) - spider.bodyH;
      for (const L of spider.legs) {
        const fx = spider.x + L.restDx;
        L.footX = fx; L.footY = GY + world.terrainH(fx);
        L.curX = L.footX; L.curY = L.footY; L.stepping = false;
      }
    }
    if (camX !== undefined && player) camX = player.x - W / 2;
    positionTicks();
  }
}

// ---------------------------------------------------------------- init
function init() {
  resize();
  renderer = new Renderer(W, H, GY);
  pal.update(weights, 0);
  world = new World(GY, 1200);
  world.init(W);
  player = new Player(world, 1200);
  spider = new Spider(world, 1200 - 34);
  camX = player.x - W / 2;
  explodeCam = camX;
  updateChunkHud(true);
  updateSwatches();
  syncBiomeUi();
  positionTicks();
  window.addEventListener('resize', resize);
}

// ---------------------------------------------------------------- simulation step (fixed 1/60)
let whooshCd = 0;

function updateWeights(h) {
  const k = Math.min(1, h * 2.4);
  for (const b of BIOME_KEYS) weights[b] += ((b === targetBiome ? 1 : 0) - weights[b]) * k;
  let s = 0;
  for (const b of BIOME_KEYS) s += weights[b];
  if (s > 0) for (const b of BIOME_KEYS) weights[b] /= s;
}

function step(h) {
  time += h;
  updateWeights(h);

  player.update(h, input, time);
  for (const ev of player.events) {
    if (ev.type === 'jump') {
      sfx.jump();
      particles.addDust(player.x, player.y, 4, 0.55, 0);
    } else if (ev.type === 'land') {
      sfx.land(ev.impact);
      particles.addDust(player.x, player.y, clamp(2 + Math.round(Math.abs(ev.impact) / 45), 2, 8), 1.0, -player.facing * 0.5);
      if (Math.abs(ev.impact) > 150) camShake = 0.12;
    } else if (ev.type === 'step') {
      sfx.step();
      if (ev.speed > 75) particles.addDust(player.x - player.facing * 2.5, player.y, 1, 0.5, -player.facing);
    }
  }
  player.events.length = 0;

  // camera follow with a little look-ahead
  const look = player.facing * 16 * clamp(Math.abs(player.vx) / SPRINT, 0, 1);
  const targetCam = player.x - W / 2 + look;
  camX += (targetCam - camX) * Math.min(1, h * 6);

  spider.update(h, player, time);

  // cloth lines on visible chunks
  const camL = camX - 50, camR = camX + W + 50;
  const pbox = player.box();
  for (const c of world.chunks) {
    const line = c.laundryLine;
    if (!line) continue;
    if (c.x + CHUNK_W < camL || c.x > camR) continue;
    line.step(h, time);
  }
  whooshCd -= h;
  for (const c of world.chunks) {
    const line = c.laundryLine;
    if (!line) continue;
    if (c.x + CHUNK_W < camL || c.x > camR) continue;
    line.solve(world);
    const hit = line.collide(pbox, player.vx, player.vy, h);
    if (hit && whooshCd <= 0 && Math.abs(player.vx) + Math.abs(player.vy) > 24) {
      whooshCd = 0.22;
      sfx.whoosh();
      const sb = line.sheets[Math.floor(Math.random() * line.sheets.length)];
      particles.addDust(player.x, player.y - 10, 2, 0.4, player.vx > 0 ? 1 : -1);
    }
  }

  particles.update(h, { W, H, feat: featNow(), time, camX });

  // 10-chunk ring: recycle what left the camera window
  world.update(camX);
  if (world.lastRecycled && world.lastRecycled.gen !== lastRecycleGen) {
    lastRecycleGen = world.lastRecycled.gen;
    sfx.recycle();
  }
  if (camShake > 0) camShake -= h;
}
let lastRecycleGen = -1;
let camShake = 0;

function featNow() {
  return {
    snow: clamp(weights.snow + weights.ice, 0, 1),
    ice: weights.ice,
    lava: weights.lava,
    autumn: weights.autumn,
  };
}

// ---------------------------------------------------------------- render
function render() {
  const S = {
    W, H, GY, time, camX,
    camChunkX: world.wrapChunkCam(camX),
    css: pal.css,
    feat: featNow(),
    world, player, spider, particles,
  };
  if (state.exploded) {
    renderer.drawExploded(ctx, S, explodeCam, frameCount % 2 === 0 || !renderer.strips);
    return;
  }
  ctx.save();
  if (camShake > 0) ctx.translate(0, Math.round(Math.sin(time * 90) * 1));
  renderer.drawScene(ctx, S, (c, Sc) => {
    spider.draw(c, Sc.css, Sc.camX);
    player.draw(c, Sc.css, Sc.camX);
    particles.draw(c, Sc);
  });
  ctx.restore();
}

// ---------------------------------------------------------------- main loop
let last = 0, acc = 0, frameCount = 0, fps = 60, fpsAcc = 0, fpsFrames = 0;
const H_STEP = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  if (!last) last = now;
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) { fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }

  if (!state.paused) {
    // auto cycle advances in real time (even in exploded view)
    if (state.auto) {
      autoTimer -= dt;
      if (autoTimer <= 0) {
        autoIdx = (autoIdx + 1) % AUTO_ORDER.length;
        targetBiome = AUTO_ORDER[autoIdx];
        autoTimer = 4.4;
        syncBiomeUi();
      }
    }
    if (state.exploded) {
      explodeCam += dt * 26;
      time += dt;
      updateWeights(dt);
    } else {
      acc += dt;
      let n = 0;
      while (acc >= H_STEP && n < 4) { step(H_STEP); acc -= H_STEP; n++; }
      if (acc > H_STEP) acc = 0;
    }
    pal.update(weights, time);
    paletteDirty = true;
  }

  frameCount++;
  render();

  // HUD refresh (throttled)
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.09;
    if (paletteDirty) { updateSwatches(); syncBiomeUi(); paletteDirty = false; }
    if (state.chunkHud) updateChunkHud(false);
  }
}

// ---------------------------------------------------------------- input: keyboard
function onKeyDown(e) {
  const c = e.code;
  const trackKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'KeyS'];
  if (trackKeys.includes(c)) e.preventDefault();
  if (e.repeat) return;
  sfx.unlock();
  if (c === 'ArrowLeft' || c === 'KeyA') input.left = true;
  else if (c === 'ArrowRight' || c === 'KeyD') input.right = true;
  else if (c === 'ShiftLeft' || c === 'ShiftRight') input.sprint = true;
  else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') { input.jumpHeld = true; input.jumpQueued = true; }
  else if (c === 'KeyL') toggleExplode();
  else if (c === 'KeyC') toggleChunks();
  else if (c === 'KeyP' || c === 'Escape') togglePause();
  else if (c === 'KeyM') toggleSfx();
  else if (c === 'Digit1') setBiome('summer');
  else if (c === 'Digit2') setBiome('snow');
  else if (c === 'Digit3') setBiome('ice');
  else if (c === 'Digit4') setBiome('lava');
  else if (c === 'Digit5' || c === 'Digit0') setBiome('auto');
}
function onKeyUp(e) {
  const c = e.code;
  if (c === 'ArrowLeft' || c === 'KeyA') input.left = false;
  else if (c === 'ArrowRight' || c === 'KeyD') input.right = false;
  else if (c === 'ShiftLeft' || c === 'ShiftRight') input.sprint = false;
  else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') input.jumpHeld = false;
}
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => { input.left = input.right = input.sprint = input.jumpHeld = false; });

// touch / pointer buttons
for (const btn of touchEl.querySelectorAll('button')) {
  const act = btn.dataset.act;
  const down = (e) => {
    e.preventDefault();
    sfx.unlock();
    btn.classList.add('pressed');
    try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (act === 'left') input.left = true;
    else if (act === 'right') input.right = true;
    else if (act === 'sprint') input.sprint = true;
    else if (act === 'jump') { input.jumpHeld = true; input.jumpQueued = true; }
  };
  const up = (e) => {
    if (e) e.preventDefault();
    btn.classList.remove('pressed');
    if (act === 'left') input.left = false;
    else if (act === 'right') input.right = false;
    else if (act === 'sprint') input.sprint = false;
    else if (act === 'jump') input.jumpHeld = false;
  };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('lostpointercapture', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------------------------------------------------------------- UI actions
function setBiome(b) {
  if (b === 'auto') {
    state.auto = true;
    autoIdx = (AUTO_ORDER.indexOf(currentBiome()) + 1) % AUTO_ORDER.length;
    targetBiome = AUTO_ORDER[autoIdx];
    autoTimer = 4.4;
  } else {
    state.auto = false;
    targetBiome = b;
  }
  sfx.unlock();
  sfx.biome();
  paletteDirty = true;
  syncBiomeUi();
}

function toggleExplode(force) {
  const on = force !== undefined ? force : !state.exploded;
  state.exploded = on;
  appEl.classList.toggle('exploded', on);
  btnLayers.setAttribute('aria-pressed', on ? 'true' : 'false');
  layerTicksEl.hidden = !on;
  modeNote.hidden = !on;
  if (on) {
    // start the layer tour where a laundry line is on screen so every strip has something to show
    let bestX = null, bestD = Infinity;
    const prefer = camX + W * 0.5;
    for (const c of world.chunks) {
      if (!c.laundry || !c.laundryLine) continue;
      const lx = c.x + (c.laundry.x0 + c.laundry.x1) / 2;
      const cand = lx - W * 0.38;
      if (cand < world.poolMin + 6) continue;
      const d = Math.abs(lx - prefer);
      if (d < bestD) { bestD = d; bestX = cand; }
    }
    explodeCam = bestX === null ? camX : bestX;
    renderer.strips = null;
    positionTicks();
  }
}
function toggleChunks() {
  state.chunkHud = !state.chunkHud;
  chunkPanel.hidden = !state.chunkHud;
  btnChunks.setAttribute('aria-pressed', state.chunkHud ? 'true' : 'false');
  btnChunks.classList.toggle('on', state.chunkHud);
  if (state.chunkHud) updateChunkHud(true);
}
function togglePause() {
  state.paused = !state.paused;
  pauseOverlay.hidden = !state.paused;
  btnPause.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
  btnPause.classList.toggle('on', state.paused);
  last = 0;
}
function toggleSfx() {
  state.sfx = !state.sfx;
  sfx.setEnabled(state.sfx);
  btnSfx.setAttribute('aria-pressed', state.sfx ? 'true' : 'false');
  btnSfx.classList.toggle('on', state.sfx);
  if (state.sfx) sfx.biome();
}

btnLayers.addEventListener('click', () => { sfx.unlock(); toggleExplode(); });
btnChunks.addEventListener('click', () => { sfx.unlock(); toggleChunks(); });
btnSfx.addEventListener('click', () => toggleSfx());
btnPause.addEventListener('click', () => togglePause());
pauseOverlay.addEventListener('click', () => togglePause());
for (const b of biomeSeg.querySelectorAll('button')) {
  b.addEventListener('click', () => setBiome(b.dataset.biome));
}
for (const b of [btnLayers, btnChunks, btnPause]) b.addEventListener('pointerdown', () => { input.left = input.right = input.sprint = false; });

// ---------------------------------------------------------------- verification hook
window.PixelWorld = {
  version: '1.0.0',
  _dbg() {
    return {
      expTop: renderer.expTop, expBottom: renderer.expBottom,
      lay: renderer.explodeLayout(),
      layers: LAYERS.map((l) => ({ k: l.key, focus: l.focus, band: l.band })),
      strips: renderer.strips ? renderer.strips.length : 0,
    };
  },
  _layerStats() {
    renderer.ensureScratch();
    const sc = renderer.scratchCtx;
    const out = [];
    const S = { W, H, GY, time, camX, camChunkX: world.wrapChunkCam(camX), css: pal.css, feat: featNow(), world, player, spider, particles };
    for (let i = 0; i < LAYER_COUNT; i++) {
      sc.clearRect(0, 0, W, H);
      renderer.drawLayer(sc, i, S);
      const d = sc.getImageData(0, 0, W, H).data;
      let minY = H, maxY = -1, cnt = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 128) { cnt++; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      const L = LAYERS[i];
      out.push({ i, k: L.key, minY, maxY, pct: +(cnt / (W * H) * 100).toFixed(1), focusY: Math.round(L.focus * H) });
    }
    return out;
  },
  getState() {
    const cur = currentBiome();
    const wq = {};
    for (const k of BIOME_KEYS) wq[k] = +weights[k].toFixed(3);
    const ordered = world.ordered();
    return {
      ready: true,
      chunksLength: world.chunks.length,
      chunkOrder: ordered.map((c) => 'C' + c.id),
      chunkX: ordered.map((c) => c.x),
      recycledCount: world.recycledCount,
      playerX: +player.x.toFixed(1),
      playerY: +player.y.toFixed(1),
      vx: +player.vx.toFixed(1),
      camX: +camX.toFixed(1),
      biome: state.auto ? 'auto' : targetBiome,
      autoCycle: state.auto,
      currentBiome: cur,
      weights: wq,
      exploded: state.exploded,
      paused: state.paused,
      chunkHud: state.chunkHud,
      sfx: state.sfx,
      layerCount: LAYER_COUNT,
      layerKeys: LAYERS.map((l) => l.key),
      logicalW: W,
      logicalH: H,
      scale: SCALE,
      GY,
      clothLines: world.chunks.reduce((n, c) => n + (c.laundryLine ? c.laundryLine.sheets.length : 0), 0),
      spiderLegs: spider.legs.length,
      fps: Math.round(fps),
      paletteCheck: validatePalettes(),
      docScrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  },
};

init();
requestAnimationFrame(frame);
