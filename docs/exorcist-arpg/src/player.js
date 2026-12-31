// TALISMAN: ASHES OF JOSEON — the Exorcist: quarter-view controls, sageum 3-hit combo, Talisman Seal, Spirit Draw, talisman dash
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle, TAU } from './util.js';
import { buildExorcist } from './characters.js';

export const PLAYER = {
  SPEED: 5.3, RADIUS: 0.42,
  COMBO_DUR: [0.34, 0.36, 0.52], COMBO_HIT: [0.10, 0.12, 0.21], COMBO_DMG: [17, 19, 34],
  COMBO_RANGE: [2.9, 2.9, 3.3], COMBO_ARC: [2.5, 2.5, 2.9], COMBO_KB: [3.2, 3.6, 8.0],
  TAL_CD: 3.2, TAL_COST: 20, TAL_RANGE: 9.0,
  DRAW_CD: 6.5, DRAW_COST: 30, DRAW_DIST: 7.8, DRAW_TIME: 0.12, DRAW_HOLD: 0.55, DRAW_DMG: 56, DRAW_WIDTH: 1.35,
  DASH_CD: 0.75, DASH_COST: 18, DASH_DIST: 5.4, DASH_TIME: 0.2,
  // ---- v4.4 #8 ONE SPIRIT, THREE USES: the gauge never regenerates on its own — only landing hits fills it.
  //      Talisman Seal 20 · Spirit Draw 30 · Mend 35 (heal 24). Healing always costs the skill you were saving for.
  SPIRIT_MAX: 100, SPIRIT_START: 35,
  MEND_COST: 35, MEND_HEAL: 24, MEND_TIME: 0.5, MEND_APPLY: 0.28,
  GAIN_SWORD: 7, GAIN_DRAW: 4,
  // ---- v4.4 #4 PERFECT TIMING: F parry window 0.03-0.20 s (170 ms); its front 0.10 s (0.03-0.13) is PERFECT.
  //      A dash / draw that slips a blow in its first 0.10 s is a PERFECT DODGE. Both arm a 2.0 s ×2 counter.
  PARRY_COST: 8, PARRY_DUR: 0.38, PARRY_ACTIVE_START: 0.03, PARRY_WINDOW: 0.20, PARRY_PERFECT: 0.10, PARRY_CD: 0.22,
  PERFECT_DODGE_WINDOW: 0.10, COUNTER_TIME: 2.0, COUNTER_MUL: 2,
};

const _tip = new THREE.Vector3();
const _base = new THREE.Vector3();

export class Player {
  constructor(scene, game) {
    this.scene = scene; this.game = game;
    this.effects = game.effects; this.audio = game.audio; this.hud = game.hud;
    this.pos = new THREE.Vector3(1.2, 0, 8.6);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.state = 'idle'; // idle | move | attack | talisman | draw | hold | dash | dead
    this.stateT = 0;
    this.maxHp = 100; this.hp = 100;
    this.maxSpirit = PLAYER.SPIRIT_MAX; this.spirit = PLAYER.SPIRIT_START;
    this.maxStamina = 100; this.stamina = 100;
    this.cdTalisman = 0; this.cdTalismanMax = PLAYER.TAL_CD;
    this.cdDraw = 0; this.cdDrawMax = PLAYER.DRAW_CD;
    this.cdDash = 0; this.cdDashMax = PLAYER.DASH_CD;
    this.invuln = 0; this.hurtFlash = 0;
    this.attackIdx = 0; this.attackT = -1; this.attackDur = 0.34; this.attackHitDone = false; this.comboQueue = false; this.comboTimer = 0;
    this.attackSeq = 0;
    this.drawDir = new THREE.Vector2(0, -1); this.drawFrom = new THREE.Vector3(); this.drawTo = new THREE.Vector3(); this.drawHitDone = false;
    this.dashDir = new THREE.Vector2(); this.dashFrom = new THREE.Vector3();
    this.talismanTarget = new THREE.Vector2();
    this.staminaDelay = 0; this.spiritDelay = 0;
    this.dead = false; this.deadT = 0;
    this.time = 0; this.trailOn = false;
    this.moveSpeed = 0;
    // v4.4 perfect timing / shared spirit state
    this.parryActive = false; this.parryDone = false; this.lastParryPerfect = false; this.parryCd = 0;
    this.perfectDodgeDone = false; this.counterT = 0; this.counterMul = PLAYER.COUNTER_MUL;
    this.mendDone = true;
    this.counters = { parry: 0, perfect: 0, perfectDodge: 0, mend: 0, counterHits: 0, parryAttempts: 0 };
    this.up = {
      dmg: 1, cdRate: 1, talRadius: 1, burnMult: 1, comboMult: 1, drawCdMult: 1, drawWidth: 1,
      chain: 0, lifesteal: 0, dashCdMult: 1, dashCostMult: 1, spRegen: 1, maxHpBonus: 0,
    };
    this.stats = { hits: 0, maxCombo: 0, comboCount: 0, comboT: 0 };
    this._build();
  }

