// v5.0 — procedural dark-fantasy plate armour, generated at runtime on the bind pose (T-pose, facing +Z,
// feet at y = 0) of the 65-bone Quaternius skeleton, then merged per material into SkinnedMeshes that share
// the rig's THREE.Skeleton. Every plate is weighted to the bone that carries it (helm→Head, cuirass→spine_03,
// pauldron→upperarm_*, poleyn→calf_*, …) and the cape is smoothly weighted across spine_03 → spine_02 →
// pelvis → thighs, so the whole outfit deforms on the GPU with the Universal Animation Library clips and the
// procedural combat clips in v5anim.js.
//
// Player  — THE FALLEN (ASHEN VANGUARD): cold blackened steel, tarnished gold trim, ivory-blue visor glow,
//           round gothic shield on the left forearm, a long greatsword in the right hand, ash-crimson cape.
// Boss    — THE PILLAR WARDEN: colossal black iron, molten gold trim, huge curved crown-horns, spiked
//           pauldrons, ember core sigil, tattered crimson cape, a 4-metre rune greatsword.
import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;

function T(geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(p[0], p[1], p[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ')),
    new THREE.Vector3(s[0], s[1], s[2]));
  geo.applyMatrix4(m);
  return geo;
}

/** surface of revolution around Y from a [radius, y] profile (then z-scaled to an oval torso) */
function lathe(profile, segs = 26, zScale = 1.0, p = [0, 0, 0]) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y));
  const g = new THREE.LatheGeometry(pts, segs);
  return T(g, p, [0, 0, 0], [1, 1, zScale]);
}

/** tapered tube along a Catmull-Rom curve — horns, spikes, quillons, crown points */
function taperedTube(points, r0, r1, { segs = 12, radial = 7, power = 0.85 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const pt = curve.getPointAt(t);
    const r = Math.max(0.001, r0 + (r1 - r0) * Math.pow(t, power));
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(pt.x + r * (ca * N.x + sa * B.x), pt.y + r * (ca * N.y + sa * B.y), pt.z + r * (ca * N.z + sa * B.z));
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
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** sword blade silhouette extruded to a flat diamond-ish plate (blade runs down -Y from y = 0) */
function bladeGeo(L, w, t) {
  const hw = w / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-hw, 0.0);
  sh.lineTo(-hw * 1.08, -0.10);
  sh.lineTo(-hw * 0.86, -L * 0.60);
  sh.lineTo(-hw * 0.55, -L * 0.86);
  sh.lineTo(0, -L);
  sh.lineTo(hw * 0.55, -L * 0.86);
  sh.lineTo(hw * 0.86, -L * 0.60);
  sh.lineTo(hw * 1.08, -0.10);
  sh.lineTo(hw, 0.0);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: true, bevelThickness: t * 0.45, bevelSize: t * 0.6, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -t / 2);
  return g;
}

