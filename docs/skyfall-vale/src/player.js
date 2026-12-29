// Skyfall Vale — the Windrunner: third-person character, physics, glider, swordplay, procedural animation
import * as THREE from 'three';
import { clamp, lerp, smoothstep, damp, dampAngle, TAU } from './util.js';
import { terrainHeight, WATER_Y } from './terrain.js';
import { buildGliderMesh } from './world.js';
import { ASSET } from './assets.js';

export const PLAYER = {
  WALK: 5.8, SPRINT: 9.8, JUMP_V: 8.4, GRAV: 23,
  GLIDE_SPEED: 15.0, GLIDE_DIVE: 22.0, GLIDE_FLARE: 8.5,
  GLIDE_SINK: 2.35, GLIDE_DIVE_SINK: 5.0, GLIDE_FLARE_SINK: 1.15,
  RADIUS: 0.5, ATTACK_RANGE: 3.6, ATTACK_ARC: 1.15,
};

export class Player {
  constructor(scene, effects, audio, wingTex, events) {
    this.scene = scene; this.effects = effects; this.audio = audio; this.events = events || {};
    this.pos = new THREE.Vector3(0, 0, 0); // feet position
    this.vy = 0; this.hvx = 0; this.hvz = 0;
    this.yaw = 0; this.grounded = true; this.gliding = false; this.glideSpeed = 0;
    this.sprinting = false; this.wading = false;
    this.hp = 100; this.maxHp = 100; this.stamina = 100; this.maxStamina = 100;
    this.invuln = 0; this.dead = false; this.deadT = 0;
    this.attackT = -1; this.attackDur = 0.34; this.attackIdx = 0; this.attackCd = 0;
    this.comboTimer = 0; this.attackHitDone = false; this.attackHitHeavy = false;
    this.rollT = -1; this.rollDir = 0;
    this.staminaDelay = 0; this.stepAcc = 0; this.runPhase = 0; this.airT = 0; this.fallStartY = 0;
    this.glideT = 0; this.bank = 0; this.inpX = 0; this.inpZ = 0; this.timeSinceHurt = 99;
    this.lastSafe = { x: 0, z: 0 };
    this.stats = { steps: 0, rolls: 0, swings: 0, landings: 0 };
    this._attackSeq = 0; this._atkSeq = 0;

    this._build(wingTex);
  }