  _build() {
    const ex = buildExorcist();
    this.rig = ex.rig; this.sword = ex.sword; this.bladeTip = ex.bladeTip; this.bladeBase = ex.bladeBase;
    this.root = new THREE.Group(); this.root.name = 'player'; this.root.scale.setScalar(1.12);
    this.root.add(this.rig);
    this.root.add(ex.cloth[0].mesh, ex.cloth[1].mesh);
    for (const e of ex.clothExtras) this.root.add(e);
    this.cloth = ex.cloth;
    // soft cool hero light so the exorcist reads against the dark wet flagstones
    const heroLight = new THREE.PointLight(0xacc4f5, 7.5, 7.5, 2.0);
    heroLight.position.set(0, 2.7, 0.7);
    this.root.add(heroLight);
    this.scene.add(this.root);

    this.mixer = new THREE.AnimationMixer(this.rig);
    this.clips = {}; this.actions = {};
    for (const c of (this.game.anims.player_windrunner || [])) this.clips[c.name] = c;
    for (const n of ['Idle_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Walk_Loop', 'Roll', 'Sword_Attack', 'Hit_Chest', 'Death01', 'Interact']) {
      if (this.clips[n]) this.actions[n] = this.mixer.clipAction(this.clips[n]);
    }
    this._anim = '';
    this._play('Idle_Loop', 0.2, 1);
    this.sync(0);
  }

  _play(name, fade = 0.12, ts = 1, once = false) {
    const a = this.actions[name]; if (!a) return null;
    for (const k in this.actions) {
      const o = this.actions[k];
      if (o !== a && (o.isRunning() || o.paused)) o.fadeOut(fade);
    }
    a.reset(); a.enabled = true; a.setEffectiveTimeScale(ts); a.setEffectiveWeight(1);
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    a.fadeIn(fade).play();
    this._anim = name;
    return a;
  }

  reset() {
    this.pos.set(1.2, 0, 8.6); this.vel.set(0, 0, 0); this.yaw = Math.PI;
    this.maxHp = 100; this.hp = 100; this.spirit = PLAYER.SPIRIT_START; this.stamina = 100;
    this.state = 'idle'; this.stateT = 0; this.dead = false; this.deadT = 0; this.invuln = 0;
    this.cdTalisman = 0; this.cdDraw = 0; this.cdDash = 0;
    this.attackT = -1; this.attackIdx = 0; this.comboQueue = false; this.comboTimer = 0; this.trailOn = false;
    this.parryActive = false; this.parryDone = false; this.lastParryPerfect = false; this.parryCd = 0;
    this.perfectDodgeDone = false; this.counterT = 0; this.counterMul = PLAYER.COUNTER_MUL; this.mendDone = true;
    this.counters = { parry: 0, perfect: 0, perfectDodge: 0, mend: 0, counterHits: 0, parryAttempts: 0 };
    this.up = { dmg: 1, cdRate: 1, talRadius: 1, burnMult: 1, comboMult: 1, drawCdMult: 1, drawWidth: 1, chain: 0, lifesteal: 0, dashCdMult: 1, dashCostMult: 1, spRegen: 1, maxHpBonus: 0 };
    this.stats = { hits: 0, maxCombo: 0, comboCount: 0, comboT: 0 };
    this._clearPose();
    this._play('Idle_Loop', 0.1, 1);
    this.sync(0);
  }

