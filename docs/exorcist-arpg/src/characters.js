// TALISMAN: ASHES OF JOSEON — re-skin the 65-bone CC0 rigs with procedural Joseon exorcist gear
// (gat hat, durumagi robe, four-tiger sageum sword, satgat ghouls with claws, violet wraiths, iron-masked jangseung boss).
// Everything is bound to real bones (Head, spine_*, hand_r/l, upperarm_*) so it swings with the AnimationMixer clips.
import * as THREE from 'three';
import { clone as cloneSkeletalRig } from 'three/addons/utils/SkeletonUtils.js';
import { ASSET } from './assets.js';
import { TAU } from './util.js';
import { makeTalisman, makeGlow } from './textures.js';

function std(color, roughness = 0.85, metalness = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}
function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = false;
  return m;
}
function taperedTube(points, r0, r1, mat, { segs = 14, radial = 8, power = 0.85 } = {}) {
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
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + (j + 1) % radial, c = (i + 1) * radial + j, d = (i + 1) * radial + (j + 1) % radial;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true;
  return m;
}

export function cloneSkeletal(id) {
  const rig = cloneSkeletalRig(ASSET.models[id]);
  rig.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  return rig;
}

export function retintRig(rig, fn) {
  const cache = new Map();
  rig.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const src = o.material;
    if (!cache.has(src)) {
      const m = src.clone();
      fn(m, o);
      cache.set(src, m);
    }
    o.material = cache.get(src);
  });
}

// Attach an object authored in rig-local bind space (facing +Z, feet at y = 0) to a bone, keeping its pose.
export function attachToBone(rig, boneName, obj) {
  rig.updateMatrixWorld(true);
  rig.add(obj);
  obj.updateMatrixWorld(true);
  const bone = rig.getObjectByName(boneName);
  if (!bone) { rig.remove(obj); return null; }
  bone.attach(obj);
  return obj;
}

// Grip frame of hand_r in the bind pose. Blade leaves along -Y, palm normal +Z.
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

// ── vertex-animated cloth (skirts, shrouds). Attached to the character root so it swings in game space. ──
export function makeCloth(geo, mat, { topY = 1.05, botY = 0.14, amp = 0.03 } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false;
  const base = new Float32Array(geo.attributes.position.array);
  const n = geo.attributes.position.count;
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = base[i * 3 + 1];
    w[i] = Math.min(1, Math.max(0, (topY - y) / Math.max(0.001, topY - botY)));
  }
  const update = (t, sway = 0, buzz = 1) => {
    const p = geo.attributes.position.array;
    for (let i = 0; i < n; i++) {
      const k = w[i], x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
      const k2 = k * k;
      p[i * 3] = x + Math.sin(t * 1.9 * buzz + y * 4.1 + x * 2.7) * amp * k2 + sway * k2 * 0.8;
      p[i * 3 + 1] = y + Math.sin(t * 2.3 * buzz + x * 5.0) * amp * 0.5 * k2;
      p[i * 3 + 2] = z - (0.02 + 0.035 * Math.sin(t * 2.6 * buzz + y * 5.2 + x * 3.1)) * k2 - Math.abs(sway) * k2 * 0.8;
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return { mesh: m, update };
}

function bladeShape(L, w, curve = 0.05, notch = 0.0) {
  const hw = w / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-hw, 0.0);
  sh.lineTo(-hw * 1.06, -0.10);
  sh.lineTo(-hw * 0.8 + curve * 0.45, -L * 0.58);
  sh.lineTo(curve, -L);
  sh.lineTo(hw * 0.82 + curve * 0.6, -L * 0.60);
  sh.lineTo(hw * 1.08, -0.10 + notch);
  sh.lineTo(hw, 0.0);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: false, curveSegments: 2 });
  g.translate(0, 0, -0.01);
  return g;
}

