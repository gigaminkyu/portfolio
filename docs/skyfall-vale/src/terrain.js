// Skyfall Vale — world layout, terrain height field, river / plunge pool / waterfalls / mist
import * as THREE from 'three';
import {
  clamp, lerp, smoothstep, valueNoise2, fbm2, hash2, mulberry32, TAU, jitter,
} from './util.js';
import { makeSoftDisc, makeSpraybow, makeGroundDetail } from './textures.js';
import { rockGeo, pbrMat } from './assets.js';

export const WATER_Y = 0.55;
export const PLATEAU_Y = 52;
export const SUN_GLASS = 1;

// ───────────────────────── layout functions ─────────────────────────
export function riverX(z) {
  return 18 + 4 * Math.sin((z + 42) * 0.022) - 0.1 * (z + 42);
}
export function cliffLine(x) {
  return -46 - 6 * Math.sin(x * 0.021 + 0.4) - 3 * Math.sin(x * 0.047);
}
export const BRIDGE_Z = 26;
export const BRIDGE_X = riverX(BRIDGE_Z); // ≈ 15.18
export const POOL = { x: 18, z: -41, r: 15.5 };
export const FALL_X = 18;
// the river drains into a small lake at the valley's southern mouth, ringed by the far range
export const LAKE = { x: -8.5, z: 178, r: 24 };
// organic, lobed lake outline (v2.1): an angle-dependent radius instead of a perfect circle
const LAKE_SQ = 0.84;                     // the basin is stretched along the valley (z) by 1/0.84
export function lakeRadius(th) {
  return LAKE.r * (1 + 0.20 * Math.sin(th * 2 + 0.6) + 0.12 * Math.sin(th * 3 - 1.1) + 0.07 * Math.sin(th * 5 + 2.3) + 0.035 * Math.sin(th * 8 + 0.4));
}
export function lakeDist(x, z) {            // 0 at the lake centre → 1 on the organic shore
  const dx = x - LAKE.x, dz = (z - LAKE.z) * LAKE_SQ;
  return Math.hypot(dx, dz) / lakeRadius(Math.atan2(dz, dx));
}
const ISLET = { x: LAKE.x + 9.5, z: LAKE.z - 4.5 };

// city terrace (flattened plateau) — x∈[-26,66], z∈[-126,-58]
export function cityMask(x, z) {
  const d = Math.max(Math.abs(x - 20) - 46, Math.abs(z + 92) - 34);
  return 1 - smoothstep(-3, 5, d);
}

function valleyBase(x, z) {
  let h = 1.6 + 1.1 * Math.sin(x * 0.021 + 0.7) * Math.cos(z * 0.017 + 0.2) + 0.55 * Math.sin((x * 0.8 + z) * 0.037);
  const wx = Math.max(0, -x - 78); h += Math.min(wx * wx * 0.0042, 62);
  const sz = Math.max(0, z - 196); h += Math.min(sz * sz * 0.006, 78);
  const ex = Math.max(0, x - 152); h += Math.min(ex * ex * 0.006, 62);
  // river carve (fades out where the pool takes over, and into the lake at the southern mouth)
  const rk = smoothstep(-47, -38, z) * (1 - smoothstep(160, 190, z));
  const d = Math.abs(x - riverX(z));
  const k = (1 - smoothstep(4.6, 9.5, d)) * rk;
  h = lerp(h, -1.35, k);
  // plunge pool
  const pr = Math.hypot(x - POOL.x, z - POOL.z);
  const pk = 1 - smoothstep(10.5, 16.5, pr);
  h = lerp(h, -1.65, pk);
  // southern lake (river mouth): lobed organic shoreline, deep basin + a small reedy islet
  const ld = lakeDist(x, z);
  const lk = 1 - smoothstep(0.80, 1.06, ld);
  h = lerp(h, -2.1, lk);
  if (lk > 0.02) {
    const ii = Math.hypot(x - ISLET.x, (z - ISLET.z) * 1.05);
    const ik = 1 - smoothstep(2.6, 6.4, ii);
    if (ik > 0.001) h = lerp(h, 0.92, ik);
  }
  return h;
}

// ── far mountain range that closes the horizon in every direction (also fixes the square-cut valley end) ──
function farRange(x, z) {
  const mS = smoothstep(225, 330, z);          // south: beyond the lake
  const mN = smoothstep(-215, -400, z);          // north: behind Skyhold
  const mW = smoothstep(-122, -300, x);          // west
  const mE = smoothstep(165, 320, x);            // east
  const m = Math.max(mS, mN * 0.80, mW * 0.90, mE * 0.90);
  if (m <= 0.0001) return 0;
  const n1 = fbm2(x * 0.0068 + 11.3, z * 0.0068 - 4.1, 4);
  const ridge = 1 - Math.abs(n1 * 2 - 1);
  const n1b = fbm2(x * 0.017 - 7.1, z * 0.017 + 2.6, 3);
  const ridge2 = 1 - Math.abs(n1b * 2 - 1);
  const n2 = fbm2(x * 0.034 - 2.2, z * 0.034 + 7.7, 3);
  const n3 = fbm2(x * 0.08 + 5.1, z * 0.08 + 1.9, 2);
  // keep a wide mountain pass where the lake ends, so the valley opens naturally instead of being walled off squarely
  let pass = 1;
  if (z > 140) {
    const dr = Math.abs(x - LAKE.x);
    pass = 0.40 + 0.60 * smoothstep(18, 125, dr);
  }
  const peak = 22 + 150 * ridge * ridge + 62 * ridge2 * ridge2 + 26 * n2 + 9 * n3;
  return m * pass * peak;
}

// the jagged cliff rim line (z of the top edge) at a given x
export function cliffEdgeZ(x) {
  const jag = 0.85 * Math.sin(x * 0.27 + 0.6) + 0.4 * Math.sin(x * 0.63 + 1.9) + 0.5 * Math.sin(x * 0.11);
  return cliffLine(x) + jag;
}
// inverse of smoothstep(0,1,s): the stroke ramp of the citadel cliff is a smoothstep, not linear
function invSmooth(t) {
  t = clamp(t, 0, 1);
  return 0.5 - Math.sin(Math.asin(clamp(1 - 2 * t, -1, 1)) / 3);
}
// front face of the sheer citadel cliff at (x, y) — the waterfall ribbons hug this surface
export function cliffFaceZ(x, y) {
  const cz = cliffEdgeZ(x);
  const hb = valleyBase(x, cz + 3);
  const t = clamp((y - hb) / (PLATEAU_Y - hb), 0, 1);
  return cz - 2.8 * invSmooth(t) - 0.12;
}

