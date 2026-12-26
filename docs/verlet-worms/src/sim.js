/* 500 VERLET WORMS — simulation core. No DOM dependencies (also runs in Node for benchmarking).
 *
 * One worm = WORM_POINTS particles (head at k=0, tail at k=WORM_POINTS-1) joined by
 * WORM_POINTS-1 distance constraints. Integration is plain Verlet: v = x - old, so there is no
 * velocity state to integrate — only previous positions.
 *
 * Collision between particles is the expensive part and is implemented twice, for real:
 *   - 'naive' : all-pairs sweep, n*(n-1)/2 distance tests per pass  → O(N^2)
 *   - 'hash'  : uniform spatial hash (CELL_SIZE px cells) + forward 5-cell neighbourhood sweep
 * Every distance test that is actually executed is counted in `checks`. Nothing is faked.
 */

export const WORM_POINTS = 16;              // head + 15 body points
export const BASE_SEG_LEN = 7.0;            // rest length of one spine segment at sizeScale 1 (world px)
export const BASE_POINT_R = 3.1;            // collision radius of one particle at sizeScale 1 (px)
export const BASE_CELL = 8;                 // spatial hash cell at sizeScale 1 (world px; >= contact distance)
export const SEG_LEN = BASE_SEG_LEN;
export const POINT_R = BASE_POINT_R;
export const CELL_SIZE = BASE_CELL;
export const STEP = 1 / 60;
export const GRAVITY = 1500;                // px / s^2
export const GROUND_FRICTION = 0.55;        // fraction of horizontal velocity kept per step on the ground
export const MAX_WORMS = 1000;
export const DEFAULT_SEED = 20261227;

const TWO_PI = Math.PI * 2;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic layered-sine ridge profile, 0..1 for any x (world px). Analytic — O(1) terrain push. */
export function terrainWave(x) {
  return (
    0.56 * (0.5 + 0.5 * Math.sin(x * 0.0082 + 0.6)) +
    0.3 * (0.5 + 0.5 * Math.sin(x * 0.0215 + 2.1)) +
    0.14 * (0.5 + 0.5 * Math.sin(x * 0.049 + 4.4))
  );
}

const now = typeof performance !== 'undefined' && performance.now
  ? () => performance.now()
  : () => Number(process.hrtime.bigint() / 1000n) / 1000;

/* ---------------------------------------------------------------------------------------------
 * NAIVE O(N^2) — tests every pair of particles (i < j). `checks` grows as n*(n-1)/2 per pass.
 * ------------------------------------------------------------------------------------------- */
function collideNaive(px, py, n, D, D2) {
  let checks = 0;
  for (let i = 0; i < n - 1; i++) {
    let xi = px[i];
    let yi = py[i];
    for (let j = i + 1; j < n; j++) {
      const dx = xi - px[j];
      const dy = yi - py[j];
      const d2 = dx * dx + dy * dy;
      if (d2 < D2 && d2 > 1e-12) {
        const d = Math.sqrt(d2);
        const push = ((D - d) / d) * 0.5;
        const cx = dx * push;
        const cy = dy * push;
        xi += cx;
        yi += cy;
        px[j] -= cx;
        py[j] -= cy;
      }
    }
    px[i] = xi;
    py[i] = yi;
    checks += n - 1 - i; // exactly the number of inner-loop distance tests executed for this i
  }
  return checks;
}

/* ---------------------------------------------------------------------------------------------
 * SPATIAL HASH — bucket every particle into a (gw+2)x(gh+2) grid (padded with one empty border
 * cell on each side so neighbour lookups need no bounds checks), then test pairs only inside the
 * same cell and the 4 forward neighbours (right, down-left, down, down-right). Every unordered
 * pair of particles in neighbouring cells is tested exactly once. Coordinates are packed in
 * cell order (qx/qy) so the sweep walks sequential memory, then written back to px/py.
 * ------------------------------------------------------------------------------------------- */
