# Skyfall Vale v2 / v2.2 — asset credits (CC0 only)

v2 upgrades the procedural world with real, **CC0 1.0 (public domain)** PBR texture sets and three
photoscanned CC0 models from **Poly Haven** (<https://polyhaven.com/license>). Everything was downloaded
directly from the Poly Haven API on 2026-12-29 and re-encoded locally with `tools/prep_assets.py`
(JPEG, capped resolution) so the whole bundle stays small (**7.4 MB** for v2 assets; v2.2 character GLBs: 4.22 MB Windrunner +
2 × 2.41 MB enemy rigs = **9.04 MB**) and the game makes **zero external
requests at runtime** — every file lives under `vendor/assets/`.

License: **CC0 1.0 Universal** — <https://creativecommons.org/publicdomain/zero/1.0/> (free for any use, no
attribution required; credited here anyway).

## PBR texture sets (`vendor/assets/tex/`)

Each set ships as `*_diff.jpg` (albedo, sRGB 512–1024 px), `*_nor.jpg` (OpenGL tangent-space normal map) and
`*_arm.jpg` (R = AO, G = roughness, B = metalness — sampled as the roughness map).

| Set | Use in Skyfall Vale | Poly Haven page | Author(s) | Shipped size |
|---|---|---|---|---|
| `white_sandstone_bricks` (1024) | Skyhold ashlar curtain walls, arcade, towers, keep | <https://polyhaven.com/a/white_sandstone_bricks> | Rob Tuytel | 0.69 MB |
| `marble_01` (512) | Skyhold trim, cornices, pilasters, pedestals | <https://polyhaven.com/a/marble_01> | Rob Tuytel | 0.05 MB |
| `marble_tiles` (512) | Skyhold plaza paving | <https://polyhaven.com/a/marble_tiles> | Charlotte Baglioni | 0.19 MB |
| `roof_slates_03` (512) | Skyhold blue / teal slate roofs and spires | <https://polyhaven.com/a/roof_slates_03> | Rob Tuytel | 0.15 MB |
| `roof_slates_02` (512) | Village slate roofs and porch canopies | <https://polyhaven.com/a/roof_slates_02> | Rob Tuytel | 0.20 MB |
| `cobblestone_02` (512) | Village roads, bridge deck, village square | <https://polyhaven.com/a/cobblestone_02> | Amal Kumar | 0.20 MB |
| `leafy_grass` (1024) | Terrain grass layer (albedo / normal / roughness splat) | <https://polyhaven.com/a/leafy_grass> | Charlotte Baglioni | 1.04 MB |
| `marble_cliff_01` (1024) | Cliff / mountain rock layer (terrain splat) + pale ledge rock | <https://polyhaven.com/a/marble_cliff_01> | Amal Kumar | 0.64 MB |
| `rock_wall_02` (512) | Boulders, stone-golem PBR, weathered rock outcrops | <https://polyhaven.com/a/rock_wall_02> | Rob Tuytel | 0.15 MB |
| `weathered_brown_planks` (512) | Half-timber framing, doors, launch deck, carts | <https://polyhaven.com/a/weathered_brown_planks> | Dimitrios Savva, Rico Cilliers | 0.14 MB |
| `worn_plaster_wall` (512) | Village plaster infill, gables | <https://polyhaven.com/a/worn_plaster_wall> | Dimitrios Savva | 0.09 MB |
| `thatch_roof_angled` (512) | Two thatched village roofs | <https://polyhaven.com/a/thatch_roof_angled> | Rob Tuytel, Dimitrios Savva | 0.21 MB |
| `castle_wall_slates` (512) | Citadel bastion plinth, house stone bases, chimneys | <https://polyhaven.com/a/castle_wall_slates> | Rob Tuytel | 0.25 MB |
| `clay_roof_tiles_02` (512) | Chimney pots / warm terracotta accents | <https://polyhaven.com/a/clay_roof_tiles_02> | Amal Kumar | 0.18 MB |

## Photoscanned models (`vendor/assets/models/`)

glTF 2.0 (`.gltf` + `.bin` + 512 px JPEG PBR maps), loaded with the bundled Three.js `GLTFLoader`.

