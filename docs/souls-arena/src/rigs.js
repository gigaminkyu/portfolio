// v5.0 — helpers shared with the skeletal rig (v5rig.js): warm sheen shader patch, camera-occlusion X-ray echo
// for SkinnedMeshes (shares the live skeleton) and the dodge afterimage pool (frozen skeletal clones).
import * as THREE from '../vendor/three.module.min.js';
import { clone as cloneSkeletal } from '../vendor/three/addons/utils/SkeletonUtils.js';

// ================================================================== v4.2 — translucent warm sheen (back-lit rim / SSS feel)
// A cheap "subsurface" read for the CC0 knights: a Fresnel rim whose strength rises where a warm light
// (brazier bowl, ember floor fire, the Warden's core) sits BEHIND the surface — light bleeding around armour
// edges, the cape hem and the pauldrons. Patched into MeshStandardMaterial with onBeforeCompile; no new pass.
const SHEEN_VERT_PARS = 'varying vec3 vSheenWPos;';
const SHEEN_VERT_BODY = 'vSheenWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;';
const SHEEN_FRAG_PARS = `
varying vec3 vSheenWPos;
uniform float uSheenK;
uniform float uSheenPower;
uniform vec3 uSheenColor;
uniform vec3 uSheenLight;
`;
const SHEEN_FRAG_BODY = `
  {
    vec3 sn = normalize(normal);
    vec3 sv = normalize(vViewPosition);
    float fres = pow(1.0 - clamp(dot(sn, sv), 0.0, 1.0), uSheenPower);
    vec3 lv = normalize((viewMatrix * vec4(uSheenLight, 1.0)).xyz + vViewPosition);
    float back = clamp(dot(-sn, lv) * 0.5 + 0.55, 0.0, 1.0);
    float trans = pow(back, 1.7);
    totalEmissiveRadiance += uSheenColor * (uSheenK * fres * (0.22 + 0.78 * trans));
  }
`;
/** Patch every StandardMaterial on a GLB knight with the warm back-lit sheen. Returns the compiled uniform list. */
export function applyWarmSheen(mats, { power = 2.6, color = 0xffa860 } = {}) {
  const list = [];
  for (const m of mats) {
    if (!m || !m.isMeshStandardMaterial) continue;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSheenK = { value: 0.0 };
      shader.uniforms.uSheenPower = { value: power };
      shader.uniforms.uSheenColor = { value: new THREE.Color(color) };
      shader.uniforms.uSheenLight = { value: new THREE.Vector3(0, 1.8, 0) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + SHEEN_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SHEEN_VERT_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + SHEEN_FRAG_PARS)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SHEEN_FRAG_BODY);
      m.userData.sheenUniforms = shader.uniforms;
      m.userData.sheenCompiled = true;
      if (!list.includes(shader.uniforms)) list.push(shader.uniforms);
    };
    m.customProgramCacheKey = () => 'v42-sheen';
    m.needsUpdate = true;
    m.userData.sheen = true;
  }
  return list;
}

// ================================================================== PLAYER X-RAY SILHOUETTE (v5, skeleton-sharing)
export function createPlayerSilhouette(rig) {
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0xffb45e, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    fog: false, toneMapped: false,
  });
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xffe0a6, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    fog: false, toneMapped: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
  });
  const fill = [], rim = [], sources = [];
  rig.root.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.userData.noSilhouette) return;
    if (o.material === fillMat || o.material === rimMat) return;
    if (o.isSprite) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (g.boundingSphere && g.boundingSphere.radius < 0.05) return;
    sources.push(o);
  });
  const echo = (src, mat, scaleK, order) => {
    let m;
    if (src.isSkinnedMesh) {
      m = new THREE.SkinnedMesh(src.geometry, mat);
      m.bind(src.skeleton, src.bindMatrix);
      m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
    } else {
      m = new THREE.Mesh(src.geometry, mat);
      m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale).multiplyScalar(scaleK);
    }
    m.renderOrder = order; m.visible = false; m.frustumCulled = false; m.userData.noSilhouette = true;
    src.parent.add(m);
    return m;
  };
  for (const src of sources) {
    fill.push(echo(src, fillMat, 1.0, 19));
    rim.push(echo(src, rimMat, 1.045, 18));
  }
  return {
    fillMat, rimMat, fill, rim,
    total: fill.length + rim.length,
    set(visible, k) {
      const show = !!visible && k > 0.01;
      for (const m of fill) m.visible = show;
      for (const m of rim) m.visible = show;
      fillMat.opacity = 0.30 * k;
      rimMat.opacity = 0.80 * k;
    },
  };
}

// ================================================================== AFTERIMAGE GHOST POOL (v5, frozen skeletal clones)
export function createAfterimagePool(scene, capacity = 12) {
  const pool = [];
  for (let i = 0; i < capacity; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xc98a3a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.NormalBlending, toneMapped: true, fog: true });
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false; holder.visible = false; holder.frustumCulled = false;
    scene.add(holder);
    pool.push({ holder, mat, clone: null, mesh: null, active: false, t: 0, life: 0.3, opacity: 0.5 });
  }
  let cursor = 0;
  return {
    pool,
    /** Spawn a frozen skeletal clone of `model` (rigs.js caller passes rig.model & rig.model.matrixWorld). */
    spawnModel(model, worldMatrix, { color = 0xffa850, life = 0.32, opacity = 0.24 } = {}) {
      if (!model) return null;
      const g = pool[cursor]; cursor = (cursor + 1) % capacity;
      if (g.clone) { g.holder.remove(g.clone); g.clone = null; }
      let clone = null;
      try { clone = cloneSkeletal(model); } catch (e) { clone = null; }
      if (!clone) return null;
      g.mesh = null;
      clone.traverse((o) => {
        if (!o.isMesh) return;
        o.material = g.mat; o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
        if (!g.mesh) g.mesh = o;
      });
      g.holder.add(clone);
      g.holder.matrix.copy(worldMatrix);
      g.holder.matrixWorldNeedsUpdate = true;
      g.holder.visible = true;
      g.mat.color.setHex(color);
      g.mat.opacity = opacity;
      g.active = true; g.t = 0; g.life = life; g.opacity = opacity;
      g.mesh.userData.spawnedAt = performance.now();
      return g;
    },
    // legacy signature (unused on the v5 skinned rigs)
    spawn(geometry, matrixWorld, opts = {}) { return null; },
    update(dt) {
      let active = 0;
      for (const g of pool) {
        if (!g.active) continue;
        g.t += dt;
        const k = g.t / g.life;
        if (k >= 1) { g.active = false; g.holder.visible = false; continue; }
        g.mat.opacity = g.opacity * (1 - k) * (1 - k);
        active++;
      }
      return active;
    },
    clear() { for (const g of pool) { g.active = false; g.holder.visible = false; } },
    activeCount() { let n = 0; for (const g of pool) if (g.active) n++; return n; },
    get cursor() { return cursor; },
  };
}