function collideHash(world) {
  const { qx, qy, gw, gh, pitch, cellStart, order, px, py, n, collideD: D, collideD2: D2 } = world;
  let checks = 0;

  for (let gy = 1; gy <= gh; gy++) {
    const rowBase = gy * pitch;
    for (let gx = 1; gx <= gw; gx++) {
      const c = rowBase + gx;
      const s = cellStart[c];
      const e = cellStart[c + 1];
      if (s === e) continue;

      const rs = cellStart[c + 1], re = cellStart[c + 2];                     // right
      const ds = cellStart[c + pitch - 1], de = cellStart[c + pitch];         // down-left
      const ms = cellStart[c + pitch], me = cellStart[c + pitch + 1];         // down
      const qs = cellStart[c + pitch + 1], qe = cellStart[c + pitch + 2];     // down-right
      checks += ((e - s) * (e - s - 1)) / 2 + (e - s) * ((re - rs) + (de - ds) + (me - ms) + (qe - qs));

      for (let a = s; a < e; a++) {
        let xi = qx[a];
        let yi = qy[a];

        for (let b = a + 1; b < e; b++) {
          const dx = xi - qx[b];
          const dy = yi - qy[b];
          const d2 = dx * dx + dy * dy;
          if (d2 < D2 && d2 > 1e-12) {
            const d = Math.sqrt(d2);
            const push = ((D - d) / d) * 0.5;
            const cx = dx * push;
            const cy = dy * push;
            xi += cx;
            yi += cy;
            qx[b] -= cx;
            qy[b] -= cy;
          }
        }
        for (let b = rs; b < re; b++) {
          const dx = xi - qx[b];
          const dy = yi - qy[b];
          const d2 = dx * dx + dy * dy;
          if (d2 < D2 && d2 > 1e-12) {
            const d = Math.sqrt(d2);
            const push = ((D - d) / d) * 0.5;
            const cx = dx * push;
            const cy = dy * push;
            xi += cx;
            yi += cy;
            qx[b] -= cx;
            qy[b] -= cy;
          }
        }
        for (let b = ds; b < de; b++) {
          const dx = xi - qx[b];
          const dy = yi - qy[b];
          const d2 = dx * dx + dy * dy;
          if (d2 < D2 && d2 > 1e-12) {
            const d = Math.sqrt(d2);
            const push = ((D - d) / d) * 0.5;
            const cx = dx * push;
            const cy = dy * push;
            xi += cx;
            yi += cy;
            qx[b] -= cx;
            qy[b] -= cy;
          }
        }
        for (let b = ms; b < me; b++) {
          const dx = xi - qx[b];
          const dy = yi - qy[b];
          const d2 = dx * dx + dy * dy;
          if (d2 < D2 && d2 > 1e-12) {
            const d = Math.sqrt(d2);
            const push = ((D - d) / d) * 0.5;
            const cx = dx * push;
            const cy = dy * push;
            xi += cx;
            yi += cy;
            qx[b] -= cx;
            qy[b] -= cy;
          }
        }
        for (let b = qs; b < qe; b++) {
          const dx = xi - qx[b];
          const dy = yi - qy[b];
          const d2 = dx * dx + dy * dy;
          if (d2 < D2 && d2 > 1e-12) {
            const d = Math.sqrt(d2);
            const push = ((D - d) / d) * 0.5;
            const cx = dx * push;
            const cy = dy * push;
            xi += cx;
            yi += cy;
            qx[b] -= cx;
            qy[b] -= cy;
          }
        }

        qx[a] = xi;
        qy[a] = yi;
      }
    }
  }

  // write packed coordinates back to particle index space
  for (let a = 0; a < n; a++) {
    const i = order[a];
    px[i] = qx[a];
    py[i] = qy[a];
  }
  return Math.round(checks);
}

export class WormWorld {
  constructor(width = 1280, height = 600) {
    this.width = Math.max(200, width);
    this.height = Math.max(200, height);
    this.seed = DEFAULT_SEED;
    this.count = 0;
    this.n = 0;
    this.simTime = 0;
    this.steps = 0;
    this.lastChecks = 0;
    this.lastGridChecks = 0;
    this.lastMs = 0;

    const cap = MAX_WORMS * WORM_POINTS;
    this.px = new Float64Array(cap);
    this.py = new Float64Array(cap);
    this.ox = new Float64Array(cap);
    this.oy = new Float64Array(cap);
    this.phase = new Float64Array(MAX_WORMS);
    this.omega = new Float64Array(MAX_WORMS);
    this.amp = new Float64Array(MAX_WORMS);
    this.wave = new Float64Array(MAX_WORMS);
    this.dir = new Int8Array(MAX_WORMS);
    this.hue = new Uint8Array(MAX_WORMS);
    this.turnIn = new Float64Array(MAX_WORMS);

    this.groundMargin = 8;
    this.ridgeMax = 40;
    this.baseY = this.height - this.groundMargin;
    this.sizeScale = 1;
    this.segLen = BASE_SEG_LEN;
    this.pointR = BASE_POINT_R;
    this.collideD = BASE_POINT_R * 2;
    this.collideD2 = this.collideD * this.collideD;
    this.cellSize = BASE_CELL;
    this._turnRng = mulberry32(DEFAULT_SEED ^ 0x9e3779b9);

    this._setTerrain();
    this._applyScale();
    this._allocGrid();
    this.setCount(500, DEFAULT_SEED);
  }

