# The Pillar Warden — asset credits (CC0 only)

## v5.0 (2027-01-01) — skeletal characters · CC0 1.0

v5.0 replaces the rigid static characters with a **65-bone skinned rig + full animation clips**.
All new source assets are **CC0 1.0 Universal** (public domain, free for commercial use; credited here anyway) and were
downloaded without any account login. Total out-of-pocket cost: **$0**.

| Shipped file | What it is | Source (publisher / page) | Author | License |
|---|---|---|---|---|
| `assets/models/v5-knight.glb` (2.54 MB) | One 65-joint skeleton + skinned under-suit (Male_Ranger outfit, 9 skinned meshes, 26,082 tris) + 13 baked CC0 animation clips (Idle_Loop, Sword_Idle, Jog_Fwd_Loop, Sprint_Loop, Roll, Death01, Hit_Chest, Walk_Loop, Jump_Loop, Sword_Attack, Attack_Windup, Attack_Strike, Attack_Recover). Used for **both** the Fallen and the Warden (separate SkeletonUtils clones, different scale/palette/armour). | **Quaternius** — Universal Base Characters · <https://quaternius.itch.io/universal-base-characters> · Modular Character Outfits Fantasy · <https://quaternius.itch.io/modular-character-outfits-fantasy> · Universal Animation Library (Standard) · <https://quaternius.itch.io/universal-animation-library> | Quaternius | CC0 1.0 |
| `src/v5armor.js` (runtime geometry) | Procedural dark-fantasy plate armour, horned sugarloaf helms, cuirass, pauldrons, gauntlets, greaves, tattered cape — all built at runtime as **SkinnedMeshes bound to the same skeleton** (crown/tassets/cape weighted). Greatsword & round shield are bone-attached to `hand_r` / `lowerarm_l`. Palette: Fallen steel/blue-ember, Warden black-steel/amber. | original code in this project | — | — |
| `src/v5anim.js` (runtime clips) | 24 procedural combat clips for the Fallen (`p_idle`, `p_combo1..3`, `p_heavy`, `p_thrust`, `p_sunder`, `p_roll_slash`, `p_riposte`, `p_cinder`, `p_lance`, `p_parry`, `p_parry_success`, `p_hurt`, `p_knock`, `p_quickstep`, `p_estus`, `p_mend`, `p_roll`, `p_leap`, `p_plunge`, `p_vault`, `p_counter_step`, `p_recover`) and 16 for the Warden (`b_idle`, `b_walk`, `b_sweep_tele/hit`, `b_sweep2_tele/hit2`, `b_slam_tele/hold/hit`, `b_charge_tele/go`, `b_whirl_tele/spin`, `b_phase_shift`, `b_stagger`, `b_recover`), authored as `THREE.AnimationClip` quaternion/position keyframe tracks on the 65 joints (incl. blade-aim solver on `hand_r`). | original code in this project | — | — |
| `vendor/three/addons/utils/SkeletonUtils.js` | Three.js r160 `clone()` for skinned hierarchies (afterimage ghosts, silhouettes) | three.js r160 examples | three.js authors (MIT) | MIT |

Source files kept for reproducibility in `tools/v5-src/` (not shipped to itch): `ubc/Superhero_Male_FullBody.gltf` (`7fcea214…`),
`mco/Male_Ranger.gltf` (`51b24467…`), `ual_standard.glb` (`69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997`),
`tex/T_Ranger_{BaseColor,Normal,ORM}.png` — all Quaternius, CC0 1.0. Rebuilt with `tools/prep_v5_rigs.py`.

---

# v4.0 legacy assets (no longer loaded by the game — kept for the v4.5 comparison only)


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

The three v4 static models below (`player-knight.glb`, `boss-warden.glb`, `knight-echo.glb`) were single-mesh static PBR models (no skeleton / animation clips in the source files —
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
