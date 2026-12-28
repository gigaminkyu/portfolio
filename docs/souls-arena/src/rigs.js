// v4.0 — GLB character rigs (CC0 PBR models) driven by the v3.1 procedural spring skeleton.
//
// The gameplay pose code in game.js still feeds the same joint spring chain (body → spine → chest → arms → legs).
// In v4 the joint groups carry no geometry of their own: the CC0 GLB knight is mounted inside `modelPivot`
// (a child of `inner`, i.e. inside `body`), so the hip spring (lean / twist / roll / bob / tumble) moves the whole
// model, while the spine / chest springs are folded back onto the model via `modelPivot` (see game.js `_posePlayer`
// / `_poseBoss`). The sword trail anchor (`sword`) sits on the GLB's real blade line (hilt → tip measured from the
// mesh), so the golden ribbon, the blade glow and the slashes follow the model's own weapon.
import * as THREE from '../vendor/three.module.min.js';

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);

// ================================================================== verlet cape
/** World-space verlet cloth panel pinned along the shoulders. cols × rows grid.
 *  v4: kept for API + telemetry (`capeNodes`, `capeTip`) and residual spring simulation; the GLB knights
 *  wear their own sculpted capes, so the cloth mesh stays hidden unless a rig opts back in.
 *  v4.2 (fact-check): cloth no longer clips through the knight — every node is pushed out of the torso capsule
 *  and the two leg capsules (rig `inner` space, so they tumble with a roll), kept behind the back plane inside
 *  the shoulder width (rig `capeFrame` space), and held above the real floor height (basin aware). */
