/* 500 VERLET WORMS — boot, fixed-step loop, HUD, input, debug hook. */
import { WormWorld, WORM_POINTS, STEP, allPairsFor, DEFAULT_SEED } from './sim.js';
import { WormRenderer } from './render.js';

const FREEZE_GUARD_MS = 250;   // a single physics step slower than this engages the freeze guard
const FREEZE_RELEASE_MS = 110; // guard releases once a step is faster than this again
const MAX_SUBSTEPS = 4;
const HUD_INTERVAL_MS = 90;

const $ = (id) => document.getElementById(id);

const el = {
  stageWrap: $('stageWrap'),
  canvas: $('stage'),
  fpsVal: $('fpsVal'),
  msVal: $('msVal'),
  wormsVal: $('wormsVal'),
  wormsSub: $('wormsSub'),
  solverVal: $('solverVal'),
  checksVal: $('checksVal'),
  checksSub: $('checksSub'),
  checksStat: $('checksVal') ? $('checksVal').closest('.stat') : null,
  fpsStat: $('fpsVal') ? $('fpsVal').closest('.stat') : null,
  badge: $('stageBadge'),
  badgeText: $('badgeText'),
  gridLegend: $('gridLegend'),
  pauseTag: $('pauseTag'),
  solverNote: $('solverNote'),
  iterNote: $('iterNote'),
  countSeg: $('countSeg'),
  solverSeg: $('solverSeg'),
  iterSeg: $('iterSeg'),
  btnGravity: $('btnGravity'),
  btnGrid: $('btnGrid'),
  btnBurst: $('btnBurst'),
  btnPause: $('btnPause'),
};

const state = {
  count: 500,
  mode: 'hash',       // 'hash' | 'naive'
  iterations: 4,
  gravity: true,
  showGrid: false,
  paused: false,
};

/* ------------------------------------------------------------------ world + canvas */
function measureStage() {
  const r = el.stageWrap.getBoundingClientRect();
  return {
    w: Math.max(220, Math.round(r.width)),
    h: Math.max(220, Math.round(r.height)),
  };
}

let { w: stageW, h: stageH } = measureStage();
const world = new WormWorld(stageW, stageH);
const renderer = new WormRenderer(el.canvas);
renderer.resize(stageW, stageH);
world.setCount(state.count, DEFAULT_SEED);

/* ------------------------------------------------------------------ live stats */
let slowGuard = false;
let guardFrames = 0;
let lastFrameTs = 0;
let emaFps = 0;
let emaWork = 0;
let lastPhysMs = 0;
let lastDrawMs = 0;
let lastChecks = 0;
let lastSteps = 0;
let frameCount = 0;
let simStepsTotal = 0;
let lastHudTs = 0;
let needsHud = true;
let guardUiState = false;

