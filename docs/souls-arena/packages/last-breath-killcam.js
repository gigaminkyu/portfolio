// LAST BREATH — ring-buffer kill cam / death cam (MIT).
// Records 3.0 s of actor transforms at 30 Hz (90 samples) and cuts to a three-key spline camera at the kill:
// side -> low front -> push-in, 12% letterbox, slow motion, skippable. No video encoding, no assets.
import * as THREE from 'three';

export const SAMPLE_HZ = 30;
export const RING_SIZE = 90;

/** Fixed-size ring buffer of transform snapshots. `snap` is captured by reference-free shallow copy. */
export class KillcamRecorder {
  constructor(capacity = RING_SIZE) {
    this.cap = capacity;
    this.samples = [];
    this.acc = 0;
  }
  reset() { this.samples.length = 0; this.acc = 0; }
  /** Call every simulation frame; stores at most one sample per 1/30 s and keeps the last 90. */
  capture(dt, snap) {
    this.acc += dt;
    const step = 1 / SAMPLE_HZ;
    if (this.acc + 1e-6 < step) return false;
    this.acc = Math.min(this.acc - step, step);
    const copy = {
      t: snap.t || 0,
      player: { ...snap.player },
      boss: { ...snap.boss },
      camera: { ...snap.camera },
    };
    this.samples.push(copy);
    if (this.samples.length > this.cap) this.samples.shift();
    return true;
  }
  latest() { return this.samples.length ? this.samples[this.samples.length - 1] : null; }
  at(i) { return this.samples[Math.max(0, Math.min(this.samples.length - 1, i))]; }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Three-key spline camera around the final tableau: side -> low front -> push-in. */
export class KillcamDirector {
  constructor() {
    this.curve = null;
    this.lookCurve = null;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.keyList = [];
    this.preset = null;
    this.center = new THREE.Vector3();
    this.bossHead = new THREE.Vector3();
    this.dur = 2.6;
  }

  /** Build the spline from the recorder's ring buffer (uses the final sample's actor positions). */
  start(recorder, { kind = 'kill', preset = null } = {}) {
    const s = recorder.latest() || {
      player: { x: 0, y: 0, z: 6 }, boss: { x: 0, z: 0, yaw: 0 }, camera: { yaw: 0, pitch: 0.24, zoom: 0 },
    };
    const px = s.player.x, pz = s.player.z;
    const bx = s.boss.x, bz = s.boss.z;
    let dx = px - bx, dz = pz - bz;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;             // boss -> player
    const sx = dz, sz = -dx;                                            // sideways
    this.center.set((px + bx) / 2, 1.6, (pz + bz) / 2);
    this.bossHead.set(bx, 2.9, bz);
    this.preset = preset;
    this.kind = kind;
    // three camera keys
    const side = V(this.center.x + sx * 6.6, 2.1, this.center.z + sz * 6.6);
    const frontLow = V(this.center.x + dx * 6.0 - sx * 2.4, 1.1, this.center.z + dz * 6.0 - sz * 2.4);
    const pushIn = V(bx + dx * 5.2, 2.5, bz + dz * 5.2);
    if (preset === 'side') this.keyList = [side, side.clone().add(V(sx * 0.4, 0.1, sz * 0.4)), side.clone().add(V(-sx * 0.9, 0.15, -sz * 0.9))];
    else if (preset === 'front') this.keyList = [frontLow, frontLow.clone().add(V(dx * 0.5, 0.15, dz * 0.5)), frontLow.clone().add(V(dx * 1.0, 0.3, dz * 1.0))];
    else if (preset === 'low') this.keyList = [V(this.center.x + sx * 2.4, 0.55, this.center.z + sz * 2.4), V(this.center.x, 0.5, this.center.z), V(this.center.x - sx * 0.6, 0.7, this.center.z - sz * 0.6)];
    else if (kind === 'death') this.keyList = [side, V(this.center.x + sx * 4.2, 2.4, this.center.z + sz * 4.2), V(this.center.x + sx * 3.4, 3.2, this.center.z + sz * 3.4)];
    else this.keyList = [side, frontLow, pushIn];
    this.curve = new THREE.CatmullRomCurve3(this.keyList, false, 'centripetal');
    this.lookCurve = new THREE.CatmullRomCurve3([
      this.center.clone().add(V(0, 0.6, 0)),
      this.center.clone().add(V(0, 1.4, 0)),
      this.bossHead.clone(),
    ], false, 'centripetal');
    return this;
  }

  /** t01 in [0,1] -> this.pos / this.look */
  sample(t01) {
    const k = Math.max(0, Math.min(1, t01));
    // ease in-out so the push-in settles
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    this.curve.getPoint(e, this.pos);
    this.lookCurve.getPoint(e, this.look);
    return this;
  }
}

/** Build the snapshot the game hands to the recorder each frame. */
export function snapshotOf(game) {
  const p = game.player, b = game.boss;
  return {
    t: game.time,
    player: { x: p.pos.x, y: p.y, z: p.pos.z, yaw: p.yaw, state: p.state, stateT: p.stateT, attackKind: p.attackKind, attackIndex: p.attackIndex },
    boss: { x: b.pos.x, z: b.pos.z, yaw: b.yaw, state: b.state, stateT: b.stateT, hitFlash: b.hitFlash },
    camera: { yaw: game.camYaw, pitch: game.camPitch, zoom: game.camZoom },
  };
}
