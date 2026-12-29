// Skyfall Vale — world layout, terrain height field, river / plunge pool / waterfalls / mist
import * as THREE from 'three';
import {
  clamp, lerp, smoothstep, valueNoise2, fbm2, hash2, mulberry32, TAU, jitter,
} from './util.js';
import { makeSoftDisc, makeSpraybow, makeGroundDetail } from './textures.js';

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

// city terrace (flattened plateau) — x∈[-26,66], z∈[-126,-58]
export function cityMask(x, z) {
  const d = Math.max(Math.abs(x - 20) - 46, Math.abs(z + 92) - 34);
  return 1 - smoothstep(-3, 5, d);
}

function valleyBase(x, z) {
  let h = 1.6 + 1.1 * Math.sin(x * 0.021 + 0.7) * Math.cos(z * 0.017 + 0.2) + 0.55 * Math.sin((x * 0.8 + z) * 0.037);
  const wx = Math.max(0, -x - 78); h += wx * wx * 0.0042;
  const sz = Math.max(0, z - 108); h += sz * sz * 0.006;
  const ex = Math.max(0, x - 152); h += ex * ex * 0.006;
  // river carve (fades out where the pool takes over)
  const rk = smoothstep(-47, -38, z);
  const d = Math.abs(x - riverX(z));
  const k = (1 - smoothstep(4.6, 9.5, d)) * rk;
  h = lerp(h, -1.35, k);
  // plunge pool
  const pr = Math.hypot(x - POOL.x, z - POOL.z);
  const pk = 1 - smoothstep(10.5, 16.5, pr);
  h = lerp(h, -1.65, pk);
  return h;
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
  const jag = 1.1 * Math.sin(x * 0.27 + 0.6) + 0.7 * Math.sin(x * 0.63 + 1.9) + 0.5 * Math.sin(x * 0.11);
  const cz = cliffLine(x) + jag;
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
    return lerp(hc, hf, w);
  }
  return hc;
}

// ───────────────────────── Pilgrim Stair polyline ─────────────────────────
const STAIR_CTRL = [
  [150, 30], [145, 12], [139, -6], [134, -24], [129, -42], [124, -60], [118, -78], [112, -96],
  [105, -114], [96, -130], [82, -134], [74, -118], [67, -100], [56, -90], [36, -82], [20, -80],
  [20, -64], [20, -55], [28, -54.7],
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
  grassA: new THREE.Color('#4e6b2c'), grassB: new THREE.Color('#7f9440'), grassDry: new THREE.Color('#a8964f'),
  platA: new THREE.Color('#5d7a3f'), platB: new THREE.Color('#8a9a56'),
  rockA: new THREE.Color('#8a857d'), rockB: new THREE.Color('#c6bfb0'), rockC: new THREE.Color('#56534f'),
  sand: new THREE.Color('#8a7a5c'), marble: new THREE.Color('#cfc8b8'),
};
const _c = new THREE.Color(), _c2 = new THREE.Color();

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

  // wet dark rock around the waterfall
  const wd = Math.hypot(x - FALL_X, z + 45);
  if (wd < 16) out.multiplyScalar(lerp(0.62, 1, smoothstep(6, 16, wd)));
  // moss splash on cliff near fall
  if (wd < 11 && h > 4 && h < 58) out.lerp(new THREE.Color('#3d5a2c'), 0.35);

  // city terrace marble
  const cm = cityMask(x, z);
  if (cm > 0.01) out.lerp(COL.marble, cm * 0.9);
  // paved village squares / paths handled by meshes; slight worn look at the bridge approaches
  return out;
}

