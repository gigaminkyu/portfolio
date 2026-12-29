// Skyfall Vale — procedural world: village, Skyhold citadel, bridge, windmill, forest, grass, props
import * as THREE from 'three';
import {
  clamp, lerp, smoothstep, valueNoise2, fbm2, hash2, mulberry32, TAU, jitter,
} from './util.js';
import {
  terrainHeight, terrainNormal, terrainSlope, cliffLine, riverX, cityMask, nearestPath, STAIR,
  WATER_Y, PLATEAU_Y, POOL, FALL_X, BRIDGE_X, BRIDGE_Z,
} from './terrain.js';
import {
  makePlaster, makeWood, makeRoof, makeCobble, makeStone, makeMarble, makeWingCanvas,
  makeFlag, makeWindowGlow, makeStraw, makeSoftDisc,
} from './textures.js';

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
  const { w = 10, d = 7.5, wallH = 4.2, roofH = 3.2, chimney = true, stoneBase = true, doorSide = 0 } = opts;
  const g = new THREE.Group();
  const baseH = 1.1;
  // stone plinth
  g.add(mesh(B(w + 0.5, baseH, d + 0.5), M.stoneWall, 0, baseH / 2, 0));
  // walls (plaster)
  const wall = mesh(B(w, wallH, d), M.plaster, 0, baseH + wallH / 2, 0);
  g.add(wall);
  // timber frame — corner posts, top plate, mid rail, diagonals
  const t = 0.24;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(mesh(B(t, wallH, t), M.woodDark, sx * (w / 2 - 0.02), baseH + wallH / 2, sz * (d / 2 - 0.02)));
  }
  for (const sz of [-1, 1]) {
    g.add(mesh(B(w + 0.12, t, t * 0.9), M.woodDark, 0, baseH + wallH - t / 2, sz * (d / 2 + 0.02)));
    g.add(mesh(B(w + 0.12, t, t * 0.9), M.woodDark, 0, baseH + 0.1, sz * (d / 2 + 0.02)));
    // mid rail & braces
    g.add(mesh(B(w, t * 0.7, 0.12), M.woodDark, 0, baseH + wallH * 0.52, sz * (d / 2 + 0.03)));
    for (let i = 0; i < 4; i++) {
      const bx = -w / 2 + (i + 0.5) * (w / 4);
      g.add(mesh(B(t * 0.8, wallH * 0.95, 0.12), M.woodDark, bx, baseH + wallH / 2, sz * (d / 2 + 0.03), 0, 0, i % 2 ? 0.0 : 0.0));
    }
    for (const sx of [-1, 1]) {
      const a = 0.62 * sx;
      g.add(mesh(B(t * 0.75, wallH * 0.75, 0.12), M.woodDark, sx * (w / 2 - w * 0.12), baseH + wallH * 0.42, sz * (d / 2 + 0.045), 0, 0, a * sz));
    }
  }
  for (const sx of [-1, 1]) {
    g.add(mesh(B(t * 0.9, t, d), M.woodDark, sx * (w / 2 + 0.02), baseH + wallH - t / 2, 0));
    g.add(mesh(B(0.12, t * 0.7, d), M.woodDark, sx * (w / 2 + 0.05), baseH + wallH * 0.52, 0));
    // side braces
    g.add(mesh(B(0.12, wallH * 0.75, t * 0.75), M.woodDark, sx * (w / 2 + 0.06), baseH + wallH * 0.42, -d * 0.22, 0.62, 0, 0));
    g.add(mesh(B(0.12, wallH * 0.75, t * 0.75), M.woodDark, sx * (w / 2 + 0.06), baseH + wallH * 0.42, d * 0.22, -0.62, 0, 0));
  }

  // gable ends (triangular prisms)
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0); shape.lineTo(d / 2, 0); shape.lineTo(0, roofH); shape.closePath();
  const gGeo = new THREE.ExtrudeGeometry(shape, { depth: w - 0.1, bevelEnabled: false });
  gGeo.rotateY(Math.PI / 2); gGeo.translate(-(w - 0.1) / 2, baseH + wallH, 0);
  g.add(mesh(gGeo, M.plaster, 0, 0, 0));
  // gable timber
  for (const sx of [-1, 1]) {
    g.add(mesh(B(0.14, roofH * 0.96, 0.2), M.woodDark, sx * (w / 2 - 0.05), baseH + wallH + roofH * 0.48, 0));
  }

  // roof slabs
  const ang = Math.atan2(roofH, d / 2);
  const slopeLen = Math.hypot(d / 2, roofH) + 0.55;
  const roofMat = opts.roofMat || M.roof;
  for (const sz of [-1, 1]) {
    const slab = mesh(B(w + 1.3, 0.26, slopeLen), roofMat, 0, baseH + wallH + roofH / 2 + 0.06, sz * (d / 4 + 0.1), sz * ang, 0, 0);
    g.add(slab);
  }
  g.add(mesh(B(w + 1.4, 0.22, 0.3), M.woodDark, 0, baseH + wallH + roofH + 0.12, 0));

  // chimney
  if (chimney) {
    const ch = mesh(B(0.95, 2.7, 0.95), M.stoneWall, w * 0.26, baseH + wallH + roofH * 0.55 + 0.9, -d * 0.16);
    g.add(ch);
    g.add(mesh(B(1.2, 0.22, 1.2), M.stoneTrim, w * 0.26, baseH + wallH + roofH * 0.55 + 2.3, -d * 0.16));
  }

  // windows (front +z face, sides)
  const addWin = (x, y, z, ww, wh, ry) => {
    const fr = mesh(B(ww + 0.26, wh + 0.26, 0.1), M.woodDark, x, y, z, 0, ry, 0, false);
    g.add(fr);
    const gl = mesh(new THREE.PlaneGeometry(ww, wh), M.window, x, y, z, 0, ry, 0, false, false);
    const off = 0.065;
    gl.position.x += Math.sin(ry) * off; gl.position.z += Math.cos(ry) * off;
    g.add(gl);
  };
  const wy = baseH + wallH * 0.58;
  addWin(-w * 0.28, wy, d / 2 + 0.075, 1.15, 1.35, 0);
  addWin(w * 0.28, wy, d / 2 + 0.075, 1.15, 1.35, 0);
  addWin(w / 2 + 0.075, wy, d * 0.18, 1.0, 1.25, Math.PI / 2);
  addWin(-w / 2 - 0.075, wy, -d * 0.12, 1.0, 1.25, -Math.PI / 2);
  addWin(0, baseH + wallH + roofH * 0.36, d / 2 * 0.32 + 0.02, 0.8, 0.9, 0); // gable? skip if looks odd

  // door (front centre) with porch
  const door = mesh(B(1.15, 2.05, 0.14), M.door, doorSide * 0.0, baseH + 1.02, d / 2 + 0.08);
  g.add(door);
  g.add(mesh(B(1.55, 0.16, 0.95), M.woodDark, 0, baseH + 2.28, d / 2 + 0.45));
  g.add(mesh(B(0.14, 2.2, 0.14), M.woodDark, -0.66, baseH + 1.1, d / 2 + 0.82));
  g.add(mesh(B(0.14, 2.2, 0.14), M.woodDark, 0.66, baseH + 1.1, d / 2 + 0.82));
  g.add(mesh(B(1.7, 0.22, 0.8), M.stoneTrim, 0, baseH / 2, d / 2 + 0.6));
  // warm lamp beside door (emissive)
  g.add(mesh(new THREE.SphereGeometry(0.13, 8, 6), M.lanternGlow, 0.98, baseH + 2.0, d / 2 + 0.22, 0, 0, 0, false, false));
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
  const trunk = new THREE.CylinderGeometry(0.2, 0.34, 2.6, 6); trunk.translate(0, 1.3, 0);
  const c1 = new THREE.ConeGeometry(2.5, 3.4, 7); c1.translate(0, 3.4, 0);
  const c2 = new THREE.ConeGeometry(2.0, 3.1, 7); c2.translate(0, 5.5, 0);
  const c3 = new THREE.ConeGeometry(1.45, 2.9, 7); c3.translate(0, 7.5, 0);
  const c4 = new THREE.ConeGeometry(0.85, 2.3, 7); c4.translate(0, 9.3, 0);
  return mergeColored([
    { geo: trunk, color: [0.22, 0.15, 0.09] },
    { geo: c1, color: [0.085, 0.17, 0.095] }, { geo: c2, color: [0.10, 0.19, 0.10] },
    { geo: c3, color: [0.12, 0.22, 0.11] }, { geo: c4, color: [0.15, 0.26, 0.13] },
  ]);
}
function makeBroadleafGeo() {
  const trunk = new THREE.CylinderGeometry(0.24, 0.42, 3.4, 6); trunk.translate(0, 1.7, 0);
  const b1 = new THREE.IcosahedronGeometry(2.1, 1); b1.scale(1.15, 0.9, 1.05); b1.translate(0, 5.0, 0);
  const b2 = new THREE.IcosahedronGeometry(1.5, 1); b2.translate(1.4, 4.3, 0.5);
  const b3 = new THREE.IcosahedronGeometry(1.4, 1); b3.translate(-1.3, 4.5, -0.4);
  return mergeColored([
    { geo: trunk, color: [0.22, 0.16, 0.09] },
    { geo: b1, color: [0.20, 0.32, 0.11] }, { geo: b2, color: [0.24, 0.36, 0.12] }, { geo: b3, color: [0.17, 0.28, 0.10] },
  ]);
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
export function buildWorld(scene) {
  const root = new THREE.Group(); root.name = 'world';
  scene.add(root);
  const colliders = []; // {type:'box',minX,maxX,minZ,maxZ} | {type:'circle',x,z,r}
  const addBox = (cx, cz, hw, hd, rot = 0) => {
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const ex = hw * c + hd * s, ez = hw * s + hd * c;
    colliders.push({ type: 'box', minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez });
  };
  const addCircle = (x, z, r) => colliders.push({ type: 'circle', x, z, r });

  // ── shared textures & materials ──
  const T = {
    plaster: makePlaster(), wood: makeWood([118, 82, 50]), woodDark: makeWood([74, 50, 30]),
    roof: makeRoof(), cobble: makeCobble(), stone: makeStone(140, 1.0), marble: makeMarble(),
    window: makeWindowGlow(), straw: makeStraw(), wing: makeWingCanvas(),
  };
  const flagUniform = { uTime: { value: 0 } };
  const M = {
    plaster: new THREE.MeshStandardMaterial({ map: T.plaster, roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.9 }),
    woodDark: new THREE.MeshStandardMaterial({ map: T.woodDark, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ map: T.roof, roughness: 0.82 }),
    door: new THREE.MeshStandardMaterial({ map: T.woodDark, color: 0xb08a66, roughness: 0.85 }),
    stoneWall: new THREE.MeshStandardMaterial({ map: tile(T.stone, 2.5, 1.4), color: 0xb7ad9a, roughness: 0.96 }),
    stoneTrim: new THREE.MeshStandardMaterial({ map: tile(T.stone, 1, 1), color: 0x9d9484, roughness: 0.95 }),
    rock: new THREE.MeshStandardMaterial({ map: tile(T.stone, 2, 2), color: 0x9a9184, roughness: 1, flatShading: true }),
    cobble: new THREE.MeshStandardMaterial({ map: tile(T.cobble, 1, 1), color: 0xb5ad9b, roughness: 0.95 }),
    marble: new THREE.MeshStandardMaterial({ map: tile(T.marble, 2, 2), color: 0xc9c4b7, roughness: 0.78 }),
    marbleWall: new THREE.MeshStandardMaterial({ map: tile(T.marble, 4, 2), color: 0xa39d8f, roughness: 0.86 }),
    marbleTrim: new THREE.MeshStandardMaterial({ color: 0x928d80, roughness: 0.84 }),
    roofBlue: new THREE.MeshStandardMaterial({ color: 0x4d638c, roughness: 0.62, metalness: 0.08 }),
    roofTeal: new THREE.MeshStandardMaterial({ color: 0x3e6472, roughness: 0.62, metalness: 0.08 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a94b, metalness: 0.65, roughness: 0.35, emissive: 0x553300, emissiveIntensity: 0.35 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x33343b, roughness: 0.55, metalness: 0.55 }),
    window: new THREE.MeshBasicMaterial({ map: T.window, color: 0xffffff, fog: true }),
    lanternGlow: new THREE.MeshBasicMaterial({ color: 0xffc77a, fog: true }),
    straw: new THREE.MeshStandardMaterial({ map: T.straw, color: 0xd8c092, roughness: 1 }),
    sheep: new THREE.MeshStandardMaterial({ color: 0xece6d8, roughness: 1, flatShading: true }),
    sheepDark: new THREE.MeshStandardMaterial({ color: 0x3a322c, roughness: 1 }),
    flowerA: new THREE.MeshStandardMaterial({ color: 0xe9dfc4, roughness: 1 }), flowerB: new THREE.MeshStandardMaterial({ color: 0xe8b84a, roughness: 1 }), flowerC: new THREE.MeshStandardMaterial({ color: 0xd98fa8, roughness: 1 }),
    pole: new THREE.MeshStandardMaterial({ color: 0x3a2b1c, roughness: 0.85 }),
  };
  const flags = { pole: M.pole, uniforms: flagUniform };
  const flagTextures = [makeFlag('#2f5fc4', '#eef2fa'), makeFlag('#27509e', '#f4ead2'), makeFlag('#3b6fd6', '#ffffff')];

  // ══════════════ VILLAGE ══════════════
  const houses = [
    { x: -38, z: 24, ry: 0.35, w: 12, d: 8.2, wallH: 4.4, roofH: 3.4 },
    { x: -10, z: 17, ry: -0.25, w: 10, d: 7.4, wallH: 4.0, roofH: 3.1 },
    { x: 43, z: 43, ry: 2.85, w: 11, d: 7.8, wallH: 4.2, roofH: 3.2 },
    { x: -30, z: 60, ry: 0.75, w: 10, d: 7.2, wallH: 4.0, roofH: 3.0 },
    { x: 60, z: 66, ry: -2.4, w: 9.5, d: 7.2, wallH: 3.9, roofH: 3.0 },
    { x: 6, z: 78, ry: 0.15, w: 10, d: 7.4, wallH: 4.0, roofH: 3.1 },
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
    wm.add(mesh(C(2.5, 3.9, 11.5, 12), M.stoneWall, 0, 5.75, 0));
    wm.add(mesh(C(3.1, 3.1, 0.5, 12), M.woodDark, 0, 8.2, 0)); // gallery ring
    wm.add(mesh(Cone(3.1, 3.6, 12), M.roof, 0, 13.2, 0));
    wm.add(mesh(B(1.2, 2.2, 0.3), M.door, 0, 1.3, 3.5));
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
    w.add(mesh(C(1.7, 1.85, 1.1, 14), M.stoneWall, 0, 0.55, 0));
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
      root.add(mesh(B(len + 0.1, 0.42, deckHalfW * 2), M.cobble, xc, (y0 + y1) / 2 - 0.21, bz, 0, 0, ang));
    }
    // arch ring (two rings front/back) + spandrel fill
    for (const dz of [-deckHalfW + 0.25, deckHalfW - 0.25]) {
      const arch = mesh(new THREE.TorusGeometry(3.0, 0.52, 8, 22, Math.PI), M.stoneTrim, bx, 0.45, bz + dz);
      root.add(arch);
    }
    root.add(mesh(B(13.5, 1.1, deckHalfW * 2 - 0.9), M.stoneWall, bx, 0.25, bz)); // pier base
    // parapets
    for (const side of [-1, 1]) {
      for (let i = 0; i < segs; i++) {
        const x0 = bx - halfL - 0.4 + (i / segs) * (halfL * 2 + 0.8), x1 = bx - halfL - 0.4 + ((i + 1) / segs) * (halfL * 2 + 0.8);
        const xc = (x0 + x1) / 2, y0 = deckY(x0), y1 = deckY(x1);
        const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
        root.add(mesh(B(len + 0.08, 0.78, 0.34), M.stoneWall, xc, (y0 + y1) / 2 + 0.39, bz + side * (deckHalfW - 0.2), 0, 0, ang));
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
  const pathMat = new THREE.MeshStandardMaterial({ map: tile(T.cobble, 1, 1), color: 0xb9b09d, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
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
        uv.push(s * 0.5 + 0.5, dist / 3.2);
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
    const sq = new THREE.Mesh(new THREE.CircleGeometry(7.5, 28), pathMat);
    sq.rotation.x = -Math.PI / 2; sq.position.set(-12, terrainHeight(-12, 40) + 0.07, 40);
    sq.receiveShadow = true; sq.renderOrder = 1; root.add(sq);
  }

  // ── waterfall mid-ledge shelf (gives the two-tier fall a readable break) ──
  {
    const cz18 = cliffLine(FALL_X);
    root.add(mesh(B(17, 1.6, 4.6), M.rock, FALL_X + 0.3, 25.7, cz18 + 6.2, 0.06, 0, 0));
    root.add(mesh(B(15, 0.5, 3.6), new THREE.MeshStandardMaterial({ color: 0x4d6c2f, roughness: 1, flatShading: true }), FALL_X - 0.6, 26.7, cz18 + 7.2, 0.06, 0, 0));
    // rocky shoulders flanking the fall at the cliff top
    for (const sx of [-1, 1]) {
      const rk = mesh(new THREE.DodecahedronGeometry(1.0, 0), M.rock, FALL_X + sx * 8.2, PLATEAU_Y - 0.6, cz18 + 2.8);
      rk.scale.set(2.6, 2.2 + (sx > 0 ? 0.8 : 0), 2.4);
      rk.rotation.set(0.3 * sx, sx * 0.8, 0.2);
      root.add(rk);
      const rk2 = mesh(new THREE.DodecahedronGeometry(1.0, 0), M.rock, FALL_X + sx * 10.5, 27.5, cz18 + 8.2);
      rk2.scale.set(2.2, 1.5, 2.0);
      root.add(rk2);
    }
  }

  // ══════════════ SKYHOLD ══════════════
  const flagsList = [];
  {
    const Y = PLATEAU_Y;
    const crenBatch = new Batch(B(1.1, 0.95, 0.55), M.marbleWall);
    const winList = [];
    const addWinQuad = (x, y, z, w, h, ry = 0, arch = false) => {
      const geo = arch ? new THREE.CircleGeometry(h / 2, 10, 0, Math.PI) : new THREE.PlaneGeometry(w, h);
      const m = mesh(geo, M.window, x, y, z, 0, ry, 0, false, false);
      root.add(m); winList.push(m);
      if (arch) root.add(mesh(B(w, h * 0.5, 0.1), M.marbleTrim, x, y - h * 0.25, z, 0, ry, 0, false));
      return m;
    };
    const addArcadeWin = (x, y, z, w, h, ry) => {
      root.add(mesh(new THREE.PlaneGeometry(w, h), M.window, x, y, z, 0, ry, 0, false, false));
    };

    const wallH = 9.5;
    // helper for curtain wall segment along X or Z with crenellations
    const wallX = (x0, x1, z, h = wallH, thick = 2.2) => {
      const w = x1 - x0, cx = (x0 + x1) / 2;
      root.add(mesh(B(w, h, thick), M.marbleWall, cx, Y + h / 2, z));
      root.add(mesh(B(w + 0.5, 1.1, thick + 0.9), M.marbleTrim, cx, Y + 0.55, z));
      root.add(mesh(B(w + 0.3, 0.55, thick + 0.7), M.marbleTrim, cx, Y + h + 0.2, z));
      for (let x = x0 + 0.7; x < x1 - 0.3; x += 1.9) crenBatch.add(x, Y + h + 0.95, z, 1, 1, 1);
      colliders.push({ type: 'box', minX: x0, maxX: x1, minZ: z - thick / 2 - 0.3, maxZ: z + thick / 2 + 0.3 });
    };
    const wallZ = (z0, z1, x, h = wallH, thick = 2.2) => {
      const d = z1 - z0, cz = (z0 + z1) / 2;
      root.add(mesh(B(thick, h, d), M.marbleWall, x, Y + h / 2, cz));
      root.add(mesh(B(thick + 0.9, 1.1, d + 0.5), M.marbleTrim, x, Y + 0.55, cz));
      root.add(mesh(B(thick + 0.7, 0.55, d + 0.3), M.marbleTrim, x, Y + h + 0.2, cz));
      for (let z = z0 + 0.7; z < z1 - 0.3; z += 1.9) crenBatch.add(x, Y + h + 0.95, z, 1, 1, 1);
      colliders.push({ type: 'box', minX: x - thick / 2 - 0.3, maxX: x + thick / 2 + 0.3, minZ: z0, maxZ: z1 });
    };
    // front wall (z = -60) with gate x∈[15.4,24.6]
    wallX(-22, 15.4, -60);
    wallX(24.6, 68, -60);
    // massive stone bastion underpinning the front wall (Minas-Tirith style plinth down the cliff face)
    {
      const basalMat = new THREE.MeshStandardMaterial({ map: tile(T.stone, 12, 5), color: 0xa39b8d, roughness: 0.96 });
      const basal = mesh(B(94, Y + 2, 7.5), basalMat, 23, Y / 2 - 1, -63.4);
      root.add(basal);
      // stepped buttress ribs
      for (let bx = -16; bx <= 62; bx += 13) {
        root.add(mesh(B(3.2, Y + 1, 3.0), M.marbleTrim, bx, Y / 2 - 0.5, -59.2));
      }
      root.add(mesh(B(96, 1.4, 8.6), M.marbleTrim, 23, Y - 0.6, -62.8));
    }
    // gate lintel + arch
    root.add(mesh(B(9.2, 3.2, 2.6), M.marbleWall, 20, Y + 10.05, -60));
    {
      const arch = new THREE.CylinderGeometry(4.6, 4.6, 2.6, 18, 1, false, 0, Math.PI);
      arch.rotateX(Math.PI / 2); arch.rotateZ(Math.PI / 2);
      root.add(mesh(arch, M.marbleTrim, 20, Y + 8.45, -60));
    }
    // gate towers
    for (const sx of [-1, 1]) {
      const tx = 20 + sx * 5.6;
      root.add(mesh(C(2.9, 3.3, 22, 14), M.marbleWall, tx, Y + 11, -60));
      root.add(mesh(C(3.5, 3.5, 1.0, 14), M.marbleTrim, tx, Y + 22.3, -60));
      root.add(mesh(Cone(3.7, 6.4, 14), M.roofBlue, tx, Y + 25.8, -60));
      root.add(mesh(Cone(0.3, 2.2, 6), M.gold, tx, Y + 29.8, -60));
      addCircle(tx, -60, 3.5);
      // windows up the tower
      addArcadeWin(tx, Y + 16, -56.6, 0.8, 2.2, 0);
      addArcadeWin(tx + sx * 2.6, Y + 13, -60, 0.8, 2.0, sx * Math.PI / 2);
      addArcadeWin(tx - sx * 2.6, Y + 13, -60, 0.8, 2.0, -sx * Math.PI / 2);
      flagsList.push({ x: tx, y: Y + 30.6, z: -60, s: 0.8, tex: 0 });
    }
    // west & east side walls, back wall (east gate at z∈[-103.5,-96.5])
    wallZ(-126, -103.5, 68); wallZ(-96.5, -60, 68);
    root.add(mesh(B(2.6, 3.0, 7.0), M.marbleWall, 68, Y + 10.0, -100));
    wallZ(-126, -60, -22);
    wallX(-22, 68, -126, wallH, 2.6);
    // corner towers
    const cornerT = [[-22, -60, 20], [68, -60, 22], [-22, -126, 24], [68, -126, 25]];
    for (const [cx, cz, h] of cornerT) {
      root.add(mesh(C(3.1, 3.5, h, 14), M.marbleWall, cx, Y + h / 2, cz));
      root.add(mesh(C(3.7, 3.7, 0.9, 14), M.marbleTrim, cx, Y + h + 0.3, cz));
      root.add(mesh(Cone(3.9, 6.8, 14), M.roofTeal, cx, Y + h + 4.2, cz));
      root.add(mesh(Cone(0.28, 2.0, 6), M.gold, cx, Y + h + 8.4, cz));
      addCircle(cx, cz, 3.6);
      flagsList.push({ x: cx, y: Y + h + 9.2, z: cz, s: 0.9, tex: (cx + cz) & 1 });
    }

    // ── the cathedral-keep ──
    const kx = 20, kz = -104;
    root.add(mesh(B(16, 21, 24), M.marbleWall, kx, Y + 10.5, kz));
    root.add(mesh(B(17.2, 1.4, 25.2), M.marbleTrim, kx, Y + 1.5, kz));
    // steep nave roof (ridge along z)
    {
      const rh = 7.5, half = 8.6, ang = Math.atan2(rh, half), len = Math.hypot(half, rh) + 0.4;
      for (const sx of [-1, 1]) root.add(mesh(B(len, 0.35, 25), M.roofBlue, kx + sx * half / 2, Y + 21 + rh / 2, kz, 0, 0, sx * -ang));
    }
    // facade (front, z = -92): rose window + portal
    root.add(mesh(B(16.6, 2.2, 1.2), M.marbleTrim, kx, Y + 20.6, -92.1));
    {
      const rose = mesh(new THREE.CircleGeometry(2.5, 24), M.window, kx, Y + 14.5, -91.85, 0, 0, 0, false, false);
      root.add(rose);
      root.add(mesh(new THREE.TorusGeometry(2.6, 0.32, 8, 24), M.marbleTrim, kx, Y + 14.5, -91.8));
      for (let i = 0; i < 6; i++) root.add(mesh(B(0.16, 5.2, 0.16), M.marbleTrim, kx, Y + 14.5, -91.78, 0, 0, (i * Math.PI) / 6));
      // portal arch
      const ph = new THREE.CylinderGeometry(2.2, 2.2, 1.6, 14, 1, false, 0, Math.PI);
      ph.rotateX(Math.PI / 2); root.add(mesh(ph, M.marbleTrim, kx, Y + 4.4, -91.6));
      root.add(mesh(B(1.8, 4.4, 0.2), M.door, kx, Y + 2.2, -91.9, 0, 0, 0, false));
    }
    // twin facade towers with spires
    for (const sx of [-1, 1]) {
      const tx = kx + sx * 8.4;
      root.add(mesh(B(5.2, 29, 5.2), M.marbleWall, tx, Y + 14.5, -93.5));
      root.add(mesh(B(5.9, 1.0, 5.9), M.marbleTrim, tx, Y + 29.5, -93.5));
      root.add(mesh(Cone(3.9, 9.5, 4), M.roofBlue, tx, Y + 34.4, -93.5, 0, Math.PI / 4));
      root.add(mesh(Cone(0.26, 2.2, 6), M.gold, tx, Y + 40.0, -93.5));
      addArcadeWin(tx, Y + 22, -90.85, 0.9, 3.2, 0);
      addArcadeWin(tx, Y + 13, -90.85, 0.9, 3.0, 0);
      flagsList.push({ x: tx, y: Y + 41.2, z: -93.5, s: 0.85, tex: 1 });
    }
    // central spire (lantern tower)
    root.add(mesh(C(2.9, 3.2, 13, 12), M.marbleWall, kx, Y + 33.5, kz + 2));
    root.add(mesh(Cone(3.4, 13, 12), M.roofBlue, kx, Y + 46.5, kz + 2));
    root.add(mesh(Cone(0.26, 2.4, 6), M.gold, kx, Y + 54.0, kz + 2));
    flagsList.push({ x: kx, y: Y + 55.2, z: kz + 2, s: 1.0, tex: 0 });
    // nave windows (clerestory)
    for (let i = 0; i < 5; i++) {
      const z = kz - 9 + i * 4.4;
      addArcadeWin(kx - 8.06, Y + 12.5, z, 1.0, 4.2, -Math.PI / 2);
      addArcadeWin(kx + 8.06, Y + 12.5, z, 1.0, 4.2, Math.PI / 2);
    }
    // flying buttresses
    for (let i = 0; i < 4; i++) {
      const z = kz - 9 + i * 6.2;
      for (const sx of [-1, 1]) {
        const px = kx + sx * 12.4;
        root.add(mesh(B(1.5, 15, 1.5), M.marbleWall, px, Y + 7.5, z));
        root.add(mesh(Cone(1.3, 3.2, 4), M.marbleTrim, px, Y + 16.6, z, 0, Math.PI / 4));
        const a = new THREE.Vector3(px, Y + 14.6, z), b = new THREE.Vector3(kx + sx * 8.4, Y + 19.0, z);
        const len = a.distanceTo(b);
        const bm = mesh(B(len, 1.1, 1.0), M.marbleTrim, (a.x + b.x) / 2, (a.y + b.y) / 2, z, 0, 0, sx * Math.atan2(b.y - a.y, Math.abs(b.x - a.x)));
        root.add(bm);
      }
    }
    addBox(kx, kz + 1.5, 9.5, 13.5, 0);

    // ── lesser towers / spires across the city (skyline) ──
    const towers = [
      [-16, -80, 2.4, 15, 5.5, 0], [-14, -112, 2.6, 18, 6.4, 1], [4, -88, 2.0, 12, 4.8, 0],
      [38, -88, 2.3, 16, 5.8, 1], [56, -78, 2.4, 14, 5.4, 2], [56, -112, 2.8, 19, 7.0, 0],
      [42, -120, 2.2, 15, 5.6, 2], [2, -120, 2.4, 17, 6.2, 1], [30, -124, 1.9, 14, 5.0, 0],
      [-6, -100, 2.1, 13, 5.0, 2],
    ];
    for (const [tx, tz, r, h, sh, fi] of towers) {
      root.add(mesh(C(r * 0.92, r, h, 12), M.marbleWall, tx, Y + h / 2, tz));
      root.add(mesh(C(r + 0.5, r + 0.5, 0.8, 12), M.marbleTrim, tx, Y + h + 0.2, tz));
      root.add(mesh(Cone(r + 0.55, sh, 12), fi === 1 ? M.roofTeal : M.roofBlue, tx, Y + h + 0.6 + sh / 2, tz));
      root.add(mesh(Cone(0.2, 1.6, 6), M.gold, tx, Y + h + 0.8 + sh + 0.7, tz));
      if (fi !== 2) flagsList.push({ x: tx, y: Y + h + sh + 2.4, z: tz, s: 0.7, tex: fi });
      addCircle(tx, tz, r + 0.6);
      addArcadeWin(tx, Y + h * 0.7, tz + r + 0.05, 0.7, 1.8, 0);
      addArcadeWin(tx + r + 0.05, Y + h * 0.7, tz, 0.7, 1.8, Math.PI / 2);
    }

    // ── white townhouses inside the walls ──
    const town = [
      [-12, -95, 6, 6, 8], [4, -94, 6, 5, 9], [36, -93, 6.5, 5.5, 9], [50, -94, 6, 6, 8],
      [6, -110, 5, 6, 8], [-8, -122, 6, 5, 8], [40, -112, 6, 6, 9], [54, -122, 6, 5, 8], [30, -116, 5, 5, 7],
    ];
    for (const [hx, hz, w, d, h] of town) {
      root.add(mesh(B(w, h, d), M.marbleWall, hx, Y + h / 2, hz));
      const ang = Math.atan2(2.6, d / 2), sl = Math.hypot(d / 2, 2.6) + 0.3;
      for (const sz of [-1, 1]) root.add(mesh(B(w + 0.8, 0.28, sl), M.roofBlue, hx, Y + h + 1.3, hz + sz * d / 4, sz * ang, 0, 0));
      root.add(mesh(new THREE.PlaneGeometry(0.8, 1.6), M.window, hx, Y + h * 0.55, hz + d / 2 + 0.03, 0, 0, 0, false, false));
      root.add(mesh(new THREE.PlaneGeometry(0.8, 1.6), M.window, hx - w * 0.25, Y + h * 0.55, hz + d / 2 + 0.03, 0, 0, 0, false, false));
      addBox(hx, hz, w / 2 + 0.4, d / 2 + 0.4, 0);
    }

    // ── aqueduct flying from the east wall ──
    {
      const ax0 = 68, ax1 = 104, az0 = -88, az1 = -84, topY = Y + 13.5;
      for (let i = 0; i <= 5; i++) {
        const t = i / 5, px = lerp(ax0, ax1, t), pz = lerp(az0, az1, t);
        if (i > 0) root.add(mesh(B(1.7, 13, 2.2), M.marbleWall, px, Y + 6.5, pz));
      }
      const len = Math.hypot(ax1 - ax0, az1 - az0), ry = Math.atan2(-(az1 - az0), ax1 - ax0);
      root.add(mesh(B(len + 2, 1.6, 2.6), M.marbleWall, (ax0 + ax1) / 2, topY, (az0 + az1) / 2, 0, ry, 0));
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.5) / 5, px = lerp(ax0, ax1, t), pz = lerp(az0, az1, t);
        root.add(mesh(new THREE.TorusGeometry(2.6, 0.45, 6, 14, Math.PI), M.marbleTrim, px, topY - 4.2, pz, 0, ry + Math.PI / 2, 0));
      }
    }

    // ── plaza paving (in front of the keep & inside walls) ──
    {
      const pav = new THREE.Mesh(new THREE.PlaneGeometry(90, 66), new THREE.MeshStandardMaterial({ map: tile(T.marble, 22, 16), color: 0x9c9688, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      pav.rotation.x = -Math.PI / 2; pav.position.set(20, Y + 0.06, -93);
      pav.receiveShadow = true; root.add(pav);
      // forecourt apron just outside the gate
      const fc = new THREE.Mesh(new THREE.PlaneGeometry(40, 5.2), new THREE.MeshStandardMaterial({ map: tile(T.marble, 11, 2), color: 0x9c9688, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      fc.rotation.x = -Math.PI / 2; fc.position.set(20, Y + 0.07, -57.3);
      fc.receiveShadow = true; root.add(fc);
    }

    // ── plaza statues / obelisks ──
    for (const sx of [-1, 1]) {
      const px = 20 + sx * 11, pz = -87;
      root.add(mesh(B(2.0, 3.2, 2.0), M.marbleTrim, px, Y + 1.6, pz));
      root.add(mesh(Cone(0.9, 7.5, 4), M.marble, px, Y + 6.8, pz, 0, Math.PI / 4));
      addCircle(px, pz, 1.5);
    }
    const crenMesh = crenBatch.build(root);
    window.__crenCount = crenBatch.items.length;

    // ── launch platform on the cliff edge (windwright's jump) ──
    {
      const lx = 32, lz = -50.5;
      const deckY = Y + 0.55;
      const plankMat = new THREE.MeshStandardMaterial({ map: tile(T.wood, 3, 1), color: 0xc9a97e, roughness: 0.9 });
      root.add(mesh(B(10.5, 0.28, 9.5), plankMat, lx, deckY, lz - 1.2));
      // support beams
      for (const [bx, bz, bh] of [[lx - 5, lz + 2.5, 0.2], [lx + 5, lz + 2.5, 0.2], [lx - 3.5, lz - 5.2, 8.5], [lx + 3.5, lz - 5.2, 8.5]]) {
        root.add(mesh(B(0.5, bh > 1 ? bh : 3, 0.5), M.woodDark, bx, deckY - (bh > 1 ? bh / 2 : 2.3), bz));
      }
      root.add(mesh(B(10.5, 0.4, 0.6), M.woodDark, lx, deckY - 2.2, lz + 2.8));
      // railings (left, right, back opens to the cliff)
      for (const sx of [-1, 1]) {
        root.add(mesh(B(0.3, 1.15, 9.6), M.woodDark, lx + sx * 5.1, deckY + 0.62, lz - 1.2));
        root.add(mesh(B(0.45, 0.18, 9.8), M.wood, lx + sx * 5.1, deckY + 1.24, lz - 1.2));
      }
      // platform height patch via colliders? terrain is flat 62 ± here: deck at 62.55 -> small step, fine
      // a wind pennant pole at the tip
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
  const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const pines = new Batch(pineGeo, foliageMat);
  const broads = new Batch(broadGeo, foliageMat);
  const bushGeo = new THREE.IcosahedronGeometry(1, 1);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x4a6a2c, roughness: 1, flatShading: true });
  const bushes = new Batch(bushGeo, bushMat);
  const treeColors = [];
  const tmpColor = new THREE.Color();

  const nearHouse = (x, z, r) => houses.some(h => Math.hypot(x - h.x, z - h.z) < r) || Math.hypot(x - wmX, z - wmZ) < 10 || Math.hypot(x - wellX, z - wellZ) < 8;
  const pathDist = (x, z) => { const p = nearestPath(x, z); return p ? p.d : 99; };

  let placed = 0, tries = 0;
  while (placed < 520 && tries < 9000) {
    tries++;
    const x = lerp(-205, 165, rng()), z = lerp(-175, 150, rng());
    const h = terrainHeight(x, z);
    if (h < 1.3 || h > 70) continue;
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
    const edge = (x < -70 || x > 108 || z > 96 || h > 57) ? 0.74 : 0.58;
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
  const boulderGeo = new THREE.DodecahedronGeometry(1, 0);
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
  // grass tuft geometry: 3 crossed tapered blades
  const bladeGeo = (() => {
    const pos = [], uv = [], idx = [];
    for (let b = 0; b < 4; b++) {
      const a = (b * Math.PI) / 4, ca = Math.cos(a), sa = Math.sin(a);
      const w = 0.13, h = 0.56, base = pos.length / 3;
      pos.push(-w * ca, 0, -w * sa, w * ca, 0, w * sa, w * 0.45 * ca + 0.09, h, w * 0.45 * sa + 0.09, -w * 0.45 * ca + 0.09, h, -w * 0.45 * sa + 0.09);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  })();
  const GRASS_N = 5200;
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, GRASS_N);
  grass.frustumCulled = false; grass.receiveShadow = false; grass.castShadow = false;
  const dummy = new THREE.Object3D();
  let gi = 0, gt = 0;
  while (gi < GRASS_N && gt < 60000) {
    gt++;
    const x = lerp(-105, 118, rng()), z = lerp(-34, 118, rng());
    const h = terrainHeight(x, z);
    if (h < 1.15 || h > 8) continue;
    if (Math.hypot(x - riverX(z), 0) < 6.0) continue;
    if (terrainSlope(x, z) > 0.32) continue;
    if (pathDist(x, z) < 2.3) continue;
    if (nearHouse(x, z, 8.5)) continue;
    // keep density higher in the near village fields
    if (Math.hypot(x - 4, z - 46) > 62 && rng() < 0.62) continue;
    const s = 0.72 + rng() * 0.62;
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
  const flowerGeo = new THREE.PlaneGeometry(0.16, 0.16);
  const flowerMats = [M.flowerA, M.flowerB, M.flowerC];
  const flowers = [new Batch(flowerGeo, flowerMats[0]), new Batch(flowerGeo, flowerMats[1]), new Batch(flowerGeo, flowerMats[2])];
  for (let i = 0; i < 300; i++) {
    const x = lerp(-80, 90, rng()), z = lerp(-20, 105, rng());
    const h = terrainHeight(x, z);
    if (h < 1.2 || h > 6 || Math.hypot(x - riverX(z), 0) < 6) continue;
    if (pathDist(x, z) < 2.6 || nearHouse(x, z, 8)) continue;
    flowers[i % 3].add(x, h + 0.2 + rng() * 0.14, z, 1, 1, 1, rng() * TAU, -0.9 + rng() * 0.4, 0);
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
    if (i < 10) {
      const pl = new THREE.PointLight(0xffb45e, 30, 26, 2);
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
    lampLights, lanternBoxBase: 0xffc77a,
    windmill: wm, skyGlider, sheep, smoke, flags: flagUniform, windowMeshCount: 0,
    update(dt, sky, camera) {
      const c = sky.cur;
      flagUniform.uTime.value += dt;
      // emissive window & lantern glow driven by time of day
      const wk = c.window;
      M.window.color.setRGB(wk * 1.05, wk * 0.92, wk * 0.78);
      M.lanternGlow.color.setRGB(1.0 * c.lantern, 0.70 * c.lantern, 0.36 * c.lantern);
      for (const pl of lampLights) pl.intensity = 34 * c.lantern;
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
