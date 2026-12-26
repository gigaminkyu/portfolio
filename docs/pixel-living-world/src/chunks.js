// chunks.js — strict 10-chunk endless map ring.
// The world lives in exactly 10 Chunk objects (chunks.length === 10 for the whole run).
// When a chunk slides out of the camera on one side, that same object is moved to the
// opposite end and regenerated from a new deterministic seed (profile, pond, fissure,
// laundry line, trees, props). `recycledCount` counts those recycles.

import { buildLaundry } from './cloth.js';

export const CHUNK_COUNT = 10;
export const CHUNK_W = 240;
export const COL_STEP = 4;
export const COLS = CHUNK_W / COL_STEP; // 60 columns per chunk
export const POOL_SPAN = CHUNK_COUNT * CHUNK_W; // 2400 world px ring

export function hash(n) {
  n = Math.imul(n ^ (n >>> 15), 2246822519);
  n = Math.imul(n ^ (n >>> 13), 3266489917);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

export function hash2(a, b) {
  return hash(Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + 1013904223);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function valueNoise(x, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash2(i, seed) * (1 - u) + hash2(i + 1, seed) * u;
}

function lerp(a, b, t) { return a + (b - a) * t; }
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function mod(n, m) { return ((n % m) + m) % m; }

// Flat pool water surface (offset below the base ground line).
export const POND_SURFACE = 1.5;

// Pure, deterministic chunk contents from a numeric seed.
export function genChunkData(seed) {
  const R = mulberry32(seed);

  // pond
  let pond = null;
  if (R() < 0.42) {
    pond = { x: 34 + Math.floor(R() * 132), w: 34 + Math.floor(R() * 24) };
  }
  // hanging laundry line (two poles + cloth sheets)
  let laundry = null;
  if (R() < 0.62) {
    const lw = 48 + Math.floor(R() * 20);
    const lx = 22 + Math.floor(R() * (CHUNK_W - lw - 44));
    if (!pond || lx + lw + 10 < pond.x || lx > pond.x + pond.w + 10) {
      laundry = { x0: lx, x1: lx + lw, seed: Math.floor(R() * 1e9) };
    }
  }
  // ground fissure (a magma vent that glows in the lava biome)
  let fissure = null;
  if (R() < 0.52) {
    const fx = 20 + Math.floor(R() * (CHUNK_W - 124));
    const fl = 42 + Math.floor(R() * 46);
    if (!pond || fx + fl < pond.x - 8 || fx > pond.x + pond.w + 8) fissure = { x0: fx, x1: fx + fl };
  }

  // terrain profile: gentle value-noise hills pinned to 0 at both chunk edges
  const amp = 2.0 + R() * 2.4;
  const bias = (R() - 0.5) * 2.4;
  const ph1 = Math.floor(R() * 1e6);
  const ph2 = Math.floor(R() * 1e6);
  const h = new Float32Array(COLS + 1);
  for (let i = 0; i <= COLS; i++) {
    const t = i / COLS;
    const e0 = Math.min(1, Math.min(t, 1 - t) / 0.14);
    const e = e0 * e0 * (3 - 2 * e0);
    const v = bias + (valueNoise(i * 0.075, ph1) - 0.5) * 2 * amp + (valueNoise(i * 0.21, ph2) - 0.5) * 1.9;
    h[i] = v * e;
  }

  // rocky mounds (uneven ground for the IK spider's feet)
  const nMounds = Math.floor(R() * 2.3);
  for (let m = 0; m < nMounds; m++) {
    const cx = 5 + Math.floor(R() * (COLS - 10));
    const rad = 2 + Math.floor(R() * 2);
    const am = 1.4 + R() * 1.8;
    const cmx = cx * COL_STEP;
    if (pond && cmx > pond.x - 14 && cmx < pond.x + pond.w + 14) continue;
    for (let i = 0; i <= COLS; i++) {
      const d = Math.abs(i - cx) / rad;
      if (d < 1) h[i] -= am * (1 - d * d);
    }
  }

  // pond basin
  if (pond) {
    const i0 = pond.x / COL_STEP;
    const i1 = (pond.x + pond.w) / COL_STEP;
    for (let i = 0; i <= COLS; i++) {
      if (i > i0 - 2 && i < i0) h[i] = Math.max(h[i], 0.4);
      if (i > i1 && i < i1 + 2) h[i] = Math.max(h[i], 0.4);
      if (i >= i0 && i <= i1) {
        const u = (i - i0) / (i1 - i0);
        h[i] = 1.25 + 6.2 * Math.pow(Math.sin(Math.PI * u), 0.85);
      }
    }
  }
  for (let i = 0; i <= COLS; i++) h[i] = Math.round(h[i] * 4) / 4;
  h[0] = 0;
  h[COLS] = 0;

  const inPond = (lx, pad = 6) => pond && lx > pond.x - pad && lx < pond.x + pond.w + pad;

  // in-world trees (layer 12)
  const trees = [];
  const nt = 1 + (R() < 0.5 ? 1 : 0);
  for (let k = 0; k < nt; k++) {
    const tx = 18 + Math.floor(R() * (CHUNK_W - 36));
    const th = 27 + Math.floor(R() * 19);
    const tr = 9 + Math.floor(R() * 5);
    const ts = Math.floor(R() * 1e6);
    if (inPond(tx, 12)) continue;
    trees.push({ x: tx, h: th, r: tr, seed: ts });
  }

  // props
  const props = [];
  const nb = 2 + Math.floor(R() * 3);
  for (let k = 0; k < nb; k++) {
    const x = 10 + Math.floor(R() * (CHUNK_W - 20));
    const s = 2.2 + R() * 2.2;
    const sd = Math.floor(R() * 1e6);
    if (inPond(x, 3)) continue;
    props.push({ type: 'bush', x, s, seed: sd });
  }
  const nr = Math.floor(R() * 3);
  for (let k = 0; k < nr; k++) {
    const x = 10 + Math.floor(R() * (CHUNK_W - 20));
    const s = 1.6 + R() * 1.8;
    const sd = Math.floor(R() * 1e6);
    if (inPond(x, 6)) continue;
    props.push({ type: 'rock', x, s, seed: sd });
  }
  const nf = Math.floor(R() * 5);
  for (let k = 0; k < nf; k++) {
    const x = 8 + Math.floor(R() * (CHUNK_W - 16));
    const c = Math.floor(R() * 3);
    const sd = Math.floor(R() * 1e6);
    if (inPond(x, 2)) continue;
    props.push({ type: 'flower', x, c, seed: sd });
  }
  if (R() < 0.5) {
    const x = 24 + Math.floor(R() * (CHUNK_W - 48));
    if (!inPond(x, 8)) props.push({ type: 'lantern', x });
  }
  if (pond) {
    props.push({ type: 'reed', x: Math.floor(pond.x) - 4 });
    props.push({ type: 'reed', x: Math.floor(pond.x + pond.w) + 3 });
  }

  return { seed, h, pond, laundry, fissure, trees, props };
}

export class Chunk {
  constructor(id, x, seed, GY) {
    this.id = id;
    this.x = x;
    this.GY = GY;
    this.gen = 0;
    this.seed = seed;
    this.h = null;
    this.laundryLine = null;
    this.regenerate(seed);
  }

  regenerate(seed) {
    this.seed = seed;
    this.gen++;
    const d = genChunkData(seed);
    this.h = d.h;
    this.pond = d.pond;
    this.laundry = d.laundry;
    this.fissure = d.fissure;
    this.trees = d.trees;
    this.props = d.props;
    this.laundryLine = d.laundry ? buildLaundry(this) : null;
  }

  hAt(localX) {
    if (localX <= 0) return this.h[0];
    if (localX >= CHUNK_W) return this.h[COLS];
    const f = localX / COL_STEP;
    const i = f | 0;
    const t = f - i;
    return this.h[i] * (1 - t) + this.h[i + 1] * t;
  }

  topY(localX) {
    return this.GY + this.hAt(localX);
  }
}

// --- deterministic opening layout (so the first screen always shows the good stuff) ---

function seedFor(pred, start) {
  for (let s = start; s < start + 40000; s++) {
    if (pred(genChunkData(s))) return s;
  }
  return start;
}

export function pickInitialSeeds() {
  // chunk at world 960: laundry line left of the traveller (local 118..150), no fissure so the opening stays clean
  const seedA = seedFor((d) => d.laundry && !d.pond && !d.fissure && d.laundry.x0 >= 118 && d.laundry.x0 <= 150 && d.laundry.x1 <= 232, 11);
  // chunk at world 1200: pond right beside the start (local 20..34), laundry far away or none
  const seedB = seedFor((d) => d.pond && d.pond.x >= 20 && d.pond.x <= 34 && d.pond.w >= 34 && d.pond.w <= 44 && (!d.laundry || d.laundry.x0 >= 128), 101);
  // chunk at world 1440: fissure + pond → magma fissure + lava pool in the lava biome
  const seedC = seedFor((d) => d.fissure && d.pond && d.fissure.x0 >= 8 && d.fissure.x0 <= 36 && d.fissure.x1 <= d.pond.x - 10 && d.pond.x + d.pond.w <= 232, 211);
  return { seedA, seedB, seedC };
}

export class World {
  constructor(GY, startX = 1200) {
    this.GY = GY;
    this.startX = startX;
    this.chunks = [];
    this.recycledCount = 0;
    this.seedCounter = 5000;
    this.poolMin = 0;
    this.poolMax = 0;
    this.lastRecycled = null;
    this.inited = false;
  }

  init(viewW) {
    const px = this.startX;
    const leftMost = Math.floor((px - viewW / 2) / CHUNK_W) * CHUNK_W;
    const seeds = pickInitialSeeds();
    // fixture chunks by absolute world x: 960 laundry · 1200 pond · 1440 fissure + pond
    const fixture = {};
    fixture[960] = seeds.seedA;
    fixture[1200] = seeds.seedB;
    fixture[1440] = seeds.seedC;
    this.chunks = [];
    for (let i = 0; i < CHUNK_COUNT; i++) {
      const x = leftMost + i * CHUNK_W;
      const seed = fixture[x] !== undefined ? fixture[x] : 301 + i * 17 + 3;
      this.chunks.push(new Chunk(i, x, seed, this.GY));
    }
    this.poolMin = leftMost;
    this.poolMax = leftMost + (CHUNK_COUNT - 1) * CHUNK_W;
    this.recycledCount = 0;
    this.lastRecycled = null;
    this.inited = true;
  }

  // World y offset (relative to GY: positive = lower) at world x.
  terrainH(worldX) {
    const c = this.chunkAt(worldX);
    if (!c) return 0;
    return c.hAt(worldX - c.x);
  }

  terrainY(worldX) {
    return this.GY + this.terrainH(worldX);
  }

  chunkAt(worldX) {
    const cs = this.chunks;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (worldX >= c.x && worldX < c.x + CHUNK_W) return c;
    }
    let best = cs[0], bd = Infinity;
    for (let i = 0; i < cs.length; i++) {
      const d = worldX < cs[i].x ? cs[i].x - worldX : worldX - (cs[i].x + CHUNK_W);
      if (d < bd) { bd = d; best = cs[i]; }
    }
    return best;
  }

  _recycle(c, newX) {
    c.x = newX;
    c.regenerate(this.seedCounter++);
    this.recycledCount++;
    this.lastRecycled = { id: c.id, gen: c.gen, seed: c.seed };
  }

  // Recycle chunks that leave the camera window to the opposite end of the ring.
  // The pool always spans 10 chunks (2400 px) starting at/just before the camera's left edge.
  update(camLeft) {
    const cs = this.chunks;
    let guard = 0;
    while (guard++ < 30) {
      let minC = cs[0], maxC = cs[0];
      for (let i = 1; i < cs.length; i++) {
        if (cs[i].x < minC.x) minC = cs[i];
        if (cs[i].x > maxC.x) maxC = cs[i];
      }
      if (minC.x + CHUNK_W < camLeft) {
        this._recycle(minC, maxC.x + CHUNK_W);
        continue;
      }
      if (camLeft < minC.x) {
        this._recycle(maxC, minC.x - CHUNK_W);
        continue;
      }
      this.poolMin = minC.x;
      this.poolMax = maxC.x;
      break;
    }
  }

  wrapChunkCam(camX) {
    return this.poolMin + mod(camX - this.poolMin, POOL_SPAN);
  }

  ordered() {
    return this.chunks.slice().sort((a, b) => a.x - b.x);
  }
}

export { lerp };