// raw terrain WITHOUT stair/path carving and WITHOUT the bridge deck
function cliffProfile(x, d) {
  // d = how far behind the cliff edge (m)
  // general cliff: two tiers with a natural rock bench in between (0.34 H → bench → 1.0 H over 14 m)
  const H1 = 0.34, W1 = 3.2, L = 4.0, W2 = 7.0;
  let two;
  if (d <= 0) two = 0;
  else if (d < W1) two = (H1 * d) / W1;
  else if (d < W1 + L) two = H1 + 0.035 * ((d - W1) / L);
  else two = Math.min(1, H1 + 0.035 + ((1 - H1 - 0.035) * (d - W1 - L)) / W2);
  // beneath Skyhold the rock falls almost sheer from the rim (a citadel bastion)
  const cityX = smoothstep(-4, 8, x) * (1 - smoothstep(60, 74, x));
  if (cityX <= 0) return two;
  const single = smoothstep(0, 1, clamp(d / 2.8, 0, 1));
  return lerp(two, single, cityX);
}

function baseHeightRaw(x, z) {
  const cz = cliffEdgeZ(x);
  let hc;
  if (z >= cz) {
    hc = valleyBase(x, z);
  } else {
    const hb = valleyBase(x, cz + 3);
    // plateau height: lower, forested ridge to the west, full height at the citadel and east
    const westK = lerp(0.40, 1, smoothstep(-78, -24, x));
    const plat = lerp(PLATEAU_Y + 0.45 * Math.sin(x * 0.045) * Math.cos(z * 0.04), PLATEAU_Y, cityMask(x, z)) * westK;
    hc = lerp(hb, plat, cliffProfile(x, cz - z));
  }
  // east flank: walkable diagonal slope where the Pilgrim Stair climbs
  const w = smoothstep(92, 128, x);
  if (w > 0) {
    const t = clamp((-z + 0.38 * (x - 96) - 20) / 114, 0, 1);
    const hf = lerp(valleyBase(x, z), PLATEAU_Y, smoothstep(0, 1, t));
    hc = lerp(hc, hf, w);
  }
  return hc + farRange(x, z);
}

// ───────────────────────── Pilgrim Stair polyline ─────────────────────────
const STAIR_CTRL = [
  [150, 30], [145, 12], [139, -6], [134, -24], [129, -42], [124, -60], [118, -78], [112, -96],
  [105, -114], [96, -130], [82, -134], [74, -118], [67, -100], [56, -90], [36, -82], [20, -80],
  [20, -64], [24, -60.5], [28.5, -57.5], [32, -55.6],
];
export const STAIR = (() => {
  // densify to 2 m
  const pts = [];
  for (let i = 0; i < STAIR_CTRL.length - 1; i++) {
    const [x0, z0] = STAIR_CTRL[i], [x1, z1] = STAIR_CTRL[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2));
    for (let k = 0; k < n; k++) pts.push({ x: lerp(x0, x1, k / n), z: lerp(z0, z1, k / n), y: 0 });
  }
  const last = STAIR_CTRL[STAIR_CTRL.length - 1];
  pts.push({ x: last[0], z: last[1], y: 0 });
  // natural heights
  for (const p of pts) p.y = baseHeightRaw(p.x, p.z);
  // smooth along the path, keep it climbing only upward, then lock at plateau height
  for (let pass = 0; pass < 3; pass++) {
    const ys = pts.map(p => p.y);
    for (let i = 1; i < pts.length - 1; i++) {
      let s = 0, c = 0;
      for (let k = -4; k <= 4; k++) { const j = clamp(i + k, 0, pts.length - 1); s += ys[j]; c++; }
      pts[i].y = Math.min(PLATEAU_Y, s / c);
    }
  }
  let topIdx = pts.findIndex(p => p.y > PLATEAU_Y - 0.5);
  if (topIdx < 0) topIdx = pts.length - 1;
  for (let i = 1; i < topIdx; i++) pts[i].y = Math.min(PLATEAU_Y, Math.max(pts[i].y, pts[i - 1].y));
  for (let i = topIdx; i < pts.length; i++) pts[i].y = PLATEAU_Y;
  // segments
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
  return { pts, segs };
})();

// nearest point on the stair/path network; returns null when far away
const _near = { d: 0, y: 0, tx: 0, tz: 1, found: false };
export function nearestPath(x, z) {
  if (x < -20 || x > 156 || z < -142 || z > 36) return null;
  let best = 1e9, by = 0;
  for (let s = 0; s < STAIR.segs.length; s++) {
    const a = STAIR.segs[s][0], b = STAIR.segs[s][1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / l2;
    t = clamp(t, 0, 1);
    const px = a.x + dx * t, pz = a.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; by = a.y + (b.y - a.y) * t; }
  }
  _near.d = best; _near.y = by; _near.found = true;
  return _near;
}

// bridge deck height (returns null outside the bridge corridor)
function bridgeDeck(x, z) {
  const dz = Math.abs(z - BRIDGE_Z);
  if (dz > 2.9) return null;
  const ax = Math.abs(x - BRIDGE_X);
  if (ax > 15.0) return null;
  const t = clamp((x - BRIDGE_X) / 10.4, -1, 1);
  let y;
  if (ax <= 10.4) {
    y = 2.55 + 0.85 * Math.cos((t * Math.PI) / 2);
  } else {
    const u = clamp((ax - 10.4) / 4.4, 0, 1);
    y = lerp(2.55, valleyBase(x, BRIDGE_Z), smoothstep(0, 1, u));
  }
  const w = 1 - smoothstep(2.25, 2.9, dz);
  return { y, w };
}