  /** Worm size + hash cell scale with the stage area so 500 worms fill phones and desktops alike. */
  _applyScale() {
    const area = this.width * this.height;
    this.sizeScale = Math.max(0.62, Math.min(1.25, Math.sqrt(area / 560000)));
    this.segLen = BASE_SEG_LEN * this.sizeScale;
    this.pointR = BASE_POINT_R * this.sizeScale;
    this.collideD = this.pointR * 2;
    this.collideD2 = this.collideD * this.collideD;
    this.cellSize = Math.max(4, Math.round(BASE_CELL * this.sizeScale));
  }

  _setTerrain() {
    this.groundMargin = 6;
    this.ridgeMax = Math.max(24, Math.min(72, this.height * 0.11));
    this.baseY = this.height - this.groundMargin;
    // sample the analytic ridge profile every 2 px into a lookup table (O(1) terrain push)
    this.lutStep = 2;
    const samples = Math.ceil(this.width / this.lutStep) + 1;
    const lut = new Float32Array(samples + 1);
    for (let k = 0; k <= samples; k++) {
      lut[k] = this.baseY - this.ridgeMax * terrainWave(Math.min(this.width, k * this.lutStep));
    }
    this.groundLUT = lut;
    this.groundLUTMax = samples - 1;
  }

  /** Terrain height (world y of the ground surface) at world x — linear lookup in the 2px LUT. */
  groundY(x) {
    const u = x / this.lutStep;
    const k = u < 0 ? 0 : u > this.groundLUTMax ? this.groundLUTMax : u | 0;
    const frac = u - k;
    const lut = this.groundLUT;
    return lut[k] + (lut[k + 1] - lut[k]) * frac;
  }

  resize(width, height) {
    width = Math.max(200, width);
    height = Math.max(200, height);
    if (width === this.width && height === this.height) return;
    const sx = width / this.width;
    const sy = height / this.height;
    const n = this.n;
    const { px, py, ox, oy } = this;
    for (let i = 0; i < n; i++) {
      px[i] *= sx;
      py[i] *= sy;
      ox[i] = ox[i] * sx;
      oy[i] = oy[i] * sy;
    }
    this.width = width;
    this.height = height;
    this._setTerrain();
    this._applyScale();
    this._allocGrid();
    // keep everything inside the new bounds after a shrink
    this._constrain();
  }

  _allocGrid() {
    const gw = Math.max(1, Math.ceil(this.width / this.cellSize));
    const gh = Math.max(1, Math.ceil(this.height / this.cellSize));
    this.gw = gw;
    this.gh = gh;
    this.pitch = gw + 2;
    const cells = (gh + 2) * (gw + 2);
    this.cellCount = new Int32Array(cells);
    this.cellStart = new Int32Array(cells + 1);
    this.cellCursor = new Int32Array(cells);
    this.order = new Int32Array(this.px.length);
    this.qx = new Float64Array(this.px.length);
    this.qy = new Float64Array(this.px.length);
    this.pointCell = new Int32Array(this.px.length);
    this.gridCells = cells;
    this.occupiedCells = 0;
    this.maxCell = 0;
  }

  setCount(count, seed) {
    count = Math.round(Number(count));
    if (!Number.isFinite(count)) count = 500;
    this.count = Math.max(1, Math.min(MAX_WORMS, count));
    this.n = this.count * WORM_POINTS;
    if (seed !== undefined) this.seed = seed >>> 0;
    this.reset(this.seed);
  }

  /** Deterministic spawn burst: every worm is dropped from above the stage in a curled pose. */
  reset(seed = this.seed) {
    this.seed = seed >>> 0;
    const rand = mulberry32(this.seed);
    const W = this.width;
    const H = this.height;
    const pad = 18;
    this.simTime = 0;
    this.steps = 0;
    this.lastChecks = 0;
    this.lastMs = 0;
    this._turnRng = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);

