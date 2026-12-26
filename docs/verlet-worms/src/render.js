/* 500 VERLET WORMS — canvas renderer. Zero images, zero libraries: every pixel is drawn from paths.
 * Layers (back → front): backdrop gradient · far ridges · terrain body + strata · spatial-hash heat
 * grid (optional) · worm bloom · worm ribbons (tapered body, highlight, specular dots, eyes).
 */
import { WORM_POINTS } from './sim.js';

/** Four worm colours, industrial-organic neon on the #0D1014 stage. */
export const PALETTE = [
  { body: '#FFB020', hi: '#FFE7A3', spec: '#FFF8E6', glow: '#FF8A00', rgb: [255, 176, 32] }, // amber
  { body: '#FF5847', hi: '#FFB6AB', spec: '#FFEFEA', glow: '#FF2E1C', rgb: [255, 88, 71] },  // coral
  { body: '#1FE3BF', hi: '#A6FFF0', spec: '#E6FFFA', glow: '#00C9A7', rgb: [31, 227, 191] },  // teal
  { body: '#B4EE3A', hi: '#E3FFA6', spec: '#F6FFE2', glow: '#8CDB12', rgb: [180, 238, 58] },  // lime
];

function buildHeatColors() {
  // 4 occupancy buckets: 1–2 teal · 3–5 lime · 6–9 amber · 10+ coral
  const bucket = [
    'rgba(31,227,191,0.26)',
    'rgba(180,238,58,0.32)',
    'rgba(255,176,32,0.38)',
    'rgba(255,88,71,0.48)',
  ];
  const bucketOf = new Uint8Array(41);
  for (let k = 1; k <= 40; k++) {
    bucketOf[k] = k <= 2 ? 0 : k <= 5 ? 1 : k <= 9 ? 2 : 3;
  }
  bucketOf[0] = 255;
  const out = { bucket, bucketOf };
  return out;
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WormRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.bloom = document.createElement('canvas');
    this.bloomCtx = this.bloom.getContext('2d');
    this.w = 0;
    this.h = 0;

    this.nx = new Float32Array(WORM_POINTS);
    this.ny = new Float32Array(WORM_POINTS);
    this.radProfile = new Float32Array(WORM_POINTS);
    for (let k = 0; k < WORM_POINTS; k++) {
      this.radProfile[k] = 1.45 - 0.86 * Math.pow(k / (WORM_POINTS - 1), 0.85);
    }
    this.rad = new Float32Array(WORM_POINTS);
    this.renderScale = 1;
    this.vignette = null;
    this.heat = buildHeatColors();
    this.pebbles = [];
    this.groundPath = null;
    this.bgGrad = null;
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
    // internal render resolution: keep the backing store near ~0.46 MP so software rasterisers
    // (and phones) hold 60 FPS while the neon glow hides the upscale
    const scale = Math.max(0.55, Math.min(1, Math.sqrt(460000 / (w * h))));
    this.renderScale = scale;
    const cw = Math.max(320, Math.round(w * scale));
    const ch = Math.max(240, Math.round(h * scale));
    const c = this.canvas;
    c.width = cw;
    c.height = ch;
    this.cw = cw;
    this.ch = ch;
    const ctx = this.ctx;
    ctx.setTransform(cw / w, 0, 0, ch / h, 0, 0);
    const bw = Math.max(48, Math.ceil(cw / 4));
    const bh = Math.max(48, Math.ceil(ch / 4));
    this.bloom.width = bw;
    this.bloom.height = bh;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0D1014');
    g.addColorStop(0.62, '#0E1319');
    g.addColorStop(1, '#0B0E12');
    this.bgGrad = g;

    const rnd = seeded(0x5eed0f4);
    const pebbles = [];
    for (let i = 0; i < 110; i++) {
      pebbles.push({
        x: Math.floor(rnd() * w),
        dy: 6 + rnd() * rnd() * 70,
        s: rnd() < 0.75 ? 1 : 2,
        a: 0.05 + rnd() * 0.12,
      });
    }
    this.pebbles = pebbles;
    this.groundPath = null;

    const vg = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h * 0.45, Math.max(w, h) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.42)');
    this.vignette = vg;
  }

  _groundPath(world) {
    const ctx = this.ctx;
    const w = this.w;
    ctx.beginPath();
    ctx.moveTo(0, world.groundY(0));
    for (let x = 8; x <= w; x += 8) ctx.lineTo(x, world.groundY(x));
    ctx.lineTo(w, world.groundY(w));
  }

  _drawBackdrop(world) {
    const { ctx, w, h } = this;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.bgGrad;
    ctx.fillRect(0, 0, w, h);

    // two far ridge silhouettes (static, sampled from sine ridges)
    this._ridge(world, 74, 40, 1.3, '#111820');
    this._ridge(world, 40, 26, 4.2, '#141C25');
  }

  _ridge(world, lift, amp, phase, fill) {
    const { ctx, w, h } = this;
    const base = world.height - 6 - lift;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) {
      const y =
        base -
        amp * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(x * 0.0058 + phase))) -
        amp * 0.35 * (0.5 + 0.5 * Math.sin(x * 0.0141 + phase * 2.7));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  _drawGround(world) {
    const { ctx, w, h } = this;
    // ground body
    this._groundPath(world);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = '#0F161D';
    ctx.fill();

    // top edge
    this._groundPath(world);
    ctx.strokeStyle = 'rgba(84, 122, 148, 0.55)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // strata contour lines (follow the terrain, pushed down)
    ctx.lineWidth = 1;
    for (let s = 0; s < 3; s++) {
      const off = 9 + s * 11 + s * s * 2;
      ctx.beginPath();
      ctx.moveTo(0, world.groundY(0) + off);
      for (let x = 10; x <= w; x += 10) ctx.lineTo(x, world.groundY(x) + off);
      ctx.strokeStyle = `rgba(96, 140, 168, ${0.13 - s * 0.03})`;
      ctx.stroke();
    }

    // pebble specks inside the ground
    for (let i = 0; i < this.pebbles.length; i++) {
      const p = this.pebbles[i];
      const y = world.groundY(p.x) + p.dy;
      if (y > h - 1) continue;
      ctx.fillStyle = `rgba(150, 190, 210, ${p.a.toFixed(3)})`;
      ctx.fillRect(p.x, y, p.s, p.s);
    }
  }

  _drawGrid(world) {
    const { ctx, w, h } = this;
    const cs = world.cellSize;
    const gw = world.gw;
    const gh = world.gh;
    const pitch = world.pitch;
    const counts = world.cellCount;
    const heat = this.heat;

    // cell borders — one path
    ctx.beginPath();
    for (let gx = 0; gx <= gw; gx++) {
      const x = Math.round(gx * cs) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, Math.min(h, gh * cs));
    }
    for (let gy = 0; gy <= gh; gy++) {
      const y = Math.round(gy * cs) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(Math.min(w, gw * cs), y);
    }
    ctx.strokeStyle = 'rgba(130, 170, 196, 0.09)';
    ctx.lineWidth = 1 / this.renderScale;
    ctx.stroke();

    // occupancy heat fills — batched into 4 bucket paths instead of one fill per cell
    const pad = cs > 10 ? 1 : 0.5;
    ctx.fillStyle = heat.bucket;
    for (let b = 0; b < 4; b++) {
      ctx.beginPath();
      for (let gy = 1; gy <= gh; gy++) {
        const row = gy * pitch;
        const y = (gy - 1) * cs + pad;
        const hgt = cs - pad * 2;
        for (let gx = 1; gx <= gw; gx++) {
          const k = counts[row + gx];
          if (k === 0) continue;
          const kk = k > 40 ? 40 : k;
          if (heat.bucketOf[kk] !== b) continue;
          ctx.rect((gx - 1) * cs + pad, y, cs - pad * 2, hgt);
        }
      }
      ctx.fillStyle = heat.bucket[b];
      ctx.fill();
    }
  }

  _drawBloom(world) {
    const { ctx, w, h, bloom, bloomCtx } = this;
    const bw = bloom.width;
    const bh = bloom.height;
    const sx = bw / w;
    const sy = bh / h;
    const px = world.px;
    const py = world.py;
    const hue = world.hue;
    const count = world.count;
    const last = WORM_POINTS - 1;

    bloomCtx.setTransform(1, 0, 0, 1, 0, 0);
    bloomCtx.globalCompositeOperation = 'source-over';
    bloomCtx.clearRect(0, 0, bw, bh);
    bloomCtx.setTransform(sx, 0, 0, sy, 0, 0);
    bloomCtx.lineCap = 'round';
    bloomCtx.lineJoin = 'round';
    bloomCtx.lineWidth = world.pointR * 2.3;

    // one stroked path per colour instead of one per worm
    for (let c = 0; c < 4; c++) {
      bloomCtx.beginPath();
      let any = false;
      for (let wi = 0; wi < count; wi++) {
        if (hue[wi] !== c) continue;
        const base = wi * WORM_POINTS;
        bloomCtx.moveTo(px[base], py[base]);
        for (let k = 2; k < last; k += 2) bloomCtx.lineTo(px[base + k], py[base + k]);
        bloomCtx.lineTo(px[base + last], py[base + last]);
        any = true;
      }
      if (!any) continue;
      bloomCtx.strokeStyle = PALETTE[c].glow;
      bloomCtx.stroke();
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bloom, 0, 0, w, h);
    ctx.restore();
  }

  _drawWorms(world) {
    const { ctx } = this;
    const px = world.px;
    const py = world.py;
    const hue = world.hue;
    const count = world.count;
    const nx = this.nx;
    const ny = this.ny;
    const rad = this.rad;
    const pr = world.pointR;
    for (let k = 0; k < WORM_POINTS; k++) rad[k] = pr * this.radProfile[k];
    const last = WORM_POINTS - 1;

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // normals for every particle (shared by the fill and highlight passes)
    for (let wi = 0; wi < count; wi++) {
      const base = wi * WORM_POINTS;
      for (let k = 0; k < WORM_POINTS; k++) {
        const i = base + k;
        const i0 = k === 0 ? i : i - 1;
        const i1 = k === last ? i : i + 1;
        const tx = px[i1] - px[i0];
        const ty = py[i1] - py[i0];
        const l = Math.sqrt(tx * tx + ty * ty) || 1;
        nx[i] = -ty / l;
        ny[i] = tx / l;
      }
    }

    // pass 1 — tapered ribbon body, one filled path per colour
    for (let c = 0; c < 4; c++) {
      ctx.beginPath();
      let any = false;
      for (let wi = 0; wi < count; wi++) {
        if (hue[wi] !== c) continue;
        const base = wi * WORM_POINTS;
        ctx.moveTo(px[base] + nx[base] * rad[0], py[base] + ny[base] * rad[0]);
        for (let k = 1; k < WORM_POINTS; k++) {
          const i = base + k;
          ctx.lineTo(px[i] + nx[i] * rad[k], py[i] + ny[i] * rad[k]);
        }
        for (let k = last; k >= 0; k--) {
          const i = base + k;
          ctx.lineTo(px[i] - nx[i] * rad[k], py[i] - ny[i] * rad[k]);
        }
        ctx.closePath();
        any = true;
      }
      if (!any) continue;
      ctx.fillStyle = PALETTE[c].body;
      ctx.fill();
    }

    // pass 2 — dark separation edge, one stroked path for all worms
    ctx.beginPath();
    for (let wi = 0; wi < count; wi++) {
      const base = wi * WORM_POINTS;
      ctx.moveTo(px[base] + nx[base] * rad[0], py[base] + ny[base] * rad[0]);
      for (let k = 1; k < WORM_POINTS; k++) {
        const i = base + k;
        ctx.lineTo(px[i] + nx[i] * rad[k], py[i] + ny[i] * rad[k]);
      }
      for (let k = last; k >= 0; k--) {
        const i = base + k;
        ctx.lineTo(px[i] - nx[i] * rad[k], py[i] - ny[i] * rad[k]);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = 'rgba(7, 10, 14, 0.62)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // pass 3 — top highlight along the spine, one stroked path per colour
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.72;
    for (let c = 0; c < 4; c++) {
      ctx.beginPath();
      let any = false;
      for (let wi = 0; wi < count; wi++) {
        if (hue[wi] !== c) continue;
        const base = wi * WORM_POINTS;
        ctx.moveTo(px[base], py[base] - rad[0] * 0.34);
        for (let k = 2; k < last; k += 2) {
          const i = base + k;
          ctx.lineTo(px[i], py[i] - rad[k] * 0.34);
        }
        ctx.lineTo(px[base + last], py[base + last] - rad[last] * 0.34);
        any = true;
      }
      if (!any) continue;
      ctx.strokeStyle = PALETTE[c].hi;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // pass 4 — specular dots + eyes
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = PALETTE[c].spec;
      ctx.globalAlpha = 0.85;
      for (let wi = 0; wi < count; wi++) {
        if (hue[wi] !== c) continue;
        const base = wi * WORM_POINTS;
        for (let k = 0; k < WORM_POINTS; k += 4) {
          const i = base + k;
          ctx.fillRect(px[i] - 0.75, py[i] - rad[k] * 0.46 - 0.75, 1.6, 1.6);
        }
      }
    }
    ctx.globalAlpha = 1;

    // eyes: two bright dots with a dark rim so the head reads at a glance
    const eyeR = Math.max(1.6, pr * 0.62);
    ctx.fillStyle = '#080C10';
    for (let wi = 0; wi < count; wi++) {
      const base = wi * WORM_POINTS;
      const hx = px[base];
      const hy = py[base];
      let fx = hx - px[base + 1];
      let fy = hy - py[base + 1];
      const fl = Math.sqrt(fx * fx + fy * fy) || 1;
      fx /= fl;
      fy /= fl;
      const ex = hx + fx * eyeR * 0.55;
      const ey = hy + fy * eyeR * 0.55;
      const spx = -fy * eyeR * 0.95;
      const spy = fx * eyeR * 0.95;
      ctx.fillRect(Math.round(ex + spx) - eyeR * 0.85, Math.round(ey + spy) - eyeR * 0.85, eyeR * 1.7, eyeR * 1.7);
      ctx.fillRect(Math.round(ex - spx) - eyeR * 0.85, Math.round(ey - spy) - eyeR * 0.85, eyeR * 1.7, eyeR * 1.7);
    }
    ctx.fillStyle = '#F4FFFB';
    for (let wi = 0; wi < count; wi++) {
      const base = wi * WORM_POINTS;
      const hx = px[base];
      const hy = py[base];
      let fx = hx - px[base + 1];
      let fy = hy - py[base + 1];
      const fl = Math.sqrt(fx * fx + fy * fy) || 1;
      fx /= fl;
      fy /= fl;
      const ex = hx + fx * eyeR * 0.55;
      const ey = hy + fy * eyeR * 0.55;
      const spx = -fy * eyeR * 0.95;
      const spy = fx * eyeR * 0.95;
      ctx.fillRect(Math.round(ex + spx) - eyeR * 0.45, Math.round(ey + spy) - eyeR * 0.45, eyeR * 0.9, eyeR * 0.9);
      ctx.fillRect(Math.round(ex - spx) - eyeR * 0.45, Math.round(ey - spy) - eyeR * 0.45, eyeR * 0.9, eyeR * 0.9);
    }
  }

  draw(world, showGrid) {
    const { ctx, w, h } = this;
    this._drawBackdrop(world);
    this._drawGround(world);
    if (showGrid) this._drawGrid(world);
    this._drawBloom(world);
    this._drawWorms(world);

    // faint inner vignette to push focus to the centre
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
