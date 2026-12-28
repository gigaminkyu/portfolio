// v4.2 — Planar reflection for the gothic flagstones (polished centre slab + rain puddles).
//
// A lightweight mirror pass (adapted from the classic three.js Reflector maths, MIT):
//   1. mirror the main camera across the floor plane y = 0 (virtual camera below the flagstones),
//   2. render the scene into a small HalfFloat render target (512×288 on HIGH, 320×180 on MID) with an
//      oblique near plane so nothing below the floor leaks into the mirror,
//   3. draw one transparent overlay disc on the floor that blends the mirror image through a procedural mask:
//      the polished centre slab (r < 6.16, gone when the basin collapses) and puddle patches on the flagstones
//      (fbm-masked, 6.2 < r < 13.2) with a faint ripple and a grazing-angle fresnel.
//
// Everything is restrained: strength ≈ 0.24–0.34 alpha, cool tint, no bloom by itself. Renders every other frame
// in the live loop (forced on capture), costs one extra low-res scene pass, and stays off on LOW quality.
import * as THREE from '../vendor/three.module.min.js';

const _reflectorPlane = new THREE.Plane();
const _normal = new THREE.Vector3(0, 1, 0);
const _reflectorWorldPosition = new THREE.Vector3();
const _cameraWorldPosition = new THREE.Vector3();
const _rotationMatrix = new THREE.Matrix4();
const _lookAtPosition = new THREE.Vector3(0, 0, -1);
const _clipPlane = new THREE.Vector4();
const _view = new THREE.Vector3();
const _target = new THREE.Vector3();
const _q = new THREE.Vector4();
const _textureMatrix = new THREE.Matrix4();
const _virtualCamera = new THREE.PerspectiveCamera();

