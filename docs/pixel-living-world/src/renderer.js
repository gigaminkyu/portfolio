// renderer.js — the 15-layer parallax stack + terrain/dressing drawing + exploded layer view.
// Layers are numbered back → front; every layer is pure flat pixel art drawn through the
// palette LUT (css strings), offset by camX * parallax. That is the entire "3D" trick.

import { rect, disc, ellipse, pix, line, quad, dither, clamp, lerp, mod } from './draw.js';
import { hash, hash2, valueNoise, CHUNK_W } from './chunks.js';

export const LAYERS = [
  { id: 0,  key: 'sky',      name: 'SKY + SUN',         short: 'SKY',       parallax: 0.00, focus: 0.22, band: 3 },
  { id: 1,  key: 'clouds',   name: 'FAR CLOUDS',        short: 'CLOUDS',    parallax: 0.02, focus: 0.15, band: 3 },
  { id: 2,  key: 'haze',     name: 'HAZE RIDGES',       short: 'HAZE',      parallax: 0.04, focus: 0.58, band: 3 },
  { id: 3,  key: 'mtnFar',   name: 'FAR MOUNTAINS',     short: 'MTN FAR',   parallax: 0.08, focus: 0.61, band: 4 },
  { id: 4,  key: 'mtnMid',   name: 'MID PEAKS',         short: 'MTN MID',   parallax: 0.13, focus: 0.56, band: 4 },
  { id: 5,  key: 'aqueduct', name: 'AQUEDUCT + TOWERS', short: 'AQUEDUCT',  parallax: 0.19, focus: 0.55, band: 4 },
  { id: 6,  key: 'forest',   name: 'FAR FOREST LINE',   short: 'FOREST',    parallax: 0.27, focus: 0.61, band: 3 },
  { id: 7,  key: 'pines',    name: 'MISTY PINES',       short: 'PINES',     parallax: 0.36, focus: 0.57, band: 4 },
  { id: 8,  key: 'canopy',   name: 'NEAR CANOPY',       short: 'CANOPY',    parallax: 0.46, focus: 0.47, band: 4 },
  { id: 9,  key: 'ruins',    name: 'MID RUINS',         short: 'RUINS',     parallax: 0.58, focus: 0.66, band: 4 },
  { id: 10, key: 'bgGrass',  name: 'BG GRASS + ROCKS',  short: 'BG GRASS',  parallax: 0.78, focus: 0.72, band: 3 },
  { id: 11, key: 'terrain',  name: 'PLAYABLE TERRAIN',  short: 'TERRAIN',   parallax: 1.00, focus: 0.755, band: 3 },
  { id: 12, key: 'props',    name: 'PROPS + TREES',     short: 'PROPS',     parallax: 1.00, focus: 0.69, band: 3 },
  { id: 13, key: 'cloth',    name: 'CLOTH LINES',       short: 'CLOTH',     parallax: 1.00, focus: 0.61, band: 3 },
  { id: 14, key: 'fg',       name: 'FOREGROUND FRAME',  short: 'FOREGROUND',parallax: 1.30, focus: 0.94, band: 2 },
];

export const LAYER_COUNT = LAYERS.length; // 15

const POND_SURFACE = 1.5;

function snowAmount(F) { return clamp((F.snow - 0.1) / 0.9, 0, 1); }
function iceAmount(F) { return clamp((F.ice - 0.3) / 0.7, 0, 1); }
function lavaAmount(F) { return clamp((F.lava - 0.15) / 0.85, 0, 1); }

function checkerRow(ctx, W, y, color, phase) {
  ctx.fillStyle = color;
  for (let x = (phase & 1); x < W; x += 2) ctx.fillRect(x, y, 1, 1);
}

function drawCloud(ctx, cx, cy, s, C) {
  const w = Math.max(8, Math.round(24 * s));
  const h = Math.max(2, Math.round(4 * s));
  const b1 = Math.round(6 * s), b2 = Math.round(3.5 * s), b3 = Math.round(5 * s);
  ctx.fillStyle = C.cloud;
  ctx.fillRect(cx + Math.round(w * 0.14), cy - b1, Math.round(w * 0.34), b1);
  ctx.fillRect(cx + Math.round(w * 0.40), cy - b2, Math.round(w * 0.32), b2);
  ctx.fillRect(cx + Math.round(w * 0.66), cy - b3, Math.round(w * 0.22), b3);
  ctx.fillRect(cx, cy, w, h);
  ctx.fillStyle = C.cloudShade;
  ctx.fillRect(cx + 1, cy + h - 1, w - 2, 1);
  ctx.fillRect(cx + Math.round(w * 0.14), cy - 1, Math.round(w * 0.34), 1);
  ctx.fillRect(cx + Math.round(w * 0.66), cy - 1, Math.round(w * 0.22), 1);
}

// upper half-disc snow cap used on foliage
function snowCap(ctx, cx, cy, r, amt, C) {
  const rr = Math.max(1, Math.round(r * (0.5 + 0.3 * amt)));
  ctx.fillStyle = C.snow;
  const dyMax = Math.round(rr * 0.25);
  for (let dy = -rr; dy <= dyMax; dy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, rr * rr - dy * dy)));
    const y = Math.round(cy + dy);
    for (let x = -w; x <= w; x++) {
      if (dy > 0 && ((x + y) & 1)) continue;
      ctx.fillRect(Math.round(cx) + x, y, 1, 1);
    }
  }
  ctx.fillStyle = C.snowShade;
  ctx.fillRect(Math.round(cx - rr * 0.5), Math.round(cy + dyMax), Math.max(1, Math.round(rr)), 1);
}

export class Renderer {
  constructor(W, H, GY) {
    this.W = W;
    this.H = H;
    this.GY = GY;
    this.scratch = null;
    this.scratchCtx = null;
    this.strips = null;
    this.stripSig = '';
    this.expTop = 0;
    this.expBottom = 0;
  }

  // logical-pixel space kept clear for the top bar / bottom palette panel in exploded view
  setExplodeReserve(top, bottom) {
    this.expTop = top;
    this.expBottom = bottom;
  }

  setSize(W, H, GY) {
    this.W = W;
    this.H = H;
    this.GY = GY;
    if (this.scratch && (this.scratch.width !== W || this.scratch.height !== H)) {
      this.scratch.width = W;
      this.scratch.height = H;
      this.scratchCtx = this.scratch.getContext('2d', { willReadFrequently: true });
      this.scratchCtx.imageSmoothingEnabled = false;
      this.strips = null;
    }
  }

  ensureScratch() {
    if (!this.scratch) {
      this.scratch = document.createElement('canvas');
      this.scratch.width = this.W;
      this.scratch.height = this.H;
      this.scratchCtx = this.scratch.getContext('2d', { willReadFrequently: true });
      this.scratchCtx.imageSmoothingEnabled = false;
    }
  }

  drawLayer(ctx, i, S) {
    switch (LAYERS[i].key) {
      case 'sky': return this.lSky(ctx, S);
      case 'clouds': return this.lClouds(ctx, S);
      case 'haze': return this.lHaze(ctx, S);
      case 'mtnFar': return this.lMountains(ctx, S, 0);
      case 'mtnMid': return this.lMountains(ctx, S, 1);
      case 'aqueduct': return this.lAqueduct(ctx, S);
      case 'forest': return this.lForest(ctx, S);
      case 'pines': return this.lPines(ctx, S);
      case 'canopy': return this.lCanopy(ctx, S);
      case 'ruins': return this.lRuins(ctx, S);
      case 'bgGrass': return this.lBgGrass(ctx, S);
      case 'terrain': return this.lTerrain(ctx, S);
      case 'props': return this.lProps(ctx, S);
      case 'cloth': return this.lCloth(ctx, S);
      case 'fg': return this.lForeground(ctx, S);
    }
  }

