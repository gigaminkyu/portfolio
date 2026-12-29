// Skyfall Vale — Stone Sentinels & the Ancient Warden (procedural stone golems)
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle } from './util.js';
import { terrainHeight, PLATEAU_Y } from './terrain.js';
import { SPOTS } from './world.js';

const angDiff = (a, b) => { let d = (a - b + Math.PI) % (Math.PI * 2); if (d < 0) d += Math.PI * 2; return d - Math.PI; };

function buildGolem(stoneTex, opts) {
  const { scale = 1, warden = false } = opts;
  const g = new THREE.Group();
  // PBR stone set ({diff, nor, arm}) from the bundled CC0 textures, or a plain texture fallback
  const pbr = stoneTex && stoneTex.diff;
  const mkRock = (tint) => pbr
    ? new THREE.MeshStandardMaterial({ map: stoneTex.diff, normalMap: stoneTex.nor, roughnessMap: stoneTex.arm, color: new THREE.Color().setRGB(tint, tint * 0.96, tint * 0.88), roughness: 1, flatShading: true })
    : new THREE.MeshStandardMaterial({ map: stoneTex, color: tint > 1.3 ? 0x9a917f : 0x7a7164, roughness: 1, flatShading: true });
  const rock = mkRock(warden ? 1.55 : 1.72);
  const rockDark = mkRock(warden ? 1.02 : 1.12);
  const moss = new THREE.MeshStandardMaterial({ color: 0x4b6a2c, roughness: 1, flatShading: true });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xff9c42, emissiveIntensity: 0.25, roughness: 0.6 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1c120a, emissive: 0xffb055, emissiveIntensity: 0.25, roughness: 0.5 });
  const D = (r, d = 0) => new THREE.DodecahedronGeometry(r, d);
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };

  // legs
  for (const sx of [-1, 1]) {
    add(D(0.36), rockDark, sx * 0.36, 0.42, 0, 0.95, 1.05, 1.0);
    add(D(0.3), rock, sx * 0.38, 0.15, 0.06, 1.05, 0.7, 1.2);
  }
  // pelvis & torso
  add(D(0.55), rockDark, 0, 1.02, 0, 1.15, 0.72, 0.9);
  const torso = new THREE.Group(); torso.position.set(0, 1.86, 0); g.add(torso);
  add(D(0.82), rock, 0, 0, 0, 1.05, 1.08, 0.78, 0, 0.3, 0, torso);
  add(D(0.52), rockDark, 0, -0.42, 0, 1.2, 0.6, 0.85, 0, 0.8, 0, torso);
  // chest core (front = -Z)
  const core = add(new THREE.OctahedronGeometry(0.2, 0), coreMat, 0, 0.1, -0.62, 1, 1.25, 0.7, 0, 0, 0, torso);
  // head
  const head = new THREE.Group(); head.position.set(0, 0.86, -0.05); torso.add(head);
  add(D(0.34), rock, 0, 0, 0, 1.0, 0.86, 0.95, 0, 0.2, 0, head);
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.062, 8, 6), eyeMat, sx * 0.13, 0.0, -0.29, 1, 1, 1, 0, 0, 0, head);
  if (warden) {
    for (let i = 0; i < 5; i++) {
      const a = -0.9 + i * 0.45;
      add(new THREE.ConeGeometry(0.09, 0.5 + (i === 2 ? 0.25 : 0), 5), rockDark, Math.sin(a) * 0.26, 0.36, Math.cos(a) * -0.2, 1, 1, 1, -0.2, a, 0, head);
    }
  }
  // shoulders + arms
  const arms = [];
  for (const sx of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(sx * 0.98, 0.32, 0); torso.add(sh);
    add(D(0.46), rock, sx * 0.05, 0.05, 0, 1.05, 0.95, 1.0, 0, 0.5, 0, sh);
    add(D(0.3), moss, sx * 0.12, 0.3, 0.08, 1.2, 0.5, 1.1, 0, 0.3, 0, sh);
    add(D(0.32), rockDark, 0, -0.58, 0, 0.86, 1.3, 0.9, 0, 0.4, 0, sh);
    const fist = new THREE.Group(); fist.position.set(0, -1.12, 0); sh.add(fist);
    add(D(0.44), rock, 0, -0.22, -0.02, 1.0, 1.05, 1.0, 0, 0.7, 0, fist);
    add(D(0.2), rockDark, sx * 0.2, -0.4, -0.3, 1, 0.9, 1, 0, 0, 0, fist);
    arms.push({ sh, fist });
  }
  // back shards (warden) / moss
  if (warden) {
    for (let i = 0; i < 4; i++) {
      add(new THREE.ConeGeometry(0.22, 0.9 + i * 0.12, 5), rockDark, -0.45 + i * 0.3, 0.35, 0.55, 1, 1, 1, 0.75, 0, 0, torso);
    }
  } else {
    add(D(0.26), moss, -0.35, 0.55, 0.25, 1.3, 0.55, 1.1, 0, 0.4, 0, torso);
  }
  g.scale.setScalar(scale);
  return { group: g, torso, head, arms, coreMat, eyeMat, rock, rockDark, core, dmgFlash: 0 };
}

