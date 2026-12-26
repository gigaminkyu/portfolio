// Core simulation: player, boss AI, combat, destructible environment interplay, camera, poses, debug hooks.
import * as THREE from '../vendor/three.module.min.js';
import {
  clamp, lerp, damp, dampAngle, angleDelta, rand, randInt,
  easeOutCubic, easeInQuad, easeOutQuad, easeInOutQuad, TAU,
} from './util.js';
import { Arena } from './arena.js';
import { Effects } from './effects.js';
import { createPlayerRig, createBossRig } from './rigs.js';

const PLAYER_R = 0.42;
const ARENA_R = 16.7;
const BOSS_R = 1.55;
const PLAYER_MAX_HP = 100;
const STAMINA_MAX = 100;
const BOSS_MAX_HP = 1000;
const PLAYER_SPEED = 6.0;
const GRAVITY = 24;

const PILLAR_LEAP_RANGE = 2.15;   // distance from pillar centre to offer a wall-kick
const PILLAR_LEAP_COST = 18;
const ROLL_COST = 20;
const LIGHT_COST = 12;
const HEAVY_COST = 26;
const PARRY_COST = 14;
const VAULT_COST = 8;

const LIGHT_DMG = [14, 16, 24];
const LIGHT_POSTURE = [9, 10, 15];
const LIGHT_DUR = [0.36, 0.36, 0.56];
const LIGHT_HIT_T = [0.12, 0.12, 0.20];

export class Game {
  constructor({ scene, camera, hud, audio, tex }) {
    this.scene = scene;
    this.camera = camera;
    this.hud = hud;
    this.audio = audio;
    this.tex = tex;

    this.effects = new Effects(scene, tex);
    this.arena = new Arena(scene, tex, this.effects, audio);

    this.playerRig = createPlayerRig(tex);
    this.bossRig = createBossRig(tex);
    scene.add(this.playerRig.root, this.playerRig.shadow);
    scene.add(this.bossRig.root, this.bossRig.shadow);

    this.started = false;
    this.paused = false;
    this.over = false;
    this.victory = false;
    this.defeat = false;
    this.endShown = false;
    this.endT = 0;
    this.hitstop = 0;
    this.time = 0;
    this.menuTime = 0;
    this.fps = 0;
    this.frames = 0;
    this.lastAction = 'idle';
    this.lockOn = true;
    this.overview = false;
    this.camYaw = 0;
    this.camPitch = 0.24;
    this.camPos = new THREE.Vector3(0, 5, 19);
    this.camLook = new THREE.Vector3(0, 2, 5);
    this._camInit = false;
    this.camFov = 55;
    this.autoParryT = 0;
    this.bannerCd = 0;
    this.touchMode = false;
    this.input = { x: 0, y: 0, keys: { up: false, down: false, left: false, right: false } };

    this.player = {
      pos: new THREE.Vector3(0, 0, 9.6), yaw: Math.PI,
      y: 0, vy: 0, velX: 0, velZ: 0,
      hp: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP,
      stamina: STAMINA_MAX, maxStamina: STAMINA_MAX, estus: 3, estusMax: 3,
      state: 'idle', stateT: 0, combo: 0,
      buffer: null, bufferT: 0,
      rollDir: { x: 0, z: -1 }, iframe: false,
      attackIndex: 0, attackKind: 'light', hitTime: 0, dur: 0, attackHitDone: false,
      parryActive: false, parryDone: false,
      leapDir: { x: 0, z: -1 }, leapPillar: null,
      plungeDir: { x: 0, z: -1 },
      vault: null,
      knockDir: { x: 0, z: 1 }, knockSpeed: 0,
      speedBoost: 0, staminaDelay: 0, stepT: 0, ghostT: 0, flashT: 0, trailT: 0,
      healLeft: 0, healApplied: true, dead: false,
    };
    this.boss = {
      pos: new THREE.Vector3(0, 0, -4.6), yaw: 0,
      hp: BOSS_MAX_HP, maxHp: BOSS_MAX_HP, phase: 1,
      posture: 0, postureMax: 100, postureTimer: 0,
      state: 'idle', stateT: 0, stateDur: 0, cooldown: 2.4, lastAttack: '',
      atkDir: new THREE.Vector3(0, 0, 1), atkPoint: new THREE.Vector3(),
      wave: null, burning: false, burnTickT: 0, burnEmberAcc: 0, burnBannerShown: false,
      hitFlash: 0, walkPhase: 0, moveAmt: 0, chargeLocked: false,
      hitApplied: false, whirlTick: 0, whirlEnvDone: false, whirlEmberAcc: 0,
    };

    this.counters = this._zeroCounters();

    this._buildWarnings();
    this._resetPlayer();
    this._resetBoss();
    this.updateCamera(0.016);
  }

  _zeroCounters() {
    return {
      parryCount: 0, parryAttempts: 0, leapCount: 0, plungeCount: 0, vaultCount: 0, rollCount: 0,
      lightCount: 0, heavyCount: 0, hitCount: 0, dodgeCount: 0,
      pillarShatterCount: 0, crateBreakCount: 0, brazierToppleCount: 0, blockedCount: 0,
      bossStaggerCount: 0, phase2Count: 0, estusUsed: 0,
    };
  }

  // ================================================================ warnings
  _buildWarnings() {
    const add = (geo, color, opacity) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    // sweep sector: centred on local +Z (theta = -PI/2 in ring space before laying flat)
    this.sweepPivot = new THREE.Group(); this.scene.add(this.sweepPivot);
    this.sweepWarn = add(new THREE.RingGeometry(0.9, 5.25, 40, 1, -Math.PI / 2 - 1.3, 2.6), 0xff4a28, 0.2);
    this.sweepWarn.rotation.x = -Math.PI / 2; this.sweepWarn.position.y = 0.06; this.sweepWarn.renderOrder = 2;
    this.sweepPivot.add(this.sweepWarn); this.sweepPivot.visible = false;

    // slam circle
    this.slamWarn = new THREE.Group(); this.scene.add(this.slamWarn);
    const ring = add(new THREE.RingGeometry(0.9, 1.0, 56), 0xff4a28, 0.85);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.065; ring.renderOrder = 2; this.slamWarn.add(ring);
    const disc = add(new THREE.CircleGeometry(0.94, 48), 0xff3a20, 0.14);
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.058; disc.renderOrder = 1; this.slamWarn.add(disc);
    this.slamWarnRing = ring; this.slamWarnDisc = disc; this.slamWarn.visible = false;

    // charge lane
    this.lanePivot = new THREE.Group(); this.scene.add(this.lanePivot);
    const laneMat = new THREE.MeshBasicMaterial({ map: this.tex.lane, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.laneMat = laneMat;
    this.laneMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 15), laneMat);
    this.laneMesh.rotation.x = -Math.PI / 2; this.laneMesh.position.set(0, 0.06, 7.3); this.laneMesh.renderOrder = 2;
    this.lanePivot.add(this.laneMesh); this.lanePivot.visible = false;

    // whirlwind ring
    this.whirlWarn = new THREE.Group(); this.scene.add(this.whirlWarn);
    const wring = add(new THREE.RingGeometry(4.3, 4.6, 72), 0xff7a2a, 0.8);
    wring.rotation.x = -Math.PI / 2; wring.position.y = 0.065; wring.renderOrder = 2; this.whirlWarn.add(wring);
    const wdisc = add(new THREE.CircleGeometry(4.4, 56), 0xff5a20, 0.1);
    wdisc.rotation.x = -Math.PI / 2; wdisc.position.y = 0.056; wdisc.renderOrder = 1; this.whirlWarn.add(wdisc);
    this.whirlWarnRing = wring; this.whirlWarnDisc = wdisc; this.whirlWarn.visible = false;

    // lock-on reticle
    this.reticle = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.ring, color: 0xf5d68c, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.reticle.scale.set(1.0, 1.0, 1); this.reticle.renderOrder = 12; this.reticle.visible = false;
    this.scene.add(this.reticle);
  }

  _hideWarnings() {
    this.sweepPivot.visible = false; this.slamWarn.visible = false;
    this.lanePivot.visible = false; this.whirlWarn.visible = false;
  }

  updateWarnings(dt) {
    const b = this.boss, t = this.time;
    const pulse = 0.55 + 0.45 * Math.sin(t * 21);
    const show = (obj, st) => { obj.visible = b.state === st && !this.overview; };
    show(this.sweepPivot, 'sweep_tele');
    show(this.slamWarn, 'slam_tele');
    show(this.lanePivot, 'charge_tele');
    show(this.whirlWarn, 'whirl_tele');

    if (this.sweepPivot.visible) {
      const k = clamp(b.stateT / b.stateDur, 0, 1);
      this.sweepPivot.position.set(b.pos.x, 0, b.pos.z); this.sweepPivot.rotation.y = b.yaw;
      this.sweepWarn.material.opacity = (0.12 + 0.14 * pulse) * (0.35 + 0.65 * k);
    }
    if (this.slamWarn.visible) {
      const k = clamp(b.stateT / b.stateDur, 0, 1);
      const r = 0.3 + 2.3 * easeOutQuad(k);
      this.slamWarn.position.set(b.atkPoint.x, 0, b.atkPoint.z);
      this.slamWarn.scale.set(r, 1, r);
      this.slamWarnRing.material.opacity = (0.55 + 0.4 * pulse) * (0.4 + 0.6 * k);
      this.slamWarnDisc.material.opacity = 0.1 + 0.1 * k;
    }
    if (this.lanePivot.visible) {
      const k = clamp(b.stateT / b.stateDur, 0, 1);
      this.lanePivot.position.set(b.pos.x, 0, b.pos.z);
      this.lanePivot.rotation.y = Math.atan2(b.atkDir.x, b.atkDir.z);
      this.laneMat.opacity = (0.4 + 0.35 * pulse) * (0.4 + 0.6 * k);
      this.tex.lane.offset.y -= dt * 1.6;
    }
    if (this.whirlWarn.visible) {
      const k = clamp(b.stateT / b.stateDur, 0, 1);
      this.whirlWarn.position.set(b.pos.x, 0, b.pos.z);
      const sc = 0.45 + 0.55 * easeOutQuad(k);
      this.whirlWarn.scale.set(sc, 1, sc);
      this.whirlWarnRing.material.opacity = (0.45 + 0.4 * pulse) * (0.4 + 0.6 * k);
      this.whirlWarnDisc.material.opacity = 0.08 + 0.08 * k;
    }
    // reticle
    if (this.lockOn && this.started && !this.overview && b.state !== 'dead') {
      this.reticle.visible = true;
      this.reticle.position.set(b.pos.x, 3.3 + Math.sin(t * 2.6) * 0.1, b.pos.z);
      const s = 0.95 + 0.1 * Math.sin(t * 5);
      this.reticle.scale.set(s, s, 1);
      this.reticle.material.rotation += dt * 0.8;
    } else {
      this.reticle.visible = false;
    }
  }

  // ================================================================ lifecycle
  _ensureStarted() {
    if (this.started) return;
    this.started = true;
    this.hud.setStart(false);
    this.hud.resetTransient();
    this.boss.cooldown = Math.max(this.boss.cooldown, 2.2);
    if (this.audio) this.audio.init();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.audio.init();
    this.hud.setStart(false);
    this.hud.resetTransient();
    this.hud.banner('THE PILLAR WARDEN', '기둥의 파수꾼 — KEEPER OF THE BROKEN HALL', 'bone', 2.8);
    this.boss.cooldown = 2.6;
    this.lastAction = 'started';
    this._camInit = false;
  }

  reset() {
    this.arena.reset();
    this.effects.clear();
    this._resetPlayer();
    this._resetBoss();
    this._hideWarnings();
    this.time = 0; this.hitstop = 0; this.autoParryT = 0; this.bannerCd = 0;
    this.over = false; this.victory = false; this.defeat = false; this.endShown = false; this.endT = 0;
    this.counters = this._zeroCounters();
    this.lastAction = 'reset';
    this.lockOn = true;
    this.camYaw = 0; this.camPitch = this.touchMode ? 0.32 : 0.24;
    this._camInit = false;
    this.input.x = 0; this.input.y = 0;
    for (const k in this.input.keys) this.input.keys[k] = false;
    this.hud.setEnd(null);
    this.hud.resetTransient();
  }

  _resetPlayer() {
    const p = this.player;
    p.pos.set(0, 0, 9.6); p.yaw = Math.PI;
    p.y = 0; p.vy = 0; p.velX = 0; p.velZ = 0;
    p.hp = p.maxHp; p.stamina = p.maxStamina; p.estus = p.estusMax;
    p.state = 'idle'; p.stateT = 0; p.combo = 0;
    p.buffer = null; p.bufferT = 0; p.iframe = false;
    p.rollDir = { x: 0, z: -1 }; p.attackIndex = 0; p.attackKind = 'light'; p.hitTime = 0; p.dur = 0; p.attackHitDone = false;
    p.parryActive = false; p.parryDone = false;
    p.leapDir = { x: 0, z: -1 }; p.leapPillar = null; p.plungeDir = { x: 0, z: -1 }; p.vault = null;
    p.knockDir = { x: 0, z: 1 }; p.knockSpeed = 0;
    p.speedBoost = 0; p.staminaDelay = 0; p.stepT = 0; p.ghostT = 0; p.flashT = 0; p.trailT = 0;
    p.healLeft = 0; p.healApplied = true; p.dead = false;
  }

  _resetBoss() {
    const b = this.boss;
    b.pos.set(0, 0, -4.6); b.yaw = 0;
    b.hp = b.maxHp; b.phase = 1; b.posture = 0; b.postureTimer = 0;
    b.state = 'idle'; b.stateT = 0; b.stateDur = 0; b.cooldown = 2.4; b.lastAttack = '';
    b.atkDir.set(0, 0, 1); b.atkPoint.set(0, 0, 0);
    b.wave = null; b.burning = false; b.burnTickT = 0; b.burnEmberAcc = 0; b.burnBannerShown = false;
    b.hitFlash = 0; b.walkPhase = 0; b.moveAmt = 0; b.chargeLocked = false;
    b.hitApplied = false; b.whirlTick = 0; b.whirlEnvDone = false; b.whirlEmberAcc = 0;
  }