| Model | Use in Skyfall Vale | Poly Haven page | Author | Size |
|---|---|---|---|---|
| `rock_moss_set_01` | Mossy boulders at the waterfall ledge / pool's cliff base | <https://polyhaven.com/a/rock_moss_set_01> | Kless Gyzen | 1.6 MB |
| `gothic_statue` | Twin plaza statues on marble pedestals (flanking the keep) | <https://polyhaven.com/a/gothic_statue> | Benny Weimer | 1.2 MB |
| `large_castle_door` | Oak double door fitted into the keep portal | <https://polyhaven.com/a/large_castle_door> | Tina | 0.6 MB |


## v2.2 — skeletal Warden & Sentinels (`vendor/assets/models/boss_warden.glb`, `sentinel_knight.glb`)

v2.2 throws out the two static Mint knight meshes and their whole-body lean/reel "rig": the **Ancient Warden** and the
**four Stone Sentinels** are now the same kind of **65-bone skinned Quaternius rig** as the player, driven by real
`AnimationMixer` clips (idle guard stance, walk, raised-sword wind-up, cleave, chest recoil, backward collapse on death).
Both GLBs are rebuilt by **`tools/prep_armored.py`** from the same CC0 1.0 downloads (2026-12-29):

- **Quaternius — Universal Base Characters** (65-joint skeleton + inverse bind matrices): <https://quaternius.itch.io/universal-base-characters>
- **Quaternius — Modular Character Outfits – Fantasy** (`Male_Ranger` 9 skinned outfit pieces): <https://quaternius.itch.io/modular-character-outfits-fantasy>
- **Quaternius — Universal Animation Library** (clip source): <https://quaternius.itch.io/universal-animation-library>