function fmtInt(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function fmtMs(v) {
  if (!Number.isFinite(v)) return '--';
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(2);
}
function fmtPct(p) {
  if (p >= 10) return p.toFixed(1);
  if (p >= 1) return p.toFixed(2);
  return p.toFixed(3);
}

/* ------------------------------------------------------------------ physics pump */
/* Exactly one fixed 1/60 s step per animation frame. On a 60 Hz display that is real time; when
 * the solver slows down, the simulation is simply honest slow motion instead of a catch-up spiral.
 * If a single step ever exceeds FREEZE_GUARD_MS, the guard drops to a step every second frame so
 * the tab stays responsive — the real ms and check count of every step are still recorded/shown. */
let guardSkip = false;

function physicsTick() {
  if (slowGuard) {
    guardSkip = !guardSkip;
    if (guardSkip) return null;
  }
  const r = world.step(STEP, { mode: state.mode, iterations: state.iterations, gravity: state.gravity });
  simStepsTotal++;
  if (r.ms > FREEZE_GUARD_MS) slowGuard = true;
  else if (slowGuard && r.ms < FREEZE_RELEASE_MS) slowGuard = false;
  return r;
}

/* ------------------------------------------------------------------ render loop */
function frame(ts) {
  requestAnimationFrame(frame);
  const rawDt = lastFrameTs ? (ts - lastFrameTs) / 1000 : STEP;
  lastFrameTs = ts;

  const tStart = performance.now();
  if (!state.paused) {
    const r = physicsTick();
    if (r) {
      lastSteps = 1;
      lastPhysMs = r.ms;
      lastChecks = r.checks;
    }
    if (slowGuard) guardFrames++;
  }

  // Naive mode ignores the grid for collisions; if the heat map is on, bucket it for display only (O(n)).
  if (state.showGrid && state.mode === 'naive') world.buildGrid();

  const tDraw = performance.now();
  renderer.draw(world, state.showGrid);
  lastDrawMs = performance.now() - tDraw;
  const workMs = performance.now() - tStart;
  frameCount++;

  if (rawDt > 0 && rawDt < 1.0) {
    const inst = 1 / rawDt;
    emaFps = emaFps ? emaFps * 0.86 + inst * 0.14 : inst;
  }
  emaWork = emaWork ? emaWork * 0.84 + workMs * 0.16 : workMs;

  if (slowGuard !== guardUiState) {
    guardUiState = slowGuard;
    needsHud = true;
  }
  if (needsHud || ts - lastHudTs >= HUD_INTERVAL_MS) {
    lastHudTs = ts;
    needsHud = false;
    updateHud();
    if (slowGuard !== guardUiState) {
      guardUiState = slowGuard;
      syncUI();
    }
  }
}

function updateHud() {
  const allPairs = allPairsFor(world.count);
  const allFrame = allPairs * state.iterations;
  const ratio = allFrame > 0 ? (lastChecks / allFrame) * 100 : 0;

  if (state.paused) {
    el.fpsVal.textContent = 'PAUSED';
    el.fpsStat.classList.remove('low', 'high');
    el.msVal.textContent = fmtMs(lastPhysMs + lastDrawMs);
  } else {
    const f = Math.round(emaFps);
    el.fpsVal.textContent = Number.isFinite(f) && f > 0 ? String(f) : '--';
    el.fpsStat.classList.toggle('low', f > 0 && f < 30);
    el.fpsStat.classList.toggle('high', f >= 50);
    el.msVal.textContent = fmtMs(emaWork);
  }

  el.wormsVal.textContent = String(world.count);
  el.wormsSub.textContent = `${fmtInt(world.n)} PTS · ${fmtInt(world.count * (WORM_POINTS - 1))} SEG`;
  el.solverVal.textContent = state.mode === 'naive' ? 'NAIVE O(N²)' : 'SPATIAL HASH';
  el.checksVal.textContent = fmtInt(lastChecks);
  el.checksStat.dataset.mode = state.mode;
  el.checksSub.textContent =
    `${fmtPct(ratio)}% OF ${fmtInt(allFrame)} ALL-PAIRS · ${state.iterations} PASS${state.iterations > 1 ? 'ES' : ''}`;
}

/* ------------------------------------------------------------------ UI sync */
function syncUI() {
  for (const b of el.countSeg.querySelectorAll('button')) {
    b.setAttribute('aria-checked', String(Number(b.dataset.count) === state.count));
  }
  for (const b of el.solverSeg.querySelectorAll('button')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));
  }
  for (const b of el.iterSeg.querySelectorAll('button')) {
    b.setAttribute('aria-checked', String(Number(b.dataset.iter) === state.iterations));
  }
  el.btnGravity.classList.toggle('on', state.gravity);
  el.btnGravity.setAttribute('aria-pressed', String(state.gravity));
  el.btnGrid.classList.toggle('on', state.showGrid);
  el.btnGrid.setAttribute('aria-pressed', String(state.showGrid));
  el.btnPause.classList.toggle('on-pause', state.paused);
  el.btnPause.setAttribute('aria-pressed', String(state.paused));
  el.btnPause.querySelector('span').textContent = state.paused ? 'RESUME' : 'PAUSE';
  el.gridLegend.hidden = !state.showGrid;
  el.pauseTag.hidden = !state.paused;

  el.badge.classList.toggle('naive', state.mode === 'naive');
  let text;
  if (state.mode === 'naive') {
    text = `NAIVE O(N²) · ALL ${fmtInt(allPairsFor(world.count))} PAIRS × ${state.iterations} PASS${state.iterations > 1 ? 'ES' : ''}`;
    el.solverNote.textContent = 'EVERY PAIR TESTED';
  } else {
    text = `SPATIAL HASH · ${world.cellSize}px CELLS · 3×3 NEIGHBOUR SWEEP`;
    el.solverNote.textContent = 'GRID LOOKUP';
  }
  if (slowGuard) text += ' · FREEZE GUARD: STEP EVERY 2ND FRAME';
  el.badgeText.textContent = text;

  el.iterNote.textContent = state.iterations === 1 ? 'FLOPPY CHAINS' : 'CRISP CHAINS';
  needsHud = true;
  updateHud();
}

