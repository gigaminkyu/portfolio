// v5.0 — skeletal knight rigs: 65-bone SkinnedMesh (Quaternius universal rig) + procedural SkinnedMesh armour
// (v5armor.js) + THREE.AnimationMixer clips (UAL baked in v5-knight.glb + procedural v5anim.js) + glow VFX.
import * as THREE from '../vendor/three.module.min.js';
import { clone as cloneSkeletal } from '../vendor/three/addons/utils/SkeletonUtils.js';
import { buildKnightArmor } from './v5armor.js';
import { ClipBuilder, buildClips } from './v5anim.js';
import { applyWarmSheen } from './rigs.js';

const _v = new THREE.Vector3();

function glowSprite(tex, color, opacity = 0) {
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
}

function makeFlash(rig, mats) {
  const col = new THREE.Color(0xffd9a6);
  rig.materials = mats;
  for (const m of mats) {
    if (!m || !m.isMeshStandardMaterial) continue;
    m.userData.baseEmissive = m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0);
    m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 1;
  }
  rig.flashK = 0;
  rig.setFlash = (k, colorHex = 0xffd9a6) => {
    rig.flashK = Math.max(0, k);
    col.setHex(colorHex);
    for (const m of mats) {
      if (!m || !m.isMeshStandardMaterial || !m.emissive) continue;
      m.emissive.copy(m.userData.baseEmissive || m.emissive);
      if (rig.flashK > 0.001) m.emissive.lerp(col, Math.min(0.22, rig.flashK * 0.05));
      m.emissiveIntensity = (m.userData.baseEmissiveIntensity ?? 1) + rig.flashK * 0.02;
    }
  };
}

