// TALISMAN: ASHES OF JOSEON — horde (Wraiths, Cursed Ghouls) and the boss (The Cursed Warden)
// All enemies are 65-bone skinned rigs driven by AnimationMixer clip state machines (no tilt hacks).
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle, TAU } from './util.js';
import { cloneSkeletal, buildGhoul, buildWraith, buildBossGear } from './characters.js';
import { makeGlow } from './textures.js';

const GLOW_TEX = () => makeGlow(64, 'rgba(255,255,255,1)', 'rgba(255,255,255,0.35)');

export const ENEMY = {
  wraith: { hp: 26, speed: 3.9, radius: 0.42, dmg: 9, scale: 0.95, knock: 1.0 },
  ghoul: { hp: 46, speed: 3.05, radius: 0.5, dmg: 12, scale: 1.0, knock: 0.75 },
  boss: { hp: 820, speed: 2.35, radius: 1.75, dmg: 30, scale: 2.55 },
};

let _glow = null;
function glowSprite(color, scale, opacity = 0.9) {
  _glow ||= GLOW_TEX();
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: _glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sp.scale.set(scale, scale, 1);
  return sp;
}

const _v = new THREE.Vector3();

export class EnemyManager {
  constructor(scene, game) {
    this.scene = scene; this.game = game;
    this.list = [];
    this.fireballs = [];
    this._fbPool = [];
  }

