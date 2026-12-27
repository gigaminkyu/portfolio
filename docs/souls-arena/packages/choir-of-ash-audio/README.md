# CHOIR OF ASH — zero-file adaptive Web Audio engine (v1.0.0, MIT)

A complete **zero-asset** boss-fight score and sound system for browser games: no sample files, no IR files, no dependencies.

## What you get

- **Measured soft-clip bus** — `amb 0.50 · music 0.55 · sfx 0.80 · ui 0.50 → master 0.75 → DynamicsCompressor(-6 dBFS, knee 8, 4:1, 1 ms / 100 ms) → WaveShaper (identity to 0.82, tanh ceiling 0.87 = −1.21 dBFS) → out`. Offline renders measure **0 clipped samples** and a worst peak of **−2.99 dBFS** across 24 renders (see the game's `reports/evidence-2026-12-28/souls-arena-v3-audio.json`).
- **Vertical-layer procedural score** — drone (D1/D2 saw → LP 240), pulse (55 Hz 8ths), war drum (`1 0 1 1 0 1 0 1` 8th pattern, 62→38 Hz + noise), arpeggio (`[0,3,5,7]` motif from D3, 16ths), formant choir (saw D3–F3–A3 ±4 cent → band-pass formants 600 / 1040 / 2250 Hz, Q 7), heart layer (48 Hz, low HP), bell. One 16th-note scheduler (`25 ms` tick, `0.12 s` look-ahead). **72 BPM in phase 1 → 84 BPM in phase 2.** Layers loop in sync and only their gains fade.
- **State mix table** `MUSIC_MIX`: `title · intro · p1 · p2 · last_stand · low_hp · ending_a · ending_b · defeat`.
- **Procedural convolution reverb** — stereo noise IR (1.9 s, τ 0.45 s, early reflections 12–40 ms, one-pole LP ~5 kHz). Sends: amb 0.18, sfx 0.22, music 0.12, riposte 0.30, parry 0.35.
- **HRTF spatialisation** — `PannerNode(panningModel:'HRTF', distanceModel:'inverse', refDistance 2, rolloffFactor 1.4, maxDistance 40)` with listener sync (`setListener`), for fire cracks, shatters, roars and chimney eruptions.
- **Material impacts** — `hitMaterial('armor'|'stone'|'wood'|'iron'|'hurt', { heavy, pitch, comboStep })` 3-layer recipe (contact / body / follow-through), ±4 % pitch jitter, +1 semitone per combo step (max 12), ring partials capped at 250 ms.
- **4 distinct telegraphs** — `telegraph('sweep'|'slam'|'charge'|'whirl')`.
- **Ready-made one-shots** — swing, thrust, sunder, riposte, cinder, lance, chain, parry, roll, leap, plunge, vault, shatter, woodBreak, fireIgnite, burnTick, roar, slam, estus, stagger, victory, defeat, uiClick, choirStab, bell.
- **Offline test harness** — `renderState(state, seconds, sfxCalls)` renders on an `OfflineAudioContext` and returns peak / RMS / crest / clipped counts. `measureBuffer(buf)` works on any AudioBuffer.

## Quick start

```js
import { ChoirOfAsh } from './choir-of-ash-audio.js';

const audio = new ChoirOfAsh();
button.addEventListener('click', async () => {         // must be a user gesture
  audio.init();                                        // builds graph + starts scheduler
  audio.setMusicState('p1');
  audio.hitMaterial('armor', { heavy: true });
});

// every frame
camera.getWorldDirection(fwd);
audio.setListener(camera.position, fwd, up);

// offline measurement (no user gesture needed)
const m = await renderState('p2', 8, ['armor', 'parry', 'riposte']);
console.log(m.peakDb, m.clipped);                      // e.g. -3.1, 0
```

## API surface

`init()`, `initOffline(ctx)`, `setMusicState(name)`, `setVolume(0..1.5)`, `setMuted(bool)`, `start()`, `stop()`, `duck(amount, hold)`,
`tickAmbience(dt, fires)`, `createPanner(x,y,z)`, `movePanner(p,x,y,z)`, `setListener(pos, forward, up)`, `spatialSound(kind,x,y,z,opts)`,
`hitMaterial(kind, opts)`, `telegraph(kind)`, `playBell(freq, gain)`, `scheduleOffline(seconds)`, `renderState(state, seconds, sfxCalls)`,
`measureBuffer(buf)`, `makeClipCurve()`, `makeImpulse(ctx, seconds, tau, lp)`.

Constants: `BUS_BASE`, `MASTER_BASE`, `REVERB_SEND`, `CLIP_KNEE`, `CLIP_CEIL`, `MUSIC_MIX`.

## Notes / limits

- Browsers require a user gesture before an AudioContext can start; call `init()` from a click/keydown.
- Headphone/speaker quality is a listening judgement — automated checks only prove levels and headroom.
- Tested in headless Chromium (OfflineAudioContext + live graph). Safari/Firefox were not measured.

## License

MIT — see `LICENSE`. Part of the PennyForge / *The Pillar Warden* zero-asset game kit.