/* ------------------------------------------------------------------ actions */
function setCount(n) {
  n = Math.round(Number(n));
  if (![1, 50, 200, 500].includes(n) && (n < 1 || n > 1000)) return;
  state.count = Math.max(1, Math.min(1000, n));
  world.setCount(state.count, world.seed);
  lastChecks = 0;
  lastPhysMs = 0;
  syncUI();
}

function setMode(mode) {
  state.mode = mode === 'naive' ? 'naive' : 'hash';
  syncUI();
}

function setIterations(k) {
  state.iterations = Math.max(1, Math.min(8, Number(k) | 0 || 4));
  syncUI();
}

function setGravity(on) {
  state.gravity = !!on;
  syncUI();
}

function setGrid(on) {
  state.showGrid = !!on;
  syncUI();
}

function setPaused(on) {
  state.paused = !!on;
  if (state.paused) {
    // make sure the paused frame shows the latest counters
    needsHud = true;
  } else {
    lastFrameTs = 0;
  }
  syncUI();
  if (state.paused) {
    renderer.draw(world, state.showGrid);
    updateHud();
  }
}

function burst() {
  world.reset(world.seed);
  lastChecks = 0;
  lastPhysMs = 0;
  needsHud = true;
  if (state.paused) {
    renderer.draw(world, state.showGrid);
    updateHud();
  }
}

/* ------------------------------------------------------------------ pointer: poke / scatter */
let pointerDown = false;
let lastPokeX = 0;
let lastPokeY = 0;

function poke(ev) {
  const r = el.canvas.getBoundingClientRect();
  const x = ((ev.clientX - r.left) * (world.width / r.width));
  const y = ((ev.clientY - r.top) * (world.height / r.height));
  const radius = state.mode === 'naive' && state.count >= 200 ? 46 : 78;
  const strength = state.mode === 'naive' && state.count >= 200 ? 7 : 12;
  world.scatter(x, y, radius, strength);
  lastPokeX = x;
  lastPokeY = y;
  if (state.paused) renderer.draw(world, state.showGrid);
}

el.canvas.addEventListener('pointerdown', (ev) => {
  if (ev.button !== undefined && ev.button !== 0) return;
  pointerDown = true;
  try { el.canvas.setPointerCapture(ev.pointerId); } catch (_) { /* noop */ }
  poke(ev);
  ev.preventDefault();
});
el.canvas.addEventListener('pointermove', (ev) => {
  if (!pointerDown) return;
  const r = el.canvas.getBoundingClientRect();
  const x = ((ev.clientX - r.left) * (world.width / r.width));
  const y = ((ev.clientY - r.top) * (world.height / r.height));
  if (Math.abs(x - lastPokeX) + Math.abs(y - lastPokeY) < 10) return; // throttle the scatter
  world.scatter(x, y, 60, 9);
  lastPokeX = x;
  lastPokeY = y;
  if (state.paused) renderer.draw(world, state.showGrid);
});
const endPointer = (ev) => {
  pointerDown = false;
  try { el.canvas.releasePointerCapture(ev.pointerId); } catch (_) { /* noop */ }
};
el.canvas.addEventListener('pointerup', endPointer);
el.canvas.addEventListener('pointercancel', endPointer);

