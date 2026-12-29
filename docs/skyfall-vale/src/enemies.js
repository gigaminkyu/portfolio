// Skyfall Vale — Stone Sentinels & the Ancient Warden (v2.2: 65-bone skeletal rigs + AnimationMixer clips)
// The two enemy GLBs (boss_warden.glb / sentinel_knight.glb, built by tools/prep_armored.py) carry a 65-joint
// Quaternius humanoid skin and Universal Animation Library clips; src/armor.js hangs the procedural plate armour,
// helm, cape, greatsword and shield on the bones. Every motion — walking, raising the blade, the cleave, recoil,
// collapsing backward on death — is a skeletal clip crossfaded by the state machine below. No whole-body lean.
import * as THREE from 'three';
import { clone as cloneSkeletal } from 'three/addons/utils/SkeletonUtils.js';
import { clamp, damp, dampAngle } from './util.js';
import { terrainHeight } from './terrain.js';
import { SPOTS } from './world.js';
import { ASSET } from './assets.js';
import { buildWardenArmor, buildSentinelArmor } from './armor.js';

const angDiff = (a, b) => { let d = (a - b + Math.PI) % (Math.PI * 2); if (d < 0) d += Math.PI * 2; return d - Math.PI; };

// Clip timing (seconds) — matches the slices baked by tools/prep_armored.py from Sword_Attack (1.53 s @ 30 fps):
//   Attack_Windup 0.00-0.40  raise the greatsword overhead / behind
//   Attack_Strike 0.40-0.82  the cleave; the blade meets the ground ~0.085 s into this clip
//   Attack_Recover 0.82-1.53 follow-through back to the guard stance
const WINDUP_LEN = 0.40, STRIKE_LEN = 0.42, RECOVER_LEN = 0.71;
const STRIKE_CONTACT = 0.085;

let _glowTex = null;
function glowTex() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c); _glowTex.colorSpace = THREE.SRGBColorSpace;
  return _glowTex;
}

// ── enemy rig: Quaternius 65-bone skin + procedural plate armour + AnimationMixer ──
function buildKnight(opts) {
  const { scale = 1, warden = false } = opts;
  const id = warden ? 'boss_warden' : 'sentinel_knight';
  const src = ASSET.models[id];
  const g = new THREE.Group();
  const holder = new THREE.Group(); holder.scale.setScalar(scale); g.add(holder);
  const model = new THREE.Group(); model.rotation.y = Math.PI; holder.add(model);   // the GLB faces +Z; the game's forward is -Z
  const out = {
    group: g, holder, model, rig: null, mixer: null, actions: {}, clipDur: {}, mats: [], glowMats: [],
    aura: null, light: null, chest: null, bladeTip: null, bladeBase: null, cape: null, dmgFlash: 0, _clip: '',
    glowColor: warden ? [1.0, 0.56, 0.22] : [0.5, 0.8, 1.0],
  };
  if (!src) return out;

  const rig = cloneSkeletal(src);
  const bodyMats = [];
  rig.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
    o.material = o.material.clone();
    const m = o.material;
    if (warden) { m.color.setRGB(0.48, 0.53, 0.66); m.roughness = 0.56; m.metalness = 0.34; }   // blackened iron underplate
    else { m.color.setRGB(1.00, 0.84, 0.58); m.roughness = 0.56; m.metalness = 0.34; }            // sun-bleached bronze
    m.emissive = m.emissive || new THREE.Color(0, 0, 0);
    m.emissiveIntensity = 1;
    bodyMats.push(m);
  });
  model.add(rig);

  // procedural armour bound to the bones (helm, pauldrons, cuirass, faulds, cape, greatsword / shield, sword)
  const armor = warden ? buildWardenArmor(rig) : buildSentinelArmor(rig);
  out.rig = rig;
  out.mats = [...bodyMats, ...armor.mats];
  out.glowMats = armor.glowMats;
  out.bladeTip = armor.bladeTip; out.bladeBase = armor.bladeBase; out.cape = armor.cape; out.chest = armor.chestAnchor;

  // one action per clip; the state machine fades between them
  out.mixer = new THREE.AnimationMixer(rig);
  for (const c of (ASSET.anims[id] || [])) {
    out.actions[c.name] = out.mixer.clipAction(c);
    out.clipDur[c.name] = c.duration;
  }

  // chest core sprite + (warden) ember point light, both riding the cuirass anchor on spine_03
  rig.updateMatrixWorld(true);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex(), color: warden ? 0xffa24a : 0x8fd0ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  }));
  aura.renderOrder = 20;
  aura.scale.setScalar(warden ? 0.115 : 0.145);            // rig-local; multiplied by the holder scale (2.6x / 1.55x)
  aura.position.copy(armor.chestAnchor.worldToLocal(new THREE.Vector3(0, 1.415, 0.21)));
  armor.chestAnchor.add(aura);
  out.aura = aura;
  if (warden) {
    const light = new THREE.PointLight(0xffa24a, 0, 11, 1.8);
    light.position.copy(armor.chestAnchor.worldToLocal(new THREE.Vector3(0, 1.55, 0.62)));   // in front of the breastplate
    armor.chestAnchor.add(light);
    out.light = light;
  }
  return out;
}

