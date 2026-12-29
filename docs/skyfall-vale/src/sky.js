// Skyfall Vale — sky dome shader, sun/moon light, atmosphere and time-of-day system
import * as THREE from 'three';
import { clamp, damp, lerp } from './util.js';

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // push to far plane
}
`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uMid, uFog, uSunColor, uSunDir, uCloudTint;
uniform float uNight, uTime, uSunK, uCloudK;
uniform vec3 uMoonDir;

float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise2(p); p = p * 2.07 + 11.3; a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);

  // base gradient: warm horizon → pale mid sky → deep zenith
  float hh = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.20, hh));
  col = mix(col, uZenith, smoothstep(0.12, 0.72, hh));
  // horizon haze band
  col = mix(col, uFog, exp(-max(d.y, 0.0) * 9.0) * 0.55);

  // sun
  float sd = max(dot(d, uSunDir), 0.0);
  float sunVis = smoothstep(-0.06, 0.05, d.y);
  vec3 sunCol = uSunColor * (1.0 - uNight * 0.9);
  col += sunCol * (pow(sd, 1600.0) * 7.0 + pow(sd, 90.0) * 0.55 + pow(sd, 8.0) * 0.22) * uSunK * sunVis;
  // warm azimuth glow near the horizon toward the sun
  vec2 dxz = normalize(d.xz + 1e-5);
  vec2 sxz = normalize(uSunDir.xz + 1e-5);
  float az = max(dot(dxz, sxz), 0.0);
  col += uSunColor * pow(az, 4.0) * exp(-max(d.y, 0.0) * 5.5) * 0.36 * uSunK;

  // moon
  float md = max(dot(d, uMoonDir), 0.0);
  float moon = pow(md, 2600.0) * 4.0 + pow(md, 120.0) * 0.16;
  col += vec3(0.72, 0.82, 1.0) * moon * uNight;

  // stars
  if (uNight > 0.02 && d.y > 0.02) {
    vec3 g = floor(d * 260.0);
    float hs = fract(sin(dot(g, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float tw = 0.65 + 0.35 * sin(uTime * 2.2 + hs * 60.0);
    float star = smoothstep(0.9972, 0.9996, hs) * tw;
    col += vec3(0.85, 0.9, 1.0) * star * uNight * smoothstep(0.02, 0.25, d.y) * 2.6;
  }

  // clouds — fbm projected on a dome plane
  if (d.y > 0.005) {
    vec2 p = d.xz / (d.y + 0.20);
    vec2 q = p * 1.05 + vec2(uTime * 0.0045, uTime * 0.0015);
    float c = fbm(q * 1.3 + fbm(q * 0.55) * 0.8);
    float band = smoothstep(0.50, 0.82, c) * smoothstep(0.01, 0.18, d.y) * (1.0 - smoothstep(0.7, 1.0, d.y) * 0.5);
    vec3 ccol = mix(uCloudTint, uSunColor * 1.05, pow(sd, 3.0) * 0.55 * (1.0 - uNight));
    ccol = mix(ccol, vec3(0.10, 0.14, 0.26), uNight * 0.82);
    col = mix(col, ccol, band * uCloudK);
  }

  // ground haze below horizon
  col = mix(uFog * 0.92, col, smoothstep(-0.12, 0.02, d.y));

  gl_FragColor = vec4(col, 1.0);
}
`;

const PRESETS = [
  { // 0 — Golden Hour (the target concept look)
    name: 'Golden Hour',
    sunDir: [-0.66, 0.30, 0.50], sunColor: '#ffd9a8', sunIntensity: 3.05, sunK: 1.0,
    zenith: '#3d6ab8', mid: '#9fc2ee', horizon: '#f8c98c', fog: '#ecc99c', fogDensity: 0.00172,
    hemiSky: '#b3cdf7', hemiGround: '#8a7250', hemiIntensity: 1.05, ambient: 0.22,
    exposure: 1.16, bloom: 0.24, window: 0.85, lantern: 0.9, night: 0, cloud: '#fff0da', cloudK: 0.82,
    waterDeep: '#1c4a55', grade: '#fff2e2',
  },
  { // 1 — Sunset
    name: 'Sunset',
    sunDir: [-0.44, 0.15, 0.66], sunColor: '#ff9a5b', sunIntensity: 2.3, sunK: 1.0,
    zenith: '#27377a', mid: '#b8768e', horizon: '#ff9455', fog: '#de8e66', fogDensity: 0.00205,
    hemiSky: '#8b98c9', hemiGround: '#5a4036', hemiIntensity: 0.74, ambient: 0.24,
    exposure: 1.04, bloom: 0.34, window: 1.9, lantern: 2.1, night: 0.22, cloud: '#ffc79c', cloudK: 0.86,
    waterDeep: '#173345', grade: '#ffe0c4',
  },
  { // 2 — Night: moonlit blue-hour with warm hearth glow (readable ground + silhouettes)
    name: 'Night',
    sunDir: [0.34, 0.52, 0.32], sunColor: '#a9c5ff', sunIntensity: 2.05, sunK: 0.0,
    zenith: '#071129', mid: '#16294f', horizon: '#32497c', fog: '#1c2e58', fogDensity: 0.00185,
    hemiSky: '#86a2e8', hemiGround: '#2e3552', hemiIntensity: 1.22, ambient: 0.72,
    exposure: 1.34, bloom: 0.5, window: 3.5, lantern: 3.4, night: 1, cloud: '#4a5f93', cloudK: 0.58,
    waterDeep: '#0a1c33', grade: '#d9e5ff',
  },
];