/** Tattered hanging cape in bind space, smoothly weighted: spine_03 → spine_02 → pelvis → thigh_l/r. */
function capeGeo({ topW = 0.46, botW = 0.86, topY = 1.47, botY = 0.20, cols = 10, rows = 16, zTop = -0.15, zBot = -0.30, rag = null }) {
  const rnd = rag || [0.12, 0.04, 0.17, 0.07, 0.14, 0.03, 0.19, 0.06, 0.13, 0.05, 0.16];
  const n = (cols + 1) * (rows + 1);
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const idx = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols - 0.5;
      const w = topW + (botW - topW) * Math.pow(t, 1.25);
      let y = topY + (botY - topY) * t;
      if (r === rows) y += rnd[c % rnd.length];
      if (r === rows - 1) y += rnd[(c + 3) % rnd.length] * 0.35;
      const x = u * w;
      // shoulders rounding + gentle back sweep
      const z = zTop + (zBot - zTop) * t - 0.05 * Math.sin(t * Math.PI) - 0.03 * Math.cos(u * Math.PI * 1.2) * t;
      const k = (r * (cols + 1) + c) * 3;
      pos[k] = x; pos[k + 1] = y - 0.05 * Math.abs(u) * (1 - t) * 2.2; pos[k + 2] = z;
      uv[(r * (cols + 1) + c) * 2] = c / cols; uv[(r * (cols + 1) + c) * 2 + 1] = 1 - t;
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  // per-vertex weights [spine_03, spine_02, pelvis, thigh_l, thigh_r]
  const weights = new Float32Array(n * 5);
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols - 0.5;
      const k = r * (cols + 1) + c;
      // vertical chain: top on the upper back (spine_03), then lower spine, then pelvis, then the legs
      const a = clamp01(1 - t / 0.22);                       // spine_03
      const b = clamp01(1 - Math.abs(t - 0.30) / 0.22);      // spine_02
      const cW = clamp01(1 - Math.abs(t - 0.52) / 0.26);     // pelvis
      const dW = clamp01((t - 0.58) / 0.42) * clamp01(Math.abs(u) * 2.4 - 0.25);  // legs at the hem, outer columns
      let sum = a + b * 0.85 + cW * 0.9 + dW;
      if (sum <= 1e-5) { weights[k * 5 + 2] = 1; continue; }
      weights[k * 5] = a / sum;
      weights[k * 5 + 1] = (b * 0.85) / sum;
      weights[k * 5 + 2] = (cW * 0.9) / sum;
      // split the leg share between thigh_l (+x) and thigh_r (-x) with a soft centre blend
      const side = clamp01(0.5 + u * 4.0);
      weights[k * 5 + 3] = (dW / sum) * side;
      weights[k * 5 + 4] = (dW / sum) * (1 - side);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, weights, cols, rows, n };
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