export class VerletCape {
  constructor(scene, tex, { cols = 6, rows = 8, topWidth = 0.56, segLen = 0.16 } = {}) {
    this.cols = cols; this.rows = rows; this.segLen = segLen; this.topWidth = topWidth;
    this.count = cols * rows;
    this.pos = new Float32Array(this.count * 3);
    this.prev = new Float32Array(this.count * 3);
    // v4.2 colliders in rig `inner` space: torso capsule + two leg capsules (segment A → B, radius r)
    this.capsules = [
      { ax: 0.0, ay: 1.52, az: 0.0, bx: 0.0, by: 0.92, bz: 0.0, r: 0.30, name: 'torso' },
      { ax: -0.16, ay: 0.88, az: 0.0, bx: -0.17, by: 0.06, bz: 0.0, r: 0.155, name: 'legL' },
      { ax: 0.16, ay: 0.88, az: 0.0, bx: 0.17, by: 0.06, bz: 0.0, r: 0.155, name: 'legR' },
    ];
    this._capsWorld = this.capsules.map(() => ({ ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, r: 0, name: '' }));
    this._frameInv = new THREE.Matrix4();
    this._innerM = new THREE.Matrix4();
    this.stats = { floorHits: 0, capsuleHits: 0, angleClamps: 0, minFloorGap: 1, minCapsuleGap: 1, maxLocalZRaw: -1, maxLocalZAfter: -1, rearZMaxAfter: -1 };
    this.totals = { floor: 0, capsule: 0, angle: 0, frames: 0, maxFloorPenRaw: 0, maxCapsulePenRaw: 0, maxRearZRaw: -1 };
    this.collide = true;
    this.anchorLocal = [];
    for (let c = 0; c < cols; c++) {
      const u = cols > 1 ? c / (cols - 1) : 0.5;
      this.anchorLocal.push({ x: (u - 0.5) * topWidth, y: 1.47, z: -0.155 });
    }
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(this.count * 3);
    const uvs = new Float32Array(this.count * 2);
    const idx = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      uvs[i * 2] = c / (cols - 1); uvs[i * 2 + 1] = r / (rows - 1);
    }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    this.geometry = geo;
    this.material = new THREE.MeshStandardMaterial({ map: tex.cape, side: THREE.DoubleSide, emissive: 0x0a0506, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.3 });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    this.mesh.visible = false;            // v4: GLB knight carries its own cape mesh
    scene.add(this.mesh);
    this.inited = false;
    this._tmp = new THREE.Vector3();
    this._anchors = [];
  }

  reset() { this.inited = false; }

  resetStats() { this.totals = { floor: 0, capsule: 0, angle: 0, frames: 0, maxFloorPenRaw: 0, maxCapsulePenRaw: 0, maxRearZRaw: -1 }; }

  update(rig, dt, time, opts = {}) {
    const floorY = opts.floorY ?? 0;
    rig.root.updateMatrixWorld(true);
    const m = (rig.capeFrame || rig.root).matrixWorld;
    const pos = this.pos, prev = this.prev;
    const anchors = this._anchors;
    for (let c = 0; c < this.cols; c++) {
      const a = this.anchorLocal[c];
      const v = this._tmp.set(a.x, a.y, a.z).applyMatrix4(m);
      anchors[c] = { x: v.x, y: v.y, z: v.z };
    }
    if (!this.inited) {
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
        const i = (r * this.cols + c) * 3; const an = anchors[c];
        const px = an.x + this.anchorLocal[c].x * r * 0.42;
        const py = Math.max(0.06, an.y - r * this.segLen);
        const pz = an.z - r * 0.03;
        pos[i] = px; pos[i + 1] = py; pos[i + 2] = pz;
        prev[i] = px; prev[i + 1] = py; prev[i + 2] = pz;
      }
      this.inited = true;
    }
    const h = Math.min(Math.max(dt, 0.0001), 0.033);
    const damp = 0.962;
    const wx = Math.sin(time * 1.3) * 1.5 + Math.sin(time * 2.9 + 1.1) * 0.85 + Math.sin(time * 5.1 + 0.4) * 0.3;
    const wz = Math.cos(time * 1.1 + 0.6) * 1.0;
    const grav = -7.0;
    for (let r = 1; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = (r * this.cols + c) * 3;
        const vx = (pos[i] - prev[i]) * damp, vy = (pos[i + 1] - prev[i + 1]) * damp, vz = (pos[i + 2] - prev[i + 2]) * damp;
        prev[i] = pos[i]; prev[i + 1] = pos[i + 1]; prev[i + 2] = pos[i + 2];
        const gust = 0.55 + 0.45 * Math.sin(time * 0.9 + r * 0.55 + c * 0.4);
        pos[i] += vx + wx * gust * h * h;
        pos[i + 1] += vy + grav * h * h;
        pos[i + 2] += vz + wz * gust * h * h;
      }
    }
    for (let c = 0; c < this.cols; c++) {
      const i = c * 3; pos[i] = anchors[c].x; pos[i + 1] = anchors[c].y; pos[i + 2] = anchors[c].z;
    }
    for (let iter = 0; iter < 3; iter++) {
      for (let c = 0; c < this.cols; c++) {
        for (let r = 1; r < this.rows; r++) {
          const i = (r * this.cols + c) * 3, j = ((r - 1) * this.cols + c) * 3;
          const dx = pos[i] - pos[j], dy = pos[i + 1] - pos[j + 1], dz = pos[i + 2] - pos[j + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - this.segLen) / d;
          pos[i] -= dx * diff; pos[i + 1] -= dy * diff; pos[i + 2] -= dz * diff;
        }
      }
      for (let r = 1; r < this.rows; r++) {
        const restW = (this.topWidth + r * 0.026) / (this.cols - 1);
        for (let c = 0; c < this.cols - 1; c++) {
          const i = (r * this.cols + c) * 3, j = i + 3;
          const dx = pos[j] - pos[i], dy = pos[j + 1] - pos[i + 1], dz = pos[j + 2] - pos[i + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = ((d - restW) / d) * 0.36;
          pos[i] += dx * diff; pos[i + 1] += dy * diff; pos[i + 2] += dz * diff;
          pos[j] -= dx * diff; pos[j + 1] -= dy * diff; pos[j + 2] -= dz * diff;
        }
      }
      for (let i = 0; i < this.count; i++) {
        const k = i * 3;
        if (pos[k + 1] < floorY + 0.06) pos[k + 1] = floorY + 0.06;
      }
    }
    // ---- v4.2 cloth colliders: called once per frame after the distance constraints (the next frame's
    //      integration starts from the corrected positions, so the cloth never stays inside the body / floor)
    if (this.collide && rig.inner && rig.capeFrame) this._collide(rig, floorY);
    const arr = this.geometry.attributes.position.array;
    arr.set(pos);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  /** v4.2: capsule + back-plane + real-floor constraints for every cloth node. Returns per-frame hit counts. */
  _collide(rig, floorY) {
    const pos = this.pos, n = this.count;
    const floorLim = floorY + 0.06;
    const im = rig.inner.matrixWorld;
    // world-space capsule endpoints (rig `inner` follows the body through rolls / leans)
    for (let ci = 0; ci < this.capsules.length; ci++) {
      const c = this.capsules[ci], w = this._capsWorld[ci];
      w.ax = im.elements[0] * c.ax + im.elements[4] * c.ay + im.elements[8] * c.az + im.elements[12];
      w.ay = im.elements[1] * c.ax + im.elements[5] * c.ay + im.elements[9] * c.az + im.elements[13];
      w.az = im.elements[2] * c.ax + im.elements[6] * c.ay + im.elements[10] * c.az + im.elements[14];
      w.bx = im.elements[0] * c.bx + im.elements[4] * c.by + im.elements[8] * c.bz + im.elements[12];
      w.by = im.elements[1] * c.bx + im.elements[5] * c.by + im.elements[9] * c.bz + im.elements[13];
      w.bz = im.elements[2] * c.bx + im.elements[6] * c.by + im.elements[10] * c.bz + im.elements[14];
      w.r = c.r; w.name = c.name;
    }
    // back-plane clamp lives in the cape frame (spineInner: local -Z is the knight's back, rotates with the torso)
    const fm = rig.capeFrame.matrixWorld;
    this._frameInv.copy(fm).invert();
    const fe = this._frameInv.elements;
    let floorHits = 0, capsuleHits = 0, angleClamps = 0;
    let minFloorGap = 1, minCapsuleGap = 1, maxLocalZ = -1;
    let maxFloorPenRaw = 0, maxCapsulePenRaw = 0, maxRearZRaw = -1;
    for (let i = 1; i < n; i++) {        // row 0 stays pinned on the shoulders
      const k = i * 3;
      let x = pos[k], y = pos[k + 1], z = pos[k + 2];
      // -- floor (real floor height: basin slope / pit floor included)
      if (y < floorLim) { maxFloorPenRaw = Math.max(maxFloorPenRaw, floorLim - y); y = floorLim; floorHits++; }
      // -- torso + leg capsules
      for (let ci = 0; ci < this._capsWorld.length; ci++) {
        const c = this._capsWorld[ci];
        const dx = c.bx - c.ax, dy = c.by - c.ay, dz = c.bz - c.az;
        const l2 = dx * dx + dy * dy + dz * dz || 1e-6;
        let t = ((x - c.ax) * dx + (y - c.ay) * dy + (z - c.az) * dz) / l2;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        const qx = c.ax + dx * t, qy = c.ay + dy * t, qz = c.az + dz * t;
        let ex = x - qx, ey = y - qy, ez = z - qz;
        const d = Math.hypot(ex, ey, ez);
        if (d < c.r) {
          maxCapsulePenRaw = Math.max(maxCapsulePenRaw, c.r - d);
          if (d < 1e-5) { ex = 0; ey = 0; ez = -1; }
          const inv = 1 / (d || 1), push = c.r - d;
          x += ex * inv * push; y += ey * inv * push; z += ez * inv * push;
          capsuleHits++;
        }
      }
      // -- behind the back: below the shoulders the cloth may not cross the torso plane or wrap past the sides
      const lx = fe[0] * x + fe[4] * y + fe[8] * z + fe[12];
      const ly = fe[1] * x + fe[5] * y + fe[9] * z + fe[13];
      const lz = fe[2] * x + fe[6] * y + fe[10] * z + fe[14];
      if (lz > maxLocalZ) maxLocalZ = lz;
      if (ly < 1.30) {
        let nx = lx, nz = lz, changed = false;
        if (lz > -0.04) { maxRearZRaw = Math.max(maxRearZRaw, lz + 0.04); nz = -0.04; changed = true; }
        if (lx > 0.50) { nx = 0.50; changed = true; } else if (lx < -0.50) { nx = -0.50; changed = true; }
        if (changed) {
          // rebuild the point from the clamped cape-frame coordinates → world
          x = fm.elements[0] * nx + fm.elements[4] * ly + fm.elements[8] * nz + fm.elements[12];
          y = fm.elements[1] * nx + fm.elements[5] * ly + fm.elements[9] * nz + fm.elements[13];
          z = fm.elements[2] * nx + fm.elements[6] * ly + fm.elements[10] * nz + fm.elements[14];
          angleClamps++;
        }
      }
      if (y < floorLim) { maxFloorPenRaw = Math.max(maxFloorPenRaw, floorLim - y); y = floorLim; floorHits++; }
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
    }
    // post-clamp audit: gaps after the constraints were applied (what the verifier asserts on)
    let localZMaxAfter = -1, minRearAfter = 1;
    for (let i = 1; i < n; i++) {
      const k = i * 3;
      minFloorGap = Math.min(minFloorGap, pos[k + 1] - floorY);
      const aly = fe[1] * pos[k] + fe[5] * pos[k + 1] + fe[9] * pos[k + 2] + fe[13];
      const alz = fe[2] * pos[k] + fe[6] * pos[k + 1] + fe[10] * pos[k + 2] + fe[14];
      if (alz > localZMaxAfter) localZMaxAfter = alz;
      if (aly < 1.30 && alz > minRearAfter) minRearAfter = alz;   // must stay ≤ -0.04
      for (let ci = 0; ci < this._capsWorld.length; ci++) {
        const c = this._capsWorld[ci];
        const dx = c.bx - c.ax, dy = c.by - c.ay, dz = c.bz - c.az;
        const l2 = dx * dx + dy * dy + dz * dz || 1e-6;
        let t = ((pos[k] - c.ax) * dx + (pos[k + 1] - c.ay) * dy + (pos[k + 2] - c.az) * dz) / l2;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        const g = Math.hypot(pos[k] - (c.ax + dx * t), pos[k + 1] - (c.ay + dy * t), pos[k + 2] - (c.az + dz * t)) - c.r;
        if (g < minCapsuleGap) minCapsuleGap = g;
      }
    }
    this.stats = { floorHits, capsuleHits, angleClamps, minFloorGap: +minFloorGap.toFixed(4), minCapsuleGap: +minCapsuleGap.toFixed(4),
      maxLocalZRaw: +maxLocalZ.toFixed(3), maxLocalZAfter: +localZMaxAfter.toFixed(3), rearZMaxAfter: +minRearAfter.toFixed(3) };
    this.totals.floor += floorHits; this.totals.capsule += capsuleHits; this.totals.angle += angleClamps; this.totals.frames++;
    this.totals.maxFloorPenRaw = Math.max(this.totals.maxFloorPenRaw, maxFloorPenRaw);
    this.totals.maxCapsulePenRaw = Math.max(this.totals.maxCapsulePenRaw, maxCapsulePenRaw);
    this.totals.maxRearZRaw = Math.max(this.totals.maxRearZRaw, maxRearZRaw);
    return this.stats;
  }
}

