// Transient VFX: dust puffs, sparks, embers, shockwave rings, sword arcs, roll afterimages, camera shake.
// All pooled — zero allocations during play.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, lerp, rand, TAU } from './util.js';

function makeSpritePool(scene, tex, count, blending) {
  const pool = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending, opacity: 0, color: 0xffffff });
    const sp = new THREE.Sprite(mat);
    sp.visible = false; sp.renderOrder = 5;
    scene.add(sp);
    pool.push({
      active: false, sprite: sp,
      vx: 0, vy: 0, vz: 0, grav: 0, drag: 0,
      life: 0, maxLife: 1, s0: 1, s1: 1, o0: 1, o1: 0, rotVel: 0,
    });
  }
  return pool;
}

function alloc(pool) {
  for (let i = 0; i < pool.length; i++) if (!pool[i].active) return pool[i];
  // steal the oldest
  let best = pool[0];
  for (let i = 1; i < pool.length; i++) if (pool[i].life > best.life) best = pool[i];
  return best;
}

export class Effects {
  constructor(scene, tex) {
    this.scene = scene;
    this.tex = tex;
    this.dustPool = makeSpritePool(scene, tex.smoke, 56, THREE.NormalBlending);
    this.sparkPool = makeSpritePool(scene, tex.spark, 72, THREE.AdditiveBlending);
    this.glowPool = makeSpritePool(scene, tex.glow, 28, THREE.AdditiveBlending);
    this.emberPool = makeSpritePool(scene, tex.spark, 48, THREE.AdditiveBlending);
    this.ghostPool = makeSpritePool(scene, tex.ghost, 10, THREE.AdditiveBlending);

    // shockwave rings (flat on floor)
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.925, 1.0, 80, 1);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(ringGeo, mat);
      m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3;
      scene.add(m);
      this.rings.push({ active: false, mesh: m, r0: 0, r1: 1, t: 0, dur: 0.5, o: 1, life: 0 });
    }

    // sword arc slashes
    this.slashes = [];
    const slashGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex.slash, color: 0xfff1d0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(slashGeo, mat);
      m.rotation.order = 'YXZ'; m.visible = false; m.renderOrder = 4;
      scene.add(m);
      this.slashes.push({ active: false, mesh: m, t: 0, dur: 0.18, size: 3, tilt: 0, o: 1, sweep: 0 });
    }

    this.trauma = 0;
    this.traumaTime = 0;
    this.shakeX = 0; this.shakeY = 0; this.shakeR = 0;
  }

  // ------------------------------------------------------------- particles
  _spawn(pool, { x, y, z, vx, vy, vz, grav = 0, drag = 0, life = 0.5, s0 = 1, s1 = 1, o0 = 1, o1 = 0, color = 0xffffff, rotVel = 0 }) {
    const p = alloc(pool);
    p.active = true; p.life = 0; p.maxLife = life;
    p.vx = vx; p.vy = vy; p.vz = vz; p.grav = grav; p.drag = drag;
    p.s0 = s0; p.s1 = s1; p.o0 = o0; p.o1 = o1; p.rotVel = rotVel;
    const s = p.sprite;
    s.visible = true; s.position.set(x, y, z); s.scale.set(s0, s0, 1);
    s.material.color.setHex(color); s.material.opacity = o0;
    s.material.rotation = rand(0, TAU);
    return p;
  }

  dust(pos, { count = 8, spread = 1.1, up = 1.0, size = 1.4, life = 0.9, color = 0x8d887c, alpha = 0.42, dir = null, speed = 2.2 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), r = rand(0, spread);
      let vx = Math.cos(a) * rand(0.2, speed), vz = Math.sin(a) * rand(0.2, speed);
      if (dir) { vx = vx * 0.4 + dir.x * rand(0.5, speed); vz = vz * 0.4 + dir.z * rand(0.5, speed); }
      this._spawn(this.dustPool, {
        x: pos.x + Math.cos(a) * r, y: (pos.y ?? 0.15) + rand(0, 0.3), z: pos.z + Math.sin(a) * r,
        vx, vy: rand(0.25, 1) * up, vz, drag: 1.8, life: life * rand(0.7, 1.25),
        s0: size * rand(0.4, 0.7), s1: size * rand(1.3, 2.1), o0: alpha, o1: 0, color,
        rotVel: rand(-0.8, 0.8),
      });
    }
  }

  sparks(pos, { count = 14, speed = 7, color = 0xffc46a, life = 0.36, size = 0.2, up = 2.4, gravity = 16, coneDir = null, coneSpread = 1.0, s1 = 0.02 } = {}) {
    for (let i = 0; i < count; i++) {
      let vx, vy, vz;
      if (coneDir) {
        const sp = rand(0.35, 1) * speed;
        const a = rand(-coneSpread, coneSpread), b = rand(-coneSpread, coneSpread) * 0.5;
        const l = Math.hypot(coneDir.x, coneDir.z) || 1;
        const dx = coneDir.x / l, dz = coneDir.z / l;
        vx = (dx * Math.cos(a) - dz * Math.sin(a)) * sp;
        vz = (dx * Math.sin(a) + dz * Math.cos(a)) * sp;
        vy = Math.sin(b) * sp * 0.5 + rand(0, up);
      } else {
        const a = rand(0, TAU), el = rand(-0.2, 1.0);
        const sp = rand(0.35, 1) * speed;
        vx = Math.cos(a) * Math.cos(el) * sp; vz = Math.sin(a) * Math.cos(el) * sp; vy = Math.sin(el) * sp + up * 0.3;
      }
      this._spawn(this.sparkPool, {
        x: pos.x + rand(-0.15, 0.15), y: pos.y + rand(-0.15, 0.15), z: pos.z + rand(-0.15, 0.15),
        vx, vy, vz, grav: gravity, drag: 0.6, life: life * rand(0.5, 1.2),
        s0: size * rand(0.6, 1.3), s1, o0: 1, o1: 0, color,
      });
    }
  }

  embers(pos, { count = 1, spread = 0.6, up = 1.6, size = 0.14, life = 1.0, color = 0xff8a3c } = {}) {
    for (let i = 0; i < count; i++) {
      this._spawn(this.emberPool, {
        x: pos.x + rand(-spread, spread), y: pos.y + rand(0, 0.2), z: pos.z + rand(-spread, spread),
        vx: rand(-0.4, 0.4), vy: rand(0.5, 1) * up, vz: rand(-0.4, 0.4), grav: -0.5, drag: 0.7,
        life: life * rand(0.6, 1.3), s0: size * rand(0.7, 1.4), s1: size * 0.15, o0: 0.95, o1: 0, color,
      });
    }
  }

  glow(pos, { size = 2, life = 0.22, color = 0xffd590, o0 = 0.9, s1 = null } = {}) {
    this._spawn(this.glowPool, {
      x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, life, s0: size, s1: s1 ?? size * 1.7, o0, o1: 0, color,
    });
  }

  ghost(pos, { yaw = 0, life = 0.26, color = 0xe8e0c8, yOffset = 0 } = {}) {
    this._spawn(this.ghostPool, {
      x: pos.x, y: 0.95 + yOffset, z: pos.z, vx: 0, vy: 0.15, vz: 0, life, s0: 1.15, s1: 1.35, o0: 0.55, o1: 0, color,
    });
    const p = this.ghostPool.find((q) => q.maxLife === life && q.life === 0);
    if (p) p.sprite.material.rotation = 0;
  }

  // ------------------------------------------------------------- meshes
  shockwave({ x, z, r0 = 1, r1 = 8, dur = 0.6, color = 0xffb066, opacity = 0.9 }) {
    let best = this.rings[0];
    for (const r of this.rings) { if (!r.active) { best = r; break; } if (r.life / r.dur > best.life / best.dur) best = r; }
    best.active = true; best.t = 0; best.dur = dur; best.r0 = r0; best.r1 = r1; best.o = opacity; best.life = 0;
    best.mesh.visible = true; best.mesh.position.set(x, 0.07, z);
    best.mesh.scale.set(r0, r0, 1); best.mesh.material.color.setHex(color); best.mesh.material.opacity = opacity;
    return best;
  }

  slash({ x, y = 1.05, z, yaw = 0, size = 3.0, dur = 0.18, color = 0xfff1d0, tilt = 0, sweep = 0.7, opacity = 1 }) {
    let best = this.slashes[0];
    for (const s of this.slashes) { if (!s.active) { best = s; break; } if (s.life / s.dur > best.life / best.dur) best = s; }
    best.active = true; best.t = 0; best.dur = dur; best.size = size; best.tilt = tilt; best.o = opacity; best.sweep = sweep; best.life = 0;
    const m = best.mesh;
    m.visible = true; m.position.set(x, y, z);
    m.rotation.set(Math.PI / 2 - tilt, yaw, 0);
    m.scale.set(size, size, 1);
    m.material.color.setHex(color); m.material.opacity = opacity;
    return best;
  }

  // ------------------------------------------------------------- camera shake
  shake(amount) { this.trauma = clamp(this.trauma + amount, 0, 1); }

  updateShake(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this.traumaTime += dt;
    const s = this.trauma * this.trauma;
    const t = this.traumaTime;
    this.shakeX = (Math.sin(t * 91.3) + Math.sin(t * 47.1 + 1.7)) * 0.5 * s * 0.55;
    this.shakeY = (Math.sin(t * 83.7 + 0.4) + Math.sin(t * 53.3 + 2.2)) * 0.5 * s * 0.45;
    this.shakeR = Math.sin(t * 67.9 + 0.9) * s * 0.045;
  }

  // ------------------------------------------------------------- per-frame
  update(dt) {
    this._updatePool(this.dustPool, dt, 1);
    this._updatePool(this.sparkPool, dt, 1);
    this._updatePool(this.glowPool, dt, 1);
    this._updatePool(this.emberPool, dt, 1);
    this._updatePool(this.ghostPool, dt, 1);

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life += dt;
      const k = clamp(r.life / r.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 2);
      const rad = lerp(r.r0, r.r1, e);
      r.mesh.scale.set(rad, rad, 1);
      r.mesh.material.opacity = r.o * (1 - k) * (0.55 + 0.45 * Math.sin(k * Math.PI));
      if (k >= 1) { r.active = false; r.mesh.visible = false; }
    }
    for (const s of this.slashes) {
      if (!s.active) continue;
      s.life += dt;
      const k = clamp(s.life / s.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      s.mesh.scale.set(s.size * (0.72 + 0.36 * e), s.size * (0.72 + 0.36 * e), 1);
      s.mesh.material.opacity = s.o * (1 - k * k);
      if (s.sweep) s.mesh.rotation.z = lerp(-s.sweep, s.sweep, e);
      if (k >= 1) { s.active = false; s.mesh.visible = false; }
    }
  }

  _updatePool(pool, dt, speed) {
    for (const p of pool) {
      if (!p.active) continue;
      p.life += dt;
      const k = clamp(p.life / p.maxLife, 0, 1);
      p.vy -= p.grav * dt;
      if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vz *= d; if (!p.grav) p.vy *= d; }
      const sp = p.sprite;
      sp.position.x += p.vx * dt; sp.position.y += p.vy * dt; sp.position.z += p.vz * dt;
      if (sp.position.y < 0.03) { sp.position.y = 0.03; p.vy = Math.abs(p.vy) * 0.25; }
      if (p.rotVel) sp.material.rotation += p.rotVel * dt;
      const sc = lerp(p.s0, p.s1, k);
      sp.scale.set(sc, sc, 1);
      sp.material.opacity = lerp(p.o0, p.o1, k);
      if (k >= 1) { p.active = false; sp.visible = false; }
    }
  }

  clear() {
    const pools = [this.dustPool, this.sparkPool, this.glowPool, this.emberPool, this.ghostPool];
    for (const pool of pools) for (const p of pool) { p.active = false; p.sprite.visible = false; }
    for (const r of this.rings) { r.active = false; r.mesh.visible = false; }
    for (const s of this.slashes) { s.active = false; s.mesh.visible = false; }
    this.trauma = 0;
  }
}
