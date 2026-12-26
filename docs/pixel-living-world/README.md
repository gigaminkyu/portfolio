# Pixel Living World

A playable pixel-art micro world built from **four procedural techniques** in one HTML5 canvas.
No sprites, no images, no libraries, no build step — static files only.

Live: https://gigaminkyu.github.io/portfolio/pixel-living-world/

Inspired by the "AI로 픽셀 게임 딸깍" shorts genre (15-layer parallax · 10-chunk endless map · palette
cycling · Verlet cloth + procedural IK), re-built here as a small handcrafted diorama with a
playable traveller, a Verlet cape, hanging laundry you can run through, and an 8-legged IK spider.

---

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | `A` / `D` or `←` / `→` | ◀ ▶ buttons |
| Sprint | `Shift` | RUN |
| Jump (coyote time + jump buffer + short-hop cut) | `Space` / `W` / `↑` | JUMP |
| Season / biome | `1` Summer · `2` Snow · `3` Ice · `4` Lava · `5` Auto cycle | PALETTE MORPH buttons |
| Exploded 15-layer view | `L` | LAYERS button |
| Chunk-ring HUD on/off | `C` | CHUNKS button |
| Pause | `P` / `Esc` | PAUSE button |
| Sound (off by default, quiet procedural Web Audio) | `M` | SFX button |

On phones the layout is a full-bleed portrait view (`390×844` tested): top bar → chunk ring →
scene → palette panel → touch pad. No horizontal scroll, no overlap.

---

## The four techniques (all genuinely implemented)

### 1. 15-layer parallax stack — `src/renderer.js` (`LAYERS`, `lSky` … `lForeground`)

15 separate flat layers, each drawn from primitives through the palette LUT and offset by
`camX * parallax`:

| # | Layer | Parallax | What it is |
| --- | --- | --- | --- |
| 00 | Sky + sun | 0.00 | 3 flat bands + dithered seams, pixel sun with dithered halo rings, stars |
| 01 | Far clouds | 0.02 | block clouds (shade row, drifting slowly) |
| 02 | Haze ridges | 0.04 | two value-noise ridges |
| 03 | Far mountains | 0.08 | overlapping triangular range on a continuous foothill line, lit/shade faces, snow caps |
| 04 | Mid peaks | 0.13 | sharper peaks with stair shoulders |
| 05 | Aqueduct + towers | 0.19 | arch arcade with transparent arch openings, broken bays, watchtowers with crenels/windows/moss |
| 06 | Far forest line | 0.27 | bumpy disc tree-tops, two tones |
| 07 | Misty pines | 0.36 | 3-tier sawtooth spruce + thin dithered mist band |
| 08 | Near canopy | 0.46 | big trees: 5-lobe canopy in 4 seasonal tones, vines, snow clumps |
| 09 | Mid ruins | 0.58 | fluted pillars, broken capitals, fallen blocks, moss |
| 10 | BG grass + rocks | 0.78 | rolling grass strip, tufts, boulders, tiny flowers, snow blanket |
| 11 | Playable terrain | 1.00 | chunk heights, soil strata/speckles, grass, snow accumulation, fissures, ponds |
| 12 | Props + trees | 1.00 | in-world trees, bushes, rocks, flowers, reeds, lanterns (per chunk) |
| 13 | Cloth lines | 1.00 | poles, rope, Verlet laundry sheets (per chunk) |
| 14 | Foreground frame | 1.30 | near silhouette grass/fern fringe |

**Exploded view (`L`)**: the 15 layers are rendered one by one into an offscreen canvas and
shown as 15 labelled horizontal strips (top = back, bottom = front) with index ticks
`L00 … L14` and the parallax factor of each layer. The virtual camera auto-pans, so every
strip scrolls at its own speed — a live proof that they are 15 flat layers faking depth.
The season buttons keep working inside the exploded view (the strips re-palette live).

### 2. 10-chunk endless map ring — `src/chunks.js`

* Strict pool of exactly **10 `Chunk` objects** (`world.chunks.length === 10` for the whole run).
* Every chunk is 240 world-px wide with a deterministic `genChunkData(seed)`: pinned-edge height
  profile, rock mounds, pond basin, fissure, laundry line, trees, props.
* When a chunk leaves the camera window on one side, **that same object** is moved to the
  opposite end and regenerated with a fresh seed (`recycledCount++`). The pool always spans
  2400 px starting at the camera's left edge.
* **Chunk ring HUD** shows the 10 slots (`C0…C9`) in live world order, each with a tiny terrain
  canvas (profile, pond, fissure, laundry, trees) that re-renders when that chunk is recycled
  (flash) or the palette changes. The slot under the traveller is outlined. `RECYCLED N` counts
  recycles.

### 3. Palette cycling & seasonal morph — `src/palettes.js`

* Every pixel is drawn through a named slot in a palette LUT (`PaletteLUT`, ~100 slots).
  Five flat biome palettes: **summer · autumn · snow · ice · lava**.
