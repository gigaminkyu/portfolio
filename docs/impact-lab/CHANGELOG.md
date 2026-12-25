# Changelog

All notable changes to the Hit-Feel Juice Kit (`hitfeel.js`) and the Impact Lab demo.
Versions follow semver on the module; the demo ships in the same folder.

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