// ================================================================== helpers
function grp(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (parent) parent.add(g);
  return g;
}

function glowSprite(tex, color, opacity = 0) {
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
}

/** Blade anchor: an empty placed on the model's real hilt→tip line, local -Y running down the blade. */
function makeSwordAnchor(parent, hilt, tip) {
  const g = new THREE.Group();
  g.position.set(hilt[0], hilt[1], hilt[2]);
  _v.set(tip[0] - hilt[0], tip[1] - hilt[1], tip[2] - hilt[2]);
  const len = _v.length();
  _v.normalize();
  _q.setFromUnitVectors(DOWN, _v);
  g.quaternion.copy(_q);
  g.scale.set(1, len / 1.25, 1);        // trail samples live at y = -0.2 .. -1.25
  parent.add(g);
  return { g, length: len };
}

/** Collect the GLB's mesh materials and remember their base emissive so hit flashes can tint the whole knight. */
function pickMainMesh(root) {
  let big = null;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    if (!big || o.geometry.attributes.position.count > big.geometry.attributes.position.count) big = o;
  });
  return big;
}

function collectMaterials(root, envIntensity = 1.15) {
  const mats = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) {
      if (!m || m.userData._v4) continue;
      m.userData._v4 = true;
      if (m.isMeshStandardMaterial) {
        m.envMapIntensity = envIntensity;
        m.userData.baseEmissive = m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0);
        m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 1;
      }
      mats.push(m);
    }
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return mats;
}