function clonePreset(p) {
  return {
    ...p,
    sunDir: new THREE.Vector3(...p.sunDir).normalize(),
    sunColor: new THREE.Color(p.sunColor),
    zenith: new THREE.Color(p.zenith),
    mid: new THREE.Color(p.mid),
    horizon: new THREE.Color(p.horizon),
    fog: new THREE.Color(p.fog),
    hemiSky: new THREE.Color(p.hemiSky),
    hemiGround: new THREE.Color(p.hemiGround),
    cloud: new THREE.Color(p.cloud),
    waterDeep: new THREE.Color(p.waterDeep),
    grade: new THREE.Color(p.grade),
  };
}

export class SkySystem {
  constructor(scene) {
    this.scene = scene;
    this.presets = PRESETS;
    this.cur = clonePreset(PRESETS[0]);
    this.target = clonePreset(PRESETS[0]);
    this.index = 0;
    this.time = 0;
    this.moonDir = new THREE.Vector3(0.3, 0.5, -0.42).normalize();
    this.listeners = [];
    this.transition = 0;

    // dome
    this.uniforms = {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uCloudTint: { value: new THREE.Color() },
      uNight: { value: 0 }, uTime: { value: 0 }, uSunK: { value: 1 }, uCloudK: { value: 1 },
      uMoonDir: { value: this.moonDir },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 40, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    // lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -78; sc.right = 78; sc.top = 78; sc.bottom = -78; sc.near = 20; sc.far = 420;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.55;
    this.sunTarget = new THREE.Object3D();
    scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    scene.add(this.sun);

    this.hemi = new THREE.HemisphereLight(0xa9c6f5, 0x6f5a3a, 0.88);
    scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xa9c6f5, 0.16);
    scene.add(this.ambient);

    this.fog = new THREE.FogExp2(0xe8c79d, 0.00172);
    scene.fog = this.fog;

    this._apply(0);
  }

  onChange(fn) { this.listeners.push(fn); fn(this); }

  setTime(i, instant = false) {
    this.index = ((i % 3) + 3) % 3;
    this.target = clonePreset(this.presets[this.index]);
    if (instant) {
      this.cur = clonePreset(this.presets[this.index]);
      this._apply(0);
      this.transition = 0;
    } else {
      this.transition = 1;
    }
    for (const fn of this.listeners) fn(this, 'time');
  }

  cycle(instant = false) { this.setTime(this.index + 1, instant); }

  _apply() {
    const c = this.cur, u = this.uniforms;
    u.uZenith.value.copy(c.zenith); u.uHorizon.value.copy(c.horizon); u.uMid.value.copy(c.mid); u.uFog.value.copy(c.fog);
    u.uSunColor.value.copy(c.sunColor); u.uSunDir.value.copy(c.sunDir); u.uCloudTint.value.copy(c.cloud);
    u.uNight.value = c.night; u.uSunK.value = c.sunK; u.uCloudK.value = c.cloudK;
    this.sun.color.copy(c.sunColor); this.sun.intensity = c.sunIntensity;
    this.hemi.color.copy(c.hemiSky); this.hemi.groundColor.copy(c.hemiGround); this.hemi.intensity = c.hemiIntensity;
    this.ambient.color.copy(c.hemiSky); this.ambient.intensity = c.ambient;
    this.fog.color.copy(c.fog); this.fog.density = c.fogDensity;
  }

  update(dt, camera, focus) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;

    const k = 1 - Math.exp(-1.9 * dt);
    const t = this.target, c = this.cur;
    let done = true;
    const num = (key) => { c[key] = lerp(c[key], t[key], k); if (Math.abs(t[key] - c[key]) > 1e-4) done = false; };
    const col = (key) => { c[key].lerp(t[key], k); const d = Math.abs(t[key].r - c[key].r) + Math.abs(t[key].g - c[key].g) + Math.abs(t[key].b - c[key].b); if (d > 0.002) done = false; };
    ['sunIntensity', 'sunK', 'fogDensity', 'hemiIntensity', 'ambient', 'exposure', 'bloom', 'window', 'lantern', 'night', 'cloudK'].forEach(num);
    ['sunColor', 'zenith', 'mid', 'horizon', 'fog', 'hemiSky', 'hemiGround', 'cloud', 'waterDeep', 'grade'].forEach(col);
    c.sunDir.lerp(t.sunDir, k).normalize();
    if (c.sunDir.distanceTo(t.sunDir) > 0.002) done = false;
    if (done) this.transition = 0;

    this._apply();

    // dome follows camera, sun light follows focus (player) so the shadow map stays crisp
    this.dome.position.set(camera.position.x, 0, camera.position.z);
    const f = focus || { x: 0, z: 0 };
    this.sunTarget.position.set(f.x, (f.y || 0), f.z);
    this.sun.position.set(f.x + c.sunDir.x * 240, (f.y || 0) + c.sunDir.y * 240, f.z + c.sunDir.z * 240);
    this.sunTarget.updateMatrixWorld();

    for (const fn of this.listeners) fn(this, 'update');
  }
}