export function terrainHeight(x, z) {
  let h = baseHeightRaw(x, z);
  // stair / path shelf
  const np = nearestPath(x, z);
  if (np && np.d < 5.4) {
    const w = 1 - smoothstep(1.9, 5.2, np.d);
    h = lerp(h, np.y, w);
  }
  // bridge deck
  const bd = bridgeDeck(x, z);
  if (bd) h = lerp(h, Math.max(h, bd.y), bd.w);
  // wooden launch deck over the cliff edge
  if (x > 26.7 && x < 37.3 && z > -56.5 && z < -46.9) {
    const wx = 1 - smoothstep(0, 0.4, Math.abs(x - 32) - 5.1);
    const wz = 1 - smoothstep(0, 0.4, Math.abs(z + 51.7) - 4.6);
    h = Math.max(h, lerp(h, LAUNCH_Y, Math.min(wx, wz)));
  }
  return h;
}
export const LAUNCH_Y = PLATEAU_Y + 0.55;
// mesh version (no floating deck: keeps the terrain grid clean under the platform)
export function terrainHeightMesh(x, z) {
  let h = baseHeightRaw(x, z);
  const np = nearestPath(x, z);
  if (np && np.d < 5.4) {
    const w = 1 - smoothstep(1.9, 5.2, np.d);
    h = lerp(h, np.y, w);
  }
  const bd = bridgeDeck(x, z);
  if (bd) h = lerp(h, Math.max(h, bd.y), bd.w);
  return h;
}

const _n = new THREE.Vector3();
export function terrainNormal(x, z, out = _n) {
  const e = 0.6;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}
export function terrainSlope(x, z) {
  return 1 - terrainNormal(x, z, _n).y;
}

// ───────────────────────── terrain mesh ─────────────────────────
const COL = {
  grassA: new THREE.Color('#567730'), grassB: new THREE.Color('#88a348'), grassDry: new THREE.Color('#b3a05a'),
  platA: new THREE.Color('#64844a'), platB: new THREE.Color('#93a55e'),
  rockA: new THREE.Color('#b8b2a6'), rockB: new THREE.Color('#e5dfd2'), rockC: new THREE.Color('#918c82'),
  rockHigh: new THREE.Color('#93a0b8'), rockFar: new THREE.Color('#7a90b6'),
  sand: new THREE.Color('#8a7a5c'), marble: new THREE.Color('#cfc8b8'),
};
const _c = new THREE.Color(), _c2 = new THREE.Color();

// 0..1 "rockiness" splat weight for the terrain shader (cliff faces, mountain rock, high ridges)
function rockinessAt(x, z, h, slope) {
  let rk = clamp(smoothstep(4, 16, h) * 0.5 + smoothstep(0.30, 0.72, slope), 0, 1);
  rk *= 1 - cityMask(x, z) * 0.92;
  rk = clamp(rk + smoothstep(64, 130, h) * 0.55, 0, 1);
  // sandy river bank stays soft ground
  rk *= smoothstep(WATER_Y + 0.25, WATER_Y + 1.35, h);
  return rk;
}

function colorAt(x, z, h, slope, out) {
  const n = fbm2(x * 0.035 + 7.3, z * 0.035 + 3.1, 3);
  const n2 = valueNoise2(x * 0.14 + 1.7, z * 0.14 + 9.2);
  // valley grass
  out.copy(COL.grassA).lerp(COL.grassB, n);
  out.lerp(COL.grassDry, smoothstep(0.45, 0.9, n2) * 0.35);

  // plateau grass
  if (h > 55) {
    _c.copy(COL.platA).lerp(COL.platB, n);
    out.lerp(_c, smoothstep(55, 61, h) * 0.85);
  }
  // river bank sand / mud
  const bank = 1 - smoothstep(WATER_Y + 0.15, WATER_Y + 1.15, h);
  if (bank > 0) out.lerp(COL.sand, bank * 0.8);

  // rock on steep faces and cliff strata (horizontal bands following elevation)
  const stride = Math.sin(h * 0.46 + fbm2(x * 0.05, z * 0.05, 2) * 5.5) * 0.5 + 0.5;
  const fine = valueNoise2(x * 0.22 + 3.1, h * 0.35 + 7.7);
  _c.copy(COL.rockC).lerp(COL.rockA, stride).lerp(COL.rockB, smoothstep(0.55, 0.95, stride) * 0.6);
  _c.multiplyScalar(0.82 + 0.3 * fine);
  const cliffZone = smoothstep(4, 16, h) * 0.5 + smoothstep(0.30, 0.72, slope);
  out.lerp(_c, clamp(cliffZone, 0, 1));

  // high mountain rock: pale grey ridges fading toward a cool distant tone
  if (h > 58) {
    const hk = smoothstep(58, 120, h);
    _c.copy(COL.rockHigh).lerp(COL.rockB, smoothstep(0.5, 0.9, n2) * 0.45);
    out.lerp(_c, hk * 0.8);
    const fk = smoothstep(120, 230, h);
    out.lerp(COL.rockFar, fk * 0.55);
  }

  // wet dark rock around the waterfall
  const wd = Math.hypot(x - FALL_X, z + 45);
  if (wd < 13) out.multiplyScalar(lerp(0.78, 1, smoothstep(5, 13, wd)));
  // moss splash on cliff near fall
  if (wd < 10 && h > 4 && h < 58) out.lerp(new THREE.Color('#4d6a3a'), 0.26);

  // city terrace marble
  const cm = cityMask(x, z);
  if (cm > 0.01) out.lerp(COL.marble, cm * 0.9);
  return out;
}