function makeFlash(rig, mats) {
  const col = new THREE.Color(0xffd9a6);
  rig.materials = mats;
  rig.flashK = 0;
  rig.setFlash = (k, colorHex = 0xffd9a6) => {
    rig.flashK = Math.max(0, k);
    col.setHex(colorHex);
    for (const m of mats) {
      if (!m.isMeshStandardMaterial || !m.emissive) continue;
      m.emissive.copy(m.userData.baseEmissive || m.emissive);
      // v4 hit-confirmation flash: a brief warm self-illumination (linear HDR — 0.1 is already a strong flash on dark steel)
      // (scene-linear HDR: +0.04 on dark steel is already a strong warm flash)
      if (rig.flashK > 0.001) m.emissive.lerp(col, Math.min(0.2, rig.flashK * 0.045));
      m.emissiveIntensity = (m.userData.baseEmissiveIntensity ?? 1) + rig.flashK * 0.02;
    }
  };
}

// ================================================================== v4.2 — translucent warm sheen (back-lit rim / SSS feel)
// A cheap "subsurface" read for the CC0 knights: a Fresnel rim whose strength rises where a warm light
// (brazier bowl, ember floor fire, the Warden's core) sits BEHIND the surface — light bleeding around armour
// edges, the cape hem and the pauldrons. Patched into MeshStandardMaterial with onBeforeCompile; no new pass.
const SHEEN_VERT_PARS = 'varying vec3 vSheenWPos;';
const SHEEN_VERT_BODY = 'vSheenWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;';
const SHEEN_FRAG_PARS = `
varying vec3 vSheenWPos;
uniform float uSheenK;
uniform float uSheenPower;
uniform vec3 uSheenColor;
uniform vec3 uSheenLight;
`;
const SHEEN_FRAG_BODY = `
  {
    vec3 sn = normalize(normal);
    vec3 sv = normalize(vViewPosition);
    float fres = pow(1.0 - clamp(dot(sn, sv), 0.0, 1.0), uSheenPower);
    vec3 lv = normalize((viewMatrix * vec4(uSheenLight, 1.0)).xyz + vViewPosition);
    float back = clamp(dot(-sn, lv) * 0.5 + 0.55, 0.0, 1.0);
    float trans = pow(back, 1.7);
    totalEmissiveRadiance += uSheenColor * (uSheenK * fres * (0.22 + 0.78 * trans));
  }
`;
/** Patch every StandardMaterial on a GLB knight with the warm back-lit sheen. Returns the compiled uniform list. */
export function applyWarmSheen(mats, { power = 2.6, color = 0xffa860 } = {}) {
  const list = [];
  for (const m of mats) {
    if (!m || !m.isMeshStandardMaterial) continue;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSheenK = { value: 0.0 };
      shader.uniforms.uSheenPower = { value: power };
      shader.uniforms.uSheenColor = { value: new THREE.Color(color) };
      shader.uniforms.uSheenLight = { value: new THREE.Vector3(0, 1.8, 0) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + SHEEN_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SHEEN_VERT_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + SHEEN_FRAG_PARS)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SHEEN_FRAG_BODY);
      m.userData.sheenUniforms = shader.uniforms;
      m.userData.sheenCompiled = true;
      if (!list.includes(shader.uniforms)) list.push(shader.uniforms);
    };
    m.customProgramCacheKey = () => 'v42-sheen';
    m.needsUpdate = true;
    m.userData.sheen = true;
  }
  return list;
}

