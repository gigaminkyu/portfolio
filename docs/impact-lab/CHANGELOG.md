# Changelog

All notable changes to the Hit-Feel Juice Kit (`hitfeel.js`) and the Impact Lab demo.
Versions follow semver on the module; the demo ships in the same folder.

## 1.2.0 — 2026-12-26

### Demo — special-move system (Impact Lab)

- **SP meter (0–100, starts at 50).** Jab +6, Breaker +12, Slam +14, Counter bonus +18, Parry bonus
  +25. Crossing 100 fires the meter-full cue (chime + gauge sweep + `METER MAX`). Drawn on the player
  side of the HUD above GUARD: a 300×16 px bar with cost ticks at 20 / 30 and the newly gained or
  spent segment flashing vermilion / paper.
- **Three signature skills** (`Q` / `E` / `R`, keyboard or click/tap; always-visible DOM skill bar
  under the canvas with cooldown sweep, SP cost, READY / `2.4s` / `NEED n SP` states, plus a sandbox
  `SP FILL` button):
  - **`Q` — BLITZ DASH** (20 SP, 2.5 s): closes 20 px in a 0.10 s dash with 4 ghost afterimages and
    a flat ink trail, then a 3-hit flurry (6 / 6 / 12 dmg) with micro-hitstops **32 → 36 → 62 ms**.
    Lead jab → rear cross → double-fist push; the extended pose is held at each hit frame.
  - **`E` — BREAKER UPPER** (30 SP, 4.5 s): drops low (0.054 s) then explodes up in a rising lead-hand
    uppercut that lands on the dummy's upper face. On a target with guard it triggers **GUARD BREAK**
    (+58 ms freeze, bone starburst ring, shards, counter window 1.15 s) and launches the dummy to
    ≈ 188 px; at the apex the game drops into a 70 ms freeze + 260 ms slow-mo (0.22) with an
    `U · AIR SPIKE` prompt so the Slam juggle is readable.
  - **`R` — CRIMSON BURST** (100 SP = full meter, 8.0 s): **super-freeze cut-in** (280 ms: ink field,
    vermilion diagonal speed lines, slanted `CRIMSON BURST` slab, `R BURST` plate) → double-fist cross
    (84 dmg, 185 ms hitstop, 560 ms slow-mo, 2 extra shockwave rings) → dummy rockets into the wall
    (WALL SPLAT) → **KO burst** on the wall impact.
- **Cancel / buffer routes**: `J → J → Q` (Blitz cancels Jab), `Q → E`, `E → U` (air spike),
  `PARRY → R`. Buffered skills re-check SP and cooldown when they fire; a locked input shakes the
  gauge, shows `NOT ENOUGH SP` / `ON COOLDOWN`, and the DOM plate outlines in vermilion.
- **Every skill respects the A/B switches**: with `HIT-FEEL OFF` Blitz has no hitstop / sparks /
  afterimages / SFX, and Crimson Burst has no freeze and **no cut-in** (the super-freeze is the gate),
  so the same move reads completely flat. Presets scale the skill weights like any other weight
  (arcade / heavy-melee / crisp-parry blitz hitstop: 34 / 49.3 / 24.5 ms).
- **`LAST HIT` readout** names the skill and the SP spent, e.g.
  `SP −30 · GUARD BREAK · BREAKER UPPER — 26 DMG · HITSTOP 168 ms · …`.
- **Poses**: three new 2-bone IK pose branches (`blitz`, `upper`, `burst`) in `computeFighterPose`;
  every hit-frame pose measured with `previewPose()` stays inside the 90-unit reach cap (max arm
  length 88.3, `clamped` false on all 14 sampled frames).
- **Bug fix — the dummy's launch height is drawn.** v1.1 simulated `dummy.h` (launch / juggle physics)
  but `drawDummy()` never translated the sprite, so an airborne dummy stayed glued to the floor while
  the jump-SLAM struck the empty air above it. v1.2.0 offsets the post + body + flag + piston group by
  `-d.h` (base plate, shadow squash and the stun orbit follow). BREAKER, BREAKER UPPER and the air SLAM
  now visibly lift and chase the dummy.
- `drawFighter()` was split into `drawFighterShape(state)` so afterimages are drawn by the same code.
- Debug hook additions: `skills()`, `setMeter(n)`, `fillMeter()`, `setCd(type, s)`, `trySkill(type)`,
  `previewPose(type, t, { standoff })` (understands the Blitz dash), `previewCutIn(k)`.

### Module — `hitfeel.js` v1.2.0

- `VERSION = '1.2.0'`. New exports: `WEIGHTS`, `SFX_EVENTS`.
- **Skill weights** in `BASE_WEIGHTS`: `blitz`, `upper`, `burst` (full hit-feel tables, so presets,
  `triggerHit`, `overrides` work unchanged). Their `sfx.event` dispatches to a dedicated voice.
- **`superFreeze({ ms, kind, slowmo, slowmoScale, invert, screenFlash, zoomPunch, x, y })`** — a
  named hitstop you draw yourself; while it lasts `superFreezeActive` is true, `superFreezeKind` is
  your label and `superFreezeK` runs 0 → 1 in real time. Respects the `hitstop` layer. It clears any
  invert frame still running (e.g. a Parry invert), so a cut-in always draws in your palette.
- **`afterimage({ life, alpha, draw })` + `drawAfterimages(ctx)`** — fading ghost trail with your own
  draw callback, updated in real time (keeps clearing through hitstop). Respects the `flash` layer.
- **`meterFull({ pitch, screenFlash })`** — clean chime + crisp flash for a full meter. Respects
  `sfx` / `flash`.
