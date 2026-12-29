// Skyfall Vale v2 — local CC0 asset registry (Poly Haven PBR textures + photoscanned models, bundled under vendor/assets/)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2, mulberry32, TAU } from './util.js';

const TEX_IDS = [
  'white_sandstone_bricks', 'marble_01', 'marble_tiles', 'roof_slates_03', 'roof_slates_02', 'cobblestone_02',
  'leafy_grass', 'marble_cliff_01', 'rock_wall_02', 'weathered_brown_planks', 'worn_plaster_wall',
  'thatch_roof_angled', 'castle_wall_slates', 'clay_roof_tiles_02',
];
const MODEL_IDS = ['rock_moss_set_01', 'gothic_statue', 'large_castle_door'];
// v2.1 — CC0 character rigs (GLB): animated Windrunner (Quaternius UBC + Ranger outfit + Universal Animation Library)
// and two Mint (mint.gg) CC0 knight models for the Ancient Warden and the Stone Sentinels.
const CHAR_IDS = ['player_windrunner', 'boss_warden', 'sentinel_knight'];

export const ASSET = { tex: {}, models: {}, anims: {}, ready: false };

const texUrl = (name) => new URL(`../vendor/assets/tex/${name}.jpg`, import.meta.url).href;
const modelUrl = (id) => new URL(`../vendor/assets/models/${id}/${id}_1k.gltf`, import.meta.url).href;
const charUrl = (id) => new URL(`../vendor/assets/models/${id}.glb`, import.meta.url).href;

export async function loadAssets() {
  const tl = new THREE.TextureLoader();
  const gl = new GLTFLoader();
  const jobs = [];
  for (const id of TEX_IDS) {
    for (const [suf, srgb] of [['diff', true], ['nor', false], ['arm', false]]) {
      jobs.push(new Promise((resolve, reject) => {
        tl.load(texUrl(`${id}_${suf}`), (t) => {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = 4;
          t.name = `${id}_${suf}`;
          (ASSET.tex[id] ||= {})[suf] = t;
          resolve();
        }, undefined, () => reject(new Error(`texture load failed: ${id}_${suf}`)));
      }));
    }
  }
  for (const id of MODEL_IDS) {
    jobs.push(new Promise((resolve, reject) => {
      gl.load(modelUrl(id), (g) => { ASSET.models[id] = g.scene; resolve(); }, undefined, () => reject(new Error(`model load failed: ${id}`)));
    }));
  }
  for (const id of CHAR_IDS) {
    jobs.push(new Promise((resolve, reject) => {
      gl.load(charUrl(id), (g) => {
        g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        ASSET.models[id] = g.scene; ASSET.anims[id] = g.animations; resolve();
      }, undefined, () => reject(new Error(`character load failed: ${id}`)));
    }));
  }
  await Promise.all(jobs);
  ASSET.ready = true;
  return ASSET;
}

function rep(t, rx, ry) {
  const c = t.clone();
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

// PBR material from a bundled texture set. gain lets the tint exceed 1.0 (texture albedos are mid-tone scans).
export function pbrMat(id, { rx = 1, ry = 1, gain = 1, tint = [1, 1, 1], normal = 1, roughness = 1, metalness = 0, side, flat = false, ...rest } = {}) {
  const set = ASSET.tex[id];
  const m = new THREE.MeshStandardMaterial({
    map: rep(set.diff, rx, ry), normalMap: rep(set.nor, rx, ry), roughnessMap: rep(set.arm, rx, ry),
    roughness, metalness, color: new THREE.Color(gain * tint[0], gain * tint[1], gain * tint[2]),
  });
  m.normalScale.set(normal, normal);
  if (side !== undefined) m.side = side;
  if (flat) m.flatShading = true;
  Object.assign(m, rest);
  return m;
}

// Clones a loaded glTF model; materials stay shared (mesh.clone shares material — cheap for many instances).
export function modelScene(id) {
  const src = ASSET.models[id];
  if (!src) return null;
  src.updateMatrixWorld(true);
  const g = src.clone(true);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// rock_moss_set_01 ships six loose rock meshes: return [{ geo (world-baked, grounded, centred), mat }]
let _rockSet = null;
export function rockSet() {
  if (_rockSet) return _rockSet;
  const src = ASSET.models['rock_moss_set_01'];
  if (!src) return [];
  src.updateMatrixWorld(true);
  const out = [];
  src.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    geo.computeBoundingBox();
    const bb = geo.boundingBox, cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
    geo.translate(-cx, -bb.min.y, -cz);
    geo.computeBoundingBox();
    out.push({ geo, mat: o.material });
  });
  _rockSet = out;
  return out;
}

// Natural boulder geometry: subdivided icosahedron, radially displaced by deterministic noise, smooth normals.
export function rockGeo(seed = 1, detail = 2, rough = 0.32, squash = [1, 0.72, 0.9]) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const a = hash2(Math.round(v.x * 997) + seed * 131, Math.round(v.y * 997) + seed * 17);
    const b = hash2(Math.round(v.z * 997) + seed * 53, Math.round(v.x * 613 + v.y * 271) + seed * 7);
    const n = 0.55 * Math.sin(v.x * 3.1 + seed) * Math.cos(v.z * 2.7 - seed * 0.7) + 0.3 * Math.sin(v.y * 4.3 + seed * 1.3) + (a - 0.5) * 0.5 + (b - 0.5) * 0.35;
    const r = 1 + rough * n;
    p.setXYZ(i, v.x * r * squash[0], v.y * r * squash[1], v.z * r * squash[2]);
  }
  g.computeVertexNormals();
  return g;
}

export function rngFrom(seed) { return mulberry32(seed); }
export { TAU };
