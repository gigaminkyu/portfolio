# CREDITS — TALISMAN: ASHES OF JOSEON

Original work. No copyrighted names, characters, or text from any existing novel, animation, or game are used; the world,
names ("TALISMAN: ASHES OF JOSEON", "The Cursed Warden", "Iron-Masked Jangseung", "Sageum", "Talisman Seal", "Spirit Draw"),
and every line of UI copy are original to this project. Everything is bundled locally — the runtime makes zero external requests.

## Code / libraries (bundled under `vendor/`)
- **Three.js r160** — MIT License (© three.js authors). `vendor/three.module.min.js`, `vendor/three/addons/` (EffectComposer, RenderPass, UnrealBloomPass, ShaderPass, OutputPass, GLTFLoader, BufferGeometryUtils, SkeletonUtils), `vendor/THREE-LICENSE.txt`.
- Planar puddle reflection adapted from the classic three.js `Reflector` maths (MIT).

## CC0 assets (Poly Haven — https://polyhaven.com, CC0 1.0)
PBR texture sets (1k diffuse / normal / arm), `vendor/assets/tex/`:
- `cobblestone_02` — shrine yard cobbles
- `marble_tiles` — flagstone court, altar slabs, path
- `rock_wall_02` — walls, altar base, rocks
- `worn_plaster_wall` — wall plaster, pavilion walls
- `weathered_brown_planks` — gate, pavilion timber, crates
- `clay_roof_tiles_02` — Korean giwa roofs (pavilion, gate, wall caps)
- `roof_slates_02`, `roof_slates_03` — bundled spares
- `rock_moss_set_01` (photoscanned model) — garden rocks

## CC0 character rigs (Quaternius — https://quaternius.com, CC0 1.0)
65-bone skinned humanoid rigs + Universal Animation Library clips, merged into three GLBs by the Skyfall Vale prep pipeline
(`prep_characters.py` / `prep_armored.py`, reuse from the same `gigaminkyu/portfolio` project family):
- `player_windrunner.glb` — Universal Base Characters + Modular Character Outfits `Male_Ranger` + UAL clips (Idle, Jog, Sprint, Walk, Roll, Sword_Attack, Hit_Chest, Death01, Interact)
- `sentinel_knight.glb` — same 65-bone skeleton + UAL clips incl. sliced `Attack_Windup / Attack_Strike / Attack_Recover`
- `boss_warden.glb` — same skeleton, UAL clips, 9 skinned outfit pieces

At runtime every character is re-skinned with original procedural Joseon exorcist gear (bound to real bones):
- **The Exorcist** — black gat hat, indigo durumagi with vertex-animated skirt, crimson four-tiger sageum sword, paper talismans on the hip
- **Cursed Ghoul** — satgat straw hat, bone claws, ragged waist cloth, violet eye-glow
- **Wraith** — translucent violet echo rig with trailing shroud and eye-glow
- **The Cursed Warden (Iron-Masked Jangseung)** — horned iron mask, furnace heart, spiked wooden pauldrons, waist rope with talismans, back banners, giant totem cleaver

## Procedural (code-generated, original)
- All textures drawn on canvas at load (`src/textures.js`): talisman paper and seal-script strokes, altar seal circle with trigram bars, cheongsachorong silk lanterns, jangseung carved faces, flames, moon, leaves, glow/smoke sprites.
- All environment props (`src/world.js`): flagstone court, giwa-capped walls, gate, ruined hanok pavilion, braziers, lantern poles, bamboo groves, red maples, jangseung totems, stone lantern, mist, mountains, sky shader.
- All VFX and the entire soundscape (Web Audio API synthesis, `src/audio.js`).
- Concept art `concept/target-view.png` was generated for this project as the visual target before the build (AI image generation).