const GLOW = () => makeGlow(64, 'rgba(255,255,255,1)', 'rgba(255,255,255,0.3)');
let _eyeGlow = null;
function eyeSprite(color, scale = 0.3, opacity = 0.95) {
  _eyeGlow ||= GLOW();
  const mat = new THREE.SpriteMaterial({ map: _eyeGlow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale, 1);
  return sp;
}

// ══════════════════════════════════════════════════════════════════════════════
// PLAYER — the Exorcist: black gat, indigo durumagi, crimson four-tiger sageum
// ══════════════════════════════════════════════════════════════════════════════
export function buildExorcist() {
  const rig = cloneSkeletal('player_windrunner');
  retintRig(rig, (m) => {
    if (m.name === 'Ranger') { m.color.setRGB(0.46, 0.58, 1.06); m.roughness = 0.88; m.metalness = 0.05; }
    else if (m.name === 'Body') { m.color.setRGB(0.82, 0.72, 0.66); m.roughness = 0.78; }
    else if (m.name === 'Eyebrows') { m.color.setRGB(0.12, 0.10, 0.10); }
  });

  const P = {
    gat: std(0x12141b, 0.55, 0.15, { emissive: 0x05060b, emissiveIntensity: 0.6 }),
    gatBand: std(0x7a1418, 0.7, 0.1),
    robe: std(0x27355e, 0.9, 0.02, { side: THREE.DoubleSide, emissive: 0x070c1c, emissiveIntensity: 0.7 }),
    robeTrim: std(0xcabf9f, 0.9, 0.0, { side: THREE.DoubleSide }),
    sash: std(0x8a1a16, 0.85, 0.05, { side: THREE.DoubleSide }),
    leather: std(0x241b14, 0.9),
    steel: std(0xbfc9da, 0.26, 0.92, { envMapIntensity: 1.7 }),
    gold: std(0xc8973c, 0.35, 0.85, { emissive: 0x3a2200, emissiveIntensity: 0.4 }),
    crimson: std(0x2a0408, 0.4, 0.1, { emissive: 0xff2338, emissiveIntensity: 1.9 }),
    paper: new THREE.MeshStandardMaterial({ map: makeTalisman(4), roughness: 0.85, emissive: 0x4a3a08, emissiveIntensity: 0.55, side: THREE.DoubleSide }),
  };

  // gat (wide-brimmed black hat + tall crown) on the Head bone
  const gat = new THREE.Group();
  gat.position.set(0, 1.76, 0.005); gat.rotation.x = 0.07;
  gat.add(mesh(new THREE.CylinderGeometry(0.43, 0.45, 0.02, 28), P.gat, 0, 0, 0));
  gat.add(mesh(new THREE.CylinderGeometry(0.118, 0.135, 0.19, 18), P.gat, 0, 0.10, 0));
  gat.add(mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.026, 18), P.gatBand, 0, 0.02, 0));
  gat.add(mesh(new THREE.SphereGeometry(0.118, 14, 8, 0, TAU, 0, Math.PI * 0.5), P.gat, 0, 0.195, 0, 0, 0, 0, 1, 0.42, 1));
  // chin cord
  gat.add(mesh(new THREE.TorusGeometry(0.145, 0.008, 5, 18, Math.PI * 1.15), std(0x1a1210, 0.9), 0, -0.10, 0.105, 0, 0, Math.PI * 0.92));
  attachToBone(rig, 'Head', gat);

  // collar mantle on spine_03
  const mantle = new THREE.Group();
  mantle.add(mesh(new THREE.CylinderGeometry(0.17, 0.33, 0.26, 14, 1, true), P.robe, 0, 1.42, 0));
  mantle.add(mesh(new THREE.CylinderGeometry(0.175, 0.335, 0.035, 14, 1, true), P.robeTrim, 0, 1.30, 0));
  attachToBone(rig, 'spine_03', mantle);

  // belt talismans at the left hip (pelvis)
  const hip = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    hip.add(mesh(new THREE.PlaneGeometry(0.075, 0.24), P.paper, -0.20 - i * 0.02, 0.86 - i * 0.015, 0.09 - i * 0.07, 0, -0.5 + i * 0.25, 0.06 * (i - 1)));
  }
  attachToBone(rig, 'pelvis', hip);

  // sageum (four-tiger sword) in hand_r
  const grip = handGrip(rig, 'r');
  const sword = new THREE.Group();
  sword.add(mesh(new THREE.CylinderGeometry(0.024, 0.027, 0.30, 8), P.leather, 0, -0.02, 0));
  sword.add(mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.14, 8), P.sash, 0, -0.04, 0));
  sword.add(mesh(new THREE.SphereGeometry(0.045, 8, 6), P.gold, 0, 0.145, 0));
  sword.add(mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.024, 12), P.gold, 0, -0.19, 0));
  const blade = mesh(bladeShape(1.24, 0.088, 0.055), P.steel, 0, -0.20, 0);
  sword.add(blade);
  sword.add(mesh(new THREE.BoxGeometry(0.018, 0.98, 0.028), P.crimson, 0.034, -0.74, 0, 0, 0, -0.025));
  // talisman wrapped at the guard
  sword.add(mesh(new THREE.PlaneGeometry(0.085, 0.24), P.paper, 0.0, -0.34, 0.028));
  sword.add(mesh(new THREE.PlaneGeometry(0.085, 0.24), P.paper, 0.0, -0.34, -0.028, 0, Math.PI, 0));
  const tip = new THREE.Object3D(); tip.position.set(0.06, -1.46, 0); sword.add(tip);
  const base = new THREE.Object3D(); base.position.set(0.0, -0.24, 0); sword.add(base);
  sword.quaternion.copy(grip.q);
  sword.scale.setScalar(0.96);
  grip.hand.add(sword);

  // durumagi skirt (vertex-animated cloth) — built in game-root space
  const skGeo = new THREE.CylinderGeometry(0.25, 0.44, 0.98, 18, 8, true);
  skGeo.translate(0, 0.62, 0);
  const skirt = makeCloth(skGeo, P.robe, { topY: 1.10, botY: 0.14, amp: 0.035 });
  const hemGeo = new THREE.CylinderGeometry(0.262, 0.452, 0.05, 18, 1, true);
  hemGeo.translate(0, 0.15, 0);
  const hem = makeCloth(hemGeo, P.robeTrim, { topY: 1.10, botY: 0.14, amp: 0.035 });
  // sash over the skirt top
  const sash = mesh(new THREE.CylinderGeometry(0.285, 0.30, 0.085, 16, 1, true), P.sash, 0, 1.06, 0);
  sash.castShadow = false;

  return { rig, sword, blade, bladeTip: tip, bladeBase: base, cloth: [skirt, hem], clothExtras: [sash], P, gat };
}