/* ------------------------------------------------------------------ button wiring */
el.countSeg.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-count]');
  if (b) setCount(Number(b.dataset.count));
});
el.solverSeg.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-mode]');
  if (b) setMode(b.dataset.mode);
});
el.iterSeg.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-iter]');
  if (b) setIterations(Number(b.dataset.iter));
});
el.btnGravity.addEventListener('click', () => setGravity(!state.gravity));
el.btnGrid.addEventListener('click', () => setGrid(!state.showGrid));
el.btnBurst.addEventListener('click', burst);
el.btnPause.addEventListener('click', () => setPaused(!state.paused));

window.addEventListener('keydown', (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const k = ev.code;
  if (k === 'Digit1') setCount(1);
  else if (k === 'Digit2') setCount(50);
  else if (k === 'Digit3') setCount(200);
  else if (k === 'Digit4') setCount(500);
  else if (k === 'KeyN') setMode('naive');
  else if (k === 'KeyH') setMode('hash');
  else if (k === 'KeyI') setIterations(state.iterations === 1 ? 4 : 1);
  else if (k === 'KeyG') setGrid(!state.showGrid);
  else if (k === 'KeyV') setGravity(!state.gravity);
  else if (k === 'KeyB') burst();
  else if (k === 'KeyP' || k === 'Space') {
    ev.preventDefault();
    setPaused(!state.paused);
  } else return;
});

/* ------------------------------------------------------------------ resize */
let resizeRaf = 0;
function onResize() {
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    const { w, h } = measureStage();
    if (w === stageW && h === stageH) return;
    stageW = w;
    stageH = h;
    world.resize(w, h);
    renderer.resize(w, h);
    if (state.paused) renderer.draw(world, state.showGrid);
    needsHud = true;
  });
}
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(onResize).observe(el.stageWrap);
}
window.addEventListener('resize', onResize);

/* ------------------------------------------------------------------ debug hook (deterministic recorder) */
function snapshot() {
  const allPairs = allPairsFor(world.count);
  const allFrame = allPairs * state.iterations;
  const g = world.gridInfo();
  return {
    ready: true,
    version: '1.0.0',
    count: world.count,
    pointCount: world.n,
    segments: world.count * (WORM_POINTS - 1),
    mode: state.mode,
    iterations: state.iterations,
    gravity: state.gravity,
    showGrid: state.showGrid,
    paused: state.paused,
    width: world.width,
    height: world.height,
    sizeScale: Math.round(world.sizeScale * 1000) / 1000,
    segLen: Math.round(world.segLen * 1000) / 1000,
    pointR: Math.round(world.pointR * 1000) / 1000,
    cellSize: world.cellSize,
    hashPoints: world.n,
    iterationsRun: world.steps,
    fps: Number.isFinite(emaFps) ? Math.round(emaFps * 10) / 10 : 0,
    frameMs: Math.round(emaWork * 100) / 100,
    physMs: Math.round(lastPhysMs * 100) / 100,
    drawMs: Math.round(lastDrawMs * 100) / 100,
    checksPerFrame: lastChecks,
    checksPerStep: lastChecks,
    allPairs,
    allPairsPerFrame: allFrame,
    checkRatioPct: allFrame > 0 ? Math.round((lastChecks / allFrame) * 10000) / 100 : 0,
    simTime: Math.round(world.simTime * 1000) / 1000,
    simSteps: world.steps,
    simStepsRun: simStepsTotal,
    frames: frameCount,
    grid: g,
    freezeGuard: { engaged: slowGuard, thresholdMs: FREEZE_GUARD_MS, frames: guardFrames },
    stage: { w: stageW, h: stageH, dpr: window.devicePixelRatio },
    render: { cw: renderer.cw, ch: renderer.ch, scale: renderer.renderScale },
    doc: {
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
    },
  };
}

function debugStep(dt = STEP, steps = 1) {
  steps = Math.max(1, Math.min(600, steps | 0 || 1));
  const t0 = performance.now();
  let checks = 0;
  let simMs = 0;
  for (let i = 0; i < steps; i++) {
    const r = world.step(dt, { mode: state.mode, iterations: state.iterations, gravity: state.gravity });
    checks = r.checks;
    simMs += r.ms;
  }
  const totalMs = performance.now() - t0;
  lastChecks = checks;
  lastSteps = steps;
  lastPhysMs = simMs / steps;
  simStepsTotal += steps;
  renderer.draw(world, state.showGrid);
  updateHud();
  return {
    ms: Math.round(totalMs * 100) / 100,
    avgMs: Math.round((totalMs / steps) * 100) / 100,
    simMs: Math.round(simMs * 100) / 100,
    avgSimMs: Math.round((simMs / steps) * 100) / 100,
    steps,
    dt,
    checks,
    simTime: world.simTime,
  };
}

