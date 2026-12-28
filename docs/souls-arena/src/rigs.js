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
 *  wear their own sculpted capes, so the cloth mesh stays hidden unless a rig opts back in. */
export class VerletCape {
  constructor(scene, tex, { cols = 6, rows = 8, topWidth = 0.56, segLen = 0.16 } = {}) {
    this.cols = cols; this.rows = rows; this.segLen = segLen; this.topWidth = topWidth;
    this.count = cols * rows;
    this.pos = new Float32Array(this.count * 3);
    this.prev = new Float32Array(this.count * 3);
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

  update(rig, dt, time) {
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
        if (pos[k + 1] < 0.06) pos[k + 1] = 0.06;
      }
    }
    const arr = this.geometry.attributes.position.array;
    arr.set(pos);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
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
  rig.model = model; rig.attached = true; rig.scale = S;
  rig.modelMesh = pickMainMesh(model);

  const mats = collectMaterials(model, 1.15);
  makeFlash(rig, mats);

  // blade line measured from the mesh (hilt → blade tip, model space)
  const anchor = makeSwordAnchor(rig.holder, [-0.282, 0.064, 0.025], [-0.671, -0.771, 0.562]);
  rig.sword = anchor.g; rig.swordLine = { hilt: [-0.282, 0.064, 0.025], tip: [-0.671, -0.771, 0.562], length: anchor.length };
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
  rig.model = model; rig.attached = true; rig.scale = S;
  rig.modelMesh = pickMainMesh(model);

  const mats = collectMaterials(model, 1.1);
  makeFlash(rig, mats);

  // greatsword blade line measured from the mesh (pommel/hilt top → planted tip)
  const anchor = makeSwordAnchor(rig.holder, [-0.001, 0.474, 0.342], [0.006, -0.953, 0.485]);
  rig.sword = anchor.g; rig.swordLine = { hilt: [-0.001, 0.474, 0.342], tip: [0.006, -0.953, 0.485], length: anchor.length };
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