// =================================================================================================== rig skeleton
function baseRig(kind) {
  const warden = kind === 'warden';
  const root = new THREE.Group();
  const body = new THREE.Group();          // additive hit-reel / buckle wrapper (never the main motion — the clips move the bones)
  const modelPivot = new THREE.Group();    // additive spine-ish sway wrapper
  const holder = new THREE.Group();        // scale + squash & stretch
  root.add(body); body.add(modelPivot); modelPivot.add(holder);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(warden ? 5.2 : 1.9, warden ? 5.2 : 1.9),
    new THREE.MeshBasicMaterial({ map: null, color: 0x000000, transparent: true, opacity: warden ? 0.72 : 0.62, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = warden ? 0.03 : 0.026; shadow.renderOrder = 1;

  return {
    kind, warden, root, body, modelPivot, holder, model: null, modelMesh: null, attached: false,
    skeleton: null, bones: {}, mixer: null, actions: {}, clipDur: {}, clips: [],
    armor: null, sword: new THREE.Group(), swordBase: new THREE.Vector3(0, -0.08, 0), swordTip: new THREE.Vector3(0, 0, -1.2),
    bladeGlow: null, swordGlow: null, visorGlow: null, eyeGlowL: null, eyeGlowR: null, rimBack: null,
    shadow, cape: { count: 0, pos: new Float32Array(3), update() {}, reset() {}, resetStats() {}, collide: true, mesh: { visible: false },
      stats: { frames: 0, minFloorGap: 9, minBackPlane: 9, maxStretch: 1, colliderHits: 0, backPlaneHits: 0, floorHits: 0, rollMax: 0, rollFrames: 0, minBackZ: 9 },
      totals: { frames: 0, minFloorGap: 9, minBackPlane: 9, colliderHits: 0, backPlaneHits: 0, floorHits: 0 } },
    capeMesh: null,
    height: warden ? 5.25 : 1.98, scale: warden ? 2.90 : 1.06, baseScale: 0,
    flashK: 0, setFlash() {}, materials: [], swordLine: null,
    squash: { k: 0, t: 0, dur: 0.14, count: 0, lastAmt: 0, peak: 0, y: 1, xz: 1 },
    sheenList: [], sheen: { compiled: false, power: warden ? 2.9 : 2.6, k: 0, light: [0, 1.8, 0] },
    floorSamples: null, floorClampRaised: 0, floorClampCount: 0, floorPenRaw: 0, floorMinY: 0,
    swordAnchorErr: null,
    // v5 telemetry
    anim: { clip: '', prev: '', fades: 0, timeScale: 1, frozen: false, time: 0, lastPoseQ: null },
    floorBones: ['foot_l', 'ball_l', 'foot_r', 'ball_r', 'calf_l', 'calf_r', 'hand_l', 'hand_r', 'Head'],
  };
}

export function createPlayerRig(tex, scene) {
  const rig = baseRig('fallen');
  rig.shadow.material.map = tex.glow; rig.shadow.material.needsUpdate = true;
  rig.bladeGlow = glowSprite(tex, 0xffd590, 0.3);
  rig.bladeGlow.scale.set(0.44, 1.7, 1); rig.bladeGlow.position.set(0, -0.72, 0);
  rig.visorGlow = glowSprite(tex, 0x9fd0ff, 0.45);
  rig.visorGlow.scale.set(0.26, 0.20, 1);
  rig.rimBack = glowSprite(tex, 0x9fc4ff, 0.0);
  rig.rimBack.scale.set(1.6, 2.0, 1); rig.rimBack.position.set(0, 1.35, -0.35);
  return rig;
}

export function createBossRig(tex) {
  const rig = baseRig('warden');
  rig.shadow.material.map = tex.glow; rig.shadow.material.needsUpdate = true;
  rig.swordGlow = glowSprite(tex, 0xffb060, 0.0);
  rig.swordGlow.scale.set(0.7, 1.7, 1); rig.swordGlow.position.set(0, -0.74, 0);
  rig.eyeGlowL = glowSprite(tex, 0xff4422, 0.85); rig.eyeGlowL.scale.set(0.12, 0.12, 1);
  rig.eyeGlowR = glowSprite(tex, 0xff4422, 0.85); rig.eyeGlowR.scale.set(0.12, 0.12, 1);
  rig.coreGlow = glowSprite(tex, 0xffb050, 0.72);
  rig.coreGlow.scale.set(0.30, 0.30, 1);
  return rig;
}

// =================================================================================================== attach model
function attachModel(rig, gltf, tex) {
  const warden = rig.warden;
  const model = cloneSkeletal(gltf.scene);
  const S = rig.scale;
  rig.holder.scale.setScalar(S);
  rig.holder.clear();
  rig.holder.add(model);
  model.updateMatrixWorld(true);

  // find skeleton + armature + dress the skinned under-suit in the character's palette
  let skeleton = null, armature = null, mainMesh = null, tris = 0;
  const bodyMats = [];
  model.traverse((o) => {
    if (o.isSkinnedMesh && !skeleton) { skeleton = o.skeleton; armature = o.parent; }
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
    if (o.isSkinnedMesh) {
      o.material = o.material.clone();
      const m = o.material;
      if (warden) { m.color.setRGB(0.36, 0.38, 0.46); m.roughness = 0.62; m.metalness = 0.35; }
      else { m.color.setRGB(0.48, 0.52, 0.62); m.roughness = 0.60; m.metalness = 0.42; }
      m.envMapIntensity = warden ? 1.0 : 1.1;
      bodyMats.push(m);
      if (!mainMesh || o.geometry.attributes.position.count > mainMesh.geometry.attributes.position.count) mainMesh = o;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    } else if (o.name === 'Male_Ranger_Head_Hood' || o.name === 'Male_Ranger_Acc_Pauldron') {
      o.visible = false;            // the procedural helm & pauldrons replace the ranger hood long before they would poke through
    }
  });
  rig.skeleton = skeleton;
  rig.model = model;
  rig.modelMesh = mainMesh;
  rig.attached = true;
  rig.baseScale = S;

  // bone index map for the skin weights
  const boneIndex = {};
  skeleton.bones.forEach((b, i) => { boneIndex[b.name] = i; rig.bones[b.name] = b; });

  // procedural plate armour + cape → SkinnedMeshes bound to the same skeleton; sword & shield bone-attached
  const armor = buildKnightArmor(skeleton, boneIndex, armature, warden ? 'warden' : 'fallen');
  rig.armor = armor;
  rig.sword = armor.sword;
  rig.swordBase.copy(armor.swordBase);
  rig.swordTip.copy(armor.swordTip);
  rig.swordLine = { length: armor.bladeL, base: armor.swordBase.toArray(), tip: armor.swordTip.toArray() };
  rig.armorTris = 0;
  for (const m of armor.meshes) rig.armorTris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  rig.skinnedTris = tris;
  // flash/sheen across the under-suit + all armour materials
  const mats = [...bodyMats, ...Object.values(armor.mats)];
  makeFlash(rig, mats);
  rig.sheenList = applyWarmSheen(mats, { power: warden ? 2.9 : 2.6, color: warden ? 0xff9a50 : 0xffa45c });

  // ── glow sprites anchored to bones
  const A = armor.anchors;
  if (!warden) {
    rig.sword.add(rig.bladeGlow);
    rig.visorGlow.position.set(0, 0, 0);
    A.visor.add(rig.visorGlow);
    rig.modelPivot.add(rig.rimBack);
  } else {
    rig.sword.add(rig.swordGlow);
    A.eyeL.add(rig.eyeGlowL); A.eyeR.add(rig.eyeGlowR);
    rig.eyeGlowL.position.set(0, 0, 0.01); rig.eyeGlowR.position.set(0, 0, 0.01);
    // ember core sigil riding the cuirass anchor (spine_03)
    const mats2 = {
      gold: armor.mats.gold, coreRune: armor.mats.ember,
    };
    const dStd = (c) => new THREE.MeshStandardMaterial({ color: c });
    const dBas = (c) => new THREE.MeshBasicMaterial({ color: c });
    rig.dummyMats = {
      stone: dStd(0x5a6580), stoneDark: dStd(0x394154), stoneLight: dStd(0x8b98b4), swordStone: dStd(0x4b546c),
      goldDim: dStd(0xa5843f), black: dBas(0x07080b), runeGlow: dBas(0xffc27a),
      gapGlow: new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0 }), eye: dBas(0xff3a1e),
    };
    const sigil = new THREE.Group();
    sigil.position.set(0, 0, 0.012);
    const ring = (r, tube, mat) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 26), mat); sigil.add(t); return t; };
    const coreRingA = ring(0.105, 0.012, mats2.gold);
    const coreRingB = ring(0.145, 0.006, mats2.coreRune);
    const coreRingC = ring(0.078, 0.005, mats2.coreRune);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.036, 0.010), mats2.gold);
      tick.position.set(Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0); tick.rotation.z = a + Math.PI / 2; coreRingB.add(tick);
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), mats2.coreRune);
    core.position.set(0, 0, 0.02); sigil.add(core);
    rig.coreGlow.position.set(0, 0, 0.05); sigil.add(rig.coreGlow);
    rig.coreGlow.scale.set(0.30, 0.30, 1);
    A.chest.add(sigil);
    rig.sigil = sigil; rig.coreRingA = coreRingA; rig.coreRingB = coreRingB; rig.coreRingC = coreRingC;
    rig.coreRings = [coreRingA, coreRingB, coreRingC]; rig.core = core;
    // orbiting oath shards (driven in game.js around the chest anchor)
    rig.shards = [];
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const sp = glowSprite(tex, 0xffc060, 0.4); sp.scale.set(0.22, 0.22, 1); A.chest.add(sp);
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.028 + k * 0.010, 0), k === 0 ? armor.mats.gold : armor.mats.ember); A.chest.add(shard);
        rig.shards.push({ mesh: shard, glow: sp, side, k, phase: 1.3 + side * 0.7 + k * 2.1 });
      }
    }
    rig.bannerL = new THREE.Group(); rig.bannerR = new THREE.Group(); rig.bannerL.visible = false; rig.bannerR.visible = false;
    rig.torso = new THREE.Group();
    const dm = rig.dummyMats;
    rig.mats = {
      stone: dm.stone, stoneDark: dm.stoneDark, stoneLight: dm.stoneLight, swordStone: dm.swordStone,
      gold: armor.mats.gold, goldDim: dm.goldDim, black: dm.black, eye: armor.mats.ember, eyeGlow: rig.eyeGlowL.material,
      core: armor.mats.ember, coreRune: armor.mats.ember, swordEdge: armor.mats.ember, runeGlow: dm.runeGlow,
      gapGlow: dm.gapGlow, swordGlow: rig.swordGlow.material,
    };
  }

  // ── animation: UAL clips baked in the GLB + procedural combat clips on the same skeleton
  const builder = new ClipBuilder(model);
  builder.captureFingerGrip(gltf.animations, 'Sword_Idle', 0.15);
  builder.setSwordGrip(armor.sword.quaternion.clone(), [0, -1, 0]);
  rig.builder = builder;
  const proc = buildClips(builder, warden ? 'warden' : 'fallen') || {};
  rig.mixer = new THREE.AnimationMixer(model);
  rig.clips = [...gltf.animations, ...Object.values(proc)];
  for (const c of rig.clips) {
    rig.actions[c.name] = rig.mixer.clipAction(c);
    rig.clipDur[c.name] = c.duration;
  }
  // reset to the rest T-pose until the first clip is played
  rig.mixer.stopAllAction();

  // floor clamp reference points in bone-local (rest) space: the lowest point each bone can reach
  rig.floorOffsets = {
    foot_l: 0.085, foot_r: 0.085, ball_l: 0.02, ball_r: 0.02, calf_l: 0.05, calf_r: 0.05,
    hand_l: 0.05, hand_r: 0.05, Head: 0.14, pelvis: 0.10,
  };
  return rig;
}

export function attachPlayerModel(rig, gltf, tex) { return attachModel(rig, gltf, tex); }
export function attachBossModel(rig, gltf, tex) { return attachModel(rig, gltf, tex); }
