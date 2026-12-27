// Procedural character rigs built from primitives only — no model files, no external assets.
// v2 gothic rework:
//   Player ("The Fallen")  — layered cuirass, sharp layered pauldrons, knight helm with glowing visor
//                            slit + plume, verlet-simulated multi-segment cape, rune-etched longsword.
//   Boss ("The Pillar Warden") — towering gothic plate silhouette: tiered cuirass, spired pauldrons,
//                            horned crown helm, rotating ember core rings, tattered back cloak,
//                            double-edged rune greatsword.
import * as THREE from '../vendor/three.module.min.js';

const lambert = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, ...opts });
const phong = (color, opts = {}) => new THREE.MeshPhongMaterial({ color, shininess: opts.shininess ?? 26, specular: opts.specular ?? 0x6f7d96, ...opts });
const basic = (color, opts = {}) => new THREE.MeshBasicMaterial({ color, ...opts });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(rt, rb, h, seg, mat, x = 0, y = 0, z = 0, rotY = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.rotation.y = rotY;
  return m;
}
function cone(r, h, seg, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
function octa(r, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), mat);
  m.position.set(x, y, z);
  return m;
}
function ico(r, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat);
  m.position.set(x, y, z);
  return m;
}
function torus(r, tube, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 20), mat);
  m.position.set(x, y, z);
  return m;
}
/** Torus lying flat (ring in the XZ plane). */
function torusFlat(r, tube, mat, x = 0, y = 0, z = 0) {
  const m = torus(r, tube, mat, x, y, z);
  m.rotation.x = Math.PI / 2;
  return m;
}