* **Morph**: `weights` ease toward the selected biome (or walk `summer → autumn → snow → ice →
  lava → summer` in Auto); the LUT blends per-slot RGB each frame. Trees, terrain, sky, ponds,
  architecture and echoes all re-colour from the same LUT with zero extra sprites.
* **Feature masks** driven by the weights: snow accumulation on terrain/trees/mountains, snow
  flurries (snow), frozen pond sheet with cracks + glints (ice), magma fissures, lava ponds,
  ember leaves and rising embers (lava), drifting leaves (autumn).
* **Cycling** (zero extra frames): 4 water slots and 6 lava slots rotate through their ramps
  over time (`water0…3`, `lava0…5`). Fissures / lava ponds / pond ripples assign slot indices
  by position only — the animation is purely the LUT shift.
* The HUD swatch strip shows 16 live LUT slots shifting in real time.

### 4. Procedural animation, Verlet cloth, 2-bone IK — `src/cloth.js`, `src/player.js`, `src/spider.js`

* **Traveller** — fully procedural: stride cycle, run bob, lean, squash & stretch on jump/land,
  short-hop cut, coyote time (0.10 s), jump buffer (0.13 s), dust particles, footstep events.
  No sprite sheets.
* **Verlet cape** — a 2×9 particle grid pinned to the two shoulder anchors, structural + shear
  distance constraints, relative air drag (`wind − vx·k`), gravity, ground collision, 6 solver
  iterations per 1/60 s step. Trails when sprinting, whips in gusts, flaps on jump, drags on stop.
* **Laundry lines** — chunks with a `laundry` feature get two poles, a catenary rope and 1–4
  hanging cloth sheets (sheet / towel / banner / shirt), each a pinned-grid Verlet sheet. Each
  sheet's points collide with the traveller's body box and inherit their velocity, so walking,
  sprinting or jumping through them physically pushes, drags and swings the cloth.
* **IK spider** — 8 legs, each an analytic **2-bone IK chain** (hip → knee → foot, knee-up
  solution; femur 5.6 px, tibia 6.4 px). Feet are planted in world space; a leg only lifts when
  its planted foot drifts more than 4.2 px from its ideal rest spot, with two alternating gait
  groups (one leg per group stepping at once, 3.3 px arc). Every foot target samples the live
  terrain height (hills, rock mounds, pond banks). The spider follows the traveller, keeps a
  little space, and re-plants its fan legs when turning.

---

## Files

```
index.html          markup + HUD (no framework)
style.css           pixel UI (Silkscreen by Jason Kottke, SIL OFL 1.1, bundled in assets/)
favicon.svg         pixel favicon
assets/             silkscreen-400.woff2, silkscreen-700.woff2
src/draw.js         integer pixel raster helpers (rect, disc, line, scanline quad, dither)
src/palettes.js     slot list, 5 biome palettes, cycling ramps, PaletteLUT
src/chunks.js       hash/noise, genChunkData, Chunk, World (10-slot ring)
src/cloth.js        ClothGrid (Verlet), CapeCloth, HangingSheet, LaundryLine
src/spider.js       Spider + solveTwoBoneIK
src/player.js       Player (movement, procedural pose, cape + scarf anchors)
src/renderer.js     LAYERS, 15 layer painters, terrain/pond/fissure, exploded strip view
src/main.js         boot, fixed-step loop, input, touch, HUD, particles, Web Audio, state hook
tools/              Playwright QA / evidence scripts (not deployed)
```

Runtime hook for verification: `window.PixelWorld.getState()` (chunk count/order/recycles, player,
camera, biome weights, exploded/paused flags, canvas logical size, spider leg count, palette
validation, scroll width).

---

## Runtime notes

* Internal pixel buffer: desktop `320×180` logical px at ×4 (`1280×720`), phone `130×281` at ×3
  (`390×844`); canvas backing store is the logical size and CSS scales it with
  `image-rendering: pixelated`. No antialiased polygon edges — all fills are integer fillRects.
* Simulation runs on a fixed 1/60 s step (max 4 sub-steps per frame); rendering is per rAF.
* Sound is muted by default; Web Audio is unlocked on the first gesture and routed through a
  master gain (0.5) + DynamicsCompressor; every voice uses exponential ramps with tiny gains.
* Zero network requests at runtime (fonts are local).

## Known limitations

* Ponds are visual only — the traveller wades straight through the water surface.
* Cloth sheets billow hard when sprinting through them (deliberate), and settle back by
  constraint + gravity; they do not collide with each other or with terrain edges other than the
  ground height under each point.
* Exploded strips are sampled from each layer's isolated render (topmost opaque pixel per column
  block), so they show the layer's silhouette/threshold rather than a pixel-exact copy.
* The spider follows terrain and rock mounds but the traveller does not collide with decorative
  rocks/bushes/trees (116 px/s sprint passes in front of them).
* No gamepad support. Sound is a minimal procedural palette (jump, land, step, cloth whoosh,
  recycle blip, biome chime), not music.
