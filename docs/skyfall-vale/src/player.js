// Skyfall Vale — the Windrunner: third-person character, physics, glider, swordplay, procedural animation
import * as THREE from 'three';
import { clamp, lerp, smoothstep, damp, dampAngle, TAU } from './util.js';
import { terrainHeight, WATER_Y } from './terrain.js';
import { buildGliderMesh } from './world.js';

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

    this._build(wingTex);
  }

  _build(wingTex) {
    const S = (c, r = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...extra });
    const mats = {
      leather: S(0x6c4a2f, 0.85), leatherDark: S(0x40301f, 0.9), cloth: S(0x2c4f62, 0.92), clothLight: S(0x3d6a80, 0.9),
      skin: S(0xd2a17c, 0.75), steel: S(0xc9cdd6, 0.35, { metalness: 0.75 }), steelDark: S(0x6e727c, 0.45, { metalness: 0.6 }),
      boot: S(0x33251a, 0.9), gold: S(0xd8a84a, 0.4, { metalness: 0.6, emissive: 0x4a2c00, emissiveIntensity: 0.4 }),
      scarf: S(0xb8442f, 0.9),
    };
    this.mats = mats;
    const root = new THREE.Group(); root.name = 'player';
    root.rotation.order = 'YXZ';
    const body = new THREE.Group(); root.add(body);
    this.root = root; this.body = body;

    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const mk = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      m.castShadow = true; m.receiveShadow = false; return m;
    };

    // ── legs (pivot at hips y = 0.94) ──
    const mkLeg = (sx) => {
      const g = new THREE.Group(); g.position.set(sx * 0.145, 0.94, 0);
      g.add(mk(B(0.17, 0.5, 0.2), mats.leatherDark, 0, -0.25, 0));
      g.add(mk(B(0.14, 0.42, 0.16), mats.leather, 0, -0.68, 0.01));
      g.add(mk(B(0.17, 0.16, 0.3), mats.boot, 0, -0.87, -0.05)); // boot
      g.add(mk(B(0.19, 0.1, 0.21), mats.cloth, 0, -0.47, 0)); // knee wrap
      body.add(g);
      return g;
    };
    this.legL = mkLeg(-1); this.legR = mkLeg(1);

    // ── torso ──
    const torso = new THREE.Group(); torso.position.set(0, 1.26, 0); body.add(torso);
    this.torso = torso;
    torso.add(mk(B(0.46, 0.5, 0.27), mats.leather, 0, 0.05, 0));
    torso.add(mk(B(0.5, 0.11, 0.31), mats.leatherDark, 0, -0.16, 0)); // belt
    torso.add(mk(B(0.13, 0.13, 0.05), mats.gold, 0, -0.16, -0.16)); // buckle
    torso.add(mk(B(0.2, 0.09, 0.29), mats.clothLight, 0.09, 0.1, 0.0, 0, 0, -0.62)); // bandolier strap (diagonal)
    torso.add(mk(B(0.34, 0.3, 0.3), mats.steelDark, 0, 0.17, 0)); // chest plate
    torso.add(mk(B(0.36, 0.05, 0.32), mats.gold, 0, 0.3, 0));
    torso.add(mk(B(0.3, 0.12, 0.2), mats.cloth, 0, -0.3, 0)); // tunic hem

    // ── head + hood + scarf ──
    const head = new THREE.Group(); head.position.set(0, 0.56, 0); torso.add(head);
    this.head = head;
    head.add(mk(new THREE.SphereGeometry(0.155, 12, 10), mats.skin, 0, 0.04, 0));
    const hood = mk(new THREE.SphereGeometry(0.185, 12, 10, 0, TAU, 0, Math.PI * 0.62), mats.cloth, 0, 0.055, 0.025);
    head.add(hood);
    head.add(mk(new THREE.ConeGeometry(0.1, 0.3, 8), mats.cloth, 0, 0.09, 0.21, 1.15, 0, 0)); // hood peak
    head.add(mk(B(0.26, 0.085, 0.24), mats.scarf, 0, -0.11, 0.01)); // scarf
    const tail = mk(B(0.13, 0.5, 0.04), mats.scarf, -0.17, -0.32, 0.13, 0.25, 0, 0.22);
    head.add(tail); this.scarfTail = tail;
    // simple eyes (dark)
    for (const sx of [-1, 1]) head.add(mk(new THREE.SphereGeometry(0.022, 6, 6), mats.leatherDark, sx * 0.06, 0.05, -0.145));

    // ── shoulders & arms ──
    const mkArm = (sx) => {
      const g = new THREE.Group(); g.position.set(sx * 0.3, 0.32, 0);
      g.add(mk(new THREE.SphereGeometry(0.135, 10, 8), mats.steelDark, sx * 0.015, 0.02, 0)); // pauldron
      g.add(mk(B(0.13, 0.4, 0.14), mats.cloth, 0, -0.2, 0));
      const el = new THREE.Group(); el.position.set(0, -0.4, 0); g.add(el);
      el.add(mk(B(0.12, 0.34, 0.13), mats.leather, 0, -0.17, 0));
      el.add(mk(B(0.135, 0.12, 0.145), mats.steelDark, 0, -0.28, 0)); // bracer
      el.add(mk(new THREE.SphereGeometry(0.072, 8, 8), mats.skin, 0, -0.4, 0));
      torso.add(g);
      return { g, el };
    };
    this.armL = mkArm(-1); this.armR = mkArm(1);

    // ── sword in right hand ──
    const sword = new THREE.Group();
    sword.position.set(0, -0.4, 0); // at the hand
    this.armR.el.add(sword);
    this.sword = sword;
    sword.add(mk(new THREE.CylinderGeometry(0.028, 0.03, 0.24, 8), mats.leatherDark, 0, 0.02, 0));
    sword.add(mk(new THREE.SphereGeometry(0.045, 8, 6), mats.gold, 0, 0.15, 0)); // pommel
    sword.add(mk(B(0.3, 0.055, 0.07), mats.gold, 0, -0.1, 0)); // crossguard
    const blade = mk(B(0.085, 1.15, 0.024), mats.steel, 0, -0.7, 0);
    sword.add(blade); this.blade = blade;
    sword.add(mk(B(0.022, 1.05, 0.032), S(0xfff1c8, 0.3, { emissive: 0xffc978, emissiveIntensity: 1.1 }), 0, -0.68, 0)); // glowing fuller
    const tip = new THREE.Object3D(); tip.position.set(0, -1.3, 0); sword.add(tip);
    const base = new THREE.Object3D(); base.position.set(0, -0.16, 0); sword.add(base);
    this.bladeTip = tip; this.bladeBase = base;
    // rest pose: sword angled down-forward at the side
    sword.rotation.set(0.15, 0, 0.1);

    // ── cloak ──
    const cloakGeo = new THREE.PlaneGeometry(0.62, 1.06, 4, 8);
    cloakGeo.translate(0, -0.53, 0);
    const cloakMat = new THREE.MeshStandardMaterial({ color: 0x2a4a5c, roughness: 0.95, side: THREE.DoubleSide });
    const cloak = new THREE.Mesh(cloakGeo, cloakMat);
    cloak.position.set(0, 0.33, 0.16);
    cloak.castShadow = true;
    torso.add(cloak); this.cloak = cloak;

    // ── glider (hidden until gliding) ──
    this.glider = buildGliderMesh(wingTex, { scale: 0.82 });
    this.glider.position.set(0, 2.15, -0.35);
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
    this.invuln = 0.7; this.timeSinceHurt = 0;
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
      this.attackHitDone = false; this.stats.swings++;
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

  // ── visual sync & procedural animation ──
  sync(dt, inp = null) {
    const root = this.root, body = this.body;
    root.position.set(this.pos.x, this.pos.y, this.pos.z);
    root.rotation.y = this.yaw;

    const sp = Math.hypot(this.hvx, this.hvz);
    const speedK = clamp(sp / PLAYER.SPRINT, 0, 1);
    const inpX = this.inpX;

    if (this.gliding) {
      this.glideT = damp(this.glideT, 1, 12, Math.max(dt, 0.001));
      this.bank = damp(this.bank, this.bank, 4, dt);
    } else {
      this.glideT = damp(this.glideT, 0, 14, Math.max(dt, 0.001));
      this.bank = damp(this.bank, 0, 8, Math.max(dt, 0.001));
    }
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
      this.glider.position.y = 2.05 + Math.sin(performance.now() * 0.003) * 0.03;
    }

    const restLeg = 0, restArm = 0;
    if (dt <= 0) { // teleport sync only
      this.legL.rotation.x = 0; this.legR.rotation.x = 0;
      this.armL.g.rotation.x = 0; this.armR.g.rotation.x = 0; this.armL.g.rotation.z = 0.08; this.armR.g.rotation.z = -0.08;
      this.torso.rotation.set(0, 0, 0); this.body.rotation.set(0, 0, 0); this.body.position.set(0, 0, 0);
      this.cloak.rotation.x = -0.12;
      return;
    }

    if (this.dead) {
      body.rotation.x = damp(body.rotation.x, 1.35, 8, dt);
      body.position.y = damp(body.position.y, -0.55, 8, dt);
      return;
    }

    if (this.rollT >= 0) {
      // forward somersault
      const k = 1 - this.rollT / 0.46;
      const e = smoothstep(0, 1, k);
      body.rotation.x = -TAU * e;
      body.rotation.y = 0;
      body.position.y = -0.45 * Math.sin(Math.PI * k) + 0.1;
      this.legL.rotation.x = 1.2 * Math.sin(Math.PI * k); this.legR.rotation.x = 1.2 * Math.sin(Math.PI * k);
      this.armL.g.rotation.x = -1.2 * Math.sin(Math.PI * k); this.armR.g.rotation.x = -1.2 * Math.sin(Math.PI * k);
      this.torso.rotation.y = 0;
      this.cloak.rotation.x = -0.9;
      return;
    }

    if (this.gliding) {
      body.rotation.x = damp(body.rotation.x, -1.02, 9, dt);
      body.rotation.y = 0;
      body.position.y = damp(body.position.y, 0.55, 8, dt);
      const t = performance.now() * 0.001;
      this.legL.rotation.x = damp(this.legL.rotation.x, 0.28 + Math.sin(t * 3.1) * 0.06, 8, dt);
      this.legR.rotation.x = damp(this.legR.rotation.x, 0.38 + Math.sin(t * 2.7 + 1) * 0.06, 8, dt);
      this.armL.g.rotation.x = damp(this.armL.g.rotation.x, -2.75, 10, dt); this.armL.g.rotation.z = 0.35;
      this.armR.g.rotation.x = damp(this.armR.g.rotation.x, -2.75, 10, dt); this.armR.g.rotation.z = -0.35;
      this.armL.el.rotation.x = 0.25; this.armR.el.rotation.x = 0.25;
      this.torso.rotation.y = damp(this.torso.rotation.y, -this.bank * 0.5, 6, dt);
      this.cloak.rotation.x = -1.35 + Math.sin(t * 9) * 0.08;
      return;
    }

    body.position.y = damp(body.position.y, 0, 14, dt);
    body.rotation.y = 0;

    // ── attack poses ──
    if (this.attackT >= 0) {
      const p = 1 - this.attackT / this.attackDur;
      const idx = this.attackIdx, sw = idx === 1 ? -1 : 1; // 0: R→L, 1: L→R, 2: overhead
      const e = (a, b, k) => lerp(a, b, smoothstep(0, 1, k));
      let ax, az, tw, lean = -0.2, turret = 0.5;
      if (idx === 2) {
        if (p < 0.36) { const k = p / 0.36; ax = e(-0.4, -3.0, k); az = 0; tw = e(0, 0.1, k); }
        else if (p < 0.62) { const k = (p - 0.36) / 0.26; ax = e(-3.0, -0.35, k); az = 0; tw = e(0.1, -0.15, k); lean = -0.38; }
        else { const k = (p - 0.62) / 0.38; ax = e(-0.35, -0.25, k); az = 0; tw = e(-0.15, 0, k); }
        this.armL.g.rotation.x = ax * 0.85; this.armL.g.rotation.z = 0.3;
      } else {
        if (p < 0.3) { const k = p / 0.3; ax = e(-0.3, -2.35, k); az = e(-0.1, -0.95 * sw, k); tw = e(0, -0.55 * sw, k); }
        else if (p < 0.6) { const k = (p - 0.3) / 0.3; ax = e(-2.35, -0.65, k); az = e(-0.95 * sw, 1.05 * sw, k); tw = e(-0.55, 0.6, k) * sw; lean = -0.28; }
        else { const k = (p - 0.6) / 0.4; ax = e(-0.65, -0.25, k); az = e(1.05 * sw, 0, k); tw = e(0.6 * sw, 0, k); }
        this.armL.g.rotation.x = -0.4 - Math.sin(Math.PI * p) * 0.5 * sw; this.armL.g.rotation.z = 0.25;
      }
      this.armR.g.rotation.x = ax; this.armR.g.rotation.z = az * 0.9;
      this.armR.el.rotation.x = 0.15;
      this.torso.rotation.y = tw;
      this.torso.rotation.x = lean * 0.35;
      body.rotation.x = damp(body.rotation.x, lean, 16, dt);
      const stride = Math.sin(Math.PI * p);
      this.legL.rotation.x = -0.3 * stride * sw; this.legR.rotation.x = 0.3 * stride * sw;
      this.cloak.rotation.x = -0.3 - stride * 0.4;
      return;
    }

    // ── airborne ──
    if (!this.grounded) {
      const rising = this.vy > 0;
      this.legL.rotation.x = damp(this.legL.rotation.x, rising ? 0.75 : 0.35, 10, dt);
      this.legR.rotation.x = damp(this.legR.rotation.x, rising ? -0.35 : 0.15, 10, dt);
      this.armL.g.rotation.x = damp(this.armL.g.rotation.x, -0.7, 8, dt); this.armL.g.rotation.z = 0.45;
      this.armR.g.rotation.x = damp(this.armR.g.rotation.x, -0.35, 8, dt); this.armR.g.rotation.z = -0.5;
      this.armL.el.rotation.x = 0.5; this.armR.el.rotation.x = 0.4;
      body.rotation.x = damp(body.rotation.x, -0.06, 8, dt);
      this.torso.rotation.y = damp(this.torso.rotation.y, 0, 10, dt);
      this.torso.rotation.x = 0;
      this.cloak.rotation.x = -0.5 - clamp(-this.vy * 0.06, 0, 0.7);
      return;
    }

    // ── on foot: idle / walk / run ──
    const moving = speedK > 0.04;
    this.runPhase += sp * dt * 1.62;
    const ph = this.runPhase;
    const swing = Math.sin(ph) * (0.35 + 0.5 * speedK);
    this.legL.rotation.x = damp(this.legL.rotation.x, swing, 18, dt);
    this.legR.rotation.x = damp(this.legR.rotation.x, -swing, 18, dt);
    this.armL.g.rotation.x = damp(this.armL.g.rotation.x, -swing * 0.8, 16, dt);
    this.armL.g.rotation.z = 0.1; this.armL.el.rotation.x = 0.45 + speedK * 0.4;
    this.armR.g.rotation.x = damp(this.armR.g.rotation.x, swing * 0.45 - 0.12, 14, dt);
    this.armR.g.rotation.z = -0.12; this.armR.el.rotation.x = 0.32;
    this.torso.rotation.y = damp(this.torso.rotation.y, moving ? Math.sin(ph) * 0.09 * speedK : 0, 12, dt);
    this.torso.rotation.x = 0;
    const breathe = Math.sin(performance.now() * 0.0016) * 0.012;
    body.position.y = damp(body.position.y, moving ? Math.abs(Math.sin(ph)) * 0.065 * speedK : 0, 20, dt) ;
    this.torso.position.y = 1.26 + (moving ? 0 : breathe);
    body.rotation.x = damp(body.rotation.x, -(moving ? 0.06 + 0.16 * speedK * (this.sprinting ? 1.25 : 1) : 0.0), 10, dt);
    this.cloak.rotation.x = damp(this.cloak.rotation.x, -(moving ? 0.18 + 0.7 * speedK + Math.sin(ph * 2) * 0.06 * speedK : 0.1 + breathe * 3), 10, dt);
    this.swingArms = swing;
  }
}
