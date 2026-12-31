# TALISMAN: ASHES OF JOSEON

A quarter-view (≈43° top-down) Joseon occult exorcism hack-and-slash ARPG vertical slice. One moonlit, rain-soaked ruined shrine yard.
Play: <https://gigaminkyu.github.io/portfolio/exorcist-arpg/>

- `WASD` move · mouse aim · `LMB` sageum 3-hit combo (17 → 19 → 34) · `Q` / `RMB` Talisman Seal (0.45 s fuse AoE + burn) · `E` / `Space` Spirit Draw (0.12 s pierce + 0.55 s lingering hold) · `Shift` talisman dash · `M` mute.
- Waves I–II: horde of Wraiths and Cursed Ghouls · Wave III: boss **THE CURSED WARDEN — Iron-Masked Jangseung** (3 telegraphed patterns, enrage at 50%, poise stagger).
- Loot: Soul Embers + Common/Rare/Epic relic drops with rarity light pillars; pick 1 of 3 Verdict talisman cards after each horde wave (10-card pool).
- All 3 characters are 65-bone skinned CC0 Quaternius rigs + Universal Animation Library clips driven by `AnimationMixer`, re-skinned at runtime with procedural Joseon gear (gat, durumagi, sageum, satgat claws, horned iron mask, furnace heart, totem cleaver).
- $0, zero runtime external requests, English UI only, all assets bundled locally. See `CREDITS.md`.
- Verify: `python3 tools/verify.py` (Playwright/Chromium headless 1280×720) — static + runtime checks incl. real keyboard/mouse inputs, audio peak metering, 6 evidence screenshots.
- Target concept art: `concept/target-view.png`.

## Visual polish — 2026-12-31

Look pass after the 2025–26 indie-action reference study (*Hades* / *Hades II* palette discipline, *Nine Sols* VFX restraint, *Death's Door* reserved red, *No Rest for the Wicked* rim light + one cool key):

- **Puddles no longer read as snow.** The planar reflection (`src/reflection.js`) mirrored the bright night sky as flat white blobs; the reflected sky is now luma-kneed (`min(col, 0.42) × 0.50`), the puddle mask is rarer and soft-edged (`smoothstep(0.55, 0.74)`), alpha capped at 0.48 → deep blue-black wet stone with crisp coloured highlights.
- **Braziers: ember-rim flame texture instead of three giant sprites.** `makeFlame()` is now an fbm-warped tongue (ember-red rim → orange body → amber core); each brazier carries a compact twin-tongue cluster (0.50×0.94, 0.42×0.80, core 0.32×0.60 — was 0.9–1.1 × 1.5–1.8), point light 30 → 13 (range 15 → 11, decay 2.0), wet-stone glow disc 0.30 → 0.18, coal emissive 1.1 → 0.8.
- **Real-time fix: ambient brazier embers were 4–8-unit fireballs.** `Effects.update` spawned a brazier ember 26×/s at point size 4–8 (≈100 px at the title camera, `gl_PointSize = aSize × 420 / z`), so the running game (and the itch build) always showed a yellow blob over each brazier — invisible in the low-FX verification stills because `lowFx` returns before the ember block. Ambient embers now pop at 0.50–0.85 units and shrink to 0.16 (22/s); impact bursts keep their big pop-and-shrink flash.
- **Cold world / warm islands.** Moon key 2.0 → 2.7 (#9ab6ff), hemisphere 0.42 → 0.30 (#21365c), fill 0.95 → 0.58; the grade pass is now a split-tone (darks → moon blue, lights → lantern amber) with `pow(1.18) × 1.20` contrast, bloom `(0.30, 0.42, 0.92)` (was 0.36 / 0.5 / 0.86), exposure 1.0.
- **Lanterns, seal, mist, sky.** Lantern emissive 1.5 → 1.05 and halos 0.62 → 0.34; altar seal 0.92 → 0.80, crack red #ff2a38 → #c41c28, altar light 26 → 11; ground mist sprites (which also read as snow) thinned to 0.016–0.03 opacity, slate `#2b3d63`, wide and low; sky horizon/clouds darkened and the mountain ring lowered so the title backdrop is a soft ridge, not a sawtooth.
- **Silhouette + HUD.** Exorcist robe/hat/leather lifted out of pure black with a cooler hero light (5.5 → 7.5); telegraphs deepened from neon pink to crimson with a thinner fill (0.34 → 0.26); damage numbers 20/26/32 → 17/22/26 px; HUD boxes lose the double gold outline, bars flatten, vitals 620 → 560 px, title button/keys de-boxed.
- Verify: **71/71 PASS** (`python3 tools/verify.py --docs`), zero console/page errors.
