// Skyfall Vale — procedural world: village, Skyhold citadel, bridge, windmill, forest, grass, props
import * as THREE from 'three';
import {
  clamp, lerp, smoothstep, valueNoise2, fbm2, hash2, mulberry32, TAU, jitter,
} from './util.js';
import {
  terrainHeight, terrainNormal, terrainSlope, cliffLine, riverX, cityMask, nearestPath, STAIR,
  WATER_Y, PLATEAU_Y, POOL, FALL_X, BRIDGE_X, BRIDGE_Z, LAKE, cliffEdgeZ, cliffFaceZ,
} from './terrain.js';
import {
  makeFlag, makeWindowGlow, makeSoftDisc, makeStraw, makeWingCanvas,
} from './textures.js';
import { ASSET, pbrMat, modelScene, rockSet, rockGeo } from './assets.js';

// Key world locations shared with gameplay modules
export const SPOTS = {
  spawn: { x: 2, z: 46, yaw: -0.18 },
  elder: { x: -13, z: 42.5, yaw: 2.6 },
  tobin: { x: 28.5, z: 31.5, yaw: 2.2 },
  wynn: { x: 29.0, z: -49.2, yaw: 0.5 },
  lanterns: [{ x: 2, z: -69 }, { x: 20, z: -70.5 }, { x: 38, z: -69 }],
  warden: { x: 20, z: -81, yaw: Math.PI },
  launch: { x: 32, z: -50.5 },
  rings: [{ x: 32, y: 46, z: -16 }, { x: 24, y: 40, z: 26 }, { x: 6, y: 32, z: 76 }],
  sentinels: [{ x: -4, z: -13 }, { x: 50, z: 4 }, { x: 119, z: -47 }, { x: 80, z: -124 }],
};

const tile = (tex, rx, ry) => { const t = tex.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; };