  // ── rig factory ──
  _makeWraith() {
    const w = buildWraith();
    const root = new THREE.Group();
    root.add(w.rig); root.add(w.cloth[0].mesh); root.add(w.aura);
    const clips = {}; for (const c of (this.game.anims.player_windrunner || [])) clips[c.name] = c;
    const mixer = new THREE.AnimationMixer(w.rig);
    const actions = {};
    for (const n of ['Idle_Loop', 'Jog_Fwd_Loop', 'Walk_Loop', 'Sword_Attack', 'Hit_Chest', 'Death01', 'Roll']) if (clips[n]) actions[n] = mixer.clipAction(clips[n]);
    return { root, rig: w.rig, mixer, actions, cloth: w.cloth, aura: w.aura, ghost: w.ghost };
  }
  _makeGhoul() {
    const g = buildGhoul();
    const root = new THREE.Group();
    root.add(g.rig); root.add(g.cloth[0].mesh);
    const clips = {}; for (const c of (this.game.anims.sentinel_knight || [])) clips[c.name] = c;
    const mixer = new THREE.AnimationMixer(g.rig);
    const actions = {};
    for (const n of ['Idle_Loop', 'Sword_Idle', 'Walk_Loop', 'Jog_Fwd_Loop', 'Attack_Windup', 'Attack_Strike', 'Attack_Recover', 'Hit_Chest', 'Death01']) if (clips[n]) actions[n] = mixer.clipAction(clips[n]);
    return { root, rig: g.rig, mixer, actions, cloth: g.cloth };
  }
  _makeBoss() {
    const rig = cloneSkeletal('boss_warden');
    const gear = buildBossGear(rig);
    const root = new THREE.Group();
    root.add(rig);
    const clips = {}; for (const c of (this.game.anims.boss_warden || [])) clips[c.name] = c;
    const mixer = new THREE.AnimationMixer(rig);
    const actions = {};
    for (const n of ['Sword_Idle', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Attack_Windup', 'Attack_Strike', 'Attack_Recover', 'Hit_Chest', 'Death01']) if (clips[n]) actions[n] = mixer.clipAction(clips[n]);
    const core = glowSprite(0xff7a20, 1.25, 0.5); core.position.set(0, 1.36, 0.34); rig.add(core);
    return { root, rig, mixer, actions, cloth: [], aura: core, sword: gear.sword, bladeTip: gear.bladeTip };
  }

  spawn(type, x, z, opts = {}) {
    const def = ENEMY[type];
    const built = type === 'wraith' ? this._makeWraith() : type === 'ghoul' ? this._makeGhoul() : this._makeBoss();
    const e = {
      type, def, ...built,
      pos: new THREE.Vector3(x, 0, z), yaw: opts.yaw ?? 0,
      hp: opts.hp ?? def.hp, maxHp: opts.hp ?? def.hp,
      state: 'spawn', stateT: 0, stateDur: 0.7, dead: false, deadT: 0, remove: false,
      kx: 0, kz: 0, hitDone: false, hurtFlash: 0, staggerAcc: 0, burn: null,
      speed: def.speed * (opts.speedMul ?? 1),
      scale: def.scale * (opts.scaleMul ?? (type === 'ghoul' ? 0.94 + Math.random() * 0.14 : 0.92 + Math.random() * 0.14)),
      radius: def.radius * (opts.scaleMul ?? 1),
      phase: 1, pattern: null, lastPattern: '', showBar: false, enraged: false,
      aggro: 0, atkCd: 0.4 + Math.random() * 0.8, hover: type === 'wraith' ? 0.22 + Math.random() * 0.12 : 0, seed: Math.random() * 10,
      hitFlashT: 0, spawnY: 0,
    };
    root_setup(e);
    this.scene.add(e.root);
    this.list.push(e);
    return e;
  }

  // ── damage API ──
  applyDamage(e, dmg, kind = 'slash', kb = 0, nx = 0, nz = 0, src = null) {
    if (e.dead || e.state === 'spawn' || e.state === 'intro') return 0;
    let d = dmg;
    if (e.type === 'boss') {
      if (e.state === 'stagger' || e.state === 'charge_stun') d *= 1.35;
      if (e.state === 'charge') d *= 0.6;
      if (e.state === 'idle' || e.starting) d *= 1.0;
      e.staggerAcc += d;
    }
    e.hp -= d;
    e.hurtFlash = 0.13;
    const kres = e.type === 'boss' ? 0.12 : (e.type === 'ghoul' ? 0.72 : 1.0);
    e.kx += nx * kb * kres; e.kz += nz * kb * kres;
    const col = kind === 'draw' ? 'draw' : kind === 'heavy' ? 'heavy' : kind === 'burn' ? 'burn' : '';
    const yy = e.type === 'boss' ? 3.4 : 1.55;
    this.game.hud.damage(e.pos.x + (Math.random() - 0.5) * 0.5, yy + Math.random() * 0.3, e.pos.z, String(Math.round(d)), col);
    this.game.effects.hitSparks(e.pos.x, yy * 0.72, e.pos.z, nx, nz, kind === 'draw' ? 22 : 10, kind === 'burn' ? [1.0, 0.5, 0.2] : [1.0, 0.78, 0.4], kind === 'heavy' ? 8 : 6);
    if (kind !== 'burn' && kind !== 'talisman') e.hitFlashT = 0.1;

    // knockback stagger for light enemies (not while attacking heavily)
    if (e.type !== 'boss' && (kind === 'heavy' || kind === 'draw' || kind === 'talisman') && !e.dead) {
      if (e.state === 'windup' || e.state === 'strike' || e.state === 'chase' || e.state === 'recover') {
        e.prevState = 'chase';
        this._setState(e, 'stagger', 0.32);
      }
    }
    if (e.type === 'boss') {
      // poise break -> stagger opening
      if (e.staggerAcc >= 210 && e.state !== 'stagger' && e.state !== 'charge' && e.state !== 'charge_stun' && e.state !== 'dead') {
        e.staggerAcc = 0; this._bossStagger(e, 1.15);
      }
      // phase 2
      if (e.phase === 1 && e.hp <= e.maxHp * 0.5 && e.hp > 0) {
        e.phase = 2; e.enraged = true; e.speed *= 1.25;
        this.game.audio.bossRoar(); this.game.effects.shake(0.5, 0.5);
        this.game.hud.banner('THE WARDEN RAGES', 'ITS IRON MASK SPLITS WITH LIGHT', 2.0);
        this.game.effects.fireBurst(e.pos.x, 0.2, e.pos.z, 4.5, 60);
        this.game.effects.ring(e.pos.x, 0.15, e.pos.z, 1, 9, 0.5, 0xff5a2a, 0.9);
      }
    }
    if (e.hp <= 0 && !e.dead) this._kill(e, kind);
    return d;
  }

  hitArc(x, z, yaw, radius, arc, dmg, kb, kind, src, heavy = false) {
    let hits = 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const e of this.list) {
      if (e.dead || e.state === 'spawn' || e.state === 'intro') continue;
      const dx = e.pos.x - x, dz = e.pos.z - z, d = Math.hypot(dx, dz);
      if (d > radius + e.radius) continue;
      if (d > 1.3 + e.radius) {
        const dot = (dx * fx + dz * fz) / d;
        if (dot < Math.cos(arc / 2)) continue;
      }
      const nx = dx / (d || 1), nz = dz / (d || 1);
      this.applyDamage(e, dmg, kind, kb, nx, nz, src);
      hits++;
    }
    return { hits };
  }

  hitLine(x0, z0, x1, z1, width, dmg, kb, kind) {
    let hits = 0;
    const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
    for (const e of this.list) {
      if (e.dead || e.state === 'spawn' || e.state === 'intro') continue;
      let t = ((e.pos.x - x0) * dx + (e.pos.z - z0) * dz) / L2; t = clamp(t, 0, 1);
      const px = x0 + dx * t, pz = z0 + dz * t;
      const d = Math.hypot(e.pos.x - px, e.pos.z - pz);
      if (d > width * 0.5 + e.radius) continue;
      const nx = (dx / Math.sqrt(L2)) * 0.55 + (e.pos.x - px) / (d || 1) * 0.45;
      const nz = (dz / Math.sqrt(L2)) * 0.55 + (e.pos.z - pz) / (d || 1) * 0.45;
      this.applyDamage(e, dmg, kind, kb, nx, nz, null);
      hits++;
    }
    return { hits };
  }

  nearest(x, z, maxD = 999) {
    let best = null, bd = maxD;
    for (const e of this.list) {
      if (e.dead || e.state === 'spawn' || e.state === 'intro') continue;
      const d = Math.hypot(e.pos.x - x, e.pos.z - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  aliveCount() { return this.list.filter((e) => !e.dead && e.type !== 'boss').length; }
  boss() { return this.list.find((e) => e.type === 'boss') || null; }

  clearAll() {
    for (const e of this.list) { this.scene.remove(e.root); e.remove = true; this._disposeEnemy(e); }
    this.list.length = 0;
    for (const f of this.fireballs) this._releaseFb(f);
    this.fireballs.length = 0;
  }

  _disposeEnemy(e) {
    e.mixer.stopAllAction();
    e.root.traverse((o) => { if (o.isMesh && o.geometry) { /* shared/rig geometries: skip dispose of shared assets */ } });
  }

  // ── animation control ──
  _play(e, name, fade = 0.14, ts = 1, once = false) {
    const a = e.actions[name]; if (!a) return null;
    for (const k in e.actions) {
      const o = e.actions[k];
      if (o !== a && (o.isRunning() || o.paused)) o.fadeOut(fade);
    }
    a.reset(); a.enabled = true; a.setEffectiveTimeScale(ts); a.setEffectiveWeight(1);
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    a.fadeIn(fade).play();
    return a;
  }

  _setState(e, name, dur = 0) {
    e.state = name; e.stateT = 0; e.stateDur = dur; e.hitDone = false;
  }

  // ── death ──
  _kill(e, kind) {
    e.dead = true; e.deadT = 0; this._setState(e, 'dead', 99);
    const ex = e.pos.x, ez = e.pos.z;
    if (e.type === 'boss') {
      this._play(e, 'Death01', 0.1, 0.85, true);
      e.showBar = false;
      this.game.onBossDeath(e);
    } else {
      this._play(e, 'Death01', 0.06, e.type === 'wraith' ? 1.5 : 1.1, true);
      this.game.audio.kill();
      const vy = e.type === 'wraith' ? 1.2 : 1.0;
      this.game.effects.smokePuff(ex, vy, ez, 6, e.type === 'wraith' ? [0.5, 0.35, 0.9] : [0.35, 0.5, 0.42], 20, 1.8);
      this.game.effects.emberBurst(ex, vy, ez, 10, e.type === 'wraith' ? [0.62, 0.42, 1.0] : [1.0, 0.6, 0.25], 3.5, 3.0);
      this.game.effects.talismanScraps(ex, vy, ez, 6, 3.2);
      this.game.onEnemyKilled(e, kind);
    }
  }

  // ── boss helpers ──
  _bossStagger(e, dur) {
    this._setState(e, 'stagger', dur);
    this._play(e, 'Hit_Chest', 0.08, 1.4, true);
    this.game.effects.shake(0.3, 0.3);
  }

  _bossPickPattern(e) {
    const p = this.game.player.pos;
    const d = Math.hypot(p.x - e.pos.x, p.z - e.pos.z);
    const opts = [];
    if (d < 5.0) opts.push('slam', 'slam', 'fan');
    else if (d > 8.5) opts.push('charge', 'fan', 'fan', 'slam');
    else opts.push('slam', 'fan', 'charge', 'fan');
    let pick = opts[Math.floor(Math.random() * opts.length)];
    if (pick === e.lastPattern) pick = opts[(opts.indexOf(pick) + 1) % opts.length];
    e.lastPattern = pick;
    return pick;
  }

  _bossStartPattern(e) {
    const p = this.game.player.pos;
    const dx = p.x - e.pos.x, dz = p.z - e.pos.z;
    e.yaw = Math.atan2(dx, dz);
    const pat = e.lastPattern;
    const spd = e.enraged ? 0.8 : 1.0;
    if (pat === 'slam') {
      const dist = Math.min(4.6, Math.max(0, Math.hypot(dx, dz) - 1.0));
      const tx = e.pos.x + Math.sin(e.yaw) * (Math.hypot(dx, dz) - dist) * 0; // slam lands on player's spot
      e.pattern = { kind: 'slam', x: p.x, z: p.z, r: 3.7, hit: false };
      const dur = 0.95 * spd;
      this._setState(e, 'windup', dur);
      this._play(e, 'Attack_Windup', 0.1, 0.40 / dur, true);
      e.telegraph = this.game.effects.telegraphCircle(e.pattern.x, e.pattern.z, e.pattern.r, dur, [0.86, 0.08, 0.10]);
      this.game.audio.bossCharge();
    } else if (pat === 'fan') {
      const dur = 0.9 * spd;
      e.pattern = { kind: 'fan', arc: 1.2, r: 11.5, fired: false };
      this._setState(e, 'windup', dur);
      this._play(e, 'Attack_Windup', 0.1, 0.40 / dur, true);
      e.telegraph = this.game.effects.telegraphCone(e.pos.x, e.pos.z, e.yaw, e.pattern.r, e.pattern.arc, dur, [0.92, 0.24, 0.08]);
      this.game.audio.fireCast();
    } else {
      const dur = 0.85 * spd;
      e.pattern = { kind: 'charge', dist: 15.5, width: 3.4 };
      this._setState(e, 'windup', dur);
      this._play(e, 'Attack_Windup', 0.1, 0.40 / dur, true);
      e.telegraph = this.game.effects.telegraphLine(e.pos.x, e.pos.z, e.yaw, e.pattern.dist, e.pattern.width, dur, [0.86, 0.12, 0.10]);
      this.game.audio.bossCharge();
    }
  }

  _bossUpdate(e, dt, time) {
    const p = this.game.player;
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dist = Math.hypot(dx, dz);

    if (e.state === 'spawn') { /* handled in generic */ }
    else if (e.state === 'intro') {
      // rise from the dais, crash forward, roar
      const k = clamp(e.stateT / e.stateDur, 0, 1);
      if (k < 0.45) {
        const u = k / 0.45;
        e.pos.z = lerp(-20.2, -9.4, u * u * (3 - 2 * u));
        e.pos.y = Math.sin(u * Math.PI) * 2.2;
      } else {
        e.pos.y = 0;
        if (!e.introSlammed && k >= 0.46) {
          e.introSlammed = true;
          this.game.effects.ring(e.pos.x, 0.12, e.pos.z, 1, 8.5, 0.5, 0xff6a30, 0.9);
          this.game.effects.fireBurst(e.pos.x, 0.2, e.pos.z, 4.4, 60);
          this.game.effects.smokePuff(e.pos.x, 0.5, e.pos.z, 12, [0.4, 0.35, 0.45], 40, 4);
          this.game.effects.shake(0.62, 0.55);
          this.game.audio.bossSlam();
          e.showBar = true;
          e.yaw = 0;
        }
      }
      if (e.stateT >= e.stateDur) { this._setState(e, 'idle', 0.9); this._play(e, 'Sword_Idle', 0.25, 0.9, false); }
      return;
    } else if (e.state === 'idle') {
      // turn toward the player and step closer if far
      e.yaw = dampAngle(e.yaw, Math.atan2(dx, dz), 5, dt);
      if (dist > 3.6) {
        e.pos.x += Math.sin(e.yaw) * e.speed * dt; e.pos.z += Math.cos(e.yaw) * e.speed * dt;
        if (e._animName !== 'Walk_Loop') { this._play(e, 'Walk_Loop', 0.2, 1.25, false); e._animName = 'Walk_Loop'; }
      } else if (e._animName !== 'Sword_Idle') { this._play(e, 'Sword_Idle', 0.2, 0.9, false); e._animName = 'Sword_Idle'; }
      // keep inside the yard
      const r = this.game.resolveBoss(e.pos.x, e.pos.z, e.radius); e.pos.x = r.x; e.pos.z = r.z;
      if (e.stateT >= e.stateDur) { e._animName = ''; this._bossStartPattern(e); }
    } else if (e.state === 'windup') {
      if (e.stateT >= e.stateDur) {
        const pat = e.pattern;
        if (pat.kind === 'slam') {
          this._setState(e, 'strike', 0.42);
          this._play(e, 'Attack_Strike', 0.04, 1.0, true);
          this.game.audio.bossSlam();
          this.game.effects.ring(pat.x, 0.12, pat.z, 0.6, pat.r * 1.05, 0.42, 0xff7a3a, 0.95);
          this.game.effects.fireBurst(pat.x, 0.15, pat.z, pat.r * 0.72, 64);
          this.game.effects.smokePuff(pat.x, 0.4, pat.z, 10, [0.32, 0.28, 0.3], 42, 4.5);
          this.game.effects.leafBurst(pat.x, pat.z, 10, 5.5);
          this.game.effects.burnDecal(pat.x, pat.z, pat.r * 0.8, 1.6, [1.0, 0.32, 0.1]);
          this.game.effects.shake(0.72, 0.5);
          const pd = Math.hypot(p.pos.x - pat.x, p.pos.z - pat.z);
          if (pd < pat.r) { if (p.hurt(this.game.dmgScale(30), pat.x, pat.z)) this.game.addHitstop(0.085); }
          if (e.telegraph) { e.telegraph.dispose(); e.telegraph = null; }
        } else if (pat.kind === 'fan') {
          this._setState(e, 'strike', 0.5);
          this._play(e, 'Attack_Strike', 0.04, 1.0, true);
          this._spawnFireFan(e, pat);
          if (e.telegraph) { e.telegraph.dispose(); e.telegraph = null; }
        } else if (pat.kind === 'charge') {
          this._setState(e, 'charge', 1.65);
          this._play(e, 'Jog_Fwd_Loop', 0.06, 2.4, false);
          this.game.audio.bossCharge();
          if (e.telegraph) { e.telegraph.dispose(); e.telegraph = null; }
        }
      }
    } else if (e.state === 'strike') {
      if (e.stateT >= e.stateDur) {
        this._setState(e, 'recover', e.pattern && e.pattern.kind === 'slam' ? 0.95 : 0.8);
        this._play(e, 'Attack_Recover', 0.08, 1.0, true);
      }
    } else if (e.state === 'recover') {
      if (e.stateT >= e.stateDur) { this._setState(e, 'idle', e.enraged ? 0.5 : 0.85); this._play(e, 'Sword_Idle', 0.2, e.enraged ? 1.2 : 0.9, false); e._animName = 'Sword_Idle'; }
    } else if (e.state === 'charge') {
      const sp = 16.5 * (e.enraged ? 1.15 : 1);
      const nx = e.pos.x + Math.sin(e.yaw) * sp * dt, nz = e.pos.z + Math.cos(e.yaw) * sp * dt;
      const r = this.game.resolveBossCharge(nx, nz, e.radius);
      e.pos.x = r.x; e.pos.z = r.z;
      // trail
      if (Math.random() < 0.85) {
        this.game.effects.emberBurst(e.pos.x, 0.5, e.pos.z, 3, [1.0, 0.5, 0.2], 3.5, 1.5);
        this.game.effects.smokePuff(e.pos.x, 0.4, e.pos.z, 2, [0.3, 0.26, 0.28], 30, 2.5);
      }
      if (Math.random() < 0.4) this.game.effects.leafBurst(e.pos.x, e.pos.z, 2, 4);
      const pd = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
      if (!e.hitDone && pd < e.radius + 0.9) {
        e.hitDone = true;
        if (p.hurt(this.game.dmgScale(26), e.pos.x, e.pos.z)) this.game.addHitstop(0.07);
      }
      if (r.hit || e.stateT >= e.stateDur) {
        if (r.hit) {
          this._setState(e, 'charge_stun', 1.55);
          this._play(e, 'Hit_Chest', 0.08, 1.3, true);
          this.game.effects.shake(0.55, 0.4); this.game.audio.bossSlam();
          this.game.effects.smokePuff(e.pos.x, 1.0, e.pos.z, 12, [0.4, 0.36, 0.34], 40, 4);
        } else {
          this._setState(e, 'recover', 1.0);
          this._play(e, 'Attack_Recover', 0.08, 1.0, true);
        }
      }
    } else if (e.state === 'charge_stun' || e.state === 'stagger') {
      if (e.stateT >= e.stateDur) { this._setState(e, 'idle', 0.55); this._play(e, 'Sword_Idle', 0.2, 0.9, false); e._animName = 'Sword_Idle'; }
    }
    e.pos.y = 0;
  }

  _spawnFireFan(e, pat) {
    const n = e.enraged ? 11 : 9;
    const arc = pat.arc;
    const ox = e.pos.x + Math.sin(e.yaw) * 2.2, oz = e.pos.z + Math.cos(e.yaw) * 2.2;
    for (let i = 0; i < n; i++) {
      const a = e.yaw + (i / (n - 1) - 0.5) * arc;
      this._spawnFireball(ox, 2.2, oz, Math.sin(a), Math.cos(a), 12.5, 16);
    }
    this.game.audio.fireCast();
    this.game.effects.flash(ox, 2.2, oz, 0xff8a3a, 4.5, 0.2);
    this.game.effects.fireBurst(ox, 1.8, oz, 1.4, 24);
  }

  _spawnFireball(x, y, z, dx, dz, speed, dmg) {
    let f = this._fbPool.pop();
    if (!f) {
      const sp = glowSprite(0xff7a2a, 1.5, 0.95);
      const core = glowSprite(0xffe0a0, 0.7, 1.0);
      const g = new THREE.Group(); g.add(sp); g.add(core);
      this.scene.add(g);
      f = { group: g, sp, core };
    }
    f.group.visible = true;
    f.group.position.set(x, y, z);
    f.x = x; f.y = y; f.z = z; f.vx = dx * speed; f.vz = dz * speed; f.life = 1.15; f.dmg = dmg; f.dead = false;
    this.fireballs.push(f);
  }
  _releaseFb(f) { f.group.visible = false; if (!this._fbPool.includes(f)) this._fbPool.push(f); }

  _updateFireballs(dt) {
    const p = this.game.player;
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      if (f.dead) { this._releaseFb(f); this.fireballs.splice(i, 1); continue; }
      f.life -= dt; f.x += f.vx * dt; f.z += f.vz * dt;
      f.group.position.set(f.x, f.y + Math.sin(f.life * 18) * 0.1, f.z);
      const sc = 1 + 0.12 * Math.sin(f.life * 30); f.sp.scale.set(1.5 * sc, 1.5 * sc, 1);
      if (Math.random() < 0.7) this.game.effects.fire.spawn(f.x, f.y + (Math.random() - 0.5) * 0.3, f.z, (Math.random() - 0.5) * 1.2, 0.6 + Math.random(), (Math.random() - 0.5) * 1.2, 0.28 + Math.random() * 0.2, 9, 2, 1.0, 0.55, 0.2, 0.5, 1.5);
      const pd = Math.hypot(p.pos.x - f.x, p.pos.z - f.z);
      if (pd < 0.85 && p.pos.y < 1) { if (p.hurt(this.game.dmgScale(f.dmg), f.x, f.z)) this.game.addHitstop(0.04); f.dead = true; }
      if (f.life <= 0 || Math.abs(f.x) > 16.4 || Math.abs(f.z) > 16.4) {
        f.dead = true;
        this.game.effects.fireBurst(f.x, 0.2, f.z, 0.9, 14);
        this.game.audio.fireballHit();
      }
      if (f.dead) { this.game.effects.smokePuff(f.x, 0.6, f.z, 4, [0.3, 0.1, 0.05], 18, 2); }
    }
  }

  // ── per-frame ──
  update(dt, time) {
    const p = this.game.player;
    for (const e of this.list) {
      if (e.remove) continue;
      e.stateT += dt; e.hurtFlash = Math.max(0, e.hurtFlash - dt); e.hitFlashT = Math.max(0, e.hitFlashT - dt);
      e.mixer.update(dt);

      // burn DoT
      if (e.burn && !e.dead) {
        e.burn.t -= dt; e.burn.acc += dt;
        if (e.burn.acc >= 0.5) {
          e.burn.acc -= 0.5;
          this.applyDamage(e, e.burn.dps * 0.5, 'burn', 0, 0, 0, null);
          this.game.effects.fire.spawn(e.pos.x + (Math.random() - 0.5) * 0.7, 0.9 + Math.random() * 0.9, e.pos.z + (Math.random() - 0.5) * 0.7, 0, 1.6, 0, 0.4, 8, 2, 1.0, 0.5, 0.15, 0.5, 1);
        }
        if (e.burn.t <= 0) e.burn = null;
      }

      if (e.dead) {
        e.deadT += dt;
        // knockback decay
        e.pos.x += e.kx * dt; e.pos.z += e.kz * dt; e.kx *= Math.exp(-7 * dt); e.kz *= Math.exp(-7 * dt);
        if (e.type === 'wraith') {
          e.root.position.y = Math.max(-0.3, e.root.position.y - dt * 0.55);
          const op = clamp(1 - e.deadT / 1.3, 0, 1);
          e.ghost.opacity = 0.86 * op;
          e.aura.material.opacity = 0.22 * op;
          e.aura.scale.setScalar(1.5 + (1 - op) * 1.6);
        } else if (e.type === 'ghoul') {
          if (e.deadT > 2.6) e.pos.y = Math.max(-1.6, e.pos.y - dt * 1.2);
        } else if (e.type === 'boss') {
          if (e.deadT > 4.5) e.pos.y = Math.max(-4.2, e.pos.y - dt * 1.3);
        }
        e.root.position.set(e.pos.x, e.pos.y + (e.type === 'wraith' ? e.root.position.y : 0), e.pos.z);
        e.root.rotation.y = e.yaw;
        if ((e.type === 'wraith' && e.deadT > 1.35) || (e.type === 'ghoul' && e.deadT > 4.0) || (e.type === 'boss' && e.deadT > 5.2)) {
          this.scene.remove(e.root); e.remove = true;
        }
        continue;
      }

      if (e.type === 'boss') {
        this._bossUpdate(e, dt, time);
      } else {
        // knockback integrate
        e.pos.x += e.kx * dt; e.pos.z += e.kz * dt; e.kx *= Math.exp(-8 * dt); e.kz *= Math.exp(-8 * dt);
        const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dist = Math.hypot(dx, dz) || 1;
        if (e.state === 'spawn') {
          const k = clamp(e.stateT / e.stateDur, 0, 1);
          e.pos.y = e.type === 'wraith' ? lerp(-1.3, e.hover, k) : lerp(-1.4, 0, k);
          e.yaw = Math.atan2(dx, dz);
          if (e.stateT >= e.stateDur) { e.pos.y = e.type === 'wraith' ? e.hover : 0; this._setState(e, 'chase', 0); this._play(e, 'Jog_Fwd_Loop', 0.15, 1.1, false); }
        } else if (e.state === 'chase') {
          e.yaw = dampAngle(e.yaw, Math.atan2(dx, dz), 9, dt);
          const stop = 1.55 + e.radius;
          if (dist > stop) {
            e.pos.x += Math.sin(e.yaw) * e.speed * dt; e.pos.z += Math.cos(e.yaw) * e.speed * dt;
          }
          e.atkCd -= dt;
          if (dist < 2.15 + e.radius && e.atkCd <= 0) {
            // begin attack windup
            this._setState(e, 'windup', e.type === 'wraith' ? 0.42 : 0.55);
            if (e.type === 'wraith') { this._play(e, 'Idle_Loop', 0.1, 1.4, false); e.aura.scale.setScalar(2.5); if (Math.random() < 0.5) this.game.audio.wraithWhisper(); }
            else { this._play(e, 'Attack_Windup', 0.08, 0.40 / 0.55, true); if (Math.random() < 0.6) this.game.audio.ghoulGrowl(); }
          } else if (dist > stop + 0.4 && e._anim !== 'walk') {
            // keep jog clip playing while chasing; slower when close
            const a = e.actions.Jog_Fwd_Loop; if (a) a.setEffectiveTimeScale(clamp(e.speed / 3.2, 0.75, 1.3));
            e._anim = 'walk';
          }
        } else if (e.state === 'windup') {
          e.yaw = dampAngle(e.yaw, Math.atan2(dx, dz), 4, dt);
          if (e.stateT >= e.stateDur) {
            this._setState(e, 'strike', e.type === 'wraith' ? 0.34 : 0.42);
            if (e.type === 'wraith') this._play(e, 'Sword_Attack', 0.03, 1.53 / 0.42, true);
            else this._play(e, 'Attack_Strike', 0.04, 1.0, true);
          }
        } else if (e.state === 'strike') {
          const hitT = e.type === 'wraith' ? 0.1 : 0.085;
          if (!e.hitDone && e.stateT >= hitT) {
            e.hitDone = true;
            const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
            const dd = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
            const dot = ((p.pos.x - e.pos.x) * fx + (p.pos.z - e.pos.z) * fz) / (dd || 1);
            const range = e.type === 'wraith' ? 2.5 : 2.7;
            if (dd < range && dot > 0.35) { p.hurt(this.game.dmgScale(e.def.dmg), e.pos.x, e.pos.z); }
            if (e.type === 'ghoul') this.game.effects.hitSparks(e.pos.x + fx * 1.3, 1.0, e.pos.z + fz * 1.3, fx, fz, 5, [0.7, 0.5, 1.0], 3.5);
            else this.game.effects.hitSparks(e.pos.x + fx * 1.1, 1.2, e.pos.z + fz * 1.1, fx, fz, 5, [0.6, 0.4, 1.0], 3);
          }
          if (e.stateT >= e.stateDur) {
            this._setState(e, 'recover', e.type === 'wraith' ? 0.6 : 0.72);
            if (e.type === 'ghoul') this._play(e, 'Attack_Recover', 0.08, 1.0, true);
            else this._play(e, 'Idle_Loop', 0.12, 1.0, false);
            e.atkCd = e.type === 'wraith' ? 0.7 + Math.random() * 0.8 : 0.5 + Math.random() * 0.7;
          }
        } else if (e.state === 'recover') {
          if (e.stateT >= e.stateDur) { this._setState(e, 'chase', 0); this._play(e, 'Jog_Fwd_Loop', 0.16, 1.1, false); e._anim = 'walk'; }
        } else if (e.state === 'stagger') {
          if (e.stateT >= e.stateDur) { this._setState(e, 'chase', 0); this._play(e, 'Jog_Fwd_Loop', 0.14, 1.1, false); e._anim = 'walk'; e.atkCd = Math.max(e.atkCd, 0.35); }
        }
        // keep in bounds / away from obstacles
        const r = this.game.resolveEnemy(e.pos.x, e.pos.z, e.radius);
        e.pos.x = r.x; e.pos.z = r.z;
        if (e.type === 'wraith' && (e.state === 'chase' || e.state === 'recover')) e.pos.y = e.hover + Math.sin(time * 2.2 + e.seed) * 0.07;
      }

      // ── write transform ──
      e.root.position.set(e.pos.x, e.pos.y, e.pos.z);
      e.root.rotation.y = e.yaw;
      e.root.scale.setScalar(e.scale);
      if (e.type === 'wraith') {
        e.aura.scale.setScalar((e.state === 'windup' ? 2.4 : 1.5) + Math.sin(time * 3 + e.seed) * 0.12);
        e.aura.material.opacity = e.state === 'windup' ? 0.4 : 0.2;
        for (const c of e.cloth) c.update(time, 0, 1.2);
      } else if (e.type === 'ghoul') {
        for (const c of e.cloth) c.update(time, 0, 1);
      }
      // hurt flash: brighten emissive briefly
      if (e.hurtFlash > 0 && e.type !== 'boss') {
        const k = e.hurtFlash / 0.13;
        if (e.type === 'wraith') e.ghost.emissiveIntensity = 0.52 + k * 1.5;
        // ghoul flash via a small white glow
        if (e.type === 'ghoul' && !e._flashT) { e._flashT = 0; }
      } else if (e.type === 'wraith') e.ghost.emissiveIntensity = 0.52;
    }

    // separation between light enemies
    const n = this.list.length;
    for (let i = 0; i < n; i++) {
      const a = this.list[i]; if (a.dead || a.type === 'boss' || a.state === 'spawn') continue;
      for (let j = i + 1; j < n; j++) {
        const b = this.list[j]; if (b.dead || b.type === 'boss' || b.state === 'spawn') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z; const d = Math.hypot(dx, dz);
        const min = a.radius + b.radius + 0.15;
        if (d > 0.001 && d < min) {
          const push = (min - d) * 0.5; const nx = dx / d, nz = dz / d;
          a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
        }
      }
    }
    this._updateFireballs(dt);
    // purge removed
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].remove) this.list.splice(i, 1);
  }
}

function root_setup(e) {
  e.root.position.set(e.pos.x, e.pos.y, e.pos.z);
  e.root.scale.setScalar(e.scale);
  e.root.traverse((o) => { if (o.isMesh) { o.castShadow = e.type !== 'wraith'; o.receiveShadow = false; } });
}
