# The Pillar Warden v4.0 — asset credits (CC0 only)

v4.0 replaces the procedural placeholder models with real, CC0 1.0 (public domain) 3D assets.
Every file below was downloaded directly from its publisher on 2026-12-28, then re-encoded
(JPEG textures, capped resolution, pedestal trim) with `tools/prep_models.py`.
No paid, attribution-required or ripped assets are used. License: **CC0 1.0 Universal** —
<https://creativecommons.org/publicdomain/zero/1.0/> (free for commercial use, no credit required;
credited here anyway).

Total shipped weight (models + PBR textures): **14.9 MB** (models 10.1 MB · textures 4.7 MB).

## Characters (`assets/models/`)

| File | Role | Source (download URL) | Publisher / author | License | Size | Triangles | Maps |
|---|---|---|---|---|---|---|---|
| `player-knight.glb` | THE FALLEN — player knight (dark steel plate, glowing eyes, sword + round shield) | <https://mint.gg/free-3d-models/download/armored-skeleton-knight.glb> · page <https://mint.gg/free-3d-models/armored-skeleton-knight> | Mint (mint.gg) | CC0 1.0 | 1.14 MB | 18,594 | 1K diffuse + ORM + normal (JPEG) |
| `boss-warden.glb` | THE PILLAR WARDEN — boss (horned helm, amber visor slit, dark plate + gold trim, tattered cape, greatsword planted) | <https://mint.gg/free-3d-models/download/black-armored-knight.glb> · page <https://mint.gg/free-3d-models/black-armored-knight> | Mint (mint.gg) | CC0 1.0 | 1.24 MB | 15,585 (pedestal disc trimmed from 18,982) | 1K diffuse + ORM + normal (JPEG) |
| `knight-echo.glb` | horned dark knight (Phase-2 "unbound" echo / Seventh Oath figure) | <https://mint.gg/free-3d-models/download/low-poly-dark-fantasy-knight.glb> · page <https://mint.gg/free-3d-models/low-poly-dark-fantasy-knight> | Mint (mint.gg) | CC0 1.0 | 0.99 MB | 19,062 | 1K diffuse + ORM + normal (JPEG) |

All three are single-mesh static PBR models (no skeleton / animation clips in the source files —
the pages state "static, no skeleton"). v4.0 therefore drives them with a procedural whole-body
spring rig (weight shift, twist, lean, lunge, kneel, tumble) plus the animated blade ribbon,
afterimage ghosts and VFX.

## Environment props (`assets/models/`)

| File | Use in arena | Source (download URL) | Author | License | Size | Triangles |
|---|---|---|---|---|---|---|
| `gothic-window.glb` | gothic stained window set into the north wall | <https://stuffin3d.com/assets/512/gothic-stained-window.glb> · page <https://stuffin3d.com/en/model/gothic-stained-window> | noobozkurt — Stuffin3D | CC0 1.0 | 1.10 MB | 29,768 |
| `wall-brazier.glb` | hanging wall braziers on the buttresses | <https://stuffin3d.com/assets/512/medieval-wall-torch.glb> · page <https://stuffin3d.com/en/model/medieval-wall-torch> | noobozkurt — Stuffin3D | CC0 1.0 | 1.12 MB | 29,992 |
| `knight-statue.glb` | petrified knight statues flanking the hall | <https://stuffin3d.com/assets/512/petrified-knight-statue.glb> · page <https://stuffin3d.com/en/model/petrified-knight-statue> | noobozkurt — Stuffin3D | CC0 1.0 | 1.29 MB | 29,386 |
| `tomb-greatsword.glb` | the broken order's tomb greatsword planted in the hall (skull pommel, blackened steel) | <https://stuffin3d.com/assets/512/tomb-lord-sword.glb> · page <https://stuffin3d.com/en/model/tomb-lord-sword> | noobozkurt — Stuffin3D | CC0 1.0 | 1.04 MB | 29,908 |
| `lion-banner.glb` | crimson lion banners hung around the walls | <https://stuffin3d.com/assets/512/knight-banner-lion.glb> · page <https://stuffin3d.com/en/model/knight-banner-lion> | noobozkurt — Stuffin3D | CC0 1.0 | 1.08 MB | 29,980 |
| `bone-throne.glb` | Throne of Shadows behind the Warden | <https://stuffin3d.com/assets/512/cursed-bone-throne.glb> · page <https://stuffin3d.com/en/model/cursed-bone-throne> | noobozkurt — Stuffin3D | CC0 1.0 | 1.33 MB | 29,853 |

## PBR textures (`assets/tex/`)

| Files | Use | Source | Authors | License | Size |
|---|---|---|---|---|---|
| `dark_brick_wall_{diff,nor_gl,arm}_1k.jpg` | arena wall masonry (albedo + normal GL + AO/Rough/Metal) | <https://polyhaven.com/a/dark_brick_wall> | Dario Barresi (processing), Dimitrios Savva (photography) — Poly Haven | CC0 1.0 | 3.11 MB |
| `cobblestone_floor_08_{diff,nor_gl,arm}_1k.jpg` | arena floor stone (albedo + normal GL + AO/Rough/Metal) | <https://polyhaven.com/a/cobblestone_floor_08> | Rob Tuytel — Poly Haven | CC0 1.0 | 1.79 MB |

## Code / other

- Three.js r160 — MIT (`vendor/three.module.min.js`, `vendor/THREE-LICENSE.txt`).
- `GLTFLoader.js` + `BufferGeometryUtils.js` — Three.js r160 examples (MIT), `vendor/three/addons/`.
- All remaining textures, audio, VFX and UI art are generated procedurally at runtime (zero external requests).

## Rejected candidates (and why)

- KayKit / Quaternius stylised packs — chibi or toy-proportioned low-poly, fails the dark-fantasy realism gate.
- Quaternius Knight Character pack — Google Drive only, FBX/OBJ/BLEND, no GLB, stylised.
- Kenney / Poly Pizza — blocked (HTTP 403 from this environment) and stylised low-poly.