  // Normal playable view: layers 0..13 → actors/fx → layer 14.
  drawScene(ctx, S, drawActors) {
    for (let i = 0; i <= 13; i++) this.drawLayer(ctx, i, S);
    if (drawActors) drawActors(ctx, S);
    this.drawLayer(ctx, 14, S);
  }

  // ============================ 15 LAYERS ============================

  // L00 — sky bands, sun, stars
  lSky(ctx, S) {
    const { W, H, GY, time, css: C, feat: F, camX } = S;
    const y1 = Math.round(H * 0.20);
    const y2 = Math.round(H * 0.40);
    rect(ctx, 0, 0, W, H, C.sky0);
    rect(ctx, 0, y1, W, H - y1, C.sky1);
    rect(ctx, 0, y2, W, H - y2, C.sky2);
    // dithered seams (pixel-art banding, no gradients)
    checkerRow(ctx, W, y1 - 2, C.sky1, 0);
    checkerRow(ctx, W, y1 - 1, C.sky1, 1);
    checkerRow(ctx, W, y1, C.sky0, 0);
    checkerRow(ctx, W, y2 - 3, C.sky2, 1);
    checkerRow(ctx, W, y2 - 2, C.sky2, 0);
    checkerRow(ctx, W, y2 - 1, C.sky2, 1);
    checkerRow(ctx, W, y2, C.sky1, 0);
    checkerRow(ctx, W, y2 + 1, C.sky1, 1);

    // stars / embers in the upper sky
    const starAmt = clamp(F.lava * 0.95 + F.snow * 0.5 + F.ice * 0.35, 0, 1);
    if (starAmt > 0.05) {
      ctx.fillStyle = C.star;
      for (let k = 0; k < 30; k++) {
        const sx = Math.floor(hash2(k, 101) * W);
        const sy = Math.floor(hash2(k, 131) * y1 * 1.15);
        const tw = 0.55 + 0.45 * Math.sin(time * 1.8 + k * 1.7);
        if (hash2(k, 151) < starAmt * tw) ctx.fillRect(sx, sy, 1, 1);
      }
    }

    // sun disc + dithered halo rings
    const cx = Math.round(W * 0.73);
    const cy = Math.round(H * 0.165);
    const r = Math.max(5, Math.round(Math.min(W, H) * 0.052));
    const drawRing = (r0, r1, color, phase) => {
      ctx.fillStyle = color;
      for (let dy = -r1; dy <= r1; dy++) {
        const yo = Math.floor(Math.sqrt(Math.max(0, r1 * r1 - dy * dy)));
        const yi = r0 > 0 ? Math.ceil(Math.sqrt(Math.max(0, r0 * r0 - dy * dy))) : 0;
        for (let x = -yo; x <= yo; x++) {
          const ax = Math.abs(x);
          if (ax < yi) continue;
          if (((x + dy + phase) & 1) === 0) ctx.fillRect(cx + x, cy + dy, 1, 1);
        }
      }
    };
    drawRing(r + 3, r + 9, C.sunHalo, 0);
    drawRing(r + 11, r + 17, C.sunHalo, 1);
    disc(ctx, cx, cy, r, C.sun);
    // tiny top glint
    pix(ctx, cx - Math.round(r * 0.3), cy - Math.round(r * 0.35), C.cloud);
  }

  // L01 — far clouds
  lClouds(ctx, S) {
    const { W, H, camX, time, css: C } = S;
    const off = camX * 0.02 + time * 1.1;
    const baseY = Math.round(H * 0.07);
    const bandH = Math.round(H * 0.21);
    const P = 220;
    const k0 = Math.floor((off - 80) / P) - 1;
    const k1 = Math.floor((off + W + 80) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      const h1 = hash2(k, 11), h2 = hash2(k, 23), h3 = hash2(k, 37);
      const cx = Math.round(k * P + h1 * 90 - off);
      const cy = Math.round(baseY + h2 * bandH);
      const s = 0.7 + h3 * 0.75;
      drawCloud(ctx, cx, cy, s, C);
      if (h2 > 0.3) drawCloud(ctx, cx + Math.round(64 + h1 * 46), cy + 9 + Math.round(h3 * 9), s * 0.55, C);
    }
  }

  // L02 — distant haze ridges (two soft value-noise silhouettes)
  lHaze(ctx, S) {
    const { W, H, GY, camX, css: C } = S;
    const off = camX * 0.04;
    const pass = (color, base, amp, wl, seed, ditherColor) => {
      ctx.fillStyle = color;
      let prevY = 0;
      for (let x = 0; x < W; x++) {
        const n = valueNoise((x + off) / wl, seed) - 0.5;
        const n2 = valueNoise((x + off) / (wl * 0.34), seed + 7) - 0.5;
        const y = Math.round(base - n * 2 * amp - n2 * amp * 0.5);
        ctx.fillRect(x, y, 1, this.H - y);
        if (x % 2 === 0 && y !== prevY) ctx.fillRect(x, y - 1, 1, 1);
        prevY = y;
      }
    };
    pass(C.hazeFar, GY - H * 0.165, H * 0.055, 100, 51);
    pass(C.hazeNear, GY - H * 0.112, H * 0.045, 78, 83);
  }

  // L03 / L04 — far mountains (variant 0) and mid peaks (variant 1)
  lMountains(ctx, S, variant) {
    const { W, H, GY, camX, css: C, feat: F } = S;
    const P = variant === 0 ? 220 : 210;
    const par = variant === 0 ? 0.08 : 0.13;
    const off = camX * par;
    const baseY = GY + (variant === 0 ? H * 0.015 : H * 0.035);
    const hMin = H * (variant === 0 ? 0.10 : 0.16);
    const hMax = H * (variant === 0 ? 0.24 : 0.31);
    const hwMul = variant === 0 ? 2.6 : 1.25; // far = broad overlapping range, mid = sharper
    const colBase = variant === 0 ? C.mtnFar : C.mtnMid;
    const colLit = variant === 0 ? C.mtnFarLit : C.mtnMidLit;
    const colShade = variant === 0 ? C.mtnFarShade : C.mtnMidShade;
    const seed = variant === 0 ? 300 : 600;

    const peaks = [];
    const k0 = Math.floor((off - 160) / P) - 1;
    const k1 = Math.floor((off + W + 160) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      const h = hMin + hash2(k, seed + 1) * (hMax - hMin);
      peaks.push({
        x: k * P + hash2(k, seed + 2) * P * 0.55,
        h,
        hw: h * hwMul * (0.85 + hash2(k, seed + 3) * 0.55),
        jig: 1 + Math.floor(hash2(k, seed + 4) * 3),
      });
    }
    const ridge = new Int16Array(W + 1);
    for (let x = 0; x <= W; x++) {
      const wx = x + off;
      // variant 0 sits on a continuous low foothill line; variant 1 rises straight from the base
      let y = variant === 0 ? baseY - H * 0.075 - (valueNoise(wx / 55, 311) - 0.5) * H * 0.032 : baseY;
      for (let p = 0; p < peaks.length; p++) {
        const pk = peaks[p];
        const t = 1 - Math.abs(wx - pk.x) / pk.hw;
        if (t > 0) {
          // slight stair-stepped peak shoulders
          const ty = baseY - pk.h * t - (t > 0.25 && t < 0.55 ? pk.jig : 0);
          if (ty < y) y = ty;
        }
      }
      ridge[x] = Math.round(y);
    }
    // body
    ctx.fillStyle = colBase;
    for (let x = 0; x < W; x++) ctx.fillRect(x, ridge[x], 1, H - ridge[x]);
    // lit / shaded faces
    ctx.fillStyle = colLit;
    for (let x = 0; x < W; x++) {
      const dy = ridge[x + 1] - ridge[x];
      if (dy > 0) { // descending to the right → sun-facing slope
        ctx.fillRect(x, ridge[x], 1, 2);
        if (((x + ridge[x]) & 1) === 0) ctx.fillRect(x, ridge[x] + 2, 1, 1);
        if (dy > 3) ctx.fillRect(x, ridge[x] + 3, 1, 1);
      }
    }
    ctx.fillStyle = colShade;
    for (let x = 0; x < W; x++) {
      const dy = ridge[x + 1] - ridge[x];
      if (dy < 0) ctx.fillRect(x, ridge[x], 1, 2);
    }
    // snow caps on the high peaks
    const snowAmt = snowAmount(F);
    if (snowAmt > 0.08) {
      const lineY = baseY - hMax * 0.52;
      const span = Math.max(1, (baseY - hMax * 0.52) - (baseY - hMax));
      ctx.fillStyle = C.snowCap;
      for (let x = 0; x < W; x++) {
        const alt = (baseY - (ridge[x] + ridge[x + 1]) * 0.5);
        if (alt > span * 0.55) {
          const t = clamp((alt - span * 0.55) / (span * 0.45), 0, 1);
          const rows = Math.round(snowAmt * (1 + 4.5 * t));
          for (let r = 0; r < rows; r++) {
            if (r === rows - 1 && ((x + r) & 1)) continue;
            ctx.fillRect(x, ridge[x] + r, 1, 1);
          }
        }
      }
    }
  }

