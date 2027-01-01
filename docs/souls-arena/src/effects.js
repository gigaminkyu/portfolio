// Transient VFX: dust puffs, sparks, embers, shockwave rings, sword arcs, blade ribbon trails,
// lightning bolts, ground fissure rings, roll afterimages, camera shake. All pooled —
// zero allocations during play.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, lerp, rand, TAU, easeOutCubic } from './util.js';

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

// ------------------------------------------------------------------ ribbon arc geometry
/** Annular sector lying in the XZ plane, centred on +Z. UV.x along the arc, UV.y radial. */
function makeArcGeometry(halfAngle = 1.15, r0 = 0.42, r1 = 1.0, seg = 30) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const k = i / seg;
    const a = -halfAngle + 2 * halfAngle * k;
    const s = Math.sin(a), c = Math.cos(a);
    pos.push(s * r0, 0, c * r0, s * r1, 0, c * r1);
    uv.push(k, 0, k, 1);
    if (i < seg) {
      const a0 = i * 2, b0 = a0 + 1, a1 = a0 + 2, b1 = a0 + 3;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ------------------------------------------------------------------ blade ribbon trail
/** Camera-facing ribbon swept between blade base & tip samples, additive, age-faded. */
class BladeTrail {
  constructor(scene, capacity = 26) {
    this.cap = capacity;
    this.samples = [];
    this.active = false;
    this.posArr = new Float32Array(capacity * 2 * 3);
    this.alphaArr = new Float32Array(capacity * 2);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArr, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < capacity - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    this.geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xffe0a0) }, uGain: { value: 1 } },
      vertexShader: 'attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uGain; varying float vA; void main(){ float a = clamp(vA, 0.0, 1.0); gl_FragColor = vec4(uColor * uGain * (0.55 + 0.45 * a) * a, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  begin(color) {
    this.samples.length = 0; this.active = true;
    this.mat.uniforms.uColor.value.setHex(color);
  }

  push(bx, by, bz, tx, ty, tz, life = 0.24) {
    if (!this.active) return;
    const s = this.samples;
    s.push({ bx, by, bz, tx, ty, tz, age: 0, life });
    if (s.length > this.cap) s.shift();
  }

  end() { this.active = false; }
  gain(g) { this.mat.uniforms.uGain.value = g; }

  update(dt) {
    const s = this.samples;
    for (let i = s.length - 1; i >= 0; i--) {
      s[i].age += dt;
      if (s[i].age >= s[i].life) s.splice(i, 1);
    }
    const n = s.length;
    if (n < 2) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const pos = this.posArr, al = this.alphaArr;
    for (let i = 0; i < this.cap; i++) {
      if (i < n) {
        const p = s[i];
        const k = p.age / p.life;
        const along = 0.3 + 0.7 * (i / Math.max(1, n - 1));
        const a = Math.pow(Math.max(0, 1 - k), 1.35) * along;
        pos[i * 6] = p.bx; pos[i * 6 + 1] = p.by; pos[i * 6 + 2] = p.bz;
        pos[i * 6 + 3] = p.tx; pos[i * 6 + 4] = p.ty; pos[i * 6 + 5] = p.tz;
        al[i * 2] = a * 0.18; al[i * 2 + 1] = a;
      } else {
        al[i * 2] = 0; al[i * 2 + 1] = 0;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }

  clear() { this.samples.length = 0; this.active = false; this.mesh.visible = false; }
}

export class Effects {
  constructor(scene, tex) {
    this.scene = scene;
    this.tex = tex;
    this.dustPool = makeSpritePool(scene, tex.smoke, 64, THREE.NormalBlending);
    this.sparkPool = makeSpritePool(scene, tex.spark, 96, THREE.AdditiveBlending);
    this.glowPool = makeSpritePool(scene, tex.glow, 40, THREE.AdditiveBlending);
    this.emberPool = makeSpritePool(scene, tex.spark, 64, THREE.AdditiveBlending);
    this.ghostPool = makeSpritePool(scene, tex.ghost, 14, THREE.AdditiveBlending);

    // v4.1 affordance: parry-window cross glints — sharp four-point star sprites with their own snap-out envelope
    this.glintPool = [];
    if (tex.glint) {
      for (let i = 0; i < 12; i++) {
        const mat = new THREE.SpriteMaterial({ map: tex.glint, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
        const sp = new THREE.Sprite(mat);
        sp.visible = false; sp.renderOrder = 7;
        scene.add(sp);
        this.glintPool.push({ active: false, sprite: sp, life: 0, maxLife: 0.2, size: 2.4, o0: 0.95, rot: 0 });
      }
    }
    this.glintCount = 0;
    this.lastGlint = null;

    // shockwave rings (flat on floor)
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.925, 1.0, 80, 1);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(ringGeo, mat);
      m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3;
      scene.add(m);
      this.rings.push({ active: false, mesh: m, r0: 0, r1: 1, t: 0, dur: 0.5, o: 1, life: 0 });
    }

    // sword arc sprites (billboard-ish crescent)
    this.slashes = [];
    const slashGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex.slash, color: 0xfff1d0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(slashGeo, mat);
      m.rotation.order = 'YXZ'; m.visible = false; m.renderOrder = 4;
      scene.add(m);
      this.slashes.push({ active: false, mesh: m, t: 0, dur: 0.18, size: 3, tilt: 0, o: 1, sweep: 0, life: 0 });
    }

    // 3D slash ribbon arcs (v2)
    this.ribbons = [];
    const arcGeo = makeArcGeometry();
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex.arc, color: 0xffe9b8, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(arcGeo, mat);
      m.rotation.order = 'YXZ'; m.visible = false; m.renderOrder = 4;
      scene.add(m);
      this.ribbons.push({ active: false, mesh: m, t: 0, dur: 0.22, radius: 3, yaw: 0, sweep0: 0, sweep1: 0, tilt: 0, o: 1, w: 1, grow: 0.2, life: 0 });
    }

    // blade ribbon trails (v2)
    this.trails = [new BladeTrail(scene, 26), new BladeTrail(scene, 20)];

    // lightning bolts (v2)
    this.bolts = [];
    const boltGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex.bolt, color: 0xffe2a0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(boltGeo, mat);
      m.visible = false; m.renderOrder = 6;
      scene.add(m);
      this.bolts.push({ active: false, mesh: m, t: 0, dur: 0.24, w: 1.0, h: 9, o: 1, life: 0, spin: 0 });
    }

    // ground fissure rings (v2)
    this.cracks = [];
    const crackGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex.crackRing, color: 0xffc470, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(crackGeo, mat);
      m.rotation.x = -Math.PI / 2; m.position.y = 0.045; m.visible = false; m.renderOrder = 2;
      scene.add(m);
      this.cracks.push({ active: false, mesh: m, t: 0, dur: 1.3, r: 4, o: 0.95, life: 0, rot: 0 });
    }

    this.trauma = 0;
    this.traumaTime = 0;
    this.shakeX = 0; this.shakeY = 0; this.shakeR = 0;
    // v4: directional impact vibration — a short damped oscillation along the blow vector (never random)
    this.dirShakes = [];
    this.shakeDirX = 0; this.shakeDirZ = 0; this.shakeDirR = 0;
    this.budget = 1;
    this.lastDirShake = null;
  }

  /** v3 quality tier: scale particle spawn counts (high 1 / mid 0.6 / low 0.25). */
  setBudget(k) { this.budget = Math.max(0.1, Math.min(1, k)); return this.budget; }
  _n(count) { return Math.max(1, Math.round(count * this.budget)); }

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
    count = this._n(count);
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
    count = this._n(count);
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

  embers(pos, { count = 1, spread = 0.6, up = 1.6, size = 0.14, life = 1.0, color = 0xff8a3c, coneDir = null, coneSpread = 0.5, speed = 3.2 } = {}) {
    count = this._n(count);
    for (let i = 0; i < count; i++) {
      let vx, vy, vz;
      if (coneDir) {
        // v4.1: directional ember spill (toppling braziers pour their coals along the fall vector)
        const l = Math.hypot(coneDir.x, coneDir.z) || 1;
        const dx = coneDir.x / l, dz = coneDir.z / l;
        const a = rand(-coneSpread, coneSpread), sp = rand(0.45, 1) * speed;
        const c = Math.cos(a), s = Math.sin(a);
        vx = (dx * c - dz * s) * sp; vz = (dx * s + dz * c) * sp;
        vy = rand(0.25, 1) * up;
      } else {
        vx = rand(-0.4, 0.4); vz = rand(-0.4, 0.4); vy = rand(0.5, 1) * up;
      }
      this._spawn(this.emberPool, {
        x: pos.x + rand(-spread, spread), y: pos.y + rand(0, 0.2), z: pos.z + rand(-spread, spread),
        vx, vy, vz, grav: -0.5, drag: 0.7,
        life: life * rand(0.6, 1.3), s0: size * rand(0.7, 1.4), s1: size * 0.15, o0: 0.95, o1: 0, color,
      });
    }
  }

  glow(pos, { size = 2, life = 0.22, color = 0xffd590, o0 = 0.9, s1 = null } = {}) {
    this._spawn(this.glowPool, {
      x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, life, s0: size, s1: s1 ?? size * 1.7, o0, o1: 0, color,
    });
  }

  /** v4.1 affordance: short, sharp cross glint — snaps out to full size in the first ~30 % of its life, then collapses. */
  glint(pos, { size = 2.4, life = 0.2, color = 0xffffff, o0 = 0.95, rot = 0 } = {}) {
    if (!this.glintPool.length) return null;
    let g = this.glintPool[0];
    for (const q of this.glintPool) { if (!q.active) { g = q; break; } if (q.life / q.maxLife > g.life / g.maxLife) g = q; }
    g.active = true; g.life = 0; g.maxLife = life; g.size = size; g.o0 = o0; g.rot = rot;
    const s = g.sprite;
    s.visible = true; s.position.set(pos.x, pos.y, pos.z);
    s.material.color.setHex(color); s.material.opacity = o0; s.material.rotation = rot;
    s.scale.set(size * 0.55, size * 0.55, 1);
    this.glintCount++;
    this.lastGlint = { x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2), size, life, color };
    return g;
  }

  glintActiveCount() { let n = 0; for (const g of this.glintPool) if (g.active) n++; return n; }

  ghost(pos, { yaw = 0, life = 0.26, color = 0xe8e0c8, yOffset = 0, scale = 1 } = {}) {
    const p = this._spawn(this.ghostPool, {
      x: pos.x, y: 0.95 + yOffset, z: pos.z, vx: 0, vy: 0.15, vz: 0, life, s0: 1.15 * scale, s1: 1.35 * scale, o0: 0.55, o1: 0, color,
    });
    p.sprite.material.rotation = 0;
    return p;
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

  /** 3D slash ribbon arc (annular glow band sweeping around yaw). */
  slashArc({ x, y = 1.05, z, yaw = 0, radius = 3.0, color = 0xffe9b8, dur = 0.22, tilt = 0, sweep = 0.95, flip = false, opacity = 1, w = 1, grow = 0.22, sweepStart = null } = {}) {
    let best = this.ribbons[0];
    for (const s of this.ribbons) { if (!s.active) { best = s; break; } if (s.life / s.dur > best.life / best.dur) best = s; }
    const s0 = sweepStart ?? (flip ? sweep : -sweep), s1 = flip ? -sweep : sweep;
    best.active = true; best.t = 0; best.life = 0; best.dur = dur; best.radius = radius; best.yaw = yaw;
    best.sweep0 = s0; best.sweep1 = s1; best.tilt = tilt; best.o = opacity; best.w = w; best.grow = grow;
    const m = best.mesh;
    m.visible = true; m.position.set(x, y, z);
    m.rotation.set(tilt, yaw + s0, 0);
    m.scale.set(w, 1, radius);
    m.material.color.setHex(color); m.material.opacity = opacity;
    return best;
  }

  /** Jagged lightning strike from the sky onto (x, z). */
  bolt(x, z, { color = 0xffe2a0, height = 10, w = 1.1, dur = 0.22, opacity = 1 } = {}) {
    let best = this.bolts[0];
    for (const b of this.bolts) { if (!b.active) { best = b; break; } if (b.life / b.dur > best.life / best.dur) best = b; }
    best.active = true; best.t = 0; best.life = 0; best.dur = dur; best.w = w; best.h = height; best.o = opacity; best.spin = rand(-0.5, 0.5);
    const m = best.mesh;
    m.visible = true; m.position.set(x, height * 0.5, z);
    m.rotation.set(0, rand(0, Math.PI), 0);
    m.scale.set(w, height, 1);
    m.material.color.setHex(color); m.material.opacity = opacity;
    return best;
  }

  /** Golden ground fissure ring (persists briefly, grows fast, then fades). */
  groundCrack({ x, z, r = 4.5, color = 0xffc470, dur = 1.4, opacity = 0.95 } = {}) {
    let best = this.cracks[0];
    for (const c of this.cracks) { if (!c.active) { best = c; break; } if (c.life / c.dur > best.life / best.dur) best = c; }
    best.active = true; best.t = 0; best.life = 0; best.dur = dur; best.r = r; best.o = opacity; best.rot = rand(0, TAU);
    const m = best.mesh;
    m.visible = true; m.position.set(x, 0.045 + Math.random() * 0.006, z);
    m.rotation.z = best.rot;
    m.scale.set(r * 0.35, r * 0.35, 1);
    m.material.color.setHex(color); m.material.opacity = 0;
    return best;
  }

  // ------------------------------------------------------------- blade trails
  trailStart(slot = 0, color = 0xffe0a0) { this.trails[slot].begin(color); }
  trailPush(slot, bx, by, bz, tx, ty, tz, life = 0.24) { this.trails[slot].push(bx, by, bz, tx, ty, tz, life); }
  trailStop(slot = 0) { this.trails[slot].end(); }

  ribbonActiveCount() { let n = 0; for (const r of this.ribbons) if (r.active) n++; return n; }
  trailSampleCount() { let n = 0; for (const t of this.trails) n += t.samples.length; return n; }

  // ------------------------------------------------------------- camera shake
  shake(amount) { this.trauma = clamp(this.trauma + amount, 0, 1); }

  /** v4 directional shake: a sharp decaying oscillation along (dx,dz) — an impact blow rather than noise. */
  shakeDir(dx, dz, amount = 0.5, dur = 0.24) {
    const l = Math.hypot(dx, dz) || 1;
    const sh = { x: dx / l, z: dz / l, amp: amount, t: 0, dur, freq: 3.25 };
    this.dirShakes.push(sh);
    if (this.dirShakes.length > 6) this.dirShakes.shift();
    this.lastDirShake = { x: sh.x, z: sh.z, amount, dur };
    return sh;
  }

  updateShake(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this.traumaTime += dt;
    const s = this.trauma * this.trauma;
    const t = this.traumaTime;
    this.shakeX = (Math.sin(t * 91.3) + Math.sin(t * 47.1 + 1.7)) * 0.5 * s * 0.55;
    this.shakeY = (Math.sin(t * 83.7 + 0.4) + Math.sin(t * 53.3 + 2.2)) * 0.5 * s * 0.45;
    this.shakeR = Math.sin(t * 67.9 + 0.9) * s * 0.045;
    // directional component: 2.25 cycles of damped sine along the blow vector, zero mean
    let sx = 0, sz = 0, sr = 0;
    for (let i = this.dirShakes.length - 1; i >= 0; i--) {
      const d = this.dirShakes[i];
      d.t += dt;
      const k = d.t / d.dur;
      if (k >= 1) { this.dirShakes.splice(i, 1); continue; }
      const env = (1 - k) * (1 - k);
      const osc = Math.sin(k * Math.PI * 2 * d.freq) * env * d.amp * 0.34;
      sx += d.x * osc; sz += d.z * osc;
      sr += Math.sin(k * Math.PI * 2 * d.freq * 0.5 + 0.6) * env * d.amp * 0.022;
    }
    this.shakeDirX = sx; this.shakeDirZ = sz; this.shakeDirR = sr;
  }

  // ------------------------------------------------------------- per-frame
  update(dt) {
    this._updatePool(this.dustPool, dt, 1);
    this._updatePool(this.sparkPool, dt, 1);
    this._updatePool(this.glowPool, dt, 1);
    this._updatePool(this.emberPool, dt, 1);
    this._updatePool(this.ghostPool, dt, 1);

    // v4.1 glints: fast snap-out then rapid fade (sharp cross, never a soft blob)
    for (const g of this.glintPool) {
      if (!g.active) continue;
      g.life += dt;
      const k = clamp(g.life / g.maxLife, 0, 1);
      const pop = easeOutCubic(Math.min(1, k * 3.2));
      const sc = g.size * (0.55 + 0.6 * pop);
      g.sprite.scale.set(sc, sc, 1);
      g.sprite.material.opacity = g.o0 * Math.pow(1 - k, 1.7) * (0.35 + 0.65 * pop);
      g.sprite.material.rotation = g.rot + k * 0.08;
      if (k >= 1) { g.active = false; g.sprite.visible = false; }
    }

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
      const sz = s.size * (0.72 + 0.36 * e);
      s.mesh.scale.set(sz, sz, 1);
      s.mesh.material.opacity = s.o * (1 - k * k);
      if (s.sweep) s.mesh.rotation.z = lerp(-s.sweep, s.sweep, e);
      if (k >= 1) { s.active = false; s.mesh.visible = false; }
    }
    for (const r of this.ribbons) {
      if (!r.active) continue;
      r.life += dt;
      const k = clamp(r.life / r.dur, 0, 1);
      const e = easeOutCubic(k);
      const sc = r.radius * (0.86 + r.grow * e);
      r.mesh.scale.set(r.w, 1, sc);
      r.mesh.rotation.y = r.yaw + lerp(r.sweep0, r.sweep1, e);
      r.mesh.material.opacity = r.o * Math.pow(1 - k, 1.25) * (0.65 + 0.35 * Math.min(1, k * 5));
      if (k >= 1) { r.active = false; r.mesh.visible = false; }
    }
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.life += dt;
      const k = clamp(b.life / b.dur, 0, 1);
      const flick = 0.72 + 0.28 * Math.sin(k * 50 + b.spin * 9);
      b.mesh.material.opacity = b.o * (1 - k) * flick;
      b.mesh.scale.x = b.w * (0.75 + 0.4 * Math.sin(k * 31 + 1.2));
      if (k >= 1) { b.active = false; b.mesh.visible = false; }
    }
    for (const c of this.cracks) {
      if (!c.active) continue;
      c.life += dt;
      const k = clamp(c.life / c.dur, 0, 1);
      const grow = 0.35 + 0.65 * (1 - Math.pow(1 - Math.min(1, k * 5), 3));
      c.mesh.scale.set(c.r * grow, c.r * grow, 1);
      const fadeIn = Math.min(1, k * 14);
      const fadeOut = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
      c.mesh.material.opacity = c.o * fadeIn * Math.max(0, fadeOut);
      if (k >= 1) { c.active = false; c.mesh.visible = false; }
    }
    for (const t of this.trails) t.update(dt);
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
    for (const r of this.ribbons) { r.active = false; r.mesh.visible = false; }
    for (const b of this.bolts) { b.active = false; b.mesh.visible = false; }
    for (const c of this.cracks) { c.active = false; c.mesh.visible = false; }
    for (const g of this.glintPool) { g.active = false; g.sprite.visible = false; }
    for (const t of this.trails) t.clear();
    this.dirShakes.length = 0; this.shakeDirX = 0; this.shakeDirZ = 0; this.shakeDirR = 0; this.trauma = 0;
    this.lastGlint = null;
  }
}