export function buildTerrain(scene, P) {
  // 840 m × 860 m grid (was 440 × 400) — reaches into the far mountain range that closes the horizon
  const W = 840, D = 860, SX = 360, SZ = 372;
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -20);
  const pos = geo.attributes.position;
  const N = pos.count;
  for (let i = 0; i < N; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeightMesh(x, z));
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(N * 3);
  const rockAttr = new Float32Array(N);
  const uv = geo.attributes.uv;
  for (let i = 0; i < N; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ny = nrm.getY(i);
    const slope = 1 - ny;
    colorAt(x, z, y, slope, _c2);
    colors[i * 3] = _c2.r; colors[i * 3 + 1] = _c2.g; colors[i * 3 + 2] = _c2.b;
    rockAttr[i] = rockinessAt(x, z, y, slope);
    // world-planar uv (used as the grass normal/roughness tangent frame)
    uv.setXY(i, x / 7.5, z / 7.5);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aRock', new THREE.BufferAttribute(rockAttr, 1));
  geo.attributes.uv.needsUpdate = true;

  // ── PBR splat material: leafy grass (albedo/normal/arm) blended with cliff rock by slope + height ──
  const grass = P.tex['leafy_grass'], rock = P.tex['marble_cliff_01'];
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: grass.diff, normalMap: grass.nor, roughnessMap: grass.arm,
    roughness: 1.0, metalness: 0.0,
  });
  mat.normalScale.set(1.15, 1.15);
  const uniforms = {
    uRockMap: { value: rock.diff }, uRockNor: { value: rock.nor }, uRockArm: { value: rock.arm },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'attribute float aRock;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\nvarying float vRockK;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vWPos = position; vWNorm = normal; vRockK = aRock;'
    );
    sh.fragmentShader = 'uniform sampler2D uRockMap; uniform sampler2D uRockNor; uniform sampler2D uRockArm;\nvarying vec3 vWPos; varying vec3 vWNorm; varying float vRockK;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', /* glsl */`
        vec2 gUv = vWPos.xz / 7.5;
        vec2 rPlanar = vWPos.xz / 11.0;
        vec2 rVert = vec2((vWPos.x + vWPos.z) * 0.085, vWPos.y * 0.11);
        float rk = clamp(vRockK, 0.0, 1.0);
        vec3 wN = normalize(vWNorm);
        vec2 rUv = mix(rVert, rPlanar, smoothstep(0.52, 0.88, wN.y));
        vec3 gTex = texture2D(map, gUv).rgb;
        vec3 rTex = texture2D(uRockMap, rUv).rgb;
        // textures are sRGB-decoded (linear ~0.3 mean): gain restores the authored palette brightness while keeping the scan detail
        float gl = dot(gTex, vec3(0.299, 0.587, 0.114)) / 0.22;
        float rl = dot(rTex, vec3(0.299, 0.587, 0.114)) / 0.27;
        vec3 gCol = mix(gTex * vColor * vec3(2.3, 3.9, 5.5), vColor * vec3(1.5, 1.65, 1.8) * gl, smoothstep(66.0, 130.0, vWPos.y));
        vec3 rWarm = rTex * vColor * vec3(2.3, 2.65, 3.25);
        vec3 rCool = vColor * vec3(1.85, 2.0, 2.3) * rl;
        vec3 rCol = mix(rWarm, rCool, smoothstep(62.0, 118.0, vWPos.y));
        diffuseColor.rgb = mix(gCol, rCol, smoothstep(0.0, 1.0, rk));
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float roughnessFactor = roughness;
        float rg = texture2D(roughnessMap, gUv).g;
        float rr = texture2D(uRockArm, rUv).g;
        roughnessFactor *= mix(clamp(rg * 1.15, 0.0, 1.0), max(rr, 0.55), smoothstep(0.0, 1.0, rk));
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        vec3 nGv = texture2D(normalMap, gUv).xyz * 2.0 - 1.0;
        vec3 nRv = texture2D(uRockNor, rUv).xyz * 2.0 - 1.0;
        nGv.xy *= normalScale; nRv.xy *= normalScale;
        mat3 tbnR = getTangentFrame(-vViewPosition, normal, rUv);
        normal = normalize(mix(tbn * nGv, tbnR * nRv, smoothstep(0.0, 1.0, rk)));
      `);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  scene.add(mesh);

  return { mesh, material: mat, uniforms, detailTexture: grass.diff };
}

// ───────────────────────── water: river + plunge pool ─────────────────────────
const WATER_VERT = /* glsl */`
uniform float uTime;
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  p.y += sin(p.x * 0.55 + uTime * 1.7) * 0.045 + sin(p.z * 0.5 - uTime * 1.3) * 0.045;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const WATER_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec2 vUv;
uniform float uTime, uPool, uFogDensity, uEdgeK;
uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uFog, uDeep;
float hash(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.7); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
}
float wave(vec2 p, float t){
  return noise(p * 0.55 + vec2(t * 0.12, -t * 0.85)) * 0.62 + noise(p * 1.55 + vec2(-t * 0.25, -t * 1.65) + 3.1) * 0.38;
}
void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  vec3 V = normalize(cameraPosition - vWorld);
  float e = 0.32;
  float w0 = wave(p, t);
  float wx = wave(p + vec2(e, 0.0), t);
  float wz = wave(p + vec2(0.0, e), t);
  vec3 N = normalize(vec3((w0 - wx) * 0.85, 1.0, (w0 - wz) * 0.85));
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uHorizon, uZenith, clamp(R.y * 1.15, 0.0, 1.0));
  vec3 col = mix(uDeep, sky, clamp(0.10 + 0.56 * fres, 0.0, 1.0));
  col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 200.0) * 1.9;

  float edge;
  if (uPool > 0.5) edge = smoothstep(0.66, 0.95, length(vUv - 0.5) * 2.0);
  else edge = 1.0 - smoothstep(0.0, 0.14, min(vUv.x, 1.0 - vUv.x));
  float fn = noise(p * 1.9 + vec2(0.0, -t * 1.25)) * 0.6 + noise(p * 3.7 + vec2(t * 0.4, -t * 2.2)) * 0.4;
  float impact = uPool * (1.0 - smoothstep(1.2, 9.5, length(p - vec2(${FALL_X.toFixed(1)}, -43.5))));
  float foam = clamp(edge * uEdgeK * smoothstep(0.52, 0.86, fn) * 0.5 + impact * (0.34 + 0.42 * fn), 0.0, 1.0);
  col = mix(col, mix(vec3(0.80, 0.88, 0.96), uSunColor, 0.35), foam * 0.8);

  float dist = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  col = mix(col, uFog, fogF);
  gl_FragColor = vec4(col, 0.82 + 0.14 * foam);
}
`;

function makeWaterMaterial(pool, edgeK = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPool: { value: pool ? 1 : 0 }, uEdgeK: { value: edgeK }, uFogDensity: { value: 0.0017 },
      uSunDir: { value: new THREE.Vector3(-0.7, 0.4, -0.3) }, uSunColor: { value: new THREE.Color(1, 0.85, 0.65) },
      uZenith: { value: new THREE.Color('#406bb5') }, uHorizon: { value: new THREE.Color('#f7c98f') },
      uFog: { value: new THREE.Color('#e8c79d') }, uDeep: { value: new THREE.Color('#1c4a55') },
    },
    vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });
}

