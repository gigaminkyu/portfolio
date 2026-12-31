# TALISMAN: ASHES OF JOSEON

A quarter-view (≈43° top-down) Joseon occult exorcism hack-and-slash ARPG vertical slice. One moonlit, rain-soaked ruined shrine yard.
Play: <https://gigaminkyu.github.io/portfolio/exorcist-arpg/>

- `WASD` move · mouse aim · `LMB` sageum 3-hit combo (17 → 19 → 34) · `Q` / `RMB` Talisman Seal (0.20 SPIRIT) · `E` / `Space` Spirit Draw (0.30 SPIRIT) · `Shift` talisman dash · `F` Spirit Ward parry · `R` Mend · `M` mute.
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
- Verify: **106/106 PASS** (`python3 tools/verify.py --docs --shots`), zero console/page errors.

## v4.4 addiction pass — 2026-12-31 (#13 near-miss · #14 instant retry · #4 perfect timing · #8 one spirit, three uses)

- **#8 One SPIRIT pool, no passive regen.** SPIRIT now starts at **35** and fills only from landing hits: sword hit +7 per enemy, Spirit Draw +4 per enemy pierced; the timer regen (`PLAYER_REGEN_SPIRIT`) is gone. Same gauge buys **Q Talisman Seal 20**, **E Spirit Draw 30**, or the new **R Mend 35 → +24 VITALITY** at 0.28 s (0.5 s committed cast, refused below 35 or at full HP). Healing always costs the skill you were saving for. ASH BREATH card is now `Spirit gained from sword hits +50%`. HUD adds `F` and `R` slots (lit when affordable).
- **#4 Perfect timing.** `F` Spirit Ward parry: active window 0.03–0.20 s (170 ms); its front **100 ms (0.03–0.13 s) is PERFECT**. Early (<0.03 s) or late (>0.20 s) = the hit lands and the guard flinches (9 dmg test). A blow slipping through the first **0.10 s** of dash / Spirit Draw i-frames is a **PERFECT DODGE**. PERFECT gives a 2-frame gold flash (`0.034 s` decay), high+low Web Audio strike (`perfect()` 1568/2093 Hz bell over 104→42 Hz thump), micro hit-stop (0.06 → **0.11 s**), floating `PERFECT`, a frontal horde stagger + knockback, and a **2.0 s ×2 counter** window: the next damaging hit (sword 17→34, draw 56→112, seal 30→60) doubles once.
- **#13 Near-miss bar.** Death overlay (`YOU HAVE FALLEN`) shows **NIGHT PROGRESS 0–100 %** against the stored best in `localStorage` (`talisman.v1.profile` → `bestPct`). Progress is honest: wave 1 = kills/16 ÷ 3, wave 2 = (1 + kills/20) ÷ 3, wave 3 = (2 + Warden HP broken) ÷ 3. This run beats the record → `NEW BEST` (+ `NEW BEST — n% DEEPER`), else the BEST line vs current fill with `ALMOST THERE — n% SHORT` (≤15 %) or `n% SHORT OF BEST`.
- **#14 Instant retry.** Death overlay arrives 0.25 s after the fall (was 0.7 s); `R` (or `Enter`, or the `TRY AGAIN` button) restarts immediately — reset measured **1.1 ms** (key) / **0.9 ms** (click). Full clean slate verified: HP 100, SPIRIT 35, stamina, wave I, kills 0, enemies 0, seals 0, loot 0, telegraphs/decals 0, hit-stop/slow-mo 0, cooldowns 0, combo 0, floating word/flash 0, toasts 0, damage numbers 0 — best record kept. Death card now also wipes stray damage numbers, toasts, combo meter and wave banner.
- **Bonus checks (#9/#3).** Telegraphs already audited: ghoul windup 0.55 s / strike 0.43 / recover 0.73, wraith 0.43 / 0.35 / 0.60, boss slam circle 0.95 s windup + 0.95 s recover. Combo meter is now a compact right-side HUD counter (`N HIT` + thin 2.4 s bar refilled by hits, hot ≥10).
- Verify: **106/106 PASS** (`python3 tools/verify.py --docs --shots`, +35 v4.4 checks), zero console/page errors. Evidence: `reports/evidence-2026-12-31/talisman-v44-01..05`.

### v4.5 — near-miss bar label overlap fix (2026-12-31)

On the death-screen near-miss bar the gold `BEST` marker label collided with the header's top-right `BEST n%` tag when the stored best sat near the right edge (e.g. `BESBEST 0%`).

- The duplicate top-right `BEST n%` tag is gone (emptied); the header's right side only carries the `NEW BEST` badge on a record run. `BEST n%` is now printed in one place — the bottom-right of the bar.
- The header row (`NIGHT PROGRESS` / `NEW BEST`) gets its own lane above the marker label (`.nm-head` margin-bottom 24px) so the marker label never touches the left label even at 0 %.
- When the gold marker sits at the right end (≥ 90 %), its `BEST` label flips to the left of the marker (`.flip`) so it stays inside the 0–100 % track.
- Verify: `v44_nearmiss_marker_label_clear_of_header_50` · `..._zero` · `v44_nearmiss_marker_label_flip_at_90` added — 109/109 PASS. Evidence: `reports/evidence-2026-12-31/talisman-v44-02-nearmiss-fixed.png`.
