// Skyfall Vale — Stone Sentinels & the Ancient Warden (v2.1: real CC0 armored knight models, procedural whole-body rig)
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle } from './util.js';
import { terrainHeight, PLATEAU_Y } from './terrain.js';
import { SPOTS } from './world.js';
import { ASSET } from './assets.js';

const angDiff = (a, b) => { let d = (a - b + Math.PI) % (Math.PI * 2); if (d < 0) d += Math.PI * 2; return d - Math.PI; };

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

// CC0 knight models (Mint, mint.gg): boss-warden = horned black plate with greatsword, sentinel = armoured knight with sword + round shield.
// Both files are 1.9 m tall, centred on the body (feet at y = -0.95), facing +Z.
function buildKnight(opts) {
  const { scale = 1, warden = false } = opts;
  const id = warden ? 'boss_warden' : 'sentinel_knight';
  const src = ASSET.models[id];
  const g = new THREE.Group();
  const inner = new THREE.Group(); g.add(inner);
  const holder = new THREE.Group(); holder.scale.setScalar(scale); inner.add(holder);
  const mats = [];
  if (src) {
    const model = src.clone(true);
    const box = new THREE.Box3().setFromObject(model);
    model.position.y = -box.min.y;                     // feet on y = 0
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      o.material = o.material.clone();
      o.material.emissive = o.material.emissive || new THREE.Color();
      o.material.emissiveIntensity = 1.0;
      // the Mint scans are authored fully metallic; without an environment map that renders nearly black —
      // drop the metalness and lift albedo so the plate engraving, gold trim and stone details read in shadow
      o.material.metalness = warden ? 0.34 : 0.3;
      o.material.roughness = 1.0;
      o.material.color.setRGB(warden ? 2.0 : 1.7, warden ? 1.94 : 1.66, warden ? 1.84 : 1.58);
      mats.push(o.material);
    });
    const face = new THREE.Group(); face.rotation.y = Math.PI; face.add(model); holder.add(face);   // face -Z (game forward)
  }
  // glowing aura core at chest height — additive sprite, kept dim so bloom never washes the armour out
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex(), color: warden ? 0xffa24a : 0x8fd0ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  }));
  aura.renderOrder = 20;
  const chestY = 1.32 * scale;
  aura.position.set(0, chestY, 0);
  aura.scale.setScalar((warden ? 0.3 : 0.22) * scale);
  inner.add(aura);
  // warden carries an amber glow light for the awakening / slam telegraph
  let light = null;
  if (warden) {
    light = new THREE.PointLight(0xffa24a, 0, 10, 1.8);
    light.position.set(0, chestY + 0.2, -1.05 * scale);   // just in front of the chest, never inside the armour
    inner.add(light);
  }
  return { group: g, inner, holder, mats, aura, light, glowColor: warden ? [1.0, 0.56, 0.22] : [0.5, 0.8, 1.0], dmgFlash: 0 };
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

  awakenWarden() {
    const w = this.warden;
    if (!w || !w.alive || w.state !== 'dormant') return;
    w.state = 'roar'; w.t = 0; w.aggro = true;
    if (this.audio) this.audio.roar();
    if (this.events.onWardenAwake) this.events.onWardenAwake(w);
  }

  resetAggro() {
    for (const e of this.list) {
      if (!e.alive) continue;
      if (e.type === 'warden') { if (e.state !== 'dormant' && e.state !== 'roar') e.state = 'idle'; e.aggro = false; }
      else { e.state = 'idle'; e.aggro = false; }
      e.hp = e.maxHp;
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
    // stagger
    const maxStagger = e.type === 'warden' ? 0.3 : 0.55;
    e.state = 'stagger'; e.t = 0; e.staggerDur = heavy ? maxStagger * 1.5 : maxStagger;
    return { enemy: e, dmg, heavy, killed: false, x: e.x, y: e.y + e.height * 0.6, z: e.z };
  }

  _kill(e) {
    e.alive = false; e.state = 'dead'; e.deadT = 0;
    this.stats.kills++;
    const ex = this.effects;
    const p = new THREE.Vector3(e.x, e.y + e.height * 0.55, e.z);
    ex.burst(p, { tex: 'spark', count: e.type === 'warden' ? 46 : 26, color: [1.0, 0.72, 0.35], speed: 10, up: 2.5, life: 0.8, s0: 0.42, s1: 0.05, gravity: -14, radius: 0.7 });
    ex.burst(p, { tex: 'dust', count: e.type === 'warden' ? 40 : 22, color: [0.72, 0.68, 0.6], speed: 7, up: 2, life: 1.1, s0: 0.7, s1: 2.8, gravity: -3, drag: 1.8, radius: 1.0 });
    ex.ring(new THREE.Vector3(e.x, e.y + 0.15, e.z), { r0: 0.6, r1: e.type === 'warden' ? 10 : 6.5, life: 0.6, color: 0xffd28a });
    ex.shake(e.type === 'warden' ? 0.9 : 0.45);
    if (this.audio) this.audio.golemBreak(e.type === 'warden');
    if (this.events.onEnemyKilled) this.events.onEnemyKilled(e);
  }

  update(dt, player) {
    for (const e of this.list) {
      const b = e.built;
      b.dmgFlash = Math.max(0, b.dmgFlash - dt * 5);
      e.flash = Math.max(0, e.flash - dt);
      if (!e.alive) {
        // death crumble: tip forward and sink, emissive and aura fade out, then hide
        e.deadT += dt;
        const k = clamp(e.deadT / 1.6, 0, 1);
        b.group.rotation.x = -k * 1.22;
        b.group.position.y = e.y + Math.sin(k * Math.PI) * 0.22 - k * k * (e.height * 0.52);
        const fade = clamp(1 - e.deadT / 0.9, 0, 1);
        for (const m of b.mats) m.emissive.setRGB(b.glowColor[0] * 0.03 * fade, b.glowColor[1] * 0.03 * fade, b.glowColor[2] * 0.03 * fade);
        b.aura.material.opacity = 0.35 * fade;
        if (b.light) b.light.intensity = 0;
        if (e.deadT > 2.4 && e.group.parent) { e.group.parent.remove(e.group); }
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
          if (e.t > 1.5) { e.state = 'idle'; e.t = 0; }
          break;
        }
        case 'idle': {
          if (isWarden) {
            if (e.aggro && dist < 34) e.state = 'chase';
            else if (e.aggro) { /* hold the gate */ }
            else { // guard post: slow turn to face the gate
              e.yaw = dampAngle(e.yaw, Math.PI, 1.5, dt);
            }
          } else {
            if (dist < wakeR && Math.abs(player.pos.y - e.y) < 8) { e.aggro = true; e.state = 'chase'; if (this.audio) this.audio.golemWake(Math.min(1, 1 - dist / 26)); }
            else {
              // idle sway near home
              const hx = e.home.x + Math.sin(e.t * 0.4) * 1.6, hz = e.home.z + Math.cos(e.t * 0.33) * 1.6;
              const ddx = hx - e.x, ddz = hz - e.z, dl = Math.hypot(ddx, ddz);
              if (dl > 0.15) { e.x += (ddx / dl) * 0.6 * dt; e.z += (ddz / dl) * 0.6 * dt; e.yaw = dampAngle(e.yaw, Math.atan2(-ddx, -ddz), 2, dt); moving = 0.2; }
            }
          }
          break;
        }
        case 'chase': {
          if (!isWarden && (dist > 34 || Math.abs(player.pos.y - e.y) > 12)) { e.aggro = false; e.state = 'idle'; break; }
          if (isWarden && (dist > 42)) { e.aggro = false; e.state = 'idle'; break; }
          if (player.dead) { e.state = 'idle'; e.aggro = isWarden; break; }
          yawDamp(5);
          if (dist > atkRange * 0.92) {
            const nx = e.x + (dx / dist) * speed * dt, nz = e.z + (dz / dist) * speed * dt;
            e.x = nx; e.z = nz; moving = 1;
          } else if (e.attackCd <= 0) {
            e.state = 'telegraph'; e.t = 0;
            if (this.audio) this.audio.golemWindup(isWarden);
          }
          break;
        }
        case 'telegraph': {
          yawDamp(3);
          const tele = isWarden ? 0.72 : 0.6;
          if (e.t >= tele) {
            e.state = 'strike'; e.t = 0;
            this._strike(e, player, isWarden, atkRange);
          }
          break;
        }
        case 'strike': {
          if (e.t >= 0.28) { e.state = 'recover'; e.t = 0; e.attackCd = isWarden ? 0.9 : 0.8; }
          break;
        }
        case 'recover': {
          if (e.t >= (isWarden ? 1.05 : 0.75)) { e.state = 'chase'; e.t = 0; }
          break;
        }
        case 'stagger': {
          if (e.t >= (e.staggerDur || 0.5)) { e.state = 'chase'; e.t = 0; }
          break;
        }
      }

      // terrain clamp & gravity (keep on ground)
      const gy = terrainHeight(e.x, e.z);
      e.y = damp(e.y, gy, 12, dt);

      // ── whole-body posture (CC0 knight meshes have no skeleton): lean, bob, lunge, reel ──
      const g = b.group;
      g.position.set(e.x, e.y, e.z);
      g.rotation.y = e.yaw;
      let lean = 0, rise = 0, roll = 0;   // lean > 0 tips forward (-Z)
      if (e.state === 'dormant') { lean = 0.1; }
      else if (e.state === 'roar') {
        const k = Math.sin(clamp(e.t / 1.5, 0, 1) * Math.PI);
        lean = -0.24 * k; rise = 0.26 * k; roll = Math.sin(e.t * 36) * 0.02 * k;
      } else if (e.state === 'idle') {
        if (moving) { lean = 0.06; rise = Math.abs(Math.sin(e.t * 3.4 + e.stride)) * 0.03; roll = Math.sin(e.t * 3.4 + e.stride) * 0.03; }
        else { lean = 0.02 + Math.sin(e.t * 1.3) * 0.012; }
      } else if (e.state === 'chase') {
        lean = 0.13 + Math.abs(Math.sin(e.t * 5.2 + e.stride)) * 0.05;
        rise = Math.abs(Math.sin(e.t * 5.2 + e.stride)) * 0.075;
        roll = Math.sin(e.t * 5.2 + e.stride) * 0.05;
      } else if (e.state === 'telegraph') {
        const k = clamp(e.t / (isWarden ? 0.72 : 0.6), 0, 1);
        lean = -0.26 * k; rise = 0.17 * k; roll = Math.sin(e.t * 38) * 0.022 * k;
      } else if (e.state === 'strike') {
        const k = clamp(e.t / 0.16, 0, 1);
        lean = lerp(-0.26, 0.46, k); rise = lerp(0.17, -0.13, k);
      } else if (e.state === 'recover') {
        const k = clamp(e.t / (isWarden ? 1.0 : 0.7), 0, 1);
        lean = lerp(0.46, 0.08, k); rise = lerp(-0.13, 0, k);
      } else if (e.state === 'stagger') {
        lean = -0.26; roll = Math.sin(e.t * 28) * 0.035;
      }
      const kd = Math.max(dt, 0.001);
      b.inner.rotation.x = damp(b.inner.rotation.x, -lean, 16, kd);
      b.inner.rotation.z = damp(b.inner.rotation.z, roll, 13, kd);
      b.inner.position.y = damp(b.inner.position.y, rise, 13, kd);

      // ── restrained emissive + aura (kept well below the bloom threshold: 04-combat stays crisp, no yellow blow-out) ──
      const flash = clamp(b.dmgFlash + e.flash * 3.0, 0, 1);
      const teleK = e.state === 'telegraph' ? 1.0 : e.state === 'strike' ? 0.75 : e.state === 'roar' ? 0.6 : 0;
      // the armour textures are near-black: even 0.1 linear emissive reads as a bright warm cast, so keep it tiny
      const glow = clamp(teleK * 0.028 + flash * 0.022, 0, 0.055);
      const cc = b.glowColor;
      for (const m of b.mats) m.emissive.setRGB(cc[0] * glow, cc[1] * glow, cc[2] * glow);
      b.aura.material.opacity = clamp((e.state === 'dormant' ? 0.0 : (e.aggro ? 0.07 : 0.02)) + teleK * 0.28 + flash * 0.1, 0, 0.4);
      if (b.light) b.light.intensity = teleK * 1.8 + flash * 0.35;
    }
  }

  _strike(e, player, isWarden, atkRange) {
    const ex = this.effects;
    const dx = player.pos.x - e.x, dz = player.pos.z - e.z, dist = Math.hypot(dx, dz);
    const yawTo = Math.atan2(-dx, -dz);
    const inArc = Math.abs(angDiff(yawTo, e.yaw)) < 1.1;
    // slam location slightly in front of the knight
    const fx = e.x - Math.sin(e.yaw) * (isWarden ? 2.2 : 1.5), fz = e.z - Math.cos(e.yaw) * (isWarden ? 2.2 : 1.5);
    const gy = terrainHeight(fx, fz);
    ex.ring(new THREE.Vector3(fx, gy + 0.15, fz), { r0: 0.7, r1: isWarden ? 6.5 : 4.2, life: 0.5, color: 0xffab5e });
    ex.burst(new THREE.Vector3(fx, gy + 0.2, fz), { tex: 'dust', count: isWarden ? 30 : 16, color: [0.78, 0.72, 0.62], speed: 6.5, up: 1.6, spread: 1.3, life: 0.8, s0: 0.6, s1: 2.4, gravity: -2.5, drag: 1.9, radius: 0.6 });
    ex.burst(new THREE.Vector3(fx, gy + 0.3, fz), { tex: 'spark', count: isWarden ? 14 : 8, color: [1.0, 0.7, 0.3], speed: 6, up: 2.2, life: 0.4, s0: 0.22, s1: 0.02, gravity: -14, radius: 0.4 });
    ex.shake(isWarden ? 0.85 : 0.45);
    if (this.audio) this.audio.slam(isWarden, clamp(1 - dist / 40, 0.15, 1));
    const hitR = isWarden ? 4.6 : 2.9;
    if (dist < hitR && inArc && Math.abs(player.pos.y - e.y) < 3.2) {
      if (!player.isInvulnerable()) player.hurt(isWarden ? 24 : 13, e.x, e.z);
    }
  }

  aliveCount() { return this.list.filter(e => e.alive).length; }
  getWarden() { return this.warden; }
}
