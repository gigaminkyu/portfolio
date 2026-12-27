# PILLAR OCCLUSION + X-RAY — third-person sight-line occlusion kit (v1.0.0, MIT)

For gothic 3D action games built on Three.js (peer dependency: `three >= r150`, no assets).

## What you get

1. **Raycast fade (0.24)** — `sightHitsCylinder()` and `sightHitsBox()` test the camera→target sight line (feet / chest / head) against upright cylinders and oriented boxes. `OcclusionFader` damps each occluder toward `CAM_FADE_OPACITY = 0.24`, adds a cool ghost self-glow (`GHOST_EMISSIVE`) and cleanly restores the original opaque material when the line clears. Per-occluder material sets, so one ghosted pillar never touches the others.
2. **Double-layer amber X-ray silhouette** — `createXraySilhouette(sourceObject3D)` clones a rig's meshes into a fill layer (`depthTest: false`, BackSide, opacity 0.30, renderOrder 18) and a rim layer (FrontSide, opacity 0.92, renderOrder 19), both additive, and toggles with `set(visible, k)`.
3. **`FireChimneyField`** — broken pillar bases become cyclical fire chimneys: **9.0 s cycle → 1.0 s warn → 0.6 s erupt** (radius 1.4, 12 damage, dodgeable by roll i-frames). Callbacks `onWarn / onTick / onErupt / onEnd` let the host own visuals and damage; `force(index)` jumps to the warn phase for capture/tests.
4. **`makeFlutedGeometry(rTop, rBot, h, flutes, segments, depth)`** — fluted gothic column shaft geometry.

## Quick start

```js
import * as THREE from 'three';
import { OcclusionFader, CAM_FADE_OPACITY, createXraySilhouette, FireChimneyField } from './pillar-occlusion-xray.js';

const fader = new OcclusionFader();
const occluders = pillars.map((p, i) => ({ id: i, x: p.x, z: p.z, r: 0.88, h: 6.4, mats: p.mats, fadeOp: 1, occluded: false, intact: p.intact }));
const boxes = wallSegments.map((seg) => ({ mesh: seg, baseMat: seg.material, fadeMat: null, hx: 2.7, hz: 0.6, h: 6, yaw: seg.rotation.y, cx: seg.position.x, cz: seg.position.z, fadeOp: 1, occluded: false }));

// each frame after the camera is placed
const res = fader.update(camera.position,
  [{ x: px, y: py + 0.3, z: pz }, { x: px, y: py + 1.0, z: pz }, { x: px, y: py + 1.5, z: pz }],
  occluders, boxes, { x: bx, z: bz, r: 1.25, h: 5.2 }, dt);

// x-ray echo of the player while any occluder blocks the line
const echo = createXraySilhouette(playerRig.root);
scene.add(echo.group);
echo.set(res.occluded, 1);
```

## API surface

- `sightHitsCylinder(ax,ay,az,bx,by,bz,cx,cz,r,h)` → `t` (0..1 from camera) or `-1`
- `sightHitsBox(ax,ay,az,bx,by,bz,box)` → `t` or `-1`
- `applyFade(materialArray, opacity)`
- `class OcclusionFader { update(camPos, targets, occluders, boxes, bossCyl, dt) → { pillars, walls, boss, occluded } }`
- `createXraySilhouette(source, { fillColor, rimColor }) → { fill, rim, fillMat, rimMat, group, total, set(visible, k) }`
- `class FireChimneyField { add(index,x,z), remove(index), clear(), force(index), update(dt, { onWarn, onTick, onErupt, onEnd }) }`
- Constants: `CAM_FADE_OPACITY`, `PILLAR_OCC_RADIUS`, `PILLAR_OCC_HEIGHT`, `GHOST_EMISSIVE`, `XRAY_FILL`, `XRAY_RIM`

## License

MIT — see `LICENSE`. Part of the PennyForge / *The Pillar Warden* zero-asset game kit.
