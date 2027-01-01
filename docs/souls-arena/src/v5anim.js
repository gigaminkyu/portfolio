// v5.0 — procedural keyframe animation on the 65-bone Quaternius skeleton.
//
// The Universal Animation Library (UAL) clips baked into `assets/models/v5-knight.glb` cover locomotion
// (Idle_Loop, Sword_Idle, Jog_Fwd_Loop, Sprint_Loop, Roll, Hit_Chest, Death01, Sword_Attack …). The souls-like
// combat vocabulary the arena needs — the 3-beat greatsword combo, SUNDER SLAM, LANCE DASH, CINDER ARC, the
// parry / riposte, and every Warden telegraph, cleave, slam, whirl, kneel-stagger, roar and collapse —
// is authored here as real skeletal keyframes on the SAME 65-joint rig and played through THREE.AnimationMixer.
//
// Authoring model
//   A pose is a map `boneName -> [pitchX, yawY, rollZ]` in DEGREES, a rotation applied in CHARACTER SPACE
//   on top of whatever the parent chain already did (bind pose = T-pose, character faces +Z, +Y up,
//   +X is the character's LEFT):
//       D = Rx(pitch) * Ry(yaw) * Rz(roll)        (roll first, then yaw/twist, then pitch)
//       worldQ(bone) = D(bone) * worldQ(parent) * localRestQ(bone)
//       localQ(bone) = worldQ(parent)^-1 * worldQ(bone)      <- this is what the QuaternionKeyframeTrack stores
//   Handy values: right arm hanging at the side = roll +90; raise it forward = pitch -90 (on top of roll 90);
//   left arm at the side = roll -90. Spine bow forward = +X; turn left = +Y; lean right = +Z.
//   `hips: [dx, dy, dz]` translates the pelvis (metres, rig units) — crouches, leaps, knee-drops.
import * as THREE from '../vendor/three.module.min.js';

const D2R = Math.PI / 180;
const FINGER_RE = /^(index|middle|ring|pinky|thumb)_\d+_[lr]$/;

function eulerQuat(d, out = new THREE.Quaternion()) {
  if (!d || (d[0] === 0 && d[1] === 0 && d[2] === 0)) return out.identity();
  const cx = Math.cos(d[0] * D2R * 0.5), sx = Math.sin(d[0] * D2R * 0.5);
  const cy = Math.cos(d[1] * D2R * 0.5), sy = Math.sin(d[1] * D2R * 0.5);
  const cz = Math.cos(d[2] * D2R * 0.5), sz = Math.sin(d[2] * D2R * 0.5);
  // q = qx * qy * qz
  const qx = new THREE.Quaternion(sx, 0, 0, cx);
  const qy = new THREE.Quaternion(0, sy, 0, cy);
  const qz = new THREE.Quaternion(0, 0, sz, cz);
  return out.copy(qx).multiply(qy).multiply(qz);
}

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v = new THREE.Vector3();

export class ClipBuilder {
  /** @param {THREE.Object3D} model the loaded glTF scene (rest pose = T-pose) */
  constructor(model) {
    this.model = model;
    model.updateMatrixWorld(true);
    this.bones = {};
    this.order = [];
    this.parent = {};
    model.traverse((o) => {
      if (!o.isBone) return;
      this.bones[o.name] = o;
      this.order.push(o.name);
      this.parent[o.name] = o.parent && o.parent.isBone ? o.parent.name : null;
    });
    this.localRestQ = {}; this.localRestP = {}; this.worldRestQ = {};
    for (const n of this.order) {
      const b = this.bones[n];
      this.localRestQ[n] = b.quaternion.clone();
      this.localRestP[n] = b.position.clone();
      b.getWorldQuaternion(this.worldRestQ[n] = new THREE.Quaternion());
    }
    // root bone rest world quaternion: its parent is the model root, so pelvis translations authored in
    // character space are converted into the root bone's local frame with this inverse
    this.rootName = this.order[0];
    this.rootInv = this.worldRestQ[this.rootName].clone().invert();
    // finger grip: copied from the UAL Sword_Idle clip so every procedural clip has clenched hands
    this.fingerLocal = {};
    // blade direction expressed in hand_r local space (set from the rig once the sword grip is known)
    this.bladeHandLocal = null;
    // scratch per-sample state
    this._world = {};
    for (const n of this.order) this._world[n] = new THREE.Quaternion();
    this.animated = new Set();
  }

  /** Register the sword's blade axis in hand_r local space so poses can aim the blade with `sword: [x,y,z]`. */
  setSwordGrip(qGrip, swordLocalDir = [0, -1, 0]) {
    const d = new THREE.Vector3(...swordLocalDir).normalize().applyQuaternion(qGrip).normalize();
    this.bladeHandLocal = d;
  }

  /** Capture finger local rotations from a UAL clip (Sword_Idle) into the static grip base. */
  captureFingerGrip(gltfAnims, clipName = 'Sword_Idle', time = 0.15) {
    const clip = gltfAnims.find((c) => c.name === clipName);
    if (!clip) return;
    const tmp = new THREE.AnimationMixer(this.model);
    const act = tmp.clipAction(clip); act.play();
    tmp.setTime(time);
    tmp.update(0);
    for (const n of this.order) {
      if (FINGER_RE.test(n)) this.fingerLocal[n] = this.bones[n].quaternion.clone();
    }
    act.stop(); tmp.uncacheRoot(this.model);
    // restore rest
    for (const n of this.order) {
      this.bones[n].quaternion.copy(this.localRestQ[n]);
      this.bones[n].position.copy(this.localRestP[n]);
    }
    this.model.updateMatrixWorld(true);
  }

