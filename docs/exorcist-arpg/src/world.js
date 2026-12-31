// TALISMAN: ASHES OF JOSEON — the ruined rain-soaked shrine yard (procedural + bundled CC0 PBR)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, TAU, hash2, mulberry32 } from './util.js';
import { ASSET, pbrMat, rockSet, rockGeo } from './assets.js';
import { makeSealCircle, makeMoon, makeGlow, makeSmoke, makeTalisman, makeLanternTex, makeTotemTex, makeFlame, makeLeafMask, makeSpark } from './textures.js';

export const YARD_HALF = 14.4;
export const WALL_POS = 16.4;

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

function std(color, roughness = 0.85, metalness = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}
function box(w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 12, rx = 0, ry = 0, rz = 0, parent) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

function paint(geo, r, g, b) {
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ══════════════════════════════════════════════════════════════════════════════
// Lighting environment (IBL light box baked to a PMREM cube)
// ══════════════════════════════════════════════════════════════════════════════
export function buildEnvironmentMap(renderer) {
  const env = new THREE.Scene();
  const card = (w, h, c, k, pos, rot) => {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    mat.color.setRGB(c[0] * k, c[1] * k, c[2] * k);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    env.add(m);
  };
  const shellMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, toneMapped: false });
  shellMat.color.setRGB(0.012, 0.016, 0.036);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12), shellMat);
  env.add(shell);
  // cool moon overhead (north, low) + sky bounce
  card(10, 10, [0.62, 0.76, 1.0], 5.5, [-6, 13, -18], [0.5, 0, 0]);
  card(22, 22, [0.16, 0.22, 0.46], 1.1, [0, 18, 0], [Math.PI / 2, 0, 0]);
  // horizon glow band
  card(40, 5, [0.13, 0.16, 0.32], 0.8, [0, 5, -24], [0, 0, 0]);
  card(40, 5, [0.13, 0.16, 0.32], 0.8, [0, 5, 24], [0, Math.PI, 0]);
  // brazier warmth on the horizon (amber speculars on wet stone)
  for (const [bx, bz] of [[-5.4, 6.2], [6.6, 5.4], [5.8, -6.2], [-4.6, -7.8]]) {
    const a = Math.atan2(bx, bz), R = 16;
    card(2.6, 1.8, [1.0, 0.42, 0.12], 3.8, [Math.sin(a) * R, 2.2, Math.cos(a) * R], [0, a + Math.PI, 0]);
  }
  // crimson altar glow + red lantern accents
  card(3, 2, [1.0, 0.14, 0.18], 3.2, [0, 1.6, 3.4], [0, Math.PI, 0]);
  card(2, 1.4, [1.0, 0.2, 0.2], 2.6, [-3, 3.4, -14], [0, 0, 0]);
  card(1.4, 1.4, [0.2, 0.32, 1.0], 2.2, [3, 3.4, -14], [0, 0, 0]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.04);
  env.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  pmrem.dispose();
  return rt.texture;
}