// ================================================================== v4.2 — floor-clearance samples
/** Decimated model-space vertices (lowest + outermost + regular stride) used by Game._floorClampRig to keep
 *  the static GLB silhouette (robe hem, cape, boots, sword tip) from sinking through the flagstones while
 *  kneeling, buckling or tumbling. ~900 points per rig → one dot product per point per frame. */
function buildFloorSamples(rig, model) {
  const mesh = pickMainMesh(model);
  const pos = mesh && mesh.geometry && mesh.geometry.attributes ? mesh.geometry.attributes.position : null;
  if (!pos) { rig.floorSamples = null; return; }
  const n = pos.count;
  const stride = Math.max(1, Math.floor(n / 720));
  const out = [];
  for (let i = 0; i < n; i += stride) out.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  // always include the 48 lowest vertices and the extremes on ±x / ±z so the true silhouette edge is sampled
  const idx = Array.from({ length: n }, (_, i) => i);
  idx.sort((a, b) => pos.getY(a) - pos.getY(b));
  for (let i = 0; i < Math.min(48, n); i++) out.push(pos.getX(idx[i]), pos.getY(idx[i]), pos.getZ(idx[i]));
  const ext = [
    [0, 1], [1, -1], [2, 1], [2, -1],
  ];
  for (const [axis, sign] of ext) {
    let best = 0, bv = -1e9;
    for (let i = 0; i < n; i++) {
      const v = (axis === 0 ? pos.getX(i) : axis === 1 ? pos.getY(i) : pos.getZ(i)) * sign;
      if (v > bv) { bv = v; best = i; }
    }
    out.push(pos.getX(best), pos.getY(best), pos.getZ(best));
  }
  rig.floorSamples = new Float32Array(out);
}