  /**
   * Compile a pose function into a THREE.AnimationClip.
   * @param {string} name
   * @param {number} dur seconds
   * @param {(t:number, u:number)=>object} fn returns { bone: [x,y,z], hips:[dx,dy,dz] } for t in [0,dur]
   * @param {{fps?:number}} opts
   */
  build(name, dur, fn, { fps = 30 } = {}) {
    const n = Math.max(2, Math.ceil(dur * fps) + 1);
    const times = new Array(n);
    const loc = {};      // bone -> Float32Array(n*4)
    const used = new Set();
    const hipsVals = new Float32Array(n * 3);
    let hipsUsed = false;
    // pass 1: evaluate and detect which bones move
    const samples = [];
    for (let i = 0; i < n; i++) {
      const t = Math.min(dur, (i / (n - 1)) * dur);
      const pose = fn(t, dur > 0 ? t / dur : 0) || {};
      samples.push(pose);
      for (const k in pose) { if (k !== 'hips' && k !== 'sword' && k !== 'swordRoll' && pose[k] && this.localRestQ[k]) used.add(k); }
      if (pose.sword) used.add('hand_r');
      if (pose.hips && (pose.hips[0] || pose.hips[1] || pose.hips[2])) hipsUsed = true;
    }
    for (const b of used) loc[b] = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const t = Math.min(dur, (i / (n - 1)) * dur);
      times[i] = t;
      const pose = samples[i];
      const W = this._world;
      // walk hierarchy order (root first)
      for (const bn of this.order) {
        const par = this.parent[bn];
        const pq = par ? W[par] : null;
        if (bn === this.rootName) {
          // root bone is never keyed here — it keeps its rest local rotation
          W[bn].copy(this.worldRestQ[bn]);
          continue;
        }
        // base local rotation: rest, or captured finger grip
        const baseLocal = this.fingerLocal[bn] || this.localRestQ[bn];
        _q1.copy(pq).multiply(baseLocal);            // base world
        _q3.copy(this.worldRestQ[bn]);
        const d = pose[bn];
        if (d && (d[0] || d[1] || d[2])) {
          eulerQuat(d, _q2);
          W[bn].copy(_q2).multiply(_q1);
          if (loc[bn]) {
            // local = parentWorld^-1 * world
            _q3.copy(pq).invert().multiply(W[bn]);
            loc[bn][i * 4] = _q3.x; loc[bn][i * 4 + 1] = _q3.y; loc[bn][i * 4 + 2] = _q3.z; loc[bn][i * 4 + 3] = _q3.w;
          }
        } else {
          W[bn].copy(_q1);
          if (loc[bn]) {
            const bl = baseLocal;
            loc[bn][i * 4] = bl.x; loc[bn][i * 4 + 1] = bl.y; loc[bn][i * 4 + 2] = bl.z; loc[bn][i * 4 + 3] = bl.w;
          }
        }
        if (bn === 'hand_r' && pose.sword && this.bladeHandLocal && loc['hand_r']) {
          // aim the blade: rotate the hand by the shortest arc from the current blade direction to pose.sword
          _v.copy(this.bladeHandLocal).applyQuaternion(W[bn]).normalize();
          const tgt = new THREE.Vector3(pose.sword[0], pose.sword[1], pose.sword[2]);
          if (tgt.lengthSq() < 1e-6) return;
          tgt.normalize();
          _q2.setFromUnitVectors(_v, tgt);
          if (pose.swordRoll) {
            const rr = new THREE.Quaternion().setFromAxisAngle(tgt, pose.swordRoll * D2R);
            _q2.premultiply(rr);
          }
          W[bn].premultiply(_q2);
          _q3.copy(pq).invert().multiply(W[bn]);
          loc['hand_r'][i * 4] = _q3.x; loc['hand_r'][i * 4 + 1] = _q3.y; loc['hand_r'][i * 4 + 2] = _q3.z; loc['hand_r'][i * 4 + 3] = _q3.w;
        }
      }
      if (hipsUsed) {
        const h = pose.hips || [0, 0, 0];
        _v.set(h[0], h[1], h[2]).applyQuaternion(this.rootInv);
        const rp = this.localRestP.pelvis || this.localRestP[Object.keys(this.localRestP)[1]];
        hipsVals[i * 3] = rp.x + _v.x; hipsVals[i * 3 + 1] = rp.y + _v.y; hipsVals[i * 3 + 2] = rp.z + _v.z;
      }
    }
    const tracks = [];
    for (const bn of used) {
      if (!loc[bn]) continue;
      // skip bones that never actually deviate (e.g. listed with zeros)
      let dev = false;
      const r = this.localRestQ[bn];
      for (let i = 0; i < n && !dev; i++) {
        const k = i * 4;
        const dot = Math.abs(loc[bn][k] * r.x + loc[bn][k + 1] * r.y + loc[bn][k + 2] * r.z + loc[bn][k + 3] * r.w);
        if (dot < 0.99999) dev = true;
      }
      if (!dev) continue;
      tracks.push(new THREE.QuaternionKeyframeTrack(`${bn}.quaternion`, times, loc[bn]));
    }
    if (hipsUsed) tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, hipsVals));
    const clip = new THREE.AnimationClip(name, dur, tracks);
    clip.procedural = true;
    return clip;
  }
}

// ============================================================================================== authoring helpers
export function easeInOut(u) { return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
export function easeOut(u) { return 1 - Math.pow(1 - u, 3); }
export function easeIn(u) { return u * u * u; }
export function linear(u) { return u; }
export function easeOutQuint(u) { return 1 - Math.pow(1 - u, 5); }
export function easeOutBack(u) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); }
const EASES = { io: easeInOut, out: easeOut, in: easeIn, lin: linear, out5: easeOutQuint, back: easeOutBack };
const ZERO = [0, 0, 0];

/** piecewise pose track. keys = [[t, pose, easeName?], ...]; the ease shapes the segment ARRIVING at that key.
 *  `pose.sword` = [x,y,z] character-space blade aim (carried forward until the next key that sets it). */
