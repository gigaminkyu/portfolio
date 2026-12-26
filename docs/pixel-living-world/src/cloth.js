// cloth.js — Verlet cloth: the traveller's cape + hanging laundry / banner sheets.
// Each sheet is a pinned column grid with structural + shear distance constraints.
// Laundry sheets collide with the player's body box and inherit the player's velocity,
// so walking / sprinting / jumping through them visibly deforms and drags the cloth.

import { line, quad, pix, clamp } from './draw.js';

export const GRAV = 250;

function rng32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Wind force (px/s^2, blowing to the right) — layered sines for a living gust pattern.
export function windAt(t) {
  return 15 + Math.sin(t * 1.13) * 13 + Math.sin(t * 2.41 + 1.3) * 6 + Math.sin(t * 0.37 + 0.5) * 9;
}

const CLOTH_SHADE = { clothA: '#9c3d2a', clothB: '#c9b48f', clothC: '#245f5b', clothD: '#3b4b7c' };
const CLOTH_HI = { clothA: '#e5744c', clothB: '#fff7e2', clothC: '#74cac4', clothD: '#8fa0d8' };

export class ClothGrid {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.n = cols * rows;
    this.x = new Float32Array(this.n);
    this.y = new Float32Array(this.n);
    this.px = new Float32Array(this.n);
    this.py = new Float32Array(this.n);
    this.pin = new Uint8Array(this.n);
    this.links = [];
  }

  i(c, r) { return r * this.cols + c; }

  set(c, r, x, y, pinned) {
    const k = this.i(c, r);
    this.x[k] = x; this.y[k] = y; this.px[k] = x; this.py[k] = y;
    if (pinned) this.pin[k] = 1;
  }

  link(a, b, k) {
    const len = Math.hypot(this.x[b] - this.x[a], this.y[b] - this.y[a]);
    this.links.push({ a, b, len, k: k === undefined ? 1 : k });
  }

  buildLinks(shearK, bendK) {
    const { cols, rows } = this;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols) this.link(this.i(c, r), this.i(c + 1, r), 1);
        if (r + 1 < rows) this.link(this.i(c, r), this.i(c, r + 1), 1);
        if (shearK && c + 1 < cols && r + 1 < rows) {
          this.link(this.i(c, r), this.i(c + 1, r + 1), shearK);
          this.link(this.i(c + 1, r), this.i(c, r + 1), shearK);
        }
        if (bendK && r + 2 < rows) this.link(this.i(c, r), this.i(c, r + 2), bendK);
      }
    }
  }

  // Verlet integration step (h in seconds). Pinned points do not move.
  step(h, ax, ay, damp) {
    const { x, y, px, py, pin, n } = this;
    const hh = h * h;
    for (let i = 0; i < n; i++) {
      if (pin[i]) continue;
      let vx = (x[i] - px[i]) * damp;
      let vy = (y[i] - py[i]) * damp;
      const v2 = vx * vx + vy * vy;
      if (v2 > 36) { const s = 6 / Math.sqrt(v2); vx *= s; vy *= s; }
      px[i] = x[i]; py[i] = y[i];
      x[i] += vx + ax * hh;
      y[i] += vy + ay * hh;
    }
  }

  solve(iters) {
    const { x, y, pin, links } = this;
    for (let it = 0; it < iters; it++) {
      for (let l = 0; l < links.length; l++) {
        const { a, b, len, k } = links[l];
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const d = Math.sqrt(dx * dx + dy * dy) || 1e-4;
        const diff = ((d - len) / d) * k;
        const wa = pin[a] ? 0 : (pin[b] ? 1 : 0.5);
        const wb = pin[b] ? 0 : (pin[a] ? 1 : 0.5);
        x[a] += dx * diff * wa; y[a] += dy * diff * wa;
        x[b] -= dx * diff * wb; y[b] -= dy * diff * wb;
      }
    }
  }

  collideGround(world, lift) {
    const { x, y, py, pin, n } = this;
    const up = lift || 0.5;
    for (let i = 0; i < n; i++) {
      if (pin[i]) continue;
      const gy = world.terrainY(x[i]) - up;
      if (y[i] > gy) { y[i] = gy; if (py[i] < gy) py[i] = gy; }
    }
  }

  // Push points out of an axis-aligned body box and hand them the body's velocity.
  collideBox(box, vx, vy, h, transfer) {
    const { x, y, px, py, pin, n } = this;
    const tr = transfer === undefined ? 1.25 : transfer;
    let hit = false;
    for (let i = 0; i < n; i++) {
      if (pin[i]) continue;
      if (x[i] > box.x0 && x[i] < box.x1 && y[i] > box.y0 && y[i] < box.y1) {
        const dl = x[i] - box.x0, dr = box.x1 - x[i], dt = y[i] - box.y0, db = box.y1 - y[i];
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) x[i] = box.x0 - 0.4;
        else if (m === dr) x[i] = box.x1 + 0.4;
        else if (m === dt) y[i] = box.y0 - 0.4;
        else y[i] = box.y1 + 0.4;
        px[i] = x[i] - vx * h * tr;
        py[i] = y[i] - vy * h * tr;
        hit = true;
      }
    }
    return hit;
  }
}

