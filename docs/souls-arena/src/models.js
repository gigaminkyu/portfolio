// v4.0 — asset loader: CC0 GLB knights, gothic props and Poly Haven PBR maps (see CREDITS.md).
// Everything is local (`./assets/...`); zero external requests. The game refuses to start until the two
// character GLBs are mounted — if a file is missing the title screen shows a clear error instead of
// falling back to placeholder box robots.
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';

export const MODEL_URLS = {
  player: './assets/models/v5-knight.glb',     // v5.0: Quaternius CC0 65-bone skinned knight (outfit + procedural plate)
  boss: './assets/models/v5-knight.glb',
  window: './assets/models/gothic-window.glb',
  brazier: './assets/models/wall-brazier.glb',
  statue: './assets/models/knight-statue.glb',
  greatsword: './assets/models/tomb-greatsword.glb',
  banner: './assets/models/lion-banner.glb',
  throne: './assets/models/bone-throne.glb',
};

export const TEX_URLS = {
  wallDiff: './assets/tex/dark_brick_wall_diff_1k.jpg',
  wallNor: './assets/tex/dark_brick_wall_nor_gl_1k.jpg',
  wallArm: './assets/tex/dark_brick_wall_arm_1k.jpg',
  floorDiff: './assets/tex/cobblestone_floor_08_diff_1k.jpg',
  floorNor: './assets/tex/cobblestone_floor_08_nor_gl_1k.jpg',
  floorArm: './assets/tex/cobblestone_floor_08_arm_1k.jpg',
};

/** Load every GLB once. Returns { player, boss, echo, window, ... } (GLTF results). */
export async function loadModels(onProgress) {
  const loader = new GLTFLoader();
  const keys = Object.keys(MODEL_URLS);
  const out = {};
  const failed = [];
  let done = 0;
  await Promise.all(keys.map(async (k) => {
    try {
      const gltf = await loader.loadAsync(MODEL_URLS[k]);
      out[k] = gltf;
    } catch (err) {
      failed.push(k);
      console.warn('[models] load failed:', k, err && err.message);
    }
    done++;
    if (onProgress) onProgress(done / keys.length, k);
  }));
  if (failed.length) throw new Error('GLB load failed: ' + failed.join(', '));
  return out;
}

/** Load the Poly Haven PBR maps (albedo / normal / ARM). Resolves with nulls for any map that fails. */
export async function loadPbrTextures(onProgress) {
  const loader = new THREE.TextureLoader();
  const keys = Object.keys(TEX_URLS);
  const out = {};
  let done = 0;
  await Promise.all(keys.map(async (k) => {
    try {
      const t = await loader.loadAsync(TEX_URLS[k]);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (k.endsWith('Diff')) t.colorSpace = THREE.SRGBColorSpace;
      out[k] = t;
    } catch (err) {
      out[k] = null;
    }
    done++;
    if (onProgress) onProgress(done / keys.length, k);
  }));
  return out;
}

/** Clones a GLB scene safely for repeated prop instancing (shares geometry + materials). */
export function cloneProp(gltf) {
  return gltf.scene.clone(true);
}

/** Normalises a prop scene: feet on y = 0 (already authored that way), shadows on if the tier asks. */
export function prepProp(root, { castShadow = false, receiveShadow = true } = {}) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = castShadow;
      o.receiveShadow = receiveShadow;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m && m.isMeshStandardMaterial) m.envMapIntensity = 0.85;
    }
  });
  return root;
}