export function makeTrack(keys) {
  const ks = keys.map(([t, p, e]) => ({ t, p, e: e || 'io' })).sort((a, b) => a.t - b.t);
  let lastSword = null;
  for (const k of ks) { if (k.p.sword) lastSword = k.p.sword; k.sword = lastSword; }
  if (lastSword) for (const k of ks) { if (!k.sword) k.sword = lastSword; }
  const bones = new Set();
  for (const k of ks) for (const bn in k.p) if (bn !== 'hips' && bn !== 'sword' && bn !== 'swordRoll' && k.p[bn]) bones.add(bn);
  return function sample(t) {
    if (t <= ks[0].t) return clonePose(ks[0].p);
    if (t >= ks[ks.length - 1].t) return clonePose(ks[ks.length - 1].p);
    let i = 0;
    while (i < ks.length - 2 && t > ks[i + 1].t) i++;
    const a = ks[i], b = ks[i + 1];
    const span = Math.max(1e-6, b.t - a.t);
    const raw = THREE.MathUtils.clamp((t - a.t) / span, 0, 1);
    const u = (EASES[b.e] || easeInOut)(raw);
    const out = {};
    for (const bn of bones) {
      const da = a.p[bn] || ZERO, db = b.p[bn] || ZERO;
      out[bn] = [da[0] + (db[0] - da[0]) * u, da[1] + (db[1] - da[1]) * u, da[2] + (db[2] - da[2]) * u];
    }
    const ha = a.p.hips || ZERO, hb = b.p.hips || ZERO;
    out.hips = [ha[0] + (hb[0] - ha[0]) * u, ha[1] + (hb[1] - ha[1]) * u, ha[2] + (hb[2] - ha[2]) * u];
    if (a.sword) {
      const sa = a.sword, sb = b.sword || a.sword;
      const sx = sa[0] + (sb[0] - sa[0]) * u, sy = sa[1] + (sb[1] - sa[1]) * u, sz = sa[2] + (sb[2] - sa[2]) * u;
      const l = Math.hypot(sx, sy, sz) || 1;
      out.sword = [sx / l, sy / l, sz / l];
    }
    return out;
  };
}
function clonePose(p) {
  const out = {};
  for (const k in p) out[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
  return out;
}
/** merge override pose on top of a base pose (arrays copied) */
export function mergePose(base, over) {
  const out = clonePose(base);
  for (const k in over) out[k] = Array.isArray(over[k]) ? over[k].slice() : over[k];
  return out;
}
/** add a cyclic breathing / sway layer to a sampler */
function layer(sampler, fn) {
  return (t, u) => { const p = sampler(t, u); fn(p, t, u); return p; };
}
export function addPose(p, bone, dx, dy, dz) {
  const v = p[bone] || (p[bone] = [0, 0, 0]);
  v[0] += dx; v[1] += dy; v[2] += dz;
}

/** Build every procedural combat clip for a character kind ('fallen' | 'warden'). */
export function buildClips(builder, kind) {
  return kind === 'warden' ? buildWardenClips(builder) : buildFallenClips(builder);
}

// ─────────────────────────────────────────────────────────────────── pose fragment helpers
const legL = (th, ca, tz = 0, footExtra = 0) => ({ thigh_l: [th, 0, tz], calf_l: [ca, 0, 0], foot_l: [-(th + ca) + footExtra, 0, 0] });
const legR = (th, ca, tz = 0, footExtra = 0) => ({ thigh_r: [th, 0, tz], calf_r: [ca, 0, 0], foot_r: [-(th + ca) + footExtra, 0, 0] });
const rArm = (x, y, z, elbow = 0, wrist = 0) => ({ upperarm_r: [x, y, z], lowerarm_r: [elbow, 0, 0], hand_r: [wrist, 0, 0] });
const lArm = (x, y, z, elbow = 0, wrist = 0) => ({ upperarm_l: [x, y, z], lowerarm_l: [elbow, 0, 0], hand_l: [wrist, 0, 0] });
const torso = (x1, y2, x3, y3, headX = 0, headY = 0) => ({ spine_01: [x1, 0, 0], spine_02: [x1 * 0.6, y2, 0], spine_03: [x3, y3, 0], neck_01: [headX * 0.4, headY * 0.4, 0], Head: [headX, headY, 0] });
const P_ = (...parts) => Object.assign({}, ...parts);

// ══════════════════════════════════════════════════════════════════════════════════════════════ THE FALLEN
function buildFallenClips(b) {
  const out = {};
  const K = (name, dur, keys, opts) => { out[name] = b.build(name, dur, makeTrack(keys), opts); };

  // blade aim vectors (character space: +Z forward, +X = character's left, +Y up)
  const SW_REST = [-0.30, -0.42, 0.86];     // low guard, tip forward-right-down

  // combat-ready stance: left foot forward, weight low, shield raised, greatsword low at the right
  const ST = P_(
    legL(-22, 30, -8), legR(10, 26, 8),
    torso(5, -5, 4, -12, 0, 12),
    rArm(10, -6, 74, -55, 0), lArm(-38, -14, -56, -72, 0),
    { hips: [0, -0.075, -0.01], sword: SW_REST });

  // ── idle: breathing combat stance (loop 2.4 s)
  out.p_idle = b.build('p_idle', 2.4, layer(makeTrack([[0, ST]]), (p, t, u) => {
    const w = u * Math.PI * 2;
    addPose(p, 'spine_01', Math.sin(w) * 1.3, 0, 0);
    addPose(p, 'spine_03', Math.sin(w + 0.3) * 1.1, Math.sin(w * 0.5) * 1.6, 0);
    addPose(p, 'Head', -Math.sin(w) * 0.7, Math.sin(w * 0.5 + 0.6) * 2.0, 0);
    addPose(p, 'upperarm_r', Math.sin(w + 0.7) * 2.0, 0, Math.sin(w) * 1.2);
    addPose(p, 'upperarm_l', Math.sin(w + 0.5) * 1.6, 0, 0);
    addPose(p, 'lowerarm_l', Math.sin(w + 0.8) * 1.8, 0, 0);
    p.hips[1] += Math.sin(w) * 0.007;
    p.sword = [-0.30 + Math.sin(w + 0.7) * 0.03, -0.42 + Math.sin(w) * 0.03, 0.86];
  }));

  // ── 3-hit greatsword combo (J · J · J)
  // beat 1 — right-to-left horizontal cut. contact 0.12 s of 0.36 (33 %)
  K('p_combo1', 0.36, [
    [0, ST, 'lin'],
    [0.085, P_(legL(-30, 40, -8), legR(16, 30, 8), torso(6, -24, 2, -32, 0, 20),
      rArm(-30, -52, 46, -80, 0), lArm(-52, -34, -56, -82), { hips: [0.02, -0.11, 0.025], sword: [-0.80, 0.16, -0.58] }), 'out'],
    [0.12, P_(legL(-36, 40, -8), legR(20, 34, 8), torso(14, 20, 8, 32, 4, -8),
      rArm(-84, 30, 82, -14, 0), lArm(-12, 16, -70, -56), { hips: [0, -0.125, 0.07], sword: [0.70, 0.06, 0.71] }), 'out5'],
    [0.19, P_(legL(-34, 38, -8), legR(18, 32, 8), torso(13, 28, 8, 46, 2, -16),
      rArm(-70, 58, 92, -22, 0), lArm(-6, 22, -74, -50), { hips: [0, -0.115, 0.06], sword: [0.94, -0.08, -0.32] }), 'out'],
    [0.36, ST, 'io'],
  ]);
  // beat 2 — left-to-right backhand. contact 0.12 s of 0.36
  K('p_combo2', 0.36, [
    [0, ST, 'lin'],
    [0.085, P_(legL(-26, 36, -8), legR(14, 30, 8), torso(6, 22, 2, 30, 0, -12),
      rArm(-70, 55, 88, -70, 0), lArm(-20, 22, -68, -62), { hips: [-0.01, -0.11, 0.02], sword: [0.84, 0.14, 0.52] }), 'out'],
    [0.12, P_(legL(-34, 40, -8), legR(20, 34, 8), torso(13, -22, 8, -32, 4, 10),
      rArm(-84, -38, 80, -12, 0), lArm(-18, -12, -64, -58), { hips: [0.01, -0.125, 0.07], sword: [-0.76, 0.04, 0.64] }), 'out5'],
    [0.19, P_(legL(-32, 38, -8), legR(18, 32, 8), torso(12, -28, 8, -46, 2, 14),
      rArm(-62, -62, 74, -18, 0), lArm(-22, -16, -62, -60), { hips: [0.01, -0.115, 0.06], sword: [-0.94, -0.10, -0.30] }), 'out'],
    [0.36, ST, 'io'],
  ]);
  // beat 3 — both hands overhead, hammer down. contact 0.20 s of 0.56 (35.7 %)
  K('p_combo3', 0.56, [
    [0, ST, 'lin'],
    [0.14, P_(legL(-16, 20, -8), legR(6, 14, 8), torso(-6, -4, -8, -8, -10, 4),
      rArm(-176, 0, 80, -45, 0), lArm(-165, 0, -78, -52), { hips: [0, -0.02, -0.03], sword: [0.05, 0.80, -0.60] }), 'out'],
    [0.20, P_(legL(-42, 52, -10), legR(24, 40, 10), torso(17, 4, 11, 6, 14, 0),
      rArm(-44, 0, 86, -10, 0), lArm(-46, 0, -86, -14), { hips: [0, -0.17, 0.08], sword: [0.0, -0.70, 0.71] }), 'out5'],
    [0.29, P_(legL(-40, 50, -10), legR(22, 38, 10), torso(20, 4, 12, 6, 16, 0),
      rArm(-32, 0, 86, -8, 0), lArm(-34, 0, -86, -12), { hips: [0, -0.16, 0.075], sword: [0.0, -0.72, 0.69] }), 'out'],
    [0.56, ST, 'io'],
  ]);

  // ── heavy (K): huge charged diagonal cleave. contact 0.32 s of 0.62 (51.6 %)
  K('p_heavy', 0.62, [
    [0, ST, 'lin'],
    [0.24, P_(legL(-18, 22, -8), legR(8, 16, 8), { spine_01: [-8, 0, 0], spine_02: [-10, -20, 0], spine_03: [-10, -26, 4], neck_01: [-4, -6, 0], Head: [-10, -12, 0] },
      rArm(-166, -25, 70, -70, 0), lArm(-120, -25, -60, -80), { hips: [0.03, -0.05, -0.05], sword: [-0.28, 0.84, -0.46] }), 'out'],
    [0.32, P_(legL(-44, 54, -10), legR(26, 42, 10), { spine_01: [18, 0, 0], spine_02: [14, 18, 0], spine_03: [12, 28, -4], neck_01: [6, 6, 0], Head: [12, 10, 0] },
      rArm(-52, 25, 84, -8, 0), lArm(-30, 20, -70, -40), { hips: [-0.02, -0.16, 0.10], sword: [0.52, -0.60, 0.61] }), 'out5'],
    [0.42, P_(legL(-42, 52, -10), legR(24, 40, 10), { spine_01: [22, 0, 0], spine_02: [16, 24, 0], spine_03: [12, 38, -4], neck_01: [6, 8, 0], Head: [14, 12, 0] },
      rArm(-30, 40, 88, -14, 0), lArm(-22, 26, -72, -40), { hips: [-0.02, -0.18, 0.09], sword: [0.82, -0.52, -0.24] }), 'out'],
    [0.62, ST, 'io'],
  ]);

  // ── thrust (J→K, ember thrust). contact 0.05 s of 0.52 (9.6 %)
  K('p_thrust', 0.52, [
    [0, ST, 'lin'],
    [0.035, P_(legL(-28, 38, -8), legR(14, 32, 8), torso(8, -16, 4, -22, 0, 14),
      rArm(-36, -20, 70, -95, 0), lArm(-50, -20, -55, -85), { hips: [0, -0.10, -0.03], sword: [-0.08, 0.20, 0.97] }), 'out'],
    [0.05, P_(legL(-50, 46, -10), legR(34, 44, 12), torso(16, 12, 8, 20, -6, -6),
      rArm(-86, 6, 90, -4, 0), lArm(-20, 10, -64, -60), { hips: [0, -0.13, 0.14], sword: [0.02, 0.02, 1] }), 'out5'],
    [0.22, P_(legL(-48, 44, -10), legR(32, 42, 12), torso(15, 12, 8, 20, -6, -6),
      rArm(-88, 6, 90, -2, 0), lArm(-20, 10, -64, -60), { hips: [0, -0.13, 0.16], sword: [0.02, 0.02, 1] }), 'out'],
    [0.52, ST, 'io'],
  ]);

  // ── sunder slam (J·J·J→K): leap + vertical plunge. contact 0.30 s of 0.84 (35.7 %)
  K('p_sunder', 0.84, [
    [0, ST, 'lin'],
    [0.12, P_(legL(-50, 70, -8), legR(-20, 70, 8), torso(18, 0, 10, 0, 6, 6),
      rArm(25, -10, 72, -45, 0), lArm(20, 10, -70, -45), { hips: [0, -0.22, -0.02], sword: [-0.25, 0.60, -0.76] }), 'out'],
    [0.22, P_(legL(-55, 80, -8), legR(-25, 75, 8), torso(-4, 0, -10, 0, -8, 0),
      rArm(-172, 0, 78, -50, 0), lArm(-165, 0, -78, -52), { hips: [0, 0.16, 0.04], sword: [0.0, 0.88, -0.48] }), 'out'],
    [0.30, P_(legL(-55, 70, -12), legR(30, 55, 12), torso(22, 0, 12, 0, 14, 0),
      rArm(-40, 0, 86, -6, 0), lArm(-44, 0, -86, -10), { hips: [0, -0.22, 0.08], sword: [0.0, -0.54, 0.84] }), 'out5'],
    [0.44, P_(legL(-53, 68, -12), legR(28, 53, 12), torso(24, 0, 13, 0, 16, 0),
      rArm(-34, 0, 86, -8, 0), lArm(-38, 0, -86, -12), { hips: [0, -0.23, 0.08], sword: [0.0, -0.60, 0.80] }), 'out'],
    [0.84, ST, 'io'],
  ]);

  // ── roll slash (roll→J): rising cut out of a low crouch. contact 0.12 s of 0.46 (26 %)
  K('p_roll_slash', 0.46, [
    [0, ST, 'lin'],
    [0.06, P_(legL(-55, 75, -8), legR(-10, 70, 8), torso(22, -24, 12, -28, 4, 16),
      rArm(-20, -40, 70, -80, 0), lArm(-40, -20, -58, -76), { hips: [0, -0.24, -0.03], sword: [-0.62, -0.56, -0.55] }), 'out'],
    [0.12, P_(legL(-30, 36, -8), legR(14, 20, 8), { spine_01: [6, 0, 0], spine_02: [-4, 18, 0], spine_03: [-8, 30, 0], neck_01: [-2, 6, 0], Head: [-4, 10, 0] },
      rArm(-120, 30, 70, -10, 0), lArm(-40, 10, -55, -60), { hips: [0, -0.06, 0.08], sword: [0.42, 0.42, 0.80] }), 'out5'],
    [0.24, P_(legL(-28, 34, -8), legR(12, 18, 8), { spine_01: [4, 0, 0], spine_02: [-2, 26, 0], spine_03: [-4, 44, 0], neck_01: [0, 8, 0], Head: [0, 12, 0] },
      rArm(-150, 45, 62, -20, 0), lArm(-34, 12, -56, -58), { hips: [0, -0.05, 0.06], sword: [0.66, 0.64, -0.24] }), 'out'],
    [0.46, ST, 'io'],
  ]);

  // ── riposte (parry→J): deep coil → explosive lunge thrust → 0.26 s extended hold. contact 0.32 s of 0.98 (32.7 %)
  K('p_riposte', 0.98, [
    [0, ST, 'lin'],
    [0.24, P_(legL(-34, 48, -8), legR(22, 46, 8), { spine_01: [8, 0, 0], spine_02: [4, -30, 0], spine_03: [2, -38, 6], neck_01: [0, -10, 0], Head: [0, -6, 0] },
      rArm(-15, -60, 55, -100, 0), lArm(-70, -30, -45, -70), { hips: [0.03, -0.17, -0.06], sword: [-0.74, -0.22, -0.63] }), 'out'],
    [0.32, P_(legL(-66, 52, -10), legR(44, 40, 12), { spine_01: [20, 0, 0], spine_02: [14, 20, 0], spine_03: [12, 30, 0], neck_01: [4, 4, 0], Head: [6, 4, 0] },
      rArm(-86, 8, 90, -2, 0), lArm(-10, 25, -62, -45), { hips: [0, -0.20, 0.24], sword: [0.02, 0.01, 1] }), 'out5'],
    [0.58, P_(legL(-66, 52, -10), legR(44, 40, 12), { spine_01: [21, 0, 0], spine_02: [14, 22, 0], spine_03: [12, 32, 0], neck_01: [4, 4, 0], Head: [6, 4, 0] },
      rArm(-88, 8, 90, 0, 0), lArm(-10, 25, -62, -45), { hips: [0, -0.20, 0.26], sword: [0.02, 0.01, 1] }), 'lin'],
    [0.98, ST, 'io'],
  ]);

  // ── cinder arc (E): wide fire sweep. contact 0.20 s of 0.64 (31 %)
  K('p_cinder', 0.64, [
    [0, ST, 'lin'],
    [0.12, P_(legL(-30, 42, -8), legR(18, 38, 8), { spine_01: [6, 0, 0], spine_02: [4, -34, 0], spine_03: [4, -42, 4], neck_01: [0, -10, 0], Head: [0, -4, 0] },
      rArm(-70, -70, 50, -45, 0), lArm(-55, -25, -40, -60), { hips: [0.02, -0.13, -0.03], sword: [-0.86, 0.12, -0.50] }), 'out'],
    [0.20, P_(legL(-40, 46, -10), legR(24, 40, 10), { spine_01: [14, 0, 0], spine_02: [10, 20, 0], spine_03: [8, 40, -4], neck_01: [2, 8, 0], Head: [4, 8, 0] },
      rArm(-88, 45, 86, -10, 0), lArm(-15, 20, -70, -50), { hips: [0, -0.14, 0.08], sword: [0.86, -0.04, 0.50] }), 'out5'],
    [0.36, P_(legL(-38, 44, -10), legR(22, 38, 10), { spine_01: [13, 0, 0], spine_02: [9, 30, 0], spine_03: [8, 56, -6], neck_01: [2, 12, 0], Head: [4, 14, 0] },
      rArm(-70, 70, 92, -20, 0), lArm(-5, 30, -75, -40), { hips: [0, -0.12, 0.06], sword: [0.95, -0.12, -0.28] }), 'out'],
    [0.64, ST, 'io'],
  ]);

  // ── lance dash (Q): low piercing lunge. contact 0.04 s of 0.44 (9.1 %)
  K('p_lance', 0.44, [
    [0, ST, 'lin'],
    [0.02, P_(legL(-48, 66, -8), legR(14, 60, 8), { spine_01: [20, 0, 0], spine_02: [10, -20, 0], spine_03: [8, -26, 0], neck_01: [0, -8, 0], Head: [0, -2, 0] },
      rArm(-20, -30, 66, -95, 0), lArm(-30, 0, -50, -70), { hips: [0, -0.20, -0.04], sword: [-0.06, -0.10, 0.99] }), 'out'],
    [0.04, P_(legL(-72, 44, -10), legR(48, 34, 12), { spine_01: [26, 0, 0], spine_02: [16, 14, 0], spine_03: [14, 22, 0], neck_01: [0, 4, 0], Head: [-6, 6, 0] },
      rArm(-80, 8, 92, 0, 0), lArm(15, 20, -50, -50), { hips: [0, -0.24, 0.20], sword: [0.0, -0.05, 1] }), 'out5'],
    [0.24, P_(legL(-72, 44, -10), legR(48, 34, 12), { spine_01: [26, 0, 0], spine_02: [16, 14, 0], spine_03: [14, 22, 0], neck_01: [0, 4, 0], Head: [-6, 6, 0] },
      rArm(-82, 8, 92, 0, 0), lArm(15, 20, -50, -50), { hips: [0, -0.24, 0.26], sword: [0.0, -0.05, 1] }), 'lin'],
    [0.44, ST, 'io'],
  ]);

  // ── parry (F): shield snapped up across the front, sword cocked for the riposte
  const PARRY = P_(legL(-26, 34, -8), legR(12, 30, 8), { spine_01: [4, 0, 0], spine_02: [-2, -12, 0], spine_03: [-2, -16, 0], neck_01: [0, 6, 0], Head: [2, 10, 0] },
    rArm(0, -18, 70, -70, 0), lArm(-78, -32, -48, -98, 0), { hips: [0, -0.11, -0.02], sword: [-0.34, 0.58, -0.74] });
  K('p_parry', 0.38, [
    [0, ST, 'lin'],
    [0.05, PARRY, 'out'],
    [0.38, PARRY, 'lin'],
  ]);
  // parry_success (0.45 s): the shield punches outward, the sword rises for the riposte
  K('p_parry_success', 0.45, [
    [0, PARRY, 'lin'],
    [0.08, P_(legL(-30, 36, -8), legR(14, 28, 8), { spine_01: [2, 0, 0], spine_02: [-4, 14, 0], spine_03: [-4, 22, 0], neck_01: [0, 2, 0], Head: [0, 4, 0] },
      rArm(-30, -30, 60, -85, 0), lArm(-70, -55, -30, -70, 0), { hips: [0, -0.10, 0.06], sword: [-0.46, 0.70, -0.55] }), 'out5'],
    [0.24, P_(legL(-24, 32, -8), legR(10, 26, 8), torso(5, 2, 4, 4, 0, 6),
      rArm(-10, -20, 68, -72, 0), lArm(-50, -25, -52, -80, 0), { hips: [0, -0.085, 0.02], sword: [-0.42, 0.30, 0.40] }), 'out'],
    [0.45, ST, 'io'],
  ]);

  // ── hurt: chest hit — torso snaps back, knees give
  K('p_hurt', 0.34, [
    [0, ST, 'lin'],
    [0.06, P_(legL(-8, 20, -8), legR(20, 24, 8), { spine_01: [-20, 0, 0], spine_02: [-14, -8, 0], spine_03: [-12, -10, 0], neck_01: [-8, 0, 0], Head: [-18, 0, 0] },
      rArm(-25, -20, 55, -75, 0), lArm(-25, 15, -60, -85, 0), { hips: [0, -0.06, -0.10], sword: [-0.50, -0.55, 0.66] }), 'out5'],
    [0.18, P_(legL(-14, 24, -8), legR(16, 26, 8), { spine_01: [-8, 0, 0], spine_02: [-6, -6, 0], spine_03: [-5, -8, 0], neck_01: [-3, 0, 0], Head: [-6, 2, 0] },
      rArm(0, -10, 68, -65, 0), lArm(-30, 5, -58, -78, 0), { hips: [0, -0.07, -0.04], sword: [-0.40, -0.50, 0.76] }), 'out'],
    [0.34, ST, 'io'],
  ]);
  K('p_knock', 0.70, [
    [0, ST, 'lin'],
    [0.10, P_(legL(-45, 55, -8), legR(-25, 45, 8), { spine_01: [-32, 0, 0], spine_02: [-22, 0, 0], spine_03: [-16, 0, 0], neck_01: [-10, 0, 0], Head: [-25, 0, 0] },
      rArm(-60, -30, 40, -40, 0), lArm(-55, 30, -45, -45, 0), { hips: [0, 0.06, -0.16], sword: [-0.80, 0.20, 0.56] }), 'out5'],
    [0.40, P_(legL(-60, 80, -8), legR(-30, 75, 8), { spine_01: [-12, 0, 0], spine_02: [-8, 0, 0], spine_03: [-6, 0, 0], neck_01: [0, 0, 0], Head: [-6, 0, 0] },
      rArm(-30, -20, 50, -60, 0), lArm(-35, 15, -55, -70, 0), { hips: [0, -0.25, -0.10], sword: [-0.62, -0.30, 0.72] }), 'out'],
    [0.70, ST, 'io'],
  ]);

  // ── quickstep: low sliding dash
  K('p_quickstep', 0.34, [
    [0, ST, 'lin'],
    [0.05, P_(legL(-58, 62, -10), legR(26, 56, 12), { spine_01: [28, 0, 0], spine_02: [16, 0, 0], spine_03: [12, -10, 0], neck_01: [-6, 0, 0], Head: [-22, 0, 0] },
      rArm(25, -15, 68, -35, 0), lArm(20, 10, -62, -35), { hips: [0, -0.20, 0.06], sword: [-0.46, -0.52, -0.72] }), 'out5'],
    [0.24, P_(legL(-54, 58, -10), legR(24, 52, 12), { spine_01: [26, 0, 0], spine_02: [15, 0, 0], spine_03: [11, -8, 0], neck_01: [-6, 0, 0], Head: [-20, 0, 0] },
      rArm(22, -15, 68, -38, 0), lArm(18, 10, -62, -38), { hips: [0, -0.19, 0.05], sword: [-0.46, -0.52, -0.72] }), 'out'],
    [0.34, ST, 'io'],
  ]);

  // ── estus (R): flask to the helm
  const DRINK = P_(legL(-18, 26, -8), legR(8, 24, 8), torso(-4, 0, -2, 0, -16, 0),
    rArm(10, -10, 76, -60, 0), lArm(-118, -30, -38, -128, 0), { hips: [0, -0.06, 0], sword: [-0.34, -0.60, 0.72] });
  K('p_estus', 0.55, [[0, ST, 'lin'], [0.14, DRINK, 'out'], [0.38, DRINK, 'lin'], [0.55, ST, 'io']]);

  // ── mend (G): planted kneel, hand on the chest, ember drawn in
  const MEND = P_(legL(-44, 60, -8), legR(-4, 62, 8), torso(12, 4, 8, 4, 12, 0),
    rArm(18, -8, 78, -30, 0), lArm(-78, -28, -48, -115, 0), { hips: [0, -0.17, 0], sword: [-0.30, -0.60, 0.74] });
  K('p_mend', 0.50, [[0, ST, 'lin'], [0.14, MEND, 'out'], [0.36, MEND, 'lin'], [0.50, ST, 'io']]);

  // ── roll: dive → full forward somersault → rise (0.42 s)
  {
    const tuck = P_(torso(34, 6, 26, 6, 24, 0), legL(-105, 125, -6), legR(-96, 120, 6),
      rArm(-72, 10, 44, -126, 0), lArm(-72, -10, -44, -126, 0), { hips: [0, -0.30, 0.02], sword: [0.35, -0.20, 0.92] });
    const rollFn = (t) => {
      if (t <= 0.055) {
        const u = easeOut(t / 0.055);
        const p = mergePose(ST, {});
        for (const bn in tuck) { if (bn === 'hips' || bn === 'sword') continue; const a = p[bn] || [0, 0, 0], b = tuck[bn]; p[bn] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
        p.hips = [0, -0.075 + (-0.30 + 0.075) * u, 0.02 * u];
        p.sword = [SW_REST[0] + (tuck.sword[0] - SW_REST[0]) * u, SW_REST[1] + (tuck.sword[1] - SW_REST[1]) * u, SW_REST[2] + (tuck.sword[2] - SW_REST[2]) * u];
        p.pelvis = [18 * u, 0, 0];
        return p;
      }
      if (t <= 0.335) {
        const u = (t - 0.055) / (0.335 - 0.055);
        const p = clonePose(tuck);
        p.pelvis = [18 + 354 * easeInOut(u * 0.5) + 354 * 0.5 * u, 0, 0];
        p.hips = [0, -0.30 - 0.05 * Math.sin(Math.PI * u), 0.02];
        return p;
      }
      const u = easeOut((t - 0.335) / (0.42 - 0.335));
      const p = mergePose(ST, {});
      for (const bn in tuck) { if (bn === 'hips' || bn === 'sword') continue; const a = tuck[bn], b = ST[bn] || [0, 0, 0]; p[bn] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
      p.hips = [0, -0.30 + (-0.075 + 0.30) * u, 0.02];
      p.sword = [tuck.sword[0] + (SW_REST[0] - tuck.sword[0]) * u, tuck.sword[1] + (SW_REST[1] - tuck.sword[1]) * u, tuck.sword[2] + (SW_REST[2] - tuck.sword[2]) * u];
      p.pelvis = [372, 0, 0];
      return p;
    };
    out.p_roll = b.build('p_roll', 0.42, rollFn, { fps: 60 });
  }

  // ── leap (airborne on the pillar kick) / plunge (descending slam) / vault (obstacle)
  const AIR = P_(legL(-55, 70, -8), legR(-20, 55, 8), torso(-6, 2, -8, 4, -8, 0),
    rArm(-150, 0, 74, -40, 0), lArm(-90, 10, -60, -70), { hips: [0, 0.02, 0], sword: [0.0, 0.78, -0.62] });
  out.p_leap = b.build('p_leap', 0.60, layer(makeTrack([[0, AIR]]), (p, t, u) => {
    const w = u * Math.PI * 2;
    addPose(p, 'spine_01', Math.sin(w) * 1.5, 0, 0);
    addPose(p, 'upperarm_r', Math.sin(w + 0.5) * 2.5, 0, 0);
    addPose(p, 'thigh_l', Math.sin(w) * 3.0, 0, 0);
  }));
  K('p_plunge', 0.5, [
    [0, P_(legL(-40, 80, -8), legR(-15, 70, 8), torso(-8, 0, -10, 0, -10, 0), rArm(-176, 0, 78, -45, 0), lArm(-168, 0, -78, -50), { hips: [0, 0.02, 0], sword: [0.0, 0.88, -0.48] }), 'lin'],
    [0.10, P_(legL(-50, 66, -10), legR(28, 54, 10), torso(24, 0, 14, 0, 14, 0), rArm(-42, 0, 86, -6, 0), lArm(-46, 0, -86, -10), { hips: [0, -0.22, 0.06], sword: [0.0, -0.60, 0.80] }), 'out5'],
    [0.50, P_(legL(-46, 62, -10), legR(24, 50, 10), torso(22, 0, 12, 0, 14, 0), rArm(-36, 0, 86, -8, 0), lArm(-40, 0, -86, -12), { hips: [0, -0.21, 0.05], sword: [0.0, -0.66, 0.75] }), 'lin'],
  ]);
  K('p_vault', 0.5, [
    [0, ST, 'lin'],
    [0.12, P_(legL(-84, 104, -30), legR(-58, 96, 34), torso(40, 10, 22, 12, 14, 0), rArm(-30, -20, 60, -60, 0), lArm(-70, -10, -50, -30, 0), { hips: [0, -0.04, 0.04], sword: [-0.5, -0.4, 0.77] }), 'out'],
    [0.30, P_(legL(-70, 90, -24), legR(-46, 80, 28), torso(34, 6, 18, 8, 12, 0), rArm(-24, -14, 66, -55, 0), lArm(-40, -10, -56, -50, 0), { hips: [0, -0.02, 0.02], sword: [-0.45, -0.45, 0.77] }), 'out'],
    [0.50, ST, 'io'],
  ]);

  // ── counter-step (perfect dodge → J): golden lunging cut. contact 0.12 s of 0.52 (23 %)
  K('p_counter_step', 0.52, [
    [0, ST, 'lin'],
    [0.08, P_(legL(-36, 50, -8), legR(20, 44, 8), { spine_01: [6, 0, 0], spine_02: [4, -30, 0], spine_03: [2, -38, 4], neck_01: [0, -10, 0], Head: [0, -4, 0] },
      rArm(-30, -55, 50, -85, 0), lArm(-55, -30, -50, -80), { hips: [0.03, -0.16, -0.04], sword: [-0.80, 0.16, -0.58] }), 'out'],
    [0.12, P_(legL(-62, 50, -10), legR(40, 44, 12), { spine_01: [18, 0, 0], spine_02: [12, 22, 0], spine_03: [10, 38, -4], neck_01: [4, 6, 0], Head: [6, 8, 0] },
      rArm(-85, 35, 84, -10, 0), lArm(-15, 20, -66, -55), { hips: [0, -0.18, 0.18], sword: [0.72, 0.05, 0.69] }), 'out5'],
    [0.24, P_(legL(-58, 48, -10), legR(36, 42, 12), { spine_01: [16, 0, 0], spine_02: [10, 28, 0], spine_03: [8, 52, -6], neck_01: [2, 8, 0], Head: [4, 10, 0] },
      rArm(-65, 60, 90, -22, 0), lArm(-10, 24, -70, -50), { hips: [0, -0.16, 0.16], sword: [0.94, -0.08, -0.32] }), 'out'],
    [0.52, ST, 'io'],
  ]);

  // ── recover (after riposte/sunder): catch breath, sword low
  const RECOV = P_(legL(-18, 26, -8), legR(8, 24, 8), torso(14, 2, 8, 2, 6, 4),
    rArm(14, -6, 76, -40, 0), lArm(-30, -10, -58, -60, 0), { hips: [0, -0.12, 0], sword: [-0.34, -0.50, 0.80] });
  K('p_recover', 0.32, [[0, RECOV, 'lin'], [0.32, ST, 'io']]);

  return out;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════ THE PILLAR WARDEN
function buildWardenClips(b) {
  const out = {};
  const K = (name, dur, keys, opts) => { out[name] = b.build(name, dur, makeTrack(keys), opts); };
  const SW_LOW = [-0.22, -0.56, 0.76];

  // colossal guard: wide stance, hunched, greatsword hanging low in the right hand
  const BST = P_(
    legL(-16, 26, -14), legR(6, 24, 14),
    torso(10, 2, 6, 2, 6, 0),
    rArm(18, -14, 62, -28, 0), lArm(-16, 10, -68, -34, 0),
    { hips: [0, -0.10, 0], sword: SW_LOW });

  // ── idle (loop 3.2 s): slow menacing breath, sword swaying
  out.b_idle = b.build('b_idle', 3.2, layer(makeTrack([[0, BST]]), (p, t, u) => {
    const w = u * Math.PI * 2;
    addPose(p, 'spine_01', Math.sin(w) * 2.0, 0, 0);
    addPose(p, 'spine_03', Math.sin(w + 0.4) * 1.6, Math.sin(w * 0.5) * 1.8, Math.sin(w * 0.5) * 1.2);
    addPose(p, 'Head', -Math.sin(w) * 1.2, Math.sin(w * 0.5 + 0.5) * 2.4, 0);
    addPose(p, 'upperarm_r', Math.sin(w + 0.8) * 2.6, 0, Math.sin(w) * 1.4);
    addPose(p, 'upperarm_l', Math.sin(w + 0.5) * 2.0, 0, 0);
    addPose(p, 'lowerarm_l', Math.sin(w + 0.9) * 2.2, 0, 0);
    p.hips[1] += Math.sin(w) * 0.014;
    p.sword = [-0.22 + Math.sin(w + 0.8) * 0.04, -0.56 + Math.sin(w) * 0.03, 0.76];
  }));

  // ── walk (loop 1.2 s): heavy stomping stride
  out.b_walk = b.build('b_walk', 1.2, (t, u) => {
    const w = u * Math.PI * 2, s = Math.sin(w), c = Math.cos(w);
    const p = clonePose(BST);
    p.hips = [s * 0.015, -0.10 + Math.abs(c) * 0.035 - 0.02, 0];
    p.thigh_l = [-16 + s * 24, 0, -12];
    p.calf_l = [26 + Math.max(0, -s) * 34, 0, 0];
    p.foot_l = [-(p.thigh_l[0] + p.calf_l[0]) + Math.max(0, -s) * 10, 0, 0];
    p.thigh_r = [6 - s * 24, 0, 12];
    p.calf_r = [24 + Math.max(0, s) * 34, 0, 0];
    p.foot_r = [-(p.thigh_r[0] + p.calf_r[0]) + Math.max(0, s) * 10, 0, 0];
    p.spine_01 = [12, 0, -s * 2.5];
    p.spine_02 = [7, -s * 5, -s * 2];
    p.spine_03 = [6, -s * 7, s * 2.5];
    p.upperarm_l = [-16 - s * 14, 10, -68];
    p.upperarm_r = [18 + s * 6, -14, 62];
    p.lowerarm_r = [-28 + s * 3, 0, 0];
    p.Head = [6, s * 3, 0];
    p.sword = [-0.22 + s * 0.05, -0.56, 0.76];
    return p;
  });

  // shared warden poses
  const OVERHEAD = P_(legL(-12, 14, -12), legR(4, 10, 12), torso(-8, 0, -10, 0, -8, 0),
    rArm(-168, 0, 80, -48, 0), lArm(-158, 0, -80, -54), { hips: [0, -0.02, -0.04], sword: [0.0, 0.86, -0.50] });
  const SWEEP_WIND = P_(legL(-30, 40, -12), legR(14, 44, 12), { spine_01: [6, 0, 0], spine_02: [4, -34, 0], spine_03: [2, -44, 4], neck_01: [0, -10, 0], Head: [2, -8, 0] },
    rArm(-46, -72, 42, -58, 0), lArm(-46, -20, -42, -64), { hips: [0.04, -0.14, -0.04], sword: [-0.88, 0.12, -0.46] });
  const SWEEP_HIT = P_(legL(-44, 46, -12), legR(28, 46, 12), { spine_01: [12, 0, 0], spine_02: [10, 26, 0], spine_03: [8, 44, -4], neck_01: [2, 8, 0], Head: [6, 10, 0] },
    rArm(-86, 40, 84, -12, 0), lArm(-10, 26, -64, -45), { hips: [0, -0.17, 0.10], sword: [0.78, -0.04, 0.62] });
  const SWEEP_FOLLOW = P_(legL(-42, 44, -12), legR(26, 44, 12), { spine_01: [12, 0, 0], spine_02: [9, 34, 0], spine_03: [8, 58, -6], neck_01: [2, 12, 0], Head: [6, 14, 0] },
    rArm(-66, 64, 90, -20, 0), lArm(-6, 30, -70, -40), { hips: [0, -0.15, 0.08], sword: [0.95, -0.12, -0.28] });
  const SWEEP2_WIND = P_(legL(-26, 42, -12), legR(16, 40, 12), { spine_01: [6, 0, 0], spine_02: [4, 30, 0], spine_03: [2, 40, -4], neck_01: [0, 8, 0], Head: [2, 8, 0] },
    rArm(-64, 58, 86, -66, 0), lArm(-40, 20, -48, -60), { hips: [-0.03, -0.15, 0], sword: [0.86, 0.10, 0.50] });
  const SWEEP2_HIT = P_(legL(-40, 46, -12), legR(30, 44, 12), { spine_01: [12, 0, 0], spine_02: [10, -26, 0], spine_03: [8, -42, 4], neck_01: [2, -8, 0], Head: [6, -10, 0] },
    rArm(-86, -42, 78, -10, 0), lArm(-14, -24, -58, -50), { hips: [0.02, -0.17, 0.09], sword: [-0.78, -0.04, 0.62] });
  const SWEEP2_FOLLOW = P_(legL(-38, 44, -12), legR(28, 42, 12), { spine_01: [12, 0, 0], spine_02: [9, -34, 0], spine_03: [8, -56, 6], neck_01: [2, -12, 0], Head: [6, -14, 0] },
    rArm(-60, -66, 72, -22, 0), lArm(-20, -14, -54, -55), { hips: [0.01, -0.15, 0.08], sword: [-0.95, -0.14, -0.26] });

  // ── sweep telegraph / hit (R→L) and the phase-2 backhand (L→R)
  K('b_sweep_tele', 0.72, [[0, BST, 'lin'], [0.64, SWEEP_WIND, 'out'], [0.72, SWEEP_WIND, 'lin']]);
  K('b_sweep_hit', 0.30, [[0, SWEEP_WIND, 'lin'], [0.07, SWEEP_HIT, 'out5'], [0.16, SWEEP_FOLLOW, 'out'], [0.30, SWEEP_FOLLOW, 'lin']]);
  K('b_sweep2_tele', 0.35, [[0, SWEEP_FOLLOW, 'lin'], [0.31, SWEEP2_WIND, 'out'], [0.35, SWEEP2_WIND, 'lin']]);
  K('b_sweep_hit2', 0.30, [[0, SWEEP2_WIND, 'lin'], [0.07, SWEEP2_HIT, 'out5'], [0.16, SWEEP2_FOLLOW, 'out'], [0.30, SWEEP2_FOLLOW, 'lin']]);

  // ── overhead slam: telegraph (ends holding overhead), hold loop, smash
  K('b_slam_tele', 0.90, [[0, BST, 'lin'], [0.78, OVERHEAD, 'out'], [0.90, OVERHEAD, 'lin']]);
  out.b_slam_hold = b.build('b_slam_hold', 0.35, layer(makeTrack([[0, OVERHEAD]]), (p, t, u) => {
    const w = u * Math.PI * 2;
    addPose(p, 'upperarm_r', Math.sin(w * 3) * 1.2, 0, 0);
    addPose(p, 'upperarm_l', Math.sin(w * 3 + 0.6) * 1.2, 0, 0);
    addPose(p, 'spine_03', Math.sin(w * 3 + 0.3) * 1.0, 0, 0);
    p.hips[1] += Math.sin(w * 3) * 0.008;
  }));
  K('b_slam_hit', 0.45, [
    [0, OVERHEAD, 'lin'],
    [0.06, P_(legL(-48, 62, -14), legR(26, 56, 14), torso(24, 0, 14, 0, 12, 0), rArm(-42, 0, 86, -6, 0), lArm(-46, 0, -86, -10), { hips: [0, -0.22, 0.08], sword: [0.0, -0.40, 0.92] }), 'out5'],
    [0.20, P_(legL(-46, 60, -14), legR(24, 54, 14), torso(26, 0, 15, 0, 14, 0), rArm(-36, 0, 86, -8, 0), lArm(-40, 0, -86, -12), { hips: [0, -0.23, 0.08], sword: [0.0, -0.42, 0.91] }), 'out'],
    [0.45, P_(legL(-42, 54, -14), legR(22, 48, 14), torso(22, 0, 13, 0, 12, 0), rArm(-30, 0, 84, -12, 0), lArm(-34, 0, -84, -16), { hips: [0, -0.20, 0.07], sword: [0.0, -0.40, 0.92] }), 'lin'],
  ]);

  // ── charge: bull crouch → charging stride
  const CHG = P_(legL(-38, 58, -14), legR(18, 56, 14), { spine_01: [26, 0, 0], spine_02: [12, -22, 0], spine_03: [10, -26, 0], neck_01: [-4, -6, 0], Head: [-14, -4, 0] },
    rArm(24, -30, 60, -40, 0), lArm(-50, -10, -46, -70), { hips: [0.02, -0.19, -0.06], sword: [-0.52, -0.18, -0.84] });
  K('b_charge_tele', 0.70, [[0, BST, 'lin'], [0.62, CHG, 'out'], [0.70, P_(CHG, { hips: [0.02, -0.195, -0.06] }), 'lin']]);
  out.b_charge_go = b.build('b_charge_go', 0.7, (t, u) => {
    const w = u * Math.PI * 2, s = Math.sin(w), c = Math.cos(w);
    const p = clonePose(BST);
    p.hips = [s * 0.02, -0.20 + Math.abs(c) * 0.05, 0.02];
    p.thigh_l = [-22 + s * 34, 0, -12];
    p.calf_l = [40 + Math.max(0, -s) * 40, 0, 0];
    p.foot_l = [-(p.thigh_l[0] + p.calf_l[0]) + Math.max(0, -s) * 8, 0, 0];
    p.thigh_r = [-10 - s * 34, 0, 12];
    p.calf_r = [40 + Math.max(0, s) * 40, 0, 0];
    p.foot_r = [-(p.thigh_r[0] + p.calf_r[0]) + Math.max(0, s) * 8, 0, 0];
    p.spine_01 = [28, 0, -s * 3];
    p.spine_02 = [12, -s * 6, 0];
    p.spine_03 = [8, -s * 8, 0];
    p.Head = [-16, s * 3, 0];
    p.upperarm_r = [30 + s * 5, -14, 66];
    p.lowerarm_r = [-25 + s * 3, 0, 0];
    p.upperarm_l = [-42 - s * 10, 10, -62];
    p.lowerarm_l = [-58, 0, 0];
    p.sword = [-0.52, -0.16 + s * 0.05, -0.84];
    return p;
  });

  // ── whirl: rise with arms wide → spinning horizontal sweep (root yaw spins in game)
  const WIDE = P_(legL(-10, 14, -14), legR(4, 12, 14), torso(-6, 0, -6, 0, -4, 0),
    rArm(-26, -34, 20, -14, 0), lArm(-26, 34, -22, -14, 0), { hips: [0, -0.02, 0], sword: [-0.95, -0.06, 0.24] });
  K('b_whirl_tele', 0.90, [[0, BST, 'lin'], [0.82, WIDE, 'out'], [0.90, WIDE, 'lin']]);
  out.b_whirl_spin = b.build('b_whirl_spin', 1.0, layer(makeTrack([[0, P_(WIDE, rArm(-20, -22, 14, -10, 0), lArm(-20, 22, -16, -10, 0), { sword: [-0.96, -0.06, 0.20] })]]), (p, t, u) => {
    const w = u * Math.PI * 2;
    addPose(p, 'spine_03', Math.sin(w) * 2.0, 0, Math.sin(w) * 2.5);
    addPose(p, 'upperarm_r', Math.sin(w + 0.4) * 2.5, 0, Math.sin(w) * 3);
    addPose(p, 'upperarm_l', Math.sin(w + 0.4) * 2.5, 0, 0);
    p.hips[1] += Math.sin(w * 2) * 0.025;
    p.sword = [-0.96, -0.06 + Math.sin(w) * 0.04, 0.20];
  }));

  // ── phase shift (EMBER UNBOUND): crash to one knee → head-back roar → rise. 1.6 s
  const KNEEL = P_({ thigh_l: [-10, 0, -8], calf_l: [112, 0, 0], foot_l: [-70, 0, 0] },
    { thigh_r: [-88, 0, 10], calf_r: [96, 0, 0], foot_r: [-8, 0, 0] },
    torso(22, 0, 12, 0, 18, 0), rArm(-20, 0, 78, -25, 0), lArm(-26, -10, -70, -30), { hips: [0, -0.44, 0], sword: [-0.30, -0.32, 0.90] });
  const ROAR = P_({ thigh_l: [-12, 0, -10], calf_l: [114, 0, 0], foot_l: [-72, 0, 0] },
    { thigh_r: [-86, 0, 12], calf_r: [98, 0, 0], foot_r: [-10, 0, 0] },
    { spine_01: [-8, 0, 0], spine_02: [-12, 0, 0], spine_03: [-12, 0, 0], neck_01: [-12, 0, 0], Head: [-32, 0, 0] },
    rArm(-18, -46, 26, -30, 0), lArm(-18, 46, -28, -30), { hips: [0, -0.40, 0], sword: [-0.82, -0.42, 0.38] });
  K('b_phase_shift', 1.6, [
    [0, BST, 'lin'],
    [0.34, KNEEL, 'out'],
    [0.55, ROAR, 'out'],
    [0.68, P_(ROAR, { spine_01: [-10, 0, 1.5], spine_03: [-13, 0, 1.5], Head: [-34, 0, 2] }), 'lin'],
    [0.80, P_(ROAR, { spine_01: [-7, 0, -1.5], spine_03: [-11, 0, -1.5], Head: [-30, 0, -2] }), 'lin'],
    [1.00, ROAR, 'lin'],
    [1.60, BST, 'io'],
  ]);

  // ── stagger / stunned / last_stand: one knee down, head bowed, sword tip planted, left hand on the knee
  const STAG = P_({ thigh_l: [-12, 0, -10], calf_l: [114, 0, 0], foot_l: [-72, 0, 0] },
    { thigh_r: [-86, 0, 12], calf_r: [98, 0, 0], foot_r: [-12, 0, 0] },
    { spine_01: [22, 0, 0], spine_02: [14, -6, 0], spine_03: [12, -8, 4], neck_01: [8, 0, 0], Head: [24, 0, 0] },
    rArm(-8, -6, 74, -18, 0), lArm(-50, -18, -64, -56), { hips: [0, -0.46, 0.02], sword: [-0.22, -0.24, 0.95] });
  out.b_stagger = b.build('b_stagger', 1.6, layer(makeTrack([[0, STAG]]), (p, t, u) => {
    const w = u * Math.PI * 2;
    addPose(p, 'spine_01', Math.sin(w) * 2.2, 0, Math.sin(w * 0.5) * 2.0);
    addPose(p, 'spine_03', Math.sin(w + 0.4) * 1.8, 0, Math.sin(w * 0.5 + 0.5) * 2.5);
    addPose(p, 'Head', Math.sin(w + 0.7) * 2.6, Math.sin(w * 0.5) * 2.0, 0);
    addPose(p, 'upperarm_r', Math.sin(w + 0.6) * 1.6, 0, 0);
    p.hips[1] += Math.sin(w) * 0.012;
  }));

  // ── recover: drag the blade back from the follow-through into the guard
  K('b_recover', 1.0, [
    [0, SWEEP_FOLLOW, 'lin'],
    [0.35, P_(legL(-28, 36, -12), legR(14, 34, 12), torso(12, 8, 8, 12, 6, 6),
      rArm(-30, 10, 70, -30, 0), lArm(-24, 6, -64, -46), { hips: [0, -0.12, 0.02], sword: [-0.42, -0.34, 0.84] }), 'out'],
    [1.0, BST, 'io'],
  ]);

  return out;
}