// --- the traveller's cape: 2 columns x 9 rows ribbon pinned at the shoulders ---

export class CapeCloth {
  constructor() {
    this.rows = 9;
    this.g = new ClothGrid(2, this.rows);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < 2; c++) this.g.set(c, r, c * 3.4, r * 2.2);
    }
    this.g.buildLinks(0.55, 0.12);
    this.g.pin[0] = 1;
    this.g.pin[1] = 1;
    this.anchored = false;
  }

  // ax0,ay0 = outer (trailing) shoulder anchor, ax1,ay1 = inner anchor.
  attach(ax0, ay0, ax1, ay1) {
    const g = this.g;
    if (!this.anchored) {
      const ox = ax0 - g.x[0], oy = ay0 - g.y[0];
      for (let i = 0; i < g.n; i++) { g.x[i] += ox; g.y[i] += oy; g.px[i] = g.x[i]; g.py[i] = g.y[i]; }
      this.anchored = true;
    }
    // move pins but keep previous position → the cloth feels the shoulder's velocity
    g.px[0] = g.x[0]; g.py[0] = g.y[0];
    g.x[0] = ax0; g.y[0] = ay0;
    g.px[1] = g.x[1]; g.py[1] = g.y[1];
    g.x[1] = ax1; g.y[1] = ay1;
    g.pin[0] = 1; g.pin[1] = 1;
  }

  step(h, wind, vx) {
    const ax = wind * 1.7 - vx * 1.55;
    this.g.step(h, ax, GRAV, 0.986);
    this.g.solve(6);
  }

  collideGround(world) { this.g.collideGround(world, 1.0); }

  draw(ctx, css, camX) {
    const g = this.g;
    const R = this.rows;
    const L = [], Rr = [];
    for (let r = 0; r < R; r++) {
      L.push([Math.round(g.x[g.i(0, r)] - camX), Math.round(g.y[g.i(0, r)])]);
      Rr.push([Math.round(g.x[g.i(1, r)] - camX), Math.round(g.y[g.i(1, r)])]);
    }
    for (let r = 0; r < R - 1; r++) {
      const col = r >= R - 3 ? css.cloakDark : css.cloak;
      quad(ctx, L[r][0], L[r][1], Rr[r][0], Rr[r][1], Rr[r + 1][0], Rr[r + 1][1], L[r + 1][0], L[r + 1][1], col);
    }
    // sun-side edge highlight (inner edge, upper rows)
    for (let r = 0; r < R - 4; r++) {
      line(ctx, Rr[r][0], Rr[r][1], Rr[r + 1][0], Rr[r + 1][1], css.cloakLit, 1);
    }
  }
}

