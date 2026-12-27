# souls-arena v3 — reusable modules (PennyForge, MIT)

Three standalone ES modules extracted from *The Pillar Warden* v3 (the game imports these exact files,
so the packages are the single source of truth).

| Module | Files | Dependency | What it does |
|---|---|---|---|
| **CHOIR OF ASH** | `choir-of-ash-audio.js` + `choir-of-ash-audio/README.md` | none | Zero-file adaptive Web Audio: vertical-layer score, procedural convolution reverb, HRTF spatialisation, material impacts, measured soft-clip bus, offline render harness |
| **PILLAR OCCLUSION + X-RAY** | `pillar-occlusion-xray.js` + `pillar-occlusion-xray/README.md` | `three >= r150` | 0.24 sight-line fade for cylinders/boxes, double-layer amber x-ray silhouette, fire chimney field (9 s cycle / 1 s warn / 0.6 s erupt), fluted column geometry |
| **LAST BREATH** | `last-breath-killcam.js` + `last-breath-killcam/README.md` | `three >= r150` | 30 Hz × 90-sample ring buffer, side → low front → push-in spline kill cam / death cam |

```

import { ChoirOfAsh, renderState } from './choir-of-ash-audio.js';
import { OcclusionFader, FireChimneyField, createXraySilhouette } from './pillar-occlusion-xray.js';
import { KillcamRecorder, KillcamDirector } from './last-breath-killcam.js';
```

For browser use without a bundler, map `three` in an import map (the game does:
`{ "imports": { "three": "./vendor/three.module.min.js" } }`).

## dist/

Zip bundles for itch.io / Gumroad delivery live in `dist/` (each contains module + README + LICENSE):
- `dist/choir-of-ash-audio-1.0.0.zip`
- `dist/pillar-occlusion-xray-1.0.0.zip`
- `dist/last-breath-killcam-1.0.0.zip`

## License

MIT (see `LICENSE`). Uploads to itch.io / Gumroad are pending user approval.