  _clearPose() {
    for (const k in this.actions) { const a = this.actions[k]; a.paused = false; a.stop(); }
  }

  addMaxHp(n, heal = true) { this.maxHp += n; if (heal) this.hp = Math.min(this.maxHp, this.hp + n); }

  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }

  /** v4.4 #8: SPIRIT only comes from landing hits (sword 7 / enemy, Spirit Draw 4 / enemy); nothing regenerates over time. */
  gainSpirit(n) {
    if (n <= 0) return 0;
    const before = this.spirit;
    this.spirit = Math.min(this.maxSpirit, this.spirit + n * this.up.spRegen);
    return this.spirit - before;
  }

  hurt(n, fromX = null, fromZ = null) {
    if (this.dead || this.game.state !== 'play' || this.game.god) return false;
    // v4.4 #4 PERFECT TIMING — an F parry in its active window turns the blow away; the front 100 ms is PERFECT
    if (this.state === 'parry' && this.parryActive && !this.parryDone) {
      const perfect = this.stateT >= PLAYER.PARRY_ACTIVE_START - 1e-6 && this.stateT <= PLAYER.PARRY_ACTIVE_START + PLAYER.PARRY_PERFECT + 1e-6;
      this.game.onPlayerParry(perfect, n, fromX, fromZ, this.stateT);
      return false;
    }
    if (this.invuln > 0) {
      // v4.4 #4 — just-dodge: a blow that sweeps through the first 100 ms of dash / draw i-frames is PERFECT
      if (!this.perfectDodgeDone && this.stateT <= PLAYER.PERFECT_DODGE_WINDOW + 1e-6 && (this.state === 'dash' || this.state === 'draw')) {
        this.perfectDodgeDone = true;
        this.game.onPerfectDodge(n, fromX, fromZ);
      }
      return false;
    }
    this.hp = Math.max(0, this.hp - n);
    this.invuln = 0.65; this.hurtFlash = 0.3;
    // v4.4: an early / late parry that misses its window is punished — the guard breaks into a flinch
    if (this.state === 'parry') { this.state = 'idle'; this.stateT = 0; this.parryActive = false; }
    this.hud.damage(this.pos.x, 2.0, this.pos.z, `-${Math.round(n)}`, 'player');
    this.audio.hurt(); this.effects.shake(0.22, 0.22);
    this.effects.hitSparks(this.pos.x, 1.2, this.pos.z, 0, 0, 8, [1.0, 0.2, 0.2], 4);
    if (fromX !== null) {
      const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, l = Math.hypot(dx, dz) || 1;
      this.vel.x += (dx / l) * 6; this.vel.z += (dz / l) * 6;
    }
    if (this.state === 'idle' || this.state === 'move') this._play('Hit_Chest', 0.05, 2.2, true);
    if (this.hp <= 0) { this.dead = true; this.state = 'dead'; this.deadT = 0; this._play('Death01', 0.08, 1.1, true); this.audio.death(); this.game.onPlayerDeath(); }
    return true;
  }

  _faceAim() {
    const a = this.game.aim;
    const dx = a.x - this.pos.x, dz = a.z - this.pos.z;
    if (dx * dx + dz * dz > 0.01) this.yaw = Math.atan2(dx, dz);
  }

  _startAttack(idx) {
    this.state = 'attack'; this.stateT = 0; this.attackIdx = idx; this.attackT = 0;
    this.attackDur = PLAYER.COMBO_DUR[idx]; this.attackHitDone = false; this.comboQueue = false;
    this.attackSeq++;
    this._faceAim();
    const a = this._play('Sword_Attack', 0.04, 1.42 / this.attackDur, true);
    if (a) a.time = 0;
    this.audio.swing(idx);
    this.trailOn = true;
    this.effects.trail.begin();
    if (idx === 2) this.effects.flash(this.pos.x + Math.sin(this.yaw) * 1.2, 1.3, this.pos.z + Math.cos(this.yaw) * 1.2, 0xff7a4a, 2.6, 0.14);
  }

  _doComboHit() {
    const i = this.attackIdx;
    const dmg = PLAYER.COMBO_DMG[i] * this.up.dmg * (i === 2 ? this.up.comboMult : 1);
    const fx = this.pos.x + Math.sin(this.yaw) * 1.1, fz = this.pos.z + Math.cos(this.yaw) * 1.1;
    const res = this.game.hitArc(fx, fz, this.yaw, PLAYER.COMBO_RANGE[i], PLAYER.COMBO_ARC[i], dmg, PLAYER.COMBO_KB[i] + i * 1.5, i === 2 ? 'heavy' : 'slash', this.pos, i === 2);
    this.audio.hit(i === 2);
    if (res.hits > 0) {
      this.game.addHitstop(i === 2 ? 0.09 : 0.042);
      this.effects.shake(i === 2 ? 0.34 : 0.14, 0.2);
      if (i === 2) {
        this.effects.ring(fx, 0.1, fz, 0.4, 3.4, 0.32, 0xff7a5a, 0.8);
        this.effects.talismanScraps(fx, 1.1, fz, 10, 4.5);
        this.effects.leafBurst(fx, fz, 7, 3.0);
        this.effects.smokePuff(fx, 0.3, fz, 5, [0.4, 0.36, 0.42], 16, 2.2);
      }
      // lifesteal
      if (this.up.lifesteal > 0) this.heal(this.up.lifesteal * res.hits);
      // v4.4 #8: landing sword hits are the only way to fill SPIRIT (+7 per enemy struck)
      this.gainSpirit(PLAYER.GAIN_SWORD * res.hits);
      // combo counter
      this.stats.comboT = 2.4; this.stats.comboCount++; if (this.stats.comboCount > this.stats.maxCombo) this.stats.maxCombo = this.stats.comboCount;
    }
  }

  _startTalisman() {
    this._faceAim();
    const a = this.game.aim;
    let dx = a.x - this.pos.x, dz = a.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > PLAYER.TAL_RANGE) { dx *= PLAYER.TAL_RANGE / d; dz *= PLAYER.TAL_RANGE / d; }
    this.talismanTarget.set(this.pos.x + dx, this.pos.z + dz);
    this.state = 'talisman'; this.stateT = 0; this.talismanFired = false;
    this._play('Interact', 0.06, 3.2, true);
    this.audio.talismanThrow();
    this.spirit = Math.max(0, this.spirit - PLAYER.TAL_COST); this.spiritDelay = 0.7;
    this.cdTalismanMax = PLAYER.TAL_CD; this.cdTalisman = PLAYER.TAL_CD;
    this.hud.pulse('talisman');
  }

  _startDraw() {
    this._faceAim();
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    this.drawDir.set(dx, dz);
    this.drawFrom.copy(this.pos);
    // collision-checked travel
    let tx = this.pos.x, tz = this.pos.z;
    const steps = 26, stepLen = PLAYER.DRAW_DIST / steps;
    for (let s = 0; s < steps; s++) {
      const nx = tx + dx * stepLen, nz = tz + dz * stepLen;
      const t = this.game.resolveCollision(nx, nz, 0.3);
      tx = t.x; tz = t.z;
    }
    this.drawTo.set(tx, 0, tz);
    this.state = 'draw'; this.stateT = 0; this.drawHitDone = false; this.perfectDodgeDone = false;
    this.spirit = Math.max(0, this.spirit - PLAYER.DRAW_COST); this.spiritDelay = 0.7;
    this.cdDrawMax = PLAYER.DRAW_CD; this.cdDraw = PLAYER.DRAW_CD * this.up.drawCdMult;
    this.invuln = Math.max(this.invuln, PLAYER.DRAW_TIME + PLAYER.DRAW_HOLD + 0.05);
    this.hud.pulse('draw');
    // animation: slice the Sword_Attack clip at the contact frame for the flash
    const a = this._play('Sword_Attack', 0.02, 14, true);
    if (a) a.time = 0.32;
    this.audio.draw();
    this.trailOn = false;
    this.effects.trail.begin();
    this.effects.flash(this.pos.x, 1.2, this.pos.z, 0xff5040, 4.5, 0.18);
    this.effects.ring(this.pos.x, 0.1, this.pos.z, 0.4, 3.2, 0.3, 0xff3a40, 0.9);
    this.effects.talismanScraps(this.pos.x, 1.0, this.pos.z, 14, 4.5);
    this.effects.shake(0.2, 0.2);
  }

  _startDash() {
    const mv = this.game.moveInput;
    let dx = mv.x, dz = mv.z;
    if (dx * dx + dz * dz < 0.01) { dx = Math.sin(this.yaw); dz = Math.cos(this.yaw); }
    const l = Math.hypot(dx, dz) || 1;
    this.dashDir.set(dx / l, dz / l);
    this.dashFrom.copy(this.pos);
    this.state = 'dash'; this.stateT = 0; this.perfectDodgeDone = false;
    this.invuln = Math.max(this.invuln, 0.30);
    this.stamina = Math.max(0, this.stamina - PLAYER.DASH_COST * this.up.dashCostMult); this.staminaDelay = 0.45;
    this.cdDashMax = PLAYER.DASH_CD; this.cdDash = PLAYER.DASH_CD * this.up.dashCdMult;
    this.yaw = Math.atan2(this.dashDir.x, this.dashDir.y);
    this._play('Roll', 0.03, 1.47 / PLAYER.DASH_TIME * 0.82, true);
    this.audio.dash();
    this.hud.pulse('dash');
  }

  /** v4.4 #4 F — Spirit Ward parry: a sharp raised-blade guard, 0.03-0.20 s active, first 0.10 s PERFECT. */
  _startParry() {
    if (this.parryCd > 0 || this.stamina < PLAYER.PARRY_COST) return false;
    this._faceAim();
    this.stamina = Math.max(0, this.stamina - PLAYER.PARRY_COST); this.staminaDelay = 0.45;
    this.parryCd = PLAYER.PARRY_CD;
    this.state = 'parry'; this.stateT = 0; this.parryActive = false; this.parryDone = false; this.lastParryPerfect = false;
    this.counters.parryAttempts++;
    this._play('Interact', 0.03, 3.6, true);
    this.audio.parrySwing();
    return true;
  }

  /** v4.4 #8 R — MEND: the same SPIRIT gauge (35) spent on a short heal (+24 vitality at 0.28 s), committed for 0.5 s. */
  _startMend() {
    if (this.hp >= this.maxHp || this.spirit < PLAYER.MEND_COST) return false;
    this._faceAim();
    this.state = 'mend'; this.stateT = 0; this.mendDone = false;
    this.spirit = Math.max(0, this.spirit - PLAYER.MEND_COST); this.spiritDelay = 0.7;
    this._play('Interact', 0.06, 2.4, true);
    this.audio.mend();
    this.hud.pulse('mend');
    return true;
  }

  // ── main update ──
  update(dt, input, time) {
    this.time = time;
    this.stateT += dt; this.invuln = Math.max(0, this.invuln - dt); this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.cdTalisman = Math.max(0, this.cdTalisman - dt * this.up.cdRate);
    this.cdDraw = Math.max(0, this.cdDraw - dt * this.up.cdRate);
    this.cdDash = Math.max(0, this.cdDash - dt * this.up.cdRate);
    if (this.parryCd > 0) this.parryCd = Math.max(0, this.parryCd - dt);
    if (this.counterT > 0) this.counterT = Math.max(0, this.counterT - dt);
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.attackIdx = 0; }
    if (this.stats.comboT > 0) { this.stats.comboT -= dt; if (this.stats.comboT <= 0) this.stats.comboCount = 0; }
    // resources — v4.4 #8: SPIRIT has NO passive regeneration (the gauge only fills from landing hits); stamina still recovers
    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    if (this.staminaDelay <= 0) this.stamina = Math.min(this.maxStamina, this.stamina + 26 * dt);

    if (this.dead) {
      this.deadT += dt; this.vel.multiplyScalar(Math.exp(-6 * dt));
      this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
      this.mixer.update(dt);
      this.sync(dt); return;
    }

    const wish = input.move; // {x,z} world-space unit-ish vector
    let mvx = 0, mvz = 0;
    let busy = false;

    if (this.state === 'attack') {
      busy = true;
      this.attackT += dt;
      // snappy lunge early in the swing
      const lunge = this.attackT < 0.13 ? (this.attackIdx === 2 ? 4.4 : 3.4) : 0;
      mvx = Math.sin(this.yaw) * lunge; mvz = Math.cos(this.yaw) * lunge;
      // queue next combo
      if (input.attackPressed && this.attackT > 0.10 && this.attackIdx < 2) this.comboQueue = true;
      // active blade trail window
      const i = this.attackIdx, hitT = PLAYER.COMBO_HIT[i];
      // hit check
      if (!this.attackHitDone && this.attackT >= hitT) { this.attackHitDone = true; this._doComboHit(); }
      if (this.attackT >= this.attackDur) {
        this.attackT = -1; this.trailOn = false;
        if (this.comboQueue && this.attackIdx < 2) { this._startAttack(this.attackIdx + 1); }
        else { this.attackIdx = 0; this.comboTimer = 0; this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.14, 1); }
      }
    } else if (this.state === 'talisman') {
      busy = true;
      if (!this.talismanFired && this.stateT > 0.12) {
        this.talismanFired = true;
        this.game.castSeal(this.talismanTarget.x, this.talismanTarget.y);
      }
      if (this.stateT >= 0.3) { this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.14, 1); }
    } else if (this.state === 'draw') {
      busy = true;
      const k = clamp(this.stateT / PLAYER.DRAW_TIME, 0, 1);
      const e = k * k * (3 - 2 * k);
      this.pos.x = lerp(this.drawFrom.x, this.drawTo.x, e);
      this.pos.z = lerp(this.drawFrom.z, this.drawTo.z, e);
      // afterimages + scrap trail along the path
      if (Math.random() < 0.9) this.effects.afterimage(this.pos.x + (Math.random() - 0.5) * 0.5, this.pos.z + (Math.random() - 0.5) * 0.5, 0.5, this.yaw + (Math.random() - 0.5) * 0.5, 0xff4a3a, 0.9 + Math.random() * 0.25);
      if (!this.drawHitDone) {
        this.drawHitDone = true;
        const w = PLAYER.DRAW_WIDTH * this.up.drawWidth;
        const res = this.game.hitLine(this.drawFrom.x, this.drawFrom.z, this.drawTo.x, this.drawTo.z, w, PLAYER.DRAW_DMG * this.up.dmg, 9.5, 'draw');
        const ex = clamp(this.pos.x + this.drawDir.x * (PLAYER.DRAW_DIST * 0.62), -15, 15), ez = clamp(this.pos.z + this.drawDir.y * (PLAYER.DRAW_DIST * 0.62), -15, 15);
        this.effects.castDrawSlash(this.drawFrom.x, this.drawFrom.z, ex, ez, 0.72 * this.up.drawWidth, 0.86);
        if (res.hits > 0) {
          this.game.addHitstop(0.105);
          this.effects.shake(0.42, 0.3); this.audio.drawHit();
          this.effects.talismanScraps(this.pos.x, 1.0, this.pos.z, 14, 5.5);
          this.effects.ring(this.pos.x, 0.1, this.pos.z, 0.5, 4.2, 0.36, 0xff4040, 0.95);
          if (this.up.lifesteal > 0) this.heal(this.up.lifesteal * res.hits);
          // v4.4 #8: the Spirit Draw feeds a little SPIRIT back per enemy pierced (+4)
          this.gainSpirit(PLAYER.GAIN_DRAW * res.hits);
          this.stats.comboCount += res.hits; if (this.stats.comboCount > this.stats.maxCombo) this.stats.maxCombo = this.stats.comboCount; this.stats.comboT = 2.4;
        } else { this.effects.shake(0.18, 0.2); }
      }
      if (this.stateT >= PLAYER.DRAW_TIME) {
        this.state = 'hold'; this.stateT = 0;
        // freezes on the follow-through pose
        const a = this.actions.Sword_Attack;
        if (a) { a.paused = true; a.time = 0.52; }
        this.effects.talismanScraps(this.drawTo.x, 1.0, this.drawTo.z, 10, 3.6);
      }
    } else if (this.state === 'hold') {
      busy = true;
      if (this.stateT >= PLAYER.DRAW_HOLD) {
        const a = this.actions.Sword_Attack; if (a) a.paused = false;
        this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.16, 1);
      }
    } else if (this.state === 'dash') {
      busy = true;
      const k = clamp(this.stateT / PLAYER.DASH_TIME, 0, 1);
      const e = 1 - Math.pow(1 - k, 2.2);
      const dist = PLAYER.DASH_DIST * e;
      const t = this.game.resolveCollision(this.dashFrom.x + this.dashDir.x * dist, this.dashFrom.z + this.dashDir.y * dist, PLAYER.RADIUS);
      this.pos.x = t.x; this.pos.z = t.z;
      if (Math.random() < 0.85) this.effects.afterimage(this.pos.x, this.pos.z, 0.36, this.yaw, 0xff3a30, 0.95);
      if (this.stateT >= PLAYER.DASH_TIME) { this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.12, 1); }
    } else if (this.state === 'parry') {
      busy = true;
      this.parryActive = this.stateT >= PLAYER.PARRY_ACTIVE_START && this.stateT <= PLAYER.PARRY_WINDOW;
      if (this.stateT >= PLAYER.PARRY_DUR) { this.parryActive = false; this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.12, 1); }
    } else if (this.state === 'parry_success') {
      busy = true;
      if (this.stateT >= 0.32) { this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.1, 1); }
    } else if (this.state === 'mend') {
      busy = true;
      if (!this.mendDone && this.stateT >= PLAYER.MEND_APPLY) {
        this.mendDone = true;
        this.heal(PLAYER.MEND_HEAL);
        this.counters.mend++;
        this.effects.ring(this.pos.x, 0.1, this.pos.z, 0.4, 2.6, 0.34, 0xffd27a, 0.85);
        this.effects.flash(this.pos.x, 1.2, this.pos.z, 0xffd27a, 2.4, 0.24);
        this.effects.emberBurst(this.pos.x, 1.1, this.pos.z, 12, [1.0, 0.85, 0.45], 2.6, 2.6);
      }
      if (this.stateT >= PLAYER.MEND_TIME) { this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.14, 1); }
    }

    if (!busy) {
      // ── free actions ──
      if (input.attackPressed) { this._startAttack(this.comboTimer > 0 ? Math.min(2, this.attackIdx + 1) : 0); }
      else if ((input.talismanPressed || input.talismanHeld) && this.cdTalisman <= 0 && this.spirit >= PLAYER.TAL_COST) { this._startTalisman(); }
      else if (input.drawPressed && this.cdDraw <= 0 && this.spirit >= PLAYER.DRAW_COST) { this._startDraw(); }
      else if (input.parryPressed) { this._startParry(); if (this.state !== 'parry' && (input.dashPressed && this.cdDash <= 0 && this.stamina >= PLAYER.DASH_COST * this.up.dashCostMult)) this._startDash(); }
      else if (input.mendPressed && this.spirit >= PLAYER.MEND_COST && this.hp < this.maxHp) { this._startMend(); }
      else if (input.dashPressed && this.cdDash <= 0 && this.stamina >= PLAYER.DASH_COST * this.up.dashCostMult) { this._startDash(); }
      else {
        // movement
        const sp = PLAYER.SPEED * (this._slow? 0.6 : 1);
        mvx = wish.x * sp; mvz = wish.z * sp;
        const moving = wish.x * wish.x + wish.z * wish.z > 0.01;
        if (moving) {
          const ty = Math.atan2(wish.x, wish.z);
          this.yaw = dampAngle(this.yaw, ty, 16, dt);
          if (this.state !== 'move') { this.state = 'move'; this._play('Jog_Fwd_Loop', 0.14, 1.15); }
        } else {
          this._faceAim();
          if (this.state !== 'idle') { this.state = 'idle'; this.stateT = 0; this._play('Idle_Loop', 0.16, 1); }
        }
      }
    }

    // integrate velocity (knockback + movement) with collision
    if (!(this.state === 'draw' || this.state === 'dash')) {
      const acc = 1 - Math.exp(-(this.state === 'attack' ? 30 : 18) * dt);
      this.vel.x += (mvx - this.vel.x) * acc; this.vel.z += (mvz - this.vel.z) * acc;
      if (this.state !== 'attack') {
        const r = this.game.resolveCollision(this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt, PLAYER.RADIUS);
        this.pos.x = r.x; this.pos.z = r.z;
      } else {
        const r = this.game.resolveCollision(this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt, PLAYER.RADIUS);
        this.pos.x = r.x; this.pos.z = r.z;
      }
    }
    this.moveSpeed = Math.hypot(this.vel.x, this.vel.z);

    // animation speed for locomotion
    if (this.state === 'move') {
      const a = this.actions.Jog_Fwd_Loop; if (a) a.setEffectiveTimeScale(clamp(0.8 + this.moveSpeed * 0.11, 0.8, 1.6));
    }

    this.mixer.update(dt);
    this.sync(dt);

    // blade trail sampling during attack arcs
    if (this.state === 'attack') {
      const i = this.attackIdx, hitT = PLAYER.COMBO_HIT[i];
      if (this.attackT >= hitT - 0.075 && this.attackT <= hitT + 0.07) {
        this.bladeTip.getWorldPosition(_tip); this.bladeBase.getWorldPosition(_base);
        this.effects.trail.add(_base, _tip, time);
      }
    } else if (this.state === 'hold') {
      // lingering thin blade ribbon during the draw hold
      if (this.stateT < 0.3 && this.stateT % 0.03 < dt) {
        this.bladeTip.getWorldPosition(_tip); this.bladeBase.getWorldPosition(_base);
        this.effects.trail.add(_base, _tip, time);
      }
    }
  }

  sync(dt) {
    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.y = this.yaw;
    // cloth sway
    const sway = clamp(this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw), -3, 3) * 0.03 + (this.state === 'draw' ? 0.08 : 0);
    for (const c of this.cloth) c.update(this.time, sway, 1 + this.moveSpeed * 0.12);
  }
}