// ================================================================== verlet cape
/** World-space verlet cloth panel pinned along the shoulders. cols × rows grid. */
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
    this.material = new THREE.MeshLambertMaterial({ map: tex.cape, side: THREE.DoubleSide, emissive: 0x0a0506 });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.inited = false;
    this._tmp = new THREE.Vector3();
    this._anchors = [];
  }

  reset() { this.inited = false; }

  update(rig, dt, time) {
    rig.root.updateMatrixWorld(true);
    const m = rig.root.matrixWorld;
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
      // vertical links (lower node carries the correction — top is pinned)
      for (let c = 0; c < this.cols; c++) {
        for (let r = 1; r < this.rows; r++) {
          const i = (r * this.cols + c) * 3, j = ((r - 1) * this.cols + c) * 3;
          const dx = pos[i] - pos[j], dy = pos[i + 1] - pos[j + 1], dz = pos[i + 2] - pos[j + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - this.segLen) / d;
          pos[i] -= dx * diff; pos[i + 1] -= dy * diff; pos[i + 2] -= dz * diff;
        }
      }
      // horizontal links so the cloth keeps its width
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

// ================================================================== PLAYER — THE FALLEN
export function createPlayerRig(tex, scene) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 0.92, 0);
  const inner = new THREE.Group(); inner.position.set(0, -0.92, 0);
  root.add(body); body.add(inner);

  const mats = {
    steel: phong(0x4f5a74, { specular: 0x8b9ab8, shininess: 34 }),
    steelDark: phong(0x323949, { specular: 0x5d6a82, shininess: 18 }),
    steelLight: phong(0x8996b2, { specular: 0xb8c6e2, shininess: 48 }),
    leather: lambert(0x2a1f1a),
    ivory: lambert(0xe4dbc4),
    gold: phong(0xc9a04c, { emissive: 0x3a2a08, specular: 0xffe6a8, shininess: 55 }),
    crimson: lambert(0x7c2121),
    crimsonDark: lambert(0x4a1216),
    black: basic(0x07080b),
    visor: basic(0xffc46a),
    blade: basic(0xffe9b8),
    bladeEdge: basic(0xfff6dc),
    rune: basic(0xffc86a),
    plume: lambert(0x8e2222),
  };

  // ---- pelvis / belt / tassets
  inner.add(cyl(0.19, 0.17, 0.2, 8, mats.steelDark, 0, 0.92, 0));
  inner.add(box(0.42, 0.06, 0.29, mats.leather, 0, 0.985, 0));
  inner.add(box(0.3, 0.07, 0.31, mats.steelDark, 0, 0.985, 0));
  inner.add(octa(0.07, mats.gold, 0, 0.985, 0.165));
  // tassets (hip plates)
  for (const s of [-1, 1]) {
    const t = box(0.15, 0.3, 0.22, mats.steelDark, s * 0.2, 0.84, 0);
    t.rotation.z = s * 0.16; inner.add(t);
    const trim = box(0.16, 0.035, 0.23, mats.gold, s * 0.225, 0.7, 0); trim.rotation.z = s * 0.16; inner.add(trim);
  }
  // tabard
  inner.add(box(0.24, 0.62, 0.03, mats.ivory, 0, 0.82, 0.155));
  inner.add(box(0.028, 0.62, 0.04, mats.gold, -0.12, 0.82, 0.155));
  inner.add(box(0.028, 0.62, 0.04, mats.gold, 0.12, 0.82, 0.155));
  inner.add(box(0.16, 0.03, 0.04, mats.gold, 0, 1.09, 0.158));

  // ---- layered abdomen lames + cuirass
  for (let i = 0; i < 3; i++) {
    const y = 1.05 + i * 0.065;
    const w = 0.36 + i * 0.022;
    const lame = cyl(w, w * 0.96, 0.06, 8, i % 2 ? mats.steelDark : mats.steel, 0, y, 0);
    lame.scale.z = 0.7; inner.add(lame);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.19, 0.36, 6), mats.steelLight);
  torso.rotation.y = Math.PI / 6; torso.scale.z = 0.74; torso.position.set(0, 1.31, 0);
  inner.add(torso);
  // chest keel + gorget
  inner.add(box(0.03, 0.32, 0.035, mats.gold, 0, 1.31, 0.185));
  inner.add(box(0.34, 0.035, 0.21, mats.gold, 0, 1.45, 0.02));
  const gorget = cyl(0.115, 0.165, 0.13, 8, mats.steelLight, 0, 1.55, 0); inner.add(gorget);
  inner.add(torusFlat(0.14, 0.02, mats.gold, 0, 1.6, 0));

  // ---- sharp layered pauldrons
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(s * 0.34, 1.47, 0); inner.add(g);
    // upper spiked shell
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.155, 0.34, 4), mats.steelLight);
    top.position.set(s * 0.07, 0.07, 0); top.rotation.z = -s * 0.95; top.rotation.y = Math.PI / 4; g.add(top);
    // two lower lames (sharp plates)
    for (let k = 0; k < 2; k++) {
      const p = box(0.2 - k * 0.03, 0.07, 0.24 - k * 0.02, k ? mats.steelDark : mats.steel, s * (0.05 + k * 0.03), -0.04 - k * 0.075, 0);
      p.rotation.z = -s * (0.34 + k * 0.12); g.add(p);
    }
    // gold trim bead
    const trim = octa(0.04, mats.gold, s * 0.16, 0.05, 0); g.add(trim);
  }

  // ---- knight helm with glowing visor slit + plume
  const head = new THREE.Group(); head.position.set(0, 1.63, 0); inner.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.steelLight);
  helm.scale.set(1, 1.14, 1.08); helm.position.y = 0.02; head.add(helm);
  // pointed crown
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.19, 6), mats.steelLight);
  spire.position.set(0, 0.25, -0.02); spire.rotation.x = -0.22; head.add(spire);
  // face plate + visor slit (glowing) + breathing slit
  const face = box(0.21, 0.19, 0.1, mats.steel, 0, -0.005, 0.125); face.rotation.x = 0.08; head.add(face);
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 4), mats.steel);
  jaw.position.set(0, -0.15, 0.11); jaw.rotation.set(Math.PI, Math.PI / 4, 0); head.add(jaw);
  head.add(box(0.2, 0.026, 0.03, mats.black, 0, 0.035, 0.172));
  const visorSlit = box(0.175, 0.016, 0.035, mats.visor, 0, 0.018, 0.178); head.add(visorSlit);
  head.add(box(0.1, 0.012, 0.03, mats.black, 0, -0.07, 0.172));
  // brow band + cheek guards
  head.add(box(0.28, 0.03, 0.06, mats.gold, 0, 0.085, 0.13));
  for (const s of [-1, 1]) {
    const cheek = box(0.035, 0.19, 0.17, mats.steelLight, s * 0.13, -0.04, 0.06);
    cheek.rotation.y = -s * 0.25; head.add(cheek);
  }
  // crest ridge
  head.add(box(0.035, 0.045, 0.32, mats.ivory, 0, 0.15, -0.02));
  // visor glow
  const visorGlowMat = new THREE.SpriteMaterial({ map: tex.glow, color: 0xffb055, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const visorGlow = new THREE.Sprite(visorGlowMat); visorGlow.scale.set(0.5, 0.3, 1); visorGlow.position.set(0, 0.02, 0.22); head.add(visorGlow);
  // plume — 5 chained feather segments streaming off the crown, lagging behind motion
  const plume = new THREE.Group(); plume.position.set(0, 0.21, -0.08); head.add(plume);
  const plumeSegs = [];
  let prev = plume;
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, i === 0 ? 0 : -0.085 - i * 0.01, i === 0 ? 0 : -0.01);
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.055 - i * 0.007, 0.19, 5), mats.plume);
    f.position.set(0, 0.02, -0.09); f.rotation.x = -Math.PI / 2 - 0.35;
    seg.add(f);
    // thin gold quill accent
    seg.add(box(0.012, 0.012, 0.16, mats.gold, 0, 0.035, -0.08));
    prev.add(seg); prev = seg;
    seg.userData.base = 0.52 + i * 0.06;
    plumeSegs.push(seg);
  }

  // ---- arms
  const armL = new THREE.Group(); armL.position.set(-0.35, 1.42, 0); inner.add(armL);
  armL.add(box(0.115, 0.3, 0.125, mats.steel, 0, -0.16, 0));
  armL.add(torusFlat(0.075, 0.018, mats.gold, 0, -0.31, 0));
  const elbowL = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.12, 5), mats.steelDark);
  elbowL.position.set(-0.02, -0.36, -0.05); elbowL.rotation.x = -Math.PI / 2; armL.add(elbowL);
  armL.add(box(0.10, 0.28, 0.11, mats.steelDark, 0, -0.47, 0));
  const handL = ico(0.062, mats.steelLight, 0, -0.65, 0); armL.add(handL);

  const armR = new THREE.Group(); armR.position.set(0.35, 1.42, 0); inner.add(armR);
  armR.add(box(0.115, 0.3, 0.125, mats.steel, 0, -0.16, 0));
  armR.add(torusFlat(0.075, 0.018, mats.gold, 0, -0.31, 0));
  const elbowR = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.12, 5), mats.steelDark);
  elbowR.position.set(0.02, -0.36, -0.05); elbowR.rotation.x = -Math.PI / 2; armR.add(elbowR);
  armR.add(box(0.10, 0.28, 0.11, mats.steelDark, 0, -0.47, 0));
  armR.add(box(0.105, 0.03, 0.115, mats.gold, 0, -0.58, 0));
  const handR = new THREE.Group(); handR.position.set(0, -0.65, 0); armR.add(handR);
  handR.add(ico(0.065, mats.steelLight, 0, 0, 0));

  // ---- rune-etched longsword (blade extends along local -Y)
  const sword = new THREE.Group(); handR.add(sword);
  sword.add(cyl(0.03, 0.035, 0.3, 6, mats.leather, 0, 0.03, 0));
  sword.add(octa(0.055, mats.gold, 0, 0.2, 0));
  // guard: block + angled quillons + forward spike
  sword.add(box(0.13, 0.055, 0.085, mats.gold, 0, -0.095, 0));
  for (const s of [-1, 1]) {
    const q = box(0.2, 0.034, 0.05, mats.gold, s * 0.145, -0.115, 0); q.rotation.z = -s * 0.28; sword.add(q);
    const qtip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, 4), mats.gold);
    qtip.position.set(s * 0.25, -0.145, 0); qtip.rotation.z = -s * (Math.PI / 2 + 0.28); sword.add(qtip);
  }
  sword.add(box(0.04, 0.07, 0.06, mats.gold, 0, -0.13, 0.05));
  // blade
  sword.add(box(0.078, 1.06, 0.022, mats.blade, 0, -0.66, 0));
  // tapered tip
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.24, 4), mats.blade);
  tip.position.set(0, -1.3, 0); tip.rotation.set(Math.PI, Math.PI / 4, 0); tip.scale.set(1, 1, 0.3); sword.add(tip);
  // glowing cutting edges
  sword.add(box(0.012, 1.07, 0.028, mats.bladeEdge, -0.041, -0.66, 0));
  sword.add(box(0.012, 1.07, 0.028, mats.bladeEdge, 0.041, -0.66, 0));
  // rune fuller (emissive glyph dashes)
  sword.add(box(0.018, 0.86, 0.026, mats.rune, 0, -0.64, 0.004));
  for (let i = 0; i < 5; i++) {
    const g = box(0.045, 0.012, 0.03, mats.bladeEdge, 0, -0.32 - i * 0.15, 0.004);
    g.rotation.z = i % 2 ? 0.7 : -0.7; sword.add(g);
  }
  const bladeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffd590, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  bladeGlow.scale.set(0.4, 1.6, 1); bladeGlow.position.set(0, -0.7, 0); sword.add(bladeGlow);

  // ---- legs (cuisse / knee cop / greave / pointed sabaton)
  function makeLeg(side) {
    const g = new THREE.Group(); g.position.set(side * 0.125, 0.88, 0);
    g.add(cyl(0.085, 0.075, 0.36, 6, mats.steel, 0, -0.19, 0));
    const knee = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.12, 5), mats.steelLight);
    knee.position.set(0, -0.4, 0.075); knee.rotation.x = Math.PI / 2; g.add(knee);
    g.add(torusFlat(0.08, 0.016, mats.gold, 0, -0.4, 0));
    g.add(cyl(0.07, 0.058, 0.34, 6, mats.steelDark, 0, -0.58, 0));
    g.add(box(0.02, 0.3, 0.025, mats.gold, 0, -0.58, 0.063));
    g.add(box(0.13, 0.09, 0.24, mats.steelDark, 0, -0.795, 0.05));
    const toe = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), mats.steelLight);
    toe.position.set(0, -0.8, 0.19); toe.rotation.x = Math.PI / 2; toe.rotation.y = Math.PI / 4; toe.scale.set(1.2, 1, 0.7); g.add(toe);
    return g;
  }
  const legL = makeLeg(-1), legR = makeLeg(1);
  inner.add(legL, legR);

  // ---- cape (verlet panel in world space) + shoulder clasps
  for (const s of [-1, 1]) inner.add(octa(0.045, mats.gold, s * 0.27, 1.485, -0.15));
  const cape = new VerletCape(scene, tex, { cols: 6, rows: 8, topWidth: 0.56, segLen: 0.16 });

  // soft blob shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 1.8),
    new THREE.MeshBasicMaterial({ map: tex.glow, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.026; shadow.renderOrder = 1;

  return {
    root, body, inner, head, torso, armL, armR, handR, sword, bladeGlow, legL, legR,
    cloak: null, plume, plumeSegs, visorSlit, visorGlow, cape, capeMesh: cape.mesh, shadow, mats,
  };
}

// ================================================================== BOSS — THE PILLAR WARDEN
export function createBossRig(tex) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 2.15, 0);   // waist pivot
  const inner = new THREE.Group(); inner.position.set(0, -2.15, 0);
  root.add(body); body.add(inner);

  const mats = {
    stone: phong(0x525b72, { emissive: 0x000000, specular: 0x8090b0, shininess: 26 }),
    stoneDark: phong(0x373e50, { emissive: 0x000000, specular: 0x5e6a84, shininess: 18 }),
    stoneLight: phong(0x77839d, { emissive: 0x000000, specular: 0xa9b9d8, shininess: 40 }),
    gold: phong(0xc49a4a, { emissive: 0x5a3f0c, specular: 0xffe2a0, shininess: 50 }),
    goldDim: phong(0x8f7238, { emissive: 0x221806, specular: 0xc8a868, shininess: 30 }),
    black: basic(0x07080b),
    eye: basic(0xff3a1e),
    eyeGlow: new THREE.SpriteMaterial({ map: tex.glow, color: 0xff4422, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    core: basic(0xffb050),
    coreRune: basic(0xffc27a),
    swordEdge: basic(0xffc27a),
    runeGlow: basic(0xffc27a),
    swordStone: phong(0x464e63, { emissive: 0x000000, specular: 0x7c8aa8, shininess: 22 }),
    cloth: lambert(0x5e1c1c, { side: THREE.DoubleSide, map: tex.cloth }),
    clothDark: lambert(0x33100f, { side: THREE.DoubleSide, map: tex.cloth }),
    gapGlow: basic(0xff7a2a, { transparent: true, opacity: 0 }),
  };

  // ---- legs: tiered gothic greaves, pointed knee cops, wedge sabatons
  function makeLeg(side) {
    const g = new THREE.Group(); g.position.set(side * 0.72, 2.0, 0);
    // cuisse (thigh) — hexagonal taper
    g.add(cyl(0.42, 0.36, 1.0, 6, mats.stoneDark, 0, -0.52, 0));
    // rerebrace over thigh with gold edge
    g.add(cyl(0.46, 0.4, 0.34, 6, mats.stone, 0, -0.36, 0.04));
    g.add(box(0.06, 0.9, 0.03, mats.gold, side * 0.14, -0.55, 0.41));
    // knee cop — pointed cone + ring
    const knee = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.5, 6), mats.stoneLight);
    knee.position.set(0, -1.06, 0.3); knee.rotation.x = Math.PI / 2; g.add(knee);
    const kneeRing = torus(0.4, 0.05, mats.gold, 0, -1.06, 0.03); kneeRing.rotation.x = 0; g.add(kneeRing);
    // greave
    g.add(cyl(0.4, 0.33, 1.0, 6, mats.stone, 0, -1.55, 0));
    g.add(box(0.1, 0.92, 0.12, mats.stoneLight, 0, -1.55, 0.33));    // shin keel
    g.add(box(0.055, 0.86, 0.05, mats.gold, 0, -1.55, 0.395));
    // sabaton: heel block + wedge + pointed toe + spur
    g.add(box(0.6, 0.24, 0.8, mats.stoneDark, 0, -1.93, 0.12));
    const wedge = box(0.56, 0.17, 0.62, mats.stone, 0, -1.9, 0.56); wedge.rotation.x = 0.22; g.add(wedge);
    const toe = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.55, 4), mats.stoneLight);
    toe.position.set(0, -1.9, 0.98); toe.rotation.x = Math.PI / 2; toe.rotation.z = Math.PI / 4; toe.scale.set(1, 1, 0.6); g.add(toe);
    g.add(box(0.3, 0.05, 0.03, mats.gold, 0, -1.8, 0.86));
    const spur = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 4), mats.goldDim);
    spur.position.set(0, -1.85, -0.42); spur.rotation.x = -Math.PI / 2 - 0.3; g.add(spur);
    return g;
  }
  const legL = makeLeg(-1), legR = makeLeg(1);
  inner.add(legL, legR);

  // ---- pelvis + pointed tassets + loincloth
  inner.add(cyl(1.02, 0.88, 0.62, 6, mats.stoneDark, 0, 2.18, 0, Math.PI / 6));
  const belt = torus(1.08, 0.075, mats.gold, 0, 2.44, 0); belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.86, 1); inner.add(belt);
  // central pointed tasset (fauld)
  const fauld = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.5, 4), mats.stone);
  fauld.position.set(0, 1.55, 0.62); fauld.rotation.set(Math.PI, Math.PI / 4, 0); fauld.scale.set(1.1, 1, 0.32); inner.add(fauld);
  inner.add(box(0.07, 1.1, 0.05, mats.gold, 0, 1.62, 0.72));
  inner.add(octa(0.16, mats.gold, 0, 2.16, 0.78));
  // side tassets
  for (const s of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.35, 4), mats.stoneDark);
    t.position.set(s * 0.92, 1.72, 0.1); t.rotation.set(Math.PI, Math.PI / 4, 0); t.rotation.z = -s * 0.2; t.scale.set(0.9, 1, 0.55); inner.add(t);
    const tr = box(0.06, 1.05, 0.05, mats.gold, s * 1.02, 1.72, 0.44); tr.rotation.z = -s * 0.2; inner.add(tr);
  }
  const loin = box(0.66, 1.2, 0.05, mats.cloth, 0, 1.42, 0.6);
  inner.add(loin);

  // ---- torso: tiered gothic cuirass (waist → flared chest → high collar)
  const waistPlate = cyl(0.95, 0.86, 0.6, 6, mats.stoneDark, 0, 2.82, 0, Math.PI / 6); inner.add(waistPlate);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.34, 0.94, 1.36, 6), mats.stone);
  torso.rotation.y = Math.PI / 6; torso.position.set(0, 3.62, 0); inner.add(torso);
  // upper chest plate: broad angular slab + keel
  const chest = box(1.62, 0.52, 0.42, mats.stoneLight, 0, 4.02, 0.86); inner.add(chest);
  const keel = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.5, 4), mats.stoneLight);
  keel.position.set(0, 3.72, 1.02); keel.rotation.set(Math.PI, Math.PI / 4, 0); keel.scale.set(1.15, 1, 0.46); inner.add(keel);
  // gold kintsugi seams across torso
  const seamSpecs = [
    [0.07, 1.35, 0.04, -0.6, 3.95, 1.0], [0.06, 1.05, 0.04, 0.66, 3.15, 1.02],
    [0.06, 0.9, 0.04, -0.82, 2.95, 0.86], [0.05, 0.85, 0.04, 0.4, 4.14, 0.86],
    [0.05, 0.7, 0.04, 0.86, 3.72, 0.74], [0.05, 0.8, 0.04, -0.3, 2.72, 0.92],
  ];
  for (const [w, h, d, x, y, z] of seamSpecs) {
    const s = box(w, h, d, mats.gold, x, y, z);
    s.rotation.z = (x < 0 ? -1 : 1) * 0.42; inner.add(s);
  }
  // gorget / high spiked collar
  inner.add(cyl(0.58, 0.92, 0.42, 6, mats.stoneDark, 0, 4.5, 0, Math.PI / 6));
  for (const s of [-1, 1]) {
    const c = box(0.34, 0.85, 0.16, mats.stone, s * 0.66, 4.98, -0.12);
    c.rotation.z = s * 0.3; c.rotation.x = -0.16; inner.add(c);
    const colEdge = box(0.04, 0.8, 0.05, mats.gold, s * 0.72, 4.98, -0.04); colEdge.rotation.z = s * 0.3; inner.add(colEdge);
  }

  // ---- ember core: glowing octahedron + rotating rune rings
  const sigil = new THREE.Group(); sigil.position.set(0, 3.44, 1.28); inner.add(sigil);
  const coreRingA = torus(0.46, 0.06, mats.gold, 0, 0, 0); sigil.add(coreRingA);
  const coreRingB = torus(0.58, 0.028, mats.coreRune, 0, 0, 0); sigil.add(coreRingB);
  const coreRingC = torus(0.34, 0.022, mats.coreRune, 0, 0, 0); sigil.add(coreRingC);
  // rune ticks on outer ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const tick = box(0.045, 0.16, 0.04, mats.gold, Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0);
    tick.rotation.z = a + Math.PI / 2; coreRingB.add(tick);
  }
  const core = octa(0.21, mats.core, 0, 0, 0.06); sigil.add(core);
  const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffb050, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
  coreGlow.scale.set(1.6, 1.6, 1); coreGlow.position.set(0, 0, 0.3); sigil.add(coreGlow);
  const sigilRing = coreRingA;

  // ---- pauldrons: boulder base + spired layered plates + ember vent gap glow
  const shoulderGeo = new THREE.IcosahedronGeometry(0.8, 0);
  const shards = [];
  const gaps = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(shoulderGeo, mats.stoneLight);
    sh.position.set(s * 1.82, 4.42, 0); sh.scale.set(1.16, 0.92, 1.06);
    sh.rotation.set(0.3 * s, 0.5, 0.2 * s); inner.add(sh);
    // layered spiked plates on top (two tiers)
    const p1 = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.25, 4), mats.stone);
    p1.position.set(s * 2.08, 5.06, 0); p1.rotation.z = -s * 0.62; p1.rotation.y = Math.PI / 4; p1.scale.set(1, 1, 0.8); inner.add(p1);
    const p2 = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 4), mats.stoneLight);
    p2.position.set(s * 1.66, 5.18, 0.06); p2.rotation.z = -s * 0.24; p2.rotation.y = Math.PI / 4; p2.scale.set(1, 1, 0.72); inner.add(p2);
    const plate = box(1.0, 0.2, 1.2, mats.stoneDark, s * 2.05, 4.3, 0); plate.rotation.z = s * 0.32; inner.add(plate);
    const plateTrim = box(1.02, 0.05, 1.22, mats.gold, s * 2.05, 4.41, 0); plateTrim.rotation.z = s * 0.32; inner.add(plateTrim);
    // gold trim ring
    const trim = torus(0.5, 0.06, mats.gold, s * 1.78, 4.42, 0);
    trim.rotation.y = Math.PI / 2; trim.scale.set(1.05, 0.95, 1); inner.add(trim);
    // ember vent gap between pauldron and chest (lights up in phase 2)
    const gap = box(0.16, 0.56, 0.5, mats.gapGlow, s * 1.44, 4.3, 0.18);
    gap.rotation.z = s * 0.2; inner.add(gap); gaps.push(gap);
    // floating shard + glow
    for (let k = 0; k < 2; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffc060, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.set(1.3, 1.3, 1);
      inner.add(sp);
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.14 + k * 0.05, 0), k === 0 ? mats.gold : mats.core);
      inner.add(shard);
      shards.push({ mesh: shard, glow: sp, side: s, k, phase: Math.random() * 6 });
    }
  }

  // ---- head: horned crown helm
  const head = new THREE.Group(); head.position.set(0, 4.82, 0.12);
  const helm = cyl(0.34, 0.48, 0.72, 6, mats.stoneDark, 0, 0, 0);
  head.add(helm);
  // pointed face mask + chin
  const mask = box(0.56, 0.5, 0.22, mats.stone, 0, -0.02, 0.34); mask.rotation.x = 0.06; head.add(mask);
  const chin = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.55, 4), mats.stoneLight);
  chin.position.set(0, -0.44, 0.3); chin.rotation.set(Math.PI, Math.PI / 4, 0); chin.scale.set(1, 1, 0.7); head.add(chin);
  // angered brow plates
  const brow = box(0.9, 0.13, 0.52, mats.stoneLight, 0, 0.3, 0.12); head.add(brow);
  for (const s of [-1, 1]) {
    const b = box(0.42, 0.11, 0.2, mats.stoneLight, s * 0.26, 0.2, 0.46); b.rotation.z = s * 0.3; head.add(b);
  }
  // crown of spikes
  for (let i = 0; i < 7; i++) {
    const a = -1.05 + i * 0.35;
    const tall = i === 3 ? 1.0 : 0.5 + (i % 2) * 0.16;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, tall, 4), i === 3 ? mats.gold : mats.goldDim);
    spike.position.set(Math.sin(a) * 0.36, 0.5 + tall * 0.42, Math.cos(a) * 0.3 - 0.06);
    spike.rotation.set(Math.cos(a) * 0.28, 0, -Math.sin(a) * 0.28);
    head.add(spike);
  }
  // two great curved horns (3 segments each)
  for (const s of [-1, 1]) {
    const h1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.55, 6), mats.stoneLight);
    h1.position.set(s * 0.5, 0.42, -0.02); h1.rotation.z = -s * 1.02; head.add(h1);
    const h2 = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.55, 6), mats.goldDim);
    h2.position.set(s * 0.88, 0.66, -0.04); h2.rotation.z = -s * 0.68; head.add(h2);
    const h3 = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.55, 6), mats.goldDim);
    h3.position.set(s * 1.12, 1.04, -0.06); h3.rotation.z = -s * 0.26; head.add(h3);
  }
  // forehead gem
  head.add(octa(0.12, mats.gold, 0, 0.42, 0.42));
  // eyes: dark sockets + burning slits + glows
  head.add(box(0.74, 0.17, 0.08, mats.black, 0, 0.06, 0.47));
  const eyeL = box(0.2, 0.055, 0.08, mats.eye, -0.2, 0.06, 0.5);
  const eyeR = box(0.2, 0.055, 0.08, mats.eye, 0.2, 0.06, 0.5);
  eyeL.rotation.z = -0.14; eyeR.rotation.z = 0.14;
  head.add(eyeL, eyeR);
  const eyeGlowL = new THREE.Sprite(mats.eyeGlow); eyeGlowL.scale.set(0.78, 0.78, 1); eyeGlowL.position.set(-0.2, 0.06, 0.58); head.add(eyeGlowL);
  const eyeGlowR = new THREE.Sprite(mats.eyeGlow); eyeGlowR.scale.set(0.78, 0.78, 1); eyeGlowR.position.set(0.2, 0.06, 0.58); head.add(eyeGlowR);
  inner.add(head);

  // ---- arms: layered plates + elbow couter + finned vambrace
  function buildArm(side, withHand) {
    const arm = new THREE.Group(); arm.position.set(side * 1.95, 4.3, 0);
    arm.add(cyl(0.36, 0.3, 1.05, 6, mats.stone, 0, -0.56, 0));
    arm.add(cyl(0.4, 0.36, 0.3, 6, mats.stoneLight, 0, -0.36, 0));
    const elbow = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.56, 6), mats.stoneDark);
    elbow.position.set(0, -1.16, -0.26); elbow.rotation.x = -Math.PI / 2; arm.add(elbow);
    arm.add(torusFlat(0.34, 0.055, mats.gold, 0, -1.16, 0));
    arm.add(cyl(0.33, 0.25, 1.05, 6, mats.stoneDark, 0, -1.72, 0));
    // gothic fin on outer forearm
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 4), mats.stoneLight);
    fin.position.set(side * 0.34, -1.72, 0); fin.rotation.z = -side * (Math.PI / 2 - 0.25); fin.scale.set(1, 1, 0.55); arm.add(fin);
    arm.add(box(0.07, 0.86, 0.06, mats.gold, 0, -1.7, 0.3));
    arm.add(box(0.34, 0.16, 0.36, mats.goldDim, 0, -2.25, 0));
    if (withHand) {
      const handR = new THREE.Group(); handR.position.set(0, -2.5, 0); arm.add(handR);
      handR.add(ico(0.44, mats.stone, 0, 0, 0));
      for (let k = 0; k < 3; k++) {
        const kn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 4), mats.goldDim);
        kn.position.set(-0.22 + k * 0.22, -0.36, 0.14); kn.rotation.x = Math.PI + 0.2; handR.add(kn);
      }
      arm.userData.hand = handR;
    } else {
      const fist = ico(0.47, mats.stone, 0, -2.5, 0); arm.add(fist);
    }
    return arm;
  }
  const armL = buildArm(-1, false);
  const armR = buildArm(1, true);
  const handR = armR.userData.hand;
  inner.add(armL, armR);

  // ---- double-edged rune greatsword
  const sword = new THREE.Group(); handR.add(sword);
  sword.add(cyl(0.14, 0.16, 1.0, 6, mats.stoneDark, 0, 0.22, 0));
  for (const gy of [0.0, 0.16, 0.32]) sword.add(torusFlat(0.17, 0.04, mats.gold, 0, gy, 0));
  // guard: block + long tapered quillons
  sword.add(box(0.66, 0.34, 0.44, mats.goldDim, 0, -0.3, 0));
  for (const s of [-1, 1]) {
    const q = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.95, 4), mats.goldDim);
    q.position.set(s * 0.74, -0.42, 0); q.rotation.z = -s * (Math.PI / 2 + 0.2); sword.add(q);
  }
  sword.add(octa(0.17, mats.core, 0, -0.3, 0.28));
  // blade slab + twin glowing edges + rune fuller
  sword.add(box(0.62, 3.55, 0.15, mats.swordStone, 0, -2.12, 0));
  sword.add(box(0.2, 3.45, 0.17, mats.swordStone, -0.38, -2.12, 0));
  sword.add(box(0.2, 3.45, 0.17, mats.swordStone, 0.38, -2.12, 0));
  sword.add(box(0.075, 3.5, 0.185, mats.swordEdge, -0.52, -2.12, 0));   // edge L
  sword.add(box(0.075, 3.5, 0.185, mats.swordEdge, 0.52, -2.12, 0));    // edge R
  sword.add(box(0.05, 3.3, 0.18, mats.goldDim, -0.26, -2.12, 0));       // bevel L
  sword.add(box(0.05, 3.3, 0.18, mats.goldDim, 0.26, -2.12, 0));        // bevel R
  sword.add(box(0.12, 3.0, 0.185, mats.runeGlow, 0, -2.14, 0));         // rune fuller
  for (let i = 0; i < 6; i++) {
    const g = box(0.34, 0.07, 0.19, mats.runeGlow, 0, -0.72 - i * 0.48, 0);
    g.rotation.z = i % 2 ? 0.6 : -0.6; sword.add(g);
  }
  // tip: tapered spike with glowing edges
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.1, 4), mats.swordStone);
  tip.rotation.set(Math.PI, Math.PI / 4, 0); tip.scale.set(1, 1, 0.22); tip.position.set(0, -4.42, 0); sword.add(tip);
  const tipEdgeL = box(0.07, 0.95, 0.16, mats.swordEdge, -0.2, -4.42, 0); sword.add(tipEdgeL);
  const tipEdgeR = box(0.07, 0.95, 0.16, mats.swordEdge, 0.2, -4.42, 0); sword.add(tipEdgeR);
  sword.add(box(0.06, 0.9, 0.15, mats.runeGlow, 0, -4.42, 0));
  const swordGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffb060, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
  swordGlow.scale.set(2.2, 5.2, 1); swordGlow.position.set(0, -2.3, 0); sword.add(swordGlow);

  // ---- tattered back cloak: two swaying groups of layered strips
  function cloakGroup(side, topY, strips) {
    const g = new THREE.Group(); g.position.set(side * 0.5, topY, -0.8);
    for (const [ox, w, h, dz, mat, tilt] of strips) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      strip.position.set(ox, -h / 2, dz); strip.rotation.x = tilt;
      g.add(strip);
      const hem = box(w * 0.92, 0.05, 0.03, mats.goldDim, ox, -h + 0.06, dz + 0.02); g.add(hem);
    }
    inner.add(g);
    return g;
  }
  const bannerL = cloakGroup(-1, 4.6, [
    [-0.12, 0.62, 2.7, 0.0, mats.cloth, 0.05],
    [-0.44, 0.42, 2.2, -0.05, mats.clothDark, 0.1],
    [0.2, 0.36, 1.8, -0.03, mats.cloth, 0.07],
  ]);
  const bannerR = cloakGroup(1, 4.62, [
    [0.12, 0.62, 2.45, 0.0, mats.clothDark, 0.06],
    [0.44, 0.4, 2.0, -0.05, mats.cloth, 0.1],
    [-0.18, 0.34, 1.7, -0.03, mats.clothDark, 0.05],
  ]);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.0, 5.0),
    new THREE.MeshBasicMaterial({ map: tex.glow, color: 0x000000, transparent: true, opacity: 0.72, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.renderOrder = 1;

  return {
    root, body, inner, torso, head, armL, armR, handR, sword, swordGlow, legL, legR, headBase: 4.82,
    eyeL, eyeR, eyeGlowL, eyeGlowR, sigil, sigilRing, coreRingA, coreRingB, coreRingC, coreRings: [coreRingA, coreRingB, coreRingC],
    core, coreGlow, shards, gaps, bannerL, bannerR, shadow, mats,
  };
}

// ================================================================== PLAYER X-RAY SILHOUETTE (v2.1 camera occlusion, method ①)
// A lightweight amber echo of the Fallen that draws on top of everything (depthTest off) only while the
// camera→player sight line is blocked by a pillar, a wall or the Warden. Each echoed part is a sibling of
// the mesh it copies, so it inherits every pose animation for free; only the major shapes are echoed
// (small trims, rivets and glyphs are skipped to keep the pass cheap). Two layers: an additive back-face
// rim (scaled 1.12, drawn first) and a soft amber fill, both with depthTest/depthWrite off and a high
// renderOrder so the echo reads through the faded column.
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
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingSphere || g.boundingSphere.radius < 0.115) return;
    sources.push(o);
  });
  for (const src of sources) {
    const f = new THREE.Mesh(src.geometry, fillMat);
    f.position.copy(src.position); f.quaternion.copy(src.quaternion); f.scale.copy(src.scale);
    f.renderOrder = 19; f.visible = false; f.frustumCulled = false;
    src.parent.add(f); fill.push(f);
    const r = new THREE.Mesh(src.geometry, rimMat);
    r.position.copy(src.position); r.quaternion.copy(src.quaternion);
    r.scale.copy(src.scale).multiplyScalar(1.12);
    r.renderOrder = 18; r.visible = false; r.frustumCulled = false;
    src.parent.add(r); rim.push(r);
  }
  // world-space verlet cape panel: shares the simulated geometry, fill layer only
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