export class Enemies {
  constructor(scene, effects, audio, player, events = {}) {
    this.scene = scene; this.effects = effects; this.audio = audio; this.player = player; this.events = events;
    this.list = [];
    this.stoneTex = null;
    this.stats = { kills: 0, hits: 0 };
  }

  init(stoneTex) {
    this.stoneTex = stoneTex;
    const make = (type, spot, scale, radius, height, hp) => {
      const built = buildKnight({ scale, warden: type === 'warden' });
      const e = {
        type, built, group: built.group, radius, height, hp, maxHp: hp,
        x: spot.x, z: spot.z, y: terrainHeight(spot.x, spot.z), yaw: spot.yaw || 0,
        home: { x: spot.x, z: spot.z }, state: type === 'warden' ? 'dormant' : 'idle',
        t: Math.random() * 3, flash: 0, deadT: 0, kx: 0, kz: 0, spawned: true,
        aggro: false, attackCd: 0, stride: Math.random() * 6, alive: true,
        _trig: true, clock: Math.random() * 10, strikeDur: 0.42, impactAt: 0.085, hitDone: true,
      };
      built.group.position.set(e.x, e.y, e.z);
      built.group.rotation.y = e.yaw;
      this.scene.add(built.group);
      this.list.push(e);
      return e;
    };
    // ambient sentinels
    for (const s of SPOTS.sentinels) make('sentinel', s, 1.55, 1.15, 3.0, 36);
    // the Ancient Warden before Skyhold's gate
    this.warden = make('warden', SPOTS.warden, 2.6, 1.85, 5.2, 84);
    this.warden.yaw = SPOTS.warden.yaw; // faces the gate (south, +Z)
  }

  _enter(e, state) {
    e.state = state; e.t = 0; e._trig = true;
  }

  awakenWarden() {
    const w = this.warden;
    if (!w || !w.alive || w.state !== 'dormant') return;
    this._enter(w, 'roar'); w.aggro = true;
    if (this.audio) this.audio.roar();
    if (this.events.onWardenAwake) this.events.onWardenAwake(w);
  }

  resetAggro() {
    for (const e of this.list) {
      if (!e.alive) continue;
      if (e.type === 'warden') { if (e.state !== 'dormant' && e.state !== 'roar') this._enter(e, 'idle'); e.aggro = false; }
      else this._enter(e, 'idle');
      e.hp = e.maxHp;
    }
  }