function debugBenchmark(opts = {}) {
  const steps = Math.max(1, Math.min(200, opts.steps | 0 || 10));
  const warmup = Math.max(0, Math.min(400, opts.warmup | 0 || 0));
  const dt = opts.dt || STEP;
  if (opts.count !== undefined) setCount(Number(opts.count));
  if (opts.mode !== undefined) setMode(opts.mode);
  if (opts.iterations !== undefined) setIterations(Number(opts.iterations));
  if (opts.gravity !== undefined) setGravity(!!opts.gravity);
  // warm-up steps run with the same solver config (not timed)
  for (let i = 0; i < warmup; i++) {
    world.step(dt, { mode: state.mode, iterations: state.iterations, gravity: state.gravity });
  }
  const times = [];
  let checks = 0;
  for (let i = 0; i < steps; i++) {
    const r = world.step(dt, { mode: state.mode, iterations: state.iterations, gravity: state.gravity });
    times.push(r.ms);
    checks = r.checks;
  }
  const sum = times.reduce((a, b) => a + b, 0);
  lastChecks = checks;
  lastPhysMs = sum / steps;
  simStepsTotal += steps + warmup;
  const allPairs = allPairsFor(world.count);
  const allFrame = allPairs * state.iterations;
  if (sum / steps > FREEZE_GUARD_MS) slowGuard = true;
  if (state.paused) renderer.draw(world, state.showGrid);
  updateHud();
  return {
    count: world.count,
    pointCount: world.n,
    mode: state.mode,
    iterations: state.iterations,
    gravity: state.gravity,
    steps,
    warmup,
    avgMs: Math.round((sum / steps) * 100) / 100,
    minMs: Math.round(Math.min(...times) * 100) / 100,
    maxMs: Math.round(Math.max(...times) * 100) / 100,
    checksPerStep: checks,
    checksPerFrame: checks,
    allPairs,
    allPairsPerFrame: allFrame,
    checkRatioPct: allFrame > 0 ? Math.round((checks / allFrame) * 10000) / 100 : 0,
  };
}

const debugApi = {
  version: '1.0.0',
  DEBUG_STEP: STEP,
  FREEZE_GUARD_MS,
  setCount,
  setMode,
  setIterations,
  setGravity,
  setGrid,
  setPaused,
  pause() { setPaused(true); },
  resume() { setPaused(false); },
  reset(seed) {
    world.reset(seed === undefined ? world.seed : seed);
    lastChecks = 0;
    lastPhysMs = 0;
    renderer.draw(world, state.showGrid);
    updateHud();
    return world.seed;
  },
  step: debugStep,
  benchmark: debugBenchmark,
  render() { renderer.draw(world, state.showGrid); },
  getState: snapshot,
  scatter(x, y, radius, strength) { world.scatter(x, y, radius, strength); },
  checksum() {
    // FNV-1a over every particle position rounded to 0.01 px — determinism probe for the recorder
    let h = 0x811c9dc5;
    const px = world.px, py = world.py, n = world.n;
    for (let i = 0; i < n; i++) {
      const a = Math.round(px[i] * 100) | 0;
      const b = Math.round(py[i] * 100) | 0;
      h ^= a & 0xff; h = Math.imul(h, 0x01000193);
      h ^= (a >>> 8) & 0xff; h = Math.imul(h, 0x01000193);
      h ^= b & 0xff; h = Math.imul(h, 0x01000193);
      h ^= (b >>> 8) & 0xff; h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  },
  world,
  renderer,
  state,
};
window.__VERLET_DEBUG__ = debugApi;

/* ------------------------------------------------------------------ boot */
syncUI();
requestAnimationFrame(frame);
