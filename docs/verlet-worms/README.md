# 500 Verlet Worms

500 segmented **Verlet worms** — 8,000 particles, 7,500 spine constraints — crawling, piling and
colliding on one HTML5 canvas. No images, no libraries, no build step: static files only.

Live: https://gigaminkyu.github.io/portfolio/verlet-worms/

The point of the page is a **real, honest benchmark you can switch with one click**:

| | 500 worms · 4 iterations · desktop 1280×720 (headless Chromium, software raster) |
| --- | --- |
| **NAIVE O(N²)** | **127,984,000** pair checks / frame (100% of all pairs × 4 passes) · ~95–113 ms/step · **~10–14 FPS** |
| **SPATIAL HASH** | **~0.3–0.5 M** pair checks / frame (≈0.3% of all pairs) · **~3.5–4 ms/step** · **60 FPS**, frame work ~10 ms |

Every number on the HUD is measured live with `performance.now()` and real loop counters — the
naive solver really tests every particle pair, the spatial hash really only tests neighbours.

---

## Controls

| Action | Mouse / touch | Keyboard |
| --- | --- | --- |
| Worm count `1 · 50 · 200 · 500` | segment buttons | `1` `2` `3` `4` |
| Collision solver `NAIVE O(N²)` ↔ `SPATIAL HASH` | segment buttons | `N` / `H` |
| Verlet iterations `1 FLOPPY` ↔ `4 CRISP` | segment buttons | `I` |
| Gravity on/off | GRAVITY | `V` |
| Spatial-hash heat grid overlay | SHOW GRID | `G` |
| Re-drop the spawn burst (same seed) | SPAWN BURST | `B` |
| Pause / resume | PAUSE | `P` or `Space` |
| Poke / scatter worms | click or drag on the stage | — |

On phones (390×844 tested) the page is a vertical stack: HUD stats → stage → 4 control rows,
all tap targets 44 px, no horizontal or vertical scroll.

---

## What is actually simulated (`src/sim.js`)

### One worm = 16 particles + 15 distance constraints

* Particles `k = 0 … 15` (head at `k = 0`); consecutive rest length **7.86 px** at desktop size
  (scales with stage area: `sizeScale = clamp(sqrt(W·H / 560000), 0.62, 1.25)`).
* **Verlet integration**: no velocity array — only previous positions. Each step:
  `x' = x + (x − old) · drag + g·dt²` (`g = 1500 px/s²`, `drag = 0.992` per 1/60 s).
* **Organic wiggle**: a transverse sine wave `sin(phase + dir·k·wave)` travels along the spine
  (per-worm phase, frequency, amplitude, wave number, heading `dir`). Ground friction
  (`GROUND_FRICTION = 0.55`) turns the undulation into crawling; worms change heading every
  2.5–8.5 s and turn around at the walls.
* **Spine constraints**: adjacent particles are projected back to the rest length
  (`(d − L)/d · 0.5` each side). `1` iteration = floppy spaghetti that stretches; `4` = crisp chains.
* **Terrain push**: the ground is an analytic 3-sine ridge profile sampled once into a 2 px lookup
  table (O(1) per particle) — the same "distance field" idea, without the 32-million-point grid the
  reference video needed. Ground contact kills vertical velocity and applies friction; walls bounce
  with 0.35 restitution; the top is open so the spawn burst can rain in from above.

### Collision, implemented twice for real

**`NAIVE O(N²)`** — `collideNaive()`: a double loop over all particle pairs `i < j`.
`n = 8000` → `n(n−1)/2 = 31,996,000` distance tests per pass; the solver runs `iterations`
passes per step, so 4 iterations = **127,984,000 checks per frame**. The counter `checks`
increments by exactly `n − 1 − i` per outer iteration — the number of inner-loop tests executed.