  // L05 — ruined aqueduct arcade + watchtowers
  lAqueduct(ctx, S) {
    const { W, H, GY, camX, time, css: C, feat: F } = S;
    const off = camX * 0.19;
    const P = 78;
    const yTop = Math.round(GY - H * 0.205);
    const deckH = 3;
    const archH = Math.max(6, Math.round(H * 0.072));
    const pillarW = 8;
    const snowAmt = snowAmount(F);
    const pid0 = Math.floor((off - P) / P);
    const pid1 = Math.floor((off + W + P) / P);

    // watchtowers first (behind the arcade)
    for (let pid = pid0; pid <= pid1; pid++) {
      if (hash2(pid, 91) > 0.42) continue;
      const tx = Math.round(pid * P + P * 0.5 - 9 - off);
      if (tx < -24 || tx > W + 24) continue;
      const th = Math.round(H * 0.095);
      const top = yTop - th;
      const bodyH = H - (top + 3);
      rect(ctx, tx, top + 3, 18, bodyH, C.aquaStone);
      rect(ctx, tx, top + 3, 2, bodyH, C.aquaShade);
      rect(ctx, tx + 15, top + 3, 3, bodyH, C.aquaLit);
      // crenellations (one often broken)
      const brk = hash2(pid, 97) < 0.5 ? 1 + Math.floor(hash2(pid, 101) * 2) : -1;
      for (let t = 0; t < 4; t++) {
        if (t === brk) continue;
        rect(ctx, tx + t * 5, top, 3, 3, C.aquaStone);
        rect(ctx, tx + t * 5 + 2, top, 1, 3, C.aquaLit);
      }
      // window slits
      rect(ctx, tx + 5, top + 8, 2, 4, C.aquaShade);
      rect(ctx, tx + 11, top + 13, 2, 3, C.aquaShade);
      rect(ctx, tx + 7, top + 3, 10, 1, C.aquaLit);
      if (snowAmt > 0.1) {
        rect(ctx, tx, top - 1, 18, 1, C.snowCap);
        for (let t = 0; t < 4; t++) if (t !== brk) rect(ctx, tx + t * 5, top - 1, 3, 1, C.snowCap);
      }
      // moss streaks
      if (snowAmt < 0.4) rect(ctx, tx + 3, top + 5, 1, 6 + Math.round(hash2(pid, 113) * 8), C.aquaMoss);
    }

    // arcade: per-column solid span [tops[x], bots[x]); the arch holes stay transparent
    const tops = new Int16Array(W);
    const bots = new Int16Array(W);
    const kinds = new Int8Array(W); // 0 = none, 1 = pillar, 2 = deck + spandrel
    for (let x = 0; x < W; x++) {
      const wx = x + off;
      const pid = Math.floor(wx / P);
      const u = wx - pid * P;
      const broken = hash2(pid, 5) < 0.28;
      if (u < pillarW) {
        let top = yTop;
        if (broken) top = yTop + 3 + Math.floor(hash2(pid, 17) * (H * 0.05));
        tops[x] = Math.round(top);
        bots[x] = H;
        kinds[x] = 1;
      } else if (!broken) {
        const v = (u - pillarW) / (P - pillarW);
        const archY = yTop + deckH + Math.round(archH * (1 - Math.sin(Math.PI * v)));
        tops[x] = yTop;
        bots[x] = archY;
        kinds[x] = 2;
      } else {
        kinds[x] = 0;
      }
    }
    // stone body
    ctx.fillStyle = C.aquaStone;
    for (let x = 0; x < W; x++) {
      if (!kinds[x]) continue;
      const t = tops[x], b = Math.min(H, bots[x]);
      if (b > t) ctx.fillRect(x, t, 1, b - t);
    }
    // shade: pillar left edge + underside of the arch curve
    ctx.fillStyle = C.aquaShade;
    for (let x = 0; x < W; x++) {
      if (!kinds[x]) continue;
      const wx = x + off;
      const pid = Math.floor(wx / P);
      const u = wx - pid * P;
      if (kinds[x] === 1 && u < 2) ctx.fillRect(x, tops[x], 1, H - tops[x]);
      if (kinds[x] === 2 && bots[x] < H) ctx.fillRect(x, bots[x] - 1, 1, 1);
    }
    // lit: sunlit deck top, pillar right edge, 1px arch rim
    ctx.fillStyle = C.aquaLit;
    for (let x = 0; x < W; x++) {
      if (!kinds[x]) continue;
      const wx = x + off;
      const pid = Math.floor(wx / P);
      const u = wx - pid * P;
      if (kinds[x] === 2) {
        ctx.fillRect(x, tops[x], 1, 1);
        if (bots[x] - 2 > tops[x] + deckH) ctx.fillRect(x, bots[x] - 2, 1, 1);
      }
      if (kinds[x] === 1 && u >= pillarW - 2) ctx.fillRect(x, tops[x], 1, H - tops[x]);
    }
    // recess line just under the deck
    ctx.fillStyle = C.aquaShade;
    for (let x = 0; x < W; x++) if (kinds[x] === 2) ctx.fillRect(x, yTop + deckH, 1, 1);
    // moss / hanging vines under the deck
    if (snowAmt < 0.45) {
      ctx.fillStyle = C.aquaMoss;
      for (let pid = pid0; pid <= pid1; pid++) {
        if (hash2(pid, 5) < 0.28) continue;
        for (let j = 0; j < 3; j++) {
          const hx = Math.floor(hash2(pid * 7 + j, 23) * (P - pillarW - 4)) + pillarW + 2;
          const vx = Math.round(pid * P + hx - off);
          if (vx < 0 || vx >= W) continue;
          const len = 2 + Math.floor(hash2(pid * 7 + j, 29) * 5);
          // hang from the arch rim at this column (not from the deck inside the hole)
          if (kinds[vx] !== 2) continue;
          ctx.fillRect(vx, bots[vx], 1, len);
        }
      }
    }
    // snow on deck
    if (snowAmt > 0.1) {
      ctx.fillStyle = C.snowCap;
      for (let x = 0; x < W; x++) {
        if (kinds[x] === 2) ctx.fillRect(x, tops[x] - 1, 1, 1);
        else if (kinds[x] === 1) ctx.fillRect(x, tops[x] - 1, 1, 1);
      }
    }
  }