  _resetActorTransient() {
    const p = this.player, b = this.boss;
    this.hitstop = 0; this.autoParryT = 0;
    p.state = 'idle'; p.stateT = 0; p.y = 0; p.vy = 0; p.velX = 0; p.velZ = 0;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.iframe = false; p.parryActive = false;
    p.speedBoost = 0; p.healLeft = 0; p.vault = null; p.leapPillar = null;
    b.state = 'idle'; b.stateT = 0; b.stateDur = 0; b.cooldown = 2.0; b.wave = null;
    b.burning = false; b.chargeLocked = false; b.hitApplied = false; b.atkPoint.set(b.pos.x, 0, b.pos.z);
    this._hideWarnings();
  }

  setTimeScale() { /* reserved */ }

  // ================================================================ input helpers
  _moveVector() {
    const ix = this.input.x, iy = this.input.y;
    if (Math.abs(ix) < 0.01 && Math.abs(iy) < 0.01) return { x: 0, z: 0 };
    const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw), rightZ = -Math.sin(this.camYaw);
    let dx = fwdX * iy + rightX * ix;
    let dz = fwdZ * iy + rightZ * ix;
    const l = Math.hypot(dx, dz);
    if (l > 1) { dx /= l; dz /= l; }
    return { x: dx, z: dz };
  }

  toggleLock() {
    if (!this.started || this.player.dead) return;
    this.lockOn = !this.lockOn;
    this.lastAction = this.lockOn ? 'lock_on' : 'lock_off';
  }

  // ================================================================ context action (leap / vault / roll)
  getContextAction() {
    const p = this.player;
    if (!(p.state === 'idle' || p.state === 'run')) return { type: null };
    const mv = this._moveVector();
    const hasInput = Math.hypot(mv.x, mv.z) > 0.15;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    // 1. intact pillar ahead → pillar leap
    let best = null, bestD = 1e9;
    for (const pillar of this.arena.pillars) {
      if (!pillar.intact) continue;
      const dx = pillar.x - p.pos.x, dz = pillar.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > PILLAR_LEAP_RANGE) continue;
      const nx = dx / d, nz = dz / d;
      const align = hasInput ? (mv.x * nx + mv.z * nz) : (fx * nx + fz * nz);
      if (align > 0.3 && d < bestD) { bestD = d; best = pillar; }
    }
    if (best) return { type: 'leap', pillar: best };
    // 2. low obstacle ahead (broken pillar stub, crate, barrel) → vault
    best = null; bestD = 1e9;
    for (const o of this.arena.lowObstacles()) {
      const dx = o.x - p.pos.x, dz = o.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > o.r + 0.95) continue;
      const nx = dx / d, nz = dz / d;
      const align = hasInput ? (mv.x * nx + mv.z * nz) : (fx * nx + fz * nz);
      if (align > 0.32 && d < bestD) { bestD = d; best = o; }
    }
    if (best) return { type: 'vault', obs: best };
    return { type: 'roll' };
  }

  // ================================================================ player actions
  _stamina(cost) {
    const p = this.player;
    if (p.stamina <= 0.5) { this.audio.noStamina(); return false; }
    p.stamina = Math.max(0, p.stamina - cost);
    p.staminaDelay = 0.55;
    return true;
  }

  _faceBossOrMove() {
    const p = this.player, b = this.boss;
    if (this.lockOn && b.state !== 'dead') {
      p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    } else {
      const mv = this._moveVector();
      if (Math.hypot(mv.x, mv.z) > 0.1) p.yaw = Math.atan2(mv.x, mv.z);
    }
  }

  startLight(idx, forced = false) {
    const p = this.player;
    if (!forced && p.stamina <= 0.5) { this.audio.noStamina(); return false; }
    if (!forced) this._stamina(LIGHT_COST);
    this._faceBossOrMove();
    p.state = 'attack'; p.stateT = 0; p.attackIndex = idx; p.attackKind = 'light';
    p.dur = LIGHT_DUR[idx - 1]; p.hitTime = LIGHT_HIT_T[idx - 1]; p.attackHitDone = false;
    p.combo = idx; p.buffer = null; p.bufferT = 0;
    this.counters.lightCount++;
    this.lastAction = 'attack_light';
    this.audio.swing(idx === 3);
    return true;
  }

  startHeavy(forced = false) {
    const p = this.player;
    if (!forced && p.stamina <= 0.5) { this.audio.noStamina(); return false; }
    if (!forced) this._stamina(HEAVY_COST);
    this._faceBossOrMove();
    p.state = 'heavy'; p.stateT = 0; p.attackKind = 'heavy';
    p.dur = 0.62; p.hitTime = 0.32; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0;
    this.counters.heavyCount++;
    this.lastAction = 'attack_heavy';
    this.audio.swing(true);
    return true;
  }

  startParry() {
    const p = this.player;
    if (p.stamina <= 0.5) { this.audio.noStamina(); return false; }
    this._stamina(PARRY_COST);
    this._faceBossOrMove();
    p.state = 'parry'; p.stateT = 0; p.dur = 0.38; p.parryActive = false; p.parryDone = false;
    p.buffer = null; p.bufferT = 0;
    this.counters.parryAttempts++;
    this.lastAction = 'parry_attempt';
    return true;
  }

  startRoll(dir) {
    const p = this.player;
    if (!this._stamina(ROLL_COST)) return false;
    const l = Math.hypot(dir.x, dir.z) || 1;
    p.rollDir = { x: dir.x / l, z: dir.z / l };
    p.state = 'roll'; p.stateT = 0; p.dur = 0.42; p.y = 0; p.vy = 0;
    p.buffer = null; p.bufferT = 0; p.ghostT = 0;
    p.yaw = Math.atan2(p.rollDir.x, p.rollDir.z);
    this.counters.rollCount++;
    this.lastAction = 'roll';
    this.audio.roll();
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.15, p.pos.z), { count: 4, spread: 0.3, up: 0.5, size: 0.8, life: 0.5, alpha: 0.25, dir: p.rollDir, speed: 1.2 });
    return true;
  }

  startLeap(pillar) {
    const p = this.player;
    if (!this._stamina(PILLAR_LEAP_COST)) return false;
    let dx = p.pos.x - pillar.x, dz = p.pos.z - pillar.z;
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    p.leapDir = { x: dx, z: dz }; p.leapPillar = pillar;
    p.state = 'leap'; p.stateT = 0; p.y = Math.max(p.y, 0.02); p.vy = 9.6;
    p.yaw = Math.atan2(dx, dz);
    p.buffer = null; p.bufferT = 0;
    this.counters.leapCount++;
    this.lastAction = 'pillar_leap';
    this.audio.leap();
    // kick-off dust & gold sparks where the boot meets the stone
    const cx = pillar.x + dx * 0.66, cz = pillar.z + dz * 0.66;
    this.effects.dust(new THREE.Vector3(cx, 0.8, cz), { count: 5, spread: 0.3, up: 0.6, size: 0.9, life: 0.5, alpha: 0.35, dir: { x: dx, z: dz }, speed: 1.8 });
    this.effects.sparks(new THREE.Vector3(cx, 1.2, cz), { count: 10, color: 0xffc062, speed: 5, life: 0.35, size: 0.16, gravity: 10, coneDir: { x: dx, z: dz }, coneSpread: 0.9, up: 1.5 });
    this.effects.shockwave({ x: pillar.x, z: pillar.z, r0: 0.5, r1: 1.9, dur: 0.3, color: 0xffcf80, opacity: 0.6 });
    return true;
  }

  startVault(obs) {
    const p = this.player;
    if (!this._stamina(VAULT_COST)) return false;
    let dx = obs.x - p.pos.x, dz = obs.z - p.pos.z;
    const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    const tx = obs.x + dx * (obs.r + 0.95), tz = obs.z + dz * (obs.r + 0.95);
    p.vault = { sx: p.pos.x, sz: p.pos.z, tx, tz, dur: 0.5, peak: obs.h + 0.62, dir: { x: dx, z: dz } };
    p.state = 'vault'; p.stateT = 0; p.y = 0; p.vy = 0;
    p.yaw = Math.atan2(dx, dz);
    p.buffer = null; p.bufferT = 0;
    this.counters.vaultCount++;
    this.lastAction = 'vault';
    this.audio.vault();
    return true;
  }

  tryEstus() {
    const p = this.player;
    if (!(p.state === 'idle' || p.state === 'run')) return false;
    if (p.estus <= 0) { this.audio.noStamina(); return false; }
    if (p.hp >= p.maxHp) return false;
    p.state = 'estus'; p.stateT = 0; p.dur = 0.55;
    p.estus--; p.healLeft = 45; p.healApplied = false;
    p.buffer = null; p.bufferT = 0;
    this.counters.estusUsed++;
    this.lastAction = 'estus';
    this.audio.estus();
    this.effects.sparks(new THREE.Vector3(p.pos.x, 1.3, p.pos.z), { count: 14, color: 0xf0cf7a, speed: 2.2, life: 0.7, size: 0.16, gravity: -1.5, up: 2.2 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 1.4, p.pos.z), { size: 2.6, life: 0.5, color: 0xffd98a, o0: 0.7 });
    return true;
  }

  tryLight() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (p.state === 'leap') return this.doPlunge();
    if (p.state === 'plunge' || p.state === 'vault' || p.state === 'hurt' || p.state === 'knock' || p.state === 'parry_success' || p.state === 'estus') return false;
    p.buffer = { type: 'light' }; p.bufferT = 0.32;
    if (p.state === 'attack') {
      const canChain = p.attackIndex < 3 && p.stateT >= p.hitTime + 0.04 && p.stateT < p.dur - 0.03;
      if (canChain) { return this.startLight(p.attackIndex + 1); }
      if (p.attackIndex === 3 && p.stateT >= p.hitTime + 0.16) { return this.startLight(1); }
      return true;
    }
    if (p.state === 'heavy') { if (p.stateT >= p.hitTime + 0.08 && p.stateT < p.dur - 0.03) return this.startLight(1); return true; }
    if (p.state === 'idle' || p.state === 'run') return this.startLight(1);
    return true; // buffered through roll etc.
  }

  tryHeavy() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (p.state !== 'idle' && p.state !== 'run') {
      if (p.state !== 'roll' && p.state !== 'attack' && p.state !== 'parry') return false;
      p.buffer = { type: 'heavy' }; p.bufferT = 0.32;
      return true;
    }
    return this.startHeavy();
  }

  tryParry() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (p.state !== 'idle' && p.state !== 'run') {
      if (p.state === 'roll' || p.state === 'attack') { p.buffer = { type: 'parry' }; p.bufferT = 0.3; return true; }
      return false;
    }
    return this.startParry();
  }

  tryContext() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (p.state === 'leap') return this.doPlunge();
    if (p.state !== 'idle' && p.state !== 'run') {
      if (p.state === 'roll' && p.stateT > 0.28) { p.buffer = { type: 'context' }; p.bufferT = 0.22; }
      return false;
    }
    return this._doContext();
  }

  _doContext() {
    const p = this.player;
    const ctx = this.getContextAction();
    if (ctx.type === 'leap') return this.startLeap(ctx.pillar);
    if (ctx.type === 'vault') return this.startVault(ctx.obs);
    const mv = this._moveVector();
    let dir = { x: mv.x, z: mv.z };
    if (Math.hypot(dir.x, dir.z) < 0.1) dir = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    return this.startRoll(dir);
  }

  _tryConsumeBuffer() {
    const p = this.player;
    const buf = p.buffer;
    if (!buf) return;
    if (!(p.state === 'idle' || p.state === 'run')) return;
    p.buffer = null; p.bufferT = 0;
    if (buf.type === 'light') this.startLight(1);
    else if (buf.type === 'heavy') this.startHeavy();
    else if (buf.type === 'parry') this.startParry();
    else if (buf.type === 'context') this._doContext();
  }

  doPlunge() {
    const p = this.player, b = this.boss;
    if (p.state !== 'leap' || p.y < 0.2 || p.dead) return false;
    p.state = 'plunge'; p.stateT = 0; p.vy = -13.5; p.trailT = 0;
    let dx, dz;
    if (this.lockOn && b.state !== 'dead') { dx = b.pos.x - p.pos.x; dz = b.pos.z - p.pos.z; }
    else { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); }
    const l = Math.hypot(dx, dz) || 1;
    p.plungeDir = { x: dx / l, z: dz / l };
    p.yaw = Math.atan2(dx / l, dz / l);
    this.lastAction = 'plunge';
    this.audio.swing(true);
    return true;
  }

  _landPlunge() {
    const p = this.player, b = this.boss;
    p.y = 0; p.vy = 0;
    p.state = 'recover'; p.stateT = 0; p.dur = 0.32; p.combo = 0;
    this.counters.plungeCount++;
    // ---- AoE vs boss
    const bd = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    let hitBoss = false;
    if (b.state !== 'dead' && bd < 4.6) {
      hitBoss = true;
      let dmg = 60; // 2.5x the 3rd-hit light attack (24)
      if (b.state === 'stagger') dmg *= 1.5;
      this.damageBoss(Math.round(dmg), 40, 'plunge');
      this.effects.sparks(new THREE.Vector3(b.pos.x - (b.pos.x - p.pos.x) * 0.4, 2.0, b.pos.z - (b.pos.z - p.pos.z) * 0.4), { count: 26, color: 0xffd27a, speed: 10, life: 0.55, size: 0.26, up: 3.2 });
    }
    // ---- AoE vs environment
    const arena = this.arena;
    for (const pl of arena.pillars) {
      if (pl.intact && Math.hypot(pl.x - p.pos.x, pl.z - p.pos.z) < 2.9) {
        const dx = pl.x - p.pos.x, dz = pl.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
        arena.damagePillar(pl, 1, { x: dx / l, z: dz / l });
      }
    }
    for (const c of arena.crates) {
      if (c.alive && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 2.8) {
        const dx = c.x - p.pos.x, dz = c.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
        arena.breakCrate(c, { x: dx / l, z: dz / l });
      }
    }
    for (const bz of arena.braziers) {
      if (bz.state === 'upright' && Math.hypot(bz.x0 - p.pos.x, bz.z0 - p.pos.z) < 2.3) {
        const dx = bz.x0 - p.pos.x, dz = bz.z0 - p.pos.z, l = Math.hypot(dx, dz) || 1;
        arena.toppleBrazier(bz, { x: dx / l, z: dz / l });
      }
    }
    // ---- impact VFX
    this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.5, r1: 5.2, dur: 0.5, color: 0xffd08a, opacity: 0.95 });
    this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.3, r1: 3.2, dur: 0.34, color: 0xfff2cc, opacity: 0.8 });
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.25, p.pos.z), { count: 16, spread: 1.6, up: 1.4, size: 2.2, life: 1.0, alpha: 0.45, speed: 4.0 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 0.6, p.pos.z), { size: 5.5, life: 0.25, color: 0xffe0a8, o0: 0.9 });
    this.effects.sparks(new THREE.Vector3(p.pos.x, 0.4, p.pos.z), { count: 22, color: 0xffd27a, speed: 9, life: 0.45, size: 0.22, up: 3.5 });
    this.effects.shake(0.8);
    this.hitstop = Math.max(this.hitstop, 0.1);
    this.audio.plunge();
    if (hitBoss) this.counters.hitCount++;
    this.lastAction = 'plunge_hit';
  }

  // ================================================================ melee resolution
  resolveMelee(heavy, index) {
    const p = this.player, b = this.boss, arena = this.arena;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const reach = heavy ? 3.1 : (index === 3 ? 2.9 : 2.5);
    const spread = heavy ? 0.95 : (index === 3 ? 1.25 : 1.0);
    // slash VFX
    const tilt = heavy ? 0.4 : (index === 3 ? 0.45 : (index === 2 ? 0.18 : -0.14));
    this.effects.slash({
      x: p.pos.x + fx * 1.25, y: 1.12, z: p.pos.z + fz * 1.25, yaw: p.yaw,
      size: heavy ? 3.8 : (index === 3 ? 3.6 : 3.0), dur: heavy ? 0.26 : 0.2,
      color: heavy ? 0xffdf9c : 0xfff1d2, tilt, sweep: 0.7,
    });
    this.effects.glow(new THREE.Vector3(p.pos.x + fx * 1.4, 1.15, p.pos.z + fz * 1.4), { size: heavy ? 2.6 : 1.8, life: 0.16, color: 0xffe2ac, o0: 0.45 });
    let hitSomething = false;

    // ---- boss
    if (b.state !== 'dead') {
      const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz);
      const diff = Math.abs(angleDelta(bearing, p.yaw));
      if (d < reach + BOSS_R && diff < spread + 0.25) {
        let dmg = heavy ? 38 : LIGHT_DMG[index - 1];
        const posture = heavy ? 18 : LIGHT_POSTURE[index - 1];
        if (b.state === 'stagger') dmg *= 1.5;
        dmg = Math.round(dmg);
        const cp = new THREE.Vector3(p.pos.x + fx * Math.min(d, 3.2), 2.0, p.pos.z + fz * Math.min(d, 3.2));
        this.damageBoss(dmg, posture, heavy || index === 3 ? 'heavy' : 'light');
        this.effects.sparks(cp, { count: heavy ? 20 : (index === 3 ? 16 : 10), color: 0xffc46a, speed: heavy ? 9 : 7, life: 0.4, size: heavy ? 0.24 : 0.18, gravity: 14, coneDir: { x: fx, z: fz }, coneSpread: 1.0, up: 1.6 });
        this.effects.sparks(cp, { count: heavy ? 6 : 3, color: 0xfff4d8, speed: 4, life: 0.22, size: 0.16, gravity: 4 });
        this.effects.glow(cp, { size: heavy ? 3.2 : 2.0, life: 0.16, color: 0xffd590, o0: 0.75 });
        if (heavy) this.audio.heavyHit(); else this.audio.hit(index === 3);
        this.hitstop = Math.max(this.hitstop, heavy ? 0.075 : (index === 3 ? 0.06 : 0.04));
        this.effects.shake(heavy ? 0.32 : 0.14);
        this.counters.hitCount++;
        this.lastAction = 'boss_hit';
        hitSomething = true;
      }
    }
    // ---- environment: pillars
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const dx = pl.x - p.pos.x, dz = pl.z - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < reach + pl.colliderR + 0.1 && diff < spread + 0.35) {
        const nx = dx / (d || 1), nz = dz / (d || 1);
        const res = arena.damagePillar(pl, heavy ? 2 : 1, { x: nx, z: nz });
        if (res) {
          this.effects.shake(res === 'shattered' ? 0.4 : 0.16);
          hitSomething = true;
        }
      }
    }
    // ---- crates & barrels
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < reach + c.colliderR + 0.1 && diff < spread + 0.35) {
        arena.breakCrate(c, { x: dx / (d || 1), z: dz / (d || 1) });
        this.effects.shake(0.18);
        hitSomething = true;
      }
    }
    // ---- braziers
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const dx = bz.x0 - p.pos.x, dz = bz.z0 - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < reach + 0.8 && diff < spread + 0.35) {
        arena.toppleBrazier(bz, { x: dx / (d || 1), z: dz / (d || 1) });
        this.effects.shake(0.14);
        hitSomething = true;
      }
    }
    return hitSomething;
  }

  // ================================================================ boss damage / state helpers
  setBossState(s, dur = 0) {
    const b = this.boss;
    b.state = s; b.stateT = 0; b.stateDur = dur; b.hitApplied = false;
    if (s === 'charge_go') { b.chargeDist = 0; b.chargeHitPlayer = false; }
    if (s === 'whirl_spin') { b.whirlTick = 0; b.whirlEnvDone = false; b.whirlEmberAcc = 0; }
  }

  damageBoss(amount, posture, source) {
    const b = this.boss;
    if (b.state === 'dead') return;
    b.hp = Math.max(0, b.hp - amount);
    b.hitFlash = 1;
    b.postureTimer = 0;
    if (posture > 0) this.addBossPosture(posture);
    if (b.hp <= 0) { this.killBoss(); return; }
    if (b.phase === 1 && b.hp <= b.maxHp * 0.5) this.enterPhase2();
  }

  addBossPosture(v) {
    const b = this.boss;
    if (b.state === 'dead' || b.state === 'stagger' || b.state === 'stunned') return;
    b.posture = Math.min(b.postureMax, b.posture + v);
    b.postureTimer = 0;
    if (b.posture >= b.postureMax) this.enterBossStagger();
  }

  enterBossStagger() {
    const b = this.boss;
    if (b.state === 'dead' || b.state === 'stagger') return;
    this.setBossState('stagger', 2.6);
    b.posture = b.postureMax;
    this._hideWarnings();
    this.counters.bossStaggerCount++;
    this.lastAction = 'stagger';
    this.audio.stagger();
    this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 1.2, r1: 6.5, dur: 0.55, color: 0xffd27a, opacity: 0.9 });
    this.effects.dust(new THREE.Vector3(b.pos.x, 1.0, b.pos.z), { count: 12, spread: 1.6, up: 1.0, size: 2.4, life: 1.0, alpha: 0.4, speed: 3.5 });
    this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 7, life: 0.32, color: 0xffd88a, o0: 0.8 });
    this.effects.shake(0.45);
    this.announce('STAGGER', '체간 붕괴 — 지금 베어라', 'gold', 1.6, true, true);
  }

  enterPhase2() {
    const b = this.boss;
    if (b.phase >= 2) return;
    b.phase = 2;
    this.counters.phase2Count++;
    this.lastAction = 'phase2';
    this._hideWarnings();
    this.setBossState('idle', 0); b.cooldown = 0.9;
    this.audio.roar();
    this.effects.shake(0.55);
    this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 0.8, r1: 8.5, dur: 0.7, color: 0xff7a2a, opacity: 1 });
    this.effects.sparks(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { count: 40, color: 0xff8a3a, speed: 10, life: 0.7, size: 0.26, up: 4 });
    this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 10, life: 0.45, color: 0xff8a3a, o0: 0.9 });
    this.announce('EMBER UNBOUND', '제2형태 — 화염의 기둥', 'red', 1.9, true, true);
  }

  killBoss() {
    const b = this.boss;
    b.hp = 0; b.state = 'dead'; b.stateT = 0; b.stateDur = 0; b.wave = null; b.burning = false;
    this._hideWarnings();
    this.over = true; this.victory = true; this.defeat = false; this.endT = 2.3; this.endShown = false;
    this.lockOn = false;
    this.lastAction = 'boss_defeated';
    this.hitstop = Math.max(this.hitstop, 0.15);
    this.audio.victory();
    this.audio.roar();
    this.effects.shake(0.7);
    this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 1.0, r1: 9, dur: 0.8, color: 0xffd27a, opacity: 1 });
    this.effects.sparks(new THREE.Vector3(b.pos.x, 2.6, b.pos.z), { count: 46, color: 0xffce7a, speed: 10, life: 0.9, size: 0.28, up: 4 });
    this.effects.dust(new THREE.Vector3(b.pos.x, 1.2, b.pos.z), { count: 16, spread: 2.0, up: 1.4, size: 3.0, life: 1.4, alpha: 0.45, speed: 4 });
    this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 12, life: 0.5, color: 0xffe2a8, o0: 1 });
    this.hud.banner('WARDEN FELLED', '기둥의 파수꾼이 무너진다', 'gold', 2.6, false);
    this.bannerCd = 2.6;
  }

  playerDie() {
    const p = this.player, b = this.boss;
    p.hp = 0; p.state = 'dead'; p.stateT = 0; p.dead = true; p.y = 0; p.vy = 0;
    this.over = true; this.defeat = true; this.endT = 1.5; this.endShown = false;
    this.setBossState('idle', 0); b.cooldown = 999; b.wave = null;
    this._hideWarnings();
    this.lastAction = 'player_defeated';
    this.audio.defeat();
    this.effects.shake(0.5);
    this.hud.hurt(1);
    this.hud.banner('YOU DIED', '아직 쓰러지지 않았다', 'red', 2.0, false);
    this.bannerCd = 2.0;
  }

  announce(main, sub, kind, dur, small = false, force = false) {
    if (!force && this.bannerCd > 0) return;
    this.hud.banner(main, sub, kind, dur, small);
    this.bannerCd = dur;
  }

  // ================================================================ boss attacking player
  bossAttackPlayer(dmg, dir, knock = 0.3, opts = {}) {
    const p = this.player;
    if (p.dead || p.state === 'dead') return 'none';
    // armed auto-parry (debug / capture hook)
    if (opts.parryable && this.autoParryT > 0) {
      this.autoParryT = 0;
      this.onParrySuccess();
      return 'parried';
    }
    // active parry window
    if (opts.parryable && p.state === 'parry' && p.parryActive && !p.parryDone) {
      this.onParrySuccess();
      return 'parried';
    }
    // i-frames during roll (and airborne leap/plunge)
    if (p.iframe || p.state === 'leap' || p.state === 'plunge') {
      this.counters.dodgeCount++;
      this.lastAction = 'dodge';
      return 'dodged';
    }
    // ---- hit lands
    p.hp = Math.max(0, p.hp - dmg);
    p.flashT = 0.25;
    this.hud.hurt(0.9);
    this.audio.playerHurt();
    this.effects.shake(0.45);
    this.effects.sparks(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { count: 12, color: 0xd94a3a, speed: 6, life: 0.4, size: 0.2, up: 2 });
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.4, p.pos.z), { count: 4, spread: 0.4, up: 0.6, size: 0.9, life: 0.5, alpha: 0.3 });
    const l = Math.hypot(dir.x, dir.z) || 1;
    p.knockDir = { x: dir.x / l, z: dir.z / l };
    if (opts.heavyKnock) {
      p.state = 'knock'; p.stateT = 0; p.dur = 0.7; p.knockSpeed = 9; p.y = 0; p.vy = 0;
    } else {
      p.state = 'hurt'; p.stateT = 0; p.dur = 0.34; p.knockSpeed = knock * 7;
    }
    p.buffer = null; p.bufferT = 0; p.iframe = false; p.parryActive = false; p.vault = null;
    this.lastAction = 'player_hit';
    this.hitstop = Math.max(this.hitstop, 0.03);
    if (p.hp <= 0) this.playerDie();
    return 'hit';
  }

  onParrySuccess() {
    const p = this.player, b = this.boss;
    this.counters.parryCount++;
    this.lastAction = 'parry';
    this.hitstop = Math.max(this.hitstop, 0.12);
    this.effects.shake(0.28);
    p.state = 'parry_success'; p.stateT = 0; p.dur = 0.45; p.parryActive = false; p.parryDone = true; p.iframe = false;
    p.stamina = Math.min(p.maxStamina, p.stamina + 14);
    // metal sparks at the blade crossing
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const cp = new THREE.Vector3(p.pos.x + fx * 0.85, 1.35, p.pos.z + fz * 0.85);
    this.effects.sparks(cp, { count: 34, color: 0xfff0c4, speed: 11, life: 0.5, size: 0.26, gravity: 12, up: 2 });
    this.effects.sparks(cp, { count: 12, color: 0xffc466, speed: 6, life: 0.36, size: 0.2, gravity: 8 });
    this.effects.glow(cp, { size: 4.2, life: 0.22, color: 0xfff2cc, o0: 1 });
    this.effects.shockwave({ x: p.pos.x + fx * 0.6, z: p.pos.z + fz * 0.6, r0: 0.3, r1: 2.0, dur: 0.28, color: 0xfff0c0, opacity: 0.85 });
    this.audio.parry();
    // boss recoils, posture surges
    if (b.state !== 'dead') {
      b.postureTimer = 0;
      if (b.state !== 'stagger' && b.state !== 'stunned') b.posture = Math.min(b.postureMax, b.posture + 50);
      if (b.posture >= b.postureMax) {
        this.enterBossStagger();
      } else {
        this.setBossState('recover', 0.6);
        this.effects.sparks(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { count: 16, color: 0xffd27a, speed: 7, life: 0.4, size: 0.22, up: 1 });
      }
    }
    this.announce('PARRY', '금속이 부딪혔다', 'gold', 0.95, true, true);
  }

  // ================================================================ boss AI
  chooseBossAttack() {
    const b = this.boss, p = this.player;
    const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    const opts = [];
    if (d < 5.8) opts.push(['sweep', 3.0]);
    if (d < 10.5) opts.push(['slam', 3.0]);
    opts.push(['charge', d > 3.8 ? 2.6 : 1.0]);
    if (b.phase === 2 && d < 7.0) opts.push(['whirl', b.lastAttack === 'whirl' ? 0 : 3.4]);
    let pool = opts.filter((o) => o[0] !== b.lastAttack && o[1] > 0);
    if (!pool.length) pool = opts.filter((o) => o[1] > 0);
    let total = 0; for (const o of pool) total += o[1];
    let r = Math.random() * total, pickName = pool[0][0];
    for (const o of pool) { r -= o[1]; if (r <= 0) { pickName = o[0]; break; } }
    b.lastAttack = pickName;
    const p2 = b.phase === 2;
    if (pickName === 'sweep') {
      this.setBossState('sweep_tele', p2 ? 0.6 : 0.72);
      this.audio.telegraph();
      this.lastAction = 'boss_sweep_telegraph';
    } else if (pickName === 'slam') {
      let dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z; const dd = Math.hypot(dx, dz) || 1;
      const reach = Math.min(dd + 0.4, 6.5);
      b.atkPoint.set(b.pos.x + dx / dd * reach, 0, b.pos.z + dz / dd * reach);
      this.setBossState('slam_tele', p2 ? 0.72 : 0.9);
      this.audio.telegraph();
      this.lastAction = 'boss_slam_telegraph';
    } else if (pickName === 'charge') {
      const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, dd = Math.hypot(dx, dz) || 1;
      b.atkDir.set(dx / dd, 0, dz / dd);
      b.chargeLocked = false;
      b.yaw = Math.atan2(dx, dz);
      this.setBossState('charge_tele', p2 ? 0.56 : 0.7);
      this.audio.telegraph();
      this.lastAction = 'boss_charge_telegraph';
    } else {
      this.setBossState('whirl_tele', 0.9);
      this.audio.telegraph();
      this.lastAction = 'boss_whirl_telegraph';
    }
  }

  moveBoss(dx, dz) {
    const b = this.boss, arena = this.arena;
    b.pos.x += dx; b.pos.z += dz;
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const min = pl.colliderR + 1.35;
      const ex = b.pos.x - pl.x, ez = b.pos.z - pl.z, d = Math.hypot(ex, ez);
      if (d < min) {
        if (d < 1e-4) { b.pos.x += min; }
        else { b.pos.x += ex / d * (min - d); b.pos.z += ez / d * (min - d); }
      }
    }
    // the warden simply tramples crates & barrels in its path
    for (const c of arena.crates) {
      if (c.alive && Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 1.4 + c.colliderR) {
        const ex = c.x - b.pos.x, ez = c.z - b.pos.z, l = Math.hypot(ex, ez) || 1;
        arena.breakCrate(c, { x: ex / l, z: ez / l });
      }
    }
    const r = Math.hypot(b.pos.x, b.pos.z);
    if (r > 15.4) { b.pos.x *= 15.4 / r; b.pos.z *= 15.4 / r; }
  }

  resolveSweepHit() {
    const b = this.boss, p = this.player, arena = this.arena;
    this.audio.swing(true);
    this.effects.slash({ x: b.pos.x, y: 1.9, z: b.pos.z, yaw: b.yaw, size: 11.0, dur: 0.24, color: 0xffb070, tilt: 0, sweep: 0.85, opacity: 0.95 });
    this.effects.dust(new THREE.Vector3(b.pos.x + Math.sin(b.yaw) * 3.4, 0.3, b.pos.z + Math.cos(b.yaw) * 3.4), { count: 10, spread: 1.4, up: 0.8, size: 1.6, life: 0.7, alpha: 0.3, speed: 3 });
    // player
    const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, d = Math.hypot(dx, dz);
    if (d < 5.4 && Math.abs(angleDelta(Math.atan2(dx, dz), b.yaw)) < 1.32) {
      this.bossAttackPlayer(22, { x: dx / (d || 1), z: dz / (d || 1) }, 0.35, { parryable: true, source: 'sweep' });
    }
    // environment in the arc
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const ddx = pl.x - b.pos.x, ddz = pl.z - b.pos.z, dd = Math.hypot(ddx, ddz);
      if (dd < 5.6 && Math.abs(angleDelta(Math.atan2(ddx, ddz), b.yaw)) < 1.4) arena.damagePillar(pl, 1, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const ddx = c.x - b.pos.x, ddz = c.z - b.pos.z, dd = Math.hypot(ddx, ddz);
      if (dd < 5.6 && Math.abs(angleDelta(Math.atan2(ddx, ddz), b.yaw)) < 1.4) arena.breakCrate(c, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const ddx = bz.x0 - b.pos.x, ddz = bz.z0 - b.pos.z, dd = Math.hypot(ddx, ddz);
      if (dd < 5.6 && Math.abs(angleDelta(Math.atan2(ddx, ddz), b.yaw)) < 1.4) arena.toppleBrazier(bz, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
  }

  resolveSlamImpact() {
    const b = this.boss, p = this.player, arena = this.arena;
    const ix = b.atkPoint.x, iz = b.atkPoint.z;
    this.audio.slam();
    this.effects.shockwave({ x: ix, z: iz, r0: 1.6, r1: 9.2, dur: 0.62, color: 0xffb066, opacity: 1 });
    this.effects.shockwave({ x: ix, z: iz, r0: 0.6, r1: 3.2, dur: 0.35, color: 0xffe0b0, opacity: 0.9 });
    this.effects.dust(new THREE.Vector3(ix, 0.3, iz), { count: 20, spread: 2.0, up: 1.8, size: 2.8, life: 1.1, alpha: 0.5, speed: 5 });
    this.effects.sparks(new THREE.Vector3(ix, 0.4, iz), { count: 26, color: 0xffc46a, speed: 9, life: 0.5, size: 0.24, up: 3.5 });
    this.effects.glow(new THREE.Vector3(ix, 0.8, iz), { size: 7, life: 0.3, color: 0xffc880, o0: 0.9 });
    this.effects.shake(0.55);
    this.hitstop = Math.max(this.hitstop, 0.035);
    this.lastAction = 'boss_slam';
    // direct hit
    const dx = p.pos.x - ix, dz = p.pos.z - iz, d = Math.hypot(dx, dz);
    if (d < 2.65) {
      this.bossAttackPlayer(28, { x: dx / (d || 1), z: dz / (d || 1) }, 0.5, { parryable: true, source: 'slam' });
    }
    // environment around impact
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const ddx = pl.x - ix, ddz = pl.z - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 2.75) arena.damagePillar(pl, 1, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const ddx = c.x - ix, ddz = c.z - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 2.9) arena.breakCrate(c, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const ddx = bz.x0 - ix, ddz = bz.z0 - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 2.7) arena.toppleBrazier(bz, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    // expanding shockwave — blocked by intact pillars
    const blocks = [];
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const ddx = pl.x - ix, ddz = pl.z - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 8.6 && dd > 0.5) blocks.push({ pillar: pl, dist: dd, ang: Math.atan2(ddx, ddz), half: Math.atan2(1.05, dd) + 0.06, triggered: false });
    }
    b.wave = { x: ix, z: iz, r: 2.2, maxR: 9.2, speed: 11.5, hit: false, blocked: false, blocks };
  }

  updateWave(dt) {
    const w = this.boss.wave;
    if (!w) return;
    w.r += w.speed * dt;
    for (const bl of w.blocks) {
      if (!bl.triggered && w.r >= bl.dist) {
        bl.triggered = true;
        const dx = bl.pillar.x - w.x, dz = bl.pillar.z - w.z, l = Math.hypot(dx, dz) || 1;
        this.arena.damagePillar(bl.pillar, 1, { x: dx / l, z: dz / l });
      }
    }
    const p = this.player;
    const pd = Math.hypot(p.pos.x - w.x, p.pos.z - w.z);
    if (!w.hit && Math.abs(pd - w.r) < 0.9 && p.y < 0.9) {
      let blocked = false;
      const pa = Math.atan2(p.pos.x - w.x, p.pos.z - w.z);
      for (const bl of w.blocks) {
        if (bl.triggered && bl.pillar.intact && pd > bl.dist && Math.abs(angleDelta(pa, bl.ang)) < bl.half) { blocked = true; break; }
      }
      if (blocked) {
        w.hit = true; w.blocked = true;
        this.counters.blockedCount++;
        this.lastAction = 'shockwave_blocked';
        this.effects.dust(new THREE.Vector3(p.pos.x, 0.6, p.pos.z), { count: 4, spread: 0.4, up: 0.7, size: 1.0, life: 0.6, alpha: 0.35, color: 0x9a9080 });
      } else {
        const res = this.bossAttackPlayer(16, { x: (p.pos.x - w.x) / (pd || 1), z: (p.pos.z - w.z) / (pd || 1) }, 0.35, { parryable: false, source: 'shockwave' });
        if (res !== 'dodged') w.hit = true;
      }
    }
    if (w.r >= w.maxR) this.boss.wave = null;
  }

  updateBoss(dt) {
    const b = this.boss, p = this.player, arena = this.arena;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 9);
    if (b.state === 'dead') {
      b.stateT += dt;
      return;
    }
    b.stateT += dt;
    // posture regen when left alone
    if (b.state !== 'stagger' && b.state !== 'stunned') {
      b.postureTimer += dt;
      if (b.postureTimer > 3.5 && b.posture > 0) b.posture = Math.max(0, b.posture - 7 * dt);
    }
    // ---- burning (fire zones hurt the warden too)
    const zone = arena.fireAt(b.pos.x, b.pos.z, 0.85);
    if (zone) {
      b.burning = true;
      b.hp = Math.max(0, b.hp - 22 * dt);
      b.postureTimer = 0;
      if (b.state !== 'stagger' && b.state !== 'stunned') {
        b.posture = Math.min(b.postureMax, b.posture + 10 * dt);
        if (b.posture >= b.postureMax) this.enterBossStagger();
      }
      b.burnEmberAcc += dt;
      if (b.burnEmberAcc > 0.1) {
        b.burnEmberAcc = 0;
        this.effects.embers(new THREE.Vector3(b.pos.x, 0.6 + Math.random() * 2.4, b.pos.z), { count: 2, spread: 1.1, up: 2.4, size: 0.24, life: 0.9 });
      }
      b.burnTickT += dt;
      if (b.burnTickT > 0.45) {
        b.burnTickT = 0;
        this.audio.burnTick();
        if (!['player_hit', 'parry', 'pillar_redirect', 'boss_hit', 'stagger'].includes(this.lastAction)) this.lastAction = 'burn_tick';
      }
      if (b.hp <= 0) { this.killBoss(); return; }
      if (b.phase === 1 && b.hp <= b.maxHp * 0.5) this.enterPhase2();
      if (b.state === 'dead') return;
    } else {
      b.burning = false;
    }

    const dxp = p.pos.x - b.pos.x, dzp = p.pos.z - b.pos.z;
    const distP = Math.hypot(dxp, dzp) || 1;
    const p2 = b.phase === 2;
    b.moveAmt = damp(b.moveAmt, 0, 6, dt);

    switch (b.state) {
      case 'idle': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), p2 ? 3.0 : 2.2, dt);
        b.cooldown -= dt;
        if (distP > 4.6 && !this.over) {
          const sp = p2 ? 2.7 : 1.9;
          this.moveBoss(dxp / distP * sp * dt, dzp / distP * sp * dt);
          b.walkPhase += dt * sp * 2.4;
          b.moveAmt = 1;
        }
        if (b.cooldown <= 0 && distP < 12.5 && !this.over && !p.dead) this.chooseBossAttack();
        break;
      }
      case 'sweep_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), 1.6, dt);
        if (b.stateT >= b.stateDur) { this.setBossState('sweep_hit', 0.3); }
        break;
      }
      case 'sweep_hit': {
        if (!b.hitApplied && b.stateT >= 0.07) { b.hitApplied = true; this.resolveSweepHit(); if (b.state === 'dead') return; }
        if (b.stateT >= b.stateDur) { this.setBossState('recover', p2 ? 0.55 : 0.78); }
        break;
      }
      case 'slam_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(b.atkPoint.x - b.pos.x, b.atkPoint.z - b.pos.z), 1.5, dt);
        if (b.stateT < b.stateDur - 0.22) {
          let dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z; const dd = Math.hypot(dx, dz) || 1;
          const reach = Math.min(dd + 0.3, 6.5);
          b.atkPoint.x = damp(b.atkPoint.x, b.pos.x + dx / dd * reach, 7, dt);
          b.atkPoint.z = damp(b.atkPoint.z, b.pos.z + dz / dd * reach, 7, dt);
        }
        if (b.stateT >= b.stateDur) { this.setBossState('slam_hit', 0.45); this.resolveSlamImpact(); if (b.state === 'dead') return; }
        break;
      }
      case 'slam_hit': {
        if (b.stateT >= b.stateDur) this.setBossState('recover', p2 ? 0.8 : 1.05);
        break;
      }
      case 'charge_tele': {
        if (!b.chargeLocked && b.stateT < b.stateDur * 0.55) {
          const want = Math.atan2(dxp, dzp);
          b.yaw = dampAngle(b.yaw, want, 2.4, dt);
          b.atkDir.set(Math.sin(b.yaw), 0, Math.cos(b.yaw));
        } else {
          b.yaw = Math.atan2(b.atkDir.x, b.atkDir.z);
        }
        if (b.stateT >= b.stateDur) {
          this.setBossState('charge_go', 0);
          this.audio.chargeGo();
          this.lastAction = 'boss_charge';
        }
        break;
      }
      case 'charge_go': {
        const speed = p2 ? 19 : 17;
        const step = speed * dt;
        b.pos.x += b.atkDir.x * step; b.pos.z += b.atkDir.z * step;
        b.chargeDist += step;
        b.walkPhase += dt * 22;
        // --- intact pillar in the path → the warden breaks ITSELF against it
        let hitPillar = null;
        for (const pl of arena.pillars) {
          if (!pl.intact) continue;
          const ddx = pl.x - b.pos.x, ddz = pl.z - b.pos.z;
          if (Math.hypot(ddx, ddz) < 1.35 + pl.colliderR + 0.2 && (ddx * b.atkDir.x + ddz * b.atkDir.z) > -0.6) { hitPillar = pl; break; }
        }
        if (hitPillar) {
          // snap boss to the collision spot so it visually slams the pillar
          const back = 1.35 + hitPillar.colliderR;
          b.pos.x = hitPillar.x - b.atkDir.x * back; b.pos.z = hitPillar.z - b.atkDir.z * back;
          arena.shatterPillar(hitPillar, b.atkDir);
          this.effects.shake(0.8);
          this.audio.pillarRedirect();
          this.hitstop = Math.max(this.hitstop, 0.08);
          // self-inflicted damage
          this.damageBoss(45, 0, 'pillar_redirect');
          if (b.state === 'dead') return;
          b.wave = null;
          this.setBossState('stunned', 3.0);
          this.lastAction = 'pillar_redirect';
          this.effects.sparks(new THREE.Vector3(b.pos.x, 4.6, b.pos.z), { count: 26, color: 0xffd27a, speed: 8, life: 0.6, size: 0.24, up: 2 });
          this.announce('PILLAR REDIRECT', '기둥이 파수꾼을 멈췄다 — 3초의 빈틈', 'gold', 1.9, true, true);
          return;
        }
        // --- crates & braziers in the path
        for (const c of arena.crates) {
          if (c.alive && Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 1.5 + c.colliderR) arena.breakCrate(c, b.atkDir);
        }
        for (const bz of arena.braziers) {
          if (bz.state === 'upright' && Math.hypot(bz.x0 - b.pos.x, bz.z0 - b.pos.z) < 1.5 + 0.7) arena.toppleBrazier(bz, b.atkDir);
        }
        // --- player in the path
        if (!b.chargeHitPlayer && distP < 1.55 + PLAYER_R + 0.35) {
          const res = this.bossAttackPlayer(32, b.atkDir, 0.9, { parryable: false, source: 'charge', heavyKnock: true });
          if (res === 'hit') {
            b.chargeHitPlayer = true;
            this.setBossState('recover', 0.95);
            this.effects.dust(new THREE.Vector3(b.pos.x, 0.4, b.pos.z), { count: 10, spread: 1.2, up: 1.0, size: 2.0, life: 0.8, alpha: 0.4, speed: 3 });
            return;
          }
        }
        // --- wall / arena edge / max distance
        const rad = Math.hypot(b.pos.x, b.pos.z);
        if (rad > 15.6) {
          b.pos.x *= 15.6 / rad; b.pos.z *= 15.6 / rad;
          this.effects.dust(new THREE.Vector3(b.pos.x, 1.0, b.pos.z), { count: 16, spread: 1.6, up: 2.0, size: 2.8, life: 1.0, alpha: 0.45, speed: 4 });
          this.effects.shake(0.5);
          this.audio.slam();
          this.setBossState('recover', 0.95);
          this.lastAction = 'boss_charge_wall';
          return;
        }
        if (b.chargeDist > 15 || b.stateT > 1.3) this.setBossState('recover', 0.9);
        break;
      }
      case 'whirl_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), 1.2, dt);
        if (b.stateT >= b.stateDur) {
          this.setBossState('whirl_spin', 2.0);
          this.audio.roar();
          this.lastAction = 'boss_whirl';
          // sweep environment once at spin start
          for (const pl of arena.pillars) {
            if (pl.intact && Math.hypot(pl.x - b.pos.x, pl.z - b.pos.z) < 4.7) {
              const ddx = pl.x - b.pos.x, ddz = pl.z - b.pos.z, dd = Math.hypot(ddx, ddz) || 1;
              arena.damagePillar(pl, 1, { x: ddx / dd, z: ddz / dd });
            }
          }
          for (const c of arena.crates) {
            if (c.alive && Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 4.4) {
              const ddx = c.x - b.pos.x, ddz = c.z - b.pos.z, dd = Math.hypot(ddx, ddz) || 1;
              arena.breakCrate(c, { x: ddx / dd, z: ddz / dd });
            }
          }
          for (const bz of arena.braziers) {
            if (bz.state === 'upright' && Math.hypot(bz.x0 - b.pos.x, bz.z0 - b.pos.z) < 4.5) {
              const ddx = bz.x0 - b.pos.x, ddz = bz.z0 - b.pos.z, dd = Math.hypot(ddx, ddz) || 1;
              arena.toppleBrazier(bz, { x: ddx / dd, z: ddz / dd });
            }
          }
        }
        break;
      }
      case 'whirl_spin': {
        b.yaw += 10.5 * dt;
        // drift toward the player
        if (distP > 1.8) this.moveBoss(dxp / distP * 1.3 * dt, dzp / distP * 1.3 * dt);
        b.walkPhase += dt * 8;
        // fire ring embers
        b.whirlEmberAcc += dt;
        while (b.whirlEmberAcc > 0.035) {
          b.whirlEmberAcc -= 0.035;
          const a = Math.random() * TAU, rr = 4.0 + Math.random() * 0.5;
          this.effects.embers(new THREE.Vector3(b.pos.x + Math.cos(a) * rr, 0.4 + Math.random() * 0.8, b.pos.z + Math.sin(a) * rr), { count: 1, spread: 0.2, up: 1.8, size: 0.22, life: 0.6, color: 0xff7a2a });
        }
        // damage ticks
        b.whirlTick += dt;
        if (b.whirlTick >= 0.55) {
          b.whirlTick = 0;
          if (distP < 4.35) this.bossAttackPlayer(18, { x: dxp / distP, z: dzp / distP }, 0.45, { parryable: false, source: 'whirl' });
        }
        if (b.stateT >= b.stateDur) { this.setBossState('recover', 1.15); }
        break;
      }
      case 'recover': {
        if (b.stateT >= b.stateDur) { this.setBossState('idle', 0); b.cooldown = b.phase === 2 ? 0.35 : 0.7; }
        break;
      }
      case 'stagger': {
        if (b.stateT >= b.stateDur) { this.setBossState('idle', 0); b.posture = 0; b.cooldown = 0.45; }
        break;
      }
      case 'stunned': {
        if (b.stateT >= b.stateDur) { this.setBossState('idle', 0); b.cooldown = 0.55; }
        break;
      }
      default: break;
    }
  }

  // ================================================================ player update
  updatePlayer(dt) {
    const p = this.player, b = this.boss, arena = this.arena;
    p.stateT += dt;
    if (p.bufferT > 0) { p.bufferT -= dt; if (p.bufferT <= 0) p.buffer = null; }
    if (p.flashT > 0) p.flashT = Math.max(0, p.flashT - dt);
    if (p.speedBoost > 0) p.speedBoost = Math.max(0, p.speedBoost - dt);
    // stamina regen
    if (p.staminaDelay > 0) p.staminaDelay -= dt;
    else if (p.stamina < p.maxStamina && p.state !== 'dead') p.stamina = Math.min(p.maxStamina, p.stamina + 34 * dt);

    p.iframe = false;

    switch (p.state) {
      case 'idle':
      case 'run': {
        const mv = this._moveVector();
        const speed = PLAYER_SPEED * (this.lockOn ? 0.95 : 1.0) * (p.speedBoost > 0 ? 1.26 : 1);
        p.velX = damp(p.velX, mv.x * speed, 14, dt);
        p.velZ = damp(p.velZ, mv.z * speed, 14, dt);
        p.pos.x += p.velX * dt; p.pos.z += p.velZ * dt;
        if (Math.hypot(mv.x, mv.z) > 0.08) {
          p.state = 'run';
          p.yaw = dampAngle(p.yaw, Math.atan2(mv.x, mv.z), 13, dt);
          p.stepT += dt * speed;
          if (p.stepT > 2.0) { p.stepT = 0; this.audio.step(); }
        } else {
          p.state = 'idle';
          if (this.lockOn && b.state !== 'dead') p.yaw = dampAngle(p.yaw, Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z), 8, dt);
        }
        this._tryConsumeBuffer();
        break;
      }
      case 'roll': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        const sp = 9.0 * (1 - 0.55 * k);
        p.pos.x += p.rollDir.x * sp * dt; p.pos.z += p.rollDir.z * sp * dt;
        p.iframe = p.stateT >= 0.05 && p.stateT <= 0.30;
        p.ghostT += dt;
        if (p.ghostT > 0.065) {
          p.ghostT = 0;
          this.effects.ghost({ x: p.pos.x, z: p.pos.z, life: 0.26, color: 0xe8e0c8 });
        }
        // rolling smashes crates/barrels and knocks braziers over
        for (const c of arena.crates) {
          if (c.alive && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < c.colliderR + 0.55) {
            arena.breakCrate(c, p.rollDir);
          }
        }
        for (const bz of arena.braziers) {
          if (bz.state === 'upright' && Math.hypot(bz.x0 - p.pos.x, bz.z0 - p.pos.z) < 0.55 + 0.62) {
            arena.toppleBrazier(bz, p.rollDir);
          }
        }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0; p.y = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'attack': {
        if (!p.attackHitDone && p.stateT >= p.hitTime) {
          p.attackHitDone = true;
          this.resolveMelee(false, p.attackIndex);
        }
        // combo chaining from buffer
        if (p.buffer && p.buffer.type === 'light' && p.stateT >= p.hitTime + 0.05) {
          if (p.attackIndex < 3) { this.startLight(p.attackIndex + 1); break; }
          if (p.stateT >= p.hitTime + 0.18) { this.startLight(1); break; }
        }
        if (p.buffer && p.buffer.type === 'heavy' && p.stateT >= p.hitTime + 0.1) { this.startHeavy(); break; }
        if (p.buffer && p.buffer.type === 'parry' && p.stateT >= p.hitTime + 0.12) { this.startParry(); break; }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0; p.combo = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'heavy': {
        if (!p.attackHitDone && p.stateT >= p.hitTime) {
          p.attackHitDone = true;
          this.resolveMelee(true, 0);
        }
        if (p.buffer && p.buffer.type === 'light' && p.stateT >= p.hitTime + 0.1) { this.startLight(1); break; }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'parry': {
        p.parryActive = p.stateT >= 0.03 && p.stateT <= 0.20;
        if (p.stateT >= p.dur) {
          p.parryActive = false; p.state = 'idle'; p.stateT = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'parry_success': {
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'hurt': {
        p.pos.x += p.knockDir.x * p.knockSpeed * dt; p.pos.z += p.knockDir.z * p.knockSpeed * dt;
        p.knockSpeed = damp(p.knockSpeed, 0, 8, dt);
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'knock': {
        p.pos.x += p.knockDir.x * p.knockSpeed * dt; p.pos.z += p.knockDir.z * p.knockSpeed * dt;
        p.knockSpeed = damp(p.knockSpeed, 0, 5, dt);
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; }
        break;
      }
      case 'estus': {
        if (!p.healApplied && p.stateT >= 0.3) {
          p.healApplied = true;
          p.hp = Math.min(p.maxHp, p.hp + p.healLeft);
          this.effects.sparks(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { count: 8, color: 0xf7dc8c, speed: 1.6, life: 0.6, size: 0.14, gravity: -1.5, up: 1.8 });
        }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'leap': {
        p.y += p.vy * dt; p.vy -= GRAVITY * dt;
        p.pos.x += p.leapDir.x * 4.4 * dt; p.pos.z += p.leapDir.z * 4.4 * dt;
        if (this.lockOn && b.state !== 'dead') p.yaw = dampAngle(p.yaw, Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z), 10, dt);
        else p.yaw = dampAngle(p.yaw, Math.atan2(p.leapDir.x, p.leapDir.z), 10, dt);
        if (p.y <= 0) {
          p.y = 0; p.vy = 0; p.state = 'idle'; p.stateT = 0;
          this.effects.dust(new THREE.Vector3(p.pos.x, 0.2, p.pos.z), { count: 6, spread: 0.6, up: 0.7, size: 1.2, life: 0.6, alpha: 0.32, speed: 2 });
          this.audio.step();
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'plunge': {
        p.y += p.vy * dt;
        p.pos.x += p.plungeDir.x * 5.2 * dt; p.pos.z += p.plungeDir.z * 5.2 * dt;
        p.trailT += dt;
        // golden descent trail: blade tip glow every frame, body streak + embers
        this.effects.glow(new THREE.Vector3(p.pos.x + Math.sin(p.yaw) * 0.3, p.y + 0.55, p.pos.z + Math.cos(p.yaw) * 0.3), { size: 2.0, life: 0.2, color: 0xffdf9a, o0: 0.8, s1: 0.4 });
        if (p.trailT > 0.03) {
          p.trailT = 0;
          this.effects.glow(new THREE.Vector3(p.pos.x, p.y + 1.1, p.pos.z), { size: 2.8, life: 0.24, color: 0xffc470, o0: 0.5, s1: 0.8 });
          this.effects.embers(new THREE.Vector3(p.pos.x, p.y + 0.5, p.pos.z), { count: 2, spread: 0.3, up: 0.6, size: 0.16, life: 0.35, color: 0xffd78a });
        }
        if (p.y <= 0) this._landPlunge();
        break;
      }
      case 'vault': {
        const v = p.vault;
        const k = clamp(p.stateT / v.dur, 0, 1);
        const e = easeInOutQuad(k);
        p.pos.x = lerp(v.sx, v.tx, e); p.pos.z = lerp(v.sz, v.tz, e);
        p.y = Math.sin(k * Math.PI) * v.peak;
        if (k >= 1) {
          p.y = 0; p.state = 'idle'; p.stateT = 0; p.speedBoost = 0.75; p.vault = null;
          this.effects.dust(new THREE.Vector3(p.pos.x, 0.2, p.pos.z), { count: 5, spread: 0.4, up: 0.5, size: 1.0, life: 0.5, alpha: 0.3, dir: v.dir, speed: 1.6 });
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'recover': {
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'dead': break;
      default: break;
    }

    if (p.state !== 'dead') {
      this._collidePlayer();
      // standing in a fire zone burns the fallen too
      const fz = arena.fireAt(p.pos.x, p.pos.z, -0.15);
      if (fz && p.y < 0.5) {
        p.hp = Math.max(0, p.hp - 9 * dt);
        if (Math.random() < dt * 5) this.effects.embers(new THREE.Vector3(p.pos.x, 1.0, p.pos.z), { count: 1, spread: 0.3, up: 1.2, size: 0.14, life: 0.5 });
        if (p.hp <= 0) this.playerDie();
      }
    }
  }

  _collidePlayer() {
    const p = this.player, arena = this.arena;
    const airHigh = p.y > 0.55 || p.state === 'vault' || p.state === 'leap' || p.state === 'plunge';
    const push = (cx, cz, minDist) => {
      const dx = p.pos.x - cx, dz = p.pos.z - cz, d = Math.hypot(dx, dz);
      if (d < minDist) {
        if (d < 1e-4) { p.pos.x += minDist; return; }
        const k = (minDist - d) / d;
        p.pos.x += dx * k; p.pos.z += dz * k;
      }
    };
    for (const pl of arena.pillars) {
      if (pl.intact) push(pl.x, pl.z, pl.colliderR + PLAYER_R);
      else if (!airHigh) push(pl.x, pl.z, pl.vaultR + PLAYER_R - 0.25);
    }
    if (!airHigh) {
      for (const c of arena.crates) if (c.alive) push(c.x, c.z, c.colliderR + PLAYER_R);
      for (const bz of arena.braziers) if (bz.state === 'upright') push(bz.x0, bz.z0, 0.55 + PLAYER_R);
    }
    const b = this.boss;
    if (b.state !== 'dead' && !airHigh && p.state !== 'roll') push(b.pos.x, b.pos.z, BOSS_R * 0.9 + PLAYER_R);
    const r = Math.hypot(p.pos.x, p.pos.z);
    if (r > ARENA_R) { p.pos.x *= ARENA_R / r; p.pos.z *= ARENA_R / r; }
  }

  _drainArenaEvents() {
    for (const ev of this.arena.drainEvents()) {
      switch (ev.type) {
        case 'pillar_cracked':
          this.lastAction = 'pillar_cracked';
          if (!this.overview) this.effects.shake(0.18);
          break;
        case 'pillar_shattered': {
          const redirected = this.lastAction === 'pillar_redirect';
          if (!redirected) this.lastAction = 'pillar_shattered';
          this.counters.pillarShatterCount++;
          this.hitstop = Math.max(this.hitstop, 0.06);
          if (!this.overview) this.effects.shake(redirected ? 0.7 : 0.55);
          if (!redirected) this.announce('PILLAR SHATTERED', '기둥이 무너졌다', 'bone', 1.1, true);
          break;
        }
        case 'crate_shattered':
          if (!['parry', 'stagger', 'pillar_redirect', 'plunge_hit'].includes(this.lastAction)) this.lastAction = 'crate_shattered';
          this.counters.crateBreakCount++;
          this.hitstop = Math.max(this.hitstop, 0.03);
          if (!this.overview) this.effects.shake(0.16);
          break;
        case 'brazier_toppling':
          if (!['parry', 'stagger', 'pillar_redirect', 'plunge_hit'].includes(this.lastAction)) this.lastAction = 'brazier_toppled';
          this.counters.brazierToppleCount++;
          this.effects.shake(0.14);
          break;
        case 'fire_ignited':
          this.lastAction = 'fire_ignited';
          this.effects.shake(0.2);
          this.announce('BRAZIER TOPPLED', '바닥이 불탄다 — 파수꾼도 탄다', 'gold', 1.5, true);
          break;
        case 'fire_expired': break;
        default: break;
      }
    }
  }

  // ================================================================ camera
  updateCamera(dt) {
    const cam = this.camera, p = this.player, b = this.boss;
    const aspect = cam.aspect || 16 / 9;
    const portrait = aspect < 0.8;

    if (this.overview) {
      // wide establishing shot: shows all six pillars, four braziers and the warden
      const sway = Math.sin(this.time * 0.1) * 0.6;
      cam.position.set(sway, portrait ? 19 : 14.5, portrait ? 27 : 21.5);
      cam.fov = portrait ? 62 : 52;
      cam.updateProjectionMatrix();
      cam.lookAt(0, portrait ? 0.4 : 1.2, 1.5);
      cam.rotation.z = 0;
      return;
    }

    const wantFov = portrait ? 74 : 55;
    if (Math.abs(cam.fov - wantFov) > 0.01) { cam.fov = wantFov; cam.updateProjectionMatrix(); }

    const locked = this.lockOn && b.state !== 'dead';
    if (locked) {
      const targetYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      this.camYaw = dampAngle(this.camYaw, targetYaw, 6.0, dt);
    }
    // camera orbits the player; the look target leans toward the warden while locked on
    const ax = p.pos.x, az = p.pos.z, ay = 1.55 + p.y * 0.7;
    const dist = (portrait ? 11.4 : 8.6) + p.y * 0.55;
    let lx = p.pos.x, lz = p.pos.z, ly = 2.1 + p.y * 0.55;
    if (locked) {
      lx = p.pos.x + (b.pos.x - p.pos.x) * 0.22;
      lz = p.pos.z + (b.pos.z - p.pos.z) * 0.22;
      ly = 2.05 + p.y * 0.5;
    }
    const cp = clamp(this.camPitch, 0.08, 0.9);
    const hd = Math.cos(cp) * dist;
    const vh = Math.sin(cp) * dist + 0.8;
    let cx = ax + Math.sin(this.camYaw) * hd;
    let cz = az + Math.cos(this.camYaw) * hd;
    let cy = ay + vh;
    const cr = Math.hypot(cx, cz);
    if (cr > 18.0) { cx *= 18.0 / cr; cz *= 18.0 / cr; cy += Math.min(1.4, (cr - 18.0) * 0.4); }
    if (cy < 0.9) cy = 0.9;

    if (!this._camInit) {
      this.camPos.set(cx, cy, cz); this.camLook.set(lx, ly, lz); this._camInit = true;
    } else {
      this.camPos.x = damp(this.camPos.x, cx, 7.5, dt);
      this.camPos.y = damp(this.camPos.y, cy, 7.5, dt);
      this.camPos.z = damp(this.camPos.z, cz, 7.5, dt);
      this.camLook.x = damp(this.camLook.x, lx, 9, dt);
      this.camLook.y = damp(this.camLook.y, ly, 9, dt);
      this.camLook.z = damp(this.camLook.z, lz, 9, dt);
    }
    cam.position.set(this.camPos.x + this.effects.shakeX * 1.15, this.camPos.y + this.effects.shakeY * 1.15, this.camPos.z + this.effects.shakeX * 0.5);
    cam.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
    cam.rotation.z += this.effects.shakeR;
  }

  // ================================================================ poses (animation)
  updatePoses(dt) {
    this._posePlayer(dt);
    this._poseBoss(dt);
  }

  _posePlayer(dt) {
    const rig = this.playerRig, p = this.player, t = this.time;
    rig.root.position.set(p.pos.x, p.y, p.pos.z);
    rig.root.rotation.y = p.yaw;
    const shScale = clamp(1 - p.y * 0.16, 0.45, 1);
    rig.shadow.position.set(p.pos.x, 0.026, p.pos.z);
    rig.shadow.scale.set(shScale, shScale, 1);
    rig.shadow.material.opacity = 0.62 * clamp(1 - p.y * 0.25, 0.2, 1);

    // defaults (idle / run base)
    let armRx = -0.42, armRy = 0, armRz = -0.1;
    let armLx = -0.12, armLz = -0.16;
    let bodyX = 0.02, bodyY = 0.92, bodyTwist = 0, bodyRoll = 0;
    let legLx = 0, legRx = 0;
    let headX = 0;
    let lambda = 15;
    let directBody = false;

    switch (p.state) {
      case 'idle': {
        bodyY = 0.92 + Math.sin(t * 2.0) * 0.014;
        armRx = -0.42 + Math.sin(t * 2.0) * 0.03;
        legLx = 0.03; legRx = -0.03;
        headX = 0.02;
        break;
      }
      case 'run': {
        const ph = p.stateT * 11.5;
        const s = Math.sin(ph);
        legLx = s * 0.82; legRx = -s * 0.82;
        bodyY = 0.92 + Math.abs(Math.cos(ph)) * 0.05;
        bodyX = 0.17;
        armRx = -0.55 - s * 0.22;
        armLx = -0.1 + s * 0.65;
        armLz = -0.14;
        lambda = 22;
        break;
      }
      case 'roll': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        directBody = true;
        bodyX = k * TAU;
        bodyY = 0.92 - Math.sin(k * Math.PI) * 0.28;
        legLx = 1.05; legRx = 1.05;
        armRx = -1.35; armRz = -0.35; armLx = -1.25; armLz = 0.35;
        headX = 0.35;
        lambda = 30;
        break;
      }
      case 'attack': {
        const idx = p.attackIndex;
        const ht = p.hitTime, dur = p.dur;
        const wind = p.stateT < ht ? easeOutCubic(clamp(p.stateT / ht, 0, 1)) : 1;
        const rel = p.stateT < ht ? 0 : easeInOutQuad(clamp((p.stateT - ht) / (dur - ht), 0, 1));
        lambda = 40;
        if (idx === 1) {
          if (p.stateT < ht) { armRx = lerp(-0.42, -2.35, wind); armRz = lerp(-0.1, 0.95, wind); bodyTwist = lerp(0, 0.45, wind); bodyX = -0.08; }
          else { armRx = lerp(-2.35, -0.72, rel); armRz = lerp(0.95, -0.52, rel); bodyTwist = lerp(0.45, -0.5, rel); bodyX = lerp(-0.08, 0.22, rel); }
        } else if (idx === 2) {
          if (p.stateT < ht) { armRx = lerp(-0.42, -1.55, wind); armRz = lerp(-0.1, -0.65, wind); armRy = lerp(0, 0.5, wind); bodyTwist = lerp(0, -0.45, wind); bodyX = -0.05; }
          else { armRx = lerp(-1.55, -0.68, rel); armRz = lerp(-0.65, 0.62, rel); armRy = lerp(0.5, -0.2, rel); bodyTwist = lerp(-0.45, 0.5, rel); bodyX = lerp(-0.05, 0.2, rel); }
        } else {
          if (p.stateT < ht) { armRx = lerp(-0.42, -2.85, wind); armRz = lerp(-0.1, 0.08, wind); armLx = lerp(-0.12, -2.5, wind); armLz = lerp(-0.16, 0.12, wind); bodyX = lerp(0.02, -0.22, wind); bodyY = 0.92 + 0.06 * wind; }
          else { armRx = lerp(-2.85, -0.72, rel); armLx = lerp(-2.5, -0.68, rel); bodyX = lerp(-0.22, 0.34, rel); bodyY = 0.92 - 0.1 * rel; }
        }
        break;
      }
      case 'heavy': {
        const ht = p.hitTime, dur = p.dur;
        const wind = p.stateT < ht ? easeOutCubic(clamp(p.stateT / ht, 0, 1)) : 1;
        const rel = p.stateT < ht ? 0 : easeOutCubic(clamp((p.stateT - ht) / (dur - ht), 0, 1));
        lambda = 42;
        if (p.stateT < ht) {
          armRx = lerp(-0.42, -2.95, wind); armRz = lerp(-0.1, 0.05, wind);
          armLx = lerp(-0.12, -2.6, wind); armLz = lerp(-0.16, 0.12, wind);
          bodyX = lerp(0.02, -0.24, wind); bodyY = 0.92 + 0.05 * wind;
        } else {
          armRx = lerp(-2.95, -0.6, rel); armRz = -0.05; armLx = lerp(-2.6, -0.55, rel); armLz = 0.05;
          bodyX = lerp(-0.24, 0.42, rel); bodyY = 0.92 - 0.12 * rel;
        }
        break;
      }
      case 'parry': {
        armRx = -1.72; armRz = 0.32; armRy = 0.1;
        armLx = -0.5; armLz = -0.42;
        bodyX = -0.06; bodyTwist = 0.18;
        lambda = 36;
        break;
      }
      case 'parry_success': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        armRx = -1.95; armRz = 0.55 + 0.12 * Math.sin(k * Math.PI);
        armLx = -0.4; armLz = -0.5;
        bodyX = -0.1; bodyTwist = -0.15 * Math.sin(k * Math.PI);
        lambda = 36;
        break;
      }
      case 'hurt': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        bodyX = -0.38 * (1 - k * 0.5);
        armRx = -0.9 * (1 - k * 0.4); armRz = 0.45;
        armLx = -0.5; armLz = -0.6;
        headX = -0.25 * (1 - k);
        lambda = 26;
        break;
      }
      case 'knock': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        bodyX = -1.1 * Math.sin(Math.min(1, k * 2.2) * Math.PI / 2) * (1 - Math.max(0, (k - 0.55) / 0.45) * 0.75);
        bodyY = 0.92 - 0.35 * Math.sin(Math.min(1, k * 2) * Math.PI) * (1 - k * 0.4);
        armRx = -1.2; armRz = 0.8; armLx = -1.1; armLz = -0.8;
        legLx = -0.4; legRx = 0.3;
        lambda = 20;
        break;
      }
      case 'estus': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        const lift = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - Math.max(0, (k - 0.7) / 0.3));
        armLx = lerp(-0.12, -2.15, lift); armLz = lerp(-0.16, 0.42, lift);
        bodyX = -0.08 * lift; headX = -0.28 * lift;
        armRx = -0.35; armRz = -0.2;
        lambda = 26;
        break;
      }
      case 'leap': {
        const k = clamp(p.stateT / 0.4, 0, 1);
        bodyX = -0.18; bodyY = 0.98;
        armRx = -2.5; armRz = 0.3; armLx = -1.05; armLz = -0.55;
        legLx = 0.85; legRx = 0.45;
        headX = -0.15;
        lambda = 20;
        break;
      }
      case 'plunge': {
        bodyX = 0.5; bodyY = 0.98;
        armRx = -0.28; armRz = 0.0; armRy = 0.05;
        armLx = -0.62; armLz = -0.35;
        legLx = 0.55; legRx = 0.25;
        headX = 0.25;
        lambda = 30;
        break;
      }
      case 'vault': {
        const k = clamp(p.stateT / p.vault.dur, 0, 1);
        directBody = true;
        bodyX = Math.sin(k * Math.PI) * 1.08;
        bodyY = 0.92 + Math.sin(k * Math.PI) * 0.12;
        armLx = -1.15 * Math.sin(k * Math.PI); armLz = -0.2;
        armRx = -0.7; armRz = 0.35;
        legLx = -0.95 * Math.sin(k * Math.PI); legRx = -0.55 * Math.sin(k * Math.PI);
        headX = 0.2;
        lambda = 30;
        break;
      }
      case 'recover': {
        armRx = -0.7; armRz = 0.1; armLx = -0.35; bodyX = 0.25; bodyY = 0.86;
        lambda = 22;
        break;
      }
      case 'dead': {
        const k = clamp(p.stateT / 0.75, 0, 1);
        bodyX = -1.45 * easeOutCubic(k);
        bodyY = 0.92 - easeOutCubic(k) * 0.42;
        armRx = -0.7; armRz = 0.7; armLx = -0.4; armLz = -0.75;
        legLx = 0.25; legRx = -0.2;
        lambda = 18;
        break;
      }
      default: break;
    }

    // apply
    const L = lambda;
    rig.armR.rotation.x = damp(rig.armR.rotation.x, armRx, L, dt);
    rig.armR.rotation.y = damp(rig.armR.rotation.y, armRy, L, dt);
    rig.armR.rotation.z = damp(rig.armR.rotation.z, armRz, L, dt);
    rig.armL.rotation.x = damp(rig.armL.rotation.x, armLx, L, dt);
    rig.armL.rotation.z = damp(rig.armL.rotation.z, armLz, L, dt);
    rig.legL.rotation.x = damp(rig.legL.rotation.x, legLx, L, dt);
    rig.legR.rotation.x = damp(rig.legR.rotation.x, legRx, L, dt);
    rig.head.rotation.x = damp(rig.head.rotation.x, headX, L, dt);
    if (directBody) {
      rig.body.rotation.x = bodyX; rig.body.rotation.y = 0; rig.body.rotation.z = 0;
      rig.body.position.y = bodyY;
    } else {
      rig.body.rotation.x = damp(rig.body.rotation.x, bodyX, L, dt);
      rig.body.rotation.y = damp(rig.body.rotation.y, bodyTwist, L, dt);
      rig.body.rotation.z = damp(rig.body.rotation.z, bodyRoll, L, dt);
      rig.body.position.y = damp(rig.body.position.y, bodyY, L, dt);
    }
    // cloak sway
    rig.cloak.rotation.x = 0.17 + Math.sin(t * 3.1) * 0.05 + (p.state === 'run' ? 0.35 : 0) + (p.state === 'leap' ? 0.5 : 0) + (p.state === 'roll' ? 0.4 : 0);
    rig.bladeGlow.material.opacity = 0.3 + 0.1 * Math.sin(t * 5);
  }

  _poseBoss(dt) {
    const rig = this.bossRig, b = this.boss, t = this.time, p2 = b.phase === 2;
    rig.root.position.set(b.pos.x, 0, b.pos.z);
    rig.root.rotation.y = b.yaw;
    rig.shadow.position.set(b.pos.x, 0.03, b.pos.z);

    // targets
    let armRx = -1.0, armRy = 0, armRz = 0.22;
    let armLx = -0.06, armLz = -0.26;
    let bodyX = 0, bodyY = 2.15, bodyTwist = 0;
    let legLx = 0, legRx = 0, headX = 0.06;
    let lambda = 10;
    const deadK = b.state === 'dead' ? clamp(b.stateT / 1.8, 0, 1) : 0;

    switch (b.state) {
      case 'idle': {
        const walk = b.moveAmt;
        const s = Math.sin(b.walkPhase);
        bodyY = 2.15 + Math.sin(t * 1.6) * 0.05 + Math.abs(Math.cos(b.walkPhase)) * 0.14 * walk;
        legLx = s * 0.4 * walk; legRx = -s * 0.4 * walk;
        armRx = -1.0 + Math.sin(t * 1.6) * 0.04; armRz = 0.22;
        armLx = -0.06 - s * 0.18 * walk; armLz = -0.26;
        bodyX = 0.03 + 0.05 * walk;
        break;
      }
      case 'sweep_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        bodyTwist = 0.75 * k; bodyX = 0.05; bodyY = 2.15 - 0.12 * k;
        armRx = lerp(-1.0, -0.3, k); armRz = lerp(0.22, 1.45, k);
        armLx = -0.35 * k; armLz = -0.6 * k;
        legRx = -0.12 * k;
        lambda = 14;
        break;
      }
      case 'sweep_hit': {
        const k = easeOutCubic(clamp(b.stateT / 0.3, 0, 1));
        bodyTwist = lerp(0.75, -0.9, k); bodyX = 0.12;
        armRx = lerp(-0.3, -0.85, k); armRz = 1.38;
        armLx = -0.35; armLz = -0.6;
        lambda = 34;
        break;
      }
      case 'slam_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        armRx = lerp(-1.0, -2.95, k); armRz = lerp(0.22, 0.06, k);
        armLx = lerp(-0.06, -2.55, k); armLz = lerp(-0.26, -0.05, k);
        bodyX = lerp(0, -0.22, k); bodyY = 2.15 + 0.1 * k;
        headX = -0.05 * k;
        lambda = 12;
        break;
      }
      case 'slam_hit': {
        armRx = -0.62; armRz = 0.04; armLx = -0.55; armLz = -0.05;
        bodyX = 0.46; bodyY = 2.15 - 0.38; headX = 0.25;
        legLx = -0.25; legRx = 0.22;
        lambda = 34;
        break;
      }
      case 'charge_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        bodyX = 0.32 * k; bodyY = 2.15 - 0.45 * k;
        armRx = lerp(-1.0, -1.32, k); armRz = lerp(0.22, 0.05, k);
        armLx = -0.65 * k; armLz = -0.45 * k;
        legLx = 0.35 * k; legRx = -0.3 * k;
        headX = -0.12 * k;
        lambda = 14;
        break;
      }
      case 'charge_go': {
        const s = Math.sin(b.walkPhase);
        bodyX = 0.36; bodyY = 2.15 - 0.42 + Math.abs(s) * 0.1;
        armRx = -1.32; armRz = 0.05; armLx = -0.65; armLz = -0.45;
        legLx = s * 0.75; legRx = -s * 0.75;
        headX = -0.12; lambda = 30;
        break;
      }
      case 'whirl_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        armRx = lerp(-1.0, 0, k); armRz = lerp(0.22, 1.45, k);
        armLx = lerp(-0.06, 0, k); armLz = lerp(-0.26, -1.45, k);
        bodyX = -0.08 * k; bodyY = 2.15 + 0.15 * k;
        lambda = 12;
        break;
      }
      case 'whirl_spin': {
        armRx = 0; armRz = 1.45; armLx = 0; armLz = -1.45;
        bodyX = 0.05; bodyY = 2.15 + 0.12;
        legLx = 0.15; legRx = -0.15;
        lambda = 26;
        break;
      }
      case 'stagger': {
        const sway = Math.sin(t * 2.4) * 0.03;
        bodyX = 0.58 + sway; bodyY = 2.15 - 0.5;
        armRx = 0.3; armRz = -0.12; armLx = 0.35; armLz = 0.18;
        headX = 0.42; legLx = -0.2; legRx = 0.22;
        lambda = 16;
        break;
      }
      case 'stunned': {
        const sway = Math.sin(t * 1.7) * 0.04;
        bodyX = 0.62 + sway; bodyY = 2.15 - 0.95;
        armRx = 0.55; armRz = -0.2; armLx = 0.5; armLz = 0.25;
        headX = 0.55; legLx = 0.55; legRx = -0.35;
        lambda = 14;
        break;
      }
      case 'recover': {
        const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
        bodyX = 0.28 * (1 - k); bodyY = 2.15 - 0.22 * (1 - k);
        armRx = lerp(-0.7, -1.0, k); armRz = lerp(1.2, 0.22, k);
        armLx = -0.2; armLz = -0.3;
        lambda = 12;
        break;
      }
      case 'dead': {
        bodyX = easeOutCubic(deadK) * 1.2;
        bodyY = 2.15 - easeOutCubic(deadK) * 1.55;
        armRx = 0.35; armRz = 0.35; armLx = 0.3; armLz = -0.4;
        headX = 0.55; legLx = 0.4; legRx = -0.3;
        lambda = 6;
        break;
      }
      default: break;
    }

    const L = lambda;
    rig.body.rotation.x = damp(rig.body.rotation.x, bodyX, L, dt);
    rig.body.rotation.y = damp(rig.body.rotation.y, bodyTwist, L, dt);
    rig.body.position.y = damp(rig.body.position.y, bodyY, L, dt);
    rig.armR.rotation.x = damp(rig.armR.rotation.x, armRx, L, dt);
    rig.armR.rotation.y = damp(rig.armR.rotation.y, armRy, L, dt);
    rig.armR.rotation.z = damp(rig.armR.rotation.z, armRz, L, dt);
    rig.armL.rotation.x = damp(rig.armL.rotation.x, armLx, L, dt);
    rig.armL.rotation.z = damp(rig.armL.rotation.z, armLz, L, dt);
    rig.legL.rotation.x = damp(rig.legL.rotation.x, legLx, L, dt);
    rig.legR.rotation.x = damp(rig.legR.rotation.x, legRx, L, dt);
    rig.head.rotation.x = damp(rig.head.rotation.x, headX, L, dt);

    // ---- emissive states: eyes, blade, seams
    const mats = rig.mats;
    const fl = b.hitFlash;
    const em = fl > 0 ? 0.24 * fl : 0;
    mats.stone.emissive.setRGB(em, em * 0.72, em * 0.42);
    mats.stoneDark.emissive.setRGB(em, em * 0.72, em * 0.42);
    mats.stoneLight.emissive.setRGB(em, em * 0.72, em * 0.42);
    mats.swordStone.emissive.setRGB(em, em * 0.72, em * 0.42);

    // telegraph eye boil
    let eyeBoost = 1;
    if (['sweep_tele', 'slam_tele', 'charge_tele', 'whirl_tele'].includes(b.state)) eyeBoost = 1.2 + 0.45 * Math.sin(t * 24);
    if (b.state === 'stagger' || b.state === 'stunned') eyeBoost = 0.45;
    if (b.state === 'dead') eyeBoost = Math.max(0, 0.8 - b.stateT * 0.6);
    const eyeCol = p2 ? 0xffa040 : 0xff3a1e;
    mats.eye.color.setHex(eyeCol);
    mats.eyeGlow.color.setHex(p2 ? 0xffa040 : 0xff4422);
    rig.eyeGlowL.scale.setScalar(0.62 * eyeBoost);
    rig.eyeGlowR.scale.setScalar(0.62 * eyeBoost);
    mats.eyeGlow.opacity = 0.82 * clamp(eyeBoost, 0.2, 1.5);

    // blade fire in phase 2
    const edgeCol = p2 ? 0xff7a2a : 0xffc27a;
    mats.swordEdge.color.setHex(edgeCol);
    let bladeGlow = p2 ? 0.42 + 0.14 * Math.sin(t * 6) : 0.0;
    if (b.state === 'whirl_tele' || b.state === 'whirl_spin') bladeGlow = 0.85;
    if (b.state === 'slam_tele') bladeGlow = Math.max(bladeGlow, 0.5 + 0.25 * Math.sin(t * 20));
    if (b.state === 'dead') bladeGlow *= Math.max(0, 1 - b.stateT * 0.7);
    rig.swordGlow.material.opacity = bladeGlow;
    rig.swordGlow.material.color.setHex(p2 ? 0xff7a2a : 0xffb060);

    // core sigil pulse
    const coreBoost = (p2 ? 1.2 : 0.8) + 0.18 * Math.sin(t * 3.4);
    mats.core.color.setRGB(clamp(coreBoost, 0, 2), clamp(coreBoost * 0.62, 0, 2), clamp(coreBoost * 0.2, 0, 2));
    rig.coreGlow.scale.setScalar(1.4 * coreBoost + 0.2 * Math.sin(t * 7));

    // floating shoulder shards orbit
    for (const sh of rig.shards) {
      const a = t * (p2 ? 1.6 : 0.9) + sh.phase + sh.k * 2.1;
      const rr = 0.55 + 0.2 * Math.sin(t * 1.3 + sh.phase);
      sh.glow.position.set(sh.side * (2.05 + Math.cos(a) * rr * 0.5), 4.9 + Math.sin(a) * 0.45, Math.sin(a) * rr);
      sh.mesh.position.copy(sh.glow.position);
      sh.mesh.rotation.y = t * 1.4 + sh.phase;
      sh.glow.material.color.setHex(p2 ? 0xff8a3a : 0xffc060);
      sh.mesh.material === mats.core ? null : null;
    }
    // banners sway
    rig.bannerL.rotation.x = 0.12 + Math.sin(t * 1.8) * 0.06 + (b.state === 'charge_go' ? 0.5 : 0);
    rig.bannerR.rotation.x = 0.16 + Math.sin(t * 2.1 + 1) * 0.07 + (b.state === 'charge_go' ? 0.55 : 0);

    // phase-2 burning embers aura
    if (p2 && b.state !== 'dead' && Math.random() < dt * 8) {
      this.effects.embers(new THREE.Vector3(b.pos.x, 1.0 + Math.random() * 3.5, b.pos.z), { count: 1, spread: 1.2, up: 1.4, size: 0.18, life: 0.8 });
    }
    // stunned: dizzy sparks
    if (b.state === 'stunned' && Math.random() < dt * 10) {
      this.effects.sparks(new THREE.Vector3(b.pos.x + rand(-0.5, 0.5), 4.0, b.pos.z + rand(-0.5, 0.5)), { count: 2, color: 0xffd27a, speed: 2, life: 0.5, size: 0.14, up: 1, gravity: 2 });
    }
    if (b.state === 'stagger' && Math.random() < dt * 12) {
      this.effects.embers(new THREE.Vector3(b.pos.x, 1.5 + Math.random() * 2.5, b.pos.z), { count: 1, spread: 1.2, up: 1.6, size: 0.2, life: 0.8, color: 0xffc060 });
    }
  }

  // ================================================================ main update
  update(dt) {
    if (!this.started) { this.updateMenu(dt); return; }
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      this.effects.updateShake(dt);
      this.updateCamera(dt);
      this.updatePoses(dt);
      this.updateWarnings(dt);
      this.hud.update(dt);
      return;
    }
    this.time += dt;
    this.frames++;
    if (this.autoParryT > 0) this.autoParryT -= dt;
    if (this.bannerCd > 0) this.bannerCd -= dt;

    this.updatePlayer(dt);
    this.updateBoss(dt);
    if (this.boss.wave) this.updateWave(dt);
    this.arena.update(dt);
    this._drainArenaEvents();
    this.effects.update(dt);
    this.effects.updateShake(dt);
    this.updateCamera(dt);
    this.updatePoses(dt);
    this.updateWarnings(dt);
    this.hud.update(dt);

    if (this.over && this.endT > 0 && !this.endShown) {
      this.endT -= dt;
      if (this.endT <= 0) this._showEnd();
    }
  }

  updateMenu(dt) {
    this.menuTime += dt;
    this.time += dt;
    // slow cinematic orbit around the arena while the title screen is up
    const a = 0.55 + Math.sin(this.menuTime * 0.07) * 0.45;
    const cam = this.camera;
    cam.position.set(Math.sin(a) * 15.5, 9.2 + Math.sin(this.menuTime * 0.11) * 0.8, Math.cos(a) * 15.5);
    cam.fov = 58; cam.updateProjectionMatrix();
    cam.lookAt(0, 2.4, 0);
    this.arena.update(dt);
    this.effects.update(dt);
    this.effects.updateShake(dt);
    this.arena.drainEvents();
    this._posePlayer(dt);
    this._poseBoss(dt);
    this.updateWarnings(dt);
    this.reticle.visible = false;
  }

  _showEnd() {
    this.endShown = true;
    this.hud.setEnd(this.victory ? 'win' : 'lose', {
      time: this.time,
      parries: this.counters.parryCount,
      pillars: this.counters.pillarShatterCount,
      debris: this.arena.debrisCount(),
    });
  }

  // ================================================================ render (DOM sync)
  render() {
    const p = this.player, b = this.boss;
    this.hud.setPlayer({ hp: p.hp, maxHp: p.maxHp, stamina: p.stamina, maxStamina: p.maxStamina, estus: p.estus });
    const parts = [];
    if (b.state === 'stagger') parts.push('STAGGERED');
    if (b.state === 'stunned') parts.push('STUNNED ' + Math.max(0, b.stateDur - b.stateT).toFixed(1) + 's');
    if (b.burning) parts.push('BURNING');
    if (b.phase === 2 && b.state !== 'dead') parts.push('PHASE II');
    this.hud.setBoss({ visible: this.started, hp: b.hp, maxHp: b.maxHp, posture: b.posture, status: parts.join(' · ') });

    let prompt = null;
    if (this.started && !this.over && !this.overview) {
      if (p.state === 'leap') prompt = 'J / 약공 — 낙하 내려찍기';
      else if (p.state === 'idle' || p.state === 'run') {
        const ctx = this.getContextAction();
        if (ctx.type === 'leap') prompt = (this.touchMode ? '구르기 버튼 — ' : 'SPACE — ') + '기둥 차고 도약';
        else if (ctx.type === 'vault') prompt = (this.touchMode ? '구르기 버튼 — ' : 'SPACE — ') + '잔해 뛰어넘기';
        else if (b.state === 'stagger') prompt = '보스 체간 붕괴 — 지금 베어라';
      }
    }
    this.hud.prompt(prompt);
  }

  step(dt) {
    dt = clamp(Number(dt) || 0, 0, 0.5);
    let remaining = dt;
    let guard = 0;
    while (remaining > 1e-6 && guard++ < 120) {
      const h = Math.min(remaining, 1 / 60);
      this.update(h);
      remaining -= h;
    }
    this.render();
    return this.getState();
  }

  // ================================================================ state
  getState() {
    const p = this.player, b = this.boss, c = this.counters, arena = this.arena;
    return {
      ready: true, started: this.started, paused: this.paused, time: +this.time.toFixed(3), frames: this.frames,
      playerHp: Math.round(p.hp * 10) / 10, playerMaxHp: p.maxHp, stamina: Math.round(p.stamina * 10) / 10, staminaMax: p.maxStamina,
      estus: p.estus, playerState: p.state, playerPos: [+p.pos.x.toFixed(2), +p.y.toFixed(2), +p.pos.z.toFixed(2)],
      airborne: p.y > 0.05 || p.state === 'leap' || p.state === 'plunge', lockOn: this.lockOn,
      bossHp: Math.round(b.hp * 10) / 10, bossMaxHp: b.maxHp, bossPosture: Math.round(b.posture * 10) / 10, bossPhase: b.phase,
      bossState: b.state, bossStunned: b.state === 'stunned', bossBurning: b.burning,
      bossPos: [+b.pos.x.toFixed(2), 0, +b.pos.z.toFixed(2)],
      intactPillars: arena.intactPillarCount(), brokenPillars: arena.brokenPillarCount(),
      cratesIntact: arena.intactCrateCount(), braziersUpright: arena.uprightBrazierCount(),
      debrisCount: arena.debrisCount(), activeFires: arena.activeFireCount(),
      lastAction: this.lastAction, fps: this.fps, hitstop: +this.hitstop.toFixed(3),
      parryCount: c.parryCount, leapCount: c.leapCount, plungeCount: c.plungeCount, vaultCount: c.vaultCount,
      rollCount: c.rollCount, lightCount: c.lightCount, heavyCount: c.heavyCount, hitCount: c.hitCount, dodgeCount: c.dodgeCount,
      pillarShatterCount: c.pillarShatterCount, crateBreakCount: c.crateBreakCount, brazierToppleCount: c.brazierToppleCount,
      blockedCount: c.blockedCount, bossStaggerCount: c.bossStaggerCount,
      victory: this.victory, defeat: this.defeat, overview: this.overview, camYaw: +this.camYaw.toFixed(3),
      audioReady: this.audio.ready,
    };
  }

  // ================================================================ debug / shorts capture hooks
  setOverview(on) {
    this.overview = !!on;
    if (on) { this._hideWarnings(); }
    else { this._camInit = false; }
    return this.overview;
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; this.hud.setPaused(false); }

  triggerBossChargeIntoPillar(idx) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const pillar = (idx != null && arena.pillars[idx] && arena.pillars[idx].intact)
      ? arena.pillars[idx] : arena.pillars.find((q) => q.intact);
    if (!pillar) return { ok: false, reason: 'no intact pillar' };
    this._resetActorTransient();
    const len = Math.hypot(pillar.x, pillar.z) || 1;
    const dir = { x: -pillar.x / len, z: -pillar.z / len };
    // warden lines up on the outer side of the pillar, 6.2 out (inside the arena wall)
    b.pos.set(pillar.x - dir.x * 6.2, 0, pillar.z - dir.z * 6.2);
    b.yaw = Math.atan2(dir.x, dir.z);
    b.atkDir.set(dir.x, 0, dir.z);
    b.chargeLocked = true;
    b.cooldown = 99;
    this.setBossState('charge_tele', 0.55);
    // player tucked just behind the pillar (the pillar shields them), offset clear of the brazier
    const px = -dir.z, pz = dir.x;
    p.pos.set(pillar.x + dir.x * 2.7 - px * 1.5, 0, pillar.z + dir.z * 2.7 - pz * 1.5);
    p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    p.stamina = Math.max(p.stamina, 50);
    this.lockOn = true; this.overview = false;
    this.camYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    this._camInit = false;
    this.lastAction = 'charge_telegraph';
    return { ok: true, pillarIndex: pillar.index, pillarPos: [pillar.x, pillar.z], bossPos: [b.pos.x, b.pos.z], playerPos: [p.pos.x, p.pos.z] };
  }

  triggerBrazierTopple(idx) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const bz = (idx != null && arena.braziers[idx]) ? arena.braziers[idx] : arena.braziers.find((q) => q.state === 'upright');
    if (!bz || bz.state !== 'upright') return { ok: false, reason: 'no upright brazier' };
    this._resetActorTransient();
    const len = Math.hypot(bz.x, bz.z) || 1;
    const dir = { x: -bz.x / len, z: -bz.z / len };     // falls toward the arena centre
    const fx = bz.x + dir.x * 1.55, fz = bz.z + dir.z * 1.55;
    // warden stands with its feet in the fire circle
    b.pos.set(fx + dir.x * 0.9, 0, fz + dir.z * 0.9);
    b.yaw = Math.atan2(-dir.x, -dir.z);
    b.cooldown = 99; b.state = 'idle'; b.stateT = 0; b.stateDur = 0;
    // player beside the brazier, on the dry side and clear of the camera→boss line
    p.pos.set(bz.x - dir.x * 0.9 - dir.z * 2.6, 0, bz.z - dir.z * 0.9 + dir.x * 2.6);
    p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    p.stamina = Math.max(p.stamina, 50);
    this.lockOn = true; this.overview = false;
    this.camYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    this._camInit = false;
    arena.toppleBrazier(bz, dir);
    this.lastAction = 'brazier_toppled';
    return { ok: true, brazierIndex: bz.index, fireCenter: [fx, fz], bossPos: [b.pos.x, b.pos.z], playerPos: [p.pos.x, p.pos.z] };
  }

  triggerPillarLeap(idx) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const pillar = (idx != null && arena.pillars[idx] && arena.pillars[idx].intact)
      ? arena.pillars[idx] : arena.pillars.find((q) => q.intact);
    if (!pillar) return { ok: false, reason: 'no intact pillar' };
    this._resetActorTransient();
    const len = Math.hypot(pillar.x, pillar.z) || 1;
    const inward = { x: -pillar.x / len, z: -pillar.z / len };
    const perp = { x: inward.z, z: -inward.x };
    // player stands beside the pillar (1.1 in, 1.7 sideways → 2.02 from the centre, inside leap range)
    p.pos.set(pillar.x + inward.x * 1.1 + perp.x * 1.7, 0, pillar.z + inward.z * 1.1 + perp.z * 1.7);
    p.stamina = p.maxStamina;
    // warden waits off-axis under the landing arc, so the pillar never sits between camera and fight
    b.pos.set(pillar.x + inward.x * 5.5 + perp.x * 1.5, 0, pillar.z + inward.z * 5.5 + perp.z * 1.5);
    b.yaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    b.cooldown = 99; b.state = 'idle'; b.stateT = 0; b.stateDur = 0;
    p.yaw = Math.atan2(-inward.x, -inward.z);
    this.lockOn = true; this.overview = false;
    this.camYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    this._camInit = false;
    const ok = this.startLeap(pillar);
    return { ok, pillarIndex: pillar.index, pillarPos: [pillar.x, pillar.z], bossPos: [b.pos.x, b.pos.z] };
  }

  plunge() { return this.doPlunge(); }

  triggerParry() {
    this._ensureStarted();
    if (this.over) this.reset();
    const p = this.player, b = this.boss;
    // do NOT clear posture here: two chained parries must break the warden
    this.hitstop = 0;
    p.pos.set(0, 0, 6.6); p.yaw = Math.PI;
    p.state = 'idle'; p.stateT = 0; p.y = 0; p.vy = 0; p.velX = 0; p.velZ = 0; p.buffer = null; p.bufferT = 0;
    p.stamina = p.maxStamina; p.iframe = false; p.parryActive = false;
    b.pos.set(0, 0, 3.5); b.yaw = 0;
    b.wave = null; b.cooldown = 99;
    this.setBossState('sweep_tele', 0.72);
    this.autoParryT = 3.0;
    this.lockOn = true; this.overview = false;
    this.camYaw = 0;
    this._camInit = false;
    this.lastAction = 'parry_armed';
    return { ok: true, postureBefore: b.posture };
  }

  triggerVault() {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const list = arena.lowObstacles();
    const obs = list.find((o) => o.kind === 'stub') || list[0];
    if (!obs) return { ok: false, reason: 'no low obstacle' };
    this._resetActorTransient();
    const len = Math.hypot(obs.x, obs.z) || 1;
    const inward = { x: -obs.x / len, z: -obs.z / len };
    p.pos.set(obs.x + inward.x * (obs.r + 0.75), 0, obs.z + inward.z * (obs.r + 0.75));
    p.stamina = Math.max(p.stamina, 40);
    p.yaw = Math.atan2(inward.x, inward.z);
    b.pos.set(obs.x - inward.x * 7.0, 0, obs.z - inward.z * 7.0);
    b.yaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    b.cooldown = 99; b.state = 'idle'; b.stateT = 0; b.stateDur = 0;
    this.lockOn = false;
    this.camYaw = Math.atan2(inward.x, inward.z);
    this._camInit = false;
    const ok = this.startVault(obs);
    return { ok, kind: obs.kind, at: [obs.x, obs.z], h: obs.h };
  }
}