// ================================================================== PLAYER — THE FALLEN (GLB knight)
export function createPlayerRig(tex, scene) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 0.92, 0);       // waist / weight pivot
  const inner = new THREE.Group(); inner.position.set(0, -0.92, 0);
  root.add(body); body.add(inner);

  // v4: empty joint groups — the pose springs still write into them; `modelPivot` reads the spine/chest values back.
  const spine = grp(inner, 0, 1.04, 0);
  const spineInner = grp(spine, 0, -1.04, 0);
  const chest = grp(spineInner, 0, 1.44, 0);
  const chestInner = grp(chest, 0, -1.44, 0);
  const head = grp(chestInner, 0, 1.60, 0);
  const armR = grp(spineInner, 0.36, 1.44, 0), elbowR = grp(armR, 0, -0.36, 0), handR = grp(elbowR, 0, -0.34, 0);
  const armL = grp(spineInner, -0.36, 1.44, 0), elbowL = grp(armL, 0, -0.36, 0);
  const legL = grp(inner, -0.16, 0.88, 0), legR = grp(inner, 0.16, 0.88, 0);
  const kneeL = grp(legL, 0, -0.4, 0), kneeR = grp(legR, 0, -0.4, 0);

  // v4 model mount: modelPivot (rig space, absorbs the spine/chest springs) → holder (model scale + foot offset) → GLB
  const modelPivot = grp(inner, 0, 0, 0);
  const holder = grp(modelPivot, 0, 0, 0);
  holder.visible = false;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.9),
    new THREE.MeshBasicMaterial({ map: tex.glow, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.026; shadow.renderOrder = 1;

  const cape = new VerletCape(scene, tex, { cols: 6, rows: 8, topWidth: 0.56, segLen: 0.16 });

  // blade glow (additive sprite on the sword anchor) — placed by attachPlayerModel once the blade line is known
  const sword = new THREE.Group();
  const bladeGlow = glowSprite(tex, 0xffd590, 0.3);
  bladeGlow.scale.set(0.44, 1.7, 1); bladeGlow.position.set(0, -0.72, 0);

  // faint rim echo sprite behind the helm (helps the silhouette read against the dark backdrop)
  const rimBack = glowSprite(tex, 0x9fc4ff, 0.0);
  rimBack.scale.set(1.6, 2.0, 1); rimBack.position.set(0, 1.35, -0.35);

  return {
    root, body, inner, spine, spineInner, chest, chestInner, head,
    armL, armR, elbowL, elbowR, handR, legL, legR, kneeL, kneeR,
    modelPivot, holder, model: null, modelMesh: null, attached: false,
    sword, bladeGlow, rimBack,
    visorGlow: glowSprite(tex, 0x9fd0ff, 0.45),
    plumeSegs: [],
    capeFrame: spineInner, cape, capeMesh: cape.mesh, shadow,
    height: 1.98, scale: 1.04,
    flashK: 0, setFlash() {}, materials: [],
    swordLine: null,
    // v4.2: squash & stretch state, warm sheen uniforms, floor-clearance samples, sword anchor telemetry
    baseScale: 0, squash: { k: 0, t: 0, dur: 0.14, count: 0, lastAmt: 0, peak: 0, y: 1, xz: 1 },
    sheenList: [], sheen: { compiled: false, power: 2.6, k: 0, light: [0, 1.8, 0] },
    floorSamples: null, floorClampRaised: 0, floorClampCount: 0, floorPenRaw: 0, floorMinY: 0,
    swordAnchorErr: null,
  };
}

/** Mount the CC0 player knight (armored-skeleton-knight.glb) on a player rig. */
export function attachPlayerModel(rig, gltf) {
  const model = gltf.scene;
  const S = 1.04;
  const footY = 0.95058;                     // model min-y (soles)
  model.position.set(0, footY, 0);           // lift the soles onto rig y = 0
  rig.holder.scale.setScalar(S);
  rig.holder.clear();
  rig.holder.add(model);
  rig.holder.visible = true;
  rig.model = model; rig.attached = true; rig.scale = S; rig.baseScale = S;
  rig.modelMesh = pickMainMesh(model);

  const mats = collectMaterials(model, 1.15);
  makeFlash(rig, mats);
  rig.sheenList = applyWarmSheen(mats, { power: 2.6, color: 0xffa45c });
  buildFloorSamples(rig, model);

  // blade line measured from the mesh (hilt → blade tip, model space) — v4.2: lifted by `footY` so the anchor,
  // the blade glow and the slash ribbon actually sit on the knight's sword (v4.0–v4.1 were 0.95 m too low)
  const hilt = [-0.282, 0.064 + footY, 0.025], tip = [-0.671, -0.771 + footY, 0.562];
  const anchor = makeSwordAnchor(rig.holder, hilt, tip);
  rig.sword = anchor.g; rig.swordLine = { hilt, tip, modelHilt: [-0.282, 0.064, 0.025], modelTip: [-0.671, -0.771, 0.562], footY, length: anchor.length };
  rig.sword.add(rig.bladeGlow);
  // glowing eyes (the model's visor eyes are painted blue) — additive halo sits right on them (model coords)
  rig.visorGlow.position.set(-0.005, 0.80, 0.17);
  rig.visorGlow.scale.set(0.34, 0.26, 1);
  rig.holder.add(rig.visorGlow);
  rig.modelPivot.add(rig.rimBack);
  return rig;
}

// ================================================================== BOSS — THE PILLAR WARDEN (GLB colossus)
export function createBossRig(tex) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 2.15, 0);   // waist pivot
  const inner = new THREE.Group(); inner.position.set(0, -2.15, 0);
  root.add(body); body.add(inner);

  const spine = grp(inner, 0, 2.45, 0);
  const spineInner = grp(spine, 0, -2.45, 0);
  const head = grp(spineInner, 0, 4.82, 0.12);
  const armL = grp(spineInner, -1.95, 4.3, 0), elbowL = grp(armL, 0, -1.16, 0);
  const armR = grp(spineInner, 1.95, 4.3, 0), elbowR = grp(armR, 0, -1.16, 0), handR = grp(elbowR, 0, -1.34, 0);
  const legL = grp(inner, -0.72, 2.0, 0), legR = grp(inner, 0.72, 2.0, 0);
  const kneeL = grp(legL, 0, -1.06, 0), kneeR = grp(legR, 0, -1.06, 0);

  const modelPivot = grp(inner, 0, 0, 0);
  const holder = grp(modelPivot, 0, 0, 0);
  holder.visible = false;

  // --- API-compatible materials (the pose code writes emissive / colours every frame; the dummy Standard
  //     materials soak those writes up, while the GLB's own materials carry the visible hit flash).
  const mats = {
    stone: new THREE.MeshStandardMaterial({ color: 0x5a6580 }), stoneDark: new THREE.MeshStandardMaterial({ color: 0x394154 }),
    stoneLight: new THREE.MeshStandardMaterial({ color: 0x8b98b4 }), gold: new THREE.MeshStandardMaterial({ color: 0xd6a850 }),
    goldDim: new THREE.MeshStandardMaterial({ color: 0xa5843f }), black: new THREE.MeshBasicMaterial({ color: 0x07080b }),
    eye: new THREE.MeshBasicMaterial({ color: 0xff3a1e }),
    eyeGlow: new THREE.SpriteMaterial({ map: tex.glow, color: 0xff4422, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    core: new THREE.MeshBasicMaterial({ color: 0xffb050 }), coreRune: new THREE.MeshBasicMaterial({ color: 0xffc27a }),
    swordEdge: new THREE.MeshBasicMaterial({ color: 0xffc27a }), runeGlow: new THREE.MeshBasicMaterial({ color: 0xffc27a }),
    swordStone: new THREE.MeshStandardMaterial({ color: 0x4b546c }), gapGlow: new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0 }),
  };

  // --- ember core sigil that rides the chest plate (rig space, child of modelPivot)
  const sigil = grp(modelPivot, 0, 3.48, 0.66);
  const ring = (r, tube, mat) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 26), mat); sigil.add(t); return t; };
  const coreRingA = ring(0.30, 0.035, mats.gold);
  const coreRingB = ring(0.40, 0.018, mats.coreRune);
  const coreRingC = ring(0.22, 0.016, mats.coreRune);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.10, 0.028), mats.gold);
    tick.position.set(Math.cos(a) * 0.40, Math.sin(a) * 0.40, 0); tick.rotation.z = a + Math.PI / 2; coreRingB.add(tick);
  }
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), mats.core);
  core.position.set(0, 0, 0.05); sigil.add(core);
  const coreGlow = glowSprite(tex, 0xffb050, 0.72);
  coreGlow.scale.set(1.15, 1.15, 1); coreGlow.position.set(0, 0, 0.2); sigil.add(coreGlow);

  // --- orbiting oath shards at the pauldrons (positions driven in Game._poseBoss)
  const shards = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const sp = glowSprite(tex, 0xffc060, 0.4); sp.scale.set(0.62, 0.62, 1); modelPivot.add(sp);
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.075 + k * 0.03, 0), k === 0 ? mats.gold : mats.core); modelPivot.add(shard);
      shards.push({ mesh: shard, glow: sp, side, k, phase: 1.3 + side * 0.7 + k * 2.1 });
    }
  }
  const gaps = [];

  // --- head glow sprites (rig space; the model's visor slit sits ~4.8 m up at scale 2.75)
  const eyeGlowL = new THREE.Sprite(mats.eyeGlow); eyeGlowL.scale.set(0.62, 0.62, 1); eyeGlowL.position.set(-0.10, 4.83, 0.42); modelPivot.add(eyeGlowL);
  const eyeGlowR = new THREE.Sprite(mats.eyeGlow); eyeGlowR.scale.set(0.62, 0.62, 1); eyeGlowR.position.set(0.10, 4.83, 0.42); modelPivot.add(eyeGlowR);

  // --- banners: hidden (the GLB wears its own tattered cape), kept for API parity
  const bannerL = grp(modelPivot, 0, 0, 0); bannerL.visible = false;
  const bannerR = grp(modelPivot, 0, 0, 0); bannerR.visible = false;

  // --- sword anchor + glow
  const sword = new THREE.Group();
  const swordGlow = glowSprite(tex, 0xffb060, 0.0);
  swordGlow.scale.set(0.7, 1.7, 1); swordGlow.position.set(0, -0.74, 0);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 5.2),
    new THREE.MeshBasicMaterial({ map: tex.glow, color: 0x000000, transparent: true, opacity: 0.72, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.renderOrder = 1;

  return {
    root, body, inner, spine, spineInner, torso: chestY(4.0), head, armL, armR, elbowL, elbowR, handR,
    legL, legR, kneeL, kneeR, headBase: 4.82,
    modelPivot, holder, model: null, modelMesh: null, attached: false,
    sword, swordGlow, eyeGlowL, eyeGlowR, sigil, sigilRing: coreRingA,
    coreRingA, coreRingB, coreRingC, coreRings: [coreRingA, coreRingB, coreRingC],
    core, coreGlow, shards, gaps, bannerL, bannerR, shadow, mats,
    height: 5.25, scale: 2.75,
    flashK: 0, setFlash() {}, materials: [],
    swordLine: null,
    // v4.2: squash & stretch, warm sheen, floor-clearance samples, sword anchor telemetry
    baseScale: 0, squash: { k: 0, t: 0, dur: 0.14, count: 0, lastAmt: 0, peak: 0, y: 1, xz: 1 },
    sheenList: [], sheen: { compiled: false, power: 2.9, k: 0, light: [0, 1.8, 0] },
    floorSamples: null, floorClampRaised: 0, floorClampCount: 0, floorPenRaw: 0, floorMinY: 0,
    swordAnchorErr: null,
  };
}
/** placeholder group kept only so old field references (`rig.torso`) never hit undefined */
function chestY(y) { const g = new THREE.Group(); g.position.set(0, y, 0); return g; }

/** Mount the CC0 boss knight (black-armored-knight.glb, pedestal trimmed) on the boss rig. */
export function attachBossModel(rig, gltf) {
  const model = gltf.scene;
  const S = 2.75;                             // 1.91 m source → 5.25 m colossus (player is 1.98 m)
  const footY = 0.94080;                      // model min-y (soles, pedestal removed)
  model.position.set(0, footY, 0);
  rig.holder.scale.setScalar(S);
  rig.holder.clear();
  rig.holder.add(model);
  rig.holder.visible = true;
  rig.model = model; rig.attached = true; rig.scale = S; rig.baseScale = S;
  rig.modelMesh = pickMainMesh(model);

  const mats = collectMaterials(model, 1.1);
  makeFlash(rig, mats);
  rig.sheenList = applyWarmSheen(mats, { power: 2.9, color: 0xff9a50 });
  buildFloorSamples(rig, model);

  // greatsword blade line measured from the mesh (pommel/hilt top → planted tip) — v4.2: lifted by `footY`
  const hilt = [-0.001, 0.474 + footY, 0.342], tip = [0.006, -0.953 + footY, 0.485];
  const anchor = makeSwordAnchor(rig.holder, hilt, tip);
  rig.sword = anchor.g; rig.swordLine = { hilt, tip, modelHilt: [-0.001, 0.474, 0.342], modelTip: [0.006, -0.953, 0.485], footY, length: anchor.length };
  rig.sword.add(rig.swordGlow);

  // eye halos in rig space, derived from the model's visor height (0.80 model units above origin)
  const eyeY = (0.775 + footY) * S, eyeZ = 0.155 * S, eyeX = 0.046 * S;
  rig.eyeGlowL.position.set(-eyeX, eyeY, eyeZ);
  rig.eyeGlowR.position.set(eyeX, eyeY, eyeZ);
  return rig;
}

// ================================================================== PLAYER X-RAY SILHOUETTE (v2.1 camera occlusion, method ①)
// A lightweight amber echo of the Fallen that draws on top of everything (depthTest off) only while the
// camera→player sight line is blocked by a pillar, a wall or the Warden. Each echoed part is a sibling of
// the mesh it copies, so it inherits every pose animation for free. Two layers: an additive back-face
// rim (scaled 1.12, drawn first) and a soft amber fill, both with depthTest/depthWrite off and a high
// renderOrder so the echo reads through the faded column. v4: the echo copies the GLB knight mesh itself.
export function createPlayerSilhouette(rig) {
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0xffb45e, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    fog: false, toneMapped: false,
  });
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xffe0a6, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    fog: false, toneMapped: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
  });
  const fill = [], rim = [], sources = [];
  rig.root.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.userData.noSilhouette) return;
    if (o.material === fillMat || o.material === rimMat) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingSphere || g.boundingSphere.radius < 0.115) return;
    sources.push(o);
  });
  for (const src of sources) {
    const f = new THREE.Mesh(src.geometry, fillMat);
    f.position.copy(src.position); f.quaternion.copy(src.quaternion); f.scale.copy(src.scale);
    f.renderOrder = 19; f.visible = false; f.frustumCulled = false; f.userData.noSilhouette = true;
    src.parent.add(f); fill.push(f);
    const r = new THREE.Mesh(src.geometry, rimMat);
    r.position.copy(src.position); r.quaternion.copy(src.quaternion);
    r.scale.copy(src.scale).multiplyScalar(1.045);
    r.renderOrder = 18; r.visible = false; r.frustumCulled = false; r.userData.noSilhouette = true;
    src.parent.add(r); rim.push(r);
  }
  if (rig.capeMesh) {
    const c = new THREE.Mesh(rig.capeMesh.geometry, fillMat);
    c.renderOrder = 19; c.visible = false; c.frustumCulled = false;
    rig.capeMesh.parent.add(c); fill.push(c);
  }
  return {
    fillMat, rimMat, fill, rim,
    total: fill.length + rim.length,
    /** show/hide the echo at 0..1 strength k */
    set(visible, k) {
      const show = !!visible && k > 0.01;
      for (const m of fill) m.visible = show;
      for (const m of rim) m.visible = show;
      fillMat.opacity = 0.30 * k;
      rimMat.opacity = 0.80 * k;
    },
  };
}

