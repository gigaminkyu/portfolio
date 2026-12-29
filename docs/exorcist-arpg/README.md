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