    for (let w = 0; w < this.count; w++) {
      const dir = rand() < 0.5 ? 1 : -1;
      const hx = pad + rand() * (W - pad * 2);
      const hy = -H * 0.34 + rand() * (H * 0.42); // from above the stage down to ~8% height
      this.phase[w] = rand() * TWO_PI;
      this.omega[w] = 5.5 + rand() * 4.5;
      this.amp[w] = 0.26 + rand() * 0.34;
      this.wave[w] = 0.82 + rand() * 0.5;
      this.dir[w] = dir;
      const r = rand();
      this.hue[w] = r < 0.3 ? 0 : r < 0.52 ? 1 : r < 0.78 ? 2 : 3;
      this.turnIn[w] = 2.5 + rand() * 6;

      const base = w * WORM_POINTS;
      const curl = (rand() - 0.5) * 1.1;
      const curl2 = (rand() - 0.5) * 0.7;
      for (let k = 0; k < WORM_POINTS; k++) {
        const i = base + k;
        const a = k * curl + curl2 * Math.sin(k * 0.7);
        const kk = k * this.segLen;
        const x = hx - dir * Math.cos(a) * kk;
        const y = hy + Math.sin(a) * kk - k * 0.35; // tiny droop so the chain hangs down
        this.px[i] = x;
        this.py[i] = y;
        this.ox[i] = x;
        this.oy[i] = y;
      }
    }
    // settle any points that ended up below the terrain after a resize
    this._constrain();
    this.occupiedCells = 0;
    this.maxCell = 0;
    this.cellCount.fill(0);
  }

  /** Re-bucket particles into the spatial hash grid (O(n)). Also refreshes occupancy stats. */
  buildGrid() {
    const { gw, gh, pitch, px, py, n, cellCount, cellStart, cellCursor, order, pointCell } = this;
    const cells = (gh + 2) * pitch;
    cellCount.fill(0);
    const inv = 1 / this.cellSize;
    for (let i = 0; i < n; i++) {
      let cx = (px[i] * inv) | 0;
      if (cx < 0) cx = 0;
      else if (cx >= gw) cx = gw - 1;
      let cy = (py[i] * inv) | 0;
      if (cy < 0) cy = 0;
      else if (cy >= gh) cy = gh - 1;
      const c = (cy + 1) * pitch + (cx + 1);
      pointCell[i] = c;
      cellCount[c]++;
    }
    let acc = 0;
    for (let c = 0; c < cells; c++) {
      cellStart[c] = acc;
      acc += cellCount[c];
    }
    cellStart[cells] = acc;
    cellCursor.set(cellStart.subarray(0, cells));
    const qx = this.qx;
    const qy = this.qy;
    for (let i = 0; i < n; i++) {
      const c = pointCell[i];
      const slot = cellCursor[c]++;
      order[slot] = i;
      qx[slot] = px[i];
      qy[slot] = py[i];
    }
    let occupied = 0;
    let maxCell = 0;
    for (let c = 0; c < cells; c++) {
      const k = cellCount[c];
      if (k > 0) {
        occupied++;
        if (k > maxCell) maxCell = k;
      }
    }
    this.occupiedCells = occupied;
    this.maxCell = maxCell;
  }

  gridInfo() {
    return {
      cellSize: this.cellSize,
      gw: this.gw,
      gh: this.gh,
      pitch: this.pitch,
      cells: this.gridCells,
      occupied: this.occupiedCells,
      maxCell: this.maxCell,
    };
  }

  /** Terrain + wall push for every particle (O(n), analytic terrain — no distance field needed). */
  _constrain() {
    const { px, py, ox, oy, n, width: W } = this;
    const lut = this.groundLUT;
    const lutMax = this.groundLUTMax;
    const pad = 4;
    const right = W - pad;
    const ceilY = -this.height * 0.6;
    for (let i = 0; i < n; i++) {
      let x = px[i];
      if (x < pad) {
        const vx = x - ox[i];
        x = pad;
        px[i] = pad;
        ox[i] = pad + vx * 0.35;
      } else if (x > right) {
        const vx = x - ox[i];
        px[i] = right;
        ox[i] = right + vx * 0.35;
        x = right;
      }
      const u = x * 0.5;
      const k = u > lutMax ? lutMax : u | 0;
      const gy = lut[k] + (lut[k + 1] - lut[k]) * (u - k);
      if (py[i] > gy) {
        py[i] = gy;
        const vx = px[i] - ox[i];
        ox[i] = px[i] - vx * GROUND_FRICTION;
        oy[i] = gy;
      } else if (py[i] < ceilY) {
        py[i] = ceilY;
        oy[i] = ceilY;
      }
    }
  }

  /**
   * One fixed physics step.
   * @param {number} dt seconds (normally 1/60)
   * @param {{mode?: 'naive'|'hash', iterations?: number, gravity?: boolean}} opts
   * @returns {{ms: number, checks: number, iterations: number, mode: string}}
   */
  step(dt = STEP, opts = {}) {
    const t0 = now();
    dt = dt > 0 ? dt : STEP;
    const mode = opts.mode === 'naive' ? 'naive' : 'hash';
    const iterations = Math.max(1, Math.min(8, (opts.iterations | 0) || 4));
    const gravity = opts.gravity !== false;
    const count = this.count;
    const n = this.n;
    const { px, py, ox, oy, phase, omega, amp, wave, dir, turnIn } = this;
    const W = this.width;
    const k60 = dt * 60;
    const drag = Math.pow(0.992, k60);
    const gdisp = gravity ? GRAVITY * dt * dt : 0;

    // 1) Verlet integration: x' = x + (x - old) * drag + g * dt^2
    for (let i = 0; i < n; i++) {
      const x = px[i];
      const y = py[i];
      const vx = (x - ox[i]) * drag;
      const vy = (y - oy[i]) * drag;
      ox[i] = x;
      oy[i] = y;
      px[i] = x + vx;
      py[i] = y + vy + gdisp;
    }

    // 2) organic sinusoidal wiggle: a transverse wave travelling along the spine
    const t = this.simTime + dt;
    for (let w = 0; w < count; w++) {
      const base = w * WORM_POINTS;
      const ph = phase[w] + omega[w] * t;
      const a = amp[w] * k60;
      const wv = wave[w];
      const d = dir[w];
      for (let k = 0; k < WORM_POINTS; k++) {
        const i = base + k;
        const i0 = k === 0 ? i : i - 1;
        const i1 = k === WORM_POINTS - 1 ? i : i + 1;
        const tx = px[i1] - px[i0];
        const ty = py[i1] - py[i0];
        const l = Math.sqrt(tx * tx + ty * ty) || 1;
        const taper = 1 - 0.45 * (k / (WORM_POINTS - 1));
        const off = a * taper * Math.sin(ph + d * k * wv);
        // perpendicular to the local tangent
        px[i] += (-ty / l) * off;
        py[i] += (tx / l) * off;
      }
    }

    // 3) constraint iterations: spine distance constraints → particle collisions → terrain push
    let checks = 0;
    for (let it = 0; it < iterations; it++) {
      for (let w = 0; w < count; w++) {
        const base = w * WORM_POINTS;
        for (let k = 0; k < WORM_POINTS - 1; k++) {
          const a = base + k;
          const b = a + 1;
          const dx = px[b] - px[a];
          const dy = py[b] - py[a];
          const d2 = dx * dx + dy * dy;
          if (d2 > 1e-12) {
            const d = Math.sqrt(d2);
            const diff = ((d - this.segLen) / d) * 0.5;
            const cx = dx * diff;
            const cy = dy * diff;
            px[a] += cx;
            py[a] += cy;
            px[b] -= cx;
            py[b] -= cy;
          }
        }
      }
      if (mode === 'naive') {
        checks += collideNaive(px, py, n, this.collideD, this.collideD2);
      } else {
        this.buildGrid();
        checks += collideHash(this);
      }
      this._constrain();
    }
    this._constrain();

    // 4) occasional heading changes so the pile keeps churning; bounce heading off the walls
    const rnd = this._turnRng;
    for (let w = 0; w < count; w++) {
      turnIn[w] -= dt;
      if (turnIn[w] <= 0) {
        turnIn[w] = 2.5 + rnd() * 6;
        if (rnd() < 0.35) dir[w] = -dir[w];
        omega[w] = 5.5 + rnd() * 4.5;
      }
      const hx = px[w * WORM_POINTS];
      if (hx < 16 && dir[w] < 0) dir[w] = 1;
      else if (hx > W - 16 && dir[w] > 0) dir[w] = -1;
    }

    this.simTime += dt;
    this.steps++;
    this.lastChecks = checks;
    const ms = now() - t0;
    this.lastMs = ms;
    return { ms, checks, iterations, mode };
  }

  /** Interaction: scatter every particle inside a circle away from its centre (click / drag poke). */
  scatter(cx, cy, radius = 70, strength = 11) {
    const { px, py, ox, oy, n } = this;
    const r2 = radius * radius;
    for (let i = 0; i < n; i++) {
      const dx = px[i] - cx;
      const dy = py[i] - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < r2) {
        const d = Math.sqrt(d2) || 1;
        const f = (1 - d / radius) * strength;
        const nx = dx / d;
        const ny = dy / d - 0.35; // slight upward kick
        // move the previous position backwards so the Verlet velocity points away from the poke
        ox[i] -= nx * f;
        oy[i] -= ny * f;
      }
    }
  }
}

export function allPairsFor(count) {
  const n = count * WORM_POINTS;
  return (n * (n - 1)) / 2;
}

// Bench hook (used by tools/ harnesses; harmless in the browser).
export function _benchOneHashPass(world) {
  world.buildGrid();
  return collideHash(world);
}