// ══════════════════════════════════════════════════════════════════════════════
// GHOUL — cursed corpse (sentinel rig) with satgat straw hat and bone claws
// ══════════════════════════════════════════════════════════════════════════════
export function buildGhoul() {
  const rig = cloneSkeletal('sentinel_knight');
  retintRig(rig, (m) => {
    m.color.setRGB(0.9, 1.08, 0.94); m.roughness = 0.88; m.metalness = 0.04;
    m.emissive = new THREE.Color(0x1a3a30); m.emissiveIntensity = 0.7;
  });
  const G = {
    straw: std(0xa08a58, 0.95, 0.0, { flatShading: true, side: THREE.DoubleSide }),
    rag: std(0x23242c, 0.95, 0.0, { side: THREE.DoubleSide }),
    bone: std(0xd6cfb8, 0.55, 0.05, { emissive: 0x3a2260, emissiveIntensity: 0.55 }),
  };
  // satgat (conical straw hat)
  const hat = new THREE.Group(); hat.position.set(0, 1.80, 0.01); hat.rotation.x = 0.14;
  hat.add(mesh(new THREE.ConeGeometry(0.43, 0.2, 14, 1, true), G.straw, 0, 0.02, 0));
  hat.add(mesh(new THREE.ConeGeometry(0.07, 0.10, 8), G.straw, 0, 0.16, 0));
  attachToBone(rig, 'Head', hat);
  // eye glows
  for (const s of [-1, 1]) {
    const e = eyeSprite(0xb48cff, 0.26, 0.95); e.position.set(s * 0.055, 1.665, 0.145);
    attachToBone(rig, 'Head', e);
  }
  // bone claws on both hands
  for (const side of ['r', 'l']) {
    const gr = handGrip(rig, side);
    const claw = new THREE.Group();
    for (let i = -1; i <= 1; i++) {
      claw.add(mesh(new THREE.BoxGeometry(0.024, 0.42, 0.05), G.bone, i * 0.045, -0.42, 0.02, 0.12, 0, i * 0.12));
      claw.add(mesh(new THREE.ConeGeometry(0.018, 0.14, 5), G.bone, i * 0.045, -0.70, 0.05, 0.2, 0, i * 0.12));
    }
    claw.quaternion.copy(gr.q);
    claw.scale.setScalar(1.12);
    gr.hand.add(claw);
  }
  // ragged waist cloth
  const ragGeo = new THREE.CylinderGeometry(0.30, 0.44, 0.62, 12, 5, true);
  ragGeo.translate(0, 0.70, 0);
  const rag = makeCloth(ragGeo, G.rag, { topY: 1.0, botY: 0.39, amp: 0.04 });
  return { rig, cloth: [rag], G };
}