**`SPATIAL HASH`** — `buildGrid()` + `collideHash()`:
* Uniform grid of `cellSize` px cells (9 px at desktop scale, 5 px on phones; always ≥ the
  contact distance 6.96 px so a 3×3 neighbourhood is sufficient), padded with one empty border
  cell on every side so neighbour lookups need no bounds checks.
* Counting sort buckets all particles in cell order (`order[]`, packed coords `qx/qy`) in O(n).
* The sweep visits each cell and tests pairs inside the cell plus the 4 *forward* neighbour cells
  (right, down-left, down, down-right) — every unordered pair of particles in neighbouring cells
  is tested exactly once. That is the only difference from naive: same contact distance, same
  push-apart impulse, same solver loop.
* `checks` counts every distance test executed in the sweep, so the ratio shown in the HUD is
  `hash tests ÷ (all pairs × passes)` — around **0.3%** at 500 worms.

`SHOW GRID` draws the live hash grid (cell borders + occupancy heat: teal 1–2 · lime 3–5 ·
amber 6–9 · coral 10+) using the same `cellCount` buckets the collision pass just built. In naive
mode the grid is bucketed for display only and is not used by collisions (the badge says so).

### HUD counters (all measured, none faked)

| Counter | Meaning |
| --- | --- |
| `FPS` | real `requestAnimationFrame` delta, EMA (α 0.14); shows `PAUSED` while paused |
| `MS / FRAME` | `performance.now()` around physics step + render for this frame, EMA |
| `WORMS` | active worms + particle / segment counts |
| `SOLVER` | `SPATIAL HASH` or `NAIVE O(N²)` |
| `PAIR CHECKS / FRAME` | distance tests executed in the last physics step, plus % of all-pairs × passes |

**Timing model:** exactly one fixed 1/60 s step per animation frame. On a 60 Hz display that is
real time; when the naive solver is slow the simulation is simply honest slow motion instead of
a catch-up spiral. **Freeze guard:** if a single step ever takes longer than 250 ms (e.g. 1,000
worms × 8 iterations naive = ~1.02 B checks), the guard drops to one step every second frame so
the tab stays responsive — the real ms and check count of that step are still recorded and
displayed, and the badge shows `FREEZE GUARD: STEP EVERY 2ND FRAME`.

---

## Deterministic recorder hook — `window.__VERLET_DEBUG__`

Everything in the page is driven by this object, so a Playwright recorder can capture
frame-accurate comparisons (same seed → same world → same check counts):

```js
const d = window.__VERLET_DEBUG__;
d.setCount(500); d.setMode('hash'); d.setIterations(4); d.setGravity(true); d.setGrid(false);
d.pause();                       // stop the rAF physics
d.reset(20261227);               // deterministic spawn burst (seeded mulberry32)
d.step(1 / 60, 120);             // run N fixed steps synchronously, renders once → {ms, avgMs, simMs, steps, checks, simTime}
d.checksum();                    // FNV-1a over all 8,000 positions (rounded 0.01 px) → determinism probe
d.benchmark({ count: 500, mode: 'naive', iterations: 4, steps: 4, warmup: 0 });
                                 // → {avgMs, minMs, maxMs, checksPerStep, allPairs, allPairsPerFrame, checkRatioPct, …}
d.resume(); d.pause(); d.setPaused(true);
d.scatter(x, y, radius, strength);
d.getState();                    // snapshot: count, mode, fps, frameMs, physMs, drawMs, checksPerFrame,
                                 //   allPairsPerFrame, checkRatioPct, simTime, simSteps, grid{cellSize,gw,gh,occupied,maxCell},
                                 //   sizeScale, segLen, pointR, cellSize, freezeGuard{engaged,thresholdMs,frames},
                                 //   stage{w,h}, render{cw,ch,scale}, doc{scrollW,scrollH,innerW,innerH}
d.world; d.renderer; d.state;    // raw handles for the recorder
```

Determinism: `reset(seed)` + `step(dt, n)` always produces the identical checksum and check count
for a given `(seed, mode, iterations, gravity, count)`. (Pause first — the running rAF loop also
steps.)

