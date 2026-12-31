// TALISMAN: ASHES OF JOSEON — particles, rain, confetti, slash trails, telegraphs, light pillars, shockwave rings
import * as THREE from 'three';
import { clamp, lerp, TAU, mulberry32 } from './util.js';
import { makeSpark, makeSmoke, makeTalisman, makeLeafMask, makeGlow, makeFlame } from './textures.js';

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
      if (pos[i * 3 + 1] < 0.02) { pos[i * 3 + 1] = 0.02; vel[i * 3 + 1] *= -0.2; }
      const k = 1 - life[i] / maxLife[i];
      size[i] = lerp(s0[i], s1[i], k);
      alpha[i] = Math.min(1, (life[i] / maxLife[i]) * 2.2) * (1 - k * k * 0.35);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true;
  }
}

// ── instanced paper/leaf confetti ──
class ConfettiPool {
  constructor(scene, tex, max) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, toneMapped: true }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.d = [];
    for (let i = 0; i < max; i++) this.d.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, life: 0, maxLife: 1, w: 0.16, h: 0.32, g: -2.2, drag: 1.2, flutter: 0, seed: 0 });
    this.cursor = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();
  }
  spawn(o) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    const d = this.d[i];
    Object.assign(d, { on: true, rx: Math.random() * TAU, ry: Math.random() * TAU, rz: Math.random() * TAU, wx: (Math.random() - 0.5) * 9, wy: (Math.random() - 0.5) * 9, wz: (Math.random() - 0.5) * 9, maxLife: o.life, life: o.life, seed: Math.random() * 10 }, o);
    d.vx ??= 0; d.vy ??= 0; d.vz ??= 0;
    this._c.setRGB(d.cr ?? 1, d.cg ?? 1, d.cb ?? 1);
    this.mesh.setColorAt(i, this._c);
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt, time) {
    const { d, _m, _q, _e, _v, _s } = this;
    for (let i = 0; i < this.max; i++) {
      const p = d[i];
      if (!p.on) { _s.set(0, 0, 0); _m.compose(_v.set(0, -50, 0), _q.identity(), _s); this.mesh.setMatrixAt(i, _m); continue; }
      p.life -= dt;
      if (p.life <= 0) { p.on = false; _s.set(0, 0, 0); _m.compose(_v.set(0, -50, 0), _q.identity(), _s); this.mesh.setMatrixAt(i, _m); continue; }
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr + p.g * dt;
      if (p.flutter) { p.vx += Math.sin(time * 2.7 + p.seed) * p.flutter * dt * 6; p.vz += Math.cos(time * 2.1 + p.seed * 1.7) * p.flutter * dt * 6; p.vy += Math.sin(time * 3.3 + p.seed) * p.flutter * dt * 4; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.03) { p.y = 0.03; p.vy = 0; p.vx *= 0.6; p.vz *= 0.6; p.wx *= 0.3; p.wz *= 0.3; }
      p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
      const k = clamp(p.life / p.maxLife, 0, 1);
      const sc = Math.min(1, k * 4);
      _e.set(p.rx, p.ry, p.rz); _q.setFromEuler(_e);
      _s.set(p.w * sc, p.h * sc, 1);
      _m.compose(_v.set(p.x, p.y, p.z), _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ── slash ribbon trail ──
const TRAIL_VERT = /* glsl */`
attribute float aAlpha; attribute float aSide;
varying float vAlpha; varying float vSide;
void main(){ vAlpha = aAlpha; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TRAIL_FRAG = /* glsl */`
precision highp float;
varying float vAlpha; varying float vSide;
uniform vec3 uCore; uniform vec3 uEdge;
void main(){
  float edge = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
  vec3 col = mix(uEdge, uCore, pow(edge, 2.0));
  gl_FragColor = vec4(col * (1.0 + edge * 0.8), vAlpha * edge);
}`;

class Trail {
  constructor(scene, maxSamples, life, core, edge) {
    this.max = maxSamples; this.life = life;
    this.samples = [];
    this.pos = new Float32Array(maxSamples * 2 * 3);
    this.alpha = new Float32Array(maxSamples * 2);
    this.side = new Float32Array(maxSamples * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < maxSamples - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uCore: { value: new THREE.Color(core) }, uEdge: { value: new THREE.Color(edge) } },
      vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
    scene.add(this.mesh);
    this.geo = g; this.active = false;
  }
  begin() { this.samples.length = 0; this.active = true; }
  add(base, tip, time) {
    this.samples.push({ bx: base.x, by: base.y, bz: base.z, tx: tip.x, ty: tip.y, tz: tip.z, t: time });
    if (this.samples.length > this.max) this.samples.shift();
  }
  update(dt, time) {
    while (this.samples.length && time - this.samples[0].t > this.life) this.samples.shift();
    const n = this.samples.length;
    if (!n) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    for (let i = 0; i < this.max; i++) {
      const s = this.samples[Math.min(i, n - 1)];
      const age = clamp((time - s.t) / this.life, 0, 1);
      const al = (1 - age) * (1 - age);
      this.pos[i * 6] = s.bx; this.pos[i * 6 + 1] = s.by; this.pos[i * 6 + 2] = s.bz;
      this.pos[i * 6 + 3] = s.tx; this.pos[i * 6 + 4] = s.ty; this.pos[i * 6 + 5] = s.tz;
      this.alpha[i * 2] = al * 0.55; this.alpha[i * 2 + 1] = al;
      this.side[i * 2] = -1; this.side[i * 2 + 1] = 1;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aSide.needsUpdate = true;
  }
}

// ── telegraph shaders ──
const TELE_VERT = `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TELE_FRAG_CIRCLE = /* glsl */`
precision highp float;
varying vec2 vP; uniform float uR; uniform float uProg; uniform float uAlpha; uniform float uTime; uniform vec3 uCol;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main(){
  float r = length(vP);
  float d = r / uR;
  if (d > 1.02) discard;
  float ring = smoothstep(0.90, 0.95, d) * (1.0 - smoothstep(0.99, 1.03, d));
  float ring2 = smoothstep(0.74, 0.77, d) * (1.0 - smoothstep(0.79, 0.83, d)) * 0.5;
  float fill = (1.0 - smoothstep(uProg * 0.98 - 0.04, uProg * 0.98, d)) * 0.26;
  float edgeFill = (1.0 - smoothstep(0.0, 0.05, abs(d - uProg * 0.98))) * 0.55;
  float ang = atan(vP.y, vP.x);
  float ticks = step(0.86, fract(ang * 3.8197 + uTime * 0.25)) * smoothstep(0.5, 0.56, d) * (1.0 - smoothstep(0.7, 0.74, d)) * 0.55;
  float pulse = 0.72 + 0.28 * sin(uTime * 16.0);
  float a = (ring * pulse + ring2 + fill + edgeFill + ticks) * uAlpha;
  gl_FragColor = vec4(uCol * (0.82 + ring * 0.30), clamp(a * 0.9, 0.0, 1.0));
}`;
const TELE_FRAG_CONE = /* glsl */`
precision highp float;
varying vec2 vP; uniform float uR; uniform float uProg; uniform float uAlpha; uniform float uTime; uniform float uArc; uniform vec3 uCol;
void main(){
  float r = length(vP);
  float d = r / uR;
  if (d > 1.0) discard;
  float ang = atan(vP.x, vP.y);
  if (abs(ang) > uArc * 0.5 * 1.02) discard;
  float angN = abs(ang) / (uArc * 0.5);
  float border = max(smoothstep(0.93, 0.975, d), smoothstep(0.90, 0.96, angN));
  float fill = (1.0 - smoothstep(uProg * 0.98 - 0.05, uProg * 0.98, d)) * 0.36 * (1.0 - smoothstep(0.88, 0.99, angN));
  float front = (1.0 - smoothstep(0.0, 0.05, abs(d - uProg * 0.98))) * 0.65 * (1.0 - smoothstep(0.9, 0.99, angN));
  float rays = step(0.72, fract(angN * 6.0 + 0.5)) * 0.16 * (1.0 - smoothstep(0.2, 0.95, d));
  float pulse = 0.72 + 0.28 * sin(uTime * 16.0);
  float a = (border * pulse + fill + front + rays) * uAlpha;
  gl_FragColor = vec4(uCol * 0.85, clamp(a * 0.9, 0.0, 1.0));
}`;
const TELE_FRAG_LINE = /* glsl */`
precision highp float;
varying vec2 vP; uniform float uLen; uniform float uW; uniform float uProg; uniform float uAlpha; uniform float uTime; uniform vec3 uCol;
void main(){
  float z = vP.y; float x = abs(vP.x);
  if (z < 0.0 || z > uLen || x > uW * 0.5) discard;
  float zn = z / uLen, xn = x / (uW * 0.5);
  float border = max(smoothstep(0.86, 0.95, xn), max(smoothstep(0.0, 0.012, 1.0 - zn), smoothstep(0.965, 0.99, zn)));
  float fill = (1.0 - smoothstep(uProg * uLen - 0.25, uProg * uLen, z)) * 0.32;
  float front = (1.0 - smoothstep(0.0, 0.22, abs(z - uProg * uLen))) * 0.55;
  float chev = step(0.82, fract(zn * 14.0 - abs(xn) * 0.6 - uTime * 2.2)) * 0.18 * fill * 3.0;
  float pulse = 0.72 + 0.28 * sin(uTime * 16.0);
  float a = (border * pulse + fill + front + chev) * uAlpha;
  gl_FragColor = vec4(uCol * 0.85, clamp(a * 0.9, 0.0, 1.0));
}`;

const BURN_FRAG = /* glsl */`
precision highp float;
varying vec2 vP; uniform float uR; uniform float uAlpha; uniform float uTime; uniform vec3 uCol;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<3;i++){ v+=a*vn(p); p=p*2.07+11.3; a*=0.5; } return v; }
void main(){
  float d = length(vP) / uR;
  if (d > 1.0) discard;
  float n = fbm(vP * 2.3 + vec2(uTime * 0.6, -uTime * 0.4));
  float n2 = fbm(vP * 5.1 - vec2(uTime * 0.9, uTime * 0.5));
  float ring = smoothstep(0.82, 0.94, d) * (1.0 - smoothstep(0.96, 1.0, d));
  float ember = smoothstep(0.50, 0.78, n * 0.65 + n2 * 0.5) * (1.0 - d * 0.7);
  float a = (ember * 0.85 + ring * 0.55) * uAlpha;
  vec3 col = mix(uCol, vec3(1.0, 0.82, 0.35), ember * 0.6);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}`;

const BEAM_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BEAM_FRAG = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec3 uCol; uniform float uAlpha; uniform float uTime;
void main(){
  float a = pow(vUv.y, 1.6) * (0.55 + 0.45 * sin(vUv.y * 40.0 - uTime * 5.0)) * uAlpha;
  a *= 0.55 + 0.45 * sin(vUv.x * 3.14159);
  gl_FragColor = vec4(uCol, clamp(a, 0.0, 1.0));
}`;

const DRAWS_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DRAWS_FRAG = /* glsl */`
precision highp float; varying vec2 vUv; uniform float uAlpha; uniform float uTime; uniform vec3 uCol;
void main(){
  float core = 1.0 - smoothstep(0.0, 0.5, abs(vUv.y - 0.5));
  float edge = 1.0 - smoothstep(0.28, 0.5, abs(vUv.y - 0.5));
  float streak = 0.75 + 0.25 * sin(vUv.x * 90.0 - uTime * 40.0);
  float fade = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
  vec3 col = mix(uCol, vec3(1.0, 0.94, 0.9), pow(core, 5.0));
  float a = (edge * 0.75 + pow(core, 5.0) * 0.9) * streak * fade * uAlpha;
  gl_FragColor = vec4(col * 1.4, clamp(a, 0.0, 1.0));
}`;

export class Effects {
  constructor(scene, camera, world) {
    this.scene = scene; this.camera = camera; this.world = world;
    this.sparks = new ParticlePool(scene, 520, makeSpark(), true);
    this.embers = new ParticlePool(scene, 360, makeSpark(), true);
    this.smoke = new ParticlePool(scene, 320, makeSmoke(), false);
    this.fire = new ParticlePool(scene, 260, makeSpark(), true);
    this.shakeAmp = 0; this.shakeT = 0; this.shakeDur = 0.25;
    this.time = 0;

    // confetti
    this.talismans = new ConfettiPool(scene, makeTalisman(5), 70);
    this.leaves = new ConfettiPool(scene, makeLeafMask(), 90);

    // shockwave rings
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.84, 1.0, 48); ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe0c0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
      const m = new THREE.Mesh(ringGeo, mat); m.visible = false; m.renderOrder = 9;
      scene.add(m);
      this.rings.push({ mesh: m, mat, t: 0, life: 0, r0: 1, r1: 10, active: false, a: 1 });
    }
    // flash sprites
    this.flashes = [];
    const glowTex = makeGlow(128, 'rgba(255,255,255,1)', 'rgba(255,255,255,0.4)');
    this.glowTex = glowTex;
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(mat); sp.visible = false; scene.add(sp);
      this.flashes.push({ sp, mat, t: 0, life: 0, active: false, s0: 1, s1: 2 });
    }
    // afterimages (upright talisman ghosts)
    this.afterimgs = [];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.talismans.mesh.material.map, transparent: true, opacity: 0, color: 0xff4a3a, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.9), mat);
      m.visible = false; m.renderOrder = 7; scene.add(m);
      this.afterimgs.push({ mesh: m, mat, t: 0, life: 0, active: false });
    }

    // slash trail (player sword)
    this.trail = new Trail(scene, 30, 0.17, 0xfff0e0, 0xff2030);
    // spirit draw slash (long, lingers 0.75 s)
    this.drawSlash = { mesh: null, mat: null, t: 0, life: 0.8, active: false };
    {
      const g = new THREE.PlaneGeometry(1, 1, 1, 1);
      const mat = new THREE.ShaderMaterial({ uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 }, uCol: { value: new THREE.Color(0xff2638) } }, vertexShader: DRAWS_VERT, fragmentShader: DRAWS_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(g, mat); m.visible = false; m.renderOrder = 9;
      scene.add(m);
      this.drawSlash = { mesh: m, mat, t: 0, life: 0.8, active: false };
    }

    // lightning chain lines
    this.bolts = [];
    for (let i = 0; i < 6; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xc9a8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.Line(geo, mat); line.visible = false; line.frustumCulled = false; scene.add(line);
      this.bolts.push({ line, mat, geo, t: 0, life: 0, active: false });
    }

    // soul wisps (homing sprites)
    this.wisps = [];
    for (let i = 0; i < 30; i++) {
      const mat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffc060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(mat); sp.visible = false; scene.add(sp);
      this.wisps.push({ sp, mat, active: false, x: 0, y: 0, z: 0, t: 0, delay: 0, speed: 0, size: 0.5 });
    }

    // telegraph / decal containers
    this.telegraphs = [];
    this.decals = [];
    this.pillars = [];

    // rain (line segments)
    this.rainN = 640;
    const rp = new Float32Array(this.rainN * 2 * 3);
    this.rainPos = rp;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xa8c0f0, transparent: true, opacity: 0.30, depthWrite: false, fog: false }));
    this.rain.frustumCulled = false; this.rain.renderOrder = 5;
    scene.add(this.rain);
    this.drops = [];
    for (let i = 0; i < this.rainN; i++) this.drops.push({ x: (Math.random() - 0.5) * 44, y: Math.random() * 18, z: (Math.random() - 0.5) * 44, sp: 22 + Math.random() * 10, len: 0.7 + Math.random() * 0.7 });

    // ambient spawn meters
    this.leafAcc = 0; this.talAcc = 0; this.emberAcc = 0;
    this.focus = new THREE.Vector3(0, 0, 0);
    this.lowFx = false;
  }

  lowFxMode(on) { this.lowFx = on; }

  shake(amp, dur = 0.25) {
    if (amp > this.shakeAmp) { this.shakeAmp = amp; this.shakeT = 0; this.shakeDur = dur; }
  }
  shakeOffset(time) {
    if (this.shakeAmp <= 0) return { x: 0, y: 0, a: 0 };
    return { x: Math.sin(time * 71) * this.shakeAmp, y: Math.cos(time * 57) * this.shakeAmp * 0.7, a: 0 };
  }

  // ── spawners ──
  hitSparks(x, y, z, nx, nz, count = 14, color = [1.0, 0.72, 0.36], power = 7) {
    for (let i = 0; i < count; i++) {
      const a = Math.atan2(nx, nz) + (Math.random() - 0.5) * 2.4;
      const s = power * (0.4 + Math.random() * 0.9);
      this.sparks.spawn(x, y + (Math.random() - 0.5) * 0.4, z, Math.sin(a) * s, 1.5 + Math.random() * 4, Math.cos(a) * s, 0.25 + Math.random() * 0.3, 7 + Math.random() * 6, 1.5, color[0], color[1], color[2], -14, 1.6);
    }
  }
  emberBurst(x, y, z, count = 20, color = [1.0, 0.55, 0.2], power = 4.5, up = 3.5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, s = power * (0.3 + Math.random());
      this.embers.spawn(x, y + Math.random() * 0.3, z, Math.sin(a) * s, up * (0.4 + Math.random()), Math.cos(a) * s, 0.5 + Math.random() * 0.7, 6 + Math.random() * 5, 1.2, color[0], color[1], color[2], -3.5, 1.1);
    }
  }
  fireBurst(x, y, z, radius = 2.6, count = 46) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * radius;
      this.fire.spawn(x + Math.cos(a) * r, 0.15 + Math.random() * 0.5, z + Math.sin(a) * r, Math.cos(a) * 0.8, 2.2 + Math.random() * 4.5, Math.sin(a) * 0.8, 0.4 + Math.random() * 0.6, 10 + Math.random() * 9, 2.5, 1.0, 0.50 + Math.random() * 0.3, 0.16, 2.5, 1.4);
    }
    for (let i = 0; i < count / 2; i++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * radius;
      this.smoke.spawn(x + Math.cos(a) * r, 0.4 + Math.random() * 0.8, z + Math.sin(a) * r, Math.cos(a) * 0.8, 1.2 + Math.random() * 1.2, Math.sin(a) * 0.8, 0.7 + Math.random() * 0.7, 16, 40, 0.10, 0.08, 0.12, 0, 1.2);
    }
  }
  smokePuff(x, y, z, count = 8, color = [0.55, 0.5, 0.85], size = 26, power = 1.6) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, s = power * Math.random();
      this.smoke.spawn(x + (Math.random() - 0.5) * 0.8, y + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.8, Math.sin(a) * s, 0.5 + Math.random() * 1.2, Math.cos(a) * s, 0.6 + Math.random() * 0.7, size * 0.6, size * 1.5, color[0], color[1], color[2], 0, 1.4);
    }
  }
  talismanScraps(x, y, z, count = 12, power = 4.0, spread = 0.4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, s = power * (0.35 + Math.random());
      this.talismans.spawn({ x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, z: z + (Math.random() - 0.5) * spread, vx: Math.sin(a) * s, vy: 1.5 + Math.random() * 3.5, vz: Math.cos(a) * s, life: 1.2 + Math.random() * 0.9, w: 0.085, h: 0.17, g: -2.6, drag: 1.6, flutter: 0.5, cr: 1, cg: 0.92, cb: 0.72 });
    }
  }
  leafBurst(x, z, count = 10, power = 3.2) {
    const cols = [[0.95, 0.22, 0.14], [0.85, 0.12, 0.10], [0.98, 0.42, 0.16], [0.72, 0.1, 0.1]];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, s = power * (0.4 + Math.random());
      const cc = cols[Math.floor(Math.random() * cols.length)];
      this.leaves.spawn({ x: x + (Math.random() - 0.5) * 1.2, y: 0.2 + Math.random() * 0.4, z: z + (Math.random() - 0.5) * 1.2, vx: Math.sin(a) * s, vy: 1.2 + Math.random() * 2.6, vz: Math.cos(a) * s, life: 1.6 + Math.random() * 1.2, w: 0.20, h: 0.20, g: -1.6, drag: 1.5, flutter: 0.8, cr: cc[0], cg: cc[1], cb: cc[2] });
    }
  }
  ring(x, y, z, r0, r1, life, color = 0xffd9a8, alpha = 0.9) {
    const r = this.rings.find((q) => !q.active) || this.rings[0];
    r.active = true; r.t = 0; r.life = life; r.r0 = r0; r.r1 = r1; r.a = alpha;
    r.mesh.visible = true; r.mesh.position.set(x, y, z); r.mat.color.set(color); r.mat.opacity = alpha;
  }
  flash(x, y, z, color = 0xffe0b0, size = 2.5, life = 0.16) {
    const f = this.flashes.find((q) => !q.active) || this.flashes[0];
    f.active = true; f.t = 0; f.life = life; f.s0 = size * 0.55; f.s1 = size;
    f.sp.visible = true; f.sp.position.set(x, y, z); f.mat.color.set(color); f.mat.opacity = 0.95;
  }
  afterimage(x, z, life = 0.42, yaw = 0, color = 0xff4a3a, scale = 1) {
    const a = this.afterimgs.find((q) => !q.active) || this.afterimgs[0];
    a.active = true; a.t = 0; a.life = life;
    a.mesh.visible = true; a.mesh.position.set(x, 1.05 * scale, z);
    a.mesh.rotation.set(0, yaw + Math.PI, 0.0);
    a.mesh.scale.setScalar(scale);
    a.mat.color.set(color); a.mat.opacity = 0.85;
  }
  lightning(ax, ay, az, bx, by, bz, life = 0.22) {
    const b = this.bolts.find((q) => !q.active) || this.bolts[0];
    b.active = true; b.t = 0; b.life = life;
    const pos = b.geo.attributes.position;
    const n = pos.count;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const j = (i === 0 || i === n - 1) ? 0 : (Math.random() - 0.5) * 0.7;
      pos.setXYZ(i, lerp(ax, bx, t) + j, lerp(ay, by, t) + (i === 0 ? 0 : Math.random() * 0.4), lerp(az, bz, t) + j);
    }
    pos.needsUpdate = true;
    b.line.visible = true; b.mat.opacity = 1;
  }
  spawnSouls(x, y, z, count = 6) {
    for (let i = 0; i < count; i++) {
      const w = this.wisps.find((q) => !q.active); if (!w) return;
      w.active = true; w.x = x + (Math.random() - 0.5) * 0.6; w.y = y + Math.random() * 0.6; w.z = z + (Math.random() - 0.5) * 0.6;
      w.t = 0; w.delay = i * 0.055; w.speed = 5.5 + Math.random() * 3; w.size = 0.32 + Math.random() * 0.22;
      w.sp.visible = true; w.sp.position.set(w.x, w.y, w.z); w.mat.opacity = 0.95; w.sp.scale.setScalar(w.size);
      w.mat.color.set(Math.random() < 0.5 ? 0xffc060 : 0xff8a3a);
    }
  }

  // ── telegraphs ──
  telegraphCircle(x, z, radius, dur, color = [0.86, 0.09, 0.11]) {
    return this._makeTelegraph(new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2), TELE_FRAG_CIRCLE, { uR: radius, uProg: 0, uAlpha: 0.95, uTime: 0, uCol: new THREE.Color(...color) }, x, z, dur);
  }
  telegraphCone(x, z, yaw, radius, arc, dur, color = [0.92, 0.24, 0.08]) {
    const g = new THREE.RingGeometry(0.12, radius, 28, 1, -arc / 2, arc);
    g.rotateX(-Math.PI / 2); g.rotateY(-Math.PI / 2);
    // geometry is authored around +Z with theta mapping to yaw; rotate ring so theta spans around +Z
    const t = this._makeTelegraph(g, TELE_FRAG_CONE, { uR: radius, uProg: 0, uAlpha: 0.95, uTime: 0, uArc: arc, uCol: new THREE.Color(...color) }, x, z, dur);
    t.mesh.rotation.y = yaw;
    return t;
  }
  telegraphLine(x, z, yaw, len, width, dur, color = [0.86, 0.12, 0.10]) {
    const g = new THREE.PlaneGeometry(width, len); g.rotateX(-Math.PI / 2); g.translate(0, 0, len / 2);
    // local x = width (across), local z in [0, len] along the charge direction (+Z)
    const t = this._makeTelegraph(g, TELE_FRAG_LINE, { uLen: len, uW: width, uProg: 0, uAlpha: 0.95, uTime: 0, uCol: new THREE.Color(...color) }, x, z, dur);
    t.mesh.rotation.y = yaw;
    return t;
  }
  _makeTelegraph(geo, frag, uniforms, x, z, dur) {
    for (const k in uniforms) if (!(uniforms[k] && typeof uniforms[k] === 'object' && 'value' in uniforms[k])) uniforms[k] = { value: uniforms[k] };
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: TELE_VERT, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.06, z); mesh.renderOrder = 6; mesh.frustumCulled = false;
    this.scene.add(mesh);
    const t = { mesh, mat, dur, age: 0, done: false, update(dt, time) { this.age += dt; const p = clamp(this.age / this.dur, 0, 1); mat.uniforms.uProg.value = p; mat.uniforms.uTime.value = time; mat.uniforms.uAlpha.value = 0.95; if (this.age >= this.dur) { this.done = true; } }, dispose() { this.scene ? null : null; mesh.parent && mesh.parent.remove(mesh); geo.dispose(); mat.dispose(); } };
    this.telegraphs.push(t);
    return t;
  }
  burnDecal(x, z, radius, life, color = [1.0, 0.30, 0.10]) {
    const geo = new THREE.CircleGeometry(radius, 36).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({ uniforms: { uR: { value: radius }, uAlpha: { value: 1 }, uTime: { value: 0 }, uCol: { value: new THREE.Color(...color) } }, vertexShader: TELE_VERT, fragmentShader: BURN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.045, z); mesh.renderOrder = 5;
    this.scene.add(mesh);
    const d = { mesh, mat, age: 0, life, update(dt, time) { this.age += dt; mat.uniforms.uTime.value = time; const k = this.age / this.life; mat.uniforms.uAlpha.value = k < 0.8 ? 1 : Math.max(0, 1 - (k - 0.8) / 0.2); if (this.age >= this.life) this.done = true; }, dispose() { mesh.parent && mesh.parent.remove(mesh); geo.dispose(); mat.dispose(); } };
    this.decals.push(d);
    return d;
  }

  // ── loot light pillar ──
  makePillar(color, height = 5.5) {
    const g = new THREE.Group();
    const beamMat = new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color(color) }, uAlpha: { value: 0.85 }, uTime: { value: 0 } }, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.30, height, 12, 1, true), beamMat);
    beam.position.y = height / 2; beam.renderOrder = 6;
    g.add(beam);
    const beam2 = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, height, 8, 1, true), beamMat.clone());
    beam2.position.y = height / 2; beam2.renderOrder = 6; beam2.material.uniforms.uAlpha.value = 1.0;
    g.add(beam2);
    const ringGeo = new THREE.RingGeometry(0.55, 0.72, 28); ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.05; g.add(ring);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(2.6, 2.6, 1); glow.position.y = 0.5; g.add(glow);
    this.scene.add(g);
    const handle = {
      group: g, beam, beam2, ring, glow, color,
      update(dt, time, k = 1) {
        beamMat.uniforms.uTime.value = time; beamMat.uniforms.uAlpha.value = 0.75 * k;
        beam2.material.uniforms.uTime.value = time; beam2.material.uniforms.uAlpha.value = 0.95 * k;
        const p = 1 + 0.12 * Math.sin(time * 4.2);
        ring.scale.setScalar(p); ringMat.opacity = 0.7 * k * (0.8 + 0.2 * Math.sin(time * 5));
        glow.material.opacity = 0.45 * k;
      },
      dispose() { g.parent && g.parent.remove(g); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); },
    };
    this.pillars.push(handle);
    return handle;
  }

  // ── spirit draw slash ribbon ──
  castDrawSlash(ax, az, bx, bz, width = 0.62, life = 0.82) {
    const d = this.drawSlash;
    d.active = true; d.t = 0; d.life = life;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    const m = d.mesh;
    m.visible = true;
    m.rotation.order = 'YXZ';
    m.rotation.set(-Math.PI / 2, Math.atan2(-dz, dx), 0);
    m.scale.set(len, width, 1);
    m.position.set(ax + dx / 2, 1.02, az + dz / 2);
    d.mat.uniforms.uAlpha.value = 1;
    d.mat.uniforms.uCol.value.set(0xff2638);
  }

  // ambient + simulation
  update(dt, time, focus, playerPos) {
    this.time = time;
    if (focus) this.focus.copy(focus);
    if (!this.lowFx) {
      this.sparks.update(dt); this.embers.update(dt); this.smoke.update(dt); this.fire.update(dt);
      this.talismans.update(dt, time); this.leaves.update(dt, time);
    }
    // trails
    this.trail.update(dt, time);
    // draw slash
    {
      const d = this.drawSlash;
      if (d.active) {
        d.t += dt;
        const k = d.t / d.life;
        if (k >= 1) { d.active = false; d.mesh.visible = false; }
        else {
          const fade = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
          d.mat.uniforms.uAlpha.value = 0.25 + fade * 1.15;
          d.mat.uniforms.uTime.value = time;
        }
      }
    }
    // rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt; const k = r.t / r.life;
      if (k >= 1) { r.active = false; r.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 2.2);
      const rad = lerp(r.r0, r.r1, e);
      r.mesh.scale.set(rad, 1, rad);
      r.mat.opacity = r.a * (1 - k) * (1 - k * 0.4);
    }
    // flashes
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt; const k = f.t / f.life;
      if (k >= 1) { f.active = false; f.sp.visible = false; continue; }
      const s = lerp(f.s0, f.s1, 1 - Math.pow(1 - k, 2));
      f.sp.scale.set(s, s, 1); f.mat.opacity = 0.95 * (1 - k);
    }
    // afterimages
    for (const a of this.afterimgs) {
      if (!a.active) continue;
      a.t += dt; const k = a.t / a.life;
      if (k >= 1) { a.active = false; a.mesh.visible = false; continue; }
      a.mat.opacity = 0.8 * (1 - k);
      a.mesh.position.y = 1.05 - k * 0.12;
    }
    // bolts
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.t += dt; const k = b.t / b.life;
      if (k >= 1) { b.active = false; b.line.visible = false; continue; }
      b.mat.opacity = 1 - k;
    }
    // wisps
    for (const w of this.wisps) {
      if (!w.active) continue;
      if (w.delay > 0) { w.delay -= dt; continue; }
      w.t += dt;
      const tx = playerPos ? playerPos.x : 0, ty = 1.2, tz = playerPos ? playerPos.z : 0;
      const dx = tx - w.x, dy = ty - w.y, dz = tz - w.z, d = Math.hypot(dx, dy, dz) || 1;
      const v = w.speed * (1 + w.t * 5);
      if (d < 0.5 || w.t > 1.4) { w.active = false; w.sp.visible = false; continue; }
      w.x += (dx / d) * v * dt; w.y += (dy / d) * v * dt; w.z += (dz / d) * v * dt;
      w.sp.position.set(w.x, w.y, w.z);
      w.sp.scale.setScalar(w.size * (0.8 + 0.3 * Math.sin(w.t * 22)));
    }
    // telegraphs / decals
    for (const t of this.telegraphs) if (!t.done) t.update(dt, time);
    for (let i = this.telegraphs.length - 1; i >= 0; i--) if (this.telegraphs[i].done) { this.telegraphs[i].dispose(); this.telegraphs.splice(i, 1); }
    for (const d of this.decals) if (!d.done) d.update(dt, time);
    for (let i = this.decals.length - 1; i >= 0; i--) if (this.decals[i].done) { this.decals[i].dispose(); this.decals.splice(i, 1); }
    for (const p of this.pillars) if (p.group.parent) p.update(dt, time, p._k ?? 1);

    // shake decay
    if (this.shakeAmp > 0) { this.shakeT += dt; if (this.shakeT >= this.shakeDur) this.shakeAmp = 0; else this.shakeAmp *= Math.exp(-6 * dt); }

    if (this.lowFx) return;
    // ── rain ──
    {
      const arr = this.rainPos; const fx = this.focus.x, fz = this.focus.z;
      for (let i = 0; i < this.rainN; i++) {
        const d = this.drops[i];
        d.y -= d.sp * dt; d.x -= 2.2 * dt; d.z += 0.8 * dt;
        if (d.y < 0) { d.y += 18; d.x = fx + (Math.random() - 0.5) * 46; d.z = fz + (Math.random() - 0.5) * 46; }
        if (d.x < fx - 24) d.x += 48; else if (d.x > fx + 24) d.x -= 48;
        if (d.z < fz - 24) d.z += 48; else if (d.z > fz + 24) d.z -= 48;
        const k = i * 6;
        arr[k] = d.x; arr[k + 1] = d.y; arr[k + 2] = d.z;
        arr[k + 3] = d.x + 0.07; arr[k + 4] = d.y + d.len; arr[k + 5] = d.z - 0.02;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    // ── ambient falling leaves, floating talismans, brazier embers ──
    this.leafAcc += dt * 9;
    while (this.leafAcc > 1) {
      this.leafAcc -= 1;
      const cols = [[0.9, 0.2, 0.13], [0.8, 0.11, 0.1], [0.95, 0.36, 0.14]];
      const cc = cols[Math.floor(Math.random() * cols.length)];
      this.leaves.spawn({ x: -18 + Math.random() * 36, y: 8 + Math.random() * 5, z: -18 + Math.random() * 36, vx: -0.7 + (Math.random() - 0.5) * 0.5, vy: -1.2 - Math.random() * 0.7, vz: 0.4 + (Math.random() - 0.5) * 0.4, life: 9 + Math.random() * 4, w: 0.20, h: 0.20, g: -0.2, drag: 0.6, flutter: 0.9, cr: cc[0], cg: cc[1], cb: cc[2] });
    }
    this.talAcc += dt * 0.85;
    while (this.talAcc > 1) {
      this.talAcc -= 1;
      this.talismans.spawn({ x: -16 + Math.random() * 32, y: 6 + Math.random() * 4, z: -16 + Math.random() * 32, vx: -0.8 + (Math.random() - 0.5) * 0.7, vy: -0.75 - Math.random() * 0.5, vz: 0.5 + (Math.random() - 0.5) * 0.6, life: 8 + Math.random() * 3, w: 0.13, h: 0.28, g: -0.1, drag: 0.5, flutter: 1.1, cr: 1, cg: 0.95, cb: 0.78 });
    }
    // ambient brazier embers: small crisp sparks (0.5-0.85 units) that shrink as they rise. The old spawn size
    // (4-8 units, 26/s) drew a permanent 100 px yellow blob over every brazier in the live loop; the flash pools
    // (hitSparks / fireBurst) keep their big pop-and-shrink look for impact frames only.
    this.emberAcc += dt * 22;
    while (this.emberAcc > 1) {
      this.emberAcc -= 1;
      const bs = this.world && this.world.braziers;
      if (bs && bs.length) {
        const b = bs[Math.floor(Math.random() * bs.length)];
        this.embers.spawn(b.x + (Math.random() - 0.5) * 0.45, 1.3 + Math.random() * 0.3, b.z + (Math.random() - 0.5) * 0.45, (Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 2.2, (Math.random() - 0.5) * 0.8, 1.1 + Math.random() * 1.2, 0.5 + Math.random() * 0.35, 0.16, 1.0, 0.55 + Math.random() * 0.25, 0.18, 0.6, 0.8);
      }
    }
  }
}