Author / publisher: **Quaternius** (<https://quaternius.com>) — **CC0 1.0 Universal**.

| File | Role in Skyfall Vale | Rig | Clips | Size |
|---|---|---|---|---|
| `boss_warden.glb` | the **Ancient Warden** boss (scaled 2.6×, ~4.9 m, horns to ~5.5 m). `src/armor.js` adds the gold-trimmed horned war helm, spiked steel pauldrons, cuirass with glowing ember core, faulds + thigh plates, tattered crimson cape (vertex-animated cloth) and the ember-fuller greatsword bound to `hand_r` — all rigidly attached to the bones | 65-joint skin · 9 skinned outfit meshes (26,082 tris) · 3 embedded 1024 px JPEG maps (albedo desaturated to a neutral plate, tinted blackened iron in JS) | 11: `Idle_Loop`, `Sword_Idle`, `Walk_Loop`, `Jog_Fwd_Loop`, `Hit_Chest`, `Hit_Head`, `Death01`, `Interact`, `Attack_Windup`, `Attack_Strike`, `Attack_Recover` (the last three are `Sword_Attack` sliced at 0–0.40 s / 0.40–0.82 s / 0.82–1.53 s) | 2.41 MB |
| `sentinel_knight.glb` | the four **Stone Sentinels** (scaled 1.55×, ~2.8 m). `src/armor.js` adds the bronze great helm with cyan visor, bronze pauldrons, cuirass with cyan sigil, fauld skirt + tabard, round bronze shield bound to `lowerarm_l` and the cyan-fuller arming sword bound to `hand_r` (tinted weathered bronze in JS) | same 65-joint rig + 9 skinned meshes | same 11 clips | 2.41 MB |

Notes:
- The v2.1 Mint (`mint.gg`) knight scans (`boss_warden.glb`, `sentinel_knight.glb` as static meshes) were **replaced and are no
  longer bundled**. Mint is not used anywhere in v2.2.
- The armour geometry, cape, greatsword and shield in `src/armor.js` are original procedural meshes generated in code
  (no external assets); the same module colours the Ranger-underplate albedo per enemy in JS.
- `SkeletonUtils.js` (Three.js r160 examples, MIT) is now bundled under `vendor/three/addons/utils/` to clone the skinned rigs.

## v2.1 — character rigs (`vendor/assets/models/player_windrunner.glb`)

v2.1 replaces the blocky procedural Windrunner with a real CC0 3D character. Downloaded from the publishers on 2026-12-29 and
merged/re-encoded locally with `tools/prep_characters.py` (JPEG textures ≤1024 px, 12 animation clips pruned to the bones the rig animates). License: **CC0 1.0 Universal** — <https://creativecommons.org/publicdomain/zero/1.0/>.

| File | Role in Skyfall Vale | Source | Author / publisher | License | Size | Rig / animation |
|---|---|---|---|---|---|---|
| `player_windrunner.glb` | the Windrunner (player) — hooded ranger in dark leather, pauldron, bracers, boots; the forged sword is a procedural mesh bound to the `hand_r` bone | <https://quaternius.itch.io/universal-base-characters> · <https://quaternius.itch.io/modular-character-outfits-fantasy> · <https://quaternius.itch.io/universal-animation-library> | Quaternius (quaternius.com) | CC0 1.0 | 4.22 MB | 65-bone humanoid skin (Universal Base Characters *Superhero_Male* head + *Male_Ranger* outfit + *Universal Animation Library* clips) · 30.8k tris · 4 materials · 10 embedded JPEG maps · **12 clips**: `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Jump_Start`, `Jump_Loop`, `Jump_Land`, `Roll`, `Sword_Attack`, `Hit_Chest`, `Death01`, `Interact` |

`tools/prep_characters.py` documents how `player_windrunner.glb` was assembled: the base body is trimmed to the face
(the outfit covers the rest), the outfit's 9 skinned meshes are rebound to the base character's 65-joint skin, and the
UAL clips are retargeted bone-name → node and stripped of constant translation/scale channels. `tools/prep_armored.py`
builds the two enemy rigs the same way (UBC skeleton + inverse bind matrices + Male_Ranger outfit + UAL clips + slices).

### Rejected for v2.1 (and why)

- **KayKit Adventurers** (Knight / Rogue_Hooded GLB, 76 clips, CC0) and **KayKit Skeletons** — tested in preview renders: chibi / toy proportions (≈3.5 heads tall) clash with the semi-realistic golden-hour world.
- **Carve "Adventurers"** (Alden Knight / Soren Paladin, CC0 GLB) — also big-headed stylised chibi, thinner animation set (7 clips).
- **Gobkit Free Character Pack Vol.3** (CC0 GLB) — same chibi proportions.
- **Quaternius LowPoly Animated Knight** (2018) — FBX/OBJ/BLEND only, 956 tris, faceted blocky silhouette.
- **Quaternius Bestiary / Characters – Fantasy Races** — "QAL" licence (not CC0) on the pack pages, so not used.

## Code / other

- Three.js r160 — MIT (`vendor/three.module.min.js`, `vendor/THREE-LICENSE.txt`).
- `EffectComposer` · `UnrealBloomPass` · `ShaderPass` · `OutputPass` · `RenderPass` · `MaskPass` · `Pass` and the shader chunks — Three.js r160 examples (MIT), `vendor/three/addons/`.
- `GLTFLoader.js` + `BufferGeometryUtils.js` + `SkeletonUtils.js` — Three.js r160 examples (MIT), `vendor/three/addons/loaders/`, `vendor/three/addons/utils/`.
- All remaining textures (window glass, flags, glider canvas, straw, soft discs, rainbow, sparks), geometry, animation, audio, VFX and UI are generated procedurally in code (zero external requests at runtime).

## Rejected candidates (and why)

- Mint.gg / Kenney / Quaternius stylised medieval houses and trees — toon or low-poly proportions that clash with the semi-realistic golden-hour target concept; rejected after inspecting previews.
- Poly Haven photoscanned trees (`pine_tree_01`, `fir_tree_01`) — source geometry is 0.48–0.95 GB per model, impossible to ship; the forest stays procedural with jittered, vertex-coloured conifer tiers.
- Poly Haven `rock_face_01` / `rock_face_02` cliff slabs — tried on the citadel cliff, but as thin free-standing scans they read as pasted pancakes against the real cliff mesh; the cliff now relies on the PBR rock splat material plus displaced-rock outcrops.