  _build(wingTex) {
    const root = new THREE.Group(); root.name = 'player';
    root.rotation.order = 'YXZ';
    const body = new THREE.Group(); root.add(body);
    this.root = root; this.body = body; this.yawOffset = 0;

    // ── v2.1: real CC0 rig — Quaternius Universal Base Characters (head) + Male_Ranger outfit + Universal Animation Library clips ──
    const rig = ASSET.models['player_windrunner'];
    rig.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      if (o.material && o.material.name === 'Ranger') { o.material.color.setRGB(0.80, 0.92, 1.02); o.material.roughness = 0.86; }
      if (o.material && o.material.name === 'Eyebrows') o.material.color.setRGB(0.22, 0.15, 0.10);
    });
    const model = new THREE.Group(); model.rotation.y = Math.PI;   // the GLB faces +Z; the game's forward is -Z
    model.add(rig); body.add(model);
    this.rig = rig; this.model = model;

    // ── animation mixer (65-bone humanoid rig; clip names from the Universal Animation Library) ──
    this.mixer = new THREE.AnimationMixer(rig);
    this.clips = {}; this.actions = {};
    for (const c of (ASSET.anims['player_windrunner'] || [])) this.clips[c.name] = c;
    for (const name of ['Idle_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Walk_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll', 'Sword_Attack', 'Hit_Chest', 'Death01', 'Interact']) {
      if (this.clips[name]) this.actions[name] = this.mixer.clipAction(this.clips[name]);
    }
    this._state = '';
    this._atkSeq = 0;
    this.hurtT = 0; this._landAnim = 0;
    if (this.actions.Idle_Loop) { this.actions.Idle_Loop.play(); this._state = 'Idle_Loop'; }

    // ── sword in the right hand (procedural forged blade kept from the v1 Windrunner, bound to the hand_r bone) ──
    const S = (c, r = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...extra });
    const mats = {
      leatherDark: S(0x40301f, 0.9),
      steel: S(0xc9cdd6, 0.32, { metalness: 0.8 }),
      gold: S(0xd8a84a, 0.4, { metalness: 0.6, emissive: 0x4a2c00, emissiveIntensity: 0.35 }),
    };
    this.mats = mats;
    const mk = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      m.castShadow = true; m.receiveShadow = false; return m;
    };
    rig.updateMatrixWorld(true);
    const hand = rig.getObjectByName('hand_r');
    const sword = new THREE.Group();
    sword.add(mk(new THREE.CylinderGeometry(0.026, 0.03, 0.24, 8), mats.leatherDark, 0, 0.02, 0));
    sword.add(mk(new THREE.SphereGeometry(0.045, 8, 6), mats.gold, 0, 0.15, 0));
    sword.add(mk(new THREE.BoxGeometry(0.28, 0.05, 0.065), mats.gold, 0, -0.1, 0));
    sword.add(mk(new THREE.BoxGeometry(0.075, 1.12, 0.022), mats.steel, 0, -0.69, 0));
    sword.add(mk(new THREE.BoxGeometry(0.02, 1.02, 0.03), S(0xfff1c8, 0.3, { emissive: 0xffc978, emissiveIntensity: 0.9 }), 0, -0.68, 0));
    const tip = new THREE.Object3D(); tip.position.set(0, -1.28, 0); sword.add(tip);
    const base = new THREE.Object3D(); base.position.set(0, -0.16, 0); sword.add(base);
    this.sword = sword; this.bladeTip = tip; this.bladeBase = base;
    if (hand) {
      // grip orientation from the bind pose: the handle runs across the knuckles (pinky→index), the blade leaves on the index side,
      // and the edge direction follows the wrist→knuckle (palm) axis.
      const wp = (n) => new THREE.Vector3().setFromMatrixPosition(rig.getObjectByName(n).matrixWorld);
      const F = wp('middle_01_r').sub(wp('hand_r')).normalize();
      const I = wp('index_01_r').sub(wp('pinky_01_r')).normalize();
      const Y = I.clone().negate();
      const X = F.clone().sub(Y.clone().multiplyScalar(F.dot(Y))).normalize();
      const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
      const qWorld = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      const qHand = new THREE.Quaternion(); hand.getWorldQuaternion(qHand);
      sword.quaternion.copy(qHand.invert().multiply(qWorld));
      sword.position.set(0, 0, 0);
      sword.scale.setScalar(0.92);
      hand.add(sword);
    }

    // ── glider (hidden until gliding) ──
    this.glider = buildGliderMesh(wingTex, { scale: 0.82 });
    this.glider.position.set(0, 1.98, -0.3);
    this.glider.visible = false;
    root.add(this.glider);

    this.scene.add(root);
  }

  teleport(x, z, yaw = null, y = null) {
    this.pos.set(x, y === null ? terrainHeight(x, z) : y, z);
    this.vy = 0; this.hvx = 0; this.hvz = 0; this.grounded = y === null || (y <= terrainHeight(x, z) + 0.05);
    this.gliding = false; this.rollT = -1; this.attackT = -1;
    if (yaw !== null) this.yaw = yaw;
    this.sync(0);
  }

  hurt(n, fromX = null, fromZ = null) {
    if (this.invuln > 0 || this.dead) return false;
    this.hp = Math.max(0, this.hp - n);
    this.invuln = 0.7; this.timeSinceHurt = 0; this.hurtT = 0.42;
    if (fromX !== null) {
      const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, l = Math.hypot(dx, dz) || 1;
      this.hvx += (dx / l) * 7; this.hvz += (dz / l) * 7;
    }
    if (this.events.onHurt) this.events.onHurt(n);
    if (this.hp <= 0 && !this.dead) {
      this.dead = true; this.deadT = 0;
      if (this.events.onDeath) this.events.onDeath();
    }
    return true;
  }

  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }

  attackInfo() {
    // active hit window
    if (this.attackT < 0) return null;
    const p = 1 - this.attackT / this.attackDur;
    if (p < 0.28 || p > 0.64) return null;
    const heavy = this.attackIdx === 2;
    return { dmg: heavy ? 22 : 13, heavy, range: PLAYER.ATTACK_RANGE, arc: PLAYER.ATTACK_ARC, idx: this.attackIdx, p };
  }
  markHitLanded() { this.attackHitDone = true; }
  isInvulnerable() { return this.invuln > 0 || (this.rollT > 0 && this.rollT < 0.42); }

  startGlide() {
    if (this.grounded || this.gliding) return;
    this.gliding = true;
    this.glideSpeed = Math.max(8.5, Math.hypot(this.hvx, this.hvz));
    this.vy = Math.max(this.vy, -2.5);
    if (this.audio) this.audio.gliderOpen();
    if (this.events.onGlide) this.events.onGlide();
  }
  stopGlide() {
    if (!this.gliding) return;
    this.gliding = false;
    this.vy = Math.min(this.vy, -1.5);
  }

  update(dt, inp, camYaw, colliders) {
    if (this.dead) {
      this.deadT += dt;
      this.sync(dt);
      return;
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.timeSinceHurt += dt;
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    this.inpX = inp.moveX; this.inpZ = inp.moveZ;

    // camera-relative directions
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    let dx = fx * inp.moveZ + rx * inp.moveX, dz = fz * inp.moveZ + rz * inp.moveX;
    const dlen = Math.hypot(dx, dz);
    if (dlen > 0.01) { dx /= dlen; dz /= dlen; }

    // ── roll ──
    if (inp.rollPressed && this.rollT < 0 && this.grounded && this.stamina >= 18 && this.attackT < 0) {
      this.rollT = 0.46; this.stamina -= 20; this.staminaDelay = 0.5; this.stats.rolls++;
      this.rollDir = dlen > 0.01 ? Math.atan2(-dx, -dz) : this.yaw;
      if (this.audio) this.audio.roll();
      if (this.events.onRoll) this.events.onRoll();
    }
    if (this.rollT >= 0) {
      this.rollT -= dt;
      if (this.rollT < 0) this.rollT = -1;
    }

    // ── attack ──
    if (inp.attackPressed && this.rollT < 0 && this.attackCd <= 0) {
      if (this.comboTimer > 0) this.attackIdx = (this.attackIdx + 1) % 3; else this.attackIdx = 0;
      this.attackDur = this.attackIdx === 2 ? 0.46 : 0.34;
      this.attackT = this.attackDur; this.attackCd = this.attackDur + 0.06; this.comboTimer = this.attackDur + 0.55;
      this.attackHitDone = false; this.stats.swings++; this._attackSeq++;
      this.stamina = Math.max(0, this.stamina - 6); this.staminaDelay = 0.4;
      if (this.audio) this.audio.swing(this.attackIdx);
      if (this.events.onSwing) this.events.onSwing(this.attackIdx);
      if (dlen > 0.01 && this.grounded) this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 20, dt);
    }
    const attacking = this.attackT >= 0;
    if (attacking) {
      this.attackT -= dt;
      if (this.attackT <= -0.001) { this.attackT = -1; }
      // active frame hook
      const info = this.attackInfo();
      if (info && !this.attackHitDone && this.events.onAttackActive) this.events.onAttackActive(this, info);
    }

    const gy = (x, z) => terrainHeight(x, z);
    let speedMul = 1;
    this.wading = false;

    if (this.gliding) {
      // ── glide flight ──
      const turn = -inp.moveX;
      this.yaw += turn * 1.25 * dt * (this.glideSpeed > 18 ? 0.8 : 1);
      const dive = inp.moveZ > 0.25, flare = inp.moveZ < -0.25;
      const ts = dive ? PLAYER.GLIDE_DIVE : flare ? PLAYER.GLIDE_FLARE : PLAYER.GLIDE_SPEED;
      this.glideSpeed = damp(this.glideSpeed, ts, 2.0, dt);
      const sink = dive ? PLAYER.GLIDE_DIVE_SINK : flare ? PLAYER.GLIDE_FLARE_SINK : PLAYER.GLIDE_SINK;
      this.vy = damp(this.vy, -sink, 3.2, dt);
      const gfx = -Math.sin(this.yaw), gfz = -Math.cos(this.yaw);
      this.hvx = gfx * this.glideSpeed; this.hvz = gfz * this.glideSpeed;
      this.pos.x += this.hvx * dt; this.pos.z += this.hvz * dt;
      this.pos.y += this.vy * dt;
      this.bank = damp(this.bank, turn * 0.6, 5, dt);
      if (inp.glidePressed) this.stopGlide();
      const g = gy(this.pos.x, this.pos.z);
      if (this.pos.y <= g) {
        this.pos.y = g; this.grounded = true; const impact = this.vy; this.vy = 0;
        this._landed(impact, true);
      }
    } else if (this.grounded) {
      // ── on foot ──
      this.sprinting = inp.sprint && inp.moveZ > 0.15 && this.stamina > 1 && !attacking && this.rollT < 0;
      let sp = this.sprinting ? PLAYER.SPRINT : PLAYER.WALK;
      if (attacking) sp *= 0.35;
      if (this.rollT >= 0) sp = 0;
      const gnow = gy(this.pos.x, this.pos.z);
      if (gnow < WATER_Y - 0.3) { this.wading = true; sp *= 0.55; }
      if (this.rollT >= 0) {
        const k = 1 - this.rollT / 0.46;
        const rSpeed = 9.6 * (1 - k * 0.45);
        this.yaw = dampAngle(this.yaw, this.rollDir, 25, dt);
        this.hvx = -Math.sin(this.yaw) * rSpeed; this.hvz = -Math.cos(this.yaw) * rSpeed;
      } else if (dlen > 0.01) {
        this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 13, dt);
        this.hvx = damp(this.hvx, dx * sp, 14, dt); this.hvz = damp(this.hvz, dz * sp, 14, dt);
      } else {
        this.hvx = damp(this.hvx, 0, 16, dt); this.hvz = damp(this.hvz, 0, 16, dt);
      }
      const nx = this.pos.x + this.hvx * dt, nz = this.pos.z + this.hvz * dt;
      // slope blocking: refuse to climb steep faces (> ~55°)
      const ngh = gy(nx, nz);
      if (ngh - this.pos.y < 0.75) { this.pos.x = nx; this.pos.z = nz; }
      else { this.hvx *= 0.2; this.hvz *= 0.2; }
      const g2 = gy(this.pos.x, this.pos.z);
      if (g2 < this.pos.y - 0.7) {
        // walked off an edge
        this.grounded = false; this.airT = 0; this.fallStartY = this.pos.y;
      } else {
        this.pos.y = g2;
        // footsteps
        if (this.rollT < 0) {
          const spd = Math.hypot(this.hvx, this.hvz);
          this.stepAcc += spd * dt;
          const stride = this.sprinting ? 2.5 : 1.9;
          if (this.stepAcc > stride) {
            this.stepAcc = 0; this.stats.steps++;
            if (this.audio) this.audio.step(this.wading ? 'water' : 'grass', this.sprinting ? 1 : 0.7);
            if (this.wading) this.effects.burst({ x: this.pos.x, y: WATER_Y + 0.1, z: this.pos.z }, { tex: 'dust', count: 4, color: [0.85, 0.92, 1.0], speed: 1.6, up: 1.6, life: 0.5, s0: 0.25, s1: 0.8, gravity: -4, radius: 0.2 });
          }
        }
        // sprint stamina
        if (this.sprinting) { this.stamina = Math.max(0, this.stamina - 13 * dt); this.staminaDelay = 0.45; }
        // jump
        if (inp.jumpPressed) {
          this.vy = PLAYER.JUMP_V; this.grounded = false; this.airT = 0; this.fallStartY = this.pos.y;
          if (this.audio) this.audio.jump();
        }
      }
    } else {
      // ── airborne ──
      this.airT += dt;
      const airSpeed = Math.min(PLAYER.WALK, 6.5);
      this.hvx = damp(this.hvx, dx * airSpeed, 2.6, dt); this.hvz = damp(this.hvz, dz * airSpeed, 2.6, dt);
      this.pos.x += this.hvx * dt; this.pos.z += this.hvz * dt;
      this.vy -= PLAYER.GRAV * dt; this.vy = Math.max(this.vy, -46);
      this.pos.y += this.vy * dt;
      if (dlen > 0.01 && this.attackT < 0) this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 5, dt);
      // open glider: G pressed in the air, or hold Space while falling from height
      const g = gy(this.pos.x, this.pos.z);
      const hAbove = this.pos.y - g;
      if (this.gliding) { if (inp.glidePressed) this.stopGlide(); }
      else if (inp.glidePressed && this.airT > 0.08) this.startGlide();
      else if (inp.jumpHeld && this.vy < -1.2 && hAbove > 3.6 && this.airT > 0.25) this.startGlide();
      if (this.pos.y <= g) {
        this.pos.y = g; this.grounded = true; const impact = this.vy; this.vy = 0; this._landed(impact, false);
      }
    }

    // ── colliders & bounds ──
    const r = PLAYER.RADIUS;
    for (const c of colliders) {
      if (c.type === 'circle') {
        const ddx = this.pos.x - c.x, ddz = this.pos.z - c.z;
        const d2 = ddx * ddx + ddz * ddz, rr = c.r + r;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 0.001;
          this.pos.x = c.x + (ddx / d) * rr; this.pos.z = c.z + (ddz / d) * rr;
        }
      } else {
        const minX = c.minX - r, maxX = c.maxX + r, minZ = c.minZ - r, maxZ = c.maxZ + r;
        if (this.pos.x > minX && this.pos.x < maxX && this.pos.z > minZ && this.pos.z < maxZ) {
          // only block if player is not far above the collider footprint (e.g. flying over)
          const penL = this.pos.x - minX, penR = maxX - this.pos.x, penB = this.pos.z - minZ, penT = maxZ - this.pos.z;
          const m = Math.min(penL, penR, penB, penT);
          if (this.pos.y - gy(this.pos.x + (penL === m ? -r : penR === m ? r : 0), this.pos.z + (penB === m ? -r : penT === m ? r : 0)) > 3.5) continue;
          if (m === penL) this.pos.x = minX; else if (m === penR) this.pos.x = maxX;
          else if (m === penB) this.pos.z = minZ; else this.pos.z = maxZ;
        }
      }
    }
    this.pos.x = clamp(this.pos.x, -188, 176); this.pos.z = clamp(this.pos.z, -176, 148);

    // ── stamina regen ──
    if (this.staminaDelay <= 0 && !this.sprinting) this.stamina = Math.min(this.maxStamina, this.stamina + 20 * dt);
    // slow out-of-combat regeneration
    if (this.timeSinceHurt > 7 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 4 * dt);

    this.sync(dt, inp);
  }

  _landed(impact, withGlider) {
    const ex = this.effects, ev = this.events;
    this._landAnim = 0.34;
    if (withGlider) {
      this.stats.landings++;
      this.gliding = false; this.bank = 0;
      const gy = this.pos.y;
      ex.ring(new THREE.Vector3(this.pos.x, gy + 0.12, this.pos.z), { r0: 0.8, r1: 8.5, life: 0.6, color: 0xffedc2 });
      ex.burst(new THREE.Vector3(this.pos.x, gy + 0.2, this.pos.z), { tex: 'dust', count: 26, color: [0.86, 0.8, 0.68], speed: 7, up: 1.2, spread: 1.4, life: 0.9, s0: 0.6, s1: 2.6, gravity: -1.5, drag: 1.6, radius: 0.8 });
      ex.shake(0.55);
      if (this.audio) this.audio.land(true);
      if (ev.onLand) ev.onLand(impact, true);
    } else {
      if (impact < -14) {
        const dmg = Math.round((-impact - 14) * 3.2);
        this.hurt(dmg);
        ex.shake(0.5);
        ex.burst(new THREE.Vector3(this.pos.x, this.pos.y + 0.2, this.pos.z), { tex: 'dust', count: 14, color: [0.86, 0.8, 0.68], speed: 4, up: 1.0, life: 0.7, s0: 0.5, s1: 1.8, gravity: -2, drag: 1.8, radius: 0.5 });
        if (this.audio) this.audio.land(false);
      } else if (impact < -6) {
        if (this.audio) this.audio.land(false);
        ex.burst(new THREE.Vector3(this.pos.x, this.pos.y + 0.1, this.pos.z), { tex: 'dust', count: 6, color: [0.86, 0.8, 0.68], speed: 2.2, up: 0.6, life: 0.5, s0: 0.35, s1: 1.1, gravity: -2, drag: 2, radius: 0.4 });
      }
      if (ev.onLand) ev.onLand(impact, false);
    }
  }

  // ── visual sync & animation state machine (v2.1: skeletal clips + posture for glide/roll) ──
  _play(name, { once = false, fade = 0.12, timeScale = 1 } = {}) {
    const next = this.actions[name];
    if (!next) return null;
    const prev = this.actions[this._state];
    next.stop(); next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.timeScale = timeScale;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    // crossfade only schedules the weight interpolant (weight itself stays 1); never zero setEffectiveWeight.
    // a one-shot that ended with clampWhenFinished is paused at weight 1, so fade it out too (isRunning() is false then)
    if (prev && prev !== next && (prev.isRunning() || prev.paused)) { next.fadeIn(fade); prev.fadeOut(fade); }
    this._state = name;
    return next;
  }

  _loop(name, fade, timeScale) {
    const a = this.actions[name];
    if (!a) return;
    if (this._state === name && a.isRunning()) { a.timeScale = timeScale; return; }
    this._play(name, { once: false, fade, timeScale });
  }

  _snap(name) {
    for (const a of Object.values(this.actions)) a.stop();
    const a = this.actions[name];
    if (a) { a.reset(); a.setEffectiveWeight(1); a.play(); this._state = name; }
    this.mixer.update(0);
  }

  sync(dt, inp = null) {
    const root = this.root, body = this.body;
    root.position.set(this.pos.x, this.pos.y, this.pos.z);
    root.rotation.y = this.yaw;

    if (this.gliding) this.glideT = damp(this.glideT, 1, 12, Math.max(dt, 0.001));
    else this.glideT = damp(this.glideT, 0, 14, Math.max(dt, 0.001));
    if (!this.gliding) this.bank = damp(this.bank, 0, 8, Math.max(dt, 0.001));
    root.rotation.z = this.gliding ? this.bank : 0;
    root.rotation.x = 0;

    // glider mesh
    const gShow = this.glideT > 0.03;
    this.glider.visible = gShow;
    if (gShow) {
      const s = 0.82 * (0.25 + 0.75 * this.glideT);
      this.glider.scale.setScalar(s);
      this.glider.rotation.z = this.bank * 1.25;
      this.glider.rotation.x = clamp(this.vy * 0.045, -0.3, 0.25);
      this.glider.position.y = 1.98 + Math.sin(performance.now() * 0.003) * 0.03;
    }

    if (dt <= 0) { // teleport sync only
      body.rotation.set(0, 0, 0); body.position.set(0, 0, 0);
      this._snap('Idle_Loop');
      return;
    }

    this.hurtT = Math.max(0, this.hurtT - dt);
    this._landAnim = Math.max(0, this._landAnim - dt);

    const sp = Math.hypot(this.hvx, this.hvz);
    const dur = (n) => (this.clips[n] ? this.clips[n].duration : 1);
    let pitch = 0, lift = 0, rollZ = 0;

    if (this.dead) {
      if (this._state !== 'Death01') this._play('Death01', { once: true, fade: 0.1, timeScale: 1.15 });
    } else if (this.rollT >= 0) {
      if (this._state !== 'Roll') this._play('Roll', { once: true, fade: 0.04, timeScale: dur('Roll') / 0.46 });
    } else if (this.gliding) {
      // prone superman glide: the whole rig pitches forward while the clip keeps the limbs alive
      pitch = -1.02; lift = 0.55;
      this._loop('Jump_Loop', 0.2, 0.9);
      rollZ = this.bank * 0.35;
    } else if (this.attackT >= 0) {
      if (this._atkSeq !== this._attackSeq) {
        this._atkSeq = this._attackSeq;
        this._play('Sword_Attack', { once: true, fade: 0.05, timeScale: dur('Sword_Attack') / this.attackDur });
        pitch = this.attackIdx === 2 ? -0.1 : -0.05;
      }
    } else if (this.hurtT > 0.12) {
      if (this._state !== 'Hit_Chest') this._play('Hit_Chest', { once: true, fade: 0.05, timeScale: 1.0 });
      pitch = 0.12;
    } else if (!this.grounded) {
      if (this.vy > 0.6) { if (this._state !== 'Jump_Start') this._play('Jump_Start', { once: true, fade: 0.08, timeScale: 1.35 }); }
      else this._loop('Jump_Loop', 0.14, 1.15);
      pitch = -0.05;
    } else if (this._landAnim > 0 && sp < 2.6) {
      if (this._state !== 'Jump_Land') this._play('Jump_Land', { once: true, fade: 0.04, timeScale: dur('Jump_Land') / 0.34 });
    } else if (sp < 0.35) {
      this._loop('Idle_Loop', 0.2, 1.0);
    } else if (sp < 7.6) {
      this._loop('Jog_Fwd_Loop', 0.16, clamp(sp / 5.8, 0.55, 1.5));
      pitch = -0.04 - 0.05 * clamp(sp / 9.8, 0, 1);
    } else {
      this._loop('Sprint_Loop', 0.14, clamp(sp / 9.8, 0.7, 1.3));
      pitch = -0.1 - 0.07 * clamp(sp / 9.8, 0, 1);
    }

    const k = Math.max(dt, 0.001);
    body.rotation.x = damp(body.rotation.x, pitch, this.gliding ? 9 : 14, k);
    body.position.y = damp(body.position.y, lift, 9, k);
    body.rotation.z = damp(body.rotation.z, rollZ, 8, k);

    this.mixer.update(dt);
  }
}