---

## Files

```
index.html          markup + HUD + control deck (no framework)
style.css           Silkscreen HUD (font bundled in assets/, SIL OFL 1.1), mobile-first grid
favicon.svg         pixel worm
assets/             silkscreen-400.woff2, silkscreen-700.woff2
src/sim.js          WormWorld: Verlet integrator, spine constraints, wiggle, terrain LUT,
                    collideNaive (O(N²)), buildGrid + collideHash (spatial hash), scatter, PRNG
src/render.js       WormRenderer: ridges, terrain strata, hash heat grid, bloom pass, batched
                    per-colour worm ribbons (taper + highlight + specular + eyes)
src/main.js         boot, 1-step-per-frame loop, HUD, input, debug hook
tools/              Playwright QA / evidence scripts (not deployed)
```

## Runtime notes

* Canvas backing store is downscaled to ≈0.46 MP (`renderScale ≈ 0.81` at 1280×720) and CSS-upscaled;
  the neon glow hides it. All drawing is batched per colour (4 fills + 4 strokes for 500 worms).
* Zero network requests at runtime (fonts are local).
* Layout: `grid-template-rows: auto 1fr auto` (header · stage · controls) — the physics world is
  exactly the stage box, so nothing ever overlaps the canvas.

## Measured here (Linux headless Chromium, software raster, 2026-12-27, local `tools/verify.py` — 95/95 checks)

| Case | FPS | ms/frame | checks / frame | % of all-pairs × passes |
| --- | --- | --- | --- | --- |
| 500 worms · SPATIAL HASH (1280×720) | 60 | ~10.0 | ~350,000 | 0.27% |
| 500 worms · SPATIAL HASH + SHOW GRID | 60 | ~9.7 | ~408,000 | 0.32% |
| 500 worms · NAIVE O(N²) (live) | 10.5 | ~98 | 127,984,000 | 100% |
| 500 worms · benchmark: hash / naive | — | 3.66 / 113.0 ms | 474,447 / 127,984,000 | 0.37% / 100% |
| 200 worms · benchmark: hash / naive | — | 1.03 / 15.1 ms | 113,930 / 20,473,600 | 0.56% / 100% |
| 50 worms · benchmark: hash / naive | — | 0.22 / 1.03 ms | 9,570 / 1,278,400 | 0.75% / 100% |
| 1 worm · benchmark: hash / naive | — | 0.09 / ~0 ms | 127 / 480 | 26% / 100% |
| 1440×900 · 500 hash + grid | 58 | ~9.6 | ~350,000 | 0.27% |
| 390×844 mobile · 500 hash + grid | 60 | ~9.4 | ~684,000 | 0.53% |
| 390×844 mobile · 500 naive (live) | 14.9 | ~96 | 127,984,000 | 100% |
| 1000 × 8 iter naive (freeze guard test) | — | 753 ms/step, step every 2nd frame | 1,023,936,000 | 100% |

At 1 worm the grid is not a win (127 vs 480 checks — it tests whole neighbour cells), which is
itself honest: the spatial hash only pays off as density rises.

## Known limitations

* Worm bodies are ribbons, not solid colliders — only particles collide (2R = 6.96 px), so bodies
  can cross each other in a dense pile while their spines stay separated.
* 1 iteration ("floppy") stretches chains up to ~4× rest length under pile pressure; that is the
  point of the toggle, not a stabilised mode.
* In naive mode the SHOW GRID heat map is bucketed for display only (naive collision never looks
  at the grid).
* The hash is a uniform grid tuned for this stage size; if 1,000+ worms are crammed into a phone
  stage the cells saturate and the check ratio rises (still orders of magnitude below O(N²)).
* No sound, no persistence; the demo is deterministic from seed `20261227` until a worm count
  change or SPAWN BURST re-seeds it with the same seed.
