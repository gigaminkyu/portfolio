# Skyfall Vale v2 — asset credits (CC0 only)

v2 upgrades the procedural world with real, **CC0 1.0 (public domain)** PBR texture sets and three
photoscanned CC0 models from **Poly Haven** (<https://polyhaven.com/license>). Everything was downloaded
directly from the Poly Haven API on 2026-12-29 and re-encoded locally with `tools/prep_assets.py`
(JPEG, capped resolution) so the whole bundle stays small (**7.4 MB**) and the game makes **zero external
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

## Code / other

- Three.js r160 — MIT (`vendor/three.module.min.js`, `vendor/THREE-LICENSE.txt`).
- `EffectComposer` · `UnrealBloomPass` · `ShaderPass` · `OutputPass` · `RenderPass` · `MaskPass` · `Pass` and the shader chunks — Three.js r160 examples (MIT), `vendor/three/addons/`.
- `GLTFLoader.js` + `BufferGeometryUtils.js` — Three.js r160 examples (MIT), `vendor/three/addons/loaders/`, `vendor/three/addons/utils/`.
- All remaining textures (window glass, flags, glider canvas, straw, soft discs, rainbow, sparks), geometry, animation, audio, VFX and UI are generated procedurally in code (zero external requests at runtime).

## Rejected candidates (and why)

- Mint.gg / Kenney / Quaternius stylised medieval houses and trees — toon or low-poly proportions that clash with the semi-realistic golden-hour target concept; rejected after inspecting previews.
- Poly Haven photoscanned trees (`pine_tree_01`, `fir_tree_01`) — source geometry is 0.48–0.95 GB per model, impossible to ship; the forest stays procedural with jittered, vertex-coloured conifer tiers.
- Poly Haven `rock_face_01` / `rock_face_02` cliff slabs — tried on the citadel cliff, but as thin free-standing scans they read as pasted pancakes against the real cliff mesh; the cliff now relies on the PBR rock splat material plus displaced-rock outcrops.