export class Enemies {
  constructor(scene, effects, audio, player, events = {}) {
    this.scene = scene; this.effects = effects; this.audio = audio; this.player = player; this.events = events;
    this.list = [];
    this.stoneTex = null;
    this.stats = { kills: 0, hits: 0 };
    // built lazily when setTexture() is called with a stone texture
  }

  init(stoneTex) {
    this.stoneTex = stoneTex;
    const make = (type, spot, scale, radius, height, hp) => {
      const built = buildGolem(stoneTex, { scale, warden: type === 'warden' });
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
    for (const s of SPOTS.sentinels) make('sentinel', s, 1.0, 1.15, 3.0, 36);
    // the Ancient Warden before Skyhold's gate
    this.warden = make('warden', SPOTS.warden, 1.72, 1.85, 5.2, 84);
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
    const ex = this.effects;
    for (const e of this.list) {
      const b = e.built;
      // flash / core glow
      b.dmgFlash = Math.max(0, b.dmgFlash - dt * 5);
      const flash = clamp(b.dmgFlash + e.flash * 4, 0, 1);
      e.flash = Math.max(0, e.flash - dt);
      if (!e.alive) {
        // death crumble: sink & tip forward, then hide
        e.deadT += dt;
        const k = clamp(e.deadT / 1.6, 0, 1);
        b.group.rotation.x = -k * 1.25;
        b.group.position.y = e.y + Math.sin(k * Math.PI) * 0.25 - k * k * (e.height * 0.55);
        b.coreMat.emissiveIntensity = lerp(5, 0, clamp(e.deadT / 0.8, 0, 1));
        b.eyeMat.emissiveIntensity = lerp(3, 0, k);
        if (e.deadT > 2.4 && e.group.parent) { e.group.parent.remove(e.group); }
        continue;
      }

      const dx = player.pos.x - e.x, dz = player.pos.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const yawToPlayer = Math.atan2(-dx, -dz);
      const coreBase = e.state === 'dormant' ? 0.12 : e.aggro ? 1.45 : 0.55;
      let coreK = coreBase + Math.sin(e.t * (e.state === 'telegraph' ? 22 : 3)) * (e.state === 'telegraph' ? 0.8 : 0.18);
      if (e.state === 'dormant') coreK = 0.12 + Math.sin(e.t * 1.2) * 0.05;
      b.coreMat.emissiveIntensity = coreK + flash * 2.4;
      b.eyeMat.emissiveIntensity = (e.state === 'dormant' ? 0.1 : e.aggro ? 2.6 : 0.6) + flash * 2;
      b.coreMat.emissive.setRGB(1.0, lerp(0.55, 0.75, flash), flash * 0.8);
      b.rock.emissive = b.rock.emissive || new THREE.Color();
      b.rock.emissive.setRGB(flash * 0.45, flash * 0.28, flash * 0.12);
      b.rockDark.emissive = b.rock.emissive;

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
          e.t += 0; // t accumulates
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
          if (e.state === 'chase') break;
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

      // ── pose ──
      const g = b.group;
      g.position.set(e.x, e.y + (moving ? Math.abs(Math.sin(e.t * 5 + e.stride)) * 0.06 : 0), e.z);
      g.rotation.y = e.yaw;
      let armX = 0.12, armZ = 0.1, lean = 0, twist = 0;
      if (moving) { armX = Math.sin(e.t * 4 + e.stride) * 0.35; twist = Math.sin(e.t * 4 + e.stride) * 0.08; }
      if (e.state === 'dormant') { lean = 0.4; armX = 0.3; b.torso.position.y = 1.7; }
      else if (e.state === 'roar') { const k = Math.sin(clamp(e.t / 1.5, 0, 1) * Math.PI); armZ = k * 1.5; armX = -k * 0.9; lean = -k * 0.35; }
      else if (e.state === 'telegraph') { const k = clamp(e.t / (isWarden ? 0.72 : 0.6), 0, 1); armX = -2.9 * k; armZ = 0.25 * k; lean = -0.25 * k; }
      else if (e.state === 'strike') { const k = clamp(e.t / 0.16, 0, 1); armX = lerp(-2.9, -0.35, k); lean = 0.42 * k; }
      else if (e.state === 'recover') { const k = clamp(e.t / 0.9, 0, 1); armX = lerp(-0.35, 0.15, k); lean = 0.42 * (1 - k); }
      else if (e.state === 'stagger') { lean = 0.3; armX = 0.5; }
      for (const a of b.arms) { a.sh.rotation.x = damp(a.sh.rotation.x, armX, 16, dt); a.sh.rotation.z = damp(a.sh.rotation.z, (a === b.arms[0] ? -1 : 1) * (0.1 + armZ), 14, dt); }
      b.torso.rotation.x = damp(b.torso.rotation.x, lean, 12, dt);
      b.torso.rotation.y = damp(b.torso.rotation.y, twist, 10, dt);
      b.torso.position.y = damp(b.torso.position.y, 1.86, 8, dt);
    }
  }

  _strike(e, player, isWarden, atkRange) {
    const ex = this.effects;
    const dx = player.pos.x - e.x, dz = player.pos.z - e.z, dist = Math.hypot(dx, dz);
    const yawTo = Math.atan2(-dx, -dz);
    const inArc = Math.abs(angDiff(yawTo, e.yaw)) < 1.1;
    // slam location slightly in front of the golem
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