- **`playEvent(name, pitch)`** and five synthesised events: `blitz`, `upper`, `burst`, `burstCharge`,
  `meterFull` (same primitive layers + a new two-note sine `_chime`).
- **Sound bus re-levelled for stacked skill hits**: master 0.85 → **0.78**, compressor threshold
  −4 → **−6 dBFS** (knee 8, 4:1, 1 ms / 0.1 s), and a **soft-clip safety limiter** (`WaveShaper`:
  identity to 0.82, tanh shoulder to a 0.87 ceiling) after the compressor. `SoundKit._buildBus(ctx, dest)`
  is now a public-ish builder so offline measurement renders the shipped bus.
- Offline measurement (Chromium `OfflineAudioContext`, 47 compressed renders incl. 9 weights × 3
  presets, 5 whooshes, 2 events, the v1.1 chain, the v1.1 KO stack, the `J→J→Q→E→U→R` skill chain ×3
  and the CRIMSON BURST finisher ×6): **0 clipped samples, worst peak −1.26 dBFS**.
- Note: the v1.1 analyzer script still rendered with the v1.0 compressor constants; v1.2.0 calls the
  shipped bus builder, so the v1.1 numbers in the previous entry were measured on a quieter bus.

### Docs

- README: skills / meter section, new API entries, updated sound bus, v1.2.0 notes.
- `package.json` → 1.2.0.

## 1.1.0 — 2026-12-26

### Demo — fighter rig (Impact Lab)

- **Arms are solved, not stretched.** `drawFighter()` used to draw one line from shoulder to glove
  with the target point allowed up to 248 units from the shoulder — fine for the jab, but it turned
  SLAM into a rubber limb. v1.1.0 adds `ikArm()` (two-bone IK: upper arm 46 + forearm 48 pose units,
  reach capped at 90) and `finishPose()` which solves both arms for every pose. Elbows now always
  exist, the glove can never fly past the arm, and the same solver drives the idle, hurt, parry,
  jab, breaker and slam poses.
- **SLAM rebuilt as a jump-slam.**
  - Wind-up: crouch, arms rise overhead, body lifts off the floor.
  - Contact: the leap height is *solved* from the dummy's height (`slamContact()`) so the hammer
    fist meets the top-front of the dummy's face at ~96 % arm reach — a grounded dummy gets a small
    hop (≈ 29 px), an airborne dummy (Breaker launch, up to 156 px) gets chased up by ≈ 160 pose
    units and spiked down.
  - Follow-through: body drops back over 0.14 s, lands in a lunge, rear arm swings back as a
    counterweight, then recovers to rest.
  - The hit point is now the real glove position (`pose.fistWX / fistWY`) instead of a hard-coded
    offset, so the starburst, sparks and embers sit exactly on the fist.
- **Small lunge steps** for JAB (10) and BREAKER (14) so the proportional arm can reach the dummy
  face without clamping. The lunge is drawn via `pose.step` (translated in the fighter transform)
  and the ground shadow follows it.
- `spawnSmear()` was re-derived from pose-space to world coordinates (×1.15 fighter scale);
  breaker/slam smears are unchanged in shape.
- Debug hook: `window.ImpactLab.previewPose(type, t, { dummyH })` freezes any attack frame for QA.

### Module — SFX gain staging (`hitfeel.js`)

- Bus compressor retuned: threshold −14 → **−4 dBFS**, knee 18 → **8 dB**, ratio 6:1 → **4:1**,
  attack 2 → **1 ms**, release 0.14 → **0.1 s**. v1.0.0's compressor added ~+2.7 dB makeup and
  let single slam (+0.60 dBFS) and ko (+0.88 dBFS) hits clip. The new curve only catches overlaps.
- All six weight `sfx` tables re-levelled against offline measurements (Chromium
  `OfflineAudioContext` render of the exact graph):
  - Peak ladder is now monotonic — light −7.7 < hurt −5.9 < heavy −4.8 < parry −2.8 < slam −2.5 <
    ko −1.9 dBFS (arcade).
  - parry gained a real low/mid body (thump 230→120 Hz g 0.38, body 900 Hz g 0.33, ring 1000 Hz
    instead of 1680 Hz, crack 3400 Hz instead of 5400 Hz): energy share above 2 kHz 97 % → 39 %,
    centroid 3.4 kHz → 2.07 kHz, peak −3.71 → −2.82 dBFS.
  - slam sub layer 58→24 Hz @ 0.75 became 76→34 Hz @ 0.175 (thump 124→42 Hz @ 0.40): sub share
    88 % → 58 %, centroid 50 → 91 Hz. ko sub 82→22 Hz @ 0.85 became 88→30 Hz @ 0.25: 83 % → 62 %,
    centroid 79 → 141 Hz.
  - Stacked KO (counter Breaker → Slam → KO in 0.43 s) peak +1.03 dBFS (10 clipped samples) →
    **−1.42 dBFS (0 clipped)**. J→J→K→U chain −0.37 → −2.55 dBFS.
- No clipped samples in any of the 25 compressed test renders (v1.0.0: 35 samples in 22 renders).
- Measurements and method: `work/impact-lab/audio-mix-report-v1.1.md` (outside the repo).

### Docs

- README: sound bus numbers, honest limits and a v1.1.0 section updated.
- `package.json` → 1.1.0, `files` includes this changelog.

## 1.0.0 — 2026-12-25

- First release: `hitfeel.js` (hitstop, directional spring shake + zoom punch, flash / sparks /
  debris / starburst, squash & stretch, procedural Web Audio SFX) and the Impact Lab demo
  (6 weights × 3 presets, A/B per-layer switches, J/K/U/L controls, mobile touch bar).
