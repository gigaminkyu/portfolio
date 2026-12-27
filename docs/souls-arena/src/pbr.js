// v3.1 PBR realism pass (Wukong-style) — $0, zero downloads, pure Three.js r160.
//   · createEnvironmentMap(renderer): a code-built "light box" (moon shafts overhead, amber brazier horizon
//     blocks, cool window card, warm floor bounce) baked into a PMREM cube map and wired to scene.environment.
//     Armour, gold trim and the greatswords now mirror the hall instead of shading like flat plastic.
//   · shadow settings: PCFSoftShadowMap on the key (moon) light for the HIGH tier only.
import * as THREE from '../vendor/three.module.min.js';

/** Build the procedural light-box scene used for the IBL reflection cube. */
function buildEnvScene() {
  const scene = new THREE.Scene();
  const plane = (w, h, color, intensity, pos, rot) => {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    mat.color.setRGB(color[0] * intensity, color[1] * intensity, color[2] * intensity);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    scene.add(m);
    return m;
  };
  // room shell: a dark stone chamber (BackSide box) so metals pick up a deep cool base
  const shellMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, toneMapped: false });
  shellMat.color.setRGB(0.010, 0.014, 0.026);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(16, 11, 16), shellMat);
  shell.position.y = 4.5;
  scene.add(shell);
  // warm floor bounce (fire-lit flagstones) — kept faint so the hall stays night-cold
  plane(14, 14, [0.55, 0.26, 0.10], 0.16, [0, -0.9, 0], [-Math.PI / 2, 0, 0]);
  // cool moon shafts from the broken roof — three bright overhead cards (the crisp white-blue speculars)
  plane(5.0, 5.0, [0.55, 0.72, 1.0], 6.5, [-3.2, 9.6, -2.4], [Math.PI / 2, 0, 0]);
  plane(3.0, 3.0, [0.6, 0.78, 1.0], 4.2, [3.6, 9.6, 1.2], [Math.PI / 2, 0.4, 0]);
  plane(2.2, 4.0, [0.5, 0.68, 1.0], 3.4, [0.6, 9.5, 4.0], [Math.PI / 2, 0, 0]);
  // amber brazier blocks around the horizon (the warm fire reflections that streak the plate)
  const R = 7.6;
  const braziers = [[4.4, 4.4], [-4.4, 4.4], [4.4, -4.4], [-4.4, -4.4]];
  for (const [bx, bz] of braziers) {
    const a = Math.atan2(bx, bz);
    plane(1.5, 1.0, [1.0, 0.40, 0.12], 3.0, [Math.sin(a) * R, 1.5, Math.cos(a) * R], [0, a + Math.PI, 0]);
    // the coal bed itself, lower and hotter
    plane(1.3, 0.45, [1.0, 0.52, 0.16], 4.6, [Math.sin(a) * (R - 0.8), 0.45, Math.cos(a) * (R - 0.8)], [0, a + Math.PI, 0]);
  }
  // one large cold lancet window on the north side + a dim second on the west
  plane(3.2, 5.2, [0.30, 0.44, 0.78], 2.0, [0, 4.6, -7.6], [0, 0, 0]);
  plane(1.6, 3.6, [0.26, 0.36, 0.62], 1.2, [-7.6, 3.8, -1.5], [0, Math.PI / 2, 0]);
  // a couple of narrow hot streaks so polished steel gets long specular lines (sword/fluted edges)
  plane(0.3, 3.6, [1.0, 0.62, 0.28], 5.5, [6.8, 3.2, 5.4], [0, -Math.PI / 4, 0]);
  plane(0.3, 3.6, [0.55, 0.72, 1.0], 5.0, [-5.4, 4.4, 6.2], [0, Math.PI / 4, 0]);
  return scene;
}

/** Bake the light box into a PMREM environment map (call once). */
export function createEnvironmentMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = buildEnvScene();
  const rt = pmrem.fromScene(envScene, 0.035);
  // free the temp scene + generator (the render target texture stays alive)
  envScene.traverse((o) => {
    if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); }
  });
  pmrem.dispose();
  return rt.texture;
}

/** Apply quality-tiered tone mapping / shadow switches. Returns a small state record for debug hooks. */
export function applyRenderTier(renderer, arena, q) {
  // exposure: HIGH keyed for the PBR reads; LOW pulls back so the fake-bright stone never clips
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = q === 'high' ? 1.0 : (q === 'mid' ? 1.03 : 1.1);
  const moon = arena && arena.moonLight;
  const shadows = !!moon && q === 'high';
  if (moon) {
    if (shadows) {
      const sz = 1024;
      if (moon.shadow.mapSize.x !== sz) {
        moon.shadow.mapSize.set(sz, sz);
        if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
      }
      moon.shadow.camera.left = -17; moon.shadow.camera.right = 17;
      moon.shadow.camera.top = 17; moon.shadow.camera.bottom = -17;
      moon.shadow.camera.near = 2; moon.shadow.camera.far = 70;
      moon.shadow.bias = -0.0009; moon.shadow.normalBias = 0.035;
      moon.shadow.radius = 2.5;
      moon.shadow.camera.updateProjectionMatrix();
    }
    if (moon.castShadow !== shadows) moon.castShadow = shadows;
  }
  if (arena && arena.setAtmosphereTier) arena.setAtmosphereTier(q);
  return { shadows, exposure: renderer.toneMappingExposure, shadowType: renderer.shadowMap.type };
}