// ══════════════════════════════════════════════════════════════════════════════
// Parametric Korean roof (hip roof with upturned corners)
// ══════════════════════════════════════════════════════════════════════════════
function roofSlope(w, d, ridgeLen, ridgeY, eaveY, lift, side, cols = 10, rows = 5) {
  const pos = [], uv = [], idx = [];
  const halfW = w / 2, halfD = d / 2, halfR = ridgeLen / 2;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = (c / cols) * 2 - 1;
      let x, z;
      if (side === 'front' || side === 'back') {
        const L = lerp(halfR, halfW, v);
        x = u * L; z = (side === 'front' ? 1 : -1) * v * halfD;
      } else {
        const D = lerp(0.0, halfD, v);
        const X = lerp(halfR, halfW, v);
        x = (side === 'left' ? -1 : 1) * X; z = u * D;
      }
      const y = lerp(ridgeY, eaveY, v) + lift * Math.pow(Math.abs(u), 2.6) * v * v;
      pos.push(x, y, z);
      uv.push((u * 0.5 + 0.5) * (side === 'front' || side === 'back' ? w : d) * 0.42, v * 2.2);
    }
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d2 = a + cols + 1, e = d2 + 1;
    if (side === 'front') idx.push(a, d2, b, b, d2, e);
    else if (side === 'back') idx.push(a, b, d2, b, e, d2);
    else if (side === 'right') idx.push(a, b, d2, b, e, d2);
    else idx.push(a, d2, b, b, d2, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildRoof(parent, { w, d, ridgeLen, ridgeY, eaveY, lift = 0.5, mat, x = 0, yBase = 0, z = 0, ridgeMat }) {
  const g = new THREE.Group();
  g.position.set(x, yBase, z);
  const geos = [
    roofSlope(w, d, ridgeLen, ridgeY, eaveY, lift, 'front'),
    roofSlope(w, d, ridgeLen, ridgeY, eaveY, lift, 'back'),
    roofSlope(w, d, ridgeLen, ridgeY, eaveY, lift, 'left', 5, 5),
    roofSlope(w, d, ridgeLen, ridgeY, eaveY, lift, 'right', 5, 5),
  ];
  const merged = mergeGeometries(geos, false);
  const m = new THREE.Mesh(merged, mat);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  geos.forEach((x2) => x2.dispose());
  // ridge beam + upturned end finials
  const rm = ridgeMat || std(0x1c222e, 0.8, 0.1);
  const ridge = box(ridgeLen + 0.35, 0.20, 0.26, rm, 0, ridgeY + 0.05, 0, 0, 0, 0, g);
  ridge.castShadow = true;
  for (const s of [-1, 1]) {
    const fin = cyl(0.03, 0.11, 0.55, rm, s * (ridgeLen / 2 + 0.26), ridgeY + 0.26, 0, 8, 0, 0, s * -0.75, g);
    fin.castShadow = true;
  }
  // eave boards (front / back)
  const em = std(0x2a1c12, 0.9);
  box(w * 0.98, 0.12, 0.12, em, 0, eaveY - 0.02, d * 0.47, 0, 0, 0, g);
  box(w * 0.98, 0.12, 0.12, em, 0, eaveY - 0.02, -d * 0.47, 0, 0, 0, g);
  box(0.12, 0.12, d * 0.92, em, w * 0.47, eaveY - 0.02, 0, 0, 0, 0, g);
  box(0.12, 0.12, d * 0.92, em, -w * 0.47, eaveY - 0.02, 0, 0, 0, 0, g);
  parent.add(g);
  return g;
}

// ══════════════════════════════════════════════════════════════════════════════
// Walls (giwa-capped Korean stone-and-plaster wall) with broken sections
// ══════════════════════════════════════════════════════════════════════════════
function buildWallRun(parent, mats, tileEnds, { x0, z0, x1, z1, h = 2.15, broken = null }) {
  // broken: {t0, t1} normalised span along the run that is collapsed low
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  const alongX = Math.abs(dx) > Math.abs(dz);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const rotY = alongX ? 0 : Math.PI / 2;
  const g = new THREE.Group();
  g.position.set(cx, 0, cz); g.rotation.y = rotY;
  parent.add(g);

  const seg = (a0, a1, hh, cap) => {
    const len = a1 - a0, mid = (a0 + a1) / 2;
    if (len < 0.05) return;
    // stone base
    const baseH = Math.min(0.85, hh * 0.42);
    box(len, baseH, 0.62, mats.wallStone, mid - L / 2, baseH / 2, 0, 0, 0, 0, g);
    // plaster body
    if (hh > baseH + 0.05) box(len, hh - baseH, 0.5, mats.wallPlaster, mid - L / 2, baseH + (hh - baseH) / 2, 0, 0, 0, 0, g);
    if (cap) {
      const capH = 0.34, cw = 0.62;
      box(len + 0.06, 0.07, 0.78, mats.wallCap, mid - L / 2, hh + 0.26, 0.20, -0.42, 0, 0, g);
      box(len + 0.06, 0.07, 0.78, mats.wallCap, mid - L / 2, hh + 0.26, -0.20, 0.42, 0, 0, g);
      box(len + 0.08, 0.15, 0.17, mats.wallRidge, mid - L / 2, hh + capH + 0.05, 0, 0, 0, 0, g);
      // round tile ends along both eaves (collect for instancing)
      const n = Math.max(2, Math.floor(len / 0.36));
      for (let i = 0; i <= n; i++) {
        const lx = mid - L / 2 + (-L / 2 + (i / n) * L) + L / 2;
        for (const s of [-1, 1]) {
          const lz = s * 0.385;
          const wx = cx + Math.cos(rotY) * (lx - L / 2) + Math.sin(rotY) * lz;
          const wz = cz - Math.sin(rotY) * (lx - L / 2) + Math.cos(rotY) * lz;
          tileEnds.push({ x: wx, y: hh + 0.08, z: wz, ry: rotY + (alongX ? 0 : 0), face: alongX ? s : s });
        }
      }
    }
  };

  if (!broken) seg(0, L, h, true);
  else {
    const b0 = broken.t0 * L, b1 = broken.t1 * L;
    seg(0, b0, h, true);
    seg(b0, b1, h * 0.42, false);
    seg(b1, L, h, true);
    // fallen rubble at the broken span
    const rnd = mulberry32(Math.floor(L * 31 + b0 * 7 + 11));
    for (let i = 0; i < 7; i++) {
      const lx = lerp(b0, b1, rnd()) - L / 2;
      const lz = (rnd() > 0.5 ? 1 : -1) * (0.5 + rnd() * 0.7);
      const wx = cx + Math.cos(rotY) * lx + Math.sin(rotY) * lz;
      const wz = cz - Math.sin(rotY) * lx + Math.cos(rotY) * lz;
      const chunk = new THREE.Mesh(i % 2 ? new THREE.CylinderGeometry(0.14, 0.14, 0.42, 7, 1, false, 0, Math.PI) : new THREE.BoxGeometry(0.32, 0.2, 0.26), i % 2 ? mats.rubbleTile : mats.rubbleStone);
      chunk.position.set(wx, 0.12 + rnd() * 0.1, wz);
      chunk.rotation.set(rnd() * 0.7, rnd() * TAU, rnd() * 0.7);
      chunk.castShadow = true; chunk.receiveShadow = true;
      parent.add(chunk);
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Bamboo / maple vegetation (merged geometry)
// ══════════════════════════════════════════════════════════════════════════════
function buildBambooCluster(seed, count = 12, height = 8) {
  const rnd = mulberry32(seed);
  const geos = [];
  for (let i = 0; i < count; i++) {
    const bx = (rnd() - 0.5) * 2.2, bz = (rnd() - 0.5) * 2.2;
    const h = height * (0.72 + rnd() * 0.4);
    const lean = (rnd() - 0.5) * 0.16, leanZ = (rnd() - 0.5) * 0.16;
    const segs = 5, sh = h / segs;
    let px = bx, pz = bz;
    for (let s = 0; s < segs; s++) {
      const r = 0.042 - s * 0.004;
      const g = new THREE.CylinderGeometry(r * 0.92, r, sh * 1.02, 6, 1);
      const shade = 0.28 + s * 0.045 + rnd() * 0.06;
      paint(g, 0.24 * shade * 2.2, 0.62 * shade * 2.0, 0.22 * shade * 2.2);
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(leanZ * s, 0, -lean * s));
      g.applyMatrix4(m);
      g.translate(px + lean * s * sh * 0.5 * s, s * sh + sh / 2, pz + leanZ * s * sh * 0.5 * s);
      geos.push(g);
      px += lean * s * sh * 0.4; pz += leanZ * s * sh * 0.4;
    }
    // leaf sprays near the top 3 nodes
    for (let l = 0; l < 13; l++) {
      const ty = h * (0.55 + rnd() * 0.45);
      const g = new THREE.PlaneGeometry(0.10 + rnd() * 0.05, 0.44 + rnd() * 0.2);
      const c = 0.55 + rnd() * 0.4;
      paint(g, 0.16 * c, 0.44 * c, 0.16 * c);
      g.rotateX(-0.9 + rnd() * 0.7); g.rotateY(rnd() * TAU); g.rotateZ((rnd() - 0.5) * 1.2);
      g.translate(px + (rnd() - 0.5) * 0.9, ty, pz + (rnd() - 0.5) * 0.9);
      geos.push(g);
    }
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function buildMapleTree(seed, scale = 1) {
  const rnd = mulberry32(seed);
  const geos = [];
  const bark = [];
  // trunk + branches as bent cylinders
  const branch = (x0, y0, z0, x1, y1, z1, r0, r1) => {
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const g = new THREE.CylinderGeometry(r1, r0, len, 7, 3);
    g.translate(0, len / 2, 0);
    const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(q);
    g.translate(x0, y0, z0);
    bark.push(g);
  };
  branch(0, 0, 0, 0.18, 2.4, 0.1, 0.30, 0.20);
  branch(0.18, 2.4, 0.1, 0.55, 4.3, 0.35, 0.20, 0.11);
  const tips = [[0.55, 4.3, 0.35]];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + rnd() * 0.8;
    const bx = Math.cos(a) * (1.3 + rnd() * 0.5), bz = Math.sin(a) * (1.3 + rnd() * 0.5), by = 3.5 + rnd() * 1.1;
    branch(0.2 + Math.cos(a) * 0.2, 2.2 + rnd() * 0.7, 0.15 + Math.sin(a) * 0.2, bx, by, bz, 0.13, 0.05);
    tips.push([bx, by, bz]);
  }
  const barkMat = std(0x241a14, 0.95);
  const barkGeo = mergeGeometries(bark, false);
  bark.forEach((g) => g.dispose());

  // canopy leaf cards
  const palette = [[0.72, 0.10, 0.08], [0.88, 0.20, 0.10], [0.58, 0.07, 0.08], [0.82, 0.30, 0.12], [0.66, 0.13, 0.12]];
  for (const [tx, ty, tz] of tips) {
    for (let i = 0; i < 150; i++) {
      const u = rnd() * 2 - 1, a = rnd() * TAU, rr = Math.sqrt(1 - u * u);
      const rad = 1.55 * Math.pow(rnd(), 0.45);
      const x = tx + Math.cos(a) * rr * rad, y = ty + u * rad * 0.78 + 0.35, z = tz + Math.sin(a) * rr * rad;
      const g = new THREE.PlaneGeometry(0.40 + rnd() * 0.18, 0.40 + rnd() * 0.18);
      const c = palette[Math.floor(rnd() * palette.length)];
      const k = 0.75 + rnd() * 0.5;
      paint(g, c[0] * k, c[1] * k, c[2] * k);
      g.rotateX((rnd() - 0.5) * 2.2); g.rotateY(rnd() * TAU); g.rotateZ((rnd() - 0.5) * 2.2);
      g.translate(x, y, z);
      geos.push(g);
    }
  }
  const leafGeo = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  const leafMat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: makeLeafMask(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.82,
    emissive: 0x2a0605, emissiveIntensity: 0.55,
  });
  const grp = new THREE.Group();
  const bm = new THREE.Mesh(barkGeo, barkMat); bm.castShadow = true; bm.receiveShadow = true; grp.add(bm);
  const lm = new THREE.Mesh(leafGeo, leafMat); lm.castShadow = true; lm.receiveShadow = true; grp.add(lm);
  grp.scale.setScalar(scale);
  return grp;
}

// ══════════════════════════════════════════════════════════════════════════════
// Small jangseung totem pole (carved face, horned cap)
// ══════════════════════════════════════════════════════════════════════════════
function buildJangseung(h = 2.9) {
  const g = new THREE.Group();
  const wood = std(0x3c2a1c, 0.9);
  const trunk = cyl(0.26, 0.32, h, wood, 0, h / 2, 0, 10);
  g.add(trunk);
  // face plate (carved texture) on the front
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.66), new THREE.MeshStandardMaterial({ map: makeTotemTex(), roughness: 0.85 }));
  face.position.set(0, h - 0.55, 0.275); face.castShadow = false;
  g.add(face);
  // hat stones
  const stone = std(0x2b313e, 0.9);
  cyl(0.42, 0.36, 0.16, stone, 0, h + 0.06, 0, 10, 0, 0, 0, g);
  cyl(0.28, 0.34, 0.28, stone, 0, h + 0.26, 0, 10, 0, 0, 0, g);
  // horns
  for (const s of [-1, 1]) {
    const horn = cyl(0.02, 0.07, 0.42, std(0x4a3a2a, 0.8), s * 0.22, h + 0.42, 0.02, 6, 0, 0, s * -0.5, g);
    horn.castShadow = true;
  }
  return g;
}

// ══════════════════════════════════════════════════════════════════════════════
// Sky dome shader (stars + drifting torn clouds + moon halo)
// ══════════════════════════════════════════════════════════════════════════════
function buildSky(scene) {
  const uniforms = {
    uTime: { value: 0 },
    uMoonDir: { value: new THREE.Vector3(-0.13, 0.40, -0.91).normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vDir; uniform float uTime; uniform vec3 uMoonDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for(int i=0;i<5;i++){ v += a*vnoise(p); p = p*2.03 + 17.3; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 zen = vec3(0.008, 0.013, 0.038);
        vec3 hor = vec3(0.042, 0.058, 0.125);
        vec3 col = mix(hor, zen, pow(clamp(h, 0.0, 1.0), 0.55));
        // stars
        vec2 sp = vec2(atan(d.z, d.x) * 146.0, asin(clamp(d.y, -1.0, 1.0)) * 146.0);
        float st = step(0.9965, hash(floor(sp))) * clamp(h * 2.4, 0.0, 1.0);
        col += vec3(0.72, 0.82, 1.0) * st * (0.5 + 0.5 * sin(uTime * 2.0 + hash(floor(sp)) * 40.0));
        // torn clouds: project ray onto a cloud plane
        vec2 cp = d.xz / max(d.y + 0.22, 0.08) * 1.15;
        float cl = fbm(cp * 0.9 + vec2(uTime * 0.012, uTime * 0.004));
        float cl2 = fbm(cp * 2.4 - vec2(uTime * 0.02, 0.0));
        float cloud = smoothstep(0.46, 0.78, cl * 0.78 + cl2 * 0.34);
        vec3 cloudCol = vec3(0.040, 0.052, 0.098) + vec3(0.16, 0.20, 0.32) * pow(clamp(dot(d, uMoonDir), 0.0, 1.0), 3.0);
        col = mix(col, cloudCol, cloud * smoothstep(0.0, 0.25, d.y) * 0.82);
        // moon halo
        float md = clamp(dot(d, uMoonDir), 0.0, 1.0);
        col += vec3(0.52, 0.60, 0.85) * (pow(md, 180.0) * 1.1 + pow(md, 22.0) * 0.22 + pow(md, 5.0) * 0.05);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  scene.add(mesh);
  return { mesh, uniforms };
}

// ══════════════════════════════════════════════════════════════════════════════
// Main builder
// ══════════════════════════════════════════════════════════════════════════════
export function buildWorld(scene, renderer) {
  const root = new THREE.Group();
  root.name = 'yard';
  scene.add(root);

  scene.fog = new THREE.FogExp2(0x060b16, 0.0142);
  scene.background = new THREE.Color(0x04070f);

  const sky = buildSky(scene);

  // ── lights ── (one cold moon key + thin cool fill; the warm pools come only from the braziers)
  const moonLight = new THREE.DirectionalLight(0x9ab6ff, 2.7);
  moonLight.position.set(-13, 30, -26);
  moonLight.target.position.set(0, 0, 0);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.left = -22; moonLight.shadow.camera.right = 22;
  moonLight.shadow.camera.top = 22; moonLight.shadow.camera.bottom = -22;
  moonLight.shadow.camera.near = 4; moonLight.shadow.camera.far = 80;
  moonLight.shadow.bias = -0.0008; moonLight.shadow.normalBias = 0.03;
  scene.add(moonLight, moonLight.target);
  const hemi = new THREE.HemisphereLight(0x21365c, 0x0d0907, 0.30);
  scene.add(hemi);
  const fill = new THREE.DirectionalLight(0x4f66a0, 0.58);
  fill.position.set(18, 14, 22);
  scene.add(fill);

  // ── materials ──
  const M = {
    ground: pbrMat('cobblestone_02', { rx: 13, ry: 13, gain: 0.20, tint: [0.56, 0.64, 0.86], roughness: 1.0, metalness: 0.0, envMapIntensity: 0.25 }),
    flagstone: pbrMat('marble_tiles', { rx: 1.55, ry: 1.55, gain: 0.08, tint: [0.52, 0.60, 0.84], normal: 0.8, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.16 }),
    wallStone: pbrMat('rock_wall_02', { rx: 4, ry: 1.4, gain: 0.36, tint: [0.76, 0.80, 0.95], roughness: 1.0, metalness: 0.0, envMapIntensity: 0.15 }),
    wallPlaster: pbrMat('worn_plaster_wall', { rx: 4, ry: 1, gain: 0.30, tint: [0.74, 0.78, 0.92], roughness: 1.0, envMapIntensity: 0.15 }),
    wallCap: pbrMat('clay_roof_tiles_02', { rx: 5, ry: 1, gain: 0.26, tint: [0.50, 0.56, 0.72], roughness: 1.0, metalness: 0.0, envMapIntensity: 0.15, side: THREE.DoubleSide }),
    roofTiles: pbrMat('clay_roof_tiles_02', { rx: 4.5, ry: 3.2, gain: 0.26, tint: [0.50, 0.56, 0.72], roughness: 1.0, metalness: 0.0, envMapIntensity: 0.15, side: THREE.DoubleSide }),
    roofTilesWall: pbrMat('clay_roof_tiles_02', { rx: 3, ry: 1.2, gain: 0.42, tint: [0.58, 0.66, 0.82], roughness: 0.6, side: THREE.DoubleSide }),
    wallRidge: std(0x161c28, 0.7, 0.15),
    rubbleTile: std(0x232a38, 0.8, 0.08),
    rubbleStone: pbrMat('rock_wall_02', { rx: 1, ry: 1, gain: 0.42, tint: [0.82, 0.86, 0.96], roughness: 1.0, envMapIntensity: 0.15 }),
    timber: pbrMat('weathered_brown_planks', { rx: 1, ry: 2, gain: 0.34, tint: [0.82, 0.62, 0.52], roughness: 1.0, envMapIntensity: 0.15 }),
    timberRed: pbrMat('weathered_brown_planks', { rx: 1, ry: 2, gain: 0.36, tint: [0.92, 0.50, 0.40], roughness: 1.0, envMapIntensity: 0.15 }),
    planks: pbrMat('weathered_brown_planks', { rx: 4, ry: 2, gain: 0.22, tint: [0.74, 0.64, 0.56], roughness: 1.0, envMapIntensity: 0.15 }),
    stone: pbrMat('rock_wall_02', { rx: 2, ry: 2, gain: 0.32, tint: [0.72, 0.78, 0.94], roughness: 1.0, metalness: 0.0, envMapIntensity: 0.15 }),
    slab: pbrMat('marble_tiles', { rx: 1.6, ry: 1.6, gain: 0.15, tint: [0.64, 0.70, 0.9], roughness: 1.0, metalness: 0.0, envMapIntensity: 0.2 }),
    iron: std(0x14171d, 0.55, 0.75),
    plankDark: pbrMat('weathered_brown_planks', { rx: 2, ry: 2, gain: 0.30, tint: [0.80, 0.68, 0.58], roughness: 1.0, envMapIntensity: 0.15 }),
    plaster: pbrMat('worn_plaster_wall', { rx: 2, ry: 1, gain: 0.26, tint: [0.76, 0.80, 0.94], roughness: 1.0, envMapIntensity: 0.15, side: THREE.DoubleSide }),
  };

  // ── ground ──
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), M.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);
  // sunken circular flagstone court around the altar (worn slab paving, wet-polished)
  const court = new THREE.Mesh(new THREE.CircleGeometry(11.6, 56), M.flagstone);
  court.rotation.x = -Math.PI / 2; court.position.y = 0.012; court.receiveShadow = true;
  root.add(court);
  const courtRim = new THREE.Mesh(new THREE.RingGeometry(11.6, 12.0, 56), std(0x141a26, 0.85));
  courtRim.rotation.x = -Math.PI / 2; courtRim.position.y = 0.010; courtRim.receiveShadow = true;
  root.add(courtRim);
  // outer dark earth outside the walls (so the cobbles end at the walls)
  const earthMat = std(0x0b1018, 1.0);
  for (const [x, z, w, d] of [[0, -42, 120, 44], [0, 42, 120, 44], [-42, 0, 44, 60], [42, 0, 44, 60]]) {
    const e = new THREE.Mesh(new THREE.PlaneGeometry(w, d), earthMat);
    e.rotation.x = -Math.PI / 2; e.position.set(x, 0.01, z); e.receiveShadow = true; root.add(e);
  }

  // ── moon disc + halo ──
  const moonMat = new THREE.MeshBasicMaterial({ map: makeMoon(), fog: false, transparent: true, depthWrite: false, toneMapped: false });
  moonMat.color.setRGB(2.8, 3.0, 3.6);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(12.5, 48), moonMat);
  moon.position.set(-64, 31, -142);
  moon.lookAt(0, 2, 0);
  root.add(moon);
  const haloMat = new THREE.SpriteMaterial({ map: makeGlow(128, 'rgba(220,232,255,0.85)', 'rgba(130,160,255,0.22)'), transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const halo = new THREE.Sprite(haloMat);
  halo.position.set(-64, 31, -144); halo.scale.set(110, 110, 1); halo.material.opacity = 0.8;
  root.add(halo);

  // ── distant mountain silhouettes ──
  const mountGeos = [];
  const mrnd = mulberry32(77);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU + mrnd() * 0.22;
    const R = 122 + mrnd() * 38;
    const h = 8 + mrnd() * 12, w = 46 + mrnd() * 30;
    const g = new THREE.ConeGeometry(w, h, 7, 1);
    g.rotateY(mrnd() * TAU);
    g.translate(Math.sin(a) * R, h / 2 - 2, Math.cos(a) * R);
    mountGeos.push(g);
  }
  const mountains = new THREE.Mesh(mergeGeometries(mountGeos, false), std(0x0b1526, 1.0));
  mountGeos.forEach((g) => g.dispose());
  mountains.frustumCulled = false;
  root.add(mountains);

  // ── perimeter walls with broken spans ──
  const tileEnds = [];
  const W = WALL_POS;
  buildWallRun(root, M, tileEnds, { x0: -W, z0: -W, x1: -2.45, z1: -W, broken: { t0: 0.72, t1: 0.9 } });
  buildWallRun(root, M, tileEnds, { x0: 2.45, z0: -W, x1: W, z1: -W, broken: { t0: 0.12, t1: 0.3 } });
  buildWallRun(root, M, tileEnds, { x0: -W, z0: W, x1: 4.0, z1: W });
  buildWallRun(root, M, tileEnds, { x0: 4.0, z0: W, x1: 7.6, z1: W, broken: { t0: 0.12, t1: 0.86 } });
  buildWallRun(root, M, tileEnds, { x0: 7.6, z0: W, x1: W, z1: W });
  buildWallRun(root, M, tileEnds, { x0: -W, z0: -W, x1: -W, z1: -3.5, broken: { t0: 0.08, t1: 0.24 } });
  buildWallRun(root, M, tileEnds, { x0: -W, z0: -3.5, x1: -W, z1: 6.5 });
  buildWallRun(root, M, tileEnds, { x0: -W, z0: 6.5, x1: -W, z1: W, broken: { t0: 0.42, t1: 0.6 } });
  buildWallRun(root, M, tileEnds, { x0: W, z0: -W, x1: W, z1: 2.0, broken: { t0: 0.3, t1: 0.46 } });
  buildWallRun(root, M, tileEnds, { x0: W, z0: 2.0, x1: W, z1: W });
  // instanced round eave-tile ends
  {
    const tg = new THREE.CylinderGeometry(0.078, 0.078, 0.06, 8);
    tg.rotateX(Math.PI / 2);
    const im = new THREE.InstancedMesh(tg, std(0x1a212e, 0.75, 0.1), tileEnds.length);
    tileEnds.forEach((t, i) => {
      _q.setFromEuler(new THREE.Euler(0, 0, 0));
      _m4.compose(_v.set(t.x, t.y + 0.12, t.z), _q, _s.set(1, 1, 1));
      im.setMatrixAt(i, _m4);
    });
    im.castShadow = true; im.receiveShadow = true;
    root.add(im);
  }

  // ── gate (north) ──
  {
    const g = new THREE.Group(); g.position.set(0, 0, -W); root.add(g);
    for (const s of [-1, 1]) {
      box(0.62, 3.9, 0.62, M.timberRed, s * 1.95, 1.95, 0, 0, 0, 0, g);
      // stone plinth
      box(0.86, 0.42, 0.86, M.stone, s * 1.95, 0.21, 0, 0, 0, 0, g);
    }
    box(5.3, 0.42, 0.5, M.timberRed, 0, 3.72, 0, 0, 0, 0, g);         // lintel
    box(4.6, 0.24, 0.34, M.timber, 0, 3.3, 0, 0, 0, 0, g);          // lower beam
    // bracket blocks
    for (const s of [-1, 1]) box(0.9, 0.3, 0.5, M.timber, s * 1.95, 4.05, 0, 0, 0, 0, g);
    buildRoof(g, { w: 6.8, d: 2.9, ridgeLen: 4.2, ridgeY: 4.95, eaveY: 4.18, lift: 0.5, mat: M.roofTiles, yBase: 0, z: 0, ridgeMat: M.wallRidge });
    // name board above doorway
    box(1.5, 0.5, 0.08, std(0x120c08, 0.8), 0, 3.72, 0.28, 0, 0, 0, g);
    box(1.3, 0.32, 0.03, std(0x6a1a16, 0.7, 0, { emissive: 0x3a0a08, emissiveIntensity: 0.45 }), 0, 3.72, 0.33, 0, 0, 0, g);
    // door leaves swung open
    for (const s of [-1, 1]) {
      const door = box(1.55, 3.1, 0.1, M.planks, s * 1.55, 1.75, 0.34, 0, s * 0.95, 0, g);
      door.castShadow = true;
      box(0.08, 3.0, 0.12, M.iron, s * 1.55 + (s > 0 ? -0.55 : 0.55), 1.75, 0.34 - 0.32, 0, s * 0.95, 0, g);
    }
    // threshold step + path stones to the boss yard
    box(4.4, 0.16, 1.3, M.stone, 0, 0.08, 0.4, 0, 0, 0, g);
    for (let i = 0; i < 5; i++) box(2.6 - i * 0.18, 0.1, 1.3, M.slab, 0, 0.05, 2.4 + i * 1.55, 0, 0, 0, g);
    // boss dais behind the gate
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.9, 0.36, 24), M.stone);
    dais.position.set(0, 0.18, -20.5); dais.receiveShadow = true; dais.castShadow = true; root.add(dais);
    const daisTop = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 0.06, 24), M.slab);
    daisTop.position.set(0, 0.39, -20.5); daisTop.receiveShadow = true; root.add(daisTop);
    // background gate pillars flanking the dais
    for (const s of [-1, 1]) {
      const p = buildJangseung(3.6); p.position.set(s * 5.6, 0, -19.6); p.scale.setScalar(1.05); root.add(p);
    }
  }

  // ── central stone altar + glowing seal ──
  {
    const a = new THREE.Group(); root.add(a);
    box(6.5, 0.24, 6.5, M.slab, 0, 0.12, 0, 0, 0, 0, a);
    box(5.4, 0.24, 5.4, M.slab, 0, 0.36, 0, 0, 0, 0, a);
    box(4.5, 0.26, 4.5, M.stone, 0, 0.61, 0, 0, 0, 0, a);
    box(4.1, 0.08, 4.1, M.slab, 0, 0.77, 0, 0, 0, 0, a);
    // corner blocks
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      box(0.5, 0.42, 0.5, M.stone, sx * 3.05, 0.45, sz * 3.05, 0, 0, 0, a);
    }
    // broken chunk fallen beside the altar
    box(0.9, 0.3, 0.7, M.stone, 3.6, 0.15, 2.3, 0.1, 0.5, 0.16, a);
    // seal circle on top (additive, slowly rotating)
    const sealTex = makeSealCircle(1024);
    const sealMat = new THREE.MeshBasicMaterial({ map: sealTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.80, toneMapped: true, fog: false });
    const seal = new THREE.Mesh(new THREE.PlaneGeometry(3.95, 3.95), sealMat);
    seal.rotation.x = -Math.PI / 2; seal.position.y = 0.815; seal.renderOrder = 2;
    a.add(seal);
    // glowing cracks
    const crackMat = new THREE.MeshBasicMaterial({ color: 0xc41c28, toneMapped: false, fog: false });
    const crnd = mulberry32(9);
    for (let i = 0; i < 9; i++) {
      const ang = crnd() * TAU, r = 0.4 + crnd() * 1.4, len = 0.5 + crnd() * 0.9;
      const c = box(len, 0.012, 0.035, crackMat, Math.cos(ang) * r, 0.818, Math.sin(ang) * r, 0, ang + crnd() * 0.8, 0, a);
      c.castShadow = false; c.receiveShadow = false;
    }
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * TAU + 0.4;
      const c = box(0.03, 0.46, 0.02, crackMat, Math.cos(ang) * 2.26, 0.48, Math.sin(ang) * 2.26, 0, ang, 0, a);
      c.castShadow = false;
    }
    const altarLight = new THREE.PointLight(0xff2434, 11, 11, 2.0);
    altarLight.position.set(0, 1.8, 0);
    a.add(altarLight);
  }

  // ── west pavilion (ruined shrine hall) ──
  {
    const g = new THREE.Group(); g.position.set(-9.6, 0, -6.2); root.add(g);
    const PW = 7.4, PD = 5.4;
    // stone platform + steps
    box(PW + 0.5, 0.42, PD + 0.5, M.stone, 0, 0.21, 0, 0, 0, 0, g);
    box(PW, 0.1, PD, M.planks, 0, 0.47, 0, 0, 0, 0, g);
    box(2.4, 0.2, 0.7, M.stone, 2.6, 0.1, PD / 2 + 0.75, 0, 0, 0, g);
    box(2.0, 0.2, 0.6, M.stone, 2.6, 0.3, PD / 2 + 0.42, 0, 0, 0, g);
    // pillars 2 rows × 3
    const pillarPos = [];
    for (const px of [-PW / 2 + 0.45, 0, PW / 2 - 0.45]) for (const pz of [-PD / 2 + 0.45, PD / 2 - 0.45]) {
      pillarPos.push([px, pz]);
      cyl(0.20, 0.24, 3.15, M.timberRed, px, 0.52 + 1.575, pz, 10, 0, 0, 0, g);
      cyl(0.30, 0.30, 0.16, M.stone, px, 0.55, pz, 10, 0, 0, 0, g);  // pillar base stone
    }
    // top beams
    box(PW - 0.5, 0.28, 0.26, M.timberRed, 0, 3.72, PD / 2 - 0.45, 0, 0, 0, g);
    box(PW - 0.5, 0.28, 0.26, M.timberRed, 0, 3.72, -PD / 2 + 0.45, 0, 0, 0, g);
    box(0.26, 0.28, PD - 0.4, M.timberRed, -PW / 2 + 0.45, 3.72, 0, 0, 0, 0, g);
    box(0.26, 0.28, PD - 0.4, M.timberRed, PW / 2 - 0.45, 3.72, 0, 0, 0, 0, g);
    // back wall (west) + side wall (north)
    box(0.24, 3.0, PD - 0.6, M.plaster, -PW / 2 + 0.2, 2.0, 0, 0, 0, 0, g);
    box(PW - 0.7, 3.0, 0.24, M.plaster, 0, 2.0, -PD / 2 + 0.2, 0, 0, 0, g);
    // shrine interior: altar table, cracked statue, candle glow
    box(1.9, 0.12, 0.7, M.plankDark, -1.2, 1.05, -1.7, 0, 0, 0, g);
    for (const s of [-1, 1]) box(0.12, 0.5, 0.12, M.plankDark, -1.2 + s * 0.8, 0.78, -1.7, 0, 0, 0, g);
    cyl(0.24, 0.32, 0.8, std(0x3a3f4a, 0.85), -1.15, 1.52, -1.7, 9, 0, 0, 0, g);
    const statueHead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), std(0x3a3f4a, 0.85));
    statueHead.position.set(-1.15, 2.02, -1.7); statueHead.castShadow = true; g.add(statueHead);
    // candle embers on the table
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xffa040, toneMapped: false, fog: false });
    for (const s of [-0.6, 0.55]) {
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), emberMat);
      fl.position.set(-1.2 + s, 1.24, -1.66); g.add(fl);
    }
    // hanging talisman strips inside the hall
    for (let i = 0; i < 5; i++) {
      const tp = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.5), new THREE.MeshStandardMaterial({ map: makeTalisman(i + 3), side: THREE.DoubleSide, roughness: 0.85, emissive: 0x2a2408, emissiveIntensity: 0.4 }));
      tp.position.set(-2.6 + i * 1.0, 3.0 + (i % 2) * 0.15, PD / 2 - 0.5); tp.rotation.y = 0.1 * (i - 2); g.add(tp);
    }
    // roof (big hip roof with upturned corners) + gable wall triangles
    buildRoof(g, { w: PW + 1.45, d: PD + 1.5, ridgeLen: 4.8, ridgeY: 5.2, eaveY: 4.04, lift: 0.88, mat: M.roofTiles, ridgeMat: M.wallRidge });
    // broken hole patch on the roof (dark tile gap)
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.55), std(0x04060a, 1.0));
    hole.position.set(1.5, 4.83, 1.5); hole.rotation.x = -Math.PI / 2 + 0.56; hole.rotation.z = 0.3; g.add(hole);
    // collider box handled below
  }

  // ── braziers ──
  const braziers = [];
  const flameTex = makeFlame();
  for (const [bx, bz] of [[-5.4, 6.2], [6.6, 5.4], [5.8, -6.2], [-4.6, -7.8]]) {
    const g = new THREE.Group(); g.position.set(bx, 0, bz); root.add(g);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      cyl(0.035, 0.045, 0.85, M.iron, Math.cos(a) * 0.34, 0.42, Math.sin(a) * 0.34, 6, 0, 0, 0, g).rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
    }
    cyl(0.62, 0.36, 0.34, M.iron, 0, 0.95, 0, 14, 0, 0, 0, g);
    const coals = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), std(0x2a120a, 0.9, 0, { emissive: 0xff5a18, emissiveIntensity: 0.8, flatShading: true }));
    coals.position.y = 1.05; coals.scale.y = 0.42; g.add(coals);
    // flames: a tight twin-tongue cluster with a hot core (the sprites carry their own ember rim → hot core ramp)
    const flames = [];
    const flameDefs = [
      { x: -0.10, z: 0.02, w: 0.50, h: 0.94, rot: -0.10 },
      { x: 0.10, z: -0.03, w: 0.42, h: 0.80, rot: 0.12 },
      { x: 0.00, z: 0.00, w: 0.32, h: 0.60, rot: 0.00 },
    ];
    for (const fd of flameDefs) {
      const mat = new THREE.SpriteMaterial({ map: flameTex, color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(mat);
      sp.position.set(fd.x, 1.13 + fd.h * 0.42, fd.z);
      sp.scale.set(fd.w, fd.h, 1);
      sp.userData.baseW = fd.w; sp.userData.baseH = fd.h; sp.userData.rot = fd.rot;
      g.add(sp); flames.push(sp);
    }
    const light = new THREE.PointLight(0xff6a1c, 13, 11, 2.0);
    light.position.set(0, 1.65, 0);
    g.add(light);
    // damp amber pool on the wet stone under the brazier (subtle — the point light does the work)
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: makeGlow(128, 'rgba(255,140,50,0.42)', 'rgba(255,80,16,0.10)'), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    gl.rotation.x = -Math.PI / 2; gl.position.y = 0.03; g.add(gl);
    braziers.push({ group: g, light, flames, coals, x: bx, z: bz, phase: Math.random() * 10 });
  }

  // ── cheongsachorong lantern poles ──
  const lanterns = [];
  const lanternTex = makeLanternTex();
  const lanternMat = new THREE.MeshStandardMaterial({ map: lanternTex, emissiveMap: lanternTex, emissive: 0xffffff, emissiveIntensity: 1.05, roughness: 0.7, color: 0xffffff });
  const lanternSpots = [[-3.1, -13.0], [3.1, -13.0], [12.4, -1.6], [12.5, 9.2], [-3.6, 12.3], [-13.4, 3.4]];
  for (const [lx, lz] of lanternSpots) {
    const g = new THREE.Group(); g.position.set(lx, 0, lz); root.add(g);
    cyl(0.07, 0.09, 3.1, M.timber, 0, 1.55, 0, 8, 0, 0, 0, g);
    box(0.07, 0.07, 0.9, M.timber, 0, 3.0, 0.42, 0, 0, 0, g);
    box(0.06, 0.34, 0.06, M.iron, 0, 2.85, 0.82, 0, 0, 0, g);
    const lnode = new THREE.Group(); lnode.position.set(0, 2.45, 0.82); g.add(lnode);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.62, 14), lanternMat);
    body.castShadow = false; lnode.add(body);
    cyl(0.255, 0.255, 0.055, std(0x1a1208, 0.6, 0.3), 0, 0.34, 0, 12, 0, 0, 0, lnode);
    cyl(0.255, 0.255, 0.055, std(0x1a1208, 0.6, 0.3), 0, -0.34, 0, 12, 0, 0, 0, lnode);
    const tassel = cyl(0.02, 0.06, 0.3, std(0x8a1a16, 0.9), 0, -0.46, 0, 6, 0, 0, 0, lnode);
    tassel.castShadow = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(128, 'rgba(255,150,130,0.75)', 'rgba(255,70,60,0.16)'), transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(2.3, 2.3, 1); lnode.add(glow);
    lanterns.push({ node: lnode, glow, phase: Math.random() * 10 });
  }
  // two lanterns hanging under the pavilion front eave
  for (const lx of [-1.9, 1.9]) {
    const lnode = new THREE.Group(); lnode.position.set(-9.6 + lx, 3.5, -6.2 + 3.3); root.add(lnode);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.46, 12), lanternMat); lnode.add(body);
    cyl(0.19, 0.19, 0.045, std(0x1a1208, 0.6, 0.3), 0, 0.25, 0, 12, 0, 0, 0, lnode);
    cyl(0.19, 0.19, 0.045, std(0x1a1208, 0.6, 0.3), 0, -0.25, 0, 12, 0, 0, 0, lnode);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(128, 'rgba(255,150,130,0.75)', 'rgba(255,70,60,0.16)'), transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(1.7, 1.7, 1); lnode.add(glow);
    lanterns.push({ node: lnode, glow, phase: Math.random() * 10, hang: true });
  }

  // ── small gate jangseung ──
  for (const s of [-1, 1]) {
    const j = buildJangseung(2.9);
    j.position.set(s * 3.7, 0, -14.4);
    j.rotation.y = s * -0.25;
    root.add(j);
  }

  // ── trees & bamboo ──
  const mapleA = buildMapleTree(11, 1.05); mapleA.position.set(11.4, 0, -11.2); root.add(mapleA);
  const mapleB = buildMapleTree(23, 0.98); mapleB.position.set(-12.2, 0, 9.2); root.add(mapleB);
  const mapleC = buildMapleTree(37, 1.2); mapleC.position.set(7.8, 0, -20.2); root.add(mapleC);
  const mapleD = buildMapleTree(53, 0.95); mapleD.position.set(12.4, 0, 9.0); root.add(mapleD);
  const mapleE = buildMapleTree(67, 0.9); mapleE.position.set(13.2, 0, -3.6); root.add(mapleE);

  const bambooMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x061206, emissiveIntensity: 0.5 });
  const bambooSpots = [[-19.0, -9.0, 1.0], [-19.3, 0.5, 1.15], [-19.0, 10.5, 1.0], [-17.6, -15.8, 0.9], [14.8, -19.2, 1.05], [6.2, -19.4, 1.1], [-5.0, -19.2, 0.95], [19.2, 15.0, 1.1], [18.8, 5.5, 0.95], [-8.5, 19.0, 1.0]];
  let bi = 0;
  for (const [bx, bz, sc] of bambooSpots) {
    const geo = buildBambooCluster(100 + bi * 7, 12, 8.5);
    const m = new THREE.Mesh(geo, bambooMat);
    m.position.set(bx, 0, bz); m.scale.setScalar(sc); m.rotation.y = bi * 1.3;
    m.castShadow = true;
    root.add(m); bi++;
  }

  // ── rocks & scattered props ──
  const rset = rockSet();
  const rockSpots = [[-12.8, -13.2, 1.3, 0.5], [13.2, -13.6, 1.5, 2.2], [13.4, 12.9, 1.1, 1.1], [-12.0, 13.2, 1.2, 4.0], [-6.4, -10.6, 0.8, 2.6], [9.2, 10.6, 0.7, 0.2], [10.4, -3.2, 0.75, 3.3], [-2.6, -10.4, 0.55, 1.4]];
  rockSpots.forEach(([rx, rz, sc, ry], i) => {
    if (!rset.length) return;
    const src = rset[i % rset.length];
    const m = new THREE.Mesh(src.geo, src.mat);
    m.position.set(rx, 0, rz); m.scale.setScalar(sc); m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    root.add(m);
  });
  // wooden crate + barrel near the pavilion and gate
  box(0.9, 0.75, 0.9, M.plankDark, -4.6, 0.375, -11.6, 0, 0.4, 0, root);
  box(0.65, 0.55, 0.65, M.plankDark, -4.9, 1.02, -11.7, 0, 0.9, 0, root);
  box(0.8, 0.7, 0.8, M.plankDark, 11.6, 0.35, -7.6, 0, 0.7, 0, root);
  cyl(0.34, 0.38, 0.85, M.plankDark, 11.4, 0.425, -6.5, 10, 0, 0, 0, root);
  // fallen shrine beam + broken tiles near south wall break
  box(2.6, 0.2, 0.24, M.timber, 5.8, 0.14, 14.6, 0, 0.5, 0.12, root);
  // prayer stone lantern (simple)
  {
    const g = new THREE.Group(); g.position.set(8.6, 0, 9.6); root.add(g);
    cyl(0.32, 0.42, 0.3, M.stone, 0, 0.15, 0, 8, 0, 0, 0, g);
    cyl(0.16, 0.2, 1.3, M.stone, 0, 0.95, 0, 8, 0, 0, 0, g);
    box(0.55, 0.42, 0.55, std(0x2b313e, 0.85, 0, { emissive: 0x2a1604, emissiveIntensity: 0.5 }), 0, 1.85, 0, 0, 0.5, 0, g);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.36, 4), M.stone); cap.position.y = 2.28; cap.rotation.y = Math.PI / 4; cap.castShadow = true; g.add(cap);
    const em = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(64, 'rgba(255,190,110,0.9)', 'rgba(255,120,40,0.2)'), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    em.scale.set(1.3, 1.3, 1); em.position.y = 1.86; g.add(em);
  }
  // scattered paper talismans on the ground (yellow)
  {
    const tTex = [makeTalisman(1), makeTalisman(2)];
    const trnd = mulberry32(55);
    for (let i = 0; i < 16; i++) {
      const ang = trnd() * TAU, r = 5.5 + trnd() * 8.5;
      const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      if (Math.abs(x) > 13.5 || Math.abs(z) > 13.5) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.32), new THREE.MeshStandardMaterial({ map: tTex[i % 2], side: THREE.DoubleSide, roughness: 0.85, emissive: 0x3a3008, emissiveIntensity: 0.35 }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = trnd() * TAU; m.position.set(x, 0.035, z);
      root.add(m);
    }
  }

  // ── low ground fog billboards (thin, wide, cool slate — reads as drifting mist, never as snow)
  const smokeTex = makeSmoke();
  const mists = [];
  const mrnd2 = mulberry32(31);
  for (let i = 0; i < 14; i++) {
    const a = mrnd2() * TAU, r = 6 + mrnd2() * 14;
    const mat = new THREE.SpriteMaterial({ map: smokeTex, color: 0x2b3d63, transparent: true, opacity: 0.03, depthWrite: false, fog: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(Math.cos(a) * r, 0.55 + mrnd2() * 0.85, Math.sin(a) * r);
    const s = 6 + mrnd2() * 5;
    sp.scale.set(s * 1.75, s * 0.32, 1);
    sp.userData = { a, r, sp: 0.02 + mrnd2() * 0.03, ph: mrnd2() * 10 };
    root.add(sp); mists.push(sp);
  }

  // ── colliders ──
  const colliders = [
    { type: 'circle', x: 0, z: 0, r: 3.55 },              // altar
    { type: 'box', x0: -13.6, x1: -5.7, z0: -9.3, z1: -3.1 }, // pavilion
    { type: 'circle', x: 11.4, z: -11.2, r: 0.85 },        // maple A
    { type: 'circle', x: -12.2, z: 9.2, r: 0.85 },         // maple B
    { type: 'circle', x: 12.4, z: 9.0, r: 0.85 },          // maple D
    { type: 'circle', x: 13.2, z: -3.6, r: 0.85 },         // maple E
    { type: 'circle', x: -5.4, z: 6.2, r: 0.7 },           // braziers
    { type: 'circle', x: 6.6, z: 5.4, r: 0.7 },
    { type: 'circle', x: 5.8, z: -6.2, r: 0.7 },
    { type: 'circle', x: -4.6, z: -7.8, r: 0.7 },
    { type: 'circle', x: -3.1, z: -13.0, r: 0.28 },        // lantern poles
    { type: 'circle', x: 3.1, z: -13.0, r: 0.28 },
    { type: 'circle', x: 12.4, z: -1.6, r: 0.28 },
    { type: 'circle', x: 12.5, z: 9.2, r: 0.28 },
    { type: 'circle', x: -3.6, z: 12.3, r: 0.28 },
    { type: 'circle', x: -13.4, z: 3.4, r: 0.28 },
    { type: 'circle', x: -3.7, z: -14.4, r: 0.5 },         // jangseung
    { type: 'circle', x: 3.7, z: -14.4, r: 0.5 },
    { type: 'circle', x: -12.8, z: -13.2, r: 0.9 },        // rocks
    { type: 'circle', x: 13.2, z: -13.6, r: 1.0 },
    { type: 'circle', x: 13.4, z: 12.9, r: 0.8 },
    { type: 'circle', x: -12.0, z: 13.2, r: 0.85 },
    { type: 'circle', x: 8.6, z: 9.6, r: 0.55 },           // stone lantern
    { type: 'circle', x: 10.4, z: -3.2, r: 0.55 },
    { type: 'box', x0: -5.4, x1: -4.0, z0: -12.3, z1: -11.0 }, // crates
    { type: 'box', x0: 10.9, x1: 12.3, z0: -8.2, z1: -6.2 },   // crates + barrel
  ];

  // ── per-frame animation ──
  let t = 0;
  const update = (dt) => {
    t += dt;
    sky.uniforms.uTime.value = t;
    moonMat.opacity = 1;
    halo.material.opacity = 0.70 + 0.05 * Math.sin(t * 0.7);
    for (const b of braziers) {
      const f = 0.82 + 0.18 * Math.sin(t * 11 + b.phase) * Math.sin(t * 7.3 + b.phase * 2) + 0.08 * Math.sin(t * 23 + b.phase);
      b.light.intensity = 13.5 * f;
      b.flames.forEach((sp, i) => {
        const k = 0.9 + 0.16 * Math.sin(t * (9 + i * 2.3) + b.phase + i * 1.7);
        const stretch = 0.84 + 0.26 * Math.abs(Math.sin(t * (6 + i) + b.phase));
        sp.scale.set(sp.userData.baseW * k, sp.userData.baseH * stretch, 1);
        sp.material.opacity = 0.78 + 0.2 * Math.sin(t * 13 + i * 2 + b.phase);
        sp.material.rotation = sp.userData.rot + Math.sin(t * 2.7 + i * 1.4 + b.phase) * 0.08;
      });
      b.coals.material.emissiveIntensity = 0.72 + 0.30 * f;
    }
    for (const l of lanterns) {
      l.node.rotation.z = Math.sin(t * 1.6 + l.phase) * 0.07;
      l.node.rotation.x = Math.sin(t * 1.1 + l.phase * 1.3) * 0.05;
      l.glow.material.opacity = 0.34 + 0.06 * Math.sin(t * 3.1 + l.phase);
    }
    for (const sp of mists) {
      const u = sp.userData;
      u.a += u.sp * dt;
      sp.position.x = Math.cos(u.a) * u.r + Math.sin(t * 0.2 + u.ph) * 1.5;
      sp.position.z = Math.sin(u.a) * u.r;
      sp.material.opacity = 0.016 + 0.014 * (0.5 + 0.5 * Math.sin(t * 0.4 + u.ph));
    }
  };

  return { root, colliders, bounds: YARD_HALF, braziers, lanterns, moonLight, hemi, update, sky };
}