// UV helpers: PBR materials keep repeat 1; each geometry's UVs are scaled to a physical tile size (metres per texture tile)
function uvTile(geo, su, sv) {
  const uv = geo.attributes.uv;
  if (uv) { for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); uv.needsUpdate = true; }
  return geo;
}
const BX = (w, h, d, tm = 3.4) => uvTile(new THREE.BoxGeometry(w, h, d), Math.max(0.2, w / tm), Math.max(0.2, h / tm));
const CYU = (rt, rb, h, seg = 14, tm = 3.4, open = false) => uvTile(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), Math.max(0.4, (Math.PI * (rt + rb)) / tm), Math.max(0.3, h / tm));
const CONEU = (r, h, seg = 12, tm = 2.8) => uvTile(new THREE.ConeGeometry(r, h, seg), Math.max(0.6, (Math.PI * 2 * r) / tm), Math.max(0.5, h / tm));

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, recv = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = cast; m.receiveShadow = recv;
  return m;
}
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (rt, rb, h, seg = 12, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const Cone = (r, h, seg = 12) => new THREE.ConeGeometry(r, h, seg);

// instanced batch helper
class Batch {
  constructor(geo, mat, opts = {}) { this.geo = geo; this.mat = mat; this.items = []; this.opts = opts; }
  add(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) {
    this.items.push({ x, y, z, sx, sy, sz, ry, rx, rz });
  }
  build(parent) {
    if (!this.items.length) return null;
    const im = new THREE.InstancedMesh(this.geo, this.mat, this.items.length);
    const o = new THREE.Object3D();
    this.items.forEach((it, i) => {
      o.position.set(it.x, it.y, it.z); o.rotation.set(it.rx, it.ry, it.rz); o.scale.set(it.sx, it.sy, it.sz);
      o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = this.opts.cast !== false; im.receiveShadow = this.opts.recv !== false;
    im.frustumCulled = this.opts.cull !== false;
    parent.add(im);
    return im;
  }
}

// ── flag with wind wave (vertex shader patch) ──
function makeFlagMesh(tex, w = 3.6, h = 2.1, poleH = 6.5, flagMat) {
  const g = new THREE.Group();
  const pole = mesh(C(0.07, 0.09, poleH, 6), flagMat.pole, 0, poleH / 2, 0);
  g.add(pole);
  const fg = new THREE.PlaneGeometry(w, h, 12, 5);
  fg.translate(w / 2, 0, 0);
  const fm = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85 });
  const f = new THREE.Mesh(fg, fm);
  f.position.set(0.05, poleH - h / 2 - 0.15, 0);
  f.castShadow = true;
  f.userData.wave = { phase: Math.random() * 6 };
  fm.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = flagMat.uniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float wv = sin(position.x * 1.9 - uTime * 5.2 + ${(Math.random() * 6).toFixed(2)}) * 0.22 + sin(position.x * 4.1 - uTime * 8.0) * 0.06;
       transformed.z += wv * (position.x / ${w.toFixed(2)}) * 1.6;
       transformed.y += sin(position.x * 1.3 - uTime * 3.4) * 0.08 * (position.x / ${w.toFixed(2)});`
    );
  };
  g.add(f);
  return g;
}

// ── house builder ──
function makeHouse(M, opts) {
  const { w = 10, d = 7.5, wallH = 4.2, roofH = 3.2, chimney = true, thatch = false } = opts;
  const g = new THREE.Group();
  const baseH = 1.0;
  // stone plinth with a projecting cap course
  g.add(mesh(BX(w + 0.5, baseH, d + 0.5, 2.6), M.stoneWall, 0, baseH / 2, 0));
  g.add(mesh(BX(w + 0.72, 0.16, d + 0.72, 2.6), M.stoneTrim, 0, baseH + 0.02, 0));
  // plaster walls
  g.add(mesh(BX(w, wallH, d, 2.8), M.plaster, 0, baseH + wallH / 2, 0));
  // timber frame — corner posts, top plate, sill beam, mid rail, studs, diagonal braces
  const t = 0.26;
  const fd = d / 2 + 0.03, fx = w / 2 + 0.03;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(mesh(B(t, wallH + 0.1, t), M.woodDark, sx * (w / 2 - 0.02), baseH + wallH / 2, sz * (d / 2 - 0.02)));
  }
  for (const sz of [-1, 1]) {
    const zz = sz * fd;
    g.add(mesh(B(w + 0.3, t, 0.16), M.woodDark, 0, baseH + wallH - t / 2 + 0.04, zz));
    g.add(mesh(B(w + 0.24, t * 0.85, 0.14), M.woodDark, 0, baseH + 0.12, zz));
    g.add(mesh(B(w, t * 0.72, 0.13), M.woodDark, 0, baseH + wallH * 0.52, zz));
    const n = Math.max(2, Math.round(w / 2.6));
    for (let i = 1; i < n; i++) {
      const bx = -w / 2 + (i / n) * w;
      g.add(mesh(B(t * 0.72, wallH, 0.12), M.woodDark, bx, baseH + wallH / 2, zz));
    }
    for (const sx of [-1, 1]) {
      g.add(mesh(B(t * 0.7, wallH * 0.62, 0.12), M.woodDark, sx * (w / 2 - w * 0.115), baseH + wallH * 0.33, zz, 0, 0, sx * 0.62));
      g.add(mesh(B(t * 0.7, wallH * 0.62, 0.12), M.woodDark, sx * (w / 2 - w * 0.115), baseH + wallH * 0.71, zz, 0, 0, -sx * 0.62));
    }
  }
  for (const sx of [-1, 1]) {
    const xx = sx * fx;
    g.add(mesh(B(0.16, t, d + 0.24), M.woodDark, xx, baseH + wallH - t / 2 + 0.04, 0));
    g.add(mesh(B(0.14, t * 0.85, d + 0.2), M.woodDark, xx, baseH + 0.12, 0));
    g.add(mesh(B(0.13, t * 0.72, d), M.woodDark, xx, baseH + wallH * 0.52, 0));
    for (const sz of [-1, 1]) g.add(mesh(B(0.12, wallH * 0.62, t * 0.7), M.woodDark, xx, baseH + wallH * 0.33, sz * (d / 2 - d * 0.15), sz * 0.62, 0, 0));
  }

  // gable ends (triangular prisms) — on the ±x sides
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0); shape.lineTo(d / 2, 0); shape.lineTo(0, roofH); shape.closePath();
  const gGeo = new THREE.ExtrudeGeometry(shape, { depth: w - 0.1, bevelEnabled: false });
  gGeo.rotateY(Math.PI / 2); gGeo.translate(-(w - 0.1) / 2, baseH + wallH, 0);
  uvTile(gGeo, 1 / 2.8, 1 / 2.8);
  g.add(mesh(gGeo, M.plaster, 0, 0, 0));

  // roof slabs with barge boards, ridge cap and rafter tails
  const ang = Math.atan2(roofH, d / 2);
  const slopeLen = Math.hypot(d / 2, roofH) + 0.7;
  const roofMat = thatch ? M.thatch : (opts.roofMat || M.roof);
  const roofTile = thatch ? 2.2 : 2.4;
  for (const sz of [-1, 1]) {
    g.add(mesh(uvTile(new THREE.BoxGeometry(w + 1.5, 0.3, slopeLen), (w + 1.5) / roofTile, slopeLen / roofTile), roofMat, 0, baseH + wallH + roofH / 2 + 0.05, sz * (d / 4 + 0.1), sz * ang, 0, 0));
    for (const sx of [-1, 1]) {
      g.add(mesh(B(0.12, 0.34, slopeLen), M.woodDark, sx * (w / 2 + 0.71), baseH + wallH + roofH / 2 + 0.02, sz * (d / 4 + 0.1), sz * ang, 0, 0));
    }
  }
  g.add(mesh(CYU(0.2, 0.2, w + 1.6, 6, 2.4), M.woodDark, 0, baseH + wallH + roofH + 0.14, 0, 0, 0, Math.PI / 2));
  const nr = Math.floor(w / 1.15);
  for (let i = 0; i <= nr; i++) {
    const rx = -w / 2 + i * (w / nr);
    for (const sz of [-1, 1]) g.add(mesh(B(0.12, 0.16, 0.9), M.woodDark, rx, baseH + wallH + 0.06, sz * (d / 2 + 0.38), sz * ang));
  }

  // chimney
  if (chimney) {
    const chx = w * 0.27, chz = -d * 0.17, chTop = baseH + wallH + roofH * 0.72 + 1.0;
    g.add(mesh(BX(0.95, 3.0, 0.95, 1.6), M.stoneWall, chx, chTop - 1.5, chz));
    g.add(mesh(BX(1.24, 0.24, 1.24, 1.6), M.stoneTrim, chx, chTop + 0.1, chz));
    g.add(mesh(CYU(0.2, 0.24, 0.5, 8, 1.5), M.roofClay, chx, chTop + 0.45, chz));
  }

  // windows: frame + emissive leaded glass + mullions + sill (+ shutters)
  const addWin = (x, y, z, ww, wh, ry, shutters = false) => {
    g.add(mesh(B(ww + 0.3, wh + 0.3, 0.12), M.woodDark, x, y, z, 0, ry, 0, false));
    const gl = mesh(new THREE.PlaneGeometry(ww, wh), M.window, x, y, z, 0, ry, 0, false, false);
    gl.position.x += Math.sin(ry) * 0.075; gl.position.z += Math.cos(ry) * 0.075;
    g.add(gl);
    g.add(mesh(B(0.07, wh + 0.1, 0.06), M.woodDark, x + Math.sin(ry) * 0.11, y, z + Math.cos(ry) * 0.11, 0, ry, 0, false));
    g.add(mesh(B(ww + 0.1, 0.07, 0.06), M.woodDark, x + Math.sin(ry) * 0.11, y, z + Math.cos(ry) * 0.11, 0, ry, 0, false));
    g.add(mesh(B(ww + 0.42, 0.1, 0.24), M.stoneTrim, x, y - wh / 2 - 0.2, z, 0, ry, 0, false));
    if (shutters) for (const s of [-1, 1]) {
      g.add(mesh(B(ww * 0.48, wh + 0.1, 0.07), M.wood, x + Math.cos(ry) * s * (ww / 2 + ww * 0.27) + Math.sin(ry) * 0.06, y, z - Math.sin(ry) * s * (ww / 2 + ww * 0.27) + Math.cos(ry) * 0.06, 0, ry, 0, false));
    }
  };
  const wy1 = baseH + wallH * 0.3, wy2 = baseH + wallH * 0.76;
  addWin(-w * 0.28, wy1, fd + 0.02, 1.1, 1.25, 0, true);
  addWin(w * 0.28, wy1, fd + 0.02, 1.1, 1.25, 0, true);
  addWin(-w * 0.28, wy2, fd + 0.02, 1.0, 1.05, 0);
  addWin(w * 0.28, wy2, fd + 0.02, 1.0, 1.05, 0);
  addWin(fx + 0.02, wy1, d * 0.16, 1.0, 1.2, Math.PI / 2);
  addWin(-fx - 0.02, wy1, -d * 0.14, 1.0, 1.2, -Math.PI / 2);
  addWin(fx + 0.02, wy2, -d * 0.12, 0.9, 1.0, Math.PI / 2);
  addWin(-fx - 0.02, wy2, d * 0.14, 0.9, 1.0, -Math.PI / 2);
  addWin(fx + 0.03, baseH + wallH + roofH * 0.36, 0, 0.78, 0.9, Math.PI / 2);

  // door with stone surround, porch canopy on posts, step and lamp
  const doorZ = d / 2 + 0.09;
  g.add(mesh(BX(1.5, 2.35, 0.16, 1.6), M.woodDark, 0, baseH + 1.12, doorZ - 0.01, 0, 0, 0, false));
  g.add(mesh(BX(1.14, 2.06, 0.14, 1.4), M.door, 0, baseH + 1.03, doorZ + 0.06));
  g.add(mesh(B(1.7, 0.18, 0.5), M.stoneTrim, 0, baseH + 2.42, doorZ + 0.1));
  g.add(mesh(BX(2.1, 0.36, 1.1, 1.6), M.stoneTrim, 0, baseH / 2 - 0.08, d / 2 + 0.62));
  g.add(mesh(uvTile(new THREE.BoxGeometry(2.2, 0.14, 1.25), 1.0, 0.6), thatch ? M.thatch : M.roof, 0, baseH + 2.72, d / 2 + 0.55, 0.24, 0, 0));
  for (const sx of [-1, 1]) g.add(mesh(B(0.15, 2.6, 0.15), M.woodDark, sx * 0.95, baseH + 1.32, d / 2 + 1.02));
  g.add(mesh(B(0.05, 0.05, 0.42), M.iron, 1.08, baseH + 2.35, d / 2 + 0.2));
  g.add(mesh(new THREE.SphereGeometry(0.14, 8, 6), M.lanternGlow, 1.08, baseH + 2.16, d / 2 + 0.42, 0, 0, 0, false, false));
  return g;
}

// ── pine / tree geometries (merged, vertex coloured) ──
function mergeColored(parts) { // parts: [{geo, color:[r,g,b]}]
  const pos = [], nor = [], col = [], idx = [];
  let base = 0;
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    const pa = g.attributes.position, na = g.attributes.normal;
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      col.push(p.color[0], p.color[1], p.color[2]);
    }
    base += pa.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

function makePineGeo() {
  // trunk + 7 jittered, drooping tiers — reads as layered conifer foliage instead of stacked smooth cones
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.36, 3.2, 7); trunk.translate(0, 1.6, 0);
  parts.push({ geo: trunk, color: [0.2, 0.14, 0.085] });
  const tiers = [
    [2.75, 3.0, 2.35, [0.10, 0.215, 0.105]],
    [2.45, 3.0, 3.9, [0.115, 0.24, 0.12]],
    [2.15, 2.9, 5.3, [0.13, 0.26, 0.128]],
    [1.85, 2.8, 6.7, [0.15, 0.29, 0.138]],
    [1.5, 2.6, 8.0, [0.17, 0.32, 0.145]],
    [1.1, 2.3, 9.2, [0.2, 0.355, 0.16]],
    [0.65, 1.9, 10.2, [0.23, 0.39, 0.18]],
  ];
  tiers.forEach(([r, h, y, col], ti) => {
    const c = new THREE.ConeGeometry(r, h, 11, 3);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const yy = (vy + h / 2) / h; // 0 base .. 1 tip
      const ang = Math.atan2(vz, vx);
      const jag = Math.sin(ang * 5 + ti * 1.7) * 0.14 + Math.sin(ang * 9 + ti) * 0.07;
      const k = (1 - yy) * jag;
      p.setXYZ(i, vx * (1 + k), vy - yy * (1 - yy) * 0.55 + Math.sin(ang * 5 + ti * 1.7) * 0.09 * (1 - yy), vz * (1 + k));
    }
    c.computeVertexNormals();
    c.translate(0, y, 0);
    parts.push({ geo: c, color: col });
  });
  return mergeColored(parts);
}
function makeBroadleafGeo() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.48, 4.0, 7); trunk.translate(0, 2.0, 0);
  parts.push({ geo: trunk, color: [0.2, 0.145, 0.08] });
  const blobs = [
    [0, 6.0, 0, 2.3, [0.2, 0.37, 0.12]], [1.6, 5.2, 0.6, 1.7, [0.24, 0.42, 0.135]], [-1.5, 5.3, -0.5, 1.65, [0.18, 0.34, 0.12]],
    [0.5, 4.6, -1.4, 1.5, [0.22, 0.38, 0.125]], [-0.4, 5.0, 1.5, 1.55, [0.23, 0.4, 0.13]], [0.3, 7.2, 0.3, 1.3, [0.25, 0.43, 0.15]],
  ];
  for (const [x, y, z, r, col] of blobs) {
    const b = rockGeo(11 + Math.round(x * 10 + z * 3), 1, 0.2, [1, 1, 1]);
    b.scale(r, r * 0.9, r); b.translate(x, y, z);
    parts.push({ geo: b, color: col });
  }
  return mergeColored(parts);
}

// pointed gothic lancet outline (used for window surrounds, glass and gable heads)
function lancetShape(w, h) {
  const r = w / 2, s = new THREE.Shape();
  const head = Math.min(h * 0.45, w * 1.15);
  s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - head);
  s.quadraticCurveTo(r, h - head * 0.3, 0, h);
  s.quadraticCurveTo(-r, h - head * 0.3, -r, h - head);
  s.closePath();
  return s;
}

// pierced arcade wall: L long, H high, n round-headed openings (ow wide, oh tall from sill) through a wall `thick` deep
function makeArcadeGeo(L, H, thick, n, ow, oh, sill, tile = 3.2) {
  const W = L / n;
  const sh = new THREE.Shape();
  sh.moveTo(-L / 2, 0); sh.lineTo(L / 2, 0); sh.lineTo(L / 2, H); sh.lineTo(-L / 2, H); sh.closePath();
  for (let i = 0; i < n; i++) {
    const cx = -L / 2 + (i + 0.5) * W, r = ow / 2;
    const hole = new THREE.Path();
    hole.moveTo(cx - r, sill); hole.lineTo(cx - r, sill + oh - r);
    hole.absarc(cx, sill + oh - r, r, Math.PI, 0, true);
    hole.lineTo(cx + r, sill); hole.closePath();
    sh.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false, curveSegments: 12 });
  g.translate(0, 0, -thick / 2);
  uvTile(g, 1 / tile, 1 / tile);
  return g;
}

// ── glider mesh (shared by player + sky glider) ──
export function buildGliderMesh(wingTex, opts = {}) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c3f25, roughness: 0.8 });
  const wingMat = new THREE.MeshStandardMaterial({ map: wingTex, side: THREE.DoubleSide, roughness: 0.88, metalness: 0 });
  const span = 4.0, chordMax = 2.7, segX = 22, segZ = 5;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segX; i++) {
    const u = i / segX, su = u * 2 - 1; // -1..1
    const chord = chordMax * (1 - 0.58 * su * su) * (1 - 0.10 * Math.abs(su));
    const zOff = 1.15 * su * su;
    for (let j = 0; j <= segZ; j++) {
      const v = j / segZ;
      const x = su * span;
      const z = zOff + (v - 0.5) * chord - 0.45;
      const y = 0.34 * su * su * 1.2 - Math.sin(v * Math.PI) * 0.10;
      pos.push(x, y, z);
      uv.push(u, v);
    }
  }
  for (let i = 0; i < segX; i++) for (let j = 0; j < segZ; j++) {
    const a = i * (segZ + 1) + j, b = a + segZ + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wg.setIndex(idx); wg.computeVertexNormals();
  const wing = new THREE.Mesh(wg, wingMat);
  wing.castShadow = true;
  g.add(wing);

  // frame: keel, leading-edge spars, king post, A-frame control bar
  const keel = mesh(C(0.055, 0.04, 3.6, 6), wood, 0, 0.02, 0.55, Math.PI / 2, 0, 0);
  g.add(keel);
  for (const sx of [-1, 1]) {
    const a = new THREE.Vector3(0, 0.05, -1.7), b = new THREE.Vector3(sx * span * 0.98, 0.34, -0.45 + 1.1 - 0.15);
    const len = a.distanceTo(b);
    const spar = mesh(C(0.045, 0.03, len, 6), wood, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    spar.lookAt(b); spar.rotateX(Math.PI / 2);
    g.add(spar);
    const c1 = new THREE.Vector3(sx * 0.55, -1.55, 0.15), c2 = new THREE.Vector3(0, 0.02, 0.15);
    const l2 = c1.distanceTo(c2);
    const rod = mesh(C(0.04, 0.04, l2, 6), wood, (c1.x + c2.x) / 2, (c1.y + c2.y) / 2, (c1.z + c2.z) / 2);
    rod.lookAt(c2); rod.rotateX(Math.PI / 2);
    g.add(rod);
    const r2 = new THREE.Vector3(sx * 0.55, -1.55, 0.15), r3 = new THREE.Vector3(sx * span * 0.55, 0.16, -0.55 + 0.55);
    const l3 = r2.distanceTo(r3);
    const stay = mesh(C(0.025, 0.025, l3, 5), wood, (r2.x + r3.x) / 2, (r2.y + r3.y) / 2, (r2.z + r3.z) / 2);
    stay.lookAt(r3); stay.rotateX(Math.PI / 2);
    g.add(stay);
  }
  const bar = mesh(C(0.045, 0.045, 1.35, 6), wood, 0, -1.55, 0.15, 0, 0, Math.PI / 2);
  g.add(bar);
  g.scale.setScalar(opts.scale || 1);
  return g;
}

// ═══════════════════════════════════════════════════════════════════════
export function buildWorld(scene, P = ASSET) {
  const root = new THREE.Group(); root.name = 'world';
  scene.add(root);
  const colliders = []; // {type:'box',minX,maxX,minZ,maxZ} | {type:'circle',x,z,r}
  const addBox = (cx, cz, hw, hd, rot = 0) => {
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const ex = hw * c + hd * s, ez = hw * s + hd * c;
    colliders.push({ type: 'box', minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez });
  };
  const addCircle = (x, z, r) => colliders.push({ type: 'circle', x, z, r });

  // ── shared procedural textures (windows / flags / straw / glider canvas) + CC0 PBR materials ──
  // PBR textures keep repeat = 1; geometry UVs are tiled to a physical size via uvTile / BX / CYU / CONEU.
  const T = { window: makeWindowGlow(), straw: makeStraw(), wing: makeWingCanvas() };
  const flagUniform = { uTime: { value: 0 } };
  const M = {
    plaster: pbrMat('worn_plaster_wall', { gain: 1.95, tint: [1.0, 0.94, 0.84], normal: 0.9 }),
    wood: pbrMat('weathered_brown_planks', { gain: 1.55, tint: [1.0, 0.84, 0.64], normal: 0.9 }),
    woodDark: pbrMat('weathered_brown_planks', { gain: 0.9, tint: [0.86, 0.64, 0.44], normal: 1.0 }),
    roof: pbrMat('roof_slates_02', { gain: 0.95, tint: [0.84, 0.76, 0.7], normal: 1.25 }),
    thatch: pbrMat('thatch_roof_angled', { gain: 2.1, tint: [1.0, 0.86, 0.56], normal: 1.4 }),
    door: pbrMat('weathered_brown_planks', { gain: 1.25, tint: [1.0, 0.74, 0.52], normal: 1.0 }),
    stoneWall: pbrMat('castle_wall_slates', { gain: 1.6, tint: [0.95, 0.92, 0.86], normal: 1.15 }),
    stoneTrim: pbrMat('castle_wall_slates', { gain: 1.4, tint: [0.92, 0.9, 0.86], normal: 1.15 }),
    rock: pbrMat('rock_wall_02', { gain: 1.75, tint: [1.0, 0.95, 0.86], normal: 1.3 }),
    rockPale: pbrMat('marble_cliff_01', { gain: 0.82, tint: [0.92, 0.93, 0.95], normal: 1.25 }),
    cobble: pbrMat('cobblestone_02', { gain: 1.28, tint: [1.0, 0.93, 0.82], normal: 1.2 }),
    marble: pbrMat('marble_01', { gain: 1.55, tint: [1.0, 0.97, 0.9], normal: 0.7 }),
    marbleWall: pbrMat('white_sandstone_bricks', { gain: 1.95, tint: [1.0, 0.975, 0.915], normal: 1.35 }),
    marbleWallWarm: pbrMat('white_sandstone_bricks', { gain: 1.7, tint: [1.0, 0.95, 0.86], normal: 1.35 }),
    marbleTrim: pbrMat('marble_01', { gain: 1.4, tint: [1.0, 0.965, 0.9], normal: 0.75 }),
    roofBlue: pbrMat('roof_slates_03', { gain: 1.12, tint: [0.52, 0.65, 1.02], normal: 1.3 }),
    roofTeal: pbrMat('roof_slates_03', { gain: 1.12, tint: [0.42, 0.72, 0.86], normal: 1.3 }),
    roofClay: pbrMat('clay_roof_tiles_02', { gain: 1.15, tint: [1.0, 0.84, 0.72], normal: 1.2 }),
    bastion: pbrMat('castle_wall_slates', { gain: 1.5, tint: [0.9, 0.87, 0.82], normal: 1.3 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a94b, metalness: 0.65, roughness: 0.35, emissive: 0x553300, emissiveIntensity: 0.35 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x33343b, roughness: 0.55, metalness: 0.55 }),
    window: new THREE.MeshBasicMaterial({ map: T.window, color: 0xffffff, fog: true }),
    lanternGlow: new THREE.MeshBasicMaterial({ color: 0xffc77a, fog: true }),
    straw: new THREE.MeshStandardMaterial({ map: T.straw, color: 0xe0c48c, roughness: 1 }),
    sheep: new THREE.MeshStandardMaterial({ color: 0xece6d8, roughness: 1, flatShading: true }),
    sheepDark: new THREE.MeshStandardMaterial({ color: 0x3a322c, roughness: 1 }),
    flowerA: new THREE.MeshStandardMaterial({ color: 0xf2ead4, roughness: 1, side: THREE.DoubleSide, emissive: 0x2a2412, emissiveIntensity: 0.25 }),
    flowerB: new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 1, side: THREE.DoubleSide, emissive: 0x2e2006, emissiveIntensity: 0.25 }),
    flowerC: new THREE.MeshStandardMaterial({ color: 0xe59ab4, roughness: 1, side: THREE.DoubleSide, emissive: 0x2a1018, emissiveIntensity: 0.25 }),
    pole: new THREE.MeshStandardMaterial({ color: 0x3a2b1c, roughness: 0.85 }),
  };
  const flags = { pole: M.pole, uniforms: flagUniform };
  const flagTextures = [makeFlag('#2f5fc4', '#eef2fa'), makeFlag('#27509e', '#f4ead2'), makeFlag('#3b6fd6', '#ffffff')];

  // ══════════════ VILLAGE ══════════════
  const houses = [
    { x: -38, z: 24, ry: 0.35, w: 12, d: 8.2, wallH: 4.4, roofH: 3.4 },
    { x: -10, z: 17, ry: -0.25, w: 10, d: 7.4, wallH: 4.0, roofH: 3.1, thatch: true },
    { x: 43, z: 43, ry: 2.85, w: 11, d: 7.8, wallH: 4.2, roofH: 3.2 },
    { x: -30, z: 60, ry: 0.75, w: 10, d: 7.2, wallH: 4.0, roofH: 3.0, thatch: true },
    { x: 60, z: 66, ry: -2.4, w: 9.5, d: 7.2, wallH: 3.9, roofH: 3.0 },
    { x: 33, z: 87, ry: 0.15, w: 10, d: 7.4, wallH: 4.0, roofH: 3.1 },   // v2.1: moved off the river onto the south-east meadow (collider follows h.x/h.z)
  ];
  for (const h of houses) {
    const gy = terrainHeight(h.x, h.z);
    const g = makeHouse(M, h);
    g.position.set(h.x, gy - 0.15, h.z);
    g.rotation.y = h.ry;
    root.add(g);
    addBox(h.x, h.z, h.w / 2 + 0.7, h.d / 2 + 0.9, h.ry);
  }

  // ── windmill ──
  const wm = new THREE.Group();
  const wmX = -52, wmZ = 4, wmY = terrainHeight(wmX, wmZ) - 0.2;
  {
    wm.add(mesh(CYU(2.5, 3.9, 11.5, 16, 3.0), M.stoneWall, 0, 5.75, 0));
    wm.add(mesh(CYU(3.2, 3.2, 0.5, 16, 2.4), M.woodDark, 0, 8.2, 0)); // gallery ring
    wm.add(mesh(CONEU(3.3, 3.9, 16, 2.4), M.roof, 0, 13.35, 0));
    wm.add(mesh(BX(1.2, 2.2, 0.3, 1.4), M.door, 0, 1.3, 3.62));
    wm.add(mesh(new THREE.PlaneGeometry(0.95, 1.25), M.window, 0, 6.2, 3.16, 0, 0, 0, false, false));
    wm.add(mesh(new THREE.PlaneGeometry(0.8, 1.05), M.window, 2.9, 4.2, 1.8, 0, Math.PI / 2.4, 0, false, false));
    // hub + blades
    const blades = new THREE.Group();
    blades.position.set(0, 12.3, 3.1);
    for (let i = 0; i < 4; i++) {
      const sail = new THREE.Group();
      sail.rotation.z = (i * Math.PI) / 2;
      sail.add(mesh(B(0.28, 9.6, 0.2), M.woodDark, 0, 4.8, 0));
      const cloth = mesh(new THREE.PlaneGeometry(1.75, 6.6), new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 1, side: THREE.DoubleSide }), 1.05, 6.0, 0.08);
      sail.add(cloth);
      for (let k = 0; k < 5; k++) sail.add(mesh(B(1.9, 0.09, 0.09), M.woodDark, 0.95, 2.8 + k * 1.55, 0.1));
      blades.add(sail);
    }
    blades.add(mesh(C(0.5, 0.5, 0.7, 10), M.woodDark, 0, 0, 0, Math.PI / 2, 0, 0));
    wm.add(blades);
    wm.position.set(wmX, wmY, wmZ);
    wm.rotation.y = 0.5;
    root.add(wm);
    addCircle(wmX, wmZ, 4.3);
    wm.userData.blades = blades;
  }

  // ── well ──
  const wellX = -17, wellZ = 38.5, wellY = terrainHeight(wellX, wellZ);
  {
    const w = new THREE.Group();
    w.add(mesh(CYU(1.7, 1.85, 1.1, 16, 1.8), M.stoneWall, 0, 0.55, 0));
    w.add(mesh(C(1.35, 1.35, 0.08, 14), new THREE.MeshBasicMaterial({ color: 0x1c3b4a }), 0, 0.9, 0, 0, 0, 0, false, false));
    for (const sx of [-1, 1]) w.add(mesh(B(0.2, 3.1, 0.2), M.woodDark, sx * 1.5, 2.2, 0));
    w.add(mesh(C(0.16, 0.16, 3.4, 8), M.wood, 0, 3.3, 0, 0, 0, Math.PI / 2));
    const roofShape = new THREE.Shape(); roofShape.moveTo(-1.3, 0); roofShape.lineTo(1.3, 0); roofShape.lineTo(0, 1.0); roofShape.closePath();
    const rg = new THREE.ExtrudeGeometry(roofShape, { depth: 3.8, bevelEnabled: false }); rg.rotateY(Math.PI / 2); rg.translate(-1.9, 3.75, 0);
    w.add(mesh(rg, M.roof, 0, 0, 0));
    w.add(mesh(C(0.24, 0.2, 0.36, 8), M.wood, 0, 2.65, 0));
    w.position.set(wellX, wellY, wellZ); root.add(w);
    addCircle(wellX, wellZ, 2.1);
  }

  // ── stone arch bridge ──
  {
    const bx = BRIDGE_X, bz = BRIDGE_Z, halfL = 10.4, deckHalfW = 2.45;
    const deckY = (x) => 2.55 + 0.85 * Math.cos((clamp((x - bx) / halfL, -1, 1) * Math.PI) / 2);
    // deck slices
    const segs = 14;
    for (let i = 0; i < segs; i++) {
      const x0 = bx - halfL + (i / segs) * halfL * 2, x1 = bx - halfL + ((i + 1) / segs) * halfL * 2;
      const xc = (x0 + x1) / 2, y0 = deckY(x0), y1 = deckY(x1);
      const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
      root.add(mesh(uvTile(new THREE.BoxGeometry(len + 0.1, 0.42, deckHalfW * 2), len / 2.2, deckHalfW * 2 / 2.2), M.cobble, xc, (y0 + y1) / 2 - 0.21, bz, 0, 0, ang));
    }
    // arch ring (two rings front/back) + spandrel fill
    for (const dz of [-deckHalfW + 0.25, deckHalfW - 0.25]) {
      const arch = mesh(new THREE.TorusGeometry(3.0, 0.52, 8, 22, Math.PI), M.stoneTrim, bx, 0.45, bz + dz);
      root.add(arch);
    }
    root.add(mesh(BX(13.5, 1.1, deckHalfW * 2 - 0.9, 2.4), M.stoneWall, bx, 0.25, bz)); // pier base
    // parapets
    for (const side of [-1, 1]) {
      for (let i = 0; i < segs; i++) {
        const x0 = bx - halfL - 0.4 + (i / segs) * (halfL * 2 + 0.8), x1 = bx - halfL - 0.4 + ((i + 1) / segs) * (halfL * 2 + 0.8);
        const xc = (x0 + x1) / 2, y0 = deckY(x0), y1 = deckY(x1);
        const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
        root.add(mesh(uvTile(new THREE.BoxGeometry(len + 0.08, 0.78, 0.34), len / 1.9, 0.6), M.stoneWall, xc, (y0 + y1) / 2 + 0.39, bz + side * (deckHalfW - 0.2), 0, 0, ang));
        root.add(mesh(B(len + 0.1, 0.14, 0.48), M.stoneTrim, xc, (y0 + y1) / 2 + 0.84, bz + side * (deckHalfW - 0.2), 0, 0, ang));
      }
      // end posts
      for (const ex of [bx - halfL - 0.5, bx + halfL + 0.5]) {
        root.add(mesh(B(0.7, 1.45, 0.7), M.stoneWall, ex, deckY(ex < bx ? bx - halfL : bx + halfL) + 0.65, bz + side * (deckHalfW - 0.2)));
      }
      colliders.push({ type: 'box', minX: bx - halfL - 0.8, maxX: bx + halfL + 0.8, minZ: bz + side * (deckHalfW - 0.2) - 0.25, maxZ: bz + side * (deckHalfW - 0.2) + 0.25 });
    }
    // approach ramps (cobble wedges)
    for (const sx of [-1, 1]) {
      const xc = bx + sx * (halfL + 2.3), gy = terrainHeight(xc, bz);
      root.add(mesh(B(4.6, 0.3, deckHalfW * 2), M.cobble, xc, gy + 0.12, bz, 0, 0, sx * -0.23));
    }
  }

  // ── paths (cobble ribbons conforming to the terrain) ──
  const pathMat = pbrMat('cobblestone_02', { gain: 1.3, tint: [1.0, 0.94, 0.84], normal: 1.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  function ribbon(points, width, mat, yLift = 0.07) {
    const dense = [];
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, z0] = points[i], [x1, z1] = points[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.0));
      for (let k = 0; k < n; k++) dense.push([lerp(x0, x1, k / n), lerp(z0, z1, k / n)]);
    }
    dense.push(points[points.length - 1]);
    const pos = [], uv = [], idx = [];
    let dist = 0;
    for (let i = 0; i < dense.length; i++) {
      const [x, z] = dense[i];
      const [px, pz] = dense[Math.max(0, i - 1)], [nx, nz] = dense[Math.min(dense.length - 1, i + 1)];
      let tx = nx - px, tz = nz - pz; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const rx = -tz, rz = tx;
      if (i > 0) dist += Math.hypot(x - dense[i - 1][0], z - dense[i - 1][1]);
      for (const s of [-1, 1]) {
        const vx = x + rx * s * width / 2, vz = z + rz * s * width / 2;
        pos.push(vx, terrainHeight(vx, vz) + yLift, vz);
        uv.push((s * 0.5 + 0.5) * width / 2.4, dist / 2.4);
      }
      if (i < dense.length - 1) {
        const a = i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.renderOrder = 1;
    root.add(m);
    return m;
  }
  // village → bridge → east road → stair foot
  ribbon([[0, 56], [2, 46], [-3, 40], [0, 33], [7, 27.5], [BRIDGE_X, BRIDGE_Z], [24, 26.5], [30, 29], [40, 22], [56, 12], [78, 6], [102, 8], [124, 14], [142, 24], [149, 30]], 3.4, pathMat);
  // stair & city paths (from the precomputed stair polyline)
  {
    const pts = STAIR.pts.map(p => [p.x, p.z]);
    ribbon(pts, 4.4, pathMat, 0.08);
  }
  // village square
  {
    const sqg = uvTile(new THREE.CircleGeometry(7.5, 32), 6.2, 6.2);
    const sq = new THREE.Mesh(sqg, pathMat);
    sq.rotation.x = -Math.PI / 2; sq.position.set(-12, terrainHeight(-12, 40) + 0.07, 40);
    sq.receiveShadow = true; sq.renderOrder = 1; root.add(sq);
  }

  // ── waterfall mid ledge: a natural rock outcrop the upper tier pours over (no floating shelf) ──
  {
    const czF = cliffFaceZ(FALL_X, 26.9);        // cliff face at the lip
    const rgA = rockGeo(3, 2, 0.34, [1, 0.76, 0.95]);
    const rgB = rockGeo(7, 2, 0.30, [1, 0.8, 0.9]);
    const rgC = rockGeo(12, 1, 0.36, [1, 0.72, 0.9]);
    const rgD = rockGeo(19, 2, 0.32, [1, 0.85, 0.95]);
    const addRock = (geo, mat, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) => {
      const m = mesh(geo, mat, x, y, z, rx, ry, rz);
      m.scale.set(sx, sy, sz);
      root.add(m);
      return m;
    };
    // weir lip across the centre — wet pale rock whose top sits right under the spilling water (y ≈ 27.0)
    addRock(rgA, M.rockPale, FALL_X - 3.9, 25.95, czF + 1.25, 4.6, 1.42, 2.3, 0.25);
    addRock(rgB, M.rockPale, FALL_X + 3.8, 25.98, czF + 1.3, 4.5, 1.4, 2.25, -0.2);
    addRock(rgC, M.rock, FALL_X, 25.9, czF + 1.2, 3.8, 1.36, 2.2, 0.55);
    // flanking shoulders — tall mossy buttresses left and right of the fall (embedded in the face)
    addRock(rgD, M.rock, FALL_X - 7.3, 25.6, czF + 1.35, 2.6, 2.7, 2.6, 0.4);
    addRock(rgB, M.rock, FALL_X + 7.5, 25.5, czF + 1.4, 2.7, 2.8, 2.6, -0.3);
    addRock(rgA, M.rockPale, FALL_X - 10.4, 26.2, czF + 0.9, 3.4, 3.2, 2.8, 1.1);
    addRock(rgD, M.rockPale, FALL_X + 10.6, 26.1, czF + 0.85, 3.4, 3.1, 2.8, 0.7);
    // rim shoulders sitting on the plateau edge where the fall begins (kept clear of the launch deck x 26.7..37.3)
    addRock(rgD, M.rock, FALL_X - 8.0, PLATEAU_Y + 0.1, cliffEdgeZ(FALL_X - 8.0) - 1.4, 2.8, 2.0, 2.4, 0.6);
    addRock(rgA, M.rockPale, FALL_X - 11.2, PLATEAU_Y + 0.2, cliffEdgeZ(FALL_X - 11.2) - 1.6, 2.4, 1.7, 2.1, 1.0);
    addRock(rgB, M.rock, FALL_X + 6.2, PLATEAU_Y + 0.05, cliffEdgeZ(FALL_X + 6.2) - 1.5, 2.2, 1.6, 2.1, 0.3);
    addRock(rgC, M.rock, 39.8, PLATEAU_Y + 0.1, cliffEdgeZ(39.8) - 1.8, 2.7, 1.9, 2.3, 0.5);
    addRock(rgA, M.rockPale, 42.6, PLATEAU_Y + 0.15, cliffEdgeZ(42.6) - 1.9, 2.3, 1.5, 2.1, 1.1);

    // CC0 mossy rock set (Poly Haven rock_moss_set_01): boulders tucked at the pool's cliff base
    const rs = rockSet();
    if (rs.length >= 6) {
      const putR = (i, x, y, z, s, ry, sy = 1) => {
        const m = new THREE.Mesh(rs[i % rs.length].geo, rs[i % rs.length].mat);
        m.position.set(x, y, z); m.scale.set(s, s * sy, s); m.rotation.y = ry;
        m.castShadow = true; m.receiveShadow = true; root.add(m);
      };
      putR(1, FALL_X - 10.8, -0.4, cliffFaceZ(FALL_X, 1) + 3.4, 1.15, 0.5);
      putR(4, FALL_X + 11.0, -0.45, cliffFaceZ(FALL_X, 1) + 3.6, 1.1, -0.6);
      putR(0, FALL_X - 16.2, -0.3, cliffFaceZ(FALL_X, 1) + 5.0, 1.0, 1.7);
      putR(3, FALL_X + 16.5, -0.3, cliffFaceZ(FALL_X, 1) + 4.6, 0.95, 0.9);
    }
  }

  // ══════════════ SKYHOLD ══════════════
  const flagsList = [];
  {
    const Y = PLATEAU_Y;
    const crenBatch = new Batch(B(1.12, 1.02, 0.62), M.marbleTrim);
    const corbelBatch = new Batch(B(0.62, 0.5, 0.62), M.marbleTrim);
    const crenH = new Batch(B(0.7, 0.5, 1.12), M.marbleTrim);      // merlons for Z-running walls
    const corbelZ = new Batch(B(0.62, 0.5, 0.62), M.marbleTrim);

    const addWinQuad = (x, y, z, w, h, ry = 0) => {
      root.add(mesh(new THREE.PlaneGeometry(w, h), M.window, x, y, z, 0, ry, 0, false, false));
    };
    const addArcadeWin = (x, y, z, w, h, ry) => addWinQuad(x, y, z, w, h, ry);

    // pointed gothic window: stone lancet surround + emissive leaded glass + mullion
    const lancet = (x, y, z, w, h, ry = 0, glow = true) => {
      const g = new THREE.Group();
      const tg = new THREE.ExtrudeGeometry(lancetShape(w + 0.44, h + 0.36), { depth: 0.3, bevelEnabled: false });
      tg.translate(0, -(h + 0.36) / 2, -0.13);
      uvTile(tg, 1 / 2.6, 1 / 2.6);
      const tm = new THREE.Mesh(tg, M.marbleTrim); tm.castShadow = false; tm.receiveShadow = true; g.add(tm);
      {
        const gg = new THREE.ExtrudeGeometry(lancetShape(w, h), { depth: 0.06, bevelEnabled: false });
        gg.translate(0, -h / 2, 0.17);
        uvTile(gg, 0.9 / w, 0.9 / h);
        g.add(new THREE.Mesh(gg, M.window));
      }
      g.add(mesh(B(0.1, h * 0.92, 0.07), M.marbleTrim, 0, -h * 0.04, 0.24, 0, 0, 0, false));
      g.position.set(x, y, z); g.rotation.y = ry;
      root.add(g);
      return g;
    };

    const wallH = 9.5;
    // curtain wall along X at fixed z (with plinth, string course, cornice, merlons, corbels)
    const wallX = (x0, x1, z, h = wallH, thick = 2.2, opts = {}) => {
      const w = x1 - x0, cx = (x0 + x1) / 2;
      root.add(mesh(BX(w, h, thick, 3.0), M.marbleWall, cx, Y + h / 2, z));
      root.add(mesh(BX(w + 0.4, 1.3, thick + 1.1, 2.8), M.marbleTrim, cx, Y + 0.65, z));
      root.add(mesh(BX(w + 0.3, 0.34, thick + 0.5, 2.4), M.marbleTrim, cx, Y + h * 0.58, z));
      root.add(mesh(BX(w + 0.5, 0.5, thick + 0.9, 2.6), M.marbleTrim, cx, Y + h + 0.15, z));
      if (!opts.noCrenel) for (let x = x0 + 0.8; x < x1 - 0.4; x += 1.9) crenBatch.add(x, Y + h + 0.9, z, 1, 1, 1);
      if (opts.corbel) for (let x = x0 + 0.9; x < x1 - 0.4; x += 1.55) corbelBatch.add(x, Y + h - 0.15, z + opts.corbel, 1, 1, 1);
      colliders.push({ type: 'box', minX: x0, maxX: x1, minZ: z - thick / 2 - 0.3, maxZ: z + thick / 2 + 0.3 });
    };
    const wallZ = (z0, z1, x, h = wallH, thick = 2.2, opts = {}) => {
      const d = z1 - z0, cz = (z0 + z1) / 2;
      root.add(mesh(BX(thick, h, d, 3.0), M.marbleWall, x, Y + h / 2, cz));
      root.add(mesh(BX(thick + 1.1, 1.3, d + 0.4, 2.8), M.marbleTrim, x, Y + 0.65, cz));
      root.add(mesh(BX(thick + 0.5, 0.34, d + 0.3, 2.4), M.marbleTrim, x, Y + h * 0.58, cz));
      root.add(mesh(BX(thick + 0.9, 0.5, d + 0.5, 2.6), M.marbleTrim, x, Y + h + 0.15, cz));
      if (!opts.noCrenel) for (let z = z0 + 0.8; z < z1 - 0.4; z += 1.9) crenH.add(x, Y + h + 0.9, z, 1, 1, 1);
      if (opts.corbel) for (let z = z0 + 0.9; z < z1 - 0.4; z += 1.55) corbelZ.add(x + opts.corbel, Y + h - 0.15, z, 1, 1, 1);
      colliders.push({ type: 'box', minX: x - thick / 2 - 0.3, maxX: x + thick / 2 + 0.3, minZ: z0, maxZ: z1 });
    };

    // front curtain wall + arcaded gallery above it (tall pierced arcade with pilasters — the Skyhold skyline from the vale)
    const frontSeg = (x0, x1) => {
      wallX(x0, x1, -60, wallH, 2.2, { noCrenel: true });
      const H = 5.7, y0 = Y + wallH;
      root.add(mesh(makeArcadeGeo(x1 - x0, H, 1.8, Math.max(1, Math.round((x1 - x0) / 4.2)), 2.55, 4.0, 0.95, 3.2), M.marbleWall, (x0 + x1) / 2, y0, -60));
      const W = (x1 - x0) / Math.max(1, Math.round((x1 - x0) / 4.2));
      const n = Math.max(1, Math.round((x1 - x0) / 4.2));
      for (let i = 0; i <= n; i++) {
        const px = x0 + i * W;
        root.add(mesh(BX(0.95, H, 0.42, 2.4), M.marbleTrim, px, y0 + H / 2, -60 + 0.9 + 0.15));
        root.add(mesh(BX(1.25, 0.36, 0.62, 2.0), M.marbleTrim, px, y0 + H - 0.18, -60 + 0.9 + 0.2));
        root.add(mesh(BX(1.2, 0.42, 0.58, 2.0), M.marbleTrim, px, y0 + 0.21, -60 + 0.9 + 0.18));
      }
      root.add(mesh(BX(x1 - x0 + 0.5, 0.55, 2.7, 2.6), M.marbleTrim, (x0 + x1) / 2, y0 + H + 0.2, -60));
      for (let x = x0 + 0.9; x < x1 - 0.4; x += 1.55) corbelBatch.add(x, y0 + H - 0.12, -60 + 0.9 + 0.22, 1, 1, 1);
      for (let x = x0 + 0.8; x < x1 - 0.4; x += 1.9) crenBatch.add(x, y0 + H + 0.98, -60, 1, 1, 1);
      // tall lancet windows recessed in the wall below the gallery
      for (let x = x0 + W / 2; x < x1 - 1; x += W) lancet(x, Y + 5.6, -60 + 1.12, 0.9, 2.6, 0, false);
    };
    // front wall (z = -60) with gate arch x∈[15.4,24.6]
    frontSeg(-22, 15.4);
    frontSeg(24.6, 68);
    // gatehouse block: a great pointed arch (passable) carrying a crenellated parapet
    {
      const gx0 = 15.4, gx1 = 24.6, H = 13.8;
      root.add(mesh(makeArcadeGeo(gx1 - gx0, H, 2.2, 1, 7.0, 8.2, 0, 3.0), M.marbleWall, 20, Y, -60));
      root.add(mesh(BX(gx1 - gx0 + 1.2, 1.2, 3.4, 2.6), M.marbleTrim, 20, Y + 0.6, -60));
      root.add(mesh(BX(gx1 - gx0 + 0.8, 0.55, 3.0, 2.6), M.marbleTrim, 20, Y + H + 0.2, -60));
      // arch voussoir trim ring
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.62, 0.34, 8, 28, Math.PI), M.marbleTrim);
      ring.position.set(20, Y + 4.6, -58.72); root.add(ring);
      for (let x = gx0 + 0.7; x < gx1 - 0.3; x += 1.5) corbelBatch.add(x, Y + H - 0.12, -60 + 1.1 + 0.22, 1, 1, 1);
      for (let x = gx0 + 0.8; x < gx1 - 0.3; x += 1.9) crenBatch.add(x, Y + H + 0.98, -60, 1, 1, 1);
      // round oculus above the arch
      addWinQuad(20, Y + 11.0, -58.86, 1.7, 1.7, 0);
      root.add(mesh(new THREE.TorusGeometry(0.95, 0.16, 8, 24), M.marbleTrim, 20, Y + 11.0, -58.8));
    }
    // gate towers
    for (const sx of [-1, 1]) {
      const tx = 20 + sx * 6.6;
      root.add(mesh(CYU(3.0, 3.5, 25, 18, 3.2), M.marbleWall, tx, Y + 12.5, -60));
      root.add(mesh(CYU(3.7, 3.7, 1.3, 18, 2.6), M.marbleTrim, tx, Y + 25.4, -60));
      root.add(mesh(CYU(3.95, 3.3, 1.15, 18, 2.6), M.marbleTrim, tx, Y + 24.6, -60));
      root.add(mesh(CONEU(4.05, 7.2, 18, 3.0), M.roofBlue, tx, Y + 29.6, -60));
      root.add(mesh(Cone(0.3, 2.4, 6), M.gold, tx, Y + 34.2, -60));
      root.add(mesh(CYU(3.55, 3.55, 0.4, 18, 2.2), M.marbleTrim, tx, Y + 0.2, -60));
      addCircle(tx, -60, 3.9);
      lancet(tx, Y + 17.5, -60 + 3.1, 0.8, 2.3, 0, false);
      lancet(tx + sx * 2.75, Y + 13.5, -60, 0.8, 2.0, sx * Math.PI / 2, false);
      lancet(tx, Y + 12.0, -60 + 3.36, 0.8, 2.0, 0, false);
      flagsList.push({ x: tx, y: Y + 35.6, z: -60, s: 0.8, tex: 0 });
    }

    // west & east side walls, back wall (east gate at z∈[-103.5,-96.5])
    wallZ(-126, -103.5, 68, wallH, 2.2, { corbel: 1.3 });
    wallZ(-96.5, -60, 68, wallH, 2.2, { corbel: 1.3 });
    root.add(mesh(BX(2.6, 3.2, 7.0, 2.6), M.marbleWall, 68, Y + 11.2, -100));
    wallZ(-126, -60, -22, wallH, 2.2, { corbel: -1.3 });
    wallX(-22, 68, -126, wallH, 2.6);

    // massive stone bastion underpinning the front wall (Minas-Tirith style plinth down the cliff face)
    {
      root.add(mesh(BX(94, Y + 2, 7.5, 4.4), M.bastion, 23, Y / 2 - 1, -63.4));
      for (let bx = -16; bx <= 62; bx += 13) root.add(mesh(BX(3.2, Y + 1, 3.0, 3.4), M.marbleTrim, bx, Y / 2 - 0.5, -59.2));
      root.add(mesh(BX(96, 1.4, 8.6, 3.0), M.marbleTrim, 23, Y - 0.6, -62.8));
      // buttress caps + a row of shadowed arrow slits along the plinth
      for (let bx = -16; bx <= 62; bx += 13) {
        root.add(mesh(Cone(1.7, 2.6, 4), M.marbleTrim, bx, Y - 3.4, -59.4, 0, Math.PI / 4));
      }
      for (let bx = 0; bx <= 46; bx += 1.6) { /* plinth stays massive */ }
    }

    // corner towers
    const cornerT = [[-22, -60, 24], [68, -60, 27], [-22, -126, 27], [68, -126, 29]];
    for (const [cx, cz, h] of cornerT) {
      root.add(mesh(CYU(3.1, 3.7, h, 18, 3.2), M.marbleWall, cx, Y + h / 2, cz));
      root.add(mesh(CYU(3.95, 3.95, 1.3, 18, 2.6), M.marbleTrim, cx, Y + h + 0.4, cz));
      root.add(mesh(CYU(4.2, 3.4, 1.2, 18, 2.6), M.marbleTrim, cx, Y + h - 0.4, cz));
      root.add(mesh(CONEU(4.3, 7.6, 18, 3.0), M.roofTeal, cx, Y + h + 4.8, cz));
      root.add(mesh(Cone(0.3, 2.2, 6), M.gold, cx, Y + h + 9.6, cz));
      addCircle(cx, cz, 3.9);
      flagsList.push({ x: cx, y: Y + h + 10.6, z: cz, s: 0.9, tex: (cx + cz) & 1 });
      const ryS = cz === -60 ? 0 : (cx === 68 ? Math.PI / 2 : -Math.PI / 2);
      lancet(cx + Math.sin(ryS) * 3.3, Y + h - 5.0, cz + Math.cos(ryS) * 3.3, 0.8, 2.2, ryS, false);
      lancet(cx + Math.sin(ryS) * 3.5, Y + h - 11.5, cz + Math.cos(ryS) * 3.5, 0.8, 2.2, ryS, false);
    }

    // ── the cathedral-keep ──
    const kx = 20, kz = -104;
    root.add(mesh(BX(16, 22, 24, 3.2), M.marbleWall, kx, Y + 11, kz));
    root.add(mesh(BX(17.4, 1.6, 25.4, 2.8), M.marbleTrim, kx, Y + 0.8, kz));
    root.add(mesh(BX(17.0, 0.5, 25.0, 2.6), M.marbleTrim, kx, Y + 13.5, kz));
    root.add(mesh(BX(16.7, 0.7, 24.7, 2.6), M.marbleTrim, kx, Y + 22.2, kz));
    // corner buttresses
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      root.add(mesh(BX(1.2, 22.5, 1.2, 2.8), M.marbleTrim, kx + sx * 7.9, Y + 11.2, kz + sz * 11.9));
    }
    // steep nave roof (ridge along z)
    {
      const rh = 8.0, half = 8.8, ang = Math.atan2(rh, half), len = Math.hypot(half, rh) + 0.5;
      for (const sx of [-1, 1]) root.add(mesh(uvTile(new THREE.BoxGeometry(len, 0.4, 25.4), len / 2.5, 25.4 / 2.5), M.roofBlue, kx + sx * half / 2, Y + 22 + rh / 2, kz, 0, 0, sx * -ang));
      root.add(mesh(CYU(0.35, 0.35, 25.6, 6, 2.4), M.marbleTrim, kx, Y + 22 + rh + 0.1, kz, Math.PI / 2, 0, 0));
    }
    // facade pediment (gable) + pinnacles
    {
      const gs = new THREE.Shape(); gs.moveTo(-8.6, 0); gs.lineTo(8.6, 0); gs.lineTo(0, 6.2); gs.closePath();
      const pg = new THREE.ExtrudeGeometry(gs, { depth: 1.4, bevelEnabled: false });
      pg.translate(0, 0, -0.7); uvTile(pg, 1 / 3.0, 1 / 3.0);
      root.add(mesh(pg, M.marbleWall, kx, Y + 22.5, -92.0));
      root.add(mesh(BX(17.8, 0.55, 2.0, 2.6), M.marbleTrim, kx, Y + 22.7, -92.0));
      for (const sx of [-1, 1]) {
        root.add(mesh(CYU(0.55, 0.7, 2.6, 8, 2.2), M.marbleTrim, kx + sx * 8.0, Y + 24.6, -91.8));
        root.add(mesh(CONEU(0.75, 3.2, 8, 2.2), M.roofBlue, kx + sx * 8.0, Y + 27.5, -91.8));
        root.add(mesh(Cone(0.12, 1.2, 5), M.gold, kx + sx * 8.0, Y + 29.6, -91.8));
      }
      root.add(mesh(CYU(0.45, 0.6, 2.4, 8, 2.2), M.marbleTrim, kx, Y + 29.9, -92.0));
      root.add(mesh(CONEU(0.62, 2.8, 8, 2.2), M.roofBlue, kx, Y + 32.4, -92.0));
      root.add(mesh(Cone(0.14, 1.4, 6), M.gold, kx, Y + 34.4, -92.0));
    }
    // rose window (emissive stained glass) + portal
    {
      const rose = mesh(new THREE.CircleGeometry(2.6, 32), M.window, kx, Y + 16.4, -91.86, 0, 0, 0, false, false);
      root.add(rose);
      root.add(mesh(new THREE.TorusGeometry(2.72, 0.34, 8, 32), M.marbleTrim, kx, Y + 16.4, -91.8));
      for (let i = 0; i < 8; i++) root.add(mesh(B(0.14, 5.4, 0.14), M.marbleTrim, kx, Y + 16.4, -91.78, 0, 0, (i * Math.PI) / 8, false));
      root.add(mesh(new THREE.TorusGeometry(1.35, 0.16, 6, 24), M.marbleTrim, kx, Y + 16.4, -91.76));
      // portal arch trim
      const ph = new THREE.CylinderGeometry(2.5, 2.5, 1.7, 18, 1, false, 0, Math.PI);
      ph.rotateX(Math.PI / 2); ph.rotateZ(Math.PI / 2);
      root.add(mesh(ph, M.marbleTrim, kx, Y + 4.5, -91.5));
      for (const sx of [-1, 1]) root.add(mesh(BX(1.0, 4.6, 1.2, 2.4), M.marbleTrim, kx + sx * 2.6, Y + 2.3, -91.5));
      // CC0 photoscanned oak castle door from Poly Haven (large_castle_door) fitted in the portal
      const door = modelScene('large_castle_door');
      if (door) {
        door.scale.setScalar(1.72);
        door.position.set(kx, Y + 0.15, -91.4);
        root.add(door);
      }
    }
    // twin facade towers with spires
    for (const sx of [-1, 1]) {
      const tx = kx + sx * 8.6;
      root.add(mesh(BX(5.2, 32, 5.2, 3.0), M.marbleWall, tx, Y + 16, -93.5));
      root.add(mesh(BX(5.9, 1.0, 5.9, 2.6), M.marbleTrim, tx, Y + 32.3, -93.5));
      root.add(mesh(BX(6.3, 1.1, 6.3, 2.6), M.marbleTrim, tx, Y + 31.4, -93.5));
      root.add(mesh(CONEU(4.15, 10.2, 4, 3.0), M.roofBlue, tx, Y + 37.9, -93.5, 0, Math.PI / 4));
      root.add(mesh(Cone(0.28, 2.4, 6), M.gold, tx, Y + 43.9, -93.5));
      lancet(tx, Y + 24.5, -90.85, 0.9, 3.4, 0, false);
      lancet(tx, Y + 14.5, -90.85, 0.9, 3.2, 0, false);
      lancet(tx, Y + 25.5, -93.5 + 2.65, 0.8, 2.6, 0, false);
      flagsList.push({ x: tx, y: Y + 45.2, z: -93.5, s: 0.85, tex: 1 });
    }
    // central spire (lantern tower)
    root.add(mesh(CYU(2.9, 3.3, 14, 18, 3.0), M.marbleWall, kx, Y + 35, kz + 2));
    root.add(mesh(CYU(3.5, 3.5, 1.0, 18, 2.6), M.marbleTrim, kx, Y + 41.6, kz + 2));
    root.add(mesh(CONEU(3.6, 14, 18, 3.0), M.roofBlue, kx, Y + 49.0, kz + 2));
    root.add(mesh(Cone(0.28, 2.6, 6), M.gold, kx, Y + 57.2, kz + 2));
    flagsList.push({ x: kx, y: Y + 58.4, z: kz + 2, s: 1.0, tex: 0 });
    // lancet windows along both nave walls (clerestory)
    for (let i = 0; i < 5; i++) {
      const z = kz - 9.4 + i * 4.4;
      lancet(kx - 8.07, Y + 15.5, z, 1.0, 4.4, -Math.PI / 2, true);
      lancet(kx + 8.07, Y + 15.5, z, 1.0, 4.4, Math.PI / 2, true);
      lancet(kx - 8.07, Y + 6.0, z, 1.0, 3.6, -Math.PI / 2, true);
      lancet(kx + 8.07, Y + 6.0, z, 1.0, 3.6, Math.PI / 2, true);
    }
    // flying buttresses
    for (let i = 0; i < 4; i++) {
      const z = kz - 9 + i * 6.2;
      for (const sx of [-1, 1]) {
        const px = kx + sx * 12.4;
        root.add(mesh(BX(1.5, 15, 1.5, 2.8), M.marbleWall, px, Y + 7.5, z));
        root.add(mesh(Cone(1.35, 3.4, 4), M.roofBlue, px, Y + 16.8, z, 0, Math.PI / 4));
        const a = new THREE.Vector3(px, Y + 14.6, z), b = new THREE.Vector3(kx + sx * 8.4, Y + 19.6, z);
        const len = a.distanceTo(b);
        root.add(mesh(B(len, 1.1, 1.0), M.marbleTrim, (a.x + b.x) / 2, (a.y + b.y) / 2, z, 0, 0, sx * Math.atan2(b.y - a.y, Math.abs(b.x - a.x))));
      }
    }
    addBox(kx, kz + 1.5, 9.5, 13.5, 0);

    // ── lesser towers / spires across the city (skyline) ──
    const towers = [
      [-16, -80, 2.4, 17, 6.0, 0], [-14, -112, 2.6, 20, 6.8, 1], [4, -88, 2.0, 14, 5.2, 0],
      [38, -88, 2.3, 18, 6.2, 1], [56, -78, 2.4, 16, 5.8, 2], [56, -112, 2.8, 21, 7.4, 0],
      [42, -120, 2.2, 17, 6.0, 2], [2, -120, 2.4, 19, 6.6, 1], [30, -124, 1.9, 16, 5.4, 0],
      [-6, -100, 2.1, 15, 5.4, 2], [46, -72, 1.8, 15, 5.2, 1], [-11, -67, 1.9, 15, 5.2, 0],
    ];
    for (const [tx, tz, r, h, sh, fi] of towers) {
      root.add(mesh(CYU(r * 0.92, r, h, 16, 3.2), M.marbleWall, tx, Y + h / 2, tz));
      root.add(mesh(CYU(r + 0.5, r + 0.5, 0.8, 16, 2.6), M.marbleTrim, tx, Y + h + 0.2, tz));
      root.add(mesh(CYU(r + 0.75, r, 0.9, 16, 2.6), M.marbleTrim, tx, Y + h - 0.4, tz));
      root.add(mesh(CONEU(r + 0.6, sh, 16, 2.8), fi === 1 ? M.roofTeal : M.roofBlue, tx, Y + h + 0.6 + sh / 2, tz));
      root.add(mesh(Cone(0.2, 1.6, 6), M.gold, tx, Y + h + 0.8 + sh + 0.7, tz));
      if (fi !== 2) flagsList.push({ x: tx, y: Y + h + sh + 2.4, z: tz, s: 0.7, tex: fi });
      addCircle(tx, tz, r + 0.7);
      lancet(tx, Y + h * 0.62, tz + r + 0.05, 0.7, 1.9, 0, false);
      lancet(tx + r + 0.05, Y + h * 0.62, tz, 0.7, 1.9, Math.PI / 2, false);
    }

    // ── white townhouses inside the walls ──
    const town = [
      [-12, -95, 6, 6, 8], [4, -94, 6, 5, 9], [36, -93, 6.5, 5.5, 9], [50, -94, 6, 6, 8],
      [6, -110, 5, 6, 8], [-8, -122, 6, 5, 8], [40, -112, 6, 6, 9], [54, -122, 6, 5, 8], [30, -116, 5, 5, 7],
      [-6, -86, 4.6, 5, 6.4], [30, -84, 4.4, 4.6, 6.0],
    ];
    town.forEach(([hx, hz, w, d, h], ti) => {
      root.add(mesh(BX(w, h, d, 3.0), ti % 2 ? M.marbleWallWarm : M.marbleWall, hx, Y + h / 2, hz));
      root.add(mesh(BX(w + 0.4, 1.0, d + 0.4, 2.6), M.marbleTrim, hx, Y + 0.5, hz));
      const rh = 2.7, ang = Math.atan2(rh, d / 2), sl = Math.hypot(d / 2, rh) + 0.4;
      for (const sz of [-1, 1]) root.add(mesh(uvTile(new THREE.BoxGeometry(w + 0.8, 0.26, sl), (w + 0.8) / 2.2, sl / 2.2), ti % 3 === 1 ? M.roofTeal : M.roofBlue, hx, Y + h + rh / 2, hz + sz * d / 4, sz * ang, 0, 0));
      // gable triangle on the ±x ends
      for (const sx of [-1, 1]) {
        const gs = new THREE.Shape(); gs.moveTo(-d / 2, 0); gs.lineTo(d / 2, 0); gs.lineTo(0, rh); gs.closePath();
        const gg = new THREE.ExtrudeGeometry(gs, { depth: 0.3, bevelEnabled: false });
        gg.rotateY(Math.PI / 2); gg.translate(sx * w / 2 - 0.15, Y + h, 0); uvTile(gg, 1 / 3, 1 / 3);
        root.add(mesh(gg, M.marbleWallWarm, hx, 0, hz));
      }
      for (const sx of [-0.26, 0.26]) {
        addWinQuad(hx + sx * w, Y + h * 0.3, hz + d / 2 + 0.04, 0.86, 1.42, 0);
        addWinQuad(hx + sx * w, Y + h * 0.68, hz + d / 2 + 0.04, 0.86, 1.3, 0);
        root.add(mesh(B(1.1, 0.12, 0.12), M.marbleTrim, hx + sx * w, Y + h * 0.3 - 0.82, hz + d / 2 + 0.06, 0, 0, 0, false));
      }
      root.add(mesh(BX(0.7, 2.0, 0.7, 1.6), M.marbleTrim, hx + w * 0.28, Y + h + rh * 0.55 + 0.8, hz - d * 0.16));
      addBox(hx, hz, w / 2 + 0.4, d / 2 + 0.4, 0);
    });

    // ── aqueduct arcade flying from the east wall ──
    {
      const ax0 = 68, ax1 = 104, az0 = -88, az1 = -84, topY = Y + 13.5;
      const len = Math.hypot(ax1 - ax0, az1 - az0), ry = Math.atan2(-(az1 - az0), ax1 - ax0);
      const H = 13.2;
      root.add(mesh(makeArcadeGeo(len, H, 2.4, 6, 4.0, 9.6, 0.4, 3.0), M.marbleWall, (ax0 + ax1) / 2, Y, (az0 + az1) / 2, 0, ry, 0));
      root.add(mesh(BX(len + 2, 1.2, 3.0, 2.6), M.marbleTrim, (ax0 + ax1) / 2, topY + 0.6, (az0 + az1) / 2, 0, ry, 0));
      root.add(mesh(BX(len + 1, 0.5, 2.9, 2.6), M.marbleTrim, (ax0 + ax1) / 2, topY - 0.1, (az0 + az1) / 2, 0, ry, 0));
    }

    // ── plaza paving (in front of the keep & inside walls) ──
    {
      const pavMat = pbrMat('marble_tiles', { gain: 1.32, tint: [1.0, 0.95, 0.88], normal: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const pav = new THREE.Mesh(uvTile(new THREE.PlaneGeometry(90, 66), 90 / 4.4, 66 / 4.4), pavMat);
      pav.rotation.x = -Math.PI / 2; pav.position.set(20, Y + 0.06, -93);
      pav.receiveShadow = true; root.add(pav);
      const fc = new THREE.Mesh(uvTile(new THREE.PlaneGeometry(40, 5.2), 40 / 4.4, 5.2 / 4.4), pavMat);
      fc.rotation.x = -Math.PI / 2; fc.position.set(20, Y + 0.07, -57.3);
      fc.receiveShadow = true; root.add(fc);
    }

    // ── plaza statues: CC0 gothic statue (Poly Haven) on marble pedestals ──
    for (const sx of [-1, 1]) {
      const px = 20 + sx * 11.5, pz = -86;
      root.add(mesh(BX(2.4, 1.3, 2.4, 2.2), M.marbleTrim, px, Y + 0.65, pz));
      root.add(mesh(BX(2.0, 1.7, 2.0, 2.2), M.marble, px, Y + 2.15, pz));
      root.add(mesh(BX(2.5, 0.3, 2.5, 2.2), M.marbleTrim, px, Y + 3.1, pz));
      const st = modelScene('gothic_statue');
      if (st) {
        st.scale.setScalar(1.85);
        st.position.set(px, Y + 3.25, pz);
        st.rotation.y = Math.PI;   // face the gate (south)
        root.add(st);
      }
      addCircle(px, pz, 1.7);
    }
    crenBatch.build(root); corbelBatch.build(root); crenH.build(root); corbelZ.build(root);
    window.__crenCount = crenBatch.items.length;

    // ── launch platform on the cliff edge (windwright's jump) ──
    {
      const lx = 32, lz = -50.5;
      const deckY = Y + 0.55;
      const plankMat = pbrMat('weathered_brown_planks', { gain: 1.5, tint: [1.0, 0.86, 0.66], normal: 1.1 });
      root.add(mesh(uvTile(new THREE.BoxGeometry(10.5, 0.28, 9.5), 10.5 / 2.4, 9.5 / 2.4), plankMat, lx, deckY, lz - 1.2));
      for (const [bx, bz, bh] of [[lx - 5, lz + 2.5, 0.2], [lx + 5, lz + 2.5, 0.2], [lx - 3.5, lz - 5.2, 8.5], [lx + 3.5, lz - 5.2, 8.5]]) {
        root.add(mesh(B(0.5, bh > 1 ? bh : 3, 0.5), M.woodDark, bx, deckY - (bh > 1 ? bh / 2 : 2.3), bz));
      }
      root.add(mesh(B(10.5, 0.4, 0.6), M.woodDark, lx, deckY - 2.2, lz + 2.8));
      for (const sx of [-1, 1]) {
        root.add(mesh(B(0.3, 1.15, 9.6), M.woodDark, lx + sx * 5.1, deckY + 0.62, lz - 1.2));
        root.add(mesh(B(0.45, 0.18, 9.8), M.wood, lx + sx * 5.1, deckY + 1.24, lz - 1.2));
      }
      root.add(mesh(C(0.08, 0.1, 6, 6), M.pole, lx - 4.6, deckY + 3.0, lz + 2.6));
      flagsList.push({ x: lx - 4.6, y: deckY + 6.1, z: lz + 2.6, s: 0.8, tex: 2 });
    }
  }

  // build flags
  for (const f of flagsList) {
    const fl = makeFlagMesh(flagTextures[f.tex % flagTextures.length], 3.4 * f.s, 2.0 * f.s, 6.8 * f.s, flags);
    fl.position.set(f.x, f.y, f.z);
    fl.rotation.y = Math.random() * TAU;
    root.add(fl);
  }

  // ══════════════ FOREST (instanced pines / broadleaf / bushes) ══════════════
  const rng = mulberry32(9001);
  const pineGeo = makePineGeo();
  const broadGeo = makeBroadleafGeo();
  const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: false });
  const pines = new Batch(pineGeo, foliageMat);
  const broads = new Batch(broadGeo, foliageMat);
  const bushGeo = rockGeo(31, 1, 0.26, [1, 0.8, 1]);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x527232, roughness: 1 });
  const bushes = new Batch(bushGeo, bushMat);
  const treeColors = [];
  const tmpColor = new THREE.Color();

  const nearHouse = (x, z, r) => houses.some(h => Math.hypot(x - h.x, z - h.z) < r) || Math.hypot(x - wmX, z - wmZ) < 10 || Math.hypot(x - wellX, z - wellZ) < 8;
  const pathDist = (x, z) => { const p = nearestPath(x, z); return p ? p.d : 99; };

  let placed = 0, tries = 0;
  while (placed < 760 && tries < 18000) {
    tries++;
    const x = lerp(-250, 240, rng()), z = lerp(-300, 290, rng());
    const h = terrainHeight(x, z);
    if (h < 1.3 || h > 74) continue;
    const sl = terrainSlope(x, z);
    if (sl > 0.42) continue;
    if (Math.abs(x - riverX(z)) < 9.5 && z > -50) continue;
    if (Math.hypot(x - POOL.x, z - POOL.z) < 22) continue;
    if (cityMask(x, z) > 0.02) continue;
    if (pathDist(x, z) < 6.5) continue;
    if (Math.hypot(x - 20, z + 58) < 6) continue; // forecourt clear
    if (nearHouse(x, z, 17)) continue;
    if (h < 5 && Math.hypot(x - 4, z - 42) < 26) continue; // keep village core open
    // clumping
    const den = fbm2(x * 0.017 + 5, z * 0.017 + 9, 3);
    const edge = (x < -70 || x > 108 || z > 96 || h > 57) ? 0.62 : 0.54;
    if (den < edge) continue;
    // keep the target vista (village → waterfall → Skyhold) open: no giant trees in mid-view near the pool/corridor
    if (z > -30 && z < 14 && x > -30 && x < 56) continue;
    // cliff rim & stairs kept clear
    if (x > 92 && z < 36 && z > -140) continue;
    const s = 0.75 + rng() * 0.85 + (h > 57 ? 0.15 : 0);
    pines.add(x, h - 0.15, z, s, s * (0.9 + rng() * 0.3), s, rng() * TAU);
    tmpColor.setRGB(0.82 + rng() * 0.3, 0.86 + rng() * 0.26, 0.78 + rng() * 0.24);
    treeColors.push(tmpColor.clone());
    placed++;
  }
  // a few broadleaf trees in the village
  const villageTrees = [[-24, 30], [12, 58], [-2, 12], [30, 48], [52, 42], [36, 66], [-42, 48], [-20, 72], [18, 26 - 6], [66, 40], [-48, 68], [8, 92], [48, 88], [-58, 30], [-4, 104], [64, 12], [-70, 56], [74, 52]];
  for (const [x, z] of villageTrees) {
    const h = terrainHeight(x, z);
    if (Math.abs(x - riverX(z)) < 8) continue;
    const s = 0.85 + rng() * 0.45;
    broads.add(x, h - 0.1, z, s, s, s, rng() * TAU);
    tmpColor.setRGB(0.86 + rng() * 0.25, 0.88 + rng() * 0.2, 0.8);
    treeColors.push(tmpColor.clone());
  }
  const pineMesh = pines.build(root);
  const broadMesh = broads.build(root);
  // instance colors (shared across both batches in order)
  if (pineMesh) {
    treeColors.forEach((c, i) => { if (i < pines.items.length) pineMesh.setColorAt(i, c); else broadMesh.setColorAt(i - pines.items.length, c); });
    pineMesh.instanceColor.needsUpdate = true;
    if (broadMesh && broadMesh.instanceColor) broadMesh.instanceColor.needsUpdate = true;
  }

  // bushes & boulders
  const boulderGeo = rockGeo(5, 2, 0.36, [1, 0.8, 0.95]);
  const boulders = new Batch(boulderGeo, M.rock);
  for (let i = 0; i < 260; i++) {
    const x = lerp(-180, 160, rng()), z = lerp(-160, 140, rng());
    const h = terrainHeight(x, z);
    if (h < 0.8 || cityMask(x, z) > 0.05) continue;
    const sl = terrainSlope(x, z);
    if (Math.hypot(x - riverX(z), 0) < 6 && z > -45) continue;
    if (pathDist(x, z) < 3.5) continue;
    if (nearHouse(x, z, 10)) continue;
    if (sl < 0.25 && h < 55 && h > 2) {
      const s = 0.5 + rng() * 0.9;
      bushes.add(x, h + s * 0.25, z, s * 1.3, s * 0.8, s * 1.2, rng() * TAU);
    } else if (sl > 0.2 || Math.abs(cliffLine(x) - z) < 26) {
      const s = 0.7 + rng() * 2.2 + (sl > 0.5 ? 1.8 : 0);
      boulders.add(x, h + s * 0.15, z, s * (0.8 + rng() * 0.6), s * (0.6 + rng() * 0.7), s * (0.8 + rng() * 0.5), rng() * TAU, rng() * 0.6, rng() * 0.6);
    }
  }
  // cliff-base & cliff-face outcrops for extra silhouette (kept clear of the waterfall)
  for (let i = 0; i < 70; i++) {
    const x = lerp(-90, 150, rng());
    if (Math.abs(x - FALL_X) < 15) continue;
    const cz = cliffLine(x) + 1.5 + rng() * 6;
    const yb = terrainHeight(x, cz);
    const s = 1.6 + rng() * 3.2;
    boulders.add(x, yb + s * 0.2, cz, s * 1.5, s * (1.0 + rng()), s * 1.2, rng() * TAU, rng() * 0.5, rng() * 0.5);
  }
  // plateau rim rocks (also a natural parapet along parts of the cliff edge)
  for (let i = 0; i < 46; i++) {
    const x = lerp(-70, 110, rng());
    if (x > -16 && x < 70) continue; // keep the citadel rim and its forecourt view open
    if (Math.abs(x - FALL_X) < 10) continue;
    const cz = cliffLine(x) - 17 - rng() * 3;
    const yb = terrainHeight(x, cz);
    const s = 0.5 + rng() * 1.1;
    boulders.add(x, yb + s * 0.25, cz, s * 1.4, s * 0.9, s * 1.1, rng() * TAU);
  }
  bushes.build(root);
  boulders.build(root);

  // water-bound boulders near the pool & river
  const poolRocks = new Batch(boulderGeo, M.rock);
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU, r = 9 + rng() * 8;
    const x = POOL.x + Math.cos(a) * r, z = POOL.z + Math.sin(a) * r * 0.8 + 3;
    const s = 0.8 + rng() * 1.6;
    poolRocks.add(x, Math.max(terrainHeight(x, z), WATER_Y - 0.4) + s * 0.2, z, s * 1.3, s * 0.8, s, rng() * TAU);
  }
  for (let i = 0; i < 40; i++) {
    const z = lerp(-10, 140, rng());
    const side = rng() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (5.2 + rng() * 3.5);
    const s = 0.35 + rng() * 0.7;
    poolRocks.add(x, terrainHeight(x, z) + s * 0.2, z, s * 1.4, s * 0.8, s * 1.1, rng() * TAU);
  }
  poolRocks.build(root);

  // ══════════════ GRASS (instanced, wind sway shader) ══════════════
  const grassUniforms = {
    uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(-0.7, 0.4, -0.3) }, uSunColor: { value: new THREE.Color(1, 0.85, 0.65) },
    uAmbient: { value: new THREE.Color(0.4, 0.45, 0.55) }, uNight: { value: 0 }, uFog: { value: new THREE.Color('#e8c79d') }, uFogDensity: { value: 0.0017 },
  };
  const grassMat = new THREE.ShaderMaterial({
    uniforms: grassUniforms,
    vertexShader: /* glsl */`
      varying float vH; varying vec3 vTint; varying vec3 vWorld;
      uniform float uTime;
      void main(){
        vH = uv.y; vTint = instanceColor;
        vec3 p = position;
        vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sway = sin(uTime * 1.9 + ip.x * 0.33 + ip.z * 0.27) * 0.55 + sin(uTime * 3.4 + ip.x * 0.9 + ip.z * 0.6) * 0.22;
        float k = vH * vH;
        p.x += sway * 0.26 * k; p.z += sway * 0.15 * k;
        vec4 wp = instanceMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      varying float vH; varying vec3 vTint; varying vec3 vWorld;
      uniform vec3 uSunDir, uSunColor, uAmbient, uFog; uniform float uNight, uFogDensity;
      void main(){
        vec3 base = vec3(0.055, 0.095, 0.025);
        vec3 tip = vec3(0.27, 0.31, 0.10);
        vec3 col = mix(base, tip, vH) * vTint;
        float lit = 0.5 + 0.5 * max(dot(vec3(0.0, 1.0, 0.0), uSunDir), 0.0);
        col = col * (uAmbient * 0.75 + uSunColor * lit * 0.92 * (1.0 - uNight * 0.62));
        // backlit golden tips (subtle)
        col += vec3(0.14, 0.12, 0.045) * pow(vH, 3.0) * (1.0 - uNight) * 0.35;
        float d = length(cameraPosition - vWorld);
        col = mix(col, uFog, 1.0 - exp(-pow(d * uFogDensity, 2.0)));
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide, fog: false,
  });
  // grass tuft geometry: 5 leaning tapered blades fanned out from each clump
  const bladeGeo = (() => {
    const pos = [], uv = [], idx = [];
    for (let b = 0; b < 5; b++) {
      const a = (b * Math.PI) / 5 + (b % 2) * 0.4, ca = Math.cos(a), sa = Math.sin(a);
      const w = 0.035 + (b % 3) * 0.016, h = 0.42 + (b % 3) * 0.17;
      const ox = Math.cos(b * 2.3) * 0.10, oz = Math.sin(b * 2.3) * 0.10, lean = 0.07 + (b % 2) * 0.1;
      const base = pos.length / 3;
      pos.push(ox - sa * w, 0, oz + ca * w, ox + sa * w, 0, oz - ca * w, ox + Math.cos(b * 1.7) * lean, h, oz + Math.sin(b * 1.7) * lean);
      uv.push(0, 0, 1, 0, 0.5, 1);
      idx.push(base, base + 1, base + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  })();
  const GRASS_N = 12000;
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, GRASS_N);
  grass.frustumCulled = false; grass.receiveShadow = false; grass.castShadow = false;
  const dummy = new THREE.Object3D();
  let gi = 0, gt = 0;
  while (gi < GRASS_N && gt < 170000) {
    gt++;
    const x = lerp(-118, 128, rng()), z = lerp(-36, 128, rng());
    const h = terrainHeight(x, z);
    if (h < 1.15 || h > 8) continue;
    if (Math.hypot(x - riverX(z), 0) < 6.0) continue;
    if (terrainSlope(x, z) > 0.32) continue;
    if (pathDist(x, z) < 2.3) continue;
    if (nearHouse(x, z, 8.5)) continue;
    // keep density higher in the near village fields
    if (Math.hypot(x - 4, z - 46) > 62 && rng() < 0.62) continue;
    const s = 0.8 + rng() * 0.7;
    dummy.position.set(x, h, z);
    dummy.rotation.set(0, rng() * TAU, 0);
    dummy.scale.set(s, s * (0.8 + rng() * 0.4), s);
    dummy.updateMatrix();
    grass.setMatrixAt(gi, dummy.matrix);
    tmpColor.setRGB(0.66 + rng() * 0.32, 0.72 + rng() * 0.26, 0.58 + rng() * 0.24);
    grass.setColorAt(gi, tmpColor);
    gi++;
  }
  grass.count = gi;
  grass.instanceMatrix.needsUpdate = true;
  if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  root.add(grass);

  // wildflowers
  const flowerGeo = new THREE.CircleGeometry(0.11, 5);
  const flowerMats = [M.flowerA, M.flowerB, M.flowerC];
  const flowers = [new Batch(flowerGeo, flowerMats[0]), new Batch(flowerGeo, flowerMats[1]), new Batch(flowerGeo, flowerMats[2])];
  // flowers grow in drifts: pick a drift centre, scatter a small cluster around it
  for (let d = 0; d < 170; d++) {
    const cx = lerp(-105, 120, rng()), cz = lerp(-24, 122, rng()), kind = d % 3, n = 4 + Math.floor(rng() * 6);
    for (let i = 0; i < n; i++) {
      const x = cx + (rng() - 0.5) * 4.2, z = cz + (rng() - 0.5) * 4.2;
      const h = terrainHeight(x, z);
      if (h < 1.2 || h > 7 || Math.hypot(x - riverX(z), 0) < 6) continue;
      if (pathDist(x, z) < 2.4 || nearHouse(x, z, 7.5)) continue;
      flowers[kind].add(x, h + 0.3 + rng() * 0.2, z, 1, 1, 1, rng() * TAU, -Math.PI / 2 + (rng() - 0.5) * 0.5, 0);
    }
  }
  for (const f of flowers) { const m = f.build(root); if (m) m.castShadow = false; }

  // ══════════════ FENCES, HAYSTACKS, CARTS, CRATES, LAMPS, SHEEP ══════════════
  const postGeo = B(0.16, 1.15, 0.16), postMat = M.woodDark;
  const railGeo = B(1, 0.09, 0.07);
  const postsB = new Batch(postGeo, postMat), railsB = new Batch(railGeo, M.wood);
  function fenceLine(x1, z1, x2, z2, step = 2.1, doubleRail = true) {
    const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / step));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = lerp(x1, x2, t), z = lerp(z1, z2, t), y = terrainHeight(x, z);
      postsB.add(x, y + 0.55, z, 1, 1, 1, Math.atan2(x2 - x1, z2 - z1));
      if (prev) {
        for (const hh of doubleRail ? [0.42, 0.86] : [0.78]) {
          const mx = (prev.x + x) / 2, mz = (prev.z + z) / 2, my = (prev.y + y) / 2 + hh;
          const dl = Math.hypot(x - prev.x, z - prev.z, y - prev.y);
          railsB.add(mx, my, mz, dl, 1, 1, Math.atan2(-(z - prev.z), x - prev.x), 0, Math.atan2(y - prev.y, Math.hypot(x - prev.x, z - prev.z)));
        }
      }
      prev = { x, y, z };
    }
  }
  // fences along village path & fields
  fenceLine(-4, 52, -12, 34);
  fenceLine(4, 50, 8, 33, 2.1);
  fenceLine(30, 32, 42, 24, 2.2);
  fenceLine(46, 26, 60, 14, 2.2);
  fenceLine(-26, 50, -18, 66, 2.2);
  fenceLine(8, 62, 20, 74, 2.2);
  fenceLine(-44, 36, -30, 34, 2.2);
  fenceLine(34, 54, 48, 56, 2.2);
  fenceLine(52, 32, 54, 48, 2.2);
  // garden plots (rows of crops)
  const cropMat = new THREE.MeshStandardMaterial({ color: 0x5f8a34, roughness: 1 });
  const cropB = new Batch(C(0.14, 0.2, 0.55, 5), cropMat);
  const gardens = [[-22, 26, 8, 5, 0.15], [16, 36, 7, 4.5, -0.1], [46, 52, 7, 5, 0.3], [-36, 42, 6.5, 5, 0.1]];
  for (const [gx, gz, gw, gd, gr] of gardens) {
    const f = mesh(B(gw, 0.25, gd), new THREE.MeshStandardMaterial({ color: 0x4e3a26, roughness: 1 }), gx, terrainHeight(gx, gz) + 0.08, gz, 0, gr, 0);
    root.add(f);
    const c = Math.cos(gr), s = Math.sin(gr);
    for (let r = -2; r <= 2; r++) for (let k = -3; k <= 3; k++) {
      const lx = k * (gw / 8), lz = r * (gd / 5.6);
      const x = gx + lx * c + lz * s, z = gz - lx * s + lz * c;
      cropB.add(x, terrainHeight(x, z) + 0.42, z, 1, 1 + (k + r & 1) * 0.2, 1, rng() * TAU);
    }
  }
  // fence around 2 gardens
  fenceLine(-27, 22.5, -16, 21, 2.0); fenceLine(-27, 22.5, -29.5, 28.5, 2.0); fenceLine(-29.5, 28.5, -18.5, 30, 2.0);
  fenceLine(11, 35, 21, 35.5, 2.0); fenceLine(11, 35, 12, 39.5, 2.0);

  // haystacks, crates, barrels, carts
  const hayPos = [[-26, 20], [14, 12], [58, 48], [-42, 58], [66, 58], [26, 16], [-6, 92], [38, 78]];
  for (const [hx, hz] of hayPos) {
    const hy = terrainHeight(hx, hz);
    const s = 0.85 + rng() * 0.5;
    root.add(mesh(C(0.55, 1.5 * s, 1.9 * s, 12), M.straw, hx, hy + 0.95 * s, hz));
    root.add(mesh(Cone(1.45 * s, 1.0 * s, 12), M.straw, hx, hy + 2.35 * s, hz));
    addCircle(hx, hz, 1.4 * s);
  }
  for (const [cx, cz, ry] of [[-30, 33, 0.4], [-3, 22, -0.3], [36, 49, 1.2], [55, 30, 0.2], [-24, 66, 2.0], [24, 70, 0.9]]) {
    const gy = terrainHeight(cx, cz);
    root.add(mesh(B(0.85, 0.85, 0.85), M.wood, cx, gy + 0.42, cz, 0, ry, 0));
    if (rng() < 0.6) root.add(mesh(B(0.65, 0.65, 0.65), M.wood, cx + 0.4, gy + 1.15, cz + 0.25, 0, ry + 0.5, 0));
    root.add(mesh(C(0.38, 0.42, 0.95, 10), M.woodDark, cx + 0.9, gy + 0.48, cz - 0.5));
  }
  // carts
  for (const [cx, cz, ry] of [[-32, 28, 0.5], [10, 36, 2.6], [52, 56, 1.2]]) {
    const gy = terrainHeight(cx, cz);
    const c = new THREE.Group();
    c.add(mesh(B(2.4, 0.22, 1.3), M.wood, 0, 0.85, 0));
    c.add(mesh(B(0.2, 0.55, 1.3), M.wood, -1.2, 1.1, 0)); c.add(mesh(B(0.2, 0.55, 1.3), M.wood, 1.2, 1.1, 0));
    c.add(mesh(B(0.16, 0.16, 1.6), M.woodDark, 1.7, 0.72, 0.35, 0.25, 0, 0)); c.add(mesh(B(0.16, 0.16, 1.6), M.woodDark, 1.7, 0.72, -0.35, -0.25, 0, 0));
    for (const sz of [-1, 1]) {
      const wl = mesh(C(0.56, 0.56, 0.14, 14), M.woodDark, 0, 0.58, sz * 0.78, Math.PI / 2, 0, 0); c.add(wl);
      c.add(mesh(C(0.12, 0.12, 0.2, 8), M.wood, 0, 0.58, sz * 0.84, Math.PI / 2, 0, 0));
    }
    c.position.set(cx, gy, cz); c.rotation.y = ry; root.add(c);
  }
  postsB.build(root); railsB.build(root); cropB.build(root);

  // lamp posts (warm lights at night)
  const lampPositions = [[-6, 34], [-19, 31], [9, 30.5], [29, 33], [38, 21], [48, 45], [60, 27], [72, 6], [74, -114], [50, -88], [30, -79], [-2, -57.5], [38, -57.5], [30, -52], [96, -128], [116, -80]];
  const lampLights = [];
  const lampBatch = new Batch(C(0.1, 0.13, 3.6, 6), M.pole);
  const lanternBoxGeo = B(0.34, 0.46, 0.34);
  const lanternBoxBatch = new Batch(lanternBoxGeo, M.lanternGlow);
  lampPositions.forEach(([lx, lz], i) => {
    const ly = terrainHeight(lx, lz);
    lampBatch.add(lx, ly + 1.8, lz);
    lanternBoxBatch.add(lx, ly + 3.95, lz);
    lampBatch.add(lx, ly + 4.25, lz, 0.4, 0.12, 0.4); // cap
    // real lights only for the village lamps + three key city lamps (keeps the per-pixel light loop small on software GL)
    if ([0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 12].includes(i)) {
      const pl = new THREE.PointLight(0xffb45e, 30, 30, 2);
      pl.position.set(lx, ly + 3.9, lz);
      root.add(pl);
      lampLights.push(pl);
    }
  });
  lampBatch.build(root);
  const lanternMesh = lanternBoxBatch.build(root);
  if (lanternMesh) lanternMesh.castShadow = false;

  // sheep
  const sheep = [];
  const sheepSpots = [[-22, 34], [-26, 37], [-20, 38.5], [-34, 52], [-38, 55], [-31, 56], [58, 74], [62, 76], [-8, 66], [-4, 69]];
  for (const [sx, sz] of sheepSpots) {
    const g = new THREE.Group();
    const body = mesh(new THREE.IcosahedronGeometry(0.62, 1), M.sheep, 0, 0.72, 0); body.scale.set(1.15, 0.85, 0.8); g.add(body);
    g.add(mesh(B(0.32, 0.34, 0.36), M.sheepDark, 0, 0.9, 0.62));
    for (const [lx, lz] of [[-0.28, 0.25], [0.28, 0.25], [-0.28, -0.25], [0.28, -0.25]]) g.add(mesh(B(0.1, 0.5, 0.1), M.sheepDark, lx, 0.25, lz));
    g.position.set(sx, terrainHeight(sx, sz), sz);
    g.rotation.y = rng() * TAU;
    root.add(g);
    sheep.push({ g, x: sx, z: sz, yaw: g.rotation.y, t: rng() * 10, hx: sx, hz: sz });
  }

  // chimney smoke puffs
  const smokeTex = makeSoftDisc('rgba(255,245,230,1)', 'rgba(255,245,230,0)', 64);
  const smoke = [];
  for (const h of houses) {
    for (let k = 0; k < 4; k++) {
      const sm = new THREE.SpriteMaterial({ map: smokeTex, color: 0xf2e6d4, transparent: true, opacity: 0.22, depthWrite: false });
      const sp = new THREE.Sprite(sm); sp.renderOrder = 7;
      root.add(sp);
      smoke.push({ sp, sm, x: h.x, z: h.z, ry: h.ry, life: k * 1.6 + rng() * 0.8, max: 6.5 + rng() * 1.5, off: [h.w * 0.26, h.roofH + 5.6, -h.d * 0.16] });
    }
  }

  // ── braziers: iron fire bowls with warm point lights + flickering flame glow (cozy night anchors) ──
  const glowTex = makeSoftDisc('rgba(255,220,160,1)', 'rgba(255,150,60,0)', 128);
  const braziers = [];
  const brazierPos = [[-16.8, 44.6], [7.6, 43.2], [35.6, -52.6], [13.2, -62.6], [26.8, -62.6], [-9.0, -63.0], [49.0, -63.0]];
  for (const [bi, [bx, bz]] of brazierPos.entries()) {
    const by = terrainHeight(bx, bz);
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.16, 0.3, 1.15, 10), M.iron, 0, 0.57, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.62, 0.36, 0.42, 12), M.iron, 0, 1.28, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.08, 12), M.iron, 0, 1.5, 0));
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff7a26, fog: true }));
    coals.scale.set(1, 0.4, 1); coals.position.y = 1.5; g.add(coals);
    const fmat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffa040, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    const flame = new THREE.Sprite(fmat); flame.position.y = 1.95; flame.scale.set(2.2, 2.6, 1); flame.renderOrder = 7; g.add(flame);
    let pl = null;
    if (bi < 5) { pl = new THREE.PointLight(0xff9a4a, 0, 26, 2); pl.position.set(0, 2.0, 0); g.add(pl); }
    g.position.set(bx, by, bz);
    root.add(g);
    braziers.push({ g, pl, flame, fmat, coals: coals.material, phase: rng() * 10 });
  }

  // ── fireflies drifting over the village meadows at night ──
  const fireflyCount = 110;
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffSeed = [];
  for (let i = 0; i < fireflyCount; i++) {
    ffSeed.push({ x: lerp(-60, 80, rng()), z: lerp(-25, 95, rng()), h: 1.2 + rng() * 3.2, p: rng() * TAU, r: 1.2 + rng() * 2.4, sp: 0.3 + rng() * 0.5 });
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const ffMat = new THREE.PointsMaterial({ map: glowTex, color: 0xffe7a0, size: 0.55, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false; fireflies.renderOrder = 7; root.add(fireflies);

  // ══════════════ AMBIENT SKY GLIDER (circling the waterfall like the concept) ══════════════
  const skyGlider = buildGliderMesh(T.wing, { scale: 0.72 });
  {
    const pilot = new THREE.Group();
    const pm = new THREE.MeshStandardMaterial({ color: 0x7a4a2c, roughness: 0.9 });
    pilot.add(mesh(B(0.34, 0.5, 0.26), pm, 0, -0.5, 0.1));
    pilot.add(mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3a2c22 }), 0, -0.05, 0.08));
    for (const sx of [-1, 1]) {
      const arm = mesh(C(0.05, 0.05, 1.25, 5), pm, sx * 0.42, -0.35, 0.12, 0, 0, sx * 0.5);
      pilot.add(arm);
    }
    pilot.position.set(0, -0.25, 0.15);
    skyGlider.add(pilot);
    root.add(skyGlider);
  }

  // ══════════════ UPDATE ══════════════
  const tmpV = new THREE.Vector3();
  return {
    root, colliders, M, T, grassUniforms, grass, windows: M.window, lanternGlow: M.lanternGlow,
    lampLights, lanternBoxBase: 0xffc77a, braziers, fireflies,
    windmill: wm, skyGlider, sheep, smoke, flags: flagUniform, windowMeshCount: 0,
    update(dt, sky, camera) {
      const c = sky.cur;
      flagUniform.uTime.value += dt;
      // emissive window & lantern glow driven by time of day
      const wk = c.window;
      M.window.color.setRGB(wk * 1.05, wk * 0.92, wk * 0.78);
      M.lanternGlow.color.setRGB(1.0 * c.lantern, 0.70 * c.lantern, 0.36 * c.lantern);
      for (const pl of lampLights) pl.intensity = 34 * c.lantern;
      // braziers: flicker + warm light that wakes as the sun goes down
      const brazK = Math.max(0, c.lantern - 0.9) * 30;
      for (const b of braziers) {
        const fl = 0.82 + 0.18 * Math.sin(sky.time * 9.0 + b.phase) * Math.sin(sky.time * 5.3 + b.phase * 1.7);
        if (b.pl) b.pl.intensity = brazK * fl;
        b.fmat.opacity = (0.35 + 0.6 * fl) * (0.55 + 0.45 * c.night);
        b.flame.scale.set(1.9 + 0.4 * fl, 2.2 + 0.6 * fl, 1);
        b.coals.color.setRGB(0.7 + 0.3 * fl, 0.28 + 0.18 * fl, 0.08);
      }
      // fireflies: visible only at night
      if (c.night > 0.05) {
        ffMat.opacity = Math.min(1, c.night) * 0.85;
        const ft = sky.time;
        for (let i = 0; i < fireflyCount; i++) {
          const f = ffSeed[i];
          const fx = f.x + Math.sin(ft * f.sp + f.p) * f.r, fz = f.z + Math.cos(ft * f.sp * 0.8 + f.p * 1.3) * f.r;
          const fy = terrainHeight(fx, fz) + f.h + Math.sin(ft * 0.9 + f.p * 2.1) * 0.5;
          ffPos[i * 3] = fx; ffPos[i * 3 + 1] = fy; ffPos[i * 3 + 2] = fz;
        }
        ffGeo.attributes.position.needsUpdate = true;
      } else ffMat.opacity = 0;
      // grass uniforms
      const gu = grassUniforms;
      gu.uTime.value += dt;
      gu.uSunDir.value.copy(c.sunDir); gu.uSunColor.value.copy(c.sunColor);
      gu.uAmbient.value.setRGB(0.20 * c.hemiSky.r + 0.25 * c.hemiIntensity, 0.23 * c.hemiSky.g + 0.25 * c.hemiIntensity, 0.26 * c.hemiSky.b + 0.25 * c.hemiIntensity);
      gu.uAmbient.value.multiplyScalar(c.exposure);
      gu.uNight.value = c.night; gu.uFog.value.copy(c.fog); gu.uFogDensity.value = c.fogDensity;
      // windmill
      wm.userData.blades.rotation.z -= dt * 0.5;
      // ambient glider circling above the pool
      const t = sky.time * 0.16;
      const gr = 34, gx = -4 + Math.cos(t) * gr, gz = -22 + Math.sin(t) * gr * 0.75;
      const gy = 46 + Math.sin(t * 2.1) * 3.5;
      skyGlider.position.set(gx, gy, gz);
      skyGlider.rotation.set(0.05, -t + Math.PI, 0);
      skyGlider.rotation.z = 0.32; // bank into the turn
      // sheep
      for (const s of sheep) {
        s.t += dt;
        const moving = Math.sin(s.t * 0.13) > 0.35;
        if (moving) {
          s.yaw += Math.sin(s.t * 0.37) * dt * 0.35;
          const nx = s.hx + Math.cos(s.t * 0.13) * 3.2, nz = s.hz + Math.sin(s.t * 0.13 * 1.3) * 2.6;
          s.g.position.set(nx, terrainHeight(nx, nz), nz);
          s.g.rotation.y = Math.atan2(Math.cos(s.t * 0.13) * 3.2 * -Math.sin(s.t * 0.13), Math.cos(s.t * 0.13 * 1.3) * 2.6 * 1.3);
        }
        s.g.position.y = terrainHeight(s.g.position.x, s.g.position.z) + Math.abs(Math.sin(s.t * 2.2)) * 0.04;
      }
      // chimney smoke
      for (const s of smoke) {
        s.life += dt;
        if (s.life > s.max) s.life = 0;
        const k = s.life / s.max;
        const c2 = Math.cos(s.ry), s2 = Math.sin(s.ry);
        const ox = s.off[0], oz = s.off[2];
        const wx = s.x + ox * c2 + oz * s2, wz = s.z - ox * s2 + oz * c2;
        const wy = terrainHeight(s.x, s.z) + s.off[1];
        s.sp.position.set(wx + k * 2.2 + Math.sin(k * 6 + s.x) * 0.3, wy + k * 6.5, wz + k * 0.8);
        const sc = 0.9 + k * 3.4;
        s.sp.scale.set(sc, sc, 1);
        s.sm.opacity = Math.sin(Math.PI * Math.min(1, k * 1.05)) * 0.26 * (1 - c.night * 0.5);
      }
    },
  };
}