  // ── animation: crossfade to a clip (weight stays 1; fadeIn/fadeOut only drive the interpolant) ──
  _play(e, name, opts = {}, force = false) {
    const b = e.built;
    const a = b.actions[name];
    if (!a) return null;
    const prev = b.actions[b._clip];
    if (prev === a && !force) {
      if (opts.timeScale !== undefined) a.timeScale = opts.timeScale;
      return a;
    }
    a.stop(); a.reset();
    a.setLoop(opts.once ? THREE.LoopOnce : THREE.LoopRepeat, opts.once ? 1 : Infinity);
    a.clampWhenFinished = !!opts.once;        // once-clips hold their final pose (wind-up hold, corpse)
    a.timeScale = opts.timeScale !== undefined ? opts.timeScale : 1;
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.play();
    const fade = opts.fade !== undefined ? opts.fade : 0.18;
    // a one-shot that ended with clampWhenFinished is paused at weight 1 — it must be faded out as well,
    // otherwise it keeps blending into the next clip (isRunning() is false once clamped)
    if (prev && prev !== a && (prev.isRunning() || prev.paused)) { a.fadeIn(fade); prev.fadeOut(fade); }
    b._clip = name;
    return a;
  }

  // pick the clip for the current AI state; called once per frame after the state machine
  _animate(e, moving, isWarden) {
    const b = e.built, st = e.state;
    if (!b.actions || !b.actions.Sword_Idle) return;
    const trig = e._trig; e._trig = false;
    if (st === 'dormant') {
      this._play(e, 'Sword_Idle', { timeScale: 0.30, fade: 0.30 }, trig);          // motionless gate sentinel, slow breath
    } else if (st === 'roar') {
      // awakening: hoists the greatsword overhead in a slow bellowing challenge, held until the roar ends
      this._play(e, 'Attack_Windup', { once: true, timeScale: WINDUP_LEN / 1.05, fade: 0.25 }, trig);
    } else if (st === 'idle') {
      if (moving) this._play(e, 'Walk_Loop', { timeScale: 1.05, fade: 0.25 }, trig);
      else this._play(e, 'Sword_Idle', { timeScale: 0.55, fade: 0.25 }, trig);
    } else if (st === 'chase') {
      if (moving) this._play(e, 'Walk_Loop', { timeScale: isWarden ? 1.5 : 1.85, fade: 0.20 }, trig);
      else this._play(e, 'Sword_Idle', { timeScale: 0.95, fade: 0.20 }, trig);
    } else if (st === 'telegraph') {
      const tele = isWarden ? 0.72 : 0.60;
      this._play(e, 'Attack_Windup', { once: true, timeScale: WINDUP_LEN / tele, fade: 0.12 }, trig);
    } else if (st === 'strike') {
      this._play(e, 'Attack_Strike', { once: true, timeScale: STRIKE_LEN / e.strikeDur, fade: 0.05 }, trig);
    } else if (st === 'recover') {
      const rd = isWarden ? 1.05 : 0.75;
      this._play(e, 'Attack_Recover', { once: true, timeScale: RECOVER_LEN / rd, fade: 0.12 }, trig);
    } else if (st === 'stagger') {
      this._play(e, 'Hit_Chest', { once: true, timeScale: clamp(0.33 / (e.staggerDur || 0.5), 0.7, 2.6), fade: 0.06 }, trig);
    }
  }