// ══════════════════════════════════════════════════════════════════════════════
// WRAITH — restless spirit: translucent violet echo of the ranger rig
// ══════════════════════════════════════════════════════════════════════════════
export function buildWraith() {
  const rig = cloneSkeletal('player_windrunner');
  const ghost = std(0x2c2660, 0.82, 0.02, { emissive: 0x4634bc, emissiveIntensity: 0.52, transparent: true, opacity: 0.82, depthWrite: true });
  rig.traverse((o) => { if (o.isMesh) { o.material = ghost; o.castShadow = false; } });
  for (const s of [-1, 1]) {
    const e = eyeSprite(0xd9c4ff, 0.28, 0.95); e.position.set(s * 0.055, 1.665, 0.16);
    attachToBone(rig, 'Head', e);
  }
  // trailing shroud (cloth down the back)
  const shGeo = new THREE.PlaneGeometry(0.62, 1.05, 5, 8);
  shGeo.translate(0, 0, 0);
  const shMat = std(0x1a1242, 0.9, 0.0, { emissive: 0x3a24a8, emissiveIntensity: 0.4, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
  const shroud = makeCloth(shGeo, shMat, { topY: 0, botY: -1.05, amp: 0.07 });
  shroud.mesh.position.set(0, 1.55, -0.16);
  // aura sprite
  const aura = eyeSprite(0x6a44e0, 1.5, 0.22);
  aura.position.set(0, 1.05, 0);
  return { rig, cloth: [shroud], aura, ghost };
}

// ══════════════════════════════════════════════════════════════════════════════
// BOSS — THE CURSED WARDEN: iron-masked horned jangseung totem demon (boss rig, 2.55× scale)
// ══════════════════════════════════════════════════════════════════════════════
export function buildBossGear(rig) {
  retintRig(rig, (m) => { m.color.setRGB(0.50, 0.41, 0.34); m.roughness = 0.72; m.metalness = 0.32; });
  const B = {
    iron: std(0x272b34, 0.42, 0.85, { envMapIntensity: 1.5 }),
    ironDark: std(0x15171d, 0.5, 0.8),
    horn: std(0xb4a486, 0.58, 0.1),
    wood: std(0x3a2a1e, 0.8, 0.15),
    gold: std(0xd2a040, 0.35, 0.85, { emissive: 0x4a2a00, emissiveIntensity: 0.6 }),
    ember: std(0x1c0c04, 0.4, 0.0, { emissive: 0xff6a1a, emissiveIntensity: 2.2 }),
    ember2: std(0x1c0c04, 0.4, 0.0, { emissive: 0xff9a2a, emissiveIntensity: 2.6 }),
    paper: new THREE.MeshStandardMaterial({ map: makeTalisman(7), roughness: 0.85, emissive: 0x4a3a08, emissiveIntensity: 0.6, side: THREE.DoubleSide }),
    banner: std(0x7a1016, 0.92, 0.0, { side: THREE.DoubleSide, emissive: 0x2a0406, emissiveIntensity: 0.6 }),
  };
  // ── iron mask with horns on Head ──
  const mask = new THREE.Group();
  mask.add(mesh(new THREE.SphereGeometry(0.205, 18, 14, 0, TAU, 0, Math.PI * 0.66), B.iron, 0, 1.67, 0.025, 0, 0, 0, 1.0, 1.24, 0.86));
  mask.add(mesh(new THREE.BoxGeometry(0.37, 0.055, 0.07), B.ironDark, 0, 1.775, 0.168, 0.2, 0, 0));
  mask.add(mesh(new THREE.BoxGeometry(0.07, 0.15, 0.08), B.ironDark, 0, 1.66, 0.185, 0.1, 0, 0));
  mask.add(mesh(new THREE.BoxGeometry(0.30, 0.045, 0.07), B.ironDark, 0, 1.545, 0.162));
  for (const s of [-1, 1]) {
    // eye sockets + burning eyes
    mask.add(mesh(new THREE.SphereGeometry(0.048, 10, 8), B.ember2, s * 0.085, 1.705, 0.155));
    const gl = eyeSprite(0xffa030, 0.24, 0.95); gl.position.set(s * 0.085, 1.705, 0.19); mask.add(gl);
    // fangs
    mask.add(mesh(new THREE.ConeGeometry(0.022, 0.10, 5), B.horn, s * 0.085, 1.555, 0.175, 0, 0, 0));
    mask.add(mesh(new THREE.ConeGeometry(0.016, 0.07, 5), B.horn, s * 0.145, 1.568, 0.165));
    // horns
    mask.add(taperedTube([[s * 0.115, 1.815, 0.02], [s * 0.24, 1.90, 0.01], [s * 0.37, 2.06, -0.02], [s * 0.42, 2.30, -0.04], [s * 0.36, 2.52, -0.02]], 0.072, 0.012, B.horn, { segs: 18, radial: 9 }));
    mask.add(mesh(new THREE.TorusGeometry(0.075, 0.02, 6, 14), B.gold, s * 0.128, 1.822, 0.02, 0, 0, s * -0.65));
  }
  mask.add(mesh(new THREE.TorusGeometry(0.205, 0.022, 8, 24), B.gold, 0, 1.80, 0.02, Math.PI / 2, 0, 0, 1.02, 1, 0.86));
  // crown spikes
  for (const ang of [-0.7, -0.25, 0.25, 0.7]) {
    mask.add(taperedTube([[Math.sin(ang) * 0.16, 1.84, 0.03 + Math.cos(ang) * 0.03], [Math.sin(ang) * 0.19, 1.94, 0.02], [Math.sin(ang) * 0.2, 2.02, 0.0]], 0.03, 0.004, B.iron, { segs: 6, radial: 6 }));
  }
  attachToBone(rig, 'Head', mask);

  // ── furnace heart on spine_03 ──
  const core = new THREE.Group();
  core.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 14), B.ember, 0, 1.36, 0.172, Math.PI / 2, 0, 0));
  core.add(mesh(new THREE.TorusGeometry(0.185, 0.032, 8, 20), B.ironDark, 0, 1.36, 0.185));
  for (const dx of [-0.10, 0, 0.10]) core.add(mesh(new THREE.BoxGeometry(0.026, 0.36, 0.03), B.ironDark, dx, 1.36, 0.20));
  core.add(mesh(new THREE.BoxGeometry(0.40, 0.03, 0.03), B.ironDark, 0, 1.36, 0.20));
  const cglow = eyeSprite(0xff7a20, 0.55, 0.55); cglow.position.set(0, 1.36, 0.28); core.add(cglow);
  // chest plates (blackened wooden cuirass)
  core.add(mesh(new THREE.BoxGeometry(0.42, 0.30, 0.08), B.wood, 0, 1.52, 0.14, -0.12, 0, 0));
  core.add(mesh(new THREE.BoxGeometry(0.46, 0.22, 0.08), B.wood, 0, 1.17, 0.13, 0.15, 0, 0));
  attachToBone(rig, 'spine_03', core);

  // ── spiked shoulder slabs on upperarm_l/r ──
  for (const s of [-1, 1]) {
    const pa = new THREE.Group();
    pa.add(mesh(new THREE.BoxGeometry(0.30, 0.16, 0.32), B.wood, s * 0.30, 1.56, -0.01, 0, 0, s * -0.35));
    pa.add(mesh(new THREE.SphereGeometry(0.16, 12, 8, 0, TAU, 0, Math.PI * 0.55), B.iron, s * 0.30, 1.555, -0.01, 0, 0, 0, 1.15, 0.7, 1.15));
    for (let i = 0; i < 3; i++) {
      pa.add(taperedTube([[s * (0.26 + i * 0.05), 1.60, -0.10 + i * 0.10], [s * (0.33 + i * 0.07), 1.76, -0.10 + i * 0.10], [s * (0.36 + i * 0.09), 1.90, -0.10 + i * 0.10]], 0.04, 0.006, B.horn, { segs: 8, radial: 6 }));
    }
    attachToBone(rig, s > 0 ? 'upperarm_l' : 'upperarm_r', pa);
  }

  // ── waist rope + hanging talismans on spine_02 ──
  const waist = new THREE.Group();
  waist.add(mesh(new THREE.TorusGeometry(0.26, 0.042, 8, 24), std(0x8e7a4e, 0.95), 0, 1.02, 0, Math.PI / 2, 0, 0));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    waist.add(mesh(new THREE.PlaneGeometry(0.11, 0.36), B.paper, Math.sin(a) * 0.29, 0.82, Math.cos(a) * 0.29, 0.05, a, 0));
  }
  attachToBone(rig, 'spine_02', waist);

  // ── back banner poles + torn crimson cloth ──
  const back = new THREE.Group();
  for (const s of [-1, 1]) {
    back.add(mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.0, 6), B.wood, s * 0.22, 1.55, -0.20, 0, 0, s * 0.18));
    back.add(mesh(new THREE.PlaneGeometry(0.26, 0.72, 3, 4), B.banner, s * 0.26, 1.62, -0.24, 0.06, s * 0.3, s * 0.18));
  }
  attachToBone(rig, 'spine_03', back);

  // ── giant totem cleaver in hand_r ──
  const grip = handGrip(rig, 'r');
  const wep = new THREE.Group();
  wep.add(mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.52, 8), B.wood, 0, -0.04, 0));
  wep.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8), B.banner, 0, -0.06, 0));
  wep.add(mesh(new THREE.SphereGeometry(0.075, 8, 6), B.iron, 0, 0.245, 0));
  wep.add(mesh(new THREE.BoxGeometry(0.42, 0.07, 0.10), B.iron, 0, -0.30, 0));
  const cleave = new THREE.Shape();
  cleave.moveTo(-0.13, 0.0); cleave.lineTo(-0.11, -0.95); cleave.lineTo(-0.30, -1.22); cleave.lineTo(-0.26, -1.72);
  cleave.lineTo(0.10, -1.78); cleave.lineTo(0.30, -1.30); cleave.lineTo(0.22, -0.95); cleave.lineTo(0.13, 0.0); cleave.closePath();
  const cg = new THREE.ExtrudeGeometry(cleave, { depth: 0.085, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
  cg.translate(0, 0, -0.042);
  wep.add(mesh(cg, B.ironDark, 0, -0.30, 0));
  wep.add(mesh(new THREE.BoxGeometry(0.03, 1.30, 0.07), B.ember, 0.255, -1.34, 0, 0, 0, -0.08));
  wep.add(mesh(new THREE.BoxGeometry(0.44, 0.06, 0.11), B.gold, 0, -0.62, 0));
  wep.add(mesh(new THREE.BoxGeometry(0.44, 0.06, 0.11), B.gold, 0, -1.10, 0));
  // bone teeth along the spine of the cleaver
  for (let i = 0; i < 4; i++) wep.add(mesh(new THREE.ConeGeometry(0.045, 0.16, 5), B.horn, -0.24 - i * 0.012, -1.06 - i * 0.18, 0, 0, 0, 1.15));
  // talisman strips knotted below the guard
  wep.add(mesh(new THREE.PlaneGeometry(0.13, 0.42), B.paper, -0.10, -0.60, 0.06, 0, 0.2, 0.08));
  wep.add(mesh(new THREE.PlaneGeometry(0.13, 0.42), B.paper, 0.02, -0.62, -0.06, 0, Math.PI - 0.2, -0.06));
  const tip = new THREE.Object3D(); tip.position.set(0, -2.08, 0); wep.add(tip);
  wep.quaternion.copy(grip.q);
  wep.scale.setScalar(1.0);
  grip.hand.add(wep);

  return { sword: wep, bladeTip: tip, B };
}
