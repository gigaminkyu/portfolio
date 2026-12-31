// TALISMAN: ASHES OF JOSEON — planar rain-puddle reflection for the wet shrine yard
// (adapted from the classic three.js Reflector maths, MIT; single low-res mirror pass + fbm puddle mask overlay)
import * as THREE from 'three';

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
  uniform float uTime;
  uniform float uCenterK;
  uniform vec3 uTint;
  varying vec4 vProjUv;
  varying vec3 vWorld;
  float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
  void main() {
    vec2 xz = vWorld.xz;
    float r = length(xz);
    // fbm puddles + a damp sheen everywhere on the flagstones
    float n = fbm(xz * vec2(0.34, 0.42) + vec2(3.1, 7.7));
    float n2 = fbm(xz * 1.35 + vec2(-1.3, 2.2));
    // softer, rarer puddles: a wide transition band so they fade into the damp stone instead of reading as cut-out shapes
    float puddle = smoothstep(0.55, 0.74, n * 0.82 + n2 * 0.22);
    float sheen = 0.10;
    float mask = max(puddle * 0.85, sheen);
    // keep off the altar, pavilion platform and outside the walls
    mask *= smoothstep(3.25, 3.9, r);
    float pv = max(abs(xz.x + 9.6) - 4.4, abs(xz.y + 6.2) - 3.5);
    mask *= smoothstep(-0.2, 0.5, pv);
    float edge = max(abs(xz.x), abs(xz.y));
    mask *= 1.0 - smoothstep(14.8, 15.9, edge);
    if (mask < 0.004) discard;

    vec2 proj = vProjUv.xy / vProjUv.w;
    float ripple = mix(0.25, 1.0, puddle);
    vec2 rip = vec2(
      sin(xz.y * 2.9 + uTime * 1.7) + sin(xz.x * 2.1 - uTime * 1.3),
      sin(xz.x * 2.6 + uTime * 1.5) + sin(xz.y * 3.3 - uTime * 1.1)) * (0.0016 * ripple);
    vec2 uv = proj + rip;
    float blur = mix(0.0014, 0.0030, puddle);
    vec3 col = texture2D(tDiffuse, uv).rgb * 0.52;
    col += texture2D(tDiffuse, uv + vec2(blur, 0.0)).rgb * 0.12;
    col += texture2D(tDiffuse, uv - vec2(blur, 0.0)).rgb * 0.12;
    col += texture2D(tDiffuse, uv + vec2(0.0, blur)).rgb * 0.12;
    col += texture2D(tDiffuse, uv - vec2(0.0, blur)).rgb * 0.12;

    vec3 V = normalize(cameraPosition - vWorld);
    float graze = 1.0 - clamp(V.y, 0.0, 1.0);
    float fres = mix(0.72, 1.0, pow(graze, 1.4));
    // a night puddle mirrors the dark hall and the lanterns, not a daytime sky: hold the reflected sky down
    // (luma knee) so puddles stay deep blue-black with crisp coloured highlights instead of white snow patches
    col = min(col, vec3(0.42));
    col *= 0.50;
    float alpha = clamp(mask * uStrength * fres, 0.0, 0.48);
    gl_FragColor = vec4(col * uTint, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class PlanarReflection {
  constructor({ scene, renderer, size = 34 } = {}) {
    this.scene = scene; this.renderer = renderer;
    this.enabled = true; this.paused = false;
    this.frameSkip = 2; this._frame = 0; this.renderCount = 0;
    this.strength = 0.52; this.time = 0; this.lastError = '';
    this.target = new THREE.WebGLRenderTarget(512, 288, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false });
    this.uniforms = {
      tDiffuse: { value: this.target.texture },
      uTextureMatrix: { value: _textureMatrix },
      uStrength: { value: this.strength },
      uCenterK: { value: 1 },
      uTime: { value: 0 },
      uTint: { value: new THREE.Color(0.84, 0.90, 1.0) },
    };
    this.material = new THREE.ShaderMaterial({
      name: 'PuddleReflection', uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.NormalBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true, fog: false,
    });
    this.geometry = new THREE.PlaneGeometry(size, size);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.022;
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.scene.add(this.mesh);
    this.virtualCamera = _virtualCamera;
    this._baseY = 0.0;
  }

  setEnabled(on) { this.enabled = on; this.mesh.visible = on; }
  setStrength(s) { this.strength = s; this.uniforms.uStrength.value = s; }

  render(camera, time, force = false) {
    if (!this.enabled) return false;
    if (this.paused && !force) return false;
    this._frame++;
    if (!force && this.frameSkip > 1 && (this._frame % this.frameSkip) !== 0 && this.renderCount > 0) return false;
    const renderer = this.renderer, scene = this.scene;
    try {
      this.uniforms.uTime.value = time;
      camera.updateMatrixWorld();
      _reflectorWorldPosition.set(0, this._baseY, 0);
      _cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);
      _rotationMatrix.extractRotation(camera.matrixWorld);
      _normal.set(0, 1, 0);
      _view.subVectors(_reflectorWorldPosition, _cameraWorldPosition);
      if (_view.dot(_normal) > 0) return false;
      _view.reflect(_normal).negate(); _view.add(_reflectorWorldPosition);
      _rotationMatrix.extractRotation(camera.matrixWorld);
      _lookAtPosition.set(0, 0, -1).applyMatrix4(_rotationMatrix).add(_cameraWorldPosition);
      _target.subVectors(_reflectorWorldPosition, _lookAtPosition);
      _target.reflect(_normal).negate(); _target.add(_reflectorWorldPosition);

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

      _reflectorPlane.setFromNormalAndCoplanarPoint(_normal, _reflectorWorldPosition);
      _reflectorPlane.applyMatrix4(vc.matrixWorldInverse);
      _clipPlane.set(_reflectorPlane.normal.x, _reflectorPlane.normal.y, _reflectorPlane.normal.z, _reflectorPlane.constant);
      const pm = vc.projectionMatrix;
      _q.x = (Math.sign(_clipPlane.x) + pm.elements[8]) / pm.elements[0];
      _q.y = (Math.sign(_clipPlane.y) + pm.elements[9]) / pm.elements[5];
      _q.z = -1.0;
      _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
      _clipPlane.multiplyScalar(2.0 / _clipPlane.dot(_q));
      pm.elements[2] = _clipPlane.x; pm.elements[6] = _clipPlane.y;
      pm.elements[10] = _clipPlane.z + 1.0 - 0.003; pm.elements[14] = _clipPlane.w;

      this.mesh.visible = false;
      const prevTarget = renderer.getRenderTarget();
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.state.buffers.depth.setMask(true);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, vc);
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      this.mesh.visible = true;
      this.renderCount++;
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err).slice(0, 160);
      this.mesh.visible = true;
      return false;
    }
  }
}