  // ── player swing hit test ──
  hitTest(player, info) {
    let best = null, bestD = 1e9;
    for (const e of this.list) {
      if (!e.alive) continue;
      const dx = e.x - player.pos.x, dz = e.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > info.range + e.radius) continue;
      if (Math.abs((e.y + e.height * 0.5) - (player.pos.y + 1.1)) > 3.6) continue;
      const yawTo = Math.atan2(-dx, -dz);
      if (Math.abs(angDiff(yawTo, player.yaw)) > info.arc) continue;
      if (dist < bestD) { bestD = dist; best = e; }
    }
    if (!best) return null;
    const hit = this.damage(best, info.dmg, info.heavy, player.pos.x, player.pos.z);
    return hit;
  }

  damage(e, dmg, heavy, fromX, fromZ) {
    e.hp -= dmg; e.flash = 0.22; e.aggro = true;
    const dx = e.x - fromX, dz = e.z - fromZ, l = Math.hypot(dx, dz) || 1;
    const kb = heavy ? 4.8 : 2.2;
    e.kx += (dx / l) * kb; e.kz += (dz / l) * kb;
    this.stats.hits++;
    if (e.hp <= 0) { this._kill(e); return { enemy: e, dmg, heavy, killed: true, x: e.x, y: e.y + e.height * 0.6, z: e.z }; }
    // stagger: Hit_Chest recoil interrupts whatever the knight was doing
    const maxStagger = e.type === 'warden' ? 0.3 : 0.55;
    this._enter(e, 'stagger'); e.staggerDur = heavy ? maxStagger * 1.5 : maxStagger;
    return { enemy: e, dmg, heavy, killed: false, x: e.x, y: e.y + e.height * 0.6, z: e.z };
  }

  _kill(e) {
    e.alive = false; e.deadT = 0; e.kx = 0; e.kz = 0; e.state = 'dead';
    this.stats.kills++;
    // Death01: the skeleton collapses backward onto the flagstones (2.4 s clip, 1.15x speed)
    this._play(e, 'Death01', { once: true, timeScale: 1.15, fade: 0.08 }, true);
    const ex = this.effects;
    const p = new THREE.Vector3(e.x, e.y + e.height * 0.55, e.z);
    ex.burst(p, { tex: 'spark', count: e.type === 'warden' ? 46 : 26, color: [1.0, 0.72, 0.35], speed: 10, up: 2.5, life: 0.8, s0: 0.42, s1: 0.05, gravity: -14, radius: 0.7 });
    ex.burst(p, { tex: 'dust', count: e.type === 'warden' ? 40 : 22, color: [0.72, 0.68, 0.6], speed: 7, up: 2, life: 1.1, s0: 0.7, s1: 2.8, gravity: -3, drag: 1.8, radius: 1.0 });
    ex.ring(new THREE.Vector3(e.x, e.y + 0.15, e.z), { r0: 0.6, r1: e.type === 'warden' ? 10 : 6.5, life: 0.6, color: 0xffd28a });
    ex.shake(e.type === 'warden' ? 0.9 : 0.45);
    if (this.audio) this.audio.golemBreak(e.type === 'warden');
    if (this.events.onEnemyKilled) this.events.onEnemyKilled(e);
  }

  _deathFx(e) {
    const b = e.built, cc = b.glowColor;
    const fade = clamp(1 - e.deadT / 1.1, 0, 1);
    for (const m of b.mats) m.emissive.setRGB(cc[0] * 0.03 * fade, cc[1] * 0.03 * fade, cc[2] * 0.03 * fade);
    for (const g of b.glowMats) g.mat.emissiveIntensity = g.base * (0.05 + 0.95 * fade * fade);
    if (b.aura) b.aura.material.opacity = 0.35 * fade;
    if (b.light) b.light.intensity = 0;
    // the fallen body rests on the flagstones for a few seconds, then fades out of the world
    if (e.deadT > 5.2 && e.group.parent) e.group.parent.remove(e.group);
  }

  update(dt, player) {
    for (const e of this.list) {
      const b = e.built;
      b.dmgFlash = Math.max(0, b.dmgFlash - dt * 5);
      e.flash = Math.max(0, e.flash - dt);
      e.clock += dt;

      if (!e.alive) {
        e.deadT += dt;
        this._deathFx(e);
        if (b.mixer) b.mixer.update(dt);
        continue;
      }

      const dx = player.pos.x - e.x, dz = player.pos.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const yawToPlayer = Math.atan2(-dx, -dz);

      e.t += dt;
      e.attackCd = Math.max(0, e.attackCd - dt);

      // knockback momentum
      e.x += e.kx * dt; e.z += e.kz * dt;
      e.kx = damp(e.kx, 0, 9, dt); e.kz = damp(e.kz, 0, 9, dt);

      const isWarden = e.type === 'warden';
      const wakeR = isWarden ? 99 : 13.5, speed = isWarden ? 2.5 : 3.1;
      const atkRange = isWarden ? 4.4 : 2.9;
      const yawDamp = (rate = 6) => { e.yaw = dampAngle(e.yaw, yawToPlayer, rate, dt); };

      let moving = 0;
      switch (e.state) {
        case 'dormant': break;
        case 'roar': {
          yawDamp(4);
          if (e.t > 1.5) this._enter(e, 'idle');
          break;
        }
        case 'idle': {
          if (isWarden) {
            if (e.aggro && dist < 34) this._enter(e, 'chase');
            else if (e.aggro) { /* hold the gate */ }
            else { // guard post: slow turn to face the gate
              e.yaw = dampAngle(e.yaw, Math.PI, 1.5, dt);
            }
          } else {
            if (dist < wakeR && Math.abs(player.pos.y - e.y) < 8) { e.aggro = true; this._enter(e, 'chase'); if (this.audio) this.audio.golemWake(Math.min(1, 1 - dist / 26)); }
            else {
              // idle patrol near home
              const hx = e.home.x + Math.sin(e.clock * 0.4) * 1.6, hz = e.home.z + Math.cos(e.clock * 0.33) * 1.6;
              const ddx = hx - e.x, ddz = hz - e.z, dl = Math.hypot(ddx, ddz);
              if (dl > 0.15) { e.x += (ddx / dl) * 0.6 * dt; e.z += (ddz / dl) * 0.6 * dt; e.yaw = dampAngle(e.yaw, Math.atan2(-ddx, -ddz), 2, dt); moving = 0.2; }
            }
          }
          break;
        }
        case 'chase': {
          if (!isWarden && (dist > 34 || Math.abs(player.pos.y - e.y) > 12)) { e.aggro = false; this._enter(e, 'idle'); break; }
          if (isWarden && (dist > 42)) { e.aggro = false; this._enter(e, 'idle'); break; }
          if (player.dead) { this._enter(e, 'idle'); e.aggro = isWarden; break; }
          yawDamp(5);
          if (dist > atkRange * 0.92) {
            const nx = e.x + (dx / dist) * speed * dt, nz = e.z + (dz / dist) * speed * dt;
            e.x = nx; e.z = nz; moving = 1;
          } else if (e.attackCd <= 0) {
            this._enter(e, 'telegraph');
            if (this.audio) this.audio.golemWindup(isWarden);
          }
          break;
        }
        case 'telegraph': {
          yawDamp(3);
          const tele = isWarden ? 0.72 : 0.60;
          if (e.t >= tele) {
            this._enter(e, 'strike');
            e.hitDone = false;
            e.strikeDur = isWarden ? 0.42 : 0.34;
            e.impactAt = STRIKE_CONTACT * (e.strikeDur / STRIKE_LEN);   // blade contact frame, in real seconds
          }
          break;
        }
        case 'strike': {
          if (!e.hitDone && e.t >= e.impactAt) { e.hitDone = true; this._strike(e, player, isWarden, atkRange); }
          if (e.t >= e.strikeDur) { this._enter(e, 'recover'); e.attackCd = isWarden ? 0.9 : 0.8; }
          break;
        }
        case 'recover': {
          if (e.t >= (isWarden ? 1.05 : 0.75)) this._enter(e, 'chase');
          break;
        }
        case 'stagger': {
          if (e.t >= (e.staggerDur || 0.5)) this._enter(e, 'chase');
          break;
        }
      }

      // terrain clamp & gravity (keep on ground)
      const gy = terrainHeight(e.x, e.z);
      e.y = damp(e.y, gy, 12, dt);
      b.group.position.set(e.x, e.y, e.z);
      b.group.rotation.y = e.yaw;

      // skeletal animation + emissive aura (no whole-body tilt: the rig does all the moving)
      this._animate(e, moving, isWarden);
      this._glow(e, isWarden);
      if (b.cape) b.cape.update(e.clock);
      if (b.mixer) b.mixer.update(dt);
    }
  }

  // restrained emissive + aura (kept well below the bloom threshold: 04-combat stays crisp, no yellow blow-out)
  _glow(e, isWarden) {
    const b = e.built;
    const flash = clamp(b.dmgFlash + e.flash * 3.0, 0, 1);
    const teleK = e.state === 'telegraph' ? 1.0 : e.state === 'strike' ? 0.85 : e.state === 'recover' ? clamp(1 - e.t / 0.5, 0, 1) * 0.45 : e.state === 'roar' ? 0.7 : 0;
    const glow = clamp(teleK * 0.030 + flash * 0.024, 0, 0.06);
    const cc = b.glowColor;
    for (const m of b.mats) m.emissive.setRGB(cc[0] * glow, cc[1] * glow, cc[2] * glow);
    for (const g of b.glowMats) g.mat.emissiveIntensity = g.base * (0.55 + teleK * 0.75 + flash * 0.8 + (e.state === 'dormant' ? 0 : 0.12));
    if (b.aura) b.aura.material.opacity = clamp((e.state === 'dormant' ? 0.0 : (e.aggro ? 0.07 : 0.02)) + teleK * 0.28 + flash * 0.1, 0, 0.4);
    if (b.light) b.light.intensity = teleK * 1.8 + flash * 0.35;
  }

  // the cleave lands: shockwave ring, dust, sparks and camera shake at the blade's ground contact point
  _strike(e, player, isWarden, atkRange) {
    const ex = this.effects, b = e.built;
    const dx = player.pos.x - e.x, dz = player.pos.z - e.z, dist = Math.hypot(dx, dz);
    const yawTo = Math.atan2(-dx, -dz);
    const inArc = Math.abs(angDiff(yawTo, e.yaw)) < 1.1;
    const enc = isWarden ? 1 : 0;   // enemy radius proxy for the clamp below
    // impact point: where the greatsword tip meets the ground on the contact frame (clamped in front of the knight)
    let fx = e.x - Math.sin(e.yaw) * (isWarden ? 2.4 : 1.6), fz = e.z - Math.cos(e.yaw) * (isWarden ? 2.4 : 1.6);
    if (b.bladeTip) {
      const tip = b.bladeTip.getWorldPosition(new THREE.Vector3());
      const ddx = tip.x - e.x, ddz = tip.z - e.z, dd = Math.hypot(ddx, ddz);
      const maxR = (isWarden ? 3.4 : 2.1) + enc;
      if (dd > 0.25 && dd < maxR * 1.9) { const s = Math.min(1, maxR / dd); fx = e.x + ddx * s; fz = e.z + ddz * s; }
    }
    const gy = terrainHeight(fx, fz);
    ex.ring(new THREE.Vector3(fx, gy + 0.15, fz), { r0: 0.7, r1: isWarden ? 6.5 : 4.2, life: 0.5, color: isWarden ? 0xffab5e : 0x8fd8ff });
    ex.burst(new THREE.Vector3(fx, gy + 0.2, fz), { tex: 'dust', count: isWarden ? 30 : 16, color: [0.78, 0.72, 0.62], speed: 6.5, up: 1.6, spread: 1.3, life: 0.8, s0: 0.6, s1: 2.4, gravity: -2.5, drag: 1.9, radius: 0.6 });
    ex.burst(new THREE.Vector3(fx, gy + 0.3, fz), { tex: 'spark', count: isWarden ? 14 : 8, color: [1.0, 0.7, 0.3], speed: 6, up: 2.2, life: 0.4, s0: 0.22, s1: 0.02, gravity: -14, radius: 0.4 });
    ex.shake(isWarden ? 0.85 : 0.45);
    if (this.audio) this.audio.slam(isWarden, clamp(1 - dist / 40, 0.15, 1));
    const hitR = isWarden ? 4.6 : 2.9;
    if (dist < hitR && inArc && Math.abs(player.pos.y - e.y) < 3.2) {
      if (!player.isInvulnerable()) {
        const landed = player.hurt(isWarden ? 24 : 13, e.x, e.z);
        if (landed && this.events.onEnemySlamHit) this.events.onEnemySlamHit(isWarden);
      }
    }
  }

  aliveCount() { return this.list.filter(e => e.alive).length; }
  getWarden() { return this.warden; }
}