const FALL_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vWorld;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }
`;
const FALL_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv; varying vec3 vWorld;
uniform float uTime, uOff, uFogDensity, uNight;
uniform vec3 uSunColor, uFog;
float hash(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.7); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.07+7.3; a*=0.5; } return s; }
void main(){
  float v = vUv.y;
  float t = uTime;
  // fast falling streaks + slower billows + fine vertical strands
  vec2 q1 = vec2(vUv.x * 7.0 + uOff, v * 3.0 - t * (1.7 + uOff * 0.11));
  float n1 = fbm(q1);
  vec2 q2 = vec2(vUv.x * 16.0 + uOff * 2.0, v * 7.0 - t * (2.6 + uOff * 0.13));
  float n2 = fbm(q2);
  float streak = smoothstep(0.28, 0.72, n1 * 0.62 + n2 * 0.38);
  float strand = smoothstep(0.40, 0.80, noise(vec2(vUv.x * 34.0 + uOff * 5.0, v * 2.2 - t * 1.1)));
  vec3 deep = vec3(0.28, 0.47, 0.66) * (1.0 - uNight * 0.55);
  vec3 mid = vec3(0.60, 0.77, 0.90) * (1.0 - uNight * 0.45);
  vec3 white = mix(vec3(0.95, 0.98, 1.0), uSunColor, 0.25) * (1.0 - uNight * 0.35);
  vec3 col = mix(deep, mid, streak);
  col = mix(col, white, clamp(pow(n1, 2.2) * 0.85 + strand * streak * 0.55, 0.0, 1.0));
  col += white * pow(n1, 4.0) * 0.45;
  col = mix(col, white, smoothstep(0.55, 1.0, v) * 0.32);   // aerated white water grows toward the foot
  // broken, noise-modulated edges so the sheet never ends in a straight cut
  float en = noise(vec2(vUv.x * 9.0 + uOff, v * 14.0 - t * 1.2)) * 0.5 + noise(vec2(vUv.x * 23.0, v * 31.0 - t * 2.0)) * 0.5;
  float ew = 0.07 + 0.13 * en + 0.12 * v;
  float edge = smoothstep(0.0, ew, vUv.x) * smoothstep(1.0, 1.0 - ew, vUv.x);
  edge *= smoothstep(0.12, 0.42, en + 0.6 * (1.0 - abs(vUv.x - 0.5) * 2.0));
  float caps = smoothstep(0.0, 0.045, v) * smoothstep(1.0, 0.90, v);
  float a = edge * caps * (0.32 + 0.68 * streak) * (0.72 + 0.28 * strand);
  float dist = length(cameraPosition - vWorld);
  col = mix(col, uFog, 1.0 - exp(-pow(dist * uFogDensity, 2.0)));
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`;

function makeFallMaterial(off) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uOff: { value: off }, uFogDensity: { value: 0.0017 }, uNight: { value: 0 },
      uSunColor: { value: new THREE.Color(1, 0.85, 0.65) }, uFog: { value: new THREE.Color('#e8c79d') },
    },
    vertexShader: FALL_VERT, fragmentShader: FALL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
}