// --- hanging laundry sheets ---

class HangingSheet {
  constructor(lineObj, offsetX, w, h, kind, colorSlot, stripes, seed) {
    this.line = lineObj;
    this.offsetX = offsetX;
    this.w = w;
    this.h = h;
    this.kind = kind;
    this.colorSlot = colorSlot;
    this.stripes = stripes;
    this.seed = seed;
    this.cols = Math.max(3, Math.round(w / 2.4) + 1);
    this.rows = Math.max(4, Math.round(h / 2.3) + 1);
    this.g = new ClothGrid(this.cols, this.rows);
    const span = lineObj.x1 - lineObj.x0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const u = clamp((offsetX + (c / (this.cols - 1)) * w) / span, 0, 1);
        const p = lineObj.ropePoint(u);
        this.g.set(c, r, p[0], p[1] + r * 2.3, r === 0);
      }
    }
    this.g.buildLinks(0.42, 0);
  }

  step(h, wind) {
    this.g.step(h, wind * 0.9, GRAV, 0.986);
  }

  solve(world) {
    this.g.solve(6);
    this.g.collideGround(world, 0.6);
  }

  collide(box, vx, vy, h) {
    return this.g.collideBox(box, vx, vy, h, 1.3);
  }

  draw(ctx, css, camX) {
    const g = this.g;
    const cols = this.cols, rows = this.rows;
    const P = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) { const i = g.i(c, r); row.push([Math.round(g.x[i] - camX), Math.round(g.y[i])]); }
      P.push(row);
    }
    const base = css[this.colorSlot];
    const shade = CLOTH_SHADE[this.colorSlot];
    const hi = CLOTH_HI[this.colorSlot];
    const stripe = css.clothStripe;
    for (let r = 0; r < rows - 1; r++) {
      let col = base;
      if (this.stripes && ((this.kind === 'towel' && (r === 1 || r === 2 || r === rows - 3)) || (this.kind !== 'towel' && r === 2))) col = stripe;
      if (r === rows - 2) col = shade;
      for (let c = 0; c < cols - 1; c++) {
        const a = P[r][c], b = P[r][c + 1], c2 = P[r + 1][c + 1], d = P[r + 1][c];
        quad(ctx, a[0], a[1], b[0], b[1], c2[0], c2[1], d[0], d[1], col);
      }
    }
    // sun-side edge highlight
    for (let r = 0; r < rows - 2; r++) {
      line(ctx, P[r][cols - 1][0], P[r][cols - 1][1], P[r + 1][cols - 1][0], P[r + 1][cols - 1][1], hi, 1);
    }
    if (this.kind === 'banner') {
      const mr = Math.floor(rows / 2), mc = Math.floor(cols / 2);
      const ex = P[mr][mc][0], ey = P[mr][mc][1];
      pix(ctx, ex, ey, stripe); pix(ctx, ex - 1, ey, stripe); pix(ctx, ex + 1, ey, stripe);
      pix(ctx, ex, ey - 1, stripe); pix(ctx, ex, ey + 1, stripe);
      pix(ctx, ex, ey - 2, stripe); pix(ctx, ex, ey + 2, stripe);
    } else if (this.kind === 'shirt') {
      // little sleeves at the top corners
      const tl = P[0][0], tr = P[0][cols - 1];
      quad(ctx, tl[0], tl[1], tl[0] - 2, tl[1] + 2, tl[0] - 2, tl[1] + 3.4, tl[0] + 1, tl[1] + 2, base);
      quad(ctx, tr[0], tr[1], tr[0] + 2, tr[1] + 2, tr[0] + 2, tr[1] + 3.4, tr[0] - 1, tr[1] + 2, base);
    }
  }
}