  // L06 — far forest line
  lForest(ctx, S) {
    const { W, H, GY, camX, css: C } = S;
    const off = camX * 0.27;
    const yb = Math.round(GY - H * 0.085);
    const P = 19;
    rect(ctx, 0, yb + 3, W, H - yb - 3, C.forestFar);
    const k0 = Math.floor((off - 30) / P) - 1;
    const k1 = Math.floor((off + W + 30) / P) + 1;
    ctx.fillStyle = C.forestFar;
    for (let k = k0; k <= k1; k++) {
      const cx = Math.round(k * P + hash2(k, 41) * 14 - off);
      const r = Math.round(H * 0.024 + hash2(k, 43) * H * 0.026);
      const cy = Math.round(yb + 2 + hash2(k, 47) * 3 - r);
      disc(ctx, cx, cy, r, C.forestFar);
    }
    ctx.fillStyle = C.forestFar2;
    for (let k = k0; k <= k1; k++) {
      const cx = Math.round(k * P + 9 + hash2(k, 51) * 10 - off);
      const r = Math.round(H * 0.016 + hash2(k, 53) * H * 0.02);
      const cy = Math.round(yb + 7 + hash2(k, 57) * 2 - r);
      disc(ctx, cx, cy, r, C.forestFar2);
    }
  }

