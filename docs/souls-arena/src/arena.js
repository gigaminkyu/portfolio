// The arena: wet moonlit flagstones, gothic masonry with lancet windows and god-rays,
// 6 destructible fluted kintsugi pillars, 4 iron chain braziers, breakable crates & barrels,
// instanced debris physics, fire zones, scorch decals, ember/ash ambience, lights.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, lerp, damp, rand, TAU, easeInQuad, easeOutCubic } from './util.js';
import { sightHitsCylinder, sightHitsBox, CAM_FADE_OPACITY, PILLAR_OCC_RADIUS, PILLAR_OCC_HEIGHT, GHOST_EMISSIVE, FireChimneyField } from '../packages/pillar-occlusion-xray.js';

const ARENA_RADIUS = 17.0;
const OATH_NAMES = ['HOLD', 'WAIT', 'COUNT', 'BURN', 'KNEEL', 'REMAIN'];
const CHIMNEY_CYCLE = 9.0, CHIMNEY_WARN = 1.0, CHIMNEY_ERUPT = 0.6, CHIMNEY_R = 1.4;

// v4.2 — warm translucent sheen for an erupting fire chimney: an additive fresnel shell whose edges glow like heat
// bleeding through the flame (subsurface feel). No new pass; only visible during the 0.6 s eruption.
const CHIMNEY_AURA_VERT = `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const CHIMNEY_AURA_FRAG = `
uniform float uK;
uniform vec3 uColor;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);
  float grad = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
  float a = (0.14 + 0.86 * fres) * grad * uK * 0.72;
  gl_FragColor = vec4(uColor * (0.55 + 0.45 * fres) * uK, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------ fluted gothic column shaft
function makeFlutedGeometry(rTop, rBot, h, flutes = 12, segments = 48, depth = 0.085) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, h, segments, 1, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rr = Math.hypot(x, z);
    if (rr < 1e-4) continue;
    const th = Math.atan2(z, x);
    const f = 1 - depth * (0.5 + 0.5 * Math.cos(th * flutes));   // concave groove per flute
    pos.setX(i, x * f); pos.setZ(i, z * f);
  }
  geo.computeVertexNormals();
  return geo;
}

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
        scale: new THREE.Vector3(1, 1, 1), age: 0, restY: 0.1, owner: null, settledCb: false,
      });
      this.mesh.setMatrixAt(i, zero);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
  }

  spawn({ x, y, z, vx, vy, vz, sx, sy, sz, angVel = 6, rest = this.restitution, owner = null }) {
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
    it.owner = owner; it.settledCb = false;
    this._write(slot);
    this.mesh.instanceMatrix.needsUpdate = true;
    return it;
  }

  _write(i) {
    const it = this.items[i];
    this._m.compose(it.pos, it.quat, it.scale);
    this.mesh.setMatrixAt(i, this._m);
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
          // v3 CARD 05: settling is an event — the rubble cluster test runs only here
          if (!it.settledCb) { it.settledCb = true; if (this.onSettle) this.onSettle(it); }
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
    // v2.1 camera occlusion: tall boxes (wall segments / buttresses) that can fade, + last query result
    this.boxOccluders = [];
    this.lastOcclusion = { pillars: [], walls: 0, boss: false, occluded: false };
    this.phase = 1;
    this.phaseK = 0;
    this.quality = 'mid';
    this.basinActive = false;
    this.wallTorches = [];
    this.glbProps = {};
    this.pbrApplied = false;
    this.group = new THREE.Group();
    scene.add(this.group);
    // v3 CARD 05 rubble mounds + CARD 02 fire chimneys
    this.rubble = [];
    this.chimneys = [];
    this.chimneyField = new FireChimneyField({ cycle: CHIMNEY_CYCLE, warn: CHIMNEY_WARN, erupt: CHIMNEY_ERUPT, radius: CHIMNEY_R });
    this._settleCount = {};
    this._rubbleOwners = {};
    this._basin = null;
    this.floorCap = null;
    // v4.2 planar reflection + chimney aura (attached from main.js / created per broken pillar)
    this.reflection = null;
    this._lastChimneyErupt = null;
    this._chimneyAuraGeo = new THREE.CylinderGeometry(1.05, 1.45, 5.6, 20, 1, true);
    // cached colours (v3 P1-0: no per-frame Color allocations)
    this._colHemiP2 = new THREE.Color(0xc98a6a);
    this._colWinP2 = new THREE.Color(0xff5a28);
    this._colRayP2 = new THREE.Color(0xff9a70);
    this._colWinCool = new THREE.Color(0x38508c);
    this._colRayCool = new THREE.Color(0x9db9ee);

    // v3.1 PBR skins (MeshStandardMaterial + PMREM environment): stone carries the procedural masonry normal
    // map, gold/iron carry hammered-metal normal + roughness maps and mirror the hall's light box.
    const T = tex;
    const sm = (ns) => (T.stoneN ? { normalMap: T.stoneN, normalScale: new THREE.Vector2(ns, ns), roughnessMap: T.stoneR } : {});
    const mm = (ns) => (T.metalN ? { normalMap: T.metalN, normalScale: new THREE.Vector2(ns, ns), roughnessMap: T.metalR } : {});
    this._sm = sm; this._mm = mm;
    this._mats = {
      stone: new THREE.MeshStandardMaterial({ color: 0x56617c, roughness: 0.78, metalness: 0.08, envMapIntensity: 0.34, ...sm(0.85) }),
      stoneDark: new THREE.MeshStandardMaterial({ color: 0x384055, roughness: 0.88, metalness: 0.06, envMapIntensity: 0.28, ...sm(0.9) }),
      stoneDarker: new THREE.MeshStandardMaterial({ color: 0x252a37, roughness: 0.94, metalness: 0.05, envMapIntensity: 0.22, ...sm(0.9) }),
      stoneLight: new THREE.MeshStandardMaterial({ color: 0x7f8ca8, roughness: 0.6, metalness: 0.1, envMapIntensity: 0.48, ...sm(0.7) }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd2a44e, roughness: 0.2, metalness: 1.0, emissive: 0x4a3408, envMapIntensity: 1.3, ...mm(0.35) }),
      iron: new THREE.MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.46, metalness: 0.9, envMapIntensity: 0.85, ...this._mm(0.5) }),
      ironLight: new THREE.MeshStandardMaterial({ color: 0x58627a, roughness: 0.32, metalness: 0.94, envMapIntensity: 1.05, ...mm(0.45) }),
      coal: new THREE.MeshBasicMaterial({ color: 0xff6a22 }),
      coalHot: new THREE.MeshBasicMaterial({ color: 0xffb44a }),
      wood: new THREE.MeshStandardMaterial({ map: tex.wood, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.35 }),
      barrel: new THREE.MeshStandardMaterial({ map: tex.barrel, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.35 }),
    };

    this._buildStatic();
    this._buildPillars();
    this._buildBraziers();
    this._buildCrates();
    this._buildDebris();
    this._buildFire();
    this._buildLights();
    this._buildBasin();
    this.stoneDebris.onSettle = (it) => this._onDebrisSettled(it);
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drainEvents() { const e = this.events; this.events = []; return e; }

  // ------------------------------------------------------------ static scenery
  _buildStatic() {
    const g = this.group;
    // main floor — wet relief stone: Standard PBR with albedo-derived normal / roughness / AO (v3.1)
    // v3 CARD 02: built as a ring with a separate centre cap so the 4.6 m basin can fall away at 50%
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.tex.floor, color: 0xbfc6d6, roughness: 1.0, metalness: 0.04, envMapIntensity: 0.55,
      ...(this.tex.floorN ? { normalMap: this.tex.floorN, roughnessMap: this.tex.floorR, aoMap: this.tex.floorAO, aoMapIntensity: 0.9 } : {}),
    });
    if (floorMat.normalMap) floorMat.normalScale = new THREE.Vector2(1.25, 1.25);
    this._floorMat = floorMat;   // v3: optional art slot (assets/art/stone-relief-albedo) swapped in from main.js when present
    const floor = new THREE.Mesh(new THREE.RingGeometry(6.2, 18.8, 72), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    if (!floor.geometry.attributes.uv1 && floor.geometry.attributes.uv) floor.geometry.setAttribute('uv1', floor.geometry.attributes.uv);
    g.add(floor);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(6.2, 72), floorMat);
    cap.rotation.x = -Math.PI / 2; cap.position.y = 0.004; cap.receiveShadow = true;
    if (!cap.geometry.attributes.uv1 && cap.geometry.attributes.uv) cap.geometry.setAttribute('uv1', cap.geometry.attributes.uv);
    g.add(cap);
    this.floorCap = cap;
    // outer curb ring
    const curb = new THREE.Mesh(new THREE.RingGeometry(17.2, 18.9, 72), this._mats.stoneDarker);
    curb.rotation.x = -Math.PI / 2; curb.position.y = 0.012;
    g.add(curb);
    // glowing centre seal (rotates) + counter-rotating inner rune ring — v4.3: restrained to a faint gold etching on the
    // wet flagstones so the gold lines no longer compete with the Warden and the knight's silhouettes
    const seal = new THREE.Mesh(
      new THREE.PlaneGeometry(17.4, 17.4),
      new THREE.MeshBasicMaterial({ map: this.tex.seal, transparent: true, opacity: 0.30, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xa6946e })
    );
    seal.rotation.x = -Math.PI / 2; seal.position.y = 0.022; seal.renderOrder = 0;
    g.add(seal);
    this.seal = seal;
    const sealInner = new THREE.Mesh(
      new THREE.PlaneGeometry(17.4, 17.4),
      new THREE.MeshBasicMaterial({ map: this.tex.seal, transparent: true, opacity: 0.15, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xe0b878 })
    );
    sealInner.rotation.x = -Math.PI / 2; sealInner.position.y = 0.027; sealInner.scale.set(0.55, 0.55, 1); sealInner.renderOrder = 0;
    g.add(sealInner);
    this.sealInner = sealInner;

    // walls: broken ring of gothic masonry segments (some gaps show the moon)
    const wallTex = this.tex.wall;
    wallTex.repeat.set(1, 1);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92, metalness: 0.02, envMapIntensity: 0.2, ...(this.tex.stoneN ? { normalMap: this.tex.stoneN, normalScale: new THREE.Vector2(0.8, 0.8) } : {}) });
    this._wallMat = wallMat;   // v4: Poly Haven dark_brick_wall PBR maps swap in here
    const gaps = new Set([3, 10, 16]);
    const SEG = 20;
    this.wallSegments = [];
    this.windowGlows = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU;
      const r = 19.0;
      const h = [6.6, 5.4, 4.4, 6.2, 6.9][i % 5];
      if (!gaps.has(i)) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(5.4, h, 1.2), i % 3 === 2 ? this._mats.stoneDark : wallMat);
        seg.position.set(Math.sin(a) * r, h / 2 - 0.1, Math.cos(a) * r);
        seg.rotation.y = a;
        g.add(seg);
        this.wallSegments.push(seg);
        // v2.1: wall segments sit beyond the camera clamp (r ≤ 18) but stay registered as occluders
        this.boxOccluders.push({ kind: 'wall', mesh: seg, baseMat: seg.material, fadeMat: null, hx: 2.7, hz: 0.6, h, yaw: a, cx: seg.position.x, cz: seg.position.z, fadeOp: 1, occluded: false });
        // tall lancet window glow (cool moonlight leaking through)
        if (i % 3 === 0 && !gaps.has(i)) {
          const wmat = new THREE.MeshBasicMaterial({ color: 0x7f9fd8, transparent: true, opacity: 0.24, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
          const win = new THREE.Mesh(new THREE.PlaneGeometry(1.05, h * 0.52), wmat);
          win.position.set(Math.sin(a) * (r - 0.64), h * 0.56, Math.cos(a) * (r - 0.64));
          win.rotation.y = a + Math.PI; g.add(win);
          const arch = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.9, 4), wmat);
          arch.position.set(Math.sin(a) * (r - 0.65), h * 0.56 + h * 0.26 + 0.3, Math.cos(a) * (r - 0.65));
          arch.rotation.y = a + Math.PI / 4; arch.scale.set(1, 1, 0.06); g.add(arch);
          this.windowGlows.push({ mat: wmat, base: 0.24, mesh: win, arch });
        }
      }
      // buttress between segments + gothic spire cap
      const a2 = ((i + 0.5) / SEG) * TAU;
      const bh = gaps.has(i) || gaps.has((i + 1) % SEG) ? 3.6 : 6.8;
      const but = new THREE.Mesh(new THREE.BoxGeometry(1.25, bh, 1.5), this._mats.stoneDark);
      but.position.set(Math.sin(a2) * 18.55, bh / 2, Math.cos(a2) * 18.55);
      but.rotation.y = a2;
      g.add(but);
      this.boxOccluders.push({ kind: 'buttress', mesh: but, baseMat: but.material, fadeMat: null, hx: 0.625, hz: 0.75, h: bh, yaw: a2, cx: but.position.x, cz: but.position.z, fadeOp: 1, occluded: false });
      if (bh > 5) {
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.86, 2.2, 4), this._mats.stone);
        spire.position.set(Math.sin(a2) * 18.55, bh + 1.05, Math.cos(a2) * 18.55);
        spire.rotation.y = a2 + Math.PI / 4; g.add(spire);
        const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this._mats.gold);
        finial.position.set(Math.sin(a2) * 18.55, bh + 2.3, Math.cos(a2) * 18.55); g.add(finial);
      }
    }
    // v3 P2-2: the north wall gap is a broken door arch — the door "they" left through
    {
      const archMat = this._mats.stoneDark;
      const az = -18.3;
      const jambL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 5.4, 1.4), archMat);
      jambL.position.set(-2.15, 2.7, az); g.add(jambL);
      const jambR = new THREE.Mesh(new THREE.BoxGeometry(1.1, 5.4, 1.4), archMat);
      jambR.position.set(2.15, 2.7, az); g.add(jambR);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.5, 8, 18, Math.PI), this._mats.stone);
      arch.position.set(0, 5.4, az); g.add(arch);
      const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 1.2), this._mats.gold);
      keystone.position.set(0, 7.7, az); g.add(keystone);
      // jagged broken edge on the left jamb (half the arch is gone)
      for (let k = 0; k < 4; k++) {
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34 + k * 0.05, 0), archMat);
        chunk.position.set(-2.05 + k * 0.2, 5.5 + k * 0.32, az);
        chunk.rotation.set(k, k * 1.4, k * 0.7); g.add(chunk);
      }
      this.doorArch = { z: az, x: 0 };
    }

    // fallen stones around the perimeter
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

    // phase-2 outer ember lights (hidden until EMBER UNBOUND)
    this.outerEmbers = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + 0.2;
      const r = 17.6 + (i % 2) * 0.6;
      const mat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xff4a20, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(mat);
      sp.position.set(Math.sin(a) * r, 2.2 + (i % 3) * 1.5, Math.cos(a) * r);
      sp.scale.set(4.4, 4.4, 1); sp.visible = false;
      this.scene.add(sp);
      this.outerEmbers.push({ sprite: sp, mat, ph: i * 1.7 });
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
    const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ map: this.tex.glow, color: 0xd8cdb0, size: 0.17, sizeAttenuation: true, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(motes);
    this.motes = motes;

    // floating embers + ash (v2 ambience): rising warm sparks + cold drifting ash flakes
    this._buildAmbientParticles();

    // god-ray light shafts slanting through the broken roof (v2) + v3.1 high-tier extra cross shafts
    this.godRays = [];
    const rayDefs = [
      [-6.5, -3.5, 4.6, 16, 0.2], [5.8, -5.2, 3.8, 15, 0.17], [1.2, 4.5, 4.2, 16, 0.14],
      [-8.4, 4.2, 3.2, 14, 0.12], [8.8, 2.8, 3.4, 15, 0.16], [0.6, -8.0, 5.0, 17, 0.19],
      [-2.6, -6.2, 3.0, 17, 0.16], [4.4, 1.2, 2.6, 16, 0.13], [-4.2, -0.6, 2.8, 15, 0.12],
    ];
    for (let i = 0; i < rayDefs.length; i++) {
      const [x, z, w, h, op] = rayDefs[i];
      const mat = new THREE.MeshBasicMaterial({
        map: this.tex.godray, color: 0x9db9ee, transparent: true, opacity: op * 0.66,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, h * 0.5 - 0.5, z);
      m.rotation.order = 'YXZ';
      m.rotation.y = Math.atan2(x, 14) * 0.85;      // face the camera side (player spawn), fanning out
      m.rotation.x = 0.3;                           // lean the shaft
      m.rotation.z = (i % 2 ? 1 : -1) * 0.16;
      m.renderOrder = 2;
      if (i >= 6) m.userData.extraRay = true;       // v3.1 cross shafts (skipped on LOW)
      this.scene.add(m);
      this.godRays.push({ mesh: m, mat, base: op * 0.66, ph: i * 1.3, w, sway: 0.7 + (i % 3) * 0.25 });
    }
  }

  _buildAmbientParticles() {
    const mk = (count, color, size, opacity, rise, spreadY) => {
      const geo = new THREE.BufferGeometry();
      const arr = new Float32Array(count * 3);
      const data = [];
      for (let i = 0; i < count; i++) {
        const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 15.2;
        const o = { x: Math.cos(a) * r, y: rand(0.2, spreadY), z: Math.sin(a) * r, vy: rand(0.35, 0.95) * rise, vx: rand(-0.25, 0.25), vz: rand(-0.25, 0.25), ph: rand(0, TAU), sp: rand(0.8, 2.2) };
        data.push(o);
        arr[i * 3] = o.x; arr[i * 3 + 1] = o.y; arr[i * 3 + 2] = o.z;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.PointsMaterial({ map: this.tex.glow, color, size, sizeAttenuation: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      this.scene.add(pts);
      return { pts, data, arr, count, maxY: spreadY, rise };
    };
    this.emberPts = mk(44, 0xff9a48, 0.13, 0.62, 1, 7.5);
    this.ashPts = mk(56, 0x8f96a8, 0.12, 0.45, 0.35, 8.5);
    // v3.1 ash fall: a second, larger cold-ash volume drifting DOWN through the god rays
    this.ashFall = mk(64, 0xbfc4d4, 0.16, 0.42, -0.5, 9.5);
    for (const o of this.ashFall.data) { o.vy = -Math.abs(o.vy) * 0.6; }
  }

  // ------------------------------------------------------------ pillars (fluted gothic columns)
  _buildPillars() {
    const R = 9.0;
    // shared geometries (fluted shafts keep the silhouette sharp)
    const shaftGeo = makeFlutedGeometry(0.54, 0.7, 4.42, 12, 48, 0.095);
    const crackGeo = makeFlutedGeometry(0.57, 0.74, 4.4, 12, 48, 0.095);
    const bellGeo = new THREE.CylinderGeometry(0.96, 0.56, 0.52, 8);
    const abacusGeo = new THREE.CylinderGeometry(1.0, 0.94, 0.16, 8);
    const plinth1Geo = new THREE.CylinderGeometry(1.16, 1.24, 0.3, 8);
    const plinth2Geo = new THREE.CylinderGeometry(0.92, 1.0, 0.24, 8);
    const shardGeo = new THREE.ConeGeometry(0.2, 0.62, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i * 60 + 30) * Math.PI / 180;
      const x = Math.sin(a) * R, z = Math.cos(a) * R;
      const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = a + i * 0.4; this.group.add(group);
      // v2.1: per-pillar material copies so one occluding column can fade without touching the other five
      const pm = {
        stone: this._mats.stone.clone(),
        stoneDark: this._mats.stoneDark.clone(),
        stoneLight: this._mats.stoneLight.clone(),
        gold: this._mats.gold.clone(),
      };
      // stepped octagonal plinth + gold molding
      group.add(this._mesh(plinth1Geo, pm.stoneDark, 0, 0.15, 0));
      group.add(this._mesh(plinth2Geo, pm.stone, 0, 0.42, 0));
      const mold = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.07, 6, 24), pm.gold);
      mold.rotation.x = Math.PI / 2; mold.position.y = 0.6; group.add(mold);
      // 4 leaf bosses on the plinth corners
      for (let k = 0; k < 4; k++) {
        const ka = k * Math.PI / 2 + Math.PI / 4;
        const leaf = new THREE.Mesh(shardGeo, pm.stoneLight);
        leaf.position.set(Math.cos(ka) * 0.88, 0.42, Math.sin(ka) * 0.88);
        leaf.rotation.set(Math.sin(ka) * 1.1, 0, -Math.cos(ka) * 1.1); leaf.scale.set(0.8, 0.7, 1.5); group.add(leaf);
      }
      // fluted shaft — PBR: albedo-derived normal / roughness / AO so the carving catches raking light
      const shaftMat = new THREE.MeshStandardMaterial({
        map: this.tex.pillar, color: 0xd6dae6, roughness: 1.0, metalness: 0.07, envMapIntensity: 0.38,
        ...(this.tex.pillarN ? { normalMap: this.tex.pillarN, roughnessMap: this.tex.pillarR, aoMap: this.tex.pillarAO, aoMapIntensity: 0.95 } : {}),
      });
      if (shaftMat.normalMap) shaftMat.normalScale = new THREE.Vector2(1.5, 1.5);
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      if (!shaftGeo.attributes.uv1 && shaftGeo.attributes.uv) shaftGeo.setAttribute('uv1', shaftGeo.attributes.uv);
      shaft.position.y = 0.72 + 2.21; group.add(shaft);
      shaft.castShadow = true; shaft.receiveShadow = true;
      // gold inlay bands
      for (const [by, br] of [[1.42, 0.705], [4.42, 0.6]]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(br, 0.05, 6, 26), pm.gold);
        band.rotation.x = Math.PI / 2; band.position.y = by; group.add(band);
      }
      // gothic capital: flared bell + octagonal abacus + gold ring + corner crockets + pinnacle
      group.add(this._mesh(bellGeo, pm.stone, 0, 5.16, 0));
      const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.055, 6, 24), pm.gold);
      capRing.rotation.x = Math.PI / 2; capRing.position.y = 5.42; group.add(capRing);
      group.add(this._mesh(abacusGeo, pm.stoneDark, 0, 5.5, 0));
      for (let k = 0; k < 4; k++) {
        const ka = k * Math.PI / 2 + Math.PI / 4;
        const crocket = new THREE.Mesh(shardGeo, pm.stoneLight);
        crocket.position.set(Math.cos(ka) * 0.92, 5.42, Math.sin(ka) * 0.92);
        crocket.rotation.set(Math.sin(ka) * 0.9, 0, -Math.cos(ka) * 0.9); group.add(crocket);
        // arch springer ribs rising inward
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.0, 0.34), pm.stone);
        rib.position.set(Math.cos(ka) * 0.62, 5.9, Math.sin(ka) * 0.62);
        rib.rotation.set(Math.sin(ka) * -0.5, 0, Math.cos(ka) * 0.5); group.add(rib);
      }
      const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.72, 4), pm.stoneLight);
      pinnacle.position.y = 5.98; pinnacle.rotation.y = Math.PI / 4; group.add(pinnacle);

      // kintsugi crack shell (shown once damaged)
      const crackMat = new THREE.MeshBasicMaterial({ map: this.tex.crack, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide });
      const crackShell = new THREE.Mesh(crackGeo, crackMat);
      crackShell.position.y = 0.72 + 2.2; crackShell.visible = false; crackShell.renderOrder = 2;
      group.add(crackShell);
      const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffb24a, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending });
      const glow = new THREE.Sprite(glowMat); glow.scale.set(2.8, 3.6, 1); glow.position.set(0, 2.8, 0); group.add(glow);

      // v4.1 affordance ①: gold seam shell (rune-jointed kintsugi seams) stays on an intact column as a restrained
      // amber whisper of "breakable" — and flares brighter the moment the stone cracks (hp 1).
      const seamMat = new THREE.MeshBasicMaterial({ map: this.tex.seam, color: 0xffb25a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide });
      const seamShell = new THREE.Mesh(crackGeo, seamMat);
      seamShell.position.y = 0.72 + 2.2; seamShell.renderOrder = 2;
      group.add(seamShell);

      // v4.1 affordance ①b: thin oath rune ring laid on the flagstones around the plinth (turns slowly, brighter when cracked)
      const ringGroup = new THREE.Group(); ringGroup.position.set(0, 0.038, 0); group.add(ringGroup);
      const ringMat = new THREE.MeshBasicMaterial({ map: this.tex.oathRing, color: 0xffb35c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.renderOrder = 1; ringGroup.add(ring);

      // broken stub (shown after shatter) — sawtooth jagged remnant you can vault over
      const stub = new THREE.Group(); stub.position.set(x, 0, z); stub.visible = false; this.group.add(stub);
      stub.add(this._mesh(plinth1Geo, this._mats.stoneDark, 0, 0.15, 0));
      stub.add(this._mesh(plinth2Geo, this._mats.stone, 0, 0.42, 0));
      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.74, 0.34, 10), this._mats.stone);
      stump.position.y = 0.72; stub.add(stump);
      // jagged crown of broken stone teeth
      const TOOTH = 9;
      for (let k = 0; k < TOOTH; k++) {
        const ka = (k / TOOTH) * TAU + rand(-0.1, 0.1);
        const rr = 0.3 + (k % 2) * 0.16;
        const th = 0.26 + rand(0, 0.34);
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.17 + rand(0, 0.06), th * 2, 4), k % 2 ? this._mats.stoneDark : this._mats.stone);
        tooth.position.set(Math.cos(ka) * rr, 0.86 + th * 0.6, Math.sin(ka) * rr);
        tooth.rotation.set(Math.sin(ka) * 0.38, rand(0, 2), -Math.cos(ka) * 0.38);
        stub.add(tooth);
      }
      const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), this._mats.stoneDark);
      core.position.y = 0.92; core.rotation.set(0.4, i, 0.2); stub.add(core);
      // faint gold crack veins left on the stump
      const vein = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 4, 16), this._mats.gold);
      vein.rotation.x = Math.PI / 2; vein.position.y = 0.9; stub.add(vein);

      // v3.1 PBR: the whole column (plinth, shaft, capital, gold trim) is a shadow caster on the HIGH tier
      group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.pillars.push({
        index: i, x, z, hp: 2, maxHp: 2, intact: true, oath: OATH_NAMES[i],
        group, crackShell, crackMat, glow, glowMat, stub,
        seamShell, seamMat, seamLevel: 0.20, ringGroup, ringMat, ring,
        crumbAcc: 0, crumbCount: 0,
        colliderR: 0.95, vaultR: 0.82, vaultH: 0.95, flashT: 0,
        // v2.1 camera occlusion: fade-able material set + fade state (1 = opaque, CAM_FADE_OPACITY = ghost)
        shaftMat, fadeMats: [shaftMat, pm.stone, pm.stoneDark, pm.stoneLight, pm.gold], fadeOp: 1, occluded: false,
      });
    }
  }

  _mesh(geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    return m;
  }

  _box(w, h, d, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  }

  // ------------------------------------------------------------ braziers (forged iron, chains, coals, twin-layer flame)
  _buildBraziers() {
    const spots = [[4.4, 4.4], [-4.4, 4.4], [4.4, -4.4], [-4.4, -4.4]];
    const iron = this._mats.iron, ironL = this._mats.ironLight;
    // shared flame sprite pool (braziers + fire zones)
    for (let i = 0; i < 112; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.tex.flame, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(mat); sp.visible = false; sp.renderOrder = 4; this.scene.add(sp);
      this.fireSprites.push({ sprite: sp, busy: false });
    }
    const coalGeo = new THREE.IcosahedronGeometry(0.1, 0);
    spots.forEach(([x, z], idx) => {
      const base = new THREE.Group(); base.position.set(x, 0, z); this.group.add(base);
      const inner = new THREE.Group(); base.add(inner);
      // tripod legs with clawed feet + cross braces
      for (let l = 0; l < 3; l++) {
        const a = l / 3 * TAU + 0.4;
        const leg = this._box(0.095, 1.0, 0.095, iron, Math.cos(a) * 0.3, 0.46, Math.sin(a) * 0.3);
        leg.rotation.set(Math.sin(a) * 0.34, 0, -Math.cos(a) * 0.34);
        inner.add(leg);
        const foot = this._box(0.19, 0.07, 0.19, ironL, Math.cos(a) * 0.46, 0.035, Math.sin(a) * 0.46);
        inner.add(foot);
        const mid = this._box(0.05, 0.05, 0.44, ironL, Math.cos(a) * 0.2, 0.5, Math.sin(a) * 0.2);
        mid.rotation.y = -a; inner.add(mid);
      }
      const brace = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 5, 14), ironL);
      brace.rotation.x = Math.PI / 2; brace.position.y = 0.62; inner.add(brace);
      const brace2 = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.03, 5, 16), iron);
      brace2.rotation.x = Math.PI / 2; brace2.position.y = 0.98; inner.add(brace2);
      // hanging chains (3 links per side)
      for (let l = 0; l < 3; l++) {
        const a = l / 3 * TAU + 1.5;
        for (let k = 0; k < 3; k++) {
          const link = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 4, 8), ironL);
          link.position.set(Math.cos(a) * 0.52, 1.02 - k * 0.085, Math.sin(a) * 0.52);
          link.rotation.y = a + (k % 2) * Math.PI / 2; inner.add(link);
        }
      }
      // bowl
      const bowlMat = new THREE.MeshStandardMaterial({ color: 0x262a33, side: THREE.DoubleSide, roughness: 0.42, metalness: 0.9, envMapIntensity: 0.9, emissive: 0xff7a2a, emissiveIntensity: 0, ...this._mm(0.5) });
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.3, 0.36, 12, 1, true), bowlMat);
      bowl.position.y = 1.0; inner.add(bowl);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 6, 20), ironL);
      rim.rotation.x = Math.PI / 2; rim.position.y = 1.18; inner.add(rim);
      for (let l = 0; l < 3; l++) {
        const a = l / 3 * TAU + 0.9;
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 4), ironL);
        f.position.set(Math.cos(a) * 0.52, 1.3, Math.sin(a) * 0.52); inner.add(f);
      }
      // glowing coal bed: hot plate + ember lumps
      const coal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.08, 12), this._mats.coal);
      coal.position.y = 1.13; inner.add(coal);
      for (let c = 0; c < 8; c++) {
        const a = c * 2.4, rr = 0.1 + (c % 4) * 0.085;
        const lump = new THREE.Mesh(coalGeo, c % 3 === 0 ? this._mats.coalHot : this._mats.coal);
        lump.position.set(Math.cos(a) * rr, 1.2 + (c % 2) * 0.035, Math.sin(a) * rr);
        lump.scale.setScalar(0.7 + (c % 3) * 0.25); lump.rotation.set(c, c * 1.7, c * 0.6); inner.add(lump);
      }
      // twin-layer flame sprites (outer tongues + inner hot core) — v4.3: compact tongues that stay inside the bowl rim
      const flames = [];
      const outerDefs = [[-0.11, 0.80, 0], [0.11, 0.70, 2.1], [0, 1.04, 4.2]];
      const innerDefs = [[0, 0.46, 1.1], [0.035, 0.36, 3.6]];
      for (const [off, size, ph] of outerDefs) {
        const slot = this.fireSprites.find((s) => !s.busy);
        if (slot) { slot.busy = true; slot.owner = 'brazier'; slot.sprite.visible = true; slot.sprite.material.color.setHex(0xffffff); flames.push({ slot, off, size, ph, inner: false }); }
      }
      for (const [off, size, ph] of innerDefs) {
        const slot = this.fireSprites.find((s) => !s.busy);
        if (slot) { slot.busy = true; slot.owner = 'brazier'; slot.sprite.visible = true; slot.sprite.material.color.setHex(0xffdca0); flames.push({ slot, off, size, ph, inner: true }); }
      }
      // glow
      const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xff8a3a, transparent: true, opacity: 0.24, depthWrite: false, blending: THREE.AdditiveBlending });
      const glow = new THREE.Sprite(glowMat); glow.position.set(0, 1.45, 0); glow.scale.set(1.9, 1.9, 1); inner.add(glow);

      // v4.1 affordance ②: when the player or the Warden steps close, the brazier wakes up — an amber bowl glow
      // plus a thin ground halo under the tripod ("this can be knocked over"), with a faint teetering sway.
      const hlMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffb050, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const hlGlow = new THREE.Sprite(hlMat); hlGlow.position.set(0, 1.22, 0); hlGlow.scale.set(2.2, 2.4, 1); inner.add(hlGlow);
      const hlRingMat = new THREE.MeshBasicMaterial({ map: this.tex.ring, color: 0xffa94a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const hlRing = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), hlRingMat);
      hlRing.rotation.x = -Math.PI / 2; hlRing.position.set(x, 0.046, z); hlRing.renderOrder = 2; this.group.add(hlRing);

      this.braziers.push({
        index: idx, x, z, x0: x, z0: z,
        base, inner, flames, glow, glowMat, bowlMat, hlGlow, hlMat, hlRing, hlRingMat,
        state: 'upright', t: 0, dur: 0.42,
        dir: new THREE.Vector3(0, 0, 1), zone: null,
        colliderR: 0.55, flashT: 0, emberAcc: idx * 0.03,
        // v4.1 affordance state: proximity highlight (0..1), teeter sway, directional ember spill counter
        hl: 0, hlTarget: 0, sway: 0, spillAcc: 0, spillCount: 0,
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
    this.stoneDebris = new DebrisPool(this.scene, boxGeo, new THREE.MeshStandardMaterial({ color: 0x56607a, roughness: 0.8, metalness: 0.05, envMapIntensity: 0.3, ...this._sm(0.7) }), 420, { gravity: 26, restitution: 0.32 });
    this.woodDebris = new DebrisPool(this.scene, boxGeo, new THREE.MeshStandardMaterial({ color: 0x5b3d25, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.3 }), 220, { gravity: 22, restitution: 0.28 });
    this.goldDebris = new DebrisPool(this.scene, new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffc970 }), 80, { gravity: 24, restitution: 0.42 });
  }

  // ------------------------------------------------------------ fire zones + scorch decals
  _buildFire() {
    // ground glow planes (pooled, one per active zone) + a visible outer boundary ring (C-03)
    this.fireZonePool = [];
    const ringGeo = new THREE.RingGeometry(0.965, 1.0, 56);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.glow, color: 0xff7a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      m.rotation.x = -Math.PI / 2; m.position.y = 0.05; m.visible = false; m.renderOrder = 1;
      this.scene.add(m);
      const rmat = new THREE.MeshBasicMaterial({ color: 0xffb066, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const rm = new THREE.Mesh(ringGeo, rmat);
      rm.rotation.x = -Math.PI / 2; rm.position.y = 0.06; rm.visible = false; rm.renderOrder = 3;
      this.scene.add(rm);
      this.fireZonePool.push({ mesh: m, mat, ring: rm, ringMat: rmat, busy: false });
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
    // CARD 05: fire spreads over a rubble mound — the zone radius grows by 0.8
    if (this.rubbleAt(x, z, 0.4)) r += 0.8;
    const slot = this.fireZonePool.find((p) => !p.busy);
    if (!slot) return null;
    slot.busy = true;
    slot.mesh.visible = true; slot.mesh.position.set(x, 0.05, z);
    slot.mesh.scale.set(r * 1.18, r * 1.18, 1);
    slot.mat.opacity = 0.5;
    if (slot.ring) { slot.ring.visible = true; slot.ring.position.set(x, 0.06, z); slot.ring.scale.set(r * 1.18, r * 1.18, 1); slot.ringMat.opacity = 0.85; }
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

  // ------------------------------------------------------------ lights (v4.3: cool world, small warm pools)
  _buildLights() {
    const hemi = new THREE.HemisphereLight(0x4d68a8, 0x1b1510, 0.34);
    this.scene.add(hemi);
    const moon = new THREE.DirectionalLight(0x9ab8f2, 1.75);
    moon.position.set(-14, 26, -12);
    // v3.1: PCF soft shadow key light (enabled on the HIGH tier by pbr.applyRenderTier; off otherwise)
    moon.castShadow = false;
    moon.shadow.mapSize.set(1024, 1024);
    moon.shadow.camera.left = -17; moon.shadow.camera.right = 17; moon.shadow.camera.top = 17; moon.shadow.camera.bottom = -17;
    moon.shadow.camera.near = 2; moon.shadow.camera.far = 70; moon.shadow.bias = -0.0009; moon.shadow.normalBias = 0.035;
    this.scene.add(moon);
    // cool back rim — pulls the gothic silhouettes out of the dark
    const rimCool = new THREE.DirectionalLight(0x8fb6ff, 1.15);
    rimCool.position.set(9, 11, -16);
    this.scene.add(rimCool);
    // warm front-right rim (restrained: the braziers own the warmth)
    const rim = new THREE.DirectionalLight(0xffb070, 0.62);
    rim.position.set(12, 8, 16);
    this.scene.add(rim);
    // four brazier point lights (compact warm pools around the iron bowls)
    this.brazierLights = [];
    for (const b of this.braziers) {
      const pl = new THREE.PointLight(0xff6a24, 4.2, 9.5, 2.0);
      pl.position.set(b.x0, 2.0, b.z0);
      this.scene.add(pl);
      this.brazierLights.push(pl);
    }
    this.fireLight = new THREE.PointLight(0xff7a30, 3.6, 20, 1.9);
    this.fireLight.position.set(0, 1.8, 0);
    this.scene.add(this.fireLight);
    this.fireLightTarget = new THREE.Vector3(0, 1.8, 0);
    this.fireLightIntensity = 3.2;
    // v3.1: warm rim light that hugs the Warden's back (placed per-frame in Game._poseBoss)
    this.bossRim = new THREE.PointLight(0xffa25a, 0, 10, 1.7);
    this.bossRim.position.set(0, 5, 0);
    this.scene.add(this.bossRim);
    this.hemi = hemi; this.moonLight = moon; this.rimLight = rim; this.rimCool = rimCool;
    this._rimCoolBase = new THREE.Color(0x9cc0ff);
    this._rimCoolPhase2 = new THREE.Color(0xff6a35);
  }

  /** v3 art slot: use an albedo texture (e.g. assets/art/stone-relief-albedo-512.webp) for the arena floor; the procedural canvas texture stays as fallback.
   *  v3.1: when the art slot loads, its luminance-derived normal / roughness / AO maps (maps = { normalMap, roughnessMap, aoMap }) are swapped in too. */
  setFloorTexture(tex, maps = null) {
    if (!tex || !this._floorMat) return false;
    this._floorMat.map = tex; this._floorMat.color.setHex(0xd8d2c8);
    if (maps) {
      if (maps.normalMap) { this._floorMat.normalMap = maps.normalMap; this._floorMat.normalScale.set(1.35, 1.35); }
      if (maps.roughnessMap) this._floorMat.roughnessMap = maps.roughnessMap;
      if (maps.aoMap) { this._floorMat.aoMap = maps.aoMap; this._floorMat.aoMapIntensity = 0.95; }
      this._floorPbrDerived = true;
    }
    this._floorMat.needsUpdate = true;
    return true;
  }


  // ============================================================ v4.0 — Poly Haven PBR maps (CC0)
  /** Swap the dark-fantasy Photo-scan masonry + cobblestone onto the procedural floor/wall slots. */
  applyPbrTextures(pbr) {
    if (!pbr) return false;
    let used = 0;
    if (this._floorMat && pbr.floorDiff) {
      const f = pbr.floorDiff, n = pbr.floorNor, a = pbr.floorArm;
      const rep = 13;
      for (const t of [f, n, a]) if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; }
      this._floorMat.map = f;
      this._floorMat.color.setHex(0x6a7182);
      this._floorMat.envMapIntensity = 0.32;
      this._floorMat.roughness = 1.0; this._floorMat.metalness = 0.08;
      if (n) { this._floorMat.normalMap = n; this._floorMat.normalScale.set(1.15, 1.15); }
      if (a) {
        this._floorMat.roughnessMap = a; this._floorMat.metalnessMap = a;
        this._floorMat.aoMap = a; this._floorMat.aoMapIntensity = 0.85;
      }
      this._floorMat.needsUpdate = true;
      this._floorPbrDerived = false;
      used++;
    }
    if (this._wallMat && pbr.wallDiff) {
      const d = pbr.wallDiff, n = pbr.wallNor, a = pbr.wallArm;
      for (const t of [d, n, a]) if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.9, 1.35); t.anisotropy = 8; }
      this._wallMat.map = d;
      this._wallMat.color.setHex(0x7e8699);
      this._wallMat.roughness = 1.0; this._wallMat.metalness = 0.05;
      if (n) { this._wallMat.normalMap = n; this._wallMat.normalScale.set(1.25, 1.25); }
      if (a) { this._wallMat.roughnessMap = a; this._wallMat.metalnessMap = a; }
      this._wallMat.needsUpdate = true;
      used++;
    }
    // v4: carry the Photo-scan masonry onto the gothic stone mats (pillars / buttresses / curbs) and calm the gold trim
    if (pbr.wallDiff && this._mats) {
      const d = pbr.wallDiff, n = pbr.wallNor, a = pbr.wallArm;
      const stoneTints = { stone: 0x727c96, stoneDark: 0x3d455a, stoneDarker: 0x262b39, stoneLight: 0x8b96b0 };
      for (const k of Object.keys(stoneTints)) {
        const m = this._mats[k]; if (!m) continue;
        m.map = d; m.color.setHex(stoneTints[k]);
        if (n) { m.normalMap = n; m.normalScale.set(1.1, 1.1); }
        if (a) { m.roughnessMap = a; m.metalnessMap = a; }
        m.roughness = 1.0; m.metalness = 0.04; m.envMapIntensity = 0.3; m.needsUpdate = true;
      }
      const g = this._mats.gold;
      if (g) { g.color.setHex(0x9c7c3e); g.roughness = 0.34; g.emissive.setHex(0x241905); g.envMapIntensity = 0.9; g.needsUpdate = true; }
      // per-pillar cloned mats (for occlusion fades) + fluted shaft map
      for (const pl of this.pillars || []) {
        if (pl.shaftMat) {
          pl.shaftMat.map = d; pl.shaftMat.color.setHex(0x5f6a84);
          if (n) { pl.shaftMat.normalMap = n; pl.shaftMat.normalScale.set(1.4, 1.4); }
          if (a) { pl.shaftMat.roughnessMap = a; pl.shaftMat.metalnessMap = a; }
          pl.shaftMat.roughness = 1.0; pl.shaftMat.metalness = 0.05; pl.shaftMat.envMapIntensity = 0.3; pl.shaftMat.needsUpdate = true;
        }
        for (const m of pl.fadeMats || []) {
          if (!m || m === pl.shaftMat) continue;
          if (m === pl.fadeMats[4] || m.color.getHex() === 0x9c7c3e) { m.color.setHex(0x9c7c3e); m.roughness = 0.34; m.emissive.setHex(0x241905); m.envMapIntensity = 0.9; m.needsUpdate = true; continue; }
          m.map = d; m.color.setHex(0x5e6680);
          if (n) { m.normalMap = n; m.normalScale.set(1.1, 1.1); }
          if (a) { m.roughnessMap = a; m.metalnessMap = a; }
          m.roughness = 1.0; m.metalness = 0.04; m.envMapIntensity = 0.28; m.needsUpdate = true;
        }
      }
    }
    this.pbrApplied = used > 0;
    this.pbrStats = { floor: !!pbr.floorDiff, wall: !!pbr.wallDiff, stoneMats: !!pbr.wallDiff };
    return this.pbrApplied;
  }

  // ============================================================ v4.0 — CC0 GLB props (dark gothic set dressing)
  /** Places the Stuffin3D CC0 props: stained windows, hanging wall braziers, petrified knight statues,
   *  crimson lion banners, the tomb greatsword and the Throne of Shadows. Each prop is one cloned scene
   *  sharing its geometry/material with the loaded GLB. */
  attachProps(models) {
    if (!models) return 0;
    const g = this.group;
    let placed = 0;
    const R_WALL = 19.0;
    const segH = (i) => [6.6, 5.4, 4.4, 6.2, 6.9][i % 5];
    const ang = (i) => (i / 20) * TAU;

    // ---- gothic stained windows (replace the flat additive lancet glows)
    if (models.window) {
      for (const w of this.windowGlows) { if (w.mesh) w.mesh.visible = false; if (w.arch) w.arch.visible = false; }
      const winIdx = [0, 6, 9, 12, 15, 18];
      this.glbWindows = [];
      for (const i of winIdx) {
        const a = ang(i), h = segH(i);
        const win = models.window.scene.clone(true);
        const S = 2.55;
        win.scale.setScalar(S);
        win.position.set(Math.sin(a) * (R_WALL - 0.62), h * 0.52 - 1.0 * S, Math.cos(a) * (R_WALL - 0.62));
        win.rotation.y = a + Math.PI;
        win.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = false; o.receiveShadow = false;
          const m = o.material;
          if (m && m.isMeshStandardMaterial) {
            m.emissiveMap = m.map;                       // backlit stained glass
            m.color.setHex(0x2f3654);
            m.emissive = new THREE.Color(0x4768ff);
            m.emissiveIntensity = 1.6;
            m.envMapIntensity = 0.6;
            m.userData._winMat = true;
          }
        });
        g.add(win);
        this.glbWindows.push({ root: win, mat: win.children[0] && win.children[0].material, a });
        placed++;
      }
    }

    // ---- hanging wall braziers on every other buttress + flame sprites + 2 warm point lights
    if (models.brazier) {
      const idx = [1, 5, 8, 12, 15, 19];
      for (const i of idx) {
        const a2 = ang(i + 0.5);
        const r = 17.9, y = 4.05;
        const x = Math.sin(a2) * r, z = Math.cos(a2) * r;
        const br = models.brazier.scene.clone(true);
        const S = 2.7;
        br.scale.setScalar(S);
        br.position.set(x, y, z);
        br.rotation.y = a2 + Math.PI;
        br.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.8; } });
        g.add(br);
        // twin-layer flames + glow
        const fy = y + 0.42 * S + 0.05;
        const flames = [];
        for (const [size, ph, col] of [[1.05, 0.0, 0xffffff], [0.86, 1.9, 0xffffff], [0.62, 3.3, 0xfff0c0], [0.48, 4.7, 0xfff0c0]]) {
          const mat = new THREE.SpriteMaterial({ map: this.tex.flame, color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
          const sp = new THREE.Sprite(mat); sp.position.set(x, fy, z); sp.scale.set(size, size * 1.35, 1); sp.renderOrder = 4; sp.visible = false;
          this.scene.add(sp);
          flames.push({ sprite: sp, mat, size, ph, inner: col === 0xfff0c0 });
        }
        const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xff8a3a, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending });
        const glow = new THREE.Sprite(glowMat); glow.position.set(x, fy + 0.2, z); glow.scale.set(2.6, 2.6, 1); this.scene.add(glow);
        this.wallTorches.push({ x, z, y: fy, flames, glow, glowMat, ph: i * 1.37, a: a2 });
        placed++;
      }
      // two extra warm point lights at the north-west / north-east torches (pick the two closest to the boss side)
      this.torchLights = [];
      for (const k of [1, 4]) {
        const tor = this.wallTorches[k];
        if (!tor) continue;
        const pl = new THREE.PointLight(0xff8a3c, 5.5, 13, 1.8);
        pl.position.set(tor.x * 0.94, tor.y, tor.z * 0.94);
        this.scene.add(pl);
        this.torchLights.push({ light: pl, torch: tor });
      }
    }

    // ---- petrified knight statues flanking the broken north door
    if (models.statue) {
      for (const sx of [-4.7, 4.7]) {
        const st = models.statue.scene.clone(true);
        const S = 2.85;
        st.scale.setScalar(S);
        st.position.set(sx, 0, -15.9);
        st.rotation.y = Math.atan2(-sx, 15.9) + 0.0;
        st.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; if (o.material && o.material.isMeshStandardMaterial) { o.material.envMapIntensity = 0.75; o.material.color.multiplyScalar(0.82); } } });
        g.add(st);
        placed++;
      }
    }

    // ---- crimson lion banners between the windows
    if (models.banner) {
      for (const i of [2, 4, 7, 13, 17]) {
        const a = ang(i), h = segH(i);
        const bn = models.banner.scene.clone(true);
        const S = 2.3;
        bn.scale.setScalar(S);
        bn.position.set(Math.sin(a) * (R_WALL - 0.70), h * 0.52 - 1.2 * S + 0.5, Math.cos(a) * (R_WALL - 0.70));
        bn.rotation.y = a + Math.PI;
        bn.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.7; } });
        g.add(bn);
        placed++;
      }
    }

    // ---- the order's tomb greatsword planted in the north-east floor
    if (models.greatsword) {
      const gs = models.greatsword.scene.clone(true);
      const S = 3.1;
      gs.scale.setScalar(S);
      gs.position.set(8.4, -0.35, -8.4);
      gs.rotation.set(0.06, -0.8, 0.3);
      gs.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.85; } });
      g.add(gs);
      placed++;
    }

    // ---- Throne of Shadows, off-axis in the north-west
    if (models.throne) {
      const th = models.throne.scene.clone(true);
      const S = 2.7;
      th.scale.setScalar(S);
      th.position.set(-11.4, 0, -12.2);
      th.rotation.y = Math.atan2(11.4, 12.2);
      th.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.7; } });
      g.add(th);
      placed++;
    }

    this.glbProps = { placed };
    return placed;
  }

  setPhase(n) { this.phase = n; }

  /** v4.2: attach the planar reflection overlay (owned by main.js, rendered in renderFrame). */
  attachReflection(reflection) {
    this.reflection = reflection || null;
    if (this.reflection) {
      this.reflection.setCenterOpen(!this.basinActive);
      if (this.quality) this.reflection.setQuality(this.quality);
    }
    return this.reflection;
  }

  /** v4.2: warm translucent heat shell readout for verify (visible while a fire chimney erupts). */
  chimneyAuraInfo() {
    let visible = 0, maxK = 0;
    for (const c of this.chimneys) if (c.aura && c.aura.visible) { visible++; maxK = Math.max(maxK, c.auraMat.uniforms.uK.value); }
    return { total: this.chimneys.length, visible, maxK: +maxK.toFixed(3), lastErupt: this._lastChimneyErupt, shell: 'fresnel-additive' };
  }

  /** v3: quality tier (high | mid | low) — scales ambience particle budgets and brazier point lights. */
  setQuality(q) {
    this.quality = q;
    const k = q === 'high' ? 1 : (q === 'mid' ? 0.6 : 0.25);
    const setPts = (cfg) => { if (cfg && cfg.pts && cfg.pts.geometry) cfg.pts.geometry.setDrawRange(0, Math.max(1, Math.floor(cfg.count * k))); };
    setPts(this.emberPts); setPts(this.ashPts); if (this.ashFall) setPts(this.ashFall);
    if (this.motes) this.motes.geometry.setDrawRange(0, Math.max(1, Math.floor(150 * k)));
    this._brazierLightCap = q === 'high' ? 4 : (q === 'mid' ? 2 : 0);
    if (this.setAtmosphereTier) this.setAtmosphereTier(q);
    if (this.reflection) this.reflection.setQuality(q);
    return this.quality;
  }

  /** v3.1 atmosphere tier: volumetric god-ray density, drifting ash volume, far-wall haze. */
  setAtmosphereTier(q) {
    this._atmoQ = q;
    const rayK = q === 'high' ? 1.35 : (q === 'mid' ? 1.0 : 0.8);
    for (const r of this.godRays || []) {
      const isExtra = r.mesh.userData.extraRay === true;
      r.mesh.visible = !isExtra || q !== 'low';
      r.mat.opacity = r.base * rayK * (isExtra ? 0.85 : 1.0);
    }
    if (this.ashPts && this.ashPts.pts) this.ashPts.pts.material.opacity = q === 'high' ? 0.62 : (q === 'mid' ? 0.5 : 0.42);
    if (this.motes) this.motes.material.opacity = q === 'high' ? 0.42 : 0.34;
    this._atmoRayK = rayK;
  }

  /** v3: floor height (Phase 3 basin). 0 until the collapse. */
  floorHeight(x, z) {
    if (!this.basinActive) return 0;
    const r = Math.hypot(x, z);
    if (r < 4.6) return -1.2;
    if (r < 6.2) return -1.2 * (1 - (r - 4.6) / 1.6);
    return 0;
  }

  // ------------------------------------------------------------ damage API
  damagePillar(pillar, dmg, dir = null) {
    if (!pillar.intact) return null;
    if (this.pillarsInvulnerable) return null;      // VOW OF THE UNBROKEN: the six oaths cannot be broken
    pillar.hp -= dmg;
    pillar.flashT = 0.18;
    if (pillar.hp <= 0) {
      this.shatterPillar(pillar, dir);
      return 'shattered';
    }
    pillar.crackShell.visible = true;
    pillar.crackMat.opacity = 1.0;
    pillar.glowMat.opacity = 0.55;
    // v4.1: the seam layer flares up the instant the stone cracks (the update loop then holds it at the hot level)
    pillar.seamLevel = Math.max(pillar.seamLevel, 0.42);
    pillar.seamMat.opacity = 0.42;
    this.effects.sparks(new THREE.Vector3(pillar.x, 1.6 + rand(0, 1.5), pillar.z), { count: 10, color: 0xffc062, speed: 5, life: 0.4 });
    this.effects.dust(new THREE.Vector3(pillar.x, 0.6, pillar.z), { count: 4, spread: 0.5, size: 0.9, life: 0.6, alpha: 0.3 });
    if (this.audio.hitMaterial) this.audio.hitMaterial('stone'); else this.audio.shatter(false);
    this.emit('pillar_cracked', { pillar });
    return 'cracked';
  }

  shatterPillar(pillar, dir = null) {
    pillar.intact = false;
    pillar.occluded = false;
    pillar.fadeOp = 1;
    this._applyPillarFade(pillar, 1);      // v2.1: drop any ghost state so a shatter mid-fade stays clean
    pillar.group.visible = false;
    pillar.crackShell.visible = false;
    pillar.seamShell.visible = false;
    pillar.seamLevel = 0; pillar.seamMat.opacity = 0; pillar.crackMat.opacity = 0; pillar.glowMat.opacity = 0;
    pillar.ringMat.opacity = 0;               // v4.1: the oath rune ring goes dark with the pillar (hidden with its group)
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
        angVel: rand(4, 11), owner: pillar.index,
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
    this.effects.groundCrack({ x: cx, z: cz, r: 3.6, color: 0xffc470, dur: 1.1, opacity: 0.55 });
    this.audio.shatter(true);
    this.emit('pillar_shattered', { pillar, dir });
    if (this.basinActive) this._syncChimneys();
  }

  // ------------------------------------------------------------ v3 CARD 02: the floor gives way
  _buildBasin() {
    const grp = new THREE.Group(); grp.visible = false; this.scene.add(grp);
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.82, metalness: 0.08, envMapIntensity: 0.25, ...this._sm(0.8) });
    // basin floor at y = -1.2
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(4.72, 56), darkMat);
    bottom.rotation.x = -Math.PI / 2; bottom.position.y = -1.2; grp.add(bottom);
    // ember glow on the basin floor
    const glowMat = new THREE.MeshBasicMaterial({ map: this.tex.glow, color: 0xff6a2a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 8.4), glowMat);
    glow.rotation.x = -Math.PI / 2; glow.position.y = -1.18; grp.add(glow);
    // sloped collar 4.6 -> 6.2 rising from -1.2 to 0
    const slopeGeo = new THREE.RingGeometry(4.6, 6.2, 56, 4);
    const pos = slopeGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i); // ring lies in XY before rotation
      const r = Math.hypot(x, y);
      const h = -1.2 * (1 - clamp((r - 4.6) / 1.6, 0, 1));
      pos.setZ(i, h);
    }
    slopeGeo.computeVertexNormals();
    const slope = new THREE.Mesh(slopeGeo, new THREE.MeshStandardMaterial({ color: 0x3a3530, roughness: 0.85, metalness: 0.06, side: THREE.DoubleSide, envMapIntensity: 0.25, ...this._sm(0.85) }));
    slope.rotation.x = -Math.PI / 2; grp.add(slope);
    // broken rim ring
    const rim = new THREE.Mesh(new THREE.RingGeometry(6.2, 6.55, 56), this._mats.stoneDarker);
    rim.rotation.x = -Math.PI / 2; rim.position.y = 0.015; grp.add(rim);
    this._basin = { group: grp, glowMat, bottom };
  }

  beginCollapse() {
    if (this.basinActive) return false;
    this.basinActive = true;
    if (this.floorCap) this.floorCap.visible = false;
    if (this._basin) this._basin.group.visible = true;
    // v4.2: the polished centre slab falls away — the planar reflection closes its centre disc, puddles stay
    if (this.reflection) this.reflection.setCenterOpen(false);
    // the seal falls into the pit with the floor
    if (this.seal) { this.seal.position.y = -1.13; this.seal.scale.set(0.58, 0.58, 1); }
    if (this.sealInner) { this.sealInner.position.y = -1.12; this.sealInner.scale.set(0.32, 0.32, 1); }
    // 14 floor slabs drop into the pit
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + rand(-0.15, 0.15), rr = rand(1.4, 5.4);
      this.stoneDebris.spawn({
        x: Math.cos(a) * rr, y: rand(0.05, 0.35), z: Math.sin(a) * rr,
        vx: Math.cos(a) * rand(0.5, 2.2), vy: rand(-2.5, 1.0), vz: Math.sin(a) * rand(0.5, 2.2),
        sx: rand(0.7, 1.5), sy: rand(0.14, 0.26), sz: rand(0.6, 1.3), angVel: rand(2, 7),
      });
    }
    this.effects.dust(new THREE.Vector3(0, 0.4, 0), { count: 26, spread: 4.6, up: 3.0, size: 3.4, life: 1.5, alpha: 0.5, speed: 5.5 });
    this.effects.shockwave({ x: 0, z: 0, r0: 4.6, r1: 6.4, dur: 0.7, color: 0xff8a3a, opacity: 0.95 });
    this.effects.embers(new THREE.Vector3(0, 0.4, 0), { count: 46, spread: 4.0, up: 3.4, size: 0.24, life: 1.4 });
    this.effects.glow(new THREE.Vector3(0, -0.4, 0), { size: 12, life: 0.8, color: 0xff7a2a, o0: 0.9 });
    this.audio.slam();
    this._syncChimneys();
    this.emit('floor_collapsed', {});
    return true;
  }

  /** CARD 02: every broken pillar base becomes a fire chimney once the floor has given way.
   *  Timing (9 s cycle -> 1.0 s warn -> 0.6 s erupt) lives in FireChimneyField (packages/pillar-occlusion-xray.js);
   *  the arena only owns the meshes and the eruption consequences. */
  _syncChimneys() {
    for (const p of this.pillars) {
      if (p.intact) continue;
      if (this.chimneys.some((c) => c.index === p.index)) continue;
      const mat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const warn = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 40), mat);
      warn.rotation.x = -Math.PI / 2; warn.position.set(p.x, 0.07, p.z); warn.visible = false; warn.renderOrder = 4;
      this.scene.add(warn);
      const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xff8a3a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const glow = new THREE.Sprite(glowMat); glow.position.set(p.x, 1.2, p.z); glow.scale.set(2.2, 3.4, 1); glow.visible = false; glow.renderOrder = 5;
      this.scene.add(glow);
      // v4.2 warm translucent heat shell (fresnel) wrapped around the eruption
      const auraMat = new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0 }, uColor: { value: new THREE.Color(0xff8a3c) } },
        vertexShader: CHIMNEY_AURA_VERT, fragmentShader: CHIMNEY_AURA_FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: true, fog: false,
      });
      const aura = new THREE.Mesh(this._chimneyAuraGeo, auraMat);
      aura.position.set(p.x, 2.8, p.z); aura.visible = false; aura.renderOrder = 5; aura.frustumCulled = false;
      this.scene.add(aura);
      this.chimneys.push({ index: p.index, x: p.x, z: p.z, warnMesh: warn, warnMat: mat, glow, glowMat, aura, auraMat, erupted: 0 });
      this.chimneyField.add(p.index, p.x, p.z);
    }
  }

  chimneyCount() { return this.chimneyField.list.length; }

  _updateChimneys(dt, t) {
    if (!this.basinActive) return;
    const vis = (idx) => this.chimneys.find((q) => q.index === idx);
    this.chimneyField.update(dt, {
      onWarn: (c) => { const v = vis(c.index); if (v) v.warnMesh.visible = true; this.audio.telegraph('whirl'); },
      onTick: (c, k) => {
        const v = vis(c.index); if (!v) return;
        if (c.phase === 'warn') { v.warnMat.opacity = 0.45 + 0.45 * Math.sin(t * 22); v.warnMesh.scale.setScalar(0.6 + 0.4 * k); }
        else if (c.phase === 'erupt') {
          const s = Math.sin(k * Math.PI);
          v.glow.scale.set(2.2 + 1.2 * s, 3.4 + 4.6 * s, 1); v.glowMat.opacity = 0.95 * s;
          v.aura.visible = true; v.auraMat.uniforms.uK.value = 0.9 * s;
          v.aura.scale.set(0.72 + 0.36 * s, 0.45 + 0.78 * s, 0.72 + 0.36 * s);
          this._lastChimneyErupt = { index: c.index, x: v.x, z: v.z, k: +s.toFixed(3) };
        }
      },
      onErupt: (e) => {
        const v = vis(e.index); if (v) { v.warnMesh.visible = false; v.glow.visible = true; v.aura.visible = true; v.erupted++; }
        this.emit('chimney_erupt', { x: e.x, z: e.z, r: e.r, index: e.index });
        this.effects.glow(new THREE.Vector3(e.x, 1.2, e.z), { size: 5.0, life: 0.4, color: 0xff8a3a, o0: 0.9 });
        this.effects.embers(new THREE.Vector3(e.x, 0.6, e.z), { count: 26, spread: 0.9, up: 5.0, size: 0.22, life: 1.0 });
        this.effects.shockwave({ x: e.x, z: e.z, r0: 0.4, r1: 2.4, dur: 0.4, color: 0xff8a3a, opacity: 0.9 });
        this.audio.slam();
      },
      onEnd: (c) => { const v = vis(c.index); if (v) { v.glow.visible = false; v.glowMat.opacity = 0; v.aura.visible = false; v.auraMat.uniforms.uK.value = 0; } },
    });
  }

  /** Debug/capture: put a chimney straight into its warn phase. */
  forceChimneyErupt(i = 0) {
    if (!this.basinActive || !this.chimneys.length) return null;
    const v = this.chimneys[i % this.chimneys.length];
    const c = this.chimneyField.force(i);
    return c ? { index: v.index, x: v.x, z: v.z } : null;
  }

  // ------------------------------------------------------------ v3 CARD 05: living rubble
  _onDebrisSettled(it) {
    if (it.owner === null || it.owner === undefined) return;
    const o = it.owner;
    this._settleCount[o] = (this._settleCount[o] || 0) + 1;
    if (this._settleCount[o] >= 6 && !this._rubbleOwners[o] && this.rubble.length < 6) {
      this._formRubble(o);
    }
  }

  /** Spatial-hash cluster of one pillar's settled stones -> a single mound collider at the densest cell. */
  _formRubble(owner) {
    const CELL = 2.4;
    const items = [];
    for (let i = 0; i < this.stoneDebris.cap; i++) {
      const it = this.stoneDebris.items[i];
      if (it.active && it.settled && it.owner === owner) items.push(it);
    }
    if (items.length < 6) return null;
    const grid = new Map();
    for (const it of items) {
      const gx = Math.floor(it.pos.x / CELL), gz = Math.floor(it.pos.z / CELL);
      const key = gx + ',' + gz;
      let cell = grid.get(key);
      if (!cell) { cell = { gx, gz, n: 0, sx: 0, sz: 0 }; grid.set(key, cell); }
      cell.n++; cell.sx += it.pos.x; cell.sz += it.pos.z;
    }
    let best = null;
    for (const c of grid.values()) if (!best || c.n > best.n) best = c;
    if (!best) return null;
    const x = best.sx / best.n, z = best.sz / best.n;
    // radius grows with the cluster count, clamped 1.3 .. 2.4; height 0.35 .. 0.95
    const r = clamp(1.15 + best.n * 0.075, 1.3, 2.4);
    const h = clamp(0.3 + best.n * 0.032, 0.35, 0.95);
    // mesh: a pile of dark boulders
    const grp = new THREE.Group(); grp.position.set(x, 0, z);
    const mat = this._mats.stoneDark;
    const rocks = 7;
    for (let k = 0; k < rocks; k++) {
      const a = (k / rocks) * TAU + rand(-0.2, 0.2), rr = k === 0 ? 0 : rand(0.35, 0.85) * r;
      const s = k === 0 ? h * 0.95 : rand(0.28, 0.52) * (0.7 + h);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), k % 2 ? mat : this._mats.stone);
      rock.position.set(Math.cos(a) * rr, k === 0 ? h * 0.62 : rand(0.1, 0.38) * h + 0.12, Math.sin(a) * rr);
      rock.scale.y = 0.72; rock.rotation.set(k, k * 1.7, k * 0.6);
      grp.add(rock);
    }
    this.scene.add(grp);
    const mound = { owner, x, z, r, h, group: grp, count: best.n };
    this.rubble.push(mound);
    this._rubbleOwners[owner] = mound;
    this.effects.dust(new THREE.Vector3(x, 0.4, z), { count: 10, spread: r * 0.6, up: 1.1, size: 1.8, life: 1.0, alpha: 0.4, speed: 2.6 });
    this.effects.shockwave({ x, z, r0: 0.4, r1: r + 0.6, dur: 0.45, color: 0xffc070, opacity: 0.7 });
    this.emit('rubble_formed', { mound });
    return mound;
  }

  rubbleAt(x, z, pad = 0) {
    for (const m of this.rubble) if (Math.hypot(x - m.x, z - m.z) < m.r * 0.9 + pad) return m;
    return null;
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
    // iron bits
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
    // v4.1 affordance ②: the moment it tips, the coals start pouring along the fall vector (toward the Warden)
    brazier.spillAcc = 0; brazier.spillCount = 0;
    const dx = brazier.dir.x, dz = brazier.dir.z;
    const rim = new THREE.Vector3(brazier.x0 + dx * 0.32, 1.22, brazier.z0 + dz * 0.32);
    this.effects.embers(rim, { count: 9, spread: 0.22, up: 1.0, size: 0.19, life: 0.75, color: 0xffa044, coneDir: { x: dx, z: dz }, coneSpread: 0.34, speed: 3.8 });
    this.effects.sparks(rim, { count: 10, color: 0xffb050, speed: 5.5, life: 0.4, size: 0.16, gravity: 9, up: 0.6, coneDir: { x: dx, z: dz }, coneSpread: 0.32 });
    brazier.spillCount = 1;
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
    // v4.1: the coals keep pouring along the fall line — a bright arrow from the bowl to where the fire will land
    const dirV = { x: b.dir.x, z: b.dir.z };
    this.effects.embers(new THREE.Vector3(fx - b.dir.x * 0.8, 0.45, fz - b.dir.z * 0.8), { count: 26, spread: 0.45, up: 1.7, size: 0.23, life: 1.0, color: 0xffa040, coneDir: dirV, coneSpread: 0.30, speed: 4.8 });
    this.effects.sparks(new THREE.Vector3(fx, 0.35, fz), { count: 18, color: 0xffbe62, speed: 8, life: 0.5, size: 0.2, gravity: 10, up: 1.0, coneDir: dirV, coneSpread: 0.32 });
    this.effects.glow(new THREE.Vector3(fx, 1.2, fz), { size: 5.0, life: 0.35, color: 0xff8a3a, o0: 0.8 });
    b.spillCount += 1;
    this.audio.fireIgnite();
    this.emit('fire_ignited', { brazier: b, zone });
  }

  // ------------------------------------------------------------ v2.1 camera occlusion
  // Method ② — fade the blocking column (shaft, plinth, capital, gold trim) to a ghost opacity.
  // Shaft/base/capital materials are per-pillar copies, so other pillars are untouched.
  _applyPillarFade(pillar, op) {
    const transparent = op < 0.999;
    const k = transparent ? (1 - op) / (1 - CAM_FADE_OPACITY) : 0;   // 0 = solid … 1 = fully ghosted
    for (const m of pillar.fadeMats) {
      if (transparent) {
        if (!m.transparent) { m.transparent = true; m.depthWrite = false; m.needsUpdate = true; }
        m.opacity = op;
        if (m.emissive) {
          if (!m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone();
          const b = m.userData.baseEmissive;
          m.emissive.setRGB(b.r + GHOST_EMISSIVE.r * k, b.g + GHOST_EMISSIVE.g * k, b.b + GHOST_EMISSIVE.b * k);
        }
      } else if (m.transparent || m.opacity !== 1) {
        m.transparent = false; m.depthWrite = true; m.opacity = 1; m.needsUpdate = true;
        if (m.userData.baseEmissive) m.emissive.copy(m.userData.baseEmissive);
      }
    }
  }

  // Same fade for a wall segment / buttress — its material is cloned lazily on the first fade, and the
  // shared original material is put back the moment the wall is clear again.
  _applyBoxFade(o, op) {
    const mesh = o.mesh;
    if (op < 0.999) {
      if (!o.fadeMat) o.fadeMat = o.baseMat.clone();
      o.fadeMat.transparent = true; o.fadeMat.depthWrite = false; o.fadeMat.opacity = op;
      if (mesh.material !== o.fadeMat) { mesh.material = o.fadeMat; o.fadeMat.needsUpdate = true; }
    } else if (mesh.material !== o.baseMat) {
      mesh.material = o.baseMat;
    }
  }

  /**
   * Called from Game.updateCamera() every frame (null camPos = clear everything, e.g. overview camera).
   *   camPos   : actual THREE.Vector3 camera position after zoom/shake
   *   targets  : sight-line targets on the player (feet→chest→head), world space
   *   bossCyl  : optional { x, z, r, h } cylinder for the Warden body (no fade — x-ray silhouette only)
   * Returns   : { pillars: [indices blocking the view], walls: n, boss: bool, occluded: bool }
   */
  updateCameraOcclusion(camPos, targets, bossCyl, dt) {
    const active = !!(camPos && targets && targets.length);
    const res = { pillars: [], walls: 0, boss: false, occluded: false };

    // ---- method ②: intact pillars on the camera→player line fade down, clear ones fade back up
    for (const p of this.pillars) {
      let hit = false;
      if (active && p.intact && p.hp > 0) {
        for (const t of targets) {
          if (sightHitsCylinder(camPos.x, camPos.y, camPos.z, t.x, t.y, t.z, p.x, p.z, PILLAR_OCC_RADIUS, PILLAR_OCC_HEIGHT) >= 0) { hit = true; break; }
        }
      }
      p.occluded = hit;
      if (hit) res.pillars.push(p.index);
      const targetOp = hit ? CAM_FADE_OPACITY : 1;
      p.fadeOp = damp(p.fadeOp, targetOp, hit ? 12 : 7, dt);
      if (Math.abs(p.fadeOp - targetOp) < 0.002) p.fadeOp = targetOp;
      if (p.intact) this._applyPillarFade(p, p.fadeOp);
    }

    // ---- same test for tall wall segments / buttresses (sit beyond the camera clamp, kept for safety)
    for (const o of this.boxOccluders) {
      let hit = false;
      if (active) {
        for (const t of targets) {
          if (sightHitsBox(camPos.x, camPos.y, camPos.z, t.x, t.y, t.z, o) >= 0) { hit = true; break; }
        }
      }
      o.occluded = hit;
      if (hit) res.walls++;
      const targetOp = hit ? CAM_FADE_OPACITY : 1;
      o.fadeOp = damp(o.fadeOp, targetOp, hit ? 12 : 7, dt);
      if (Math.abs(o.fadeOp - targetOp) < 0.002) o.fadeOp = targetOp;
      if (hit || o.fadeOp < 0.999 || o.mesh.material !== o.baseMat) this._applyBoxFade(o, o.fadeOp);
    }

    // ---- the Warden can stand between the camera and the player: no fade, x-ray silhouette only
    if (active && bossCyl) {
      for (const t of targets) {
        if (sightHitsCylinder(camPos.x, camPos.y, camPos.z, t.x, t.y, t.z, bossCyl.x, bossCyl.z, bossCyl.r, bossCyl.h) >= 0) { res.boss = true; break; }
      }
    }

    res.occluded = res.pillars.length > 0 || res.walls > 0 || res.boss;
    this.lastOcclusion = res;
    return res;
  }

  // ------------------------------------------------------------ queries
  intactPillarCount() { return this.pillars.filter((p) => p.intact).length; }
  brokenPillarCount() { return this.pillars.filter((p) => !p.intact).length; }
  intactCrateCount() { return this.crates.filter((c) => c.alive).length; }
  uprightBrazierCount() { return this.braziers.filter((b) => b.state === 'upright').length; }

  /** v4.1 affordance readout: pillar seam/ring stages + brazier highlight/spill (verification & capture). */
  affordanceSnapshot() {
    return {
      pillars: this.pillars.map((p) => ({
        index: p.index, oath: p.oath, intact: p.intact, hp: p.hp,
        seamLevel: +p.seamLevel.toFixed(3), seamOpacity: +p.seamMat.opacity.toFixed(3),
        crackOpacity: +p.crackMat.opacity.toFixed(3), glowOpacity: +p.glowMat.opacity.toFixed(3),
        ringOpacity: +p.ringMat.opacity.toFixed(3), ringVisible: !!(p.ringGroup.visible && p.group.visible),
        crumbCount: p.crumbCount,
      })),
      braziers: this.braziers.map((b) => ({
        index: b.index, state: b.state, hl: +b.hl.toFixed(3), hlTarget: +b.hlTarget.toFixed(3),
        hlGlowOpacity: +b.hlMat.opacity.toFixed(3), hlRingOpacity: +b.hlRingMat.opacity.toFixed(3),
        bowlEmissive: +b.bowlMat.emissiveIntensity.toFixed(3), sway: +b.sway.toFixed(4),
        innerRotZ: +b.inner.rotation.z.toFixed(4), spillCount: b.spillCount,
        spillDir: [+b.dir.x.toFixed(3), +b.dir.z.toFixed(3)],
      })),
    };
  }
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
    for (const m of this.rubble) list.push({ kind: 'rubble', x: m.x, z: m.z, r: m.r * 0.85, h: m.h, ref: m });
    return list;
  }

  // ------------------------------------------------------------ reset
  reset() {
    for (const p of this.pillars) {
      p.intact = true; p.hp = p.maxHp;
      p.occluded = false; p.fadeOp = 1; this._applyPillarFade(p, 1);
      p.group.visible = true; p.crackShell.visible = false; p.crackMat.opacity = 0; p.glowMat.opacity = 0; p.flashT = 0;
      p.seamShell.visible = true; p.seamLevel = 0.20; p.seamMat.opacity = 0.20;
      p.ringGroup.visible = true; p.ringMat.opacity = 0.30; p.ring.scale.setScalar(1);
      p.crumbAcc = 0; p.crumbCount = 0;
      p.stub.visible = false;
    }
    for (const o of this.boxOccluders) {
      o.occluded = false; o.fadeOp = 1; this._applyBoxFade(o, 1);
    }
    this.lastOcclusion = { pillars: [], walls: 0, boss: false, occluded: false };
    for (const b of this.braziers) {
      b.state = 'upright'; b.t = 0; b.zone = null;
      b.base.quaternion.identity();
      b.base.position.set(b.x0, 0, b.z0);
      b.inner.rotation.set(0, 0, 0);
      b.hl = 0; b.hlTarget = 0; b.sway = 0; b.spillAcc = 0; b.spillCount = 0;
      b.hlMat.opacity = 0; b.hlRingMat.opacity = 0; b.bowlMat.emissiveIntensity = 0;
      for (const f of b.flames) { f.slot.sprite.visible = true; f.slot.owner = 'brazier'; }
    }
    for (const c of this.crates) { c.alive = true; c.mesh.visible = true; }
    for (const z of this.fireZones) {
      z.active = false; z.dur = 0;
      if (z.slot) { z.slot.busy = false; z.slot.mesh.visible = false; z.slot.mat.opacity = 0; if (z.slot.ring) { z.slot.ring.visible = false; z.slot.ringMat.opacity = 0; } }
      for (const s of z.sprites) { s.busy = false; s.sprite.visible = false; }
    }
    this.fireZones = [];
    for (const s of this.scorches) { s.active = false; s.target = 0; s.cur = 0; s.mat.opacity = 0; s.mesh.visible = false; }
    this.scorchCursor = 0;
    for (const s of this.fireSprites) {
      if (s.owner === 'zone') { s.busy = false; s.sprite.visible = false; }
    }
    this.stoneDebris.reset(); this.woodDebris.reset(); this.goldDebris.reset();
    this.phase = 1; this.phaseK = 0;
    this.events = [];
    // v3 CARD 02/05 reset: basin, chimneys, rubble
    this.basinActive = false;
    if (this.floorCap) this.floorCap.visible = true;
    if (this._basin) this._basin.group.visible = false;
    if (this.reflection) { this.reflection.setCenterOpen(true); this.reflection.centerK = 1; this.reflection.syncCenter(); }
    this._lastChimneyErupt = null;
    if (this.seal) { this.seal.position.y = 0.022; this.seal.scale.set(1, 1, 1); }
    if (this.sealInner) { this.sealInner.position.y = 0.027; this.sealInner.scale.set(0.55, 0.55, 1); }
    for (const c of this.chimneys) {
      c.warnMesh.visible = false; c.warnMat.opacity = 0; c.glow.visible = false; c.glowMat.opacity = 0;
      this.scene.remove(c.warnMesh); this.scene.remove(c.glow);
      if (c.aura) { c.aura.visible = false; this.scene.remove(c.aura); if (c.auraMat) c.auraMat.dispose(); }
    }
    this.chimneys = [];
    this.chimneyField.clear();
    for (const m of this.rubble) this.scene.remove(m.group);
    this.rubble = [];
    this._settleCount = {}; this._rubbleOwners = {};
  }

  // ------------------------------------------------------------ frame update
  update(dt, ctx = null) {
    this.time += dt;
    const t = this.time;
    // v4.2: keep the planar reflection's time + centre mask in step with the basin collapse
    if (this.reflection) {
      this.reflection.time = t;
      const want = this.basinActive ? 0 : 1;
      if (Math.abs(this.reflection.centerK - want) > 0.001) {
        this.reflection.centerK = damp(this.reflection.centerK, want, 5, dt);
        if (Math.abs(this.reflection.centerK - want) < 0.02) this.reflection.centerK = want;
        this.reflection.syncCenter();
      }
    }
    const ppx = ctx ? ctx.px : null, ppz = ctx ? ctx.pz : null;
    const bpx = ctx ? ctx.bx : null, bpz = ctx ? ctx.bz : null;

    // ---- phase blend (EMBER UNBOUND)
    this.phaseK = damp(this.phaseK, this.phase === 2 ? 1 : 0, 2.6, dt);
    const pk = this.phaseK;
    for (const oe of this.outerEmbers) {
      const flick = 0.72 + 0.2 * Math.sin(t * 9 + oe.ph) + 0.08 * Math.sin(t * 23 + oe.ph * 2);
      oe.mat.opacity = (0.04 + 0.72 * pk) * flick;
      oe.sprite.visible = pk > 0.01;
      oe.sprite.scale.setScalar(3.8 + 0.5 * flick);
    }
    if (pk > 0.001) {
      this.rimCool.color.copy(this._rimCoolBase).lerp(this._rimCoolPhase2, pk);
      this.rimCool.intensity = 1.25 + 0.9 * pk;
      this.hemi.color.setHex(0x6f86ba).lerp(this._colHemiP2, pk * 0.6);
    } else {
      this.rimCool.color.copy(this._rimCoolBase);
      this.rimCool.intensity = 1.25;
    }
    for (const w of this.windowGlows) {
      w.mat.color.copy(this._colWinCool).lerp(this._colWinP2, pk);
      w.mat.opacity = w.base + 0.16 * pk;
    }

    // ---- pillars (v4.1 affordance ①: restrained amber seams on a whole pillar → hot seams + crack shell +
    //      heavier falling dust when cracked; oath rune ring on the flagstones stays with the intact column.
    //      Everything dims while the column is ghosted for the camera, as in v2.1)
    for (const p of this.pillars) {
      if (!p.intact) { p.seamMat.opacity = 0; p.ringMat.opacity = 0; continue; }
      const fadeK = p.fadeOp;
      const hot = p.hp === 1;
      const target = hot ? 0.42 : 0.20;
      p.seamLevel = damp(p.seamLevel, target, 6, dt);
      const pulse = hot ? (0.92 + 0.08 * Math.sin(t * 5 + p.index)) : (0.86 + 0.14 * Math.sin(t * 1.4 + p.index * 1.9));
      p.seamMat.opacity = p.seamLevel * pulse * (0.35 + 0.65 * fadeK);
      if (hot) {
        p.crackMat.opacity = (0.82 + 0.18 * Math.sin(t * 5 + p.index)) * (0.45 + 0.55 * fadeK);
        p.glowMat.opacity = (0.42 + 0.14 * Math.sin(t * 4 + p.index * 1.7)) * (0.45 + 0.55 * fadeK);
      } else {
        p.glowMat.opacity = (0.06 + 0.03 * Math.sin(t * 1.6 + p.index)) * fadeK;
      }
      // oath rune ring turns slowly around the plinth, brightening when the stone cracks
      p.ringGroup.rotation.y = t * (p.index % 2 ? -0.10 : 0.10) + p.index * 0.7;
      const ringBase = hot ? 0.52 : 0.30;
      p.ringMat.opacity = ringBase * (hot ? (0.94 + 0.06 * Math.sin(t * 3.2 + p.index)) : (0.86 + 0.14 * Math.sin(t * 1.4 + p.index))) * fadeK;
      p.ring.scale.setScalar(1 + 0.012 * Math.sin(t * 1.8 + p.index));
      // falling dust / grit: a cracked pillar sheds far more than a whole one
      p.crumbAcc += dt;
      const interval = hot ? 0.16 : 1.6;
      if (p.crumbAcc >= interval) {
        p.crumbAcc = 0; p.crumbCount++;
        const yy = rand(1.4, 4.9), ang = rand(0, TAU), rr = 0.58 + rand(0, 0.16);
        this.effects.dust(new THREE.Vector3(p.x + Math.cos(ang) * rr, yy, p.z + Math.sin(ang) * rr),
          { count: 1, spread: 0.1, up: hot ? -1.7 : -1.0, size: hot ? 0.55 : 0.36, life: hot ? 0.8 : 0.6, alpha: hot ? 0.30 : 0.18, color: 0x8f8a80, speed: 0.1 });
        if (hot && p.crumbCount % 3 === 0) {
          this.effects.embers(new THREE.Vector3(p.x + Math.cos(ang) * rr, yy, p.z + Math.sin(ang) * rr), { count: 1, spread: 0.08, up: -0.4, size: 0.11, life: 0.8, color: 0xffb060 });
        }
      }
    }

    // ---- v3 CARD 02: basin glow + fire chimneys
    if (this.basinActive) {
      if (this._basin) this._basin.glowMat.opacity = 0.62 + 0.2 * Math.sin(t * 2.6);
      this._updateChimneys(dt, t);
    }

    // ---- debris physics
    this.stoneDebris.update(dt);
    this.woodDebris.update(dt);
    this.goldDebris.update(dt);

    // ---- braziers (v4.1 affordance ②: an amber highlight + faint teeter sway when the player or the Warden
    //      steps close — "this can be knocked over"; toppling pours its coals along the fall vector)
    let fireFocus = null, fireCount = 0;
    for (const b of this.braziers) {
      if (b.state === 'upright') {
        let target = 0;
        if (ppx !== null) {
          const dp = Math.hypot(b.x0 - ppx, b.z0 - ppz);
          const db = Math.hypot(b.x0 - bpx, b.z0 - bpz);
          const kp = clamp(1 - (dp - 1.4) / 2.8, 0, 1);
          const kb = 0.9 * clamp(1 - (db - 1.6) / 3.4, 0, 1);
          target = Math.max(kp, kb);
        }
        b.hlTarget = target;
        b.hl = damp(b.hl, target, 5, dt);
        if (b.hl < 0.004 && target === 0) b.hl = 0;
        const hl = b.hl;
        b.sway = 0.022 * hl;
        // the tripod teeters in a slow, uneasy wobble as someone closes in
        b.inner.rotation.z = Math.sin(t * 7.4 + b.index * 1.3) * b.sway;
        b.inner.rotation.x = Math.cos(t * 6.3 + b.index * 0.9) * b.sway;
        const lean = Math.sin(t * 5.2 + b.index * 0.7) * 0.10 * hl;      // the flame tongues lean with the teeter
        for (const f of b.flames) {
          const sp = f.slot.sprite;
          const fl = 0.8 + 0.2 * Math.sin(t * (11 + 5 * hl) + f.ph) + 0.08 * Math.sin(t * 23.3 + f.ph * 2);
          const s = f.size * fl * (1 + 0.10 * hl);
          sp.position.set(b.x0 + f.off * (1 + 0.25 * hl) + Math.sin(t * 3.1 + f.ph) * (0.05 + 0.10 * hl) + lean * 0.45, 1.10 + f.size * 0.42 * (1 + 0.12 * hl), b.z0 + Math.cos(t * 2.7 + f.ph) * (0.05 + 0.10 * hl));
          sp.scale.set(s, s * 1.35, 1);
          sp.material.opacity = (f.inner ? 0.9 : 0.82) * fl;
          sp.material.rotation = Math.sin(t * 2.3 + f.ph) * (0.16 + 0.22 * hl) + lean;
        }
        b.glowMat.opacity = 0.20 + 0.05 * Math.sin(t * 9 + b.index * 2) + 0.30 * hl;
        b.hlMat.opacity = hl * (0.36 + 0.08 * Math.sin(t * 10 + b.index * 2));
        b.hlRingMat.opacity = hl * (0.62 + 0.14 * Math.sin(t * 8.5 + b.index * 1.7));
        b.bowlMat.emissiveIntensity = hl * (0.85 + 0.30 * Math.sin(t * 10.5 + b.index * 2.2));
        // rising embers from the coal bed (a touch livelier when highlighted)
        b.emberAcc += dt;
        if (b.emberAcc > (hl > 0.5 ? 0.075 : 0.11)) {
          b.emberAcc = 0;
          this.effects.embers(new THREE.Vector3(b.x0, 1.35, b.z0), { count: 1, spread: 0.24, up: 2.6, size: 0.13, life: 1.1, color: 0xff8a3c });
        }
      } else if (b.state === 'toppling') {
        b.t += dt;
        const k = clamp(b.t / b.dur, 0, 1);
        const angle = easeInQuad(k) * (Math.PI / 2 - 0.1);
        b.base.quaternion.setFromAxisAngle(new THREE.Vector3(b.dir.z, 0, -b.dir.x), angle);
        b.base.position.set(b.x0 + b.dir.x * Math.sin(angle) * 0.35, 0, b.z0 + b.dir.z * Math.sin(angle) * 0.35);
        b.glowMat.opacity = 0.4 * (1 - k * 0.5);
        b.hl = 0; b.sway = 0; b.hlMat.opacity = 0; b.hlRingMat.opacity = 0; b.bowlMat.emissiveIntensity = 0;
        b.inner.rotation.x = 0; b.inner.rotation.z = 0;
        // v4.1: while it tips, coals pour out of the bowl along the fall vector
        b.spillAcc += dt;
        if (b.spillAcc >= 0.03) {
          b.spillAcc = 0; b.spillCount++;
          const bx = b.x0 + b.dir.x * (0.25 + Math.sin(angle) * 1.15) + rand(-0.08, 0.08);
          const by = 0.12 + Math.cos(angle) * 1.12;
          const bz = b.z0 + b.dir.z * (0.25 + Math.sin(angle) * 1.15) + rand(-0.08, 0.08);
          this.effects.embers(new THREE.Vector3(bx, by, bz), { count: 2, spread: 0.1, up: 1.0, size: 0.18, life: 0.7, color: 0xff9a3c, coneDir: { x: b.dir.x, z: b.dir.z }, coneSpread: 0.28, speed: 3.6 });
          if (b.spillCount % 2 === 0) this.effects.sparks(new THREE.Vector3(bx, by, bz), { count: 2, color: 0xffb450, speed: 5, life: 0.34, size: 0.14, gravity: 11, up: 0.5, coneDir: { x: b.dir.x, z: b.dir.z }, coneSpread: 0.26 });
        }
        if (k >= 1) this._finishBrazierTopple(b);
      } else {
        b.hl = 0; b.sway = 0; b.hlMat.opacity = 0; b.hlRingMat.opacity = 0; b.bowlMat.emissiveIntensity = 0;
      }
    }
    // brazier point lights flicker
    for (let i = 0; i < this.brazierLights.length; i++) {
      const b = this.braziers[i], pl = this.brazierLights[i];
      const alive = b.state === 'upright' && i < (this._brazierLightCap ?? 4);
      const target = alive ? 3.8 : 0;
      pl.intensity = damp(pl.intensity, target, 4, dt) * (0.86 + 0.1 * Math.sin(t * 12 + i * 2.1) + 0.06 * Math.sin(t * 27 + i));
      pl.position.x = b.x0; pl.position.z = b.z0;
      pl.intensity += pk * 1.2 * (alive ? 1 : 0.3);
    }

    // ---- v4: hanging wall braziers flicker + their point lights breathe
    for (const tor of this.wallTorches) {
      const fl = 0.82 + 0.18 * Math.sin(t * 10.5 + tor.ph) + 0.08 * Math.sin(t * 24.1 + tor.ph * 2);
      for (const f of tor.flames) {
        const s = f.size * fl;
        f.sprite.visible = true;
        f.sprite.position.set(tor.x + Math.sin(t * 2.9 + f.ph) * 0.05, tor.y + f.size * 0.3, tor.z + Math.cos(t * 2.3 + f.ph) * 0.05);
        f.sprite.scale.set(s, s * 1.35, 1);
        f.mat.opacity = (f.inner ? 0.9 : 0.78) * fl;
        f.mat.rotation = Math.sin(t * 2.1 + f.ph) * 0.14;
      }
      tor.glowMat.opacity = (0.3 + 0.08 * Math.sin(t * 9 + tor.ph)) * (1 + pk * 0.3);
    }
    if (this.torchLights) {
      for (const tl of this.torchLights) {
        const k = this.quality === 'low' ? 0 : 1;
        tl.light.intensity = k * (3.0 + 0.6 * pk) * (0.86 + 0.12 * Math.sin(t * 11 + tl.torch.ph) + 0.06 * Math.sin(t * 26 + tl.torch.ph));
      }
    }
    if (this.glbWindows) {
      for (const w of this.glbWindows) {
        if (w.mat && w.mat.isMeshStandardMaterial) {
          w.mat.emissive.copy(this._colWinCool).lerp(this._colWinP2, pk);
          w.mat.emissiveIntensity = 0.72 + 0.34 * pk + 0.06 * Math.sin(t * 2.2 + w.a * 3);
        }
      }
    }

    // ---- fire zones
    for (const zone of this.fireZones) {
      if (!zone.active) continue;
      zone.t += dt;
      zone.dur -= dt;
      const k = clamp(zone.t / 0.35, 0, 1);
      if (zone.slot) zone.slot.mat.opacity = 0.42 * k * (0.86 + 0.14 * Math.sin(t * 8.3 + zone.x));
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
        if (zone.slot) { zone.slot.busy = false; zone.slot.mesh.visible = false; zone.slot.mat.opacity = 0; if (zone.slot.ring) { zone.slot.ring.visible = false; zone.slot.ringMat.opacity = 0; } }
        for (const s of zone.sprites) { s.busy = false; s.sprite.visible = false; }
        this.effects.dust(new THREE.Vector3(zone.x, 0.25, zone.z), { count: 5, spread: zone.r * 0.5, up: 0.5, size: 1.1, life: 0.8, alpha: 0.22, color: 0x55504a });
        this.emit('fire_expired', { zone });
      } else {
        fireCount++;
        fireFocus = zone;
      }
    }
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
    const baseI = fireFocus ? 9 : 3.2;
    this.fireLightIntensity = lerp(this.fireLightIntensity, baseI, 1 - Math.exp(-3 * dt));
    this.fireLight.position.set(lerp(this.fireLight.position.x, tx, 1 - Math.exp(-2.5 * dt)), ty, lerp(this.fireLight.position.z, tz, 1 - Math.exp(-2.5 * dt)));
    this.fireLight.intensity = this.fireLightIntensity * flick * (0.94 + 0.06 * Math.sin(t * 3 + fireCount));

    // ---- motes drift
    if (this.motes) {
      this.motes.rotation.y = t * 0.018;
      this.motes.position.y = Math.sin(t * 0.35) * 0.15;
    }
    // ---- rising embers + drifting ash
    this._updateAmbient(dt, t);
    // ---- god rays sway
    for (const r of this.godRays) {
      if (!r.mesh.visible) continue;
      r.mesh.rotation.z = Math.sin(t * 0.17 * r.sway + r.ph) * 0.1 + (r.ph % 2 ? 0.05 : -0.05);
      r.mat.opacity = r.base * (this._atmoRayK || 1) * (r.mesh.userData.extraRay ? 0.85 : 1) * (0.78 + 0.22 * Math.sin(t * 0.5 + r.ph)) * (1 + pk * 0.35);
      r.mat.color.copy(this._colRayCool).lerp(this._colRayP2, pk * 0.7);
    }
    // ---- seal rotating rune rings
    if (this.seal) {
      this.seal.rotation.z = t * 0.05;
      this.seal.material.opacity = 0.27 + 0.045 * Math.sin(t * 1.3) + 0.12 * pk;
    }
    if (this.sealInner) {
      this.sealInner.rotation.z = -t * 0.085;
      this.sealInner.material.opacity = 0.13 + 0.03 * Math.sin(t * 2.1 + 1) + 0.15 * pk;
    }
  }

  _updateAmbient(dt, t) {
    const upd = (cfg, lift, wobble, fall = false) => {
      if (!cfg) return;
      const { data, arr, count, maxY } = cfg;
      for (let i = 0; i < count; i++) {
        const p = data[i];
        p.y += p.vy * dt * (0.8 + 0.3 * Math.sin(t * 1.7 + p.ph));
        p.x += (p.vx + Math.sin(t * p.sp + p.ph) * wobble) * dt;
        p.z += (p.vz + Math.cos(t * p.sp * 0.8 + p.ph) * wobble) * dt;
        if (p.y > maxY) {
          p.y = 0.15; const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 15.2; p.x = Math.cos(a) * r; p.z = Math.sin(a) * r;
        } else if (p.y < 0.08) {
          // v3.1 ash fall: sink to the flagstones, then respawn high inside the shaft light
          p.y = fall ? maxY : 0.15; const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 15.2; p.x = Math.cos(a) * r; p.z = Math.sin(a) * r;
        }
        arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z;
      }
      cfg.pts.geometry.attributes.position.needsUpdate = true;
      if (cfg.noOpacity) return;
      cfg.pts.material.opacity = lift + 0.1 * Math.sin(t * 1.1);
    };
    upd(this.emberPts, 0.52 + this.phaseK * 0.24, 0.25);
    upd(this.ashPts, 0.42, 0.5);
    this.ashFall.noOpacity = true;      // its opacity is owned by setAtmosphereTier
    upd(this.ashFall, 0.46, 0.35, true);
  }
}
