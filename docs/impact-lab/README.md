# Impact Lab — Hit-Feel Sandbox

A 2D strike demo that lets you switch each hit-feel layer on and off while you play, built on the
zero-dependency **`hitfeel.js`** module (MIT).

**Live:** https://gigaminkyu.github.io/portfolio/impact-lab/

- **JAB** (J) — 8 dmg, 55 ms hitstop, chains into anything
- **BREAKER** (K) — 30 dmg uppercut that **launches** the dummy, 110 ms hitstop
- **SLAM** (U) — 46 dmg overhead smash; **spikes** an airborne dummy into the floor (ground bounce)
- **PARRY** (L) — 0.34 s window; invert frame + 210 ms hitstop + slow-mo. The dummy's piston punches
  on a 0.82 s telegraph ring — parry it, then hit the staggered dummy for a **COUNTER**
- **A / D** — step in / out (changes spacing; out of the dummy's reach makes its punch whiff)
- **M** — SFX on/off

Try the loop that shows off the kit: `J → J → K` (launch) → `U` (air spike) → ground bounce →
wall splat, or hit the dummy during its telegraph for a **COUNTER** (`COUNTER`, `PARRY!`, `BOUNCE`,
`WALL SPLAT`, `SPIKE`, `LAUNCH`, `BREAK!` are all live tags in the demo).

Inputs are buffered for 120 ms and attacks cancel into each other from `cancelAt`, so a chain pressed
during hitstop fires the instant the freeze ends.

## The A/B hook

The strip under the canvas has a switch for each of the five layers:

| Layer | What it drives |
|---|---|
| `HITSTOP` | freeze frames per weight, slow-mo + invert frame after Parry / KO |
| `SHAKE + ZOOM` | directional spring-damped camera shake + zoom punch into the impact point |
| `FLASH + SPARKS` | silhouette flash, screen tint, starburst, sparks, debris, embers |
| `SQUASH` | spring squash & stretch on the target and the attacker |
| `SFX` | procedural Web Audio hits (no samples) |

`HIT-FEEL ON/OFF` flips all five at once: turn it off, throw a Breaker, and the same hit lands
with no freeze, no shake, no sparks and no sound. `PRESET` switches the whole tuning table between
`ARCADE`, `HEAVY MELEE` and `CRISP PARRY`.

## hitfeel.js — drop-in usage

```js
import { HitFeel, SquashBody } from './hitfeel.js';

const hf = new HitFeel({ preset: 'arcade', groundY: 568 });
const target = new SquashBody();          // scaleX / scaleY around 1.0

// first pointerdown / keydown (browser audio needs a gesture)
hf.unlock();

// every frame
function frame(rawDt) {
  const dt = hf.update(rawDt);            // 0 while frozen by hitstop, scaled during slow-mo
  target.update(dt);
  // ... move your game with dt ...

  // on a hit
  hf.triggerHit({ weight: 'heavy', x: 830, y: 330, dir: 1, combo: 4, target, attacker });

  // draw
  const c = hf.camera;                    // { x, y, zoom, rot, pivotX, pivotY }
  ctx.save();
  ctx.translate(c.pivotX, c.pivotY);
  ctx.translate(c.x, c.y);
  ctx.rotate(c.rot);
  ctx.scale(c.zoom, c.zoom);
  ctx.translate(-c.pivotX, -c.pivotY);

  drawWorld();                            // your entities (squash with target.scaleX / scaleY)
  hf.draw(ctx);                           // bursts, debris, sparks (already in world space)
  ctx.restore();

  const flash = hf.flash;                 // 0..1 -> draw the struck silhouette white
  const tint = hf.screenFlash;            // 0..1 -> optional full-screen accent tint
  if (hf.invert) { /* fill a white rect in 'difference' mode for 1–2 frames */ }
}
```

### API

`new HitFeel(options)` — all optional:

| option | default | meaning |
|---|---|---|
| `preset` | `'arcade'` | `'arcade'`, `'heavy-melee'`, `'crisp-parry'` |
| `layers` | all `true` | partial `{ hitstop, shake, flash, squash, sfx }` |
| `palette` | accent / ink / paper / hot | colours used for sparks, bursts |
| `groundY` | `null` | world y for debris bounce |
| `motionScale` | `1` | 0..1 multiplier for shake + zoom only (reduced motion) |
| `rng` | `Math.random` | injectable RNG for deterministic tests |
| `volume` / `muted` | `0.85` / `false` | audio bus |

Layers & presets: `hf.setLayer(name, on)`, `hf.setAllLayers(on)`, `hf.setPreset(name)`,
`hf.setMotionScale(v)`, `hf.unlock()`, `hf.setMuted(bool)`, `hf.reset()`.

Per frame: `const dt = hf.update(rawDt)` → game delta in seconds. Read state: `hf.camera`,
`hf.flash`, `hf.screenFlash`, `hf.invert`, `hf.frozen`, `hf.timeScale`, `hf.hitstopRemaining`.
Draw: `hf.draw(ctx)`.

`hf.triggerHit({ weight, x, y, dir, angle, combo, pitch, target, attacker, overrides })` fires every
enabled layer and returns the event:

```js
{
  weight, x, y, dir, angle, combo, pitch, layers,
  hitstop, slowmo, shake, zoom, flash, screenFlash, sparks, debris, burst,
  knockback: { x, y }, squash, sfx
}
```

`overrides` merges partial weight fields over the weight — e.g. a counter hit:
`triggerHit({ weight: 'heavy', overrides: { hitstop: 143, zoomPunch: 0.048, burst: 99, sparks: 21 } })`.

Weights: `'light'`, `'heavy'`, `'slam'`, `'parry'`, `'ko'`, `'hurt'` (unknown names fall back to
`'light'`). `BASE_WEIGHTS` and `PRESETS` are exported so you can copy the table and make your own.

Low-level triggers (all respect their layer switch):
`triggerHitstop(ms, { slowmo, slowmoScale, invert })`, `triggerShake({ amp, freq, zeta, rot, angle })`,
`triggerZoom({ punch, freq, zeta, x, y })`, `triggerFlash({ flash, screenFlash })`,
`triggerSparks({ x, y, angle, count, speed, spread, life })`, `triggerDebris(...)`,
`triggerBurst({ x, y, radius, dur, spikes })`, `playWhoosh(weight)`, `beep(freq, dur, opts)`.

Classes exported for your own use: `Spring(freq, zeta)` (damped oscillator, sub-stepped so it is
stable at any frame time) and `SquashBody(freq, zeta)` with `kick(peakX, peakY)`, `update(dt)`,
`scaleX`, `scaleY`.

### Presets

| weight | hitstop | zoom punch | shake amp | sparks | debris | burst | note |
|---|---|---|---|---|---|---|---|
| light | 55 ms | 0.010 | 5 px | 7 | 0 | 30 | fast, tight |
| heavy | 110 ms | 0.030 | 11 px | 13 | 6 | 66 | warm ring + sub |
| slam | 165 ms | 0.050 | 18 px | 18 | 18 | 108 | sub drop |
| parry | 210 ms + 520 ms slow-mo @ 0.2 | 0.040 | 10 px | 18 | 0 | 124 | invert 90 ms, sweep + ring |
| ko | 280 ms + 900 ms slow-mo @ 0.12 | 0.070 | 24 px | 28 | 28 | 170 | invert 110 ms |
| hurt | 75 ms | 0.018 | 9 px | 5 | 0 | 26 | for hits the player takes |

`heavy-melee` multiplies hitstop ×1.45, shake ×1.35, zoom ×1.3, knockback ×1.35, pitch ×0.86 and
reduces parry shake. `crisp-parry` does the opposite: hitstop ×0.72, shake ×0.75, pitch ×1.22, and
lengthens the parry slow-mo ×1.25. Every number is a multiplier patch in `PRESETS`.

### Sound

All five SFX layers are synthesised at call time with Web Audio — no files, no samples:
low sine thump with tanh saturation → mid band-passed noise body → high-passed transient crack →
inharmonic ring partials (heavy / parry) → sub drop (slam / ko) → rising sweep (parry / ko).
Each hit adds ±3–5 % pitch variation and escalates with `combo` (semitone steps, capped at 24).
The bus is `master gain (0.85) → DynamicsCompressor (threshold −4 dBFS, knee 8 dB, 4:1, attack 1 ms,
release 0.1 s) → destination`, and the context is only created inside `unlock()` (called from a user
gesture) and safely no-ops if unavailable.

v1.1.0 gain staging was measured, not guessed: every weight × preset was rendered offline with
Chromium's `OfflineAudioContext` and checked for peak dBFS, clipping, RMS, crest factor, DC offset,
decay and band balance (see `CHANGELOG.md`). The ceiling is −1.4 dBFS even when three hits stack
(counter Breaker → Slam → KO), with zero clipped samples.

## Kit layout (download ZIP)

```
hitfeel-juice-kit-v1.1.0/
  hitfeel.js        the module (zero dependencies, ES module, MIT)
  CHANGELOG.md
  LICENSE
  package.json
  README.md
  demo/             the Impact Lab sandbox — optional, imports ../hitfeel.js
    index.html
    app.js
    styles.css
    favicon.svg
```

ES modules do not load from `file://`. Serve the unzipped folder with any static server —
`python3 -m http.server 8000` → open `http://localhost:8000/demo/` — or drop `hitfeel.js` straight
into your own bundle and skip `demo/`.

## Files

```
impact-lab/
  index.html   page shell (canvas, touch bar, tuning strip)
  styles.css   editorial layout (bone paper / charcoal ink / vermilion)
  app.js       game logic, poses, rendering (imports hitfeel.js)
  hitfeel.js   the module — zero dependencies, ES module, MIT
  CHANGELOG.md version history
  package.json "hitfeel-juice-kit"
  LICENSE      MIT
```

`docs/impact-lab/` in the portfolio repo is the deployed copy of these files.

## Honest limits

- The procedural SFX were balanced by measurement — an offline `OfflineAudioContext` render of the
  exact graph plus peak / RMS / band analysis — and automated run checks. Nobody has listened to it on
  real speakers yet. Treat the mix as a measured starting point, not a mix engineer's sign-off.
- Automatic checks ran in headless Chromium (desktop 1440×900 @2x and 390×844 touch). Safari /
  Firefox audio and `ctx.roundRect` behaviour were not exercised here.
- Canvas HUD text is drawn in a 1280×720 world, so it is small on a phone in portrait; the touch
  buttons and the tuning strip are DOM and stay legible.
- `hitfeel.js` is 2D canvas-oriented: particles and flashes assume a 2D context, not WebGL sprites.

MIT © 2026 Mingyu Jeong

## v1.1.0 (2026-12-26) — what changed

- **Fighter anatomy**: arms are no longer one stretched line from shoulder to glove. Each arm is
  two segments (upper 46 / forearm 48 pose units) solved with 2-bone IK against a 90-unit reach cap,
  so an elbow always exists and a glove can never fly out past the arm. Jab / Breaker gained a small
  lunge step, Parry and the hurt pose go through the same solver.
- **SLAM rebuilt**: a jump-slam. The fighter winds up overhead, leaps (the leap height is solved from
  the dummy's height, so an airborne dummy is chased up to and spiked), hammers down onto the top of
  the dummy's face and lands in a lunge with the rear arm as counterweight. The impact point is now
  the real glove position, not a hard-coded offset.
- **SFX rebalanced against measurements**: see `CHANGELOG.md` — parry was 97 % > 2 kHz and
  ~8 dB quieter than it should be, slam was 88 % sub-bass (50 Hz centroid), and v1.0.0 actually
  clipped on single slam / ko hits (+0.6 / +0.9 dBFS) and on stacked KO (+1.0 dBFS). All fixed:
  no clipped sample in any of the 18 weight × preset renders or in the combo / KO-stack renders.
- Full version history: `CHANGELOG.md`.