  // L07 — misty pines + haze band
  lPines(ctx, S) {
    const { W, H, GY, camX, time, css: C, feat: F } = S;
    const off = camX * 0.36;
    const snowAmt = snowAmount(F);
    const baseY = Math.round(GY + H * 0.01);
    const P = 20;
    const k0 = Math.floor((off - 40) / P) - 1;
    const k1 = Math.floor((off + W + 40) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      if (hash2(k, 61) < 0.08) continue;
      const cx = Math.round(k * P + hash2(k, 63) * 10 - off);
      const hgt = Math.round(H * (0.13 + hash2(k, 67) * 0.11));
      this.drawPine(ctx, cx, baseY + Math.round(hash2(k, 69) * 4), hgt, C, snowAmt);
    }
    // mist band (thin dithered drifting haze)
    const mY0 = Math.round(GY - H * 0.085);
    const mY1 = Math.round(GY - H * 0.02);
    const shift = Math.floor(camX * 0.42 + time * 2);
    ctx.fillStyle = C.mist;
    for (let y = mY0; y < mY1; y++) {
      const t = (y - mY0) / Math.max(1, mY1 - mY0);
      const dens = Math.sin(Math.PI * t) * 0.12;
      for (let x = 0; x < W; x++) {
        const h = hash2((x + shift) >> 1, y);
        if (h < dens) ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  drawPine(ctx, cx, baseY, hgt, C, snowAmt) {
    // trunk
    rect(ctx, cx - 1, baseY - Math.round(hgt * 0.16), 2, Math.round(hgt * 0.16) + 3, C.pineShade);
    const tiers = 3;
    for (let t = 0; t < tiers; t++) {
      const tierBottom = baseY - Math.round(t * hgt * 0.24) - Math.round(hgt * 0.08);
      const tierTop = tierBottom - Math.round(hgt * 0.48);
      const half = Math.max(2, Math.round(hgt * 0.30 * (1 - t * 0.2)));
      const capRows = snowAmt > 0.12 ? Math.round((1 + 4 * snowAmt) * (1 - t * 0.15)) : 0;
      for (let y = tierTop; y < tierBottom; y++) {
        const p = (y - tierTop) / Math.max(1, tierBottom - tierTop);
        const serr = ((y - tierTop) % 3 === 0) ? 1 : 0;
        const w = Math.max(1, Math.round(half * p) + serr);
        const isSnow = y - tierTop < capRows;
        ctx.fillStyle = isSnow ? C.snowCap : C.pine;
        if (isSnow) {
          ctx.fillRect(cx - w, y, 1 + w, 1);
          ctx.fillRect(cx, y, w + 1, 1);
        } else {
          ctx.fillRect(cx - w, y, w + 1, 1);
          ctx.fillStyle = C.pineLit;
          ctx.fillRect(cx + 1, y, w, 1);
        }
      }
      if (capRows > 0) {
        ctx.fillStyle = C.snowShade;
        ctx.fillRect(cx, tierTop + capRows, Math.max(1, Math.round(half * 0.5)), 1);
      }
    }
  }

  // L08 — near canopy (season-cycled foliage)
  lCanopy(ctx, S) {
    const { W, H, GY, camX, css: C, feat: F } = S;
    const off = camX * 0.46;
    const snowAmt = snowAmount(F);
    const lavaAmt = lavaAmount(F);
    const baseY = Math.round(GY - H * 0.015);
    const P = 150;
    const u = H / 180;
    const k0 = Math.floor((off - 90) / P) - 1;
    const k1 = Math.floor((off + W + 90) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      const sc = 0.82 + hash2(k, 71) * 0.45;
      const cx = Math.round(k * P + hash2(k, 73) * 70 - off);
      const cy = Math.round(baseY - H * 0.30 * sc);
      this.drawBigTree(ctx, cx, cy, baseY + 4, 15.5 * u * sc, C, snowAmt, lavaAmt, k);
    }
  }

  drawBigTree(ctx, cx, cy, baseY, r, C, snowAmt, lavaAmt, k) {
    // trunk
    const trunkTop = cy + Math.round(r * 0.25);
    rect(ctx, cx - 2, trunkTop, 4, baseY - trunkTop, C.trunk);
    rect(ctx, cx + 1, trunkTop, 1, baseY - trunkTop, C.trunkLit);
    rect(ctx, cx - 3, baseY - 2, 6, 3, C.trunk);
    // root flare pixel
    pix(ctx, cx - 3, baseY, C.trunk);

    const lobes = [
      [0, 0, 1.0], [-0.82, 0.16, 0.72], [0.84, 0.1, 0.78],
      [-0.42, -0.58, 0.68], [0.46, -0.52, 0.66], [0.02, 0.6, 0.6],
    ];
    // dark mass
    for (const l of lobes) disc(ctx, cx + l[0] * r, cy + l[1] * r, r * l[2], C.canopyDark);
    // mid
    for (const l of lobes) disc(ctx, cx + l[0] * r + 1.5, cy + l[1] * r - 1.5, r * l[2] * 0.74, C.canopyMid);
    // lit (sun side, upper right)
    for (const l of lobes) disc(ctx, cx + l[0] * r + 3.5, cy + l[1] * r - 3.5, r * l[2] * 0.46, C.canopyLit);
    // highlights
    for (const l of lobes) disc(ctx, cx + l[0] * r + 5, cy + l[1] * r - 5, Math.max(1, r * l[2] * 0.16), C.canopyHi);

    // snow clumps on the sun-side top lobes
    if (snowAmt > 0.1) {
      for (const l of lobes) {
        if (l[1] > 0.05) continue;
        snowCap(ctx, cx + l[0] * r + 1, cy + l[1] * r - r * l[2] * 0.55, r * l[2] * 0.72, snowAmt, C);
      }
    }
    // hanging vines (skip in deep snow / lava)
    if (snowAmt < 0.45 && lavaAmt < 0.45) {
      ctx.fillStyle = C.canopyDark;
      for (let v = 0; v < 4; v++) {
        const vx = Math.round(cx + (hash2(k * 13 + v, 81) - 0.5) * r * 1.5);
        const vy = Math.round(cy + r * (0.5 + hash2(k * 13 + v, 83) * 0.25));
        const len = 6 + Math.floor(hash2(k * 13 + v, 87) * r * 0.9);
        for (let j = 0; j < len; j++) {
          const wob = (j > len * 0.5 && ((j + v) & 1)) ? 1 : 0;
          ctx.fillRect(vx + wob, vy + j, 1, 1);
        }
      }
    }
  }

  // L09 — mid ruins: pillars, broken columns, moss
  lRuins(ctx, S) {
    const { W, H, GY, camX, css: C, feat: F } = S;
    const off = camX * 0.58;
    const snowAmt = snowAmount(F);
    const baseY = Math.round(GY + H * 0.02);
    const P = 94;
    const k0 = Math.floor((off - 70) / P) - 1;
    const k1 = Math.floor((off + W + 70) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      if (hash2(k, 77) > 0.56) continue;
      const px = Math.round(k * P + hash2(k, 79) * 62 - off);
      const w = 9 + Math.floor(hash2(k, 83) * 5);
      const h = Math.round(H * (0.115 + hash2(k, 85) * 0.15));
      const top = baseY - h;
      const broken = hash2(k, 89) < 0.55;
      // shaft
      rect(ctx, px, top + 3, w, baseY - top + H * 0.03, C.ruin);
      rect(ctx, px, top + 3, 2, baseY - top + H * 0.03, C.ruinShade);
      rect(ctx, px + w - 2, top + 3, 2, baseY - top + H * 0.03, C.ruinLit);
      // capital
      if (broken) {
        rect(ctx, px - 1, top + 1, Math.round(w * 0.6), 3, C.ruin);
        rect(ctx, px - 1, top + 1, Math.round(w * 0.6), 1, C.ruinLit);
        rect(ctx, px + Math.round(w * 0.3), top + 3, Math.round(w * 0.4), 3, C.ruin);
      } else {
        rect(ctx, px - 1, top, w + 2, 3, C.ruin);
        rect(ctx, px - 1, top, w + 2, 1, C.ruinLit);
        rect(ctx, px - 1, top + 2, w + 2, 1, C.ruinShade);
      }
      // fluting
      ctx.fillStyle = C.ruinShade;
      for (let f = 1; f < 3; f++) {
        const fxp = px + Math.round((w * f) / 3);
        for (let y = top + 6; y < baseY; y += 3) if (hash2(k * 31 + f, y) > 0.3) ctx.fillRect(fxp, y, 1, 2);
      }
      // moss
      ctx.fillStyle = C.ruinMoss;
      for (let m = 0; m < 5; m++) {
        const mx = px + 1 + Math.floor(hash2(k * 17 + m, 91) * (w - 2));
        const my = top + 4 + Math.floor(hash2(k * 17 + m, 93) * Math.min(18, h * 0.5));
        ctx.fillRect(mx, my, 1 + (m & 1), 1);
      }
      ctx.fillRect(px, baseY - 2, w, 1);
      // fallen block
      if (hash2(k, 97) < 0.5) {
        rect(ctx, px + w + 3, baseY - 4, 7, 5, C.ruin);
        rect(ctx, px + w + 3, baseY - 4, 7, 1, C.ruinLit);
        rect(ctx, px + w + 8, baseY - 3, 2, 4, C.ruinShade);
      }
      if (snowAmt > 0.1) {
        rect(ctx, px - 1, top - 1, broken ? Math.round(w * 0.6) : w + 2, 2, C.snow);
      }
    }
  }

  // L10 — background grass line + rocks
  lBgGrass(ctx, S) {
    const { W, H, GY, camX, css: C, feat: F } = S;
    const off = camX * 0.78;
    const snowAmt = snowAmount(F);
    const lavaAmt = lavaAmount(F);
    const texShift = Math.floor(off);
    for (let x = 0; x < W; x++) {
      const wx = x + off;
      const n = valueNoise(wx / 62, 121) - 0.5;
      const n2 = valueNoise(wx / 17, 127) - 0.5;
      const y = Math.round(GY - H * 0.05 - n * H * 0.03 - n2 * H * 0.008);
      ctx.fillStyle = C.bgGrass;
      ctx.fillRect(x, y, 1, H - y);
      // darker shadow row
      if ((x + texShift) % 3 === 0) {
        ctx.fillStyle = C.bgGrass2;
        ctx.fillRect(x, y + 2, 1, 1);
      }
    }
    // tufts
    ctx.fillStyle = C.bgGrass2;
    for (let x = 0; x < W; x++) {
      const wxi = x + texShift;
      if (hash2(wxi >> 1, 131) < 0.3) {
        const wx = x + off;
        const y = Math.round(GY - H * 0.05 - (valueNoise(wx / 62, 121) - 0.5) * H * 0.03);
        const hb = 1 + Math.floor(hash2(wxi, 137) * 3);
        ctx.fillRect(x, y - hb, 1, hb);
      }
    }
    // rocks
    const P = 74;
    const k0 = Math.floor((off - 30) / P) - 1;
    const k1 = Math.floor((off + W + 30) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      if (hash2(k, 141) < 0.42) continue;
      const rx = Math.round(k * P + hash2(k, 143) * 40 - off);
      const rs = 2 + Math.floor(hash2(k, 147) * 3);
      const ry = Math.round(GY - H * 0.052 + 2);
      ctx.fillStyle = C.bgRock;
      disc(ctx, rx, ry - rs + 1, rs, C.bgRock);
      ctx.fillStyle = C.bgRockLit;
      disc(ctx, rx + 1, ry - rs, Math.max(1, rs - 2), C.bgRockLit);
    }
    // tiny flowers
    if (snowAmt < 0.35) {
      for (let k = k0; k <= k1; k++) {
        if (hash2(k, 151) < 0.5) continue;
        const fx = Math.round(k * 37 + hash2(k, 153) * 30 - off);
        const fy = Math.round(GY - H * 0.055);
        ctx.fillStyle = [C.flowerA, C.flowerB, C.flowerC][k & 1 ? 0 : 1];
        ctx.fillRect(fx, fy - 1, 1, 1);
      }
    }
    // snow blanket on the bg grass line
    if (snowAmt > 0.1) {
      ctx.fillStyle = C.snow;
      for (let x = 0; x < W; x++) {
        const wx = x + off;
        const y = Math.round(GY - H * 0.05 - (valueNoise(wx / 62, 121) - 0.5) * H * 0.03) - 1;
        ctx.fillRect(x, y, 1, 1 + Math.round(snowAmt * 1.5));
      }
    }
    if (lavaAmt > 0.4) {
      // ember cracks on the bg strip
      ctx.fillStyle = C.lava4;
      for (let x = 0; x < W; x++) {
        if (hash2((x + texShift) >> 2, 161) < 0.06) {
          const wx = x + off;
          const y = Math.round(GY - H * 0.05 - (valueNoise(wx / 62, 121) - 0.5) * H * 0.03) + 2;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }

  // L11 — playable terrain: hills, soil strata, snow cover, fissures, ponds
  lTerrain(ctx, S) {
    const { W, H, GY, time, css: C, feat: F, world } = S;
    const cam = S.camChunkX;
    const snowAmt = snowAmount(F);
    const iceAmt = iceAmount(F);
    const lavaAmt = lavaAmount(F);
    const tops = new Int16Array(W);
    const chunkOf = new Array(W);
    for (let x = 0; x < W; x++) {
      const wx = cam + x;
      const c = world.chunkAt(wx);
      chunkOf[x] = c;
      tops[x] = Math.round(GY + c.hAt(wx - c.x));
    }

    // soil body
    ctx.fillStyle = C.groundMid;
    for (let x = 0; x < W; x++) ctx.fillRect(x, tops[x] + 3, 1, H - tops[x] - 3);

    // soil speckle blocks (2x2) anchored to world coordinates
    for (let sx = 0; sx < W; sx += 2) {
      const wx = Math.floor(cam + sx);
      const top = Math.min(tops[Math.min(W - 1, sx)], tops[Math.min(W - 1, sx + 1)]);
      for (let y = top + 7; y < H; y += 2) {
        const h = hash2(wx >> 1, y >> 1);
        if (h < 0.085) {
          ctx.fillStyle = C.groundDeep;
          ctx.fillRect(sx, y, 2, 2);
        } else if (h > 0.972) {
          ctx.fillStyle = C.groundSpeck;
          ctx.fillRect(sx, y, 2, 1);
        } else if (h > 0.94) {
          ctx.fillStyle = C.groundMidLit;
          ctx.fillRect(sx, y, 2, 1);
        }
      }
      // broken strata dashes
      for (let y = top + 11 + ((wx * 3) % 7 + 7) % 7; y < H; y += 9) {
        if (hash2(wx >> 1, y + 99) < 0.6) {
          ctx.fillStyle = C.groundMidLit;
          ctx.fillRect(sx, y, 2, 1);
        }
      }
    }

    // top cap: grass / crust
    for (let x = 0; x < W; x++) {
      const top = tops[x];
      const wx = Math.floor(cam + x);
      ctx.fillStyle = C.groundTop;
      ctx.fillRect(x, top, 1, 3);
      if (hash2(wx, 5) < 0.5) {
        ctx.fillStyle = C.groundHi;
        ctx.fillRect(x, top, 1, 1);
      }
      ctx.fillStyle = C.groundEdge;
      ctx.fillRect(x, top + 3, 1, 1);
      if (((x + top) & 1) === 0) ctx.fillRect(x, top + 4, 1, 1);
    }

    // grass blades (hidden gradually by snow)
    for (let x = 0; x < W; x++) {
      if (snowAmt > 0.5) break;
      const wx = Math.floor(cam + x);
      const hb = hash2(wx, 7);
      if (hb < 0.4 * (1 - snowAmt * 1.6)) {
        const top = tops[x];
        const bh = 1 + Math.floor(hash2(wx, 13) * 2.2);
        ctx.fillStyle = hash2(wx, 17) < 0.5 ? C.groundTop : C.groundHi;
        ctx.fillRect(x, top - bh, 1, bh);
      }
    }

    // snow accumulation
    if (snowAmt > 0.03) {
      for (let x = 0; x < W; x++) {
        const top = tops[x];
        const wx = Math.floor(cam + x);
        const th = Math.round(snowAmt * (1.5 + hash2(wx, 23) * 1.8));
        if (th <= 0) continue;
        ctx.fillStyle = C.snow;
        ctx.fillRect(x, top - th, 1, th + 3);
        if (hash2(wx, 29) < 0.3) {
          ctx.fillStyle = C.snowLit;
          ctx.fillRect(x, top - th, 1, 1);
        }
        if (((x + top) & 1) === 0) {
          ctx.fillStyle = C.snowShade;
          ctx.fillRect(x, top + 2, 1, 1);
        }
      }
    }

    // chunk features: fissures + ponds
    for (let ci = 0; ci < world.chunks.length; ci++) {
      const c = world.chunks[ci];
      const baseX = c.x - cam;
      if (baseX > W || baseX + CHUNK_W < 0) continue;

      // --- fissure (magma vent) ---
      if (c.fissure) {
        const f = c.fissure;
        for (let lx = f.x0; lx <= f.x1; lx++) {
          const x = Math.round(baseX + lx);
          if (x < 0 || x >= W) continue;
          const top = tops[x];
          const jag = hash2(Math.floor(lx / 3), c.seed & 255) < 0.3 ? 2 : 1;
          const depth = 1 + jag + (valueNoise(lx * 0.16, (c.seed & 1023) + 5) > 0.62 ? 2 : 0);
          if (lavaAmt > 0.3) {
            for (let r = 0; r <= depth; r++) {
              const k = mod(Math.floor(lx * 0.34) + r, 6);
              ctx.fillStyle = C['lava' + k];
              ctx.fillRect(x, top + r, 1, 1);
            }
            // glow pixels above the crack
            if (lavaAmt > 0.55 && hash2(lx, Math.floor(time * 3) + c.id) < 0.07) {
              ctx.fillStyle = C.ember;
              ctx.fillRect(x, top - 1 - Math.floor(hash2(lx, 3) * 3), 1, 1);
            }
          } else {
            // dry crack: thin, broken 1px hairline on the surface
            const sp = hash2(lx, (c.seed & 255) + 9);
            if (sp < 0.6) {
              ctx.fillStyle = C.crack;
              const dy = 1 + (sp < 0.22 ? 1 : 0);
              ctx.fillRect(x, top + dy, 1, 1);
              if (sp < 0.09) ctx.fillRect(x, top + dy + 1, 1, 1);
            }
          }
        }
      }

      // --- pond ---
      if (c.pond) {
        const p = c.pond;
        const wsY = GY + 2;
        const isLava = lavaAmt > 0.5;
        const frozen = iceAmt > 0.25;
        for (let lx = Math.floor(p.x); lx <= Math.ceil(p.x + p.w); lx++) {
          const x = Math.round(baseX + lx);
          if (x < 0 || x >= W) continue;
          const top = tops[x];
          const wx = Math.floor(c.x + lx);
          if (top <= wsY) continue;
          const depth = top - wsY;
          if (isLava) {
            for (let y = wsY; y < top; y++) {
              const d = y - wsY;
              const k = mod(Math.floor(wx * 0.5) + d, 6);
              ctx.fillStyle = C['lava' + k];
              ctx.fillRect(x, y, 1, 1);
            }
            // bubbles
            const bk = hash2(wx >> 1, Math.floor(time * 3));
            if (bk < 0.05) {
              ctx.fillStyle = C.lava5;
              ctx.fillRect(x, wsY - 1, 1, 1);
            }
          } else if (frozen) {
            for (let y = wsY; y < top; y++) {
              ctx.fillStyle = (y - wsY) < 1 ? C.ice : C.iceDeep;
              ctx.fillRect(x, y, 1, 1);
            }
            // ice sheet + cracks + glints
            ctx.fillStyle = C.ice;
            ctx.fillRect(x, wsY - 1, 1, 2);
            if (hash2(wx, 41) < 0.5) {
              ctx.fillStyle = C.iceCrack;
              const cy2 = wsY - 1 + (hash2(wx, 43) < 0.5 ? 0 : 1);
              ctx.fillRect(x, cy2, 1, 1);
            }
            const gl = hash2(wx, Math.floor(time * 1.6));
            if (gl < 0.045) {
              ctx.fillStyle = C.iceShine;
              ctx.fillRect(x, wsY - 2, 1, 1);
            }
          } else {
            for (let y = wsY; y < top; y++) {
              const d = y - wsY;
              let k;
              if (d === 0) k = 2 + (Math.floor(wx / 3) & 1);
              else k = mod(Math.floor(wx * 0.34) + d, 4);
              ctx.fillStyle = C['water' + k];
              ctx.fillRect(x, y, 1, 1);
            }
            // moving surface glint
            if (mod(wx + Math.floor(time * 6), 17) === 0) {
              ctx.fillStyle = C.water3;
              ctx.fillRect(x, wsY, 1, 1);
            }
          }
        }
        // shoreline highlight
        if (!isLava) {
          for (let side = 0; side < 2; side++) {
            const lx = side === 0 ? Math.floor(p.x) - 1 : Math.ceil(p.x + p.w) + 1;
            const x = Math.round(baseX + lx);
            if (x < 0 || x >= W) continue;
            ctx.fillStyle = snowAmt > 0.15 ? C.snow : C.groundHi;
            ctx.fillRect(x, tops[x], 1, 1);
          }
        }
      }
    }
  }

  // L12 — in-world props: trees, bushes, rocks, flowers, lanterns, reeds
  lProps(ctx, S) {
    const { W, H, GY, camChunkX: cam, css: C, feat: F, world } = S;
    const snowAmt = snowAmount(F);
    const lavaAmt = lavaAmount(F);
    const u = H / 180;
    for (let ci = 0; ci < world.chunks.length; ci++) {
      const c = world.chunks[ci];
      const baseX = c.x - cam;
      if (baseX > W + 40 || baseX + CHUNK_W < -40) continue;
      // trees
      for (let ti = 0; ti < c.trees.length; ti++) {
        const t = c.trees[ti];
        const sx = Math.round(baseX + t.x);
        const baseY = Math.round(GY + c.hAt(t.x));
        this.drawTreeProp(ctx, sx, baseY, t, C, snowAmt, lavaAmt);
      }
      // props
      for (let pi = 0; pi < c.props.length; pi++) {
        const p = c.props[pi];
        const sx = Math.round(baseX + p.x);
        if (sx < -20 || sx > W + 20) continue;
        const baseY = Math.round(GY + c.hAt(p.x));
        if (p.type === 'bush') this.drawBush(ctx, sx, baseY, p.s, C, snowAmt);
        else if (p.type === 'rock') this.drawRock(ctx, sx, baseY, p.s, C, snowAmt, p.seed);
        else if (p.type === 'flower') this.drawFlower(ctx, sx, baseY, p.c, C, snowAmt);
        else if (p.type === 'lantern') this.drawLantern(ctx, sx, baseY, C);
        else if (p.type === 'reed') this.drawReed(ctx, sx, baseY, C, snowAmt);
      }
    }
  }

  drawTreeProp(ctx, sx, baseY, t, C, snowAmt, lavaAmt) {
    const r = t.r;
    const cy = Math.round(baseY - t.h + r * 0.5);
    const trunkTop = cy + 2;
    rect(ctx, sx - 1, trunkTop, 3, baseY - trunkTop, C.wood);
    rect(ctx, sx + 1, trunkTop, 1, baseY - trunkTop, C.woodLit);
    rect(ctx, sx - 2, baseY - 2, 5, 2, C.wood);
    const lobes = [[0, 0, 1.0], [-0.72, 0.14, 0.72], [0.76, 0.1, 0.74], [-0.34, -0.6, 0.66], [0.38, -0.54, 0.62]];
    for (const l of lobes) disc(ctx, sx + l[0] * r, cy + l[1] * r, r * l[2], C.canopyDark);
    for (const l of lobes) disc(ctx, sx + l[0] * r + 1, cy + l[1] * r - 1, r * l[2] * 0.72, C.canopyMid);
    for (const l of lobes) disc(ctx, sx + l[0] * r + 2.5, cy + l[1] * r - 2.5, r * l[2] * 0.42, C.canopyLit);
    for (const l of lobes) disc(ctx, sx + l[0] * r + 3.5, cy + l[1] * r - 3.5, Math.max(0.5, r * l[2] * 0.15), C.canopyHi);
    if (snowAmt > 0.1) {
      for (const l of lobes) {
        if (l[1] > 0.05) continue;
        snowCap(ctx, sx + l[0] * r + 0.5, cy + l[1] * r - r * l[2] * 0.55, r * l[2] * 0.7, snowAmt, C);
      }
    }
    if (lavaAmt > 0.5) {
      // ember tips
      ctx.fillStyle = C.canopyHi;
      ctx.fillRect(sx - 2, cy - r - 1, 1, 1);
      ctx.fillRect(sx + 3, cy - r, 1, 1);
    }
  }

  drawBush(ctx, sx, baseY, s, C, snowAmt) {
    const r = Math.round(s * 2.1);
    disc(ctx, sx - Math.round(s), baseY - r + 1, Math.max(1, r - 1), C.canopyMid);
    disc(ctx, sx + Math.round(s), baseY - r + 1, Math.max(1, r - 1), C.canopyMid);
    disc(ctx, sx, baseY - r - 1, r, C.canopyMid);
    disc(ctx, sx + 1, baseY - r - 2, Math.max(1, r * 0.6), C.canopyLit);
    pix(ctx, sx + Math.round(r * 0.4), baseY - r - Math.round(r * 0.7), C.canopyHi);
    if (snowAmt > 0.1) snowCap(ctx, sx, baseY - r - Math.round(r * 0.62), r * 0.96, snowAmt, C);
  }

  drawRock(ctx, sx, baseY, s, C, snowAmt, seed) {
    const r = Math.max(2, Math.round(s * 1.6));
    ctx.fillStyle = C.bgRock;
    disc(ctx, sx, baseY - r + 1, r, C.bgRock);
    if (hash2(seed & 255, 3) < 0.6) disc(ctx, sx + r, baseY - 1, Math.max(1, r - 2), C.bgRock);
    ctx.fillStyle = C.bgRockLit;
    disc(ctx, sx + Math.round(r * 0.3), baseY - r, Math.max(1, Math.round(r * 0.55)), C.bgRockLit);
    ctx.fillStyle = C.ruinShade;
    ctx.fillRect(sx - r, baseY - 1, r * 2 + 1, 1);
    if (snowAmt > 0.1) snowCap(ctx, sx, baseY - r - Math.round(r * 0.5), r * 0.85, snowAmt, C);
  }

  drawFlower(ctx, sx, baseY, c, C, snowAmt) {
    if (snowAmt > 0.45) return;
    const col = c === 0 ? C.flowerA : c === 1 ? C.flowerB : C.flowerC;
    rect(ctx, sx, baseY - 4, 1, 4, C.groundEdge);
    rect(ctx, sx - 1, baseY - 6, 3, 2, col);
    pix(ctx, sx, baseY - 5, C.clothStripe);
  }

  drawLantern(ctx, sx, baseY, C) {
    rect(ctx, sx - 1, baseY - 15, 2, 15, C.wood);
    rect(ctx, sx - 1, baseY - 16, 5, 1, C.wood);
    rect(ctx, sx + 2, baseY - 15, 1, 1, C.wood);
    rect(ctx, sx + 2, baseY - 14, 3, 4, C.lantern);
    pix(ctx, sx + 3, baseY - 13, C.clothStripe);
    pix(ctx, sx + 3, baseY - 12, C.lanternGlow);
    rect(ctx, sx + 2, baseY - 10, 3, 1, C.wood);
    // dithered glow halo
    ctx.fillStyle = C.lanternGlow;
    for (let dy = -7; dy <= 5; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > 14 && d2 < 46 && ((dx + dy) & 1) === 0 && hash2(dx + 40, dy + 40) < 0.5) {
          ctx.fillRect(sx + 3 + dx, baseY - 12 + dy, 1, 1);
        }
      }
    }
  }

  drawReed(ctx, sx, baseY, C, snowAmt) {
    if (snowAmt > 0.5) return;
    for (let i = 0; i < 3; i++) {
      const hgt = 6 + i * 2 + Math.floor(hash2(sx + i, 9) * 3);
      const dx = (i - 1) * 2;
      rect(ctx, sx + dx, baseY - hgt, 1, hgt, C.pine);
      rect(ctx, sx + dx, baseY - hgt, 1, 2, C.woodLit);
    }
  }

  // L13 — hanging cloth / laundry lines (Verlet sheets driven per chunk)
  lCloth(ctx, S) {
    const { W, camChunkX: cam, css: C, world } = S;
    for (let ci = 0; ci < world.chunks.length; ci++) {
      const c = world.chunks[ci];
      if (!c.laundryLine) continue;
      const baseX = c.x - cam;
      if (baseX > W + 30 || baseX + CHUNK_W < -30) continue;
      c.laundryLine.draw(ctx, C, cam);
    }
  }

  // L14 — near silhouette foreground framing
  lForeground(ctx, S) {
    const { W, H, camX, css: C } = S;
    const off = camX * 1.30;
    const baseH = Math.max(4, Math.round(H * 0.042));
    ctx.fillStyle = C.fgSil;
    for (let x = 0; x < W; x++) {
      const wx = x + off;
      const n = valueNoise(wx / 34, 71) - 0.5;
      const h = baseH + Math.round(n * H * 0.035);
      ctx.fillRect(x, H - h, 1, h);
      // grass blades on the ridge
      const bi = Math.floor(wx / 2);
      const bh = hash2(bi, 73);
      if (bh < 0.33) {
        const blade = 2 + Math.floor(hash2(bi, 79) * (H * 0.055));
        ctx.fillRect(x, H - h - blade, 1, blade);
      }
    }
    // periodic fern clumps (taller clusters)
    const P = 96;
    const k0 = Math.floor((off - 40) / P) - 1;
    const k1 = Math.floor((off + W + 40) / P) + 1;
    for (let k = k0; k <= k1; k++) {
      if (hash2(k, 83) < 0.35) continue;
      const fx = Math.round(k * P + hash2(k, 87) * 44 - off);
      const r = Math.round(H * 0.028 + hash2(k, 89) * H * 0.02);
      disc(ctx, fx - r, H - r + 1, r, C.fgSil);
      disc(ctx, fx + r, H - r + 1, Math.max(1, r - 1), C.fgSil);
      disc(ctx, fx, H - r - 1, r, C.fgSil);
      for (let b = 0; b < 4; b++) {
        const bx = fx - r + Math.round((b + 0.5) * (r * 2) / 4);
        const bh = Math.round(H * 0.035 + hash2(k * 5 + b, 97) * H * 0.04);
        rect(ctx, bx, H - r - bh, 1, bh + r * 0.5, C.fgSil);
      }
    }
    // deepest bottom row
    ctx.fillStyle = C.fgSil2;
    for (let x = 0; x < W; x++) {
      const wx = x + off;
      ctx.fillRect(x, H - Math.round(baseH * 0.43), 1, Math.round(baseH * 0.43));
    }
  }

  // ============================ EXPLODED LAYER VIEW ============================

  explodeLayout() {
    const H = this.H;
    const top = Math.max(Math.round(H * 0.05), Math.ceil(this.expTop));
    const bottomEdge = H - Math.max(2, Math.ceil(this.expBottom));
    const avail = bottomEdge - top;
    const rowH = Math.floor(avail / LAYER_COUNT);
    const gap = rowH >= 12 ? 2 : 1;
    const stripH = rowH - gap;
    const rows = [];
    for (let i = 0; i < LAYER_COUNT; i++) rows.push({ top: top + i * rowH, h: stripH });
    return { top, rowH, gap, stripH, rows };
  }

  // Draw the 15 layers as a separated label stack. Each strip is sampled from that layer's
  // own flat canvas (topmost opaque pixel per column block → its silhouette).
  drawExploded(ctx, S, explodeCam, refresh) {
    const { W, H, css: C } = S;
    const lay = this.explodeLayout();
    this.ensureScratch();
    const sctx = this.scratchCtx;
    ctx.fillStyle = '#0b0c12';
    ctx.fillRect(0, 0, W, H);
    // faint checker texture on the backdrop
    ctx.fillStyle = '#0f1119';
    for (let y = 0; y < H; y += 2) for (let x = (y >> 1) & 1; x < W; x += 2) ctx.fillRect(x, y, 1, 1);

    if (!this.strips || this.strips.length !== LAYER_COUNT || this.strips[0].width !== W || this.strips[0].height !== lay.stripH) {
      this.strips = [];
      for (let i = 0; i < LAYER_COUNT; i++) {
        const im = new ImageData(W, lay.stripH);
        this.strips.push(im);
      }
      refresh = true;
    }

    if (refresh) {
      for (let i = 0; i < LAYER_COUNT; i++) {
        const L = LAYERS[i];
        const bandH = Math.min(H, lay.stripH * (L.band || 3));
        sctx.clearRect(0, 0, W, H);
        const Sc = Object.assign({}, S, { camX: explodeCam, camChunkX: S.world.wrapChunkCam(explodeCam) });
        this.drawLayer(sctx, i, Sc);
        const center = L.focus * H;
        const y0 = clamp(Math.round(center - bandH / 2), 0, H - bandH);
        const src = sctx.getImageData(0, y0, W, bandH).data;
        const dst = this.strips[i].data;
        for (let j = 0; j < lay.stripH; j++) {
          const r0 = Math.floor((j * bandH) / lay.stripH);
          const r1 = Math.max(r0 + 1, Math.floor(((j + 1) * bandH) / lay.stripH));
          const rowOff = j * W * 4;
          for (let x = 0; x < W; x++) {
            let ri = -1;
            for (let r = r0; r < r1; r++) {
              const a = src[(r * W + x) * 4 + 3];
              if (a >= 140) { ri = (r * W + x) * 4; break; }
            }
            const o = rowOff + x * 4;
            if (ri >= 0) {
              dst[o] = src[ri]; dst[o + 1] = src[ri + 1]; dst[o + 2] = src[ri + 2]; dst[o + 3] = 255;
            } else {
              dst[o] = 0; dst[o + 1] = 0; dst[o + 2] = 0; dst[o + 3] = 0;
            }
          }
        }
      }
    }

    for (let i = 0; i < LAYER_COUNT; i++) {
      const row = lay.rows[i];
      ctx.putImageData(this.strips[i], 0, row.top);
      // bottom edge shading line to separate the plates
      ctx.fillStyle = 'rgba(4,5,9,0.85)';
      ctx.fillRect(0, row.top + row.h, W, lay.gap);
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(0, row.top - (lay.gap > 1 ? 1 : 0), W, 1);
    }
    // depth rail on the far right edge
    ctx.fillStyle = C.cloak;
    for (let i = 0; i < LAYER_COUNT; i++) {
      const row = lay.rows[i];
      ctx.fillRect(W - 1, row.top, 1, row.h);
    }
  }
}