// ── waterfall ribbons that hug the cliff face ──
// ctrl: [[y, zOffsetFromCliffFace], ...] top → bottom. Each column follows cliffLine(x), so the fall sits flush on the rock.
function makeFallRibbon(cx, ctrl, opts = {}) {
  const rows = opts.rows || 46, cols = opts.cols || 12;
  const w = opts.w || 12, spread = opts.spread || 0.08, lateral = opts.lateral || 0, layerOff = opts.layerOff || 0;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const f = t * (ctrl.length - 1), k = Math.min(ctrl.length - 2, Math.floor(f)), fr = f - k;
    const y = lerp(ctrl[k][0], ctrl[k + 1][0], fr);
    const zOff = lerp(ctrl[k][1], ctrl[k + 1][1], fr);
    const hw = (w * 0.5) * (1 + spread * t);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const x = cx + lateral * t + (u - 0.5) * 2 * hw + Math.sin(t * 9 + u * 4) * 0.12;
      const z = cliffFaceZ(x, y) + zOff + layerOff + Math.sin(u * Math.PI) * (opts.bow || 0.25);
      pos.push(x, y, z);
      uv.push(u, t);
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ── GPU spray / foam particle clouds (points) ──
const SPRAY_VERT = /* glsl */`
  attribute vec3 aOrigin; attribute vec3 aVel; attribute vec4 aSeed; // phase, rate, size0, size1
  uniform float uTime, uScale, uLife, uGravity, uTurb;
  varying float vA;
  void main() {
    float t = fract(uTime * aSeed.y / uLife + aSeed.x);
    float tt = t * uLife;
    vec3 p = aOrigin + aVel * tt + vec3(0.0, -0.5 * uGravity * tt * tt, 0.0);
    p.x += sin(uTime * 0.9 + aSeed.x * 40.0 + p.y * 0.6) * uTurb * t;
    p.z += cos(uTime * 0.7 + aSeed.x * 31.0) * uTurb * 0.8 * t;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = mix(aSeed.z, aSeed.w, t);
    gl_PointSize = clamp(size * uScale / max(1.0, -mv.z), 1.0, 220.0);
    vA = sin(3.14159 * min(1.0, t * 1.06)) * (1.0 - t * 0.35);
  }`;
const SPRAY_FRAG = /* glsl */`
  precision highp float;
  varying float vA;
  uniform vec3 uColor, uFog; uniform float uOpacity, uFogDensity, uNight;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.06, d) * vA * uOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
  }`;

function makeSpray(rng, defs) {
  // defs: array of functions returning {o:[x,y,z], v:[x,y,z], p:phase, r:rate, s0, s1}
  const n = defs.length;
  const o = new Float32Array(n * 3), v = new Float32Array(n * 3), s = new Float32Array(n * 4);
  defs.forEach((d, i) => {
    o.set(d.o, i * 3); v.set(d.v, i * 3);
    s[i * 4] = d.p; s[i * 4 + 1] = d.r; s[i * 4 + 2] = d.s0; s[i * 4 + 3] = d.s1;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(o, 3));
  g.setAttribute('aOrigin', new THREE.BufferAttribute(o, 3));
  g.setAttribute('aVel', new THREE.BufferAttribute(v, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(s, 4));
  return g;
}

// ── organic lake water mesh + shoreline dressing (v2.1) ────────────
function buildLakeGeometry() {
  const SEG = 84, RINGS = [0.16, 0.34, 0.52, 0.68, 0.82, 0.93, 1.01, 1.07, 1.14];   // × radius(θ) — the last ring tucks under the bank
  const R0 = LAKE.r * 1.32;                                    // uv scale for the radial foam mask
  const pos = [LAKE.x, WATER_Y - 0.02, LAKE.z], uv = [0.5, 0.5], idx = [];
  for (let r = 0; r < RINGS.length; r++) {
    const k = RINGS[r];
    for (let s = 0; s < SEG; s++) {
      const th = (s / SEG) * TAU;
      const R = lakeRadius(th) * k;
      const dx = Math.cos(th) * R, dz = (Math.sin(th) * R) / LAKE_SQ;
      pos.push(LAKE.x + dx, WATER_Y - 0.02, LAKE.z + dz);
      uv.push(0.5 + dx / (2 * R0), 0.5 + dz / (2 * R0));
    }
  }
  for (let s = 0; s < SEG; s++) idx.push(0, 1 + (s + 1) % SEG, 1 + s);
  for (let r = 0; r < RINGS.length - 1; r++) {
    const a0 = 1 + r * SEG, b0 = 1 + (r + 1) * SEG;
    for (let s = 0; s < SEG; s++) {
      const s1 = (s + 1) % SEG;
      idx.push(a0 + s, a0 + s1, b0 + s, a0 + s1, b0 + s1, b0 + s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function dressLakeShore(group) {
  const rng = mulberry32(9041);
  const shore = (th, k) => {
    const R = lakeRadius(th) * k;
    return [LAKE.x + Math.cos(th) * R, LAKE.z + (Math.sin(th) * R) / LAKE_SQ];
  };
  // ── shoreline boulders: half-sunk rocks in the shallows + dry rocks on the bank ──
  const rockDry = pbrMat('rock_wall_02', { gain: 1.42, tint: [0.8, 0.82, 0.78], normal: 1.25 });
  const rockWet = pbrMat('rock_wall_02', { gain: 0.82, tint: [0.58, 0.6, 0.58], normal: 1.2 });
  for (let i = 0; i < 40; i++) {
    const th = rng() * TAU;
    const shallow = i < 24;
    const k = shallow ? 0.58 + rng() * 0.34 : 0.97 + rng() * 0.14;
    const [x, z] = shore(th, k);
    const gy = terrainHeight(x, z);
    const s = (shallow ? 0.7 : 0.55) + rng() * (shallow ? 1.5 : 0.9);
    const m = new THREE.Mesh(rockGeo(110 + i, 1, 0.34, [1, 0.6 + rng() * 0.24, 0.86]), gy < WATER_Y ? rockWet : rockDry);
    m.position.set(x, Math.max(gy, WATER_Y - 0.25) - 0.12 * s, z);
    m.scale.set(s * (0.9 + rng() * 0.5), s, s * (0.9 + rng() * 0.5));
    m.rotation.y = rng() * TAU;
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
  // ── reed beds: one merged geometry of tapered blades hugging the waterline + the islet ──
  const rp = [], rc = [], ri = [];
  let base = 0;
  const addBlade = (x, y, z, h, w, az, lean, col) => {
    const ca = Math.cos(az), sa = Math.sin(az);
    const hs = [0, 0.46, 1.0], ws = [w, w * 0.78, 0.0];
    for (let q = 0; q < 3; q++) {
      const yy = y + h * hs[q];
      const off = lean * hs[q] * hs[q];
      const cx = x + ca * off, cz = z + sa * off;
      const px = -sa * ws[q], pz = ca * ws[q];
      rp.push(cx - px, yy, cz - pz, cx + px, yy, cz + pz);
      rc.push(col[0], col[1], col[2], col[0], col[1], col[2]);
    }
    for (let q = 0; q < 2; q++) { const a = base + q * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    base += 6;
  };
  const addClump = (x, y, z, n) => {
    for (let b = 0; b < n; b++) {
      const a = rng() * TAU, r = rng() * 0.34;
      const bx = x + Math.cos(a) * r, bz = z + Math.sin(a) * r;
      const dry = rng();
      const col = [lerp(0.14, 0.36, dry), lerp(0.2, 0.31, dry), lerp(0.07, 0.14, dry)];
      addBlade(bx, y - 0.05, bz, 0.75 + rng() * 1.1, 0.024 + rng() * 0.022, rng() * TAU, (rng() - 0.5) * 0.5, col);
    }
  };
  let clumps = 0;
  for (let i = 0; i < 4200 && clumps < 170; i++) {
    const th = rng() * TAU;
    const k = 0.9 + rng() * 0.24;
    const [x, z] = shore(th, k);
    const gy = terrainHeight(x, z);
    if (gy < WATER_Y - 0.3 || gy > WATER_Y + 0.42) continue;
    // a reedy cove: the west and south-east lobes get thicker beds
    const cove = 0.55 + 0.45 * Math.sin(th * 2 + 1.9);
    if (rng() > 0.35 + 0.65 * cove) continue;
    addClump(x, gy, z, 6 + Math.floor(rng() * 7));
    clumps++;
  }
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU, r = 2.6 + rng() * 2.6;
    const x = ISLET.x + Math.cos(a) * r, z = ISLET.z + (Math.sin(a) * r) / 1.05;
    const gy = terrainHeight(x, z);
    if (gy < WATER_Y - 0.1) continue;
    addClump(x, gy, z, 4 + Math.floor(rng() * 5));
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
  rg.setIndex(ri); rg.computeVertexNormals();
  const reeds = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1.0 }));
  reeds.castShadow = true; reeds.receiveShadow = true; reeds.frustumCulled = false;
  group.add(reeds);
  // ── low drifting mist over the waterline ──
  const mistTex = makeSoftDisc('rgba(226,238,250,1)', 'rgba(226,238,250,0)');
  const lakeMists = [];
  for (let i = 0; i < 16; i++) {
    const th = rng() * TAU;
    const k = 0.35 + rng() * 0.68;
    const [x, z] = shore(th, k);
    const mat = new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.08, depthWrite: false, fog: true });
    const sp = new THREE.Sprite(mat);
    const s = 11 + rng() * 12;
    sp.scale.set(s * 1.5, s * 0.55, 1);
    sp.renderOrder = 8;
    const y = WATER_Y + 0.9 + rng() * 1.1;
    sp.position.set(x, y, z);
    group.add(sp);
    lakeMists.push({ sp, mat, x, y, z, dx: 2 + rng() * 3, dz: 1.5 + rng() * 2.5, ph: rng() * TAU, spd: 0.05 + rng() * 0.05, op: 0.055 + rng() * 0.055, o: rng() * TAU });
  }
  return lakeMists;
}

export function buildWater(scene) {
  const group = new THREE.Group();
  group.name = 'water';
  scene.add(group);

  // ── river ribbon (runs into the southern lake) ──
  const rows = 116, cols = 6;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    // v2.1: the ribbon now stops at the organic lake shore (z≈150) and flares open into the mouth instead of
    // running straight across the lake surface as a seam
    const z = lerp(-43, 150.5, i / rows);
    const cx = riverX(z);
    const flow = (z + 43) / 8;
    const w = 9.8 * lerp(1, 0.16, smoothstep(128, 150.5, z));
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      pos.push(cx + (u - 0.5) * w, WATER_Y, z);
      uv.push(u, flow);
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  rg.setIndex(idx);
  rg.computeVertexNormals();
  const riverMat = makeWaterMaterial(false);
  const river = new THREE.Mesh(rg, riverMat);
  river.renderOrder = 2;
  group.add(river);

  // ── plunge pool ──
  const pg = new THREE.CircleGeometry(POOL.r, 48, 0, TAU);
  pg.rotateX(-Math.PI / 2);
  pg.translate(POOL.x, WATER_Y, POOL.z);
  const poolMat = makeWaterMaterial(true);
  const pool = new THREE.Mesh(pg, poolMat);
  pool.renderOrder = 2;
  group.add(pool);

  // ── southern lake (river mouth) — organic lobed shoreline mesh (v2.1: replaces the round disc) ──
  const lake = new THREE.Mesh(buildLakeGeometry(), makeWaterMaterial(true, 0.22));
  lake.renderOrder = 1;
  group.add(lake);
  const lakeMists = dressLakeShore(group);

  // ── two-tier waterfall hugging the sheer cliff face (upper tier → rock ledge lip → lower tier → pool) ──
  const cz = cliffEdgeZ(FALL_X);
  const UPPER = [[PLATEAU_Y + 0.9, 0.5], [48, 1.15], [40, 1.4], [33, 1.35], [28.6, 1.3], [27.0, 1.45]];
  const LOWER = [[27.65, 0.85], [27.25, 1.5], [26.85, 2.55], [26.45, 3.75], [25.5, 4.0], [22.5, 3.6], [16.5, 2.95], [9.5, 2.2], [3.5, 1.7], [0.12, 1.45]];
  const fallDefs = [
    { ctrl: UPPER, w: 13.4, spread: 0.12, lateral: 0.25, bow: 0.3 },
    { ctrl: LOWER, w: 14.2, spread: 0.3, lateral: -0.35, bow: 0.4 },
  ];
  const fallMats = [];
  for (const d of fallDefs) {
    for (let layer = 0; layer < 2; layer++) {
      const m = makeFallMaterial(layer === 0 ? 0.0 : 1.7 + layer);
      fallMats.push(m);
      const geo = makeFallRibbon(FALL_X + (layer ? -0.45 : 0.35), d.ctrl, {
        w: d.w * (layer ? 0.9 : 1), spread: d.spread, lateral: d.lateral,
        bow: d.bow, layerOff: layer ? 0.38 : 0, rows: 52, cols: 12,
      });
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = 4 + layer;
      group.add(mesh);
    }
  }

  // soft foam veil across the ledge lip (additive, alpha fades at its rim so it never reads as a bar)
  const lipZ = cliffFaceZ(FALL_X, 26.9) + 3.0;
  const lipMat = new THREE.MeshBasicMaterial({ map: makeSoftDisc('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)', 128), color: 0xf4f8ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const lip = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 6.0), lipMat);
  lip.position.set(FALL_X, 26.95, lipZ + 0.3);
  lip.rotation.x = -Math.PI / 2;
  lip.renderOrder = 6;
  group.add(lip);

  // pool impact splash ring
  const splashZ = cliffFaceZ(FALL_X, 0.3) + 1.1;
  const splash = new THREE.Mesh(new THREE.RingGeometry(1.5, 8.5, 40), new THREE.MeshBasicMaterial({
    color: 0xf2f7ff, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
  }));
  splash.rotation.x = -Math.PI / 2;
  splash.position.set(FALL_X, WATER_Y + 0.08, splashZ);
  splash.renderOrder = 3;
  group.add(splash);
  // secondary outer foam halo at the base
  const splash2 = new THREE.Mesh(new THREE.RingGeometry(6.0, 11.5, 44), new THREE.MeshBasicMaterial({
    color: 0xeef5ff, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide,
  }));
  splash2.rotation.x = -Math.PI / 2;
  splash2.position.set(FALL_X, WATER_Y + 0.1, splashZ + 0.6);
  splash2.renderOrder = 3;
  group.add(splash2);

  // ── spray / foam particles: ledge lip, plunge pool, mid-fall wisps ──
  const rng = mulberry32(4242);
  const sprayGroup = new THREE.Group();
  group.add(sprayGroup);
  const sprayDefs = [
    { // lip spray: water bursting outward off the rock shelf
      n: 150, life: 1.15, gravity: 6.5, turb: 0.35, opacity: 0.82, color: 0xf3f8ff,
      gen: () => ({
        o: [FALL_X + (rng() - 0.5) * 12.2, 27.0 + rng() * 0.35, lipZ + 0.4 - rng() * 2.6],
        v: [(rng() - 0.5) * 1.3, 0.4 + rng() * 1.6, 1.4 + rng() * 3.2],
        p: rng(), r: 0.85 + rng() * 0.4, s0: 0.45 + rng() * 0.45, s1: 1.5 + rng() * 1.3,
      }),
    },
    { // pool impact: tall column of spray and foam
      n: 190, life: 1.5, gravity: 7.5, turb: 0.5, opacity: 0.8, color: 0xf6faff,
      gen: () => ({
        o: [FALL_X + (rng() - 0.5) * 13, 0.5 + rng() * 0.6, splashZ + 1.4 - rng() * 4.4],
        v: [(rng() - 0.5) * 3.0, 3.2 + rng() * 6.0, 0.6 + rng() * 3.4],
        p: rng(), r: 0.8 + rng() * 0.45, s0: 0.7 + rng() * 0.7, s1: 2.4 + rng() * 2.4,
      }),
    },
    { // mid-fall drifting mist wisps along the face
      n: 70, life: 2.4, gravity: -0.6, turb: 0.9, opacity: 0.22, color: 0xeaf2ff,
      gen: () => ({
        o: [FALL_X + (rng() - 0.5) * 15, 3.2 + rng() * 23, cliffFaceZ(FALL_X, 14) + 1.9 + rng() * 2.4],
        v: [(rng() - 0.5) * 0.9, 0.5 + rng() * 0.9, 0.5 + rng() * 1.3],
        p: rng(), r: 0.5 + rng() * 0.4, s0: 2.2 + rng() * 1.6, s1: 4.5 + rng() * 2.4,
      }),
    },
  ];
  const sprayUniformSets = [];
  for (const sd of sprayDefs) {
    const defs = Array.from({ length: sd.n }, sd.gen);
    const geo = makeSpray(rng, defs);
    const u = {
      uTime: { value: 0 }, uScale: { value: 700 }, uLife: { value: sd.life }, uGravity: { value: sd.gravity },
      uTurb: { value: sd.turb }, uColor: { value: new THREE.Color(sd.color) }, uFog: { value: new THREE.Color('#e8c79d') },
      uOpacity: { value: sd.opacity }, uFogDensity: { value: 0.0017 }, uNight: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SPRAY_VERT, fragmentShader: SPRAY_FRAG, transparent: true, depthWrite: false, fog: false });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 9;
    sprayGroup.add(pts);
    sprayUniformSets.push({ u, baseOpacity: sd.opacity });
  }

  // ── mist sprites ──
  const discTex = makeSoftDisc('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 128);
  const mists = [];
  function addMist(n, x0, y0, z0, spreadX, spreadY, spreadZ, s0, s1, opacity) {
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: discTex, color: 0xfff4e2, transparent: true, opacity: 0, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      sp.renderOrder = 8;
      const p = {
        sp, mat, x0, y0, z0, spreadX, spreadY, spreadZ, s0, s1, opacity,
        life: rng() * 7, max: 5.5 + rng() * 3.5, ox: rng() - 0.5, oy: rng(), oz: rng() - 0.5, rise: 0.7 + rng() * 1.3, drift: (rng() - 0.5) * 1.4,
      };
      group.add(sp);
      mists.push(p);
    }
  }
  // plunge-pool cloud (bigger) and mid-ledge spray (smaller)
  addMist(26, FALL_X, 1.0, splashZ + 1.2, 11, 13, 6, 3.6, 10.5, 0.17);
  addMist(12, FALL_X, 26.7, lipZ + 0.8, 6.0, 3.6, 2.6, 1.5, 4.4, 0.2);
  addMist(8, FALL_X, 12.0, cliffFaceZ(FALL_X, 12) + 2.8, 7, 8, 3, 2.6, 6.5, 0.09);

  // ── faint rainbow in the spray (only when the sun is up) ──
  const bowMat = new THREE.MeshBasicMaterial({
    map: makeSpraybow(), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
  });
  const bow = new THREE.Mesh(new THREE.PlaneGeometry(26, 22), bowMat);
  bow.position.set(FALL_X + 9, 8.0, -31);
  bow.rotation.y = -0.35;
  bow.renderOrder = 7;
  group.add(bow);

  const waterUniforms = [riverMat, poolMat, lake.material];

  return {
    group, riverMat, poolMat, lakeMat: lake.material, fallMats, bowMat, mists, river, pool, lake, splash,
    update(dt, sky, camera) {
      const c = sky.cur;
      // drifting low mist over the lake shore (v2.1)
      for (const lm of lakeMists) {
        lm.ph += dt * lm.spd;
        lm.sp.position.set(lm.x + Math.sin(lm.ph) * lm.dx, lm.y + Math.sin(lm.ph * 1.7) * 0.25, lm.z + Math.cos(lm.ph * 0.8) * lm.dz);
        lm.mat.opacity = lm.op * (0.72 + 0.28 * Math.sin(lm.ph * 1.3 + lm.o)) * (1 - c.night * 0.25);
        lm.mat.color.copy(c.horizon).lerp(new THREE.Color(1, 1, 1), 0.6);
      }
      for (const m of waterUniforms) {
        const u = m.uniforms;
        u.uTime.value += dt;
        u.uSunDir.value.copy(c.sunDir);
        u.uSunColor.value.copy(c.sunColor);
        u.uZenith.value.copy(c.zenith);
        u.uHorizon.value.copy(c.horizon);
        u.uFog.value.copy(c.fog);
        u.uFogDensity.value = c.fogDensity;
        u.uDeep.value.copy(c.waterDeep);
      }
      for (const m of fallMats) {
        const u = m.uniforms;
        u.uTime.value += dt;
        u.uFog.value.copy(c.fog);
        u.uFogDensity.value = c.fogDensity;
        u.uSunColor.value.copy(c.sunColor);
        u.uNight.value = c.night;
      }
      // spray points: perspective scale follows the camera fov
      const pxH = (typeof window !== 'undefined' ? window.innerHeight : 720) * 1.0;
      const pointScale = pxH / (2 * Math.tan((camera.fov * Math.PI) / 360));
      for (const s of sprayUniformSets) {
        const u = s.u;
        u.uTime.value += dt;
        u.uScale.value = pointScale;
        u.uFog.value.copy(c.fog);
        u.uFogDensity.value = c.fogDensity;
        u.uNight.value = c.night;
        // the sprites get a cool moonlit tint at night, warm sunlight at golden hour
        u.uColor.value.set(0xf4f8ff).lerp(c.sunColor, 0.22 * (1 - c.night)).lerp(c.hemiSky, 0.25 * c.night);
        u.uOpacity.value = s.baseOpacity * (1 - c.night * 0.28);
      }
      bowMat.opacity = 0.30 * (1 - c.night) * (c.sunK > 0.5 ? 1 : 0.5);
      bowMat.color.setScalar(1 - c.night * 0.8);
      splash.material.opacity = 0.30 + 0.06 * Math.sin(sky.time * 2.1);
      splash2.material.opacity = 0.13 + 0.03 * Math.sin(sky.time * 1.6 + 1.0);
      lipMat.opacity = (0.5 + 0.07 * Math.sin(sky.time * 3.1)) * (1 - c.night * 0.4);

      // mist: rising, spreading, fading sprites
      for (const m of mists) {
        m.life += dt;
        if (m.life > m.max) { m.life = 0; m.ox = (Math.random() - 0.5); m.oy = Math.random(); m.oz = (Math.random() - 0.5); }
        const k = m.life / m.max;
        const x = m.x0 + m.ox * m.spreadX + m.drift * m.life * 0.6;
        const y = m.y0 + m.oy * m.spreadY * 0.5 + k * m.rise * 3.4;
        const z = m.z0 + m.oz * m.spreadZ + 2.2 * k;
        m.sp.position.set(x, y, z);
        const s = lerp(m.s0, m.s1, Math.sqrt(k));
        m.sp.scale.set(s, s * 0.8, 1);
        m.mat.opacity = Math.sin(Math.PI * Math.min(1, k * 1.05)) * m.opacity * (1 - c.night * 0.45);
        m.mat.color.copy(c.horizon).lerp(new THREE.Color(1, 1, 1), 0.55);
      }
    },
  };
}
