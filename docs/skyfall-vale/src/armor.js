// Skyfall Vale v2.2 — procedural plate armour bound to the 65-bone enemy rigs.
// The GLBs (boss_warden.glb / sentinel_knight.glb, built by tools/prep_armored.py) supply the skinned body,
// the 65-joint skeleton and the Universal Animation Library clips; everything a knight wears on top —
// horned helm, pauldrons, cuirass, faulds, tattered cape, greatsword, shield — is generated here and
// rigidly attached to the bones (Head, upperarm_*, spine_03, pelvis, hand_r, lowerarm_l) so it swings
// with the real skeletal animation.
import * as THREE from 'three';

const TAU = Math.PI * 2;

function std(color, roughness, metalness, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = false;
  return m;
}

// tapered tube along a Catmull-Rom curve — horns, crown spikes, quillons
function taperedTube(points, r0, r1, mat, { segs = 16, radial = 8, power = 0.85 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const r = Math.max(0.001, r0 + (r1 - r0) * Math.pow(t, power));
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(p.x + r * (ca * N.x + sa * B.x), p.y + r * (ca * N.y + sa * B.y), p.z + r * (ca * N.z + sa * B.z));
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + (j + 1) % radial, c = (i + 1) * radial + j, d = (i + 1) * radial + (j + 1) % radial;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

// Attach an object authored in rig-local bind space (facing +Z, feet at y = 0) to a bone, keeping its pose.
function attachToBone(rig, boneName, obj) {
  rig.updateMatrixWorld(true);
  rig.add(obj);
  obj.updateMatrixWorld(true);
  const bone = rig.getObjectByName(boneName);
  if (!bone) { rig.remove(obj); return null; }
  bone.attach(obj);          // Object3D.attach keeps the object's current world transform
  return obj;
}

// Grip frame of hand_r in the bind pose: +Y runs from the knuckles to the pinky side (pommel),
// the blade leaves on the index side (-Y), the edge direction follows the palm.
export function handGrip(rig, side = 'r') {
  const wp = (n) => rig.getObjectByName(n).getWorldPosition(new THREE.Vector3());
  const hand = rig.getObjectByName('hand_' + side);
  const F = wp('middle_01_' + side).sub(wp('hand_' + side)).normalize();
  const I = wp('index_01_' + side).sub(wp('pinky_01_' + side)).normalize();
  const Y = I.clone().negate();
  const X = F.clone().sub(Y.clone().multiplyScalar(F.dot(Y))).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
  const qWorld = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  const qHand = new THREE.Quaternion(); hand.getWorldQuaternion(qHand);
  return { hand, q: qHand.invert().multiply(qWorld) };
}

// Sword blade silhouette extruded to a flat diamond-ish plate (blade runs down the -Y axis from y = 0)
function bladeGeo(L, w, t) {
  const hw = w / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-hw, 0.0);
  sh.lineTo(-hw * 1.08, -0.09);
  sh.lineTo(-hw * 0.82, -L * 0.58);
  sh.lineTo(0, -L);
  sh.lineTo(hw * 0.82, -L * 0.58);
  sh.lineTo(hw * 1.08, -0.09);
  sh.lineTo(hw, 0.0);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -t / 2);
  return g;
}

