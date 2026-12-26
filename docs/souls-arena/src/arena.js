// The arena: floor, moonlit masonry, 6 destructible kintsugi pillars, 4 topple-able braziers,
// breakable crates & barrels, instanced debris physics, fire zones, scorch decals, lights.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, lerp, rand, TAU, easeInQuad, easeOutCubic } from './util.js';

const ARENA_RADIUS = 17.0;

// ------------------------------------------------------------------ debris pools (instanced)
class DebrisPool {
  constructor(scene, geometry, material, capacity, opts = {}) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.cap = capacity;
    this.cursor = 0;
    this.gravity = opts.gravity ?? 26;
    this.restitution = opts.restitution ?? 0.32;
    this.items = [];
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < capacity; i++) {
      this.items.push({
        active: false, settled: false,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), angVel: 0,
        scale: new THREE.Vector3(1, 1, 1), age: 0, restY: 0.1,
      });
      this.mesh.setMatrixAt(i, zero);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
  }

  spawn({ x, y, z, vx, vy, vz, sx, sy, sz, angVel = 6, rest = this.restitution }) {
    let slot = -1;
    for (let k = 0; k < this.cap; k++) {
      const i = (this.cursor + k) % this.cap;
      if (!this.items[i].active) { slot = i; break; }
    }
    if (slot < 0) { slot = this.cursor; this.cursor = (this.cursor + 1) % this.cap; } // recycle oldest
    const it = this.items[slot];
    it.active = true; it.settled = false; it.age = 0;
    it.pos.set(x, y, z); it.vel.set(vx, vy, vz);
    it.quat.set(rand(-1, 1), rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
    it.axis.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
    it.angVel = angVel * rand(0.5, 1.4);
    it.scale.set(sx, sy, sz);
    it.rest = rest;
    it.restY = Math.min(sx, sy, sz) * 0.46;
    this._write(slot);
    return it;
  }

  _write(i) {
    const it = this.items[i];
    this._m.compose(it.pos, it.quat, it.scale);
    this.mesh.setMatrixAt(i, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    let dirty = false, moving = 0;
    for (let i = 0; i < this.cap; i++) {
      const it = this.items[i];
      if (!it.active) continue;
      it.age += dt;
      if (it.settled) continue;
      moving++;
      it.vel.y -= this.gravity * dt;
      it.pos.addScaledVector(it.vel, dt);
      // arena wall bounce
      const rad = Math.hypot(it.pos.x, it.pos.z);
      if (rad > ARENA_RADIUS + 0.4) {
        const nx = it.pos.x / rad, nz = it.pos.z / rad;
        it.pos.x = nx * (ARENA_RADIUS + 0.4); it.pos.z = nz * (ARENA_RADIUS + 0.4);
        const vn = it.vel.x * nx + it.vel.z * nz;
        it.vel.x -= 1.4 * vn * nx; it.vel.z -= 1.4 * vn * nz;
      }
      if (it.pos.y <= it.restY) {
        it.pos.y = it.restY;
        if (Math.abs(it.vel.y) < 1.5) {
          it.vel.set(0, 0, 0); it.angVel = 0; it.settled = true;
        } else {
          it.vel.y = -it.vel.y * it.rest;
          it.vel.x *= 0.68; it.vel.z *= 0.68;
          it.angVel *= 0.6;
        }
      }
      if (it.angVel > 0.01) {
        this._q.setFromAxisAngle(it.axis, it.angVel * dt);
        it.quat.premultiply(this._q).normalize();
      }
      this._write(i);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
    return moving;
  }

  get activeCount() {
    let n = 0;
    for (let i = 0; i < this.cap; i++) if (this.items[i].active) n++;
    return n;
  }

  reset() {
    for (let i = 0; i < this.cap; i++) this.items[i].active = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.cap; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cursor = 0;
  }
}

// ------------------------------------------------------------------ arena
export class Arena {
  constructor(scene, tex, effects, audio) {
    this.scene = scene;
    this.tex = tex;
    this.effects = effects;
    this.audio = audio;
    this.events = [];
    this.time = 0;

    this.pillars = [];
    this.braziers = [];
    this.crates = [];
    this.fireZones = [];
    this.fireSprites = [];
    this.scorches = [];
    this.scorchCursor = 0;
    this.group = new THREE.Group();
    scene.add(this.group);

    this._mats = {
      stone: new THREE.MeshLambertMaterial({ color: 0x5b6374 }),
      stoneDark: new THREE.MeshLambertMaterial({ color: 0x3c4354 }),
      stoneDarker: new THREE.MeshLambertMaterial({ color: 0x2b303d }),
      gold: new THREE.MeshLambertMaterial({ color: 0xc49a4a, emissive: 0x4a3408 }),
      iron: new THREE.MeshLambertMaterial({ color: 0x23262d }),
      ironLight: new THREE.MeshLambertMaterial({ color: 0x4a4f59 }),
      coal: new THREE.MeshBasicMaterial({ color: 0xff6a22 }),
      wood: new THREE.MeshLambertMaterial({ map: tex.wood }),
      barrel: new THREE.MeshLambertMaterial({ map: tex.barrel }),
    };

    this._buildStatic();
    this._buildPillars();
    this._buildBraziers();
    this._buildCrates();
    this._buildDebris();
    this._buildFire();
    this._buildLights();
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drainEvents() { const e = this.events; this.events = []; return e; }

  // ------------------------------------------------------------ static scenery
  _buildStatic() {
    const g = this.group;
    // main floor
    const floorMat = new THREE.MeshLambertMaterial({ map: this.tex.floor });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(18.8, 72), floorMat);
    floor.rotation.x = -Math.PI / 2;
    g.add(floor);
    // outer curb ring
    const curb = new THREE.Mesh(new THREE.RingGeometry(17.2, 18.9, 72), this._mats.stoneDarker);
    curb.rotation.x = -Math.PI / 2; curb.position.y = 0.012;
    g.add(curb);
    // glowing centre seal
    const seal = new THREE.Mesh(
      new THREE.PlaneGeometry(17.4, 17.4),
      new THREE.MeshBasicMaterial({ map: this.tex.seal, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xbfa46a })
    );
    seal.rotation.x = -Math.PI / 2; seal.position.y = 0.022; seal.renderOrder = 0;
    g.add(seal);
    this.seal = seal;

    // walls: broken ring of masonry segments (some gaps show the moon)
    const wallTex = this.tex.wall;
    wallTex.repeat.set(1, 1);
    const wallMat = new THREE.MeshLambertMaterial({ map: wallTex });
    const gaps = new Set([3, 10, 16]);
    const SEG = 20;
    this.wallSegments = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU;
      const r = 19.0;
      const h = [5.9, 5.1, 4.3, 5.7, 6.1][i % 5];
      if (!gaps.has(i)) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(5.4, h, 1.2), i % 3 === 2 ? this._mats.stoneDark : wallMat);
        seg.position.set(Math.sin(a) * r, h / 2 - 0.1, Math.cos(a) * r);
        seg.rotation.y = a;
        g.add(seg);
        this.wallSegments.push(seg);
      }
      // buttress between segments
      const a2 = ((i + 0.5) / SEG) * TAU;
      const bh = gaps.has(i) || gaps.has((i + 1) % SEG) ? 3.4 : 6.4;
      const but = new THREE.Mesh(new THREE.BoxGeometry(1.25, bh, 1.5), this._mats.stoneDark);
      but.position.set(Math.sin(a2) * 18.55, bh / 2, Math.cos(a2) * 18.55);
      but.rotation.y = a2;
      g.add(but);
      if (bh > 5 && i % 2 === 0) { // crenel cap
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.35, 1.9), this._mats.stone);
        cap.position.set(Math.sin(a2) * 18.55, bh + 0.15, Math.cos(a2) * 18.55);
        cap.rotation.y = a2; g.add(cap);
      }
    }
    // fallen stones around the perimeter (set dressing & vault-able cover)
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.4;
      const r = 15.6 + (i % 3) * 0.5;
      const s = 0.5 + (i % 4) * 0.16;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), this._mats.stoneDark);
      rock.position.set(Math.sin(a) * r, s * 0.55, Math.cos(a) * r);
      rock.rotation.set(i, i * 2.1, i * 0.7);
      rock.scale.y = 0.7;
      g.add(rock);
    }

    // moon in the sky (seen through the broken arches)
    const moonMat = new THREE.SpriteMaterial({ map: this.tex.moon, transparent: true, depthWrite: false, fog: false, opacity: 0.95 });
    const moon = new THREE.Sprite(moonMat);
    moon.position.set(-30, 26, -58); moon.scale.set(34, 34, 1);
    this.scene.add(moon);

    // stars
    const starGeo = new THREE.BufferGeometry();
    const starPos = [];
    for (let i = 0; i < 260; i++) {
      const a = rand(0, TAU), el = rand(0.18, 1.3), r = 80;
      starPos.push(Math.cos(a) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(a) * Math.cos(el) * r);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xc8d2ea, size: 0.55, sizeAttenuation: true, transparent: true, opacity: 0.75, fog: false, depthWrite: false }));
    this.scene.add(stars);

    // slow-drifting dust motes inside the arena
    const moteGeo = new THREE.BufferGeometry();
    this.moteBase = [];
    const motePos = [];
    for (let i = 0; i < 150; i++) {
      const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 15.5, y = rand(0.4, 7);
      const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
      this.moteBase.push({ ox, oz, y, ph: rand(0, TAU), sp: rand(0.2, 0.7) });
      motePos.push(ox, y, oz);
    }
    moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePos, 3));
    const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ map: this.tex.glow, color: 0xe3d4a8, size: 0.22, sizeAttenuation: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(motes);
    this.motes = motes;

    // centre ambient light is added in _buildLights
  }

  // ------------------------------------------------------------ pillars
  _buildPillars() {
    const R = 9.0;
    for (let i = 0; i < 6; i++) {
      const a = (i * 60 + 30) * Math.PI / 180;
      const x = Math.sin(a) * R, z = Math.cos(a) * R;
      const group = new THREE.Group(); group.position.set(x, 0, z); this.group.add(group);
      // base
      group.add(this._box(1.78, 0.42, 1.78, this._mats.stoneDark, 0, 0.21, 0));
      group.add(this._box(1.46, 0.3, 1.46, this._mats.stone, 0, 0.57, 0));
      // shaft
      const shaftMat = new THREE.MeshLambertMaterial({ map: this.tex.pillar });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.65, 4.5, 12), shaftMat);
      shaft.position.y = 0.72 + 2.25; group.add(shaft);
      // gold inlay bands
      for (const by of [1.35, 4.55]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.61 - (by > 3 ? 0.05 : 0), 0.045, 6, 20), this._mats.gold);
        band.rotation.x = Math.PI / 2; band.position.y = by; group.add(band);
      }
      // capital
      group.add(this._box(1.56, 0.4, 1.56, this._mats.stone, 0, 5.42, 0));
      group.add(this._box(1.78, 0.22, 1.78, this._mats.stoneDark, 0, 5.72, 0));
      group.add(this._box(1.3, 0.18, 1.3, this._mats.stoneLight || this._mats.stone, 0, 5.9, 0));

      // kintsugi crack shell (shown once damaged)
      const crackMat = new THREE.MeshBasicMaterial({ map: this.tex.crack, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide });
      const crackShell = new THREE.Mesh(new THREE.CylinderGeometry(0.665, 0.795, 4.46, 14, 1, true), crackMat);
      crackShell.position.y = 0.72 + 2.25; crackShell.visible = false; crackShell.renderOrder = 2;
      group.add(crackShell);
      const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffb24a, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending });
      const glow = new THREE.Sprite(glowMat); glow.scale.set(2.6, 2.6, 1); glow.position.set(0, 2.8, 0); group.add(glow);

      // broken stub (shown after shatter) — low obstacle you can vault over
      const stub = new THREE.Group(); stub.position.set(x, 0, z); stub.visible = false; this.group.add(stub);
      stub.add(this._box(1.78, 0.42, 1.78, this._mats.stoneDark, 0, 0.21, 0));
      stub.add(this._box(1.46, 0.26, 1.46, this._mats.stone, 0, 0.55, 0));
      const jag = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.3, 7), this._mats.stone);
      jag.position.y = 0.8; jag.rotation.y = i; stub.add(jag);
      for (let k = 0; k < 4; k++) {
        const sh = this._box(0.3 + rand(0, 0.2), 0.22 + rand(0, 0.28), 0.24, this._mats.stoneDark, rand(-0.45, 0.45), 0.92 + rand(0, 0.12), rand(-0.45, 0.45));
        sh.rotation.set(rand(-0.5, 0.5), rand(0, 3), rand(-0.5, 0.5)); stub.add(sh);
      }

      this.pillars.push({
        index: i, x, z, hp: 2, maxHp: 2, intact: true,
        group, crackShell, crackMat, glow, glowMat, stub,
        colliderR: 0.95, vaultR: 0.82, vaultH: 0.95, flashT: 0,
      });
    }
  }

  _box(w, h, d, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  }

  // ------------------------------------------------------------ braziers
  _buildBraziers() {
    const spots = [[4.4, 4.4], [-4.4, 4.4], [4.4, -4.4], [-4.4, -4.4]];
    const iron = this._mats.iron, ironL = this._mats.ironLight;
    // shared flame sprite pool (braziers + fire zones)
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.tex.flame, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(mat); sp.visible = false; sp.renderOrder = 4; this.scene.add(sp);
      this.fireSprites.push({ sprite: sp, busy: false });
    }
    spots.forEach(([x, z], idx) => {
      const base = new THREE.Group(); base.position.set(x, 0, z); this.group.add(base);
      const inner = new THREE.Group(); base.add(inner);
      // tripod legs
      for (let l = 0; l < 3; l++) {
        const a = l / 3 * TAU + 0.4;
        const leg = this._box(0.09, 0.95, 0.09, iron, Math.cos(a) * 0.26, 0.44, Math.sin(a) * 0.26);
        leg.rotation.set(Math.sin(a) * 0.32, 0, -Math.cos(a) * 0.32);
        inner.add(leg);
      }
      const brace = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 5, 14), ironL);
      brace.rotation.x = Math.PI / 2; brace.position.y = 0.62; inner.add(brace);
      // bowl
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.3, 0.34, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0x23262d, side: THREE.DoubleSide }));
      bowl.position.y = 0.98; inner.add(bowl);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 6, 16), ironL);
      rim.rotation.x = Math.PI / 2; rim.position.y = 1.15; inner.add(rim);
      const coal = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.32, 0.1, 10), this._mats.coal);
      coal.position.y = 1.11; inner.add(coal);
      // upright flame sprites (owned by this brazier)
      const flames = [];
      for (let f = 0; f < 3; f++) {
        const slot = this.fireSprites.find((s) => !s.busy);
        if (slot) {
          slot.busy = true; slot.owner = 'brazier';
          slot.sprite.visible = true; slot.sprite.material.color.setHex(0xffffff);
          flames.push({ slot, off: (f - 1) * 0.14, size: [1.05, 1.35, 0.85][f], ph: f * 2.1 });
        }
      }
      // glow
      const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xff8a3a, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending });
      const glow = new THREE.Sprite(glowMat); glow.position.set(0, 1.35, 0); glow.scale.set(2.6, 2.6, 1); inner.add(glow);

      this.braziers.push({
        index: idx, x, z, x0: x, z0: z,
        base, inner, flames, glow, glowMat,
        state: 'upright', t: 0, dur: 0.42,
        dir: new THREE.Vector3(0, 0, 1), zone: null,
        colliderR: 0.55, flashT: 0,
      });
    });
  }

  // ------------------------------------------------------------ crates & barrels
  _buildCrates() {
    const spots = [
      ['crate', 2.3, 5.4], ['crate', 3.28, 5.72], ['crate', -2.5, 4.9],
      ['barrel', 6.4, 3.0], ['barrel', -6.5, 2.7], ['barrel', -1.9, -5.4], ['barrel', 6.6, -3.4],
    ];
    spots.forEach(([type, x, z], i) => {
      let mesh;
      if (type === 'crate') {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.95), this._mats.wood);
        mesh.position.set(x, 0.475, z);
        mesh.rotation.y = (i * 0.7) % 1.2 - 0.6;
      } else {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 1.06, 12), this._mats.barrel);
        mesh.position.set(x, 0.53, z);
        mesh.rotation.y = i * 1.3;
      }
      this.group.add(mesh);
      this.crates.push({
        index: i, type, x, z, alive: true, mesh,
        colliderR: type === 'crate' ? 0.64 : 0.53, vaultR: type === 'crate' ? 0.62 : 0.52, vaultH: type === 'crate' ? 0.98 : 1.08,
        yaw: mesh.rotation.y,
      });
    });
  }

  // ------------------------------------------------------------ debris
  _buildDebris() {
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.stoneDebris = new DebrisPool(this.scene, boxGeo, new THREE.MeshLambertMaterial({ color: 0x5d6577 }), 420, { gravity: 26, restitution: 0.32 });
    this.woodDebris = new DebrisPool(this.scene, boxGeo, new THREE.MeshLambertMaterial({ color: 0x5b3d25 }), 220, { gravity: 22, restitution: 0.28 });
    this.goldDebris = new DebrisPool(this.scene, new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffc970 }), 80, { gravity: 24, restitution: 0.42 });
  }

  // ------------------------------------------------------------ fire zones + scorch decals
  _buildFire() {
    // ground glow planes (pooled, one per active zone)
    this.fireZonePool = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.glow, color: 0xff7a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      m.rotation.x = -Math.PI / 2; m.position.y = 0.05; m.visible = false; m.renderOrder = 1;
      this.scene.add(m);
      this.fireZonePool.push({ mesh: m, mat, busy: false });
    }
    // scorch decals (persist until reset)
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.scorch, transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.rotation.x = -Math.PI / 2; m.position.y = 0.032 + i * 0.0006; m.visible = false; m.renderOrder = 1;
      this.scene.add(m);
      this.scorches.push({ mesh: m, mat, target: 0, cur: 0, active: false });
    }
  }

  addScorch(x, z, size) {
    const s = this.scorches[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % this.scorches.length;
    s.active = true; s.target = 0.92; s.cur = 0.0;
    s.mesh.visible = true; s.mesh.position.set(x, 0.032 + (this.scorchCursor % 12) * 0.0006, z);
    s.mesh.scale.set(size, size, 1);
    s.mesh.rotation.z = rand(0, TAU);
    s.mat.opacity = 0;
  }

  addFireZone(x, z, r = 2.7, dur = 14) {
    const slot = this.fireZonePool.find((p) => !p.busy);
    if (!slot) return null;
    slot.busy = true;
    slot.mesh.visible = true; slot.mesh.position.set(x, 0.05, z);
    slot.mesh.scale.set(r * 1.18, r * 1.18, 1);
    slot.mat.opacity = 0.5;
    const sprites = [];
    for (let i = 0; i < 14; i++) {
      const s = this.fireSprites.find((q) => !q.busy);
      if (!s) break;
      s.busy = true; s.owner = 'zone';
      s.sprite.visible = true; s.sprite.material.color.setHex(0xffffff);
      sprites.push(s);
    }
    const zone = { x, z, r, dur, maxDur: dur, t: 0, slot, sprites, active: true, emberAcc: 0, scorchDone: false };
    this.fireZones.push(zone);
    return zone;
  }

  // ------------------------------------------------------------ lights
  _buildLights() {
    const hemi = new THREE.HemisphereLight(0x93a8d2, 0x2a211a, 1.05);
    this.scene.add(hemi);
    const moon = new THREE.DirectionalLight(0xbfcdea, 2.1);
    moon.position.set(-14, 26, -12);
    this.scene.add(moon);
    const rim = new THREE.DirectionalLight(0xffb070, 0.75);
    rim.position.set(12, 8, 16);
    this.scene.add(rim);
    this.fireLight = new THREE.PointLight(0xff8a3c, 8, 26, 1.7);
    this.fireLight.position.set(0, 1.8, 0);
    this.scene.add(this.fireLight);
    this.fireLightTarget = new THREE.Vector3(0, 1.8, 0);
    this.fireLightIntensity = 8;
    this.hemi = hemi; this.moonLight = moon; this.rimLight = rim;
  }

  // ------------------------------------------------------------ damage API
  damagePillar(pillar, dmg, dir = null) {
    if (!pillar.intact) return null;
    pillar.hp -= dmg;
    pillar.flashT = 0.18;
    if (pillar.hp <= 0) {
      this.shatterPillar(pillar, dir);
      return 'shattered';
    }
    pillar.crackShell.visible = true;
    pillar.crackMat.opacity = 1.0;
    pillar.glowMat.opacity = 0.55;
    this.effects.sparks(new THREE.Vector3(pillar.x, 1.6 + rand(0, 1.5), pillar.z), { count: 10, color: 0xffc062, speed: 5, life: 0.4 });
    this.effects.dust(new THREE.Vector3(pillar.x, 0.6, pillar.z), { count: 4, spread: 0.5, size: 0.9, life: 0.6, alpha: 0.3 });
    this.audio.shatter(false);
    this.emit('pillar_cracked', { pillar });
    return 'cracked';
  }

  shatterPillar(pillar, dir = null) {
    pillar.intact = false;
    pillar.group.visible = false;
    pillar.crackShell.visible = false;
    pillar.stub.visible = true;
    const cx = pillar.x, cz = pillar.z;
    const d = dir ? { x: dir.x, z: dir.z } : { x: 0, z: 0 };
    // 16 stone chunks
    for (let i = 0; i < 16; i++) {
      const a = rand(0, TAU), rr = rand(0.1, 0.5);
      const y = rand(0.9, 5.4);
      const sp = rand(1.5, 5.5);
      this.stoneDebris.spawn({
        x: cx + Math.cos(a) * rr, y, z: cz + Math.sin(a) * rr,
        vx: Math.cos(a) * sp + d.x * rand(2, 6.5),
        vy: rand(2.5, 8.5),
        vz: Math.sin(a) * sp + d.z * rand(2, 6.5),
        sx: rand(0.22, 0.62), sy: rand(0.16, 0.46), sz: rand(0.2, 0.56),
        angVel: rand(4, 11),
      });
    }
    // kintsugi gold shards
    for (let i = 0; i < 4; i++) {
      const a = rand(0, TAU), sp = rand(3, 7);
      this.goldDebris.spawn({
        x: cx + Math.cos(a) * 0.3, y: rand(1.5, 4.5), z: cz + Math.sin(a) * 0.3,
        vx: Math.cos(a) * sp + d.x * 4, vy: rand(3, 8), vz: Math.sin(a) * sp + d.z * 4,
        sx: rand(0.14, 0.26), sy: rand(0.12, 0.22), sz: rand(0.12, 0.22), angVel: rand(6, 14),
      });
    }
    // stone dust + gold flash
    this.effects.dust(new THREE.Vector3(cx, 1.2, cz), { count: 12, spread: 0.9, up: 1.5, size: 2.3, life: 1.15, alpha: 0.5, dir: dir ? { x: dir.x * 0.8, z: dir.z * 0.8 } : null, speed: 3.2 });
    this.effects.dust(new THREE.Vector3(cx, 3.2, cz), { count: 7, spread: 0.7, up: 1.0, size: 2.0, life: 1.0, alpha: 0.42 });
    this.effects.glow(new THREE.Vector3(cx, 2.6, cz), { size: 2.9, life: 0.2, color: 0xffc470, o0: 0.45 });
    this.effects.sparks(new THREE.Vector3(cx, 2.4, cz), { count: 24, color: 0xffc062, speed: 9, life: 0.55, size: 0.24, up: 3.2 });
    this.audio.shatter(true);
    this.emit('pillar_shattered', { pillar, dir });
  }

  breakCrate(obj, dir = null) {
    if (!obj.alive) return null;
    obj.alive = false;
    obj.mesh.visible = false;
    const woodN = obj.type === 'barrel' ? 11 : 12;
    const d = dir ? { x: dir.x, z: dir.z } : { x: 0, z: 0 };
    for (let i = 0; i < woodN; i++) {
      const a = rand(0, TAU), sp = rand(1.5, 4.2);
      this.woodDebris.spawn({
        x: obj.x + rand(-0.3, 0.3), y: rand(0.3, 0.95), z: obj.z + rand(-0.3, 0.3),
        vx: Math.cos(a) * sp + d.x * rand(1.5, 4.5), vy: rand(2.0, 5.5), vz: Math.sin(a) * sp + d.z * rand(1.5, 4.5),
        sx: obj.type === 'barrel' ? rand(0.42, 0.78) : rand(0.35, 0.72),
        sy: rand(0.06, 0.12), sz: rand(0.07, 0.14), angVel: rand(5, 12),
      });
    }
    // iron bits (reuse stone pool, small dark chunks — appears iron-grey)
    for (let i = 0; i < 2; i++) {
      const a = rand(0, TAU);
      this.stoneDebris.spawn({
        x: obj.x, y: rand(0.4, 0.9), z: obj.z, vx: Math.cos(a) * 3 + d.x * 2, vy: rand(2, 4.5), vz: Math.sin(a) * 3 + d.z * 2,
        sx: 0.14, sy: 0.05, sz: 0.2, angVel: 9,
      });
    }
    this.effects.dust(new THREE.Vector3(obj.x, 0.5, obj.z), { count: 6, spread: 0.45, up: 0.8, size: 1.1, life: 0.7, alpha: 0.34, color: 0x9a8a74 });
    this.effects.sparks(new THREE.Vector3(obj.x, 0.7, obj.z), { count: 8, color: 0xffcf8a, speed: 4.5, life: 0.3, size: 0.14 });
    this.audio.woodBreak();
    this.emit('crate_shattered', { crate: obj, dir });
    return 'shattered';
  }

  toppleBrazier(brazier, dir) {
    if (brazier.state !== 'upright') return null;
    const l = Math.hypot(dir.x, dir.z) || 1;
    brazier.dir.set(dir.x / l, 0, dir.z / l);
    brazier.state = 'toppling'; brazier.t = 0;
    for (const f of brazier.flames) { f.slot.sprite.visible = false; }
    this.audio.fireIgnite();
    this.emit('brazier_toppling', { brazier });
    return 'toppling';
  }

  _finishBrazierTopple(b) {
    b.state = 'toppled';
    const fx = b.x0 + b.dir.x * 1.55, fz = b.z0 + b.dir.z * 1.55;
    const zone = this.addFireZone(fx, fz, 2.7, 14);
    b.zone = zone;
    this.addScorch(fx, fz, 5.4);
    this.effects.dust(new THREE.Vector3(fx, 0.3, fz), { count: 8, spread: 0.7, up: 1.0, size: 1.7, life: 0.9, alpha: 0.35, color: 0x6e665a });
    this.effects.embers(new THREE.Vector3(fx, 0.5, fz), { count: 22, spread: 1.2, up: 2.4, size: 0.2, life: 1.1 });
    this.effects.glow(new THREE.Vector3(fx, 1.2, fz), { size: 5.0, life: 0.35, color: 0xff8a3a, o0: 0.8 });
    this.audio.fireIgnite();
    this.emit('fire_ignited', { brazier: b, zone });
  }

  // ------------------------------------------------------------ queries
  intactPillarCount() { return this.pillars.filter((p) => p.intact).length; }
  brokenPillarCount() { return this.pillars.filter((p) => !p.intact).length; }
  intactCrateCount() { return this.crates.filter((c) => c.alive).length; }
  uprightBrazierCount() { return this.braziers.filter((b) => b.state === 'upright').length; }
  activeFireCount() { return this.fireZones.filter((z) => z.active && z.dur > 0).length; }
  debrisCount() { return this.stoneDebris.activeCount + this.woodDebris.activeCount + this.goldDebris.activeCount; }

  fireAt(x, z, pad = 0) {
    for (const zone of this.fireZones) {
      if (!zone.active || zone.dur <= 0) continue;
      if (Math.hypot(x - zone.x, z - zone.z) <= zone.r + pad) return zone;
    }
    return null;
  }

  /** Low cover objects the player can vault over. */
  lowObstacles() {
    const list = [];
    for (const p of this.pillars) if (!p.intact) list.push({ kind: 'stub', x: p.x, z: p.z, r: p.vaultR, h: p.vaultH, ref: p });
    for (const c of this.crates) if (c.alive) list.push({ kind: c.type, x: c.x, z: c.z, r: c.vaultR, h: c.vaultH, ref: c });
    return list;
  }

  // ------------------------------------------------------------ reset
  reset() {
    for (const p of this.pillars) {
      p.intact = true; p.hp = p.maxHp;
      p.group.visible = true; p.crackShell.visible = false; p.crackMat.opacity = 0; p.glowMat.opacity = 0; p.flashT = 0;
      p.stub.visible = false;
    }
    for (const b of this.braziers) {
      b.state = 'upright'; b.t = 0; b.zone = null;
      b.base.quaternion.identity();
      b.base.position.set(b.x0, 0, b.z0);
      for (const f of b.flames) { f.slot.sprite.visible = true; f.slot.owner = 'brazier'; }
    }
    for (const c of this.crates) { c.alive = true; c.mesh.visible = true; }
    for (const z of this.fireZones) {
      z.active = false; z.dur = 0;
      if (z.slot) { z.slot.busy = false; z.slot.mesh.visible = false; z.slot.mat.opacity = 0; }
      for (const s of z.sprites) { s.busy = false; s.sprite.visible = false; }
    }
    this.fireZones = [];
    for (const s of this.scorches) { s.active = false; s.target = 0; s.cur = 0; s.mat.opacity = 0; s.mesh.visible = false; }
    this.scorchCursor = 0;
    for (const s of this.fireSprites) {
      if (s.owner === 'zone') { s.busy = false; s.sprite.visible = false; }
    }
    this.stoneDebris.reset(); this.woodDebris.reset(); this.goldDebris.reset();
    this.events = [];
  }

  // ------------------------------------------------------------ frame update
  update(dt) {
    this.time += dt;
    const t = this.time;

    // ---- pillars (crack pulse)
    for (const p of this.pillars) {
      if (p.intact && p.hp === 1) {
        p.crackMat.opacity = 0.82 + 0.18 * Math.sin(t * 5 + p.index);
        p.glowMat.opacity = 0.42 + 0.14 * Math.sin(t * 4 + p.index * 1.7);
      }
    }

    // ---- debris physics
    this.stoneDebris.update(dt);
    this.woodDebris.update(dt);
    this.goldDebris.update(dt);

    // ---- braziers
    let fireFocus = null, fireCount = 0;
    for (const b of this.braziers) {
      if (b.state === 'upright') {
        for (const f of b.flames) {
          const sp = f.slot.sprite;
          const fl = 0.8 + 0.2 * Math.sin(t * 11 + f.ph) + 0.08 * Math.sin(t * 23.3 + f.ph * 2);
          const s = f.size * fl;
          sp.position.set(b.x0 + f.off + Math.sin(t * 3.1 + f.ph) * 0.05, 1.42 + f.size * 0.34, b.z0 + Math.cos(t * 2.7 + f.ph) * 0.05);
          sp.scale.set(s, s * 1.35, 1);
          sp.material.opacity = 0.88 * fl;
          sp.material.rotation = Math.sin(t * 2.3 + f.ph) * 0.16;
        }
        b.glowMat.opacity = 0.32 + 0.08 * Math.sin(t * 9 + b.index * 2);
      } else if (b.state === 'toppling') {
        b.t += dt;
        const k = clamp(b.t / b.dur, 0, 1);
        const angle = easeInQuad(k) * (Math.PI / 2 - 0.1);
        b.base.quaternion.setFromAxisAngle(new THREE.Vector3(b.dir.z, 0, -b.dir.x), angle);
        b.base.position.set(b.x0 + b.dir.x * Math.sin(angle) * 0.35, 0, b.z0 + b.dir.z * Math.sin(angle) * 0.35);
        b.glowMat.opacity = 0.4 * (1 - k * 0.5);
        if (k >= 1) this._finishBrazierTopple(b);
      }
    }

    // ---- fire zones
    for (const zone of this.fireZones) {
      if (!zone.active) continue;
      zone.t += dt;
      zone.dur -= dt;
      const k = clamp(zone.t / 0.35, 0, 1);
      if (zone.slot) zone.slot.mat.opacity = 0.42 * k * (0.86 + 0.14 * Math.sin(t * 8.3 + zone.x));
      // flames around the zone
      const n = zone.sprites.length;
      for (let i = 0; i < n; i++) {
        const s = zone.sprites[i].sprite;
        const a = i * 2.399 + zone.x * 0.7;
        const rr = Math.sqrt((i + 0.5) / n) * zone.r * 0.82;
        const ph = t * (3.6 + (i % 5) * 0.5) + i * 1.7;
        const bob = 0.5 + 0.5 * Math.sin(ph);
        const scale = (1.15 + (i % 4) * 0.22) * (0.82 + 0.3 * bob) * k;
        s.position.set(zone.x + Math.cos(a) * rr, 0.5 + bob * 0.42, zone.z + Math.sin(a) * rr);
        s.scale.set(scale, scale * 1.4, 1);
        s.material.opacity = (0.78 - 0.25 * (rr / zone.r)) * k * (0.8 + 0.2 * Math.sin(ph * 1.7));
        s.material.rotation = Math.sin(ph * 0.7 + i) * 0.2;
      }
      zone.emberAcc += dt;
      if (zone.emberAcc > 0.09) {
        zone.emberAcc = 0;
        this.effects.embers(new THREE.Vector3(zone.x, 0.4, zone.z), { count: 1, spread: zone.r * 0.8, up: 1.9, size: 0.16, life: 1.0 });
      }
      if (zone.dur <= 0) {
        zone.active = false;
        if (zone.slot) { zone.slot.busy = false; zone.slot.mesh.visible = false; zone.slot.mat.opacity = 0; }
        for (const s of zone.sprites) { s.busy = false; s.sprite.visible = false; }
        this.effects.dust(new THREE.Vector3(zone.x, 0.25, zone.z), { count: 5, spread: zone.r * 0.5, up: 0.5, size: 1.1, life: 0.8, alpha: 0.22, color: 0x55504a });
        this.emit('fire_expired', { zone });
      } else {
        fireCount++;
        fireFocus = zone;
      }
    }
    // prune dead zones list occasionally
    if (this.fireZones.length > 8) this.fireZones = this.fireZones.filter((z) => z.active);

    // ---- scorch fade-in
    for (const s of this.scorches) {
      if (!s.active || s.cur >= s.target) continue;
      s.cur = Math.min(s.target, s.cur + dt * 1.8);
      s.mat.opacity = s.cur;
    }

    // ---- fire light follows the freshest fire zone, else the heart of the brazier square
    let tx = 0, tz = 0, ty = 2.2;
    if (fireFocus) { tx = fireFocus.x; tz = fireFocus.z; ty = 1.8; }
    const flick = 0.86 + 0.1 * Math.sin(t * 13.7) + 0.06 * Math.sin(t * 29.1);
    const baseI = fireFocus ? 22 : 8;
    this.fireLightIntensity = lerp(this.fireLightIntensity, baseI, 1 - Math.exp(-3 * dt));
    this.fireLight.position.set(lerp(this.fireLight.position.x, tx, 1 - Math.exp(-2.5 * dt)), ty, lerp(this.fireLight.position.z, tz, 1 - Math.exp(-2.5 * dt)));
    this.fireLight.intensity = this.fireLightIntensity * flick * (0.94 + 0.06 * Math.sin(t * 3 + fireCount));

    // ---- motes drift
    if (this.motes) {
      this.motes.rotation.y = t * 0.018;
      this.motes.position.y = Math.sin(t * 0.35) * 0.15;
    }
    // seal glow breathing
    if (this.seal) this.seal.material.opacity = 0.56 + 0.07 * Math.sin(t * 1.3);
  }
}