export class LaundryLine {
  constructor(chunk) {
    const f = chunk.laundry;
    this.chunk = chunk;
    this.x0 = chunk.x + f.x0;
    this.x1 = chunk.x + f.x1;
    this.baseY0 = chunk.GY + chunk.hAt(f.x0);
    this.baseY1 = chunk.GY + chunk.hAt(f.x1);
    const R = rng32(f.seed ^ 0x9e3779b9);
    this.poleH0 = 25 + Math.floor(R() * 5);
    this.poleH1 = 24 + Math.floor(R() * 6);
    this.top0 = this.baseY0 - this.poleH0;
    this.top1 = this.baseY1 - this.poleH1;
    this.sag = 4 + R() * 2.5;
    this.sheets = [];
    const total = this.x1 - this.x0;
    let cursor = 3 + R() * 4;
    const kinds = ['clothA', 'clothB', 'clothC', 'clothD'];
    let k = 0;
    let guard = 0;
    while (cursor < total - 9 && guard++ < 8) {
      const roll = R();
      let kind, w, h;
      if (roll < 0.40) { kind = 'sheet'; w = 11 + R() * 4; h = 12 + R() * 6; }
      else if (roll < 0.66) { kind = 'towel'; w = 7 + R() * 2; h = 12 + R() * 4; }
      else if (roll < 0.84) { kind = 'banner'; w = 5 + R() * 2; h = 16 + R() * 6; }
      else { kind = 'shirt'; w = 9 + R() * 2; h = 8 + R() * 3; }
      if (cursor + w > total - 3) break;
      const colorSlot = kinds[(k + Math.floor(R() * 3)) % 4];
      const stripes = R() < 0.5;
      const seed = Math.floor(R() * 1e9);
      this.sheets.push(new HangingSheet(this, cursor, w, h, kind, colorSlot, stripes, seed));
      cursor += w + 2.5 + R() * 4.5;
      k++;
    }
  }

  ropePoint(u) {
    return [this.x0 + (this.x1 - this.x0) * u, this.top0 * (1 - u) + this.top1 * u + this.sag * 4 * u * (1 - u)];
  }

  step(h, time) {
    const w = windAt(time);
    for (let i = 0; i < this.sheets.length; i++) this.sheets[i].step(h, w);
  }

  solve(world) {
    for (let i = 0; i < this.sheets.length; i++) this.sheets[i].solve(world);
  }

  collide(box, vx, vy, h) {
    let hit = false;
    for (let i = 0; i < this.sheets.length; i++) {
      if (this.sheets[i].collide(box, vx, vy, h)) hit = true;
    }
    return hit;
  }

  draw(ctx, css, camX) {
    // poles
    for (const side of [0, 1]) {
      const wx = side === 0 ? this.x0 : this.x1;
      const base = side === 0 ? this.baseY0 : this.baseY1;
      const top = side === 0 ? this.top0 : this.top1;
      const sx = Math.round(wx - camX);
      if (sx < -8 || sx > 1000) continue;
      ctx.fillStyle = css.wood;
      ctx.fillRect(sx - 1, Math.round(top), 2, Math.round(base - top) + 2);
      ctx.fillStyle = css.woodLit;
      ctx.fillRect(sx, Math.round(top), 1, Math.round((base - top) * 0.55));
      ctx.fillStyle = css.woodLit;
      ctx.fillRect(sx - 2, Math.round(top - 2), 4, 2);
      ctx.fillStyle = css.wood;
      ctx.fillRect(sx - 2, Math.round(top), 4, 1);
    }
    // rope (catenary)
    const N = 14;
    for (let i = 0; i < N; i++) {
      const a = this.ropePoint(i / N);
      const b = this.ropePoint((i + 1) / N);
      line(ctx, a[0] - camX, a[1], b[0] - camX, b[1], css.rope, 1);
    }
    // sheets
    for (let i = 0; i < this.sheets.length; i++) this.sheets[i].draw(ctx, css, camX);
  }
}

export function buildLaundry(chunk) {
  return new LaundryLine(chunk);
}