// Subdivided hanging cape with a tattered hem. Vertices are displaced every frame for cloth-like sway.
function buildCape(mat, { topW = 0.52, botW = 0.96, topY = 1.52, botY = 0.22, cols = 8, rows = 14, zTop = -0.135, zBot = -0.235 } = {}) {
  const n = (cols + 1) * (rows + 1);
  const base = new Float32Array(n * 3);
  const pos = new Float32Array(n * 3);
  const idx = [];
  // deterministic ragged hem depths
  const rag = [0.10, 0.03, 0.14, 0.06, 0.12, 0.02, 0.16, 0.05, 0.11];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols - 0.5;
      const w = topW + (botW - topW) * Math.pow(t, 1.25);
      let y = topY + (botY - topY) * t;
      if (r === rows) y += rag[c % rag.length];
      if (r === rows - 1) y += rag[(c + 3) % rag.length] * 0.35;
      const x = u * w;
      // slight shoulder rounding at the top rows
      const z = zTop + (zBot - zTop) * t - 0.05 * Math.sin(t * Math.PI);
      const k = (r * (cols + 1) + c) * 3;
      base[k] = x; base[k + 1] = y - 0.03 * Math.abs(u) * (1 - t) * 3; base[k + 2] = z;
      pos[k] = x; pos[k + 1] = base[k + 1]; pos[k + 2] = z;
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true; m.frustumCulled = false;
  const update = (time) => {
    const p = geo.attributes.position.array;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      for (let c = 0; c <= cols; c++) {
        const k = (r * (cols + 1) + c) * 3;
        const u = base[k];
        p[k] = base[k] + Math.sin(time * 1.7 + t * 3.1 + u * 2.5) * 0.025 * t;
        p[k + 1] = base[k + 1];
        p[k + 2] = base[k + 2] - (0.028 + 0.03 * Math.sin(time * 2.3 + t * 4.2 + u * 3.2)) * t * t - 0.02 * t * Math.sin(time * 1.1 + u * 4.0);
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return { mesh: m, update };
}

// ══════════════════════════════════════════════════════════════════════════════
// THE ANCIENT WARDEN — blackened plate, gold trim, great horned helm, tattered crimson cape, greatsword
// ══════════════════════════════════════════════════════════════════════════════
export function buildWardenArmor(rig) {
  const P = {
    steel: std(0x76808f, 0.40, 0.32),
    dark: std(0x353b47, 0.50, 0.30, { side: THREE.DoubleSide }),
    gold: std(0xc2933f, 0.36, 0.50, { emissive: 0x3a2200, emissiveIntensity: 0.45 }),
    horn: std(0xa39478, 0.62, 0.08),
    cloth: std(0x5c121b, 0.95, 0.0, { side: THREE.DoubleSide }),
    leather: std(0x2b1e15, 0.9, 0.0),
    ember: std(0x1c0e06, 0.5, 0.0, { emissive: 0xff7c24, emissiveIntensity: 2.2 }),
  };

  // ── horned war helm ──
  const helm = new THREE.Group();
  helm.add(mesh(new THREE.SphereGeometry(0.135, 24, 16, 0, TAU, 0, Math.PI * 0.60), P.steel, 0, 1.705, 0.0, 0, 0, 0, 1.0, 1.16, 1.06));
  helm.add(mesh(new THREE.CylinderGeometry(0.134, 0.146, 0.21, 20, 1, true, -1.02, 2.04), P.steel, 0, 1.635, 0.0));
  helm.add(mesh(new THREE.CylinderGeometry(0.118, 0.102, 0.075, 16, 1, true, -1.0, 2.0), P.dark, 0, 1.548, 0.004));
  helm.add(mesh(new THREE.BoxGeometry(0.026, 0.175, 0.04), P.gold, 0, 1.655, 0.143));
  for (const s of [-1, 1]) {
    helm.add(mesh(new THREE.BoxGeometry(0.06, 0.018, 0.032), P.ember, s * 0.048, 1.714, 0.131, 0, s * -0.30, s * 0.13));
  }
  helm.add(mesh(new THREE.TorusGeometry(0.140, 0.015, 8, 28), P.gold, 0, 1.752, 0.0, Math.PI / 2, 0, 0, 1.0, 1.06, 1.0));
  for (const ang of [-2.55, -1.95, -1.3, 1.3, 1.95, 2.55]) {
    const sx = Math.sin(ang) * 0.140, sz = Math.cos(ang) * 0.140 * 1.05;
    helm.add(taperedTube([[sx, 1.756, sz], [sx * 1.22, 1.80, sz * 1.22], [sx * 1.34, 1.89, sz * 1.34]], 0.019, 0.003, P.gold, { segs: 6, radial: 6 }));
  }
  for (const s of [-1, 1]) {
    helm.add(taperedTube([
      [s * 0.112, 1.735, 0.0], [s * 0.20, 1.775, 0.005], [s * 0.278, 1.885, 0.02], [s * 0.275, 2.02, 0.04], [s * 0.225, 2.125, 0.075],
    ], 0.047, 0.006, P.horn, { segs: 18, radial: 9 }));
    helm.add(mesh(new THREE.TorusGeometry(0.048, 0.014, 6, 14), P.gold, s * 0.130, 1.738, 0.0, 0, 0, s * -1.05));
  }
  attachToBone(rig, 'Head', helm);

  // ── layered pauldrons with an upward spike (one per upper arm) ──
  for (const s of [-1, 1]) {
    const pa = new THREE.Group();
    pa.add(mesh(new THREE.SphereGeometry(0.152, 20, 12, 0, TAU, 0, Math.PI * 0.60), P.steel, s * 0.268, 1.512, -0.02, 0, 0, 0, 1.18, 0.72, 1.20));
    pa.add(mesh(new THREE.SphereGeometry(0.132, 18, 10, 0, TAU, 0, Math.PI * 0.52), P.dark, s * 0.318, 1.42, -0.02, 0, 0, s * 0.40, 1.14, 0.62, 1.16));
    pa.add(mesh(new THREE.TorusGeometry(0.176, 0.017, 8, 24), P.gold, s * 0.268, 1.472, -0.02, Math.PI / 2, 0, 0, 1.0, 1.2, 1.0));
    pa.add(taperedTube([[s * 0.275, 1.55, -0.02], [s * 0.32, 1.66, -0.02], [s * 0.35, 1.775, -0.02]], 0.042, 0.004, P.steel, { segs: 10, radial: 8 }));
    pa.add(mesh(new THREE.TorusGeometry(0.045, 0.013, 6, 12), P.gold, s * 0.278, 1.558, -0.02, 0, 0, s * -0.30));
    attachToBone(rig, s > 0 ? 'upperarm_l' : 'upperarm_r', pa);
  }

  // ── thigh plates (cuisses) over the front of each thigh ──
  for (const s of [-1, 1]) {
    const th = new THREE.Group();
    th.add(mesh(new THREE.CylinderGeometry(0.096, 0.080, 0.34, 14, 1, true, -1.28, 2.56), P.steel, s * 0.114, 0.835, -0.034, 0, 0, 0, 1.0, 1.0, 0.95));
    th.add(mesh(new THREE.TorusGeometry(0.096, 0.012, 6, 16, 2.56), P.gold, s * 0.114, 1.003, -0.034, Math.PI / 2, 0, 1.85, 1.0, 0.95, 1.0));
    attachToBone(rig, s > 0 ? 'thigh_l' : 'thigh_r', th);
  }

  // ── cuirass, gorget, ember core ──
  const torso = new THREE.Group();
  torso.add(mesh(new THREE.SphereGeometry(0.19, 24, 16, 0.18, Math.PI - 0.36, 0.50, 1.42), P.steel, 0, 1.285, 0.0, 0, 0, 0, 1.06, 1.32, 1.0));
  torso.add(mesh(new THREE.SphereGeometry(0.19, 24, 16, Math.PI + 0.20, Math.PI - 0.40, 0.52, 1.38), P.dark, 0, 1.285, 0.0, 0, 0, 0, 1.0, 1.28, 0.86));
  torso.add(mesh(new THREE.CylinderGeometry(0.112, 0.154, 0.11, 18, 1, true), P.dark, 0, 1.505, -0.005));
  torso.add(mesh(new THREE.TorusGeometry(0.114, 0.014, 8, 24), P.gold, 0, 1.558, -0.005, Math.PI / 2, 0, 0));
  torso.add(mesh(new THREE.BoxGeometry(0.032, 0.30, 0.05), P.gold, 0, 1.345, 0.165, 0.10));
  torso.add(mesh(new THREE.TorusGeometry(0.078, 0.016, 8, 24), P.gold, 0, 1.415, 0.176));
  torso.add(mesh(new THREE.OctahedronGeometry(0.056, 0), P.ember, 0, 1.415, 0.192));
  // pectoral trims
  for (const s of [-1, 1]) torso.add(mesh(new THREE.BoxGeometry(0.10, 0.022, 0.03), P.gold, s * 0.105, 1.46, 0.130, 0.25, s * 0.5, s * 0.42));
  attachToBone(rig, 'spine_03', torso);

  // ── waist lames (follow the lower spine) ──
  const waist = new THREE.Group();
  waist.add(mesh(new THREE.CylinderGeometry(0.170, 0.188, 0.15, 20, 1, true), P.dark, 0, 1.125, -0.005, 0, 0, 0, 1.0, 1.0, 0.82));
  waist.add(mesh(new THREE.TorusGeometry(0.187, 0.014, 6, 24), P.gold, 0, 1.058, -0.005, Math.PI / 2, 0, 0, 1.0, 0.82, 1.0));
  attachToBone(rig, 'spine_02', waist);

  // ── belt + flared fauld skirt + tassets (pelvis) ──
  const hips = new THREE.Group();
  hips.add(mesh(new THREE.CylinderGeometry(0.19, 0.272, 0.34, 22, 1, true), P.steel, 0, 0.86, -0.01, 0, 0, 0, 1.0, 1.0, 0.84));
  hips.add(mesh(new THREE.TorusGeometry(0.272, 0.019, 8, 30), P.gold, 0, 0.692, -0.01, Math.PI / 2, 0, 0, 1.0, 0.84, 1.0));
  hips.add(mesh(new THREE.TorusGeometry(0.192, 0.03, 8, 26), P.leather, 0, 1.035, -0.01, Math.PI / 2, 0, 0, 1.0, 0.84, 1.0));
  hips.add(mesh(new THREE.BoxGeometry(0.10, 0.085, 0.045), P.gold, 0, 1.035, 0.158));
  hips.add(mesh(new THREE.BoxGeometry(0.15, 0.30, 0.03), P.dark, 0, 0.76, 0.205, 0.10));
  hips.add(mesh(new THREE.BoxGeometry(0.10, 0.115, 0.036), P.gold, 0, 0.80, 0.215, 0.10));
  attachToBone(rig, 'pelvis', hips);

  // ── tattered cape hanging from the upper back ──
  const cape = buildCape(P.cloth);
  attachToBone(rig, 'spine_03', cape.mesh);
  cape.mesh.position.x += 0; // (already in rig space, attach keeps it)

  // ── greatsword in the right hand ──
  const sword = new THREE.Group();
  sword.add(mesh(bladeGeo(1.18, 0.17, 0.032), P.steel, 0, -0.06, 0));
  sword.add(mesh(new THREE.BoxGeometry(0.024, 0.80, 0.038), P.ember, 0, -0.52, 0));
  sword.add(mesh(new THREE.BoxGeometry(0.46, 0.055, 0.078), P.gold, 0, -0.045, 0));
  for (const s of [-1, 1]) {
    sword.add(taperedTube([[s * 0.22, -0.045, 0], [s * 0.272, -0.10, 0], [s * 0.29, -0.20, 0]], 0.024, 0.004, P.gold, { segs: 8, radial: 7 }));
  }
  sword.add(mesh(new THREE.CylinderGeometry(0.028, 0.033, 0.21, 10), P.leather, 0, 0.065, 0));
  sword.add(mesh(new THREE.SphereGeometry(0.05, 12, 8), P.gold, 0, 0.185, 0));
  sword.add(taperedTube([[0, 0.20, 0], [0, 0.27, 0], [0, 0.32, 0]], 0.03, 0.004, P.gold, { segs: 5, radial: 7 }));
  const bladeTip = new THREE.Object3D(); bladeTip.position.set(0, -0.06 - 1.18, 0); sword.add(bladeTip);
  const bladeBase = new THREE.Object3D(); bladeBase.position.set(0, -0.10, 0); sword.add(bladeBase);
  const grip = handGrip(rig, 'r');
  sword.quaternion.copy(grip.q);
  grip.hand.add(sword);

  // chest anchor for the aura sprite / glow light (follows the cuirass)
  const chestAnchor = new THREE.Object3D();
  chestAnchor.position.set(0, 1.415, 0.20);
  attachToBone(rig, 'spine_03', chestAnchor);

  return {
    mats: [P.steel, P.dark, P.leather, P.cloth],
    glowMats: [{ mat: P.gold, base: 0.45 }, { mat: P.ember, base: 2.2 }],
    bladeTip, bladeBase, cape, chestAnchor,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// STONE SENTINEL — weathered bronze plate, cyan-lit visor, round shield, arming sword
// ══════════════════════════════════════════════════════════════════════════════
export function buildSentinelArmor(rig) {
  const P = {
    bronze: std(0xa8905f, 0.44, 0.32),
    dark: std(0x4c4434, 0.55, 0.30, { side: THREE.DoubleSide }),
    trim: std(0xd0aa60, 0.38, 0.50, { emissive: 0x2a1d05, emissiveIntensity: 0.35 }),
    cloth: std(0x1d3f50, 0.92, 0.0, { side: THREE.DoubleSide }),
    leather: std(0x2b1e15, 0.9, 0.0),
    steel: std(0x9aa3b0, 0.32, 0.55),
    cyan: std(0x06161c, 0.5, 0.0, { emissive: 0x62d8ff, emissiveIntensity: 2.0 }),
  };

  // ── great helm with a sagittal crest and cyan eye slits ──
  const helm = new THREE.Group();
  helm.add(mesh(new THREE.SphereGeometry(0.128, 22, 14, 0, TAU, 0, Math.PI * 0.60), P.bronze, 0, 1.70, 0.0, 0, 0, 0, 1.0, 1.16, 1.05));
  helm.add(mesh(new THREE.CylinderGeometry(0.126, 0.135, 0.16, 18, 1, true, -1.05, 2.1), P.bronze, 0, 1.62, 0.0));
  helm.add(mesh(new THREE.BoxGeometry(0.026, 0.095, 0.27), P.trim, 0, 1.795, -0.005));
  helm.add(mesh(new THREE.BoxGeometry(0.024, 0.15, 0.032), P.dark, 0, 1.655, 0.134));
  for (const s of [-1, 1]) {
    helm.add(mesh(new THREE.BoxGeometry(0.056, 0.017, 0.03), P.cyan, s * 0.045, 1.708, 0.124, 0, s * -0.30, s * 0.13));
  }
  helm.add(mesh(new THREE.TorusGeometry(0.133, 0.013, 8, 26), P.trim, 0, 1.744, 0.0, Math.PI / 2, 0, 0, 1.0, 1.05, 1.0));
  helm.add(mesh(new THREE.CylinderGeometry(0.112, 0.098, 0.07, 16, 1, true, -1.0, 2.0), P.dark, 0, 1.548, 0.004));
  attachToBone(rig, 'Head', helm);

  // ── bronze pauldrons ──
  for (const s of [-1, 1]) {
    const pa = new THREE.Group();
    pa.add(mesh(new THREE.SphereGeometry(0.132, 18, 10, 0, TAU, 0, Math.PI * 0.58), P.bronze, s * 0.248, 1.50, -0.02, 0, 0, 0, 1.14, 0.72, 1.16));
    pa.add(mesh(new THREE.SphereGeometry(0.112, 16, 8, 0, TAU, 0, Math.PI * 0.50), P.dark, s * 0.294, 1.415, -0.02, 0, 0, s * 0.40, 1.12, 0.6, 1.12));
    pa.add(mesh(new THREE.TorusGeometry(0.150, 0.015, 8, 22), P.trim, s * 0.248, 1.462, -0.02, Math.PI / 2, 0, 0, 1.0, 1.15, 1.0));
    attachToBone(rig, s > 0 ? 'upperarm_l' : 'upperarm_r', pa);
  }

  // ── thigh plates (cuisses) ──
  for (const s of [-1, 1]) {
    const th = new THREE.Group();
    th.add(mesh(new THREE.CylinderGeometry(0.088, 0.074, 0.28, 12, 1, true, -1.28, 2.56), P.bronze, s * 0.114, 0.855, -0.034, 0, 0, 0, 1.0, 1.0, 0.95));
    attachToBone(rig, s > 0 ? 'thigh_l' : 'thigh_r', th);
  }

  // ── cuirass with cyan sigil ──
  const torso = new THREE.Group();
  torso.add(mesh(new THREE.SphereGeometry(0.175, 22, 14, 0.18, Math.PI - 0.36, 0.50, 1.42), P.bronze, 0, 1.29, 0.0, 0, 0, 0, 1.02, 1.28, 0.92));
  torso.add(mesh(new THREE.SphereGeometry(0.175, 22, 14, Math.PI + 0.20, Math.PI - 0.40, 0.52, 1.38), P.dark, 0, 1.29, 0.0, 0, 0, 0, 1.0, 1.26, 0.86));
  torso.add(mesh(new THREE.CylinderGeometry(0.104, 0.142, 0.10, 18, 1, true), P.dark, 0, 1.505, -0.005));
  torso.add(mesh(new THREE.TorusGeometry(0.106, 0.012, 8, 22), P.trim, 0, 1.555, -0.005, Math.PI / 2, 0, 0));
  torso.add(mesh(new THREE.TorusGeometry(0.066, 0.014, 8, 22), P.cyan, 0, 1.40, 0.160));
  torso.add(mesh(new THREE.OctahedronGeometry(0.042, 0), P.cyan, 0, 1.40, 0.172));
  torso.add(mesh(new THREE.BoxGeometry(0.026, 0.26, 0.04), P.trim, 0, 1.335, 0.156, 0.10));
  attachToBone(rig, 'spine_03', torso);

  const waist = new THREE.Group();
  waist.add(mesh(new THREE.CylinderGeometry(0.158, 0.172, 0.13, 18, 1, true), P.dark, 0, 1.13, -0.005, 0, 0, 0, 1.0, 1.0, 0.82));
  waist.add(mesh(new THREE.TorusGeometry(0.172, 0.012, 6, 22), P.trim, 0, 1.068, -0.005, Math.PI / 2, 0, 0, 1.0, 0.82, 1.0));
  attachToBone(rig, 'spine_02', waist);

  // ── fauld skirt + tabard ──
  const hips = new THREE.Group();
  hips.add(mesh(new THREE.CylinderGeometry(0.172, 0.232, 0.26, 20, 1, true), P.bronze, 0, 0.89, -0.01, 0, 0, 0, 1.0, 1.0, 0.84));
  hips.add(mesh(new THREE.TorusGeometry(0.232, 0.016, 8, 26), P.trim, 0, 0.762, -0.01, Math.PI / 2, 0, 0, 1.0, 0.84, 1.0));
  hips.add(mesh(new THREE.TorusGeometry(0.174, 0.026, 8, 24), P.leather, 0, 1.035, -0.01, Math.PI / 2, 0, 0, 1.0, 0.84, 1.0));
  hips.add(mesh(new THREE.BoxGeometry(0.085, 0.07, 0.04), P.trim, 0, 1.035, 0.142));
  hips.add(mesh(new THREE.BoxGeometry(0.17, 0.36, 0.02), P.cloth, 0, 0.80, 0.176, 0.06));
  hips.add(mesh(new THREE.OctahedronGeometry(0.04, 0), P.cyan, 0, 0.84, 0.192, 0.06));
  attachToBone(rig, 'pelvis', hips);

  // ── round shield strapped to the left forearm ──
  const shield = new THREE.Group();
  shield.add(mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.032, 30), P.bronze, 0, 0, 0));
  shield.add(mesh(new THREE.TorusGeometry(0.335, 0.022, 8, 32), P.trim, 0, 0.008, 0, Math.PI / 2, 0, 0));
  shield.add(mesh(new THREE.SphereGeometry(0.078, 14, 8, 0, TAU, 0, Math.PI / 2), P.trim, 0, 0.016, 0));
  for (let i = 0; i < 4; i++) shield.add(mesh(new THREE.BoxGeometry(0.034, 0.026, 0.62), P.trim, 0, 0.012, 0, 0, (i * Math.PI) / 4, 0));
  shield.add(mesh(new THREE.TorusGeometry(0.115, 0.014, 8, 24), P.cyan, 0, 0.022, 0, Math.PI / 2, 0, 0));
  shield.add(mesh(new THREE.OctahedronGeometry(0.045, 0), P.cyan, 0, 0.04, 0));
  shield.add(mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 14), P.leather, 0, -0.035, 0, Math.PI / 2, 0, 0));
  // position on the outer side of the left forearm in the bind pose (arm along +X, back of forearm = +Y)
  const sg = new THREE.Group();
  sg.add(shield);
  shield.position.set(0.60, 1.46 + 0.075, -0.065);
  attachToBone(rig, 'lowerarm_l', sg);

  // ── arming sword in the right hand ──
  const sword = new THREE.Group();
  sword.add(mesh(bladeGeo(0.80, 0.095, 0.022), P.steel, 0, -0.04, 0));
  sword.add(mesh(new THREE.BoxGeometry(0.016, 0.52, 0.026), P.cyan, 0, -0.34, 0));
  sword.add(mesh(new THREE.BoxGeometry(0.26, 0.04, 0.055), P.trim, 0, -0.03, 0));
  sword.add(mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.16, 10), P.leather, 0, 0.055, 0));
  sword.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), P.trim, 0, 0.15, 0));
  const bladeTip = new THREE.Object3D(); bladeTip.position.set(0, -0.04 - 0.80, 0); sword.add(bladeTip);
  const bladeBase = new THREE.Object3D(); bladeBase.position.set(0, -0.07, 0); sword.add(bladeBase);
  const grip = handGrip(rig, 'r');
  sword.quaternion.copy(grip.q);
  grip.hand.add(sword);

  const chestAnchor = new THREE.Object3D();
  chestAnchor.position.set(0, 1.40, 0.18);
  attachToBone(rig, 'spine_03', chestAnchor);

  return {
    mats: [P.bronze, P.dark, P.leather, P.cloth],
    glowMats: [{ mat: P.trim, base: 0.35 }, { mat: P.cyan, base: 2.0 }],
    bladeTip, bladeBase, cape: null, chestAnchor,
  };
}