// ============================================================================================ palette
function makeMats(kind) {
  const std = (color, roughness, metalness, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  if (kind === 'warden') {
    return {
      steel: std(0x23262e, 0.44, 0.78, { envMapIntensity: 0.9 }),        // blackened iron
      dark: std(0x14151a, 0.62, 0.55, { envMapIntensity: 0.7 }),
      gold: std(0xc79a45, 0.34, 0.86, { emissive: 0x3a2200, emissiveIntensity: 0.55 }),   // molten gold trim
      cloth: std(0x5a1216, 0.94, 0.0, { side: THREE.DoubleSide }),
      leather: std(0x1c1410, 0.9, 0.0),
      ember: std(0x1c0e06, 0.5, 0.0, { emissive: 0xff8a2a, emissiveIntensity: 3.0 }),
      horn: std(0x3a332a, 0.52, 0.35),
    };
  }
  return {
    steel: std(0x59637a, 0.38, 0.82, { envMapIntensity: 1.0 }),          // cold blue-grey steel
    dark: std(0x262b37, 0.56, 0.6, { envMapIntensity: 0.8 }),
    gold: std(0xb5975a, 0.33, 0.88, { emissive: 0x1d1505, emissiveIntensity: 0.35 }),
    cloth: std(0x3d1a1c, 0.95, 0.0, { side: THREE.DoubleSide }),        // ash-crimson cape
    leather: std(0x221913, 0.9, 0.0),
    ember: std(0x0b1418, 0.5, 0.0, { emissive: 0x8fd8ff, emissiveIntensity: 2.6 }),   // cold ivory-blue visor
    horn: std(0x6c6a68, 0.5, 0.4),
  };
}

// ============================================================================================ armour builder
/**
 * @param {THREE.Skeleton} skeleton
 * @param {Object<string, number>} boneIndex
 * @param {THREE.Object3D} armature the node the outfit SkinnedMeshes live under ('Armature')
 * @param {string} kind 'fallen' | 'warden'
 */
export function buildKnightArmor(skeleton, boneIndex, armature, kind) {
  const M = makeMats(kind);
  const warden = kind === 'warden';
  const parts = [];      // { geo, bone, mat }  rigid plate pieces
  const add = (geo, bone, mat) => {
    // normalise: keep position / normal / uv / index only
    const g = geo.index ? geo : geo;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.index) { const n = g.attributes.position.count; const a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = i; g.setIndex(new THREE.BufferAttribute(a, 1)); }
    parts.push({ geo: g, bone, mat });
  };
  const s3 = (v) => [v, v, v];

  // ────────────────────────────────────────────────────────────── HELM (Head)
  if (warden) {
    // crown-horned sugarloaf great helm
    add(lathe([[0.176, 1.505], [0.188, 1.545], [0.194, 1.615], [0.190, 1.675], [0.180, 1.74], [0.158, 1.805], [0.118, 1.865], [0.060, 1.905], [0.0, 1.915]], 26, 1.10, [0, 0, -0.015]), 'Head', 'steel');
    add(T(new THREE.CylinderGeometry(0.198, 0.196, 0.085, 26, 1, true), [0, 1.702, -0.015], [0, 0, 0], [1, 1, 1.08]), 'Head', 'dark');      // visor band
    add(T(new THREE.BoxGeometry(0.038, 0.30, 0.05), [0, 1.64, 0.196]), 'Head', 'gold');                                                // nasal keel
    for (const s of [-1, 1]) {
      add(T(new THREE.BoxGeometry(0.074, 0.022, 0.03), [s * 0.056, 1.705, 0.196], [0, s * -0.24, s * 0.10]), 'Head', 'ember');           // burning eye slit
      add(T(new THREE.BoxGeometry(0.016, 0.05, 0.02), [s * 0.028, 1.652, 0.200]), 'Head', 'dark');
      add(T(taperedTube([[s * 0.155, 1.715, -0.02], [s * 0.285, 1.79, -0.005], [s * 0.41, 1.955, 0.03], [s * 0.405, 2.15, 0.08], [s * 0.32, 2.29, 0.13]], 0.062, 0.007, { segs: 18, radial: 9 })), 'Head', 'horn');
      add(T(new THREE.TorusGeometry(0.058, 0.015, 6, 14), [s * 0.172, 1.72, -0.018], [0, 0, s * -1.05]), 'Head', 'gold');
      add(T(new THREE.TorusGeometry(0.038, 0.012, 6, 12), [s * 0.182, 1.716, -0.018], [0, 0, s * -0.38]), 'Head', 'gold');
    }
    add(T(new THREE.TorusGeometry(0.200, 0.015, 8, 28), [0, 1.740, -0.015], [Math.PI / 2, 0, 0], [1, 1.08, 1]), 'Head', 'gold');
    for (const a2 of [-2.55, -2.08, -1.6, 1.6, 2.08, 2.55]) {
      const sx = Math.sin(a2) * 0.186, sz = Math.cos(a2) * 0.20 - 0.015;
      add(T(taperedTube([[sx, 1.752, sz], [sx * 1.15, 1.80, sz * 1.15], [sx * 1.24, 1.885, sz * 1.24]], 0.021, 0.003, { segs: 5, radial: 6 }), [0, 0, 0]), 'Head', 'gold');
    }
  } else {
    // crowned barbute with swept horns
    add(lathe([[0.158, 1.505], [0.169, 1.545], [0.174, 1.615], [0.170, 1.672], [0.158, 1.735], [0.136, 1.795], [0.098, 1.848], [0.045, 1.884], [0.0, 1.895]], 26, 1.08, [0, 0, -0.012]), 'Head', 'steel');
    add(T(new THREE.CylinderGeometry(0.177, 0.175, 0.080, 26, 1, true), [0, 1.698, -0.012], [0, 0, 0], [1, 1, 1.07]), 'Head', 'dark');      // visor band
    add(T(new THREE.BoxGeometry(0.030, 0.27, 0.045), [0, 1.635, 0.176]), 'Head', 'gold');                                              // nasal keel
    for (const s of [-1, 1]) {
      add(T(new THREE.BoxGeometry(0.066, 0.020, 0.028), [s * 0.049, 1.700, 0.176], [0, s * -0.24, s * 0.10]), 'Head', 'ember');
      add(T(new THREE.BoxGeometry(0.013, 0.045, 0.018), [s * 0.026, 1.650, 0.180]), 'Head', 'dark');
      add(T(taperedTube([[s * 0.132, 1.71, -0.018], [s * 0.215, 1.775, -0.008], [s * 0.272, 1.875, 0.02], [s * 0.262, 1.985, 0.06]], 0.038, 0.005, { segs: 12, radial: 8 })), 'Head', 'steel');
      add(T(new THREE.TorusGeometry(0.042, 0.011, 6, 14), [s * 0.145, 1.715, -0.016], [0, 0, s * -1.05]), 'Head', 'gold');
    }
    add(T(new THREE.TorusGeometry(0.179, 0.012, 8, 26), [0, 1.735, -0.012], [Math.PI / 2, 0, 0], [1, 1.07, 1]), 'Head', 'gold');
    // swept crest fin + three crown tines
    add(T(taperedTube([[0, 1.80, 0.075], [0, 1.885, 0.005], [0, 1.86, -0.105], [0, 1.775, -0.175]], 0.024, 0.005, { segs: 10, radial: 6 }), [0, 0, 0]), 'Head', 'steel');
    add(T(taperedTube([[0, 1.835, 0.06], [0, 1.935, 0.045], [0, 2.0, 0.02]], 0.016, 0.003, { segs: 6, radial: 6 }), [0, 0, 0]), 'Head', 'gold');
    for (const s of [-1, 1]) add(T(taperedTube([[s * 0.07, 1.845, 0.0], [s * 0.095, 1.925, 0.005], [s * 0.10, 1.985, 0.02]], 0.014, 0.003, { segs: 5, radial: 6 }), [0, 0, 0]), 'Head', 'gold');
  }

  // ────────────────────────────────────────────────────────────── TORSO (spine_03)
  const tw = warden ? 1.06 : 1.0;
  add(lathe([[0.150, 1.075], [0.166, 1.13], [0.196, 1.215], [0.222, 1.32], [0.232 * tw, 1.41], [0.218 * tw, 1.472], [0.175, 1.512], [0.122, 1.532]], 28, 0.74, [0, 0, 0.0]), 'spine_03', 'steel');
  // layered front plates (plackart) for the V-shaped gothic breastplate read
  add(T(new THREE.SphereGeometry(0.205, 24, 14, 0.42, Math.PI - 0.84, 0.62, 1.02), [0, 1.30, 0.018], [0, 0, 0], [1.06 * tw, 1.28, 0.82]), 'spine_03', 'steel');
  add(T(new THREE.CylinderGeometry(0.118, 0.156, 0.085, 20, 1, true), [0, 1.505, -0.014], [0, 0, 0], [1, 1, 0.92]), 'spine_03', 'dark');           // gorget
  add(T(new THREE.TorusGeometry(0.119, 0.016, 8, 26), [0, 1.537, -0.014], [Math.PI / 2, 0, 0], [1, 0.94, 1]), 'spine_03', 'gold');
  add(T(new THREE.BoxGeometry(0.032, 0.25, 0.04), [0, 1.325, 0.174], [0.06, 0, 0]), 'spine_03', 'gold');       // central keel strip
  for (const s of [-1, 1]) add(T(new THREE.BoxGeometry(0.092, 0.020, 0.028), [s * 0.112, 1.448, 0.132], [0.26, s * 0.52, s * 0.42]), 'spine_03', 'gold');
  // chest rune (ember core for the Warden, small ivory sigil for the Fallen)
  const rx = 0, ry = 1.398, rz = 0.182;
  add(T(new THREE.TorusGeometry(warden ? 0.072 : 0.042, warden ? 0.014 : 0.008, 8, 24), [rx, ry, rz]), 'spine_03', 'gold');
  add(T(new THREE.OctahedronGeometry(warden ? 0.046 : 0.024, 0), [rx, ry, rz + 0.016]), 'spine_03', 'ember');
  for (const s of [-1, 1]) add(T(new THREE.BoxGeometry(0.075, 0.016, 0.02), [rx + s * 0.085, ry - 0.07, rz - 0.02], [0, 0, s * 0.3]), 'spine_03', 'gold');

  // ────────────────────────────────────────────────────────────── ABDOMEN (spine_02)
  add(T(new THREE.CylinderGeometry(0.176, 0.186, 0.085, 20, 1, true, -1.32, 2.64), [0, 1.20, -0.004], [0, 0, 0], [1, 1, 0.88]), 'spine_02', 'dark');
  add(T(new THREE.CylinderGeometry(0.183, 0.192, 0.085, 20, 1, true, -1.32, 2.64), [0, 1.12, -0.004], [0, 0, 0], [1, 1, 0.88]), 'spine_02', 'steel');
  add(T(new THREE.TorusGeometry(0.192, 0.010, 6, 24, 2.64), [0, 1.078, -0.006], [Math.PI / 2, 0, 0], [1, 0.88, 1]), 'spine_02', 'gold');

  // ────────────────────────────────────────────────────────────── HIPS (pelvis)
  add(T(new THREE.CylinderGeometry(0.186, 0.262, 0.25, 24, 1, true), [0, 0.925, -0.012], [0, 0, 0], [1, 1, 0.86]), 'pelvis', 'steel');      // fauld skirt
  add(T(new THREE.TorusGeometry(0.262, 0.016, 8, 30), [0, 0.802, -0.012], [Math.PI / 2, 0, 0], [1, 0.86, 1]), 'pelvis', 'gold');
  add(T(new THREE.TorusGeometry(0.190, 0.030, 8, 26), [0, 1.022, -0.012], [Math.PI / 2, 0, 0], [1, 0.86, 1]), 'pelvis', 'leather');          // belt
  add(T(new THREE.BoxGeometry(0.09, 0.08, 0.045), [0, 1.022, 0.156]), 'pelvis', 'gold');                                                     // buckle
  add(T(new THREE.BoxGeometry(0.135, 0.27, 0.03), [0, 0.87, 0.185], [0.17, 0, 0]), 'pelvis', 'dark');                                       // front tasset
  add(T(new THREE.BoxGeometry(0.095, 0.10, 0.035), [0, 0.905, 0.20], [0.17, 0, 0]), 'pelvis', 'gold');
  for (const s of [-1, 1]) add(T(new THREE.BoxGeometry(0.11, 0.24, 0.028), [s * 0.185, 0.90, 0.065], [0.05, s * 0.85, 0]), 'pelvis', 'dark');  // side tassets

  // ────────────────────────────────────────────────────────────── ARMS (T-pose: along ±X, +X = left)
  for (const sd of [1, -1]) {
    const side = sd > 0 ? 'l' : 'r';
    const pw = warden ? 1.12 : 1.0;
    // pauldron: three cascading lames (flattened caps, not balls) + raised ridge + spike
    add(T(new THREE.SphereGeometry(0.132 * pw, 20, 10, 0, TAU, 0, Math.PI * 0.42), [sd * 0.238, 1.495, -0.056], [0, 0, sd * 0.18], [1.16, 0.72, 1.14]), `upperarm_${side}`, 'steel');
    add(T(new THREE.SphereGeometry(0.108 * pw, 18, 9, 0, TAU, 0, Math.PI * 0.38), [sd * 0.342, 1.478, -0.062], [0, 0, sd * -0.38], [1.10, 0.66, 1.10]), `upperarm_${side}`, 'dark');
    add(T(new THREE.SphereGeometry(0.090 * pw, 16, 8, 0, TAU, 0, Math.PI * 0.36), [sd * 0.418, 1.478, -0.066], [0, 0, sd * -0.72], [1.06, 0.60, 1.06]), `upperarm_${side}`, 'steel');
    add(T(new THREE.BoxGeometry(0.24, 0.024, 0.030), [sd * 0.285, 1.560, -0.056], [0, 0, sd * -0.10]), `upperarm_${side}`, 'gold');
    add(T(new THREE.TorusGeometry(0.150 * pw, 0.012, 8, 24), [sd * 0.236, 1.470, -0.056], [Math.PI / 2, 0, 0], [1, 1.12, 1]), `upperarm_${side}`, 'gold');
    if (warden) {
      add(T(taperedTube([[sd * 0.25, 1.55, -0.056], [sd * 0.31, 1.66, -0.056], [sd * 0.35, 1.80, -0.05], [sd * 0.33, 1.93, -0.045]], 0.052, 0.006, { segs: 12, radial: 8 }), [0, 0, 0]), `upperarm_${side}`, 'steel');
      add(T(taperedTube([[sd * 0.36, 1.49, -0.055], [sd * 0.46, 1.58, -0.05], [sd * 0.52, 1.70, -0.045]], 0.036, 0.005, { segs: 8, radial: 7 }), [0, 0, 0]), `upperarm_${side}`, 'gold');
    } else {
      add(T(taperedTube([[sd * 0.25, 1.55, -0.056], [sd * 0.285, 1.63, -0.056], [sd * 0.30, 1.71, -0.05]], 0.032, 0.004, { segs: 8, radial: 7 }), [0, 0, 0]), `upperarm_${side}`, 'steel');
    }
    // rerebrace (upper arm)
    add(T(new THREE.CylinderGeometry(0.070, 0.064, 0.17, 14, 1, true), [sd * 0.372, 1.455, -0.066], [0, 0, Math.PI / 2]), `upperarm_${side}`, 'dark');
    // couter (elbow) + spike
    add(T(new THREE.SphereGeometry(0.072, 14, 10), [sd * 0.463, 1.455, -0.070], [0, 0, 0], [0.92, 1.0, 1.16]), `lowerarm_${side}`, 'steel');
    add(T(taperedTube([[sd * 0.463, 1.44, -0.095], [sd * 0.463, 1.40, -0.15], [sd * 0.463, 1.36, -0.24]], 0.026, 0.004, { segs: 6, radial: 6 }), [0, 0, 0]), `lowerarm_${side}`, 'gold');
    // vambrace (forearm)
    add(T(new THREE.CylinderGeometry(0.064, 0.056, 0.21, 14, 1, true), [sd * 0.578, 1.455, -0.068], [0, 0, Math.PI / 2]), `lowerarm_${side}`, 'steel');
    add(T(new THREE.TorusGeometry(0.062, 0.011, 6, 16), [sd * 0.676, 1.455, -0.066], [0, Math.PI / 2, 0]), `lowerarm_${side}`, 'gold');
    // gauntlet
    add(T(new THREE.BoxGeometry(0.125, 0.078, 0.102), [sd * 0.775, 1.452, -0.060]), `hand_${side}`, 'dark');
    add(T(new THREE.BoxGeometry(0.062, 0.028, 0.098), [sd * 0.818, 1.487, -0.060]), `hand_${side}`, 'steel');
  }

  // ────────────────────────────────────────────────────────────── LEGS
  for (const sd of [1, -1]) {
    const side = sd > 0 ? 'l' : 'r';
    add(T(new THREE.CylinderGeometry(0.098, 0.082, 0.30, 14, 1, true), [sd * 0.114, 0.805, -0.036]), `thigh_${side}`, 'steel');              // cuisse
    add(T(new THREE.TorusGeometry(0.097, 0.011, 6, 18), [sd * 0.114, 0.943, -0.036], [Math.PI / 2, 0, 0]), `thigh_${side}`, 'gold');
    add(T(new THREE.SphereGeometry(0.082, 14, 10), [sd * 0.114, 0.548, 0.008], [0, 0, 0], [1.0, 1.0, 1.16]), `calf_${side}`, 'steel');       // poleyn
    add(T(taperedTube([[sd * 0.114, 0.56, 0.07], [sd * 0.114, 0.60, 0.15], [sd * 0.114, 0.625, 0.23]], 0.026, 0.004, { segs: 6, radial: 6 }), [0, 0, 0]), `calf_${side}`, 'gold');
    add(T(new THREE.CylinderGeometry(0.075, 0.060, 0.42, 14, 1, true), [sd * 0.114, 0.305, -0.045]), `calf_${side}`, 'steel');               // greave
    add(T(new THREE.TorusGeometry(0.062, 0.010, 6, 16), [sd * 0.114, 0.10, -0.048], [Math.PI / 2, 0, 0]), `calf_${side}`, 'gold');
    add(T(new THREE.BoxGeometry(0.098, 0.078, 0.21), [sd * 0.114, 0.048, 0.0]), `foot_${side}`, 'steel');                                   // sabaton
    add(T(new THREE.BoxGeometry(0.090, 0.06, 0.10), [sd * 0.114, 0.034, 0.128]), `ball_${side}`, 'dark');
  }

  // ────────────────────────────────────────────────────────────── merge rigid plates per material → SkinnedMesh
  const meshes = [];
  const byMat = {};
  for (const p of parts) (byMat[p.mat] ||= []).push(p);
  for (const matKey of Object.keys(byMat)) {
    const list = byMat[matKey];
    const geos = [];
    for (const p of list) {
      const g = p.geo;
      const n = g.attributes.position.count;
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      const bi = boneIndex[p.bone] ?? 0;
      for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    if (!merged) { console.warn('[v5armor] merge failed for', matKey); continue; }
    const mesh = new THREE.SkinnedMesh(merged, M[matKey]);
    mesh.name = `v5armor_${kind}_${matKey}`;
    mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
    armature.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    meshes.push(mesh);
  }

  // ────────────────────────────────────────────────────────────── skinned cape (blended weights)
  {
    const cg = capeGeo(warden
      ? { topW: 0.56, botW: 1.12, topY: 1.47, botY: 0.04, cols: 12, rows: 18, zTop: -0.155, zBot: -0.40, rag: [0.26, 0.07, 0.34, 0.12, 0.28, 0.05, 0.38, 0.10, 0.24, 0.08, 0.32] }
      : { topW: 0.44, botW: 0.80, topY: 1.47, botY: 0.22, cols: 10, rows: 16, zTop: -0.15, zBot: -0.30 });
    const geo = cg.geo;
    const n = cg.n;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const ids = [boneIndex['spine_03'], boneIndex['spine_02'], boneIndex['pelvis'], boneIndex['thigh_l'], boneIndex['thigh_r']];
    for (let i = 0; i < n; i++) {
      const w = [cg.weights[i * 5], cg.weights[i * 5 + 1], cg.weights[i * 5 + 2], cg.weights[i * 5 + 3], cg.weights[i * 5 + 4]];
      // keep the 4 largest weights (three.js supports 4 influences)
      const idxSorted = [0, 1, 2, 3, 4].sort((a, b) => w[b] - w[a]).slice(0, 4);
      let sum = 0; for (const k of idxSorted) sum += w[k];
      if (sum < 1e-6) { si[i * 4] = ids[0]; sw[i * 4] = 1; continue; }
      for (let j = 0; j < 4; j++) { si[i * 4 + j] = ids[idxSorted[j]]; sw[i * 4 + j] = w[idxSorted[j]] / sum; }
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mesh = new THREE.SkinnedMesh(geo, M.cloth);
    mesh.name = `v5armor_${kind}_cape`;
    mesh.castShadow = true; mesh.frustumCulled = false;
    armature.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    meshes.push(mesh);
  }

  // ────────────────────────────────────────────────────────────── weapons & shield (rigid, parented to bones)
  const bones = {};
  skeleton.bones.forEach((b) => { bones[b.name] = b; });
  armature.updateMatrixWorld(true);
  const attach = (boneName, obj) => {
    armature.add(obj); obj.updateMatrixWorld(true);
    const b = bones[boneName];
    if (b) b.attach(obj);
    return obj;
  };

  // right hand grip frame (same construction the Skyfall Vale Warden used)
  const wp = (n) => bones[n].getWorldPosition(new THREE.Vector3());
  let gripQ = new THREE.Quaternion();
  {
    const F = wp('middle_01_r').sub(wp('hand_r')).normalize();
    const I = wp('index_01_r').sub(wp('pinky_01_r')).normalize();
    const Y = I.clone().negate();
    const X = F.clone().sub(Y.clone().multiplyScalar(F.dot(Y))).normalize();
    const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
    const qWorld = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    const qHand = new THREE.Quaternion(); bones.hand_r.getWorldQuaternion(qHand);
    gripQ = qHand.invert().multiply(qWorld);
  }
  const bladeL = warden ? 1.55 : 1.20;
  const bladeW = warden ? 0.21 : 0.155;
  // sword local frame: +Y = pommel, blade leaves toward -Y
  const sword = new THREE.Group();
  sword.name = 'v5Sword';
  const sm = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); m.scale.set(...s);
    m.castShadow = true; m.frustumCulled = false; sword.add(m); return m;
  };
  sm(bladeGeo(bladeL, bladeW, 0.030), M.steel, [0, -0.06, 0]);
  sm(new THREE.BoxGeometry(0.012, bladeL * 0.56, 0.040), M.ember, [0, -(0.06 + bladeL * 0.36), 0]);
  sm(new THREE.BoxGeometry(bladeW * 3.3, 0.052, 0.08), M.gold, [0, -0.045, 0]);
  for (const s of [-1, 1]) {
    const q = taperedTube([[s * bladeW * 1.6, -0.045, 0], [s * bladeW * 2.0, -0.105, 0], [s * bladeW * 2.15, -0.21, 0]], 0.024, 0.004, { segs: 7, radial: 7 });
    sm(q, M.gold);
  }
  sm(new THREE.CylinderGeometry(0.028, 0.033, 0.22, 10), M.leather, [0, 0.065, 0]);
  sm(new THREE.SphereGeometry(0.048, 12, 8), M.gold, [0, 0.19, 0]);
  sm(taperedTube([[0, 0.20, 0], [0, 0.27, 0], [0, 0.33, 0]], 0.03, 0.004, { segs: 5, radial: 7 }), M.gold);
  // rim light-strip along the blade edge for the Warden (molten fissure)
  if (warden) {
    sm(new THREE.BoxGeometry(0.014, bladeL * 0.78, 0.045), M.ember, [0, -(0.06 + bladeL * 0.46), 0]);
  }
  attach('hand_r', sword);
  sword.position.set(0, 0, 0);
  sword.quaternion.copy(gripQ);

  const swordBase = new THREE.Vector3(0, -0.08, 0);
  const swordTip = new THREE.Vector3(0, -(0.06 + bladeL), 0);

  // round gothic shield on the left forearm (player only)
  let shield = null;
  if (!warden) {
    const sh = new THREE.Group(); sh.name = 'v5Shield';
    const addS = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); m.scale.set(...s); m.castShadow = true; sh.add(m); return m; };
    addS(new THREE.CylinderGeometry(0.305, 0.290, 0.034, 32), M.dark);
    addS(new THREE.TorusGeometry(0.300, 0.022, 8, 36), M.gold, [0, 0.014, 0], [Math.PI / 2, 0, 0]);
    addS(new THREE.TorusGeometry(0.212, 0.009, 6, 30), M.gold, [0, 0.022, 0], [Math.PI / 2, 0, 0]);
    addS(new THREE.SphereGeometry(0.062, 14, 8, 0, TAU, 0, Math.PI / 2), M.steel, [0, 0.016, 0]);
    addS(new THREE.OctahedronGeometry(0.030, 0), M.ember, [0, 0.070, 0]);
    // short relief cross (does not touch the rim) + 8 rivets
    addS(new THREE.BoxGeometry(0.030, 0.020, 0.34), M.gold, [0, 0.020, 0]);
    addS(new THREE.BoxGeometry(0.34, 0.020, 0.030), M.gold, [0, 0.020, 0]);
    for (let i = 0; i < 8; i++) { const a2 = (i / 8) * TAU + Math.PI / 8; addS(new THREE.SphereGeometry(0.014, 8, 6), M.gold, [Math.cos(a2) * 0.26, 0.024, Math.sin(a2) * 0.26]); }
    // strapped to the back of the left forearm (bind pose: forearm along +X, dorsal side = +Y)
    sh.position.set(0.595, 1.545, -0.068);
    attach('lowerarm_l', sh);
    sh.updateMatrixWorld(true);
    shield = sh;
  }

  // ── anchors (Object3D riding bones) for glow sprites / VFX
  const anchor = (boneName, p) => {
    const o = new THREE.Object3D(); o.position.set(p[0], p[1], p[2]);
    armature.add(o); armature.updateMatrixWorld(true);
    const b = bones[boneName]; b.attach(o); return o;
  };
  const anchors = {
    visor: anchor('Head', warden ? [0, 1.692, 0.165] : [0, 1.684, 0.155]),
    eyeL: anchor('Head', warden ? [-0.055, 1.692, 0.16] : [-0.047, 1.684, 0.15]),
    eyeR: anchor('Head', warden ? [0.055, 1.692, 0.16] : [0.047, 1.684, 0.15]),
    chest: anchor('spine_03', [0, warden ? 1.40 : 1.398, warden ? 0.20 : 0.185]),
    head: anchor('Head', [0, 1.75, -0.02]),
    handR: bones.hand_r, handL: bones.hand_l,
  };

  return { meshes, mats: M, sword, swordBase, swordTip, shield, anchors, bladeL };
}
