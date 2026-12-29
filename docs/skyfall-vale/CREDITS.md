# Credits & Licenses — Skyfall Vale

## Third-party code (bundled locally, no network)
- **Three.js r160** — MIT License, © 2010-2023 three.js authors. `vendor/three.module.min.js`, `vendor/three/addons/postprocessing/*` (EffectComposer, RenderPass, UnrealBloomPass, ShaderPass, OutputPass, MaskPass, Pass), `vendor/three/addons/shaders/*` (CopyShader, LuminosityHighPassShader, OutputShader). License text: `vendor/THREE-LICENSE.txt`.

## Original work (generated in this project, zero external assets)
- **World geometry, terrain height field, sky/water/waterfall/grass shaders, character & golem rigs, VFX, HUD, Web Audio synthesis**: written for Skyfall Vale (procedural, no third-party asset files).
- **Procedural canvas textures** (ground detail, plaster, wood, slate roof, cobble, stone, marble, wing canvas, flag, window glow, straw, soft disc, spark, spraybow): generated at runtime in `src/textures.js`.
- **Target concept image** `concept/target-view.png`: generated with the assistant's built-in image generator as the visual benchmark for palette, lighting and landmark silhouette (not shipped in the web build).
- **Fonts**: system serif/sans stacks only (Georgia / Helvetica Neue fallbacks) — no web fonts fetched.

## Cost
$0 out-of-pocket: no paid assets, no CDN, no hosting beyond the existing GitHub Pages site.