const VERT = /* glsl */`
  uniform mat4 uTextureMatrix;
  varying vec4 vProjUv;
  varying vec3 vWorld;
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    vProjUv = uTextureMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */`
  uniform sampler2D tDiffuse;
  uniform float uStrength;
  uniform float uCenterK;
  uniform float uTime;
  uniform float uRadius;
  uniform vec3 uTint;
  varying vec4 vProjUv;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }

  void main() {
    float r = length(vWorld.xz);
    float centre = 0.0;
    if (r < 6.16) centre = uCenterK * (0.94 - 0.10 * (r / 6.16));
    float outer = 0.0;
    if (r > 6.15 && r < uRadius) {
      float n = fbm(vWorld.xz * vec2(0.36, 0.48) + vec2(3.1, 7.7));
      float p = smoothstep(0.54, 0.67, n);
      float ringFade = smoothstep(uRadius, uRadius - 1.9, r) * smoothstep(6.15, 6.55, r);
      outer = p * ringFade;
    }
    float mask = max(centre, outer);
    if (mask < 0.004) discard;

    vec2 proj = vProjUv.xy / vProjUv.w;
    // puddles ripple more than the polished slab
    float ripple = mix(0.28, 1.0, clamp(outer * 1.4, 0.0, 1.0));
    vec2 rip = vec2(
      sin(vWorld.z * 2.9 + uTime * 1.7) + sin(vWorld.x * 2.1 - uTime * 1.3),
      sin(vWorld.x * 2.6 + uTime * 1.5) + sin(vWorld.z * 3.3 - uTime * 1.1)) * (0.0015 * ripple);
    vec2 uv = proj + rip;

    // 5-tap cross soften (a wet stone is not a perfect mirror)
    float blur = mix(0.0012, 0.0026, clamp(outer * 1.3, 0.0, 1.0));
    vec3 col = texture2D(tDiffuse, uv).rgb * 0.52;
    col += texture2D(tDiffuse, uv + vec2(blur, 0.0)).rgb * 0.12;
    col += texture2D(tDiffuse, uv - vec2(blur, 0.0)).rgb * 0.12;
    col += texture2D(tDiffuse, uv + vec2(0.0, blur)).rgb * 0.12;
    col += texture2D(tDiffuse, uv - vec2(0.0, blur)).rgb * 0.12;

    // grazing-angle reflection reads stronger when the camera skims the floor
    vec3 V = normalize(cameraPosition - vWorld);
    float graze = 1.0 - clamp(V.y, 0.0, 1.0);
    float fres = mix(0.62, 1.0, pow(graze, 1.4));
    float alpha = clamp(mask * uStrength * fres, 0.0, 0.62);
    gl_FragColor = vec4(col * uTint, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class PlanarReflection {
  constructor({ scene, renderer, radius = 13.2 } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.radius = radius;
    this.enabled = false;
    this.paused = false;             // set from main.js: while the game is paused (debug / capture) only `force` renders update the mirror
    this.frameSkip = 3;              // render every 3rd frame in the live loop (forced on captures)
    this._frame = 0;
    this.renderCount = 0;
    this.centerK = 1;
    this.strength = 0.32;
    this.time = 0;
    this.lastError = '';

    this.target = new THREE.WebGLRenderTarget(512, 288, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: true, stencilBuffer: false,
    });
    this.target.texture.name = 'v42.planar-reflection';

    this.uniforms = {
      tDiffuse: { value: this.target.texture },
      uTextureMatrix: { value: _textureMatrix },
      uStrength: { value: 0 },
      uCenterK: { value: 1 },
      uTime: { value: 0 },
      uRadius: { value: radius },
      uTint: { value: new THREE.Color(0.86, 0.91, 1.0) },
    };
    this.material = new THREE.ShaderMaterial({
      name: 'PlanarReflectionV42',
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: true,
      fog: false,
    });
    this.geometry = new THREE.CircleGeometry(radius, 96);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.009;
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'v42-reflector';
    this.mesh.userData.noSilhouette = true;
    this.scene.add(this.mesh);

    this.virtualCamera = _virtualCamera;
    this._baseY = 0.0;
  }

  setQuality(q) {
    const on = q === 'high' || q === 'mid';
    this.enabled = on;
    this.mesh.visible = on;
    if (q === 'high') { this.strength = 0.34; this.target.setSize(512, 288); this.frameSkip = 3; }
    else if (q === 'mid') { this.strength = 0.28; this.target.setSize(320, 180); this.frameSkip = 4; }
    this.uniforms.uStrength.value = this.strength;
    return on;
  }

  /** The centre slab falls into the basin on phase 2; the puddle ring stays. */
  setCenterOpen(open) { this.centerK = open ? 1 : 0; this.uniforms.uCenterK.value = this.centerK; }
  syncCenter() { this.uniforms.uCenterK.value = this.centerK; }

  /** Render the mirrored view into the target. `force` bypasses the every-Nth-frame throttle (captures). */
  render(camera, force = false) {
    if (!this.enabled) return false;
    if (this.paused && !force) return false;
    this._frame++;
    if (!force && this.frameSkip > 1 && (this._frame % this.frameSkip) !== 0 && this.renderCount > 0) return false;
    const renderer = this.renderer, scene = this.scene;
    try {
      camera.updateMatrixWorld();
      const planeY = this._baseY;
      _reflectorWorldPosition.set(0, planeY, 0);
      _cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);
      _rotationMatrix.extractRotation(camera.matrixWorld);
      _normal.set(0, 1, 0);
      _view.subVectors(_reflectorWorldPosition, _cameraWorldPosition);
      if (_view.dot(_normal) > 0) return false;                  // camera is under the floor
      _view.reflect(_normal).negate();
      _view.add(_reflectorWorldPosition);
      _rotationMatrix.extractRotation(camera.matrixWorld);
      _lookAtPosition.set(0, 0, -1).applyMatrix4(_rotationMatrix).add(_cameraWorldPosition);
      _target.subVectors(_reflectorWorldPosition, _lookAtPosition);
      _target.reflect(_normal).negate();
      _target.add(_reflectorWorldPosition);

      const vc = this.virtualCamera;
      vc.position.copy(_view);
      vc.up.set(0, 1, 0).applyMatrix4(_rotationMatrix).reflect(_normal);
      vc.lookAt(_target);
      vc.near = camera.near; vc.far = camera.far;
      vc.updateMatrixWorld();
      vc.projectionMatrix.copy(camera.projectionMatrix);

      _textureMatrix.set(0.5, 0.0, 0.0, 0.5, 0.0, 0.5, 0.0, 0.5, 0.0, 0.0, 0.5, 0.5, 0.0, 0.0, 0.0, 1.0);
      _textureMatrix.multiply(vc.projectionMatrix);
      _textureMatrix.multiply(vc.matrixWorldInverse);
      _textureMatrix.multiply(this.mesh.matrixWorld);

      // oblique near plane: clip everything below the floor so the pit / under-floor pieces never show
      _reflectorPlane.setFromNormalAndCoplanarPoint(_normal, _reflectorWorldPosition);
      _reflectorPlane.applyMatrix4(vc.matrixWorldInverse);
      _clipPlane.set(_reflectorPlane.normal.x, _reflectorPlane.normal.y, _reflectorPlane.normal.z, _reflectorPlane.constant);
      const pm = vc.projectionMatrix;
      _q.x = (Math.sign(_clipPlane.x) + pm.elements[8]) / pm.elements[0];
      _q.y = (Math.sign(_clipPlane.y) + pm.elements[9]) / pm.elements[5];
      _q.z = -1.0;
      _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
      _clipPlane.multiplyScalar(2.0 / _clipPlane.dot(_q));
      pm.elements[2] = _clipPlane.x;
      pm.elements[6] = _clipPlane.y;
      pm.elements[10] = _clipPlane.z + 1.0 - 0.003;
      pm.elements[14] = _clipPlane.w;

      this.mesh.visible = false;
      const prevTarget = renderer.getRenderTarget();
      const prevXr = renderer.xr.enabled;
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.state.buffers.depth.setMask(true);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, vc);
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.xr.enabled = prevXr;
      this.mesh.visible = true;
      this.renderCount++;
      this.uniforms.uTime.value = this.time;
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err).slice(0, 160);
      this.mesh.visible = true;
      return false;
    }
  }

  info() {
    return {
      present: true, enabled: this.enabled, meshVisible: this.mesh.visible,
      strength: +this.uniforms.uStrength.value.toFixed(3), centerK: +this.centerK.toFixed(3),
      uCenterK: +this.uniforms.uCenterK.value.toFixed(3), renderCount: this.renderCount,
      targetSize: [this.target.width, this.target.height], radius: this.radius,
      frameSkip: this.frameSkip, lastError: this.lastError,
      meshY: this.mesh.position.y,
    };
  }
}
