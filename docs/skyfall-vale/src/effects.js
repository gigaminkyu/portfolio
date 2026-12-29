// Skyfall Vale — particle pools, shockwave rings, sword trail, wind streaks, screen shake
import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { makeSpark, makeSoftDisc } from './textures.js';

const P_VERT = /* glsl */`
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
varying vec3 vColor; varying float vAlpha;
void main(){
  vColor = aColor; vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (420.0 / max(-mv.z, 0.5));
  gl_Position = projectionMatrix * mv;
}`;
const P_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uMap;
varying vec3 vColor; varying float vAlpha;
void main(){
  vec4 t = texture2D(uMap, gl_PointCoord);
  if (t.a * vAlpha < 0.004) discard;
  gl_FragColor = vec4(vColor * t.rgb, t.a * vAlpha);
}`;

class ParticlePool {
  constructor(scene, max, map, additive) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: map } }, vertexShader: P_VERT, fragmentShader: P_FRAG,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, gravity = 0, drag = 0.6) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.life[i] = life; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1;
    this.grav[i] = gravity; this.drag[i] = drag;
  }
  update(dt) {
    const { pos, vel, life, maxLife, size, alpha, s0, s1, grav, drag } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { alpha[i] = 0; continue; }
      life[i] -= dt;
      if (life[i] <= 0) { alpha[i] = 0; continue; }
      const d = Math.exp(-drag[i] * dt);
      vel[i * 3] *= d; vel[i * 3 + 1] = vel[i * 3 + 1] * d + grav[i] * dt; vel[i * 3 + 2] *= d;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const k = 1 - life[i] / maxLife[i];
      size[i] = lerp(s0[i], s1[i], k);
      alpha[i] = Math.min(1, (life[i] / maxLife[i]) * 2.2) * (1 - k * k * 0.35);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true;
  }
}

const TRAIL_VERT = /* glsl */`
attribute float aAlpha; varying float vAlpha; varying vec2 vUv;
void main(){ vAlpha = aAlpha; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TRAIL_FRAG = /* glsl */`
precision highp float;
varying float vAlpha; varying vec2 vUv;
uniform vec3 uColor;
void main(){
  float edge = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
  gl_FragColor = vec4(uColor * (1.2 + vUv.y * 0.6), vAlpha * edge * 0.85);
}`;

export class Effects {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.sparks = new ParticlePool(scene, 420, makeSpark(), true);
    this.dust = new ParticlePool(scene, 320, makeSoftDisc('rgba(255,240,220,1)', 'rgba(255,240,220,0)', 64), false);
    this.shakeAmp = 0;
    this.shakeT = 0;

    // shockwave ring pool
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.82, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false; m.renderOrder = 9;
      scene.add(m);
      this.rings.push({ mesh: m, mat, t: 0, life: 0, r0: 1, r1: 10, active: false });
    }

    // sword trail ribbon (24 samples × 2 verts)
    this.trailN = 26;
    this.trailPts = []; // {base:Vector3, tip:Vector3, age:number}
    const tg = new THREE.BufferGeometry();
    this.trailPos = new Float32Array(this.trailN * 2 * 3);
    this.trailAlpha = new Float32Array(this.trailN * 2);
    const tuv = new Float32Array(this.trailN * 2 * 2);
    const tidx = [];
    for (let i = 0; i < this.trailN; i++) { tuv[i * 4] = 0; tuv[i * 4 + 1] = 0; tuv[i * 4 + 2] = 0; tuv[i * 4 + 3] = 1; }
    for (let i = 0; i < this.trailN - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; tidx.push(a, c, b, b, c, d); }
    tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('aAlpha', new THREE.BufferAttribute(this.trailAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('uv', new THREE.BufferAttribute(tuv, 2));
    tg.setIndex(tidx);
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.86, 0.6) } },
      vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.trailMesh = new THREE.Mesh(tg, this.trailMat);
    this.trailMesh.frustumCulled = false; this.trailMesh.renderOrder = 11;
    scene.add(this.trailMesh);

    // wind streaks (camera-space lines while gliding)
    this.streakN = 56;
    const sg = new THREE.BufferGeometry();
    this.streakPos = new Float32Array(this.streakN * 6);
    this.streakData = [];
    for (let i = 0; i < this.streakN; i++) this.streakData.push({ x: 0, y: 0, z: 0, len: 1 });
    this.resetStreaks(true);
    sg.setAttribute('position', new THREE.BufferAttribute(this.streakPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.streakMat = new THREE.LineBasicMaterial({ color: 0xfff4e0, transparent: true, opacity: 0.0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
    this.streaks = new THREE.LineSegments(sg, this.streakMat);
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 12;
    camera.add(this.streaks);
    this.streakActive = 0;
  }

  resetStreaks(randomZ = false) {
    for (const s of this.streakData) {
      const a = Math.random() * Math.PI * 2, r = 1.6 + Math.random() * 5.5;
      s.x = Math.cos(a) * r; s.y = Math.sin(a) * r * 0.7;
      s.z = randomZ ? -Math.random() * 42 : -42;
      s.len = 1.4 + Math.random() * 3.2;
    }
  }

  burst(pos, opts = {}) {
    const {
      count = 12, tex = 'spark', color = [1.0, 0.85, 0.55], speed = 6, up = 2, spread = 1,
      life = 0.5, s0 = 0.22, s1 = 0.02, gravity = -12, drag = 1.2, radius = 0.2,
    } = opts;
    const pool = tex === 'dust' ? this.dust : this.sparks;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.2) * Math.PI * 0.6;
      const sp = speed * (0.35 + Math.random() * 0.85);
      const vx = Math.cos(a) * Math.cos(e) * sp * spread;
      const vz = Math.sin(a) * Math.cos(e) * sp * spread;
      const vy = Math.sin(e) * sp + up * Math.random();
      const r = Math.random() * radius;
      const c = typeof color === 'function' ? color(Math.random()) : color;
      pool.spawn(pos.x + Math.cos(a) * r, pos.y + Math.random() * radius * 0.6, pos.z + Math.sin(a) * r,
        vx, vy, vz, life * (0.6 + Math.random() * 0.8), s0 * (0.6 + Math.random() * 0.8), s1, c[0], c[1], c[2], gravity, drag);
    }
  }

  ring(pos, opts = {}) {
    const { r0 = 0.6, r1 = 9, life = 0.55, color = 0xffe8b8 } = opts;
    const r = this.rings.find(x => !x.active) || this.rings[0];
    r.active = true; r.t = 0; r.life = life; r.r0 = r0; r.r1 = r1;
    r.mesh.position.copy(pos); r.mesh.visible = true;
    r.mat.color.set(color);
    return r;
  }

  shake(amount) { this.shakeAmp = Math.min(1.2, Math.max(this.shakeAmp, amount)); }

  trailPush(base, tip, width = 1) {
    this.trailPts.push({ base: base.clone(), tip: tip.clone(), age: 0, w: width });
    if (this.trailPts.length > this.trailN) this.trailPts.shift();
  }
  trailClear() { this.trailPts.length = 0; }

  update(dt, gliding = false, speedK = 0) {
    this.sparks.update(dt);
    this.dust.update(dt);

    // rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      const rad = lerp(r.r0, r.r1, 1 - Math.pow(1 - k, 2.2));
      r.mesh.scale.setScalar(rad);
      r.mesh.position.y += dt * 0.4;
      r.mat.opacity = (1 - k) * (1 - k) * 0.9;
      if (k >= 1) { r.active = false; r.mesh.visible = false; }
    }

    // sword trail
    const tp = this.trailPts;
    for (let i = tp.length - 1; i >= 0; i--) { tp[i].age += dt; if (tp[i].age > 0.22) tp.splice(i, 1); }
    const n = Math.min(tp.length, this.trailN);
    for (let i = 0; i < this.trailN; i++) {
      const p = tp[tp.length - 1 - Math.min(i, n - 1)];
      const alpha = i < n ? (1 - i / Math.max(1, n - 1)) * Math.max(0, 1 - (p ? p.age / 0.22 : 1)) : 0;
      if (p) {
        this.trailPos[i * 6] = p.base.x; this.trailPos[i * 6 + 1] = p.base.y; this.trailPos[i * 6 + 2] = p.base.z;
        this.trailPos[i * 6 + 3] = p.tip.x; this.trailPos[i * 6 + 4] = p.tip.y; this.trailPos[i * 6 + 5] = p.tip.z;
      }
      this.trailAlpha[i * 2] = alpha; this.trailAlpha[i * 2 + 1] = alpha;
    }
    this.trailMesh.geometry.attributes.position.needsUpdate = true;
    this.trailMesh.geometry.attributes.aAlpha.needsUpdate = true;
    this.trailMesh.visible = n > 1;

    // wind streaks
    const target = gliding ? clamp(speedK, 0, 1) : 0;
    this.streakActive = lerp(this.streakActive, target, 1 - Math.exp(-6 * dt));
    this.streakMat.opacity = this.streakActive * 0.42;
    this.streaks.visible = this.streakActive > 0.02;
    if (this.streaks.visible) {
      const spd = 30 + 34 * speedK;
      for (let i = 0; i < this.streakN; i++) {
        const s = this.streakData[i];
        s.z += spd * dt * this.streakActive;
        if (s.z > 1.5) { s.z = -44; const a = Math.random() * Math.PI * 2, r = 1.6 + Math.random() * 5.5; s.x = Math.cos(a) * r; s.y = Math.sin(a) * r * 0.7; s.len = 1.4 + Math.random() * 3.2; }
        this.streakPos[i * 6] = s.x; this.streakPos[i * 6 + 1] = s.y; this.streakPos[i * 6 + 2] = s.z;
        this.streakPos[i * 6 + 3] = s.x; this.streakPos[i * 6 + 4] = s.y; this.streakPos[i * 6 + 5] = s.z - s.len * (0.5 + speedK);
      }
      this.streaks.geometry.attributes.position.needsUpdate = true;
    }

    // screen shake decay
    if (this.shakeT !== undefined) this.shakeT += dt;
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 2.6);
  }

  shakeOffset(out) {
    if (this.shakeAmp <= 0.001) { out.set(0, 0, 0); return out; }
    const t = this.shakeT * 46;
    out.set(Math.sin(t * 1.3) * Math.cos(t * 0.7), Math.sin(t * 1.7 + 1.2), 0).multiplyScalar(this.shakeAmp * 0.32);
    return out;
  }
}