// ================================================================== AFTERIMAGE GHOST (v4 dodge echo)
// A pooled amber echo of the GLB knight. `spawn(sourceMesh, color, life)` copies the source mesh's current
// world matrix; `update(dt)` fades each ghost out. Reuses the GLB geometry — no extra memory.
export function createAfterimagePool(scene, capacity = 10) {
  const pool = [];
  for (let i = 0; i < capacity; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xc98a3a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.NormalBlending, side: THREE.FrontSide, toneMapped: true, fog: true });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 5;
    scene.add(mesh);
    pool.push({ mesh, mat, active: false, t: 0, life: 0.3, opacity: 0.55 });
  }
  let cursor = 0;
  return {
    pool,
    spawn(geometry, matrixWorld, { color = 0xffa850, life = 0.32, opacity = 0.24 } = {}) {
      if (!geometry) return null;
      const g = pool[cursor]; cursor = (cursor + 1) % capacity;
      g.mesh.geometry = geometry;
      g.mesh.matrix.copy(matrixWorld);
      g.mesh.matrixWorldNeedsUpdate = true;
      g.mesh.visible = true;
      g.mat.color.setHex(color);
      g.mat.opacity = opacity;
      g.active = true; g.t = 0; g.life = life; g.opacity = opacity;
      g.mesh.userData.spawnedAt = performance.now();
      return g;
    },
    update(dt) {
      let active = 0;
      for (const g of pool) {
        if (!g.active) continue;
        g.t += dt;
        const k = g.t / g.life;
        if (k >= 1) { g.active = false; g.mesh.visible = false; continue; }
        g.mat.opacity = g.opacity * (1 - k) * (1 - k);
        active++;
      }
      return active;
    },
    clear() { for (const g of pool) { g.active = false; g.mesh.visible = false; } },
    activeCount() { let n = 0; for (const g of pool) if (g.active) n++; return n; },
    get cursor() { return cursor; },
  };
}