export function buildTerrain(scene) {
  const W = 440, D = 400, SX = 300, SZ = 276;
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
  for (let i = 0; i < N; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const slope = 1 - nrm.getY(i);
    colorAt(x, z, y, slope, _c2);
    colors[i * 3] = _c2.r; colors[i * 3 + 1] = _c2.g; colors[i * 3 + 2] = _c2.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // unstretch the detail texture on steep cliff faces: add an elevation term to v on steep vertices
  {
    const uv = geo.attributes.uv;
    for (let i = 0; i < N; i++) {
      const slope = 1 - nrm.getY(i);
      if (slope > 0.3) uv.setY(i, uv.getY(i) + pos.getY(i) * 0.0026 * smoothstep(0.3, 0.65, slope));
    }
    uv.needsUpdate = true;
  }

  // ground detail texture
  const detail = makeGroundDetail();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: detail, roughness: 0.96, metalness: 0.0,
  });  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  scene.add(mesh);

  return { mesh, material: mat, detailTexture: detail };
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
uniform float uTime, uPool, uFogDensity;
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
  float foam = clamp(edge * smoothstep(0.52, 0.86, fn) * 0.5 + impact * (0.34 + 0.42 * fn), 0.0, 1.0);
  col = mix(col, mix(vec3(0.80, 0.88, 0.96), uSunColor, 0.35), foam * 0.8);

  float dist = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  col = mix(col, uFog, fogF);
  gl_FragColor = vec4(col, 0.82 + 0.14 * foam);
}
`;

function makeWaterMaterial(pool) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPool: { value: pool ? 1 : 0 }, uFogDensity: { value: 0.0017 },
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
  vec2 q = vec2(vUv.x * 5.5 + uOff, v * 2.4 - uTime * (1.55 + uOff * 0.11));
  float n1 = fbm(q);
  float n2 = fbm(q * vec2(2.1, 1.4) + vec2(uOff * 3.0, -uTime * 0.7));
  float streak = smoothstep(0.30, 0.78, n1 * 0.7 + n2 * 0.3);
  vec3 deep = vec3(0.42, 0.62, 0.80) * (1.0 - uNight * 0.55);
  vec3 white = mix(vec3(0.93, 0.97, 1.0), uSunColor, 0.28) * (1.0 - uNight * 0.35);
  vec3 col = mix(deep, white, streak);
  col += white * pow(n1, 3.0) * 0.45;
  float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
  float caps = smoothstep(0.0, 0.05, v) * smoothstep(1.0, 0.90, v);
  float a = edge * caps * (0.58 + 0.42 * streak);
  float dist = length(cameraPosition - vWorld);
  col = mix(col, uFog, 1.0 - exp(-pow(dist * uFogDensity, 2.0)));
  gl_FragColor = vec4(col, a);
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

function makeFallRibbon(cx, zTop, yTop, yBot, width, bulge, lateral = 0) {
  const rows = 26, cols = 6;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = lerp(yTop, yBot, Math.pow(t, 1.18));
    const z = zTop + bulge * t * t;
    const hw = (width * 0.5) * (1 + 0.16 * t);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const x = cx + lateral * t + (u - 0.5) * 2 * hw + Math.sin(t * 9 + u * 4) * 0.12;
      pos.push(x, y, z + Math.sin(u * Math.PI) * 0.6);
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

export function buildWater(scene) {
  const group = new THREE.Group();
  group.name = 'water';
  scene.add(group);

  // ── river ribbon ──
  const rows = 100, cols = 6;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const z = lerp(-43, 156, i / rows);
    const cx = riverX(z);
    const flow = (z + 43) / 8;
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      pos.push(cx + (u - 0.5) * 9.8, WATER_Y, z);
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

  // ── waterfalls (two tiers, two layers each for depth) — hung just in front of the cliff face ──
  const fallDefs = [
    // upper tier: cliff top (52) → ledge (26)
    { cx: FALL_X - 0.5, zTop: cliffLine(FALL_X) + 3.0, yTop: PLATEAU_Y + 0.6, yBot: 26.2, w: 11.5, bulge: 2.6, lateral: 0.5 },
    // lower tier: ledge (26) → plunge pool (0.3)
    { cx: FALL_X + 0.7, zTop: cliffLine(FALL_X) + 5.4, yTop: 26.4, yBot: 0.25, w: 14.5, bulge: 3.2, lateral: -0.6 },
  ];
  const fallMats = [];
  for (const d of fallDefs) {
    for (let layer = 0; layer < 2; layer++) {
      const m = makeFallMaterial(layer === 0 ? 0.0 : 1.7 + layer);
      fallMats.push(m);
      const geo = makeFallRibbon(d.cx + (layer ? -0.5 : 0.5), d.zTop - layer * 0.55, d.yTop, d.yBot, d.w * (layer ? 0.92 : 1), d.bulge + layer * 0.3, d.lateral);
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = 4 + layer;
      group.add(mesh);
    }
  }

  // ledge lip foam plane & pool splash ring
  const sprayMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, transparent: true, opacity: 0.55, depthWrite: false });
  const lip = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 2.4), sprayMat);
  lip.position.set(FALL_X, 26.3, cliffLine(FALL_X) + 7.0);
  lip.rotation.x = -Math.PI / 2;
  lip.renderOrder = 6;
  group.add(lip);

  const splash = new THREE.Mesh(new THREE.RingGeometry(1.5, 8.5, 40), new THREE.MeshBasicMaterial({
    color: 0xf2f7ff, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
  }));
  splash.rotation.x = -Math.PI / 2;
  splash.position.set(FALL_X, WATER_Y + 0.08, -43.2);
  splash.renderOrder = 3;
  group.add(splash);

  // ── mist sprites ──
  const rng = mulberry32(4242);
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
  addMist(26, FALL_X, 1.0, -42.5, 12, 15, 7, 5.5, 16.0, 0.24);
  addMist(10, FALL_X, 26.0, cliffLine(FALL_X) + 7.6, 6.5, 5, 3, 2.4, 6.5, 0.24);

  // ── faint rainbow in the spray (only when the sun is up) ──
  const bowMat = new THREE.MeshBasicMaterial({
    map: makeSpraybow(), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
  });
  const bow = new THREE.Mesh(new THREE.PlaneGeometry(26, 22), bowMat);
  bow.position.set(FALL_X + 9, 8.0, -30);
  bow.rotation.y = -0.35;
  bow.renderOrder = 7;
  group.add(bow);

  const waterUniforms = [riverMat, poolMat];

  return {
    group, riverMat, poolMat, fallMats, bowMat, mists, river, pool, splash,
    update(dt, sky, camera) {
      const c = sky.cur;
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
      bowMat.opacity = 0.30 * (1 - c.night) * (c.sunK > 0.5 ? 1 : 0.5);
      bowMat.color.setScalar(1 - c.night * 0.8);
      splash.material.opacity = 0.30 + 0.06 * Math.sin(sky.time * 2.1);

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
