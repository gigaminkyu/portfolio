# LAST BREATH — ring-buffer kill cam / death cam (v1.0.0, MIT)

A three-second transform ring buffer and a three-key spline camera for the moment a boss (or the player) dies. No video encoding, no assets. Peer dependency: `three >= r150`.

## What you get

- **`KillcamRecorder`** — captures a shallow snapshot (`player {x,y,z,yaw,state,stateT,attackKind,attackIndex}`, `boss {x,z,yaw,state,stateT,hitFlash}`, `camera {yaw,pitch,zoom}`) at **30 Hz** into a fixed **90-sample** ring buffer (= 3.0 s). `capture(dt, snap)` returns true when a sample was stored; `latest()` / `at(i)` read it back.
- **`KillcamDirector`** — builds a `CatmullRomCurve3` (centripetal) camera from the newest sample: **side → low front → push-in**, plus presets `'side' | 'front' | 'low'` and a `'death'` orbit. `sample(t01)` writes the eased position and look target onto `director.pos` / `director.look`.
- **`snapshotOf(game)`** — helper matching the Pillar Warden game object shape; easy to adapt to your own actor objects.

The host game owns the freeze/slow-motion, letterbox and skip logic (see the Pillar Warden `Game._updateKillcam` for a reference implementation: simulation frozen, effects at 0.25×, 12 % letterbox, skip after 0.4 s, CSS grade hook).

## Quick start

```js
import { KillcamRecorder, KillcamDirector, snapshotOf } from './last-breath-killcam.js';

const recorder = new KillcamRecorder();
const director = new KillcamDirector();

// every simulation frame
recorder.capture(dt, snapshotOf(game));            // keeps the last 90 samples (30 Hz)

// on the killing blow
director.start(recorder, { kind: 'kill' });         // or 'death' / preset 'side' | 'front' | 'low'
// each kill-cam frame (duration 2.6 s; riposte 1.4 s; death 1.1 s)
director.sample(elapsed / duration);
camera.position.copy(director.pos);
camera.lookAt(director.look);
```

## API surface

- `SAMPLE_HZ = 30`, `RING_SIZE = 90`
- `class KillcamRecorder { reset(), capture(dt, snap) → bool, latest(), at(i), samples[] }`
- `class KillcamDirector { start(recorder, { kind, preset }) → this, sample(t01) → this, pos, look, keyList, curve }`
- `snapshotOf(game) → snapshot`

## Determinism

With fixed-step simulation the whole camera path is deterministic (the game's verification suite asserts identical camera positions for repeated fixed 1/60 s runs).

## License

MIT — see `LICENSE`. Part of the PennyForge / *The Pillar Warden* zero-asset game kit.
