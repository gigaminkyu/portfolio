// Bootstrap: renderer (+ optional bloom composer), scene, procedural textures, input (keyboard / mouse / touch /
// gamepad), quality tiers, pause + settings overlay, localStorage profile, RAF loop with freeze guard, debug hook.
import * as THREE from '../vendor/three.module.min.js';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '../vendor/three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';
import * as TEX from './textures.js';
import { Hud } from './hud.js';
import { AudioEngine } from './audio.js';
import { Game } from './game.js';
import { clamp } from './util.js';
import { createEnvironmentMap, applyRenderTier } from './pbr.js';
import { BUS_BASE } from '../packages/choir-of-ash-audio.js';
import { loadModels, loadPbrTextures } from './models.js';
import { PlanarReflection } from './reflection.js';

// ---------------------------------------------------------------- v4.2 motion blur (velocity-gated post pass)
// Only a heavy swing / dash / dodge / perfect-dodge / camera punch pushes uStrength above zero; it is clamped to
// MOTION_BLUR_MAX (3.4 % of the screen at k = 1) and the pass is disabled entirely when the envelope is at rest,
// so the normal view stays perfectly sharp.
const MOTION_BLUR_MAX = 0.034;
const MotionBlurShader = {
  name: 'MotionBlurV42',
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 0 }, uDir: { value: new THREE.Vector2(0, 0) } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uStrength; uniform vec2 uDir; varying vec2 vUv;
    void main() {
      float s = uStrength;
      if (s < 0.0006) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
      vec2 c = vUv - 0.5;
      // radial zoom smear strongest toward the frame edges, plus a light linear push from the camera punch
      vec2 axis = c * (0.55 + 1.1 * length(c)) + uDir * 0.22;
      vec3 acc = vec3(0.0); float wsum = 0.0;
      for (int i = 0; i < 8; i++) {
        float tt = float(i) / 7.0 - 0.5;
        float w = 1.0 - abs(tt) * 1.15;
        acc += texture2D(tDiffuse, vUv + axis * s * tt).rgb * w;
        wsum += w;
      }
      gl_FragColor = vec4(acc / wsum, 1.0);
    }`,
};

const canvas = document.getElementById('stage');
const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- renderer & scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
// v3.1: PCF soft shadows for the HIGH tier (the key light's castShadow is toggled in applyQuality)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05080f);
scene.fog = new THREE.Fog(0x060d19, 27, 64);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 240);

// ---------------------------------------------------------------- procedural textures
const tex = {
  floor: TEX.floorTexture(),
  wall: TEX.wallTexture(),
  pillar: TEX.pillarTexture(),
  crack: TEX.crackTexture(77),
  // v4.1 affordance textures: pillar seam shell, pillar-base oath ring, parry-window cross glint
  seam: TEX.seamTexture(),
  oathRing: TEX.oathRingTexture(),
  glint: TEX.glintTexture(),
  seal: TEX.sealTexture(),
  scorch: TEX.scorchTexture(),
  glow: TEX.glowTexture(),
  flame: TEX.flameTexture(),
  smoke: TEX.smokeTexture(),
  spark: TEX.sparkTexture(),
  ring: TEX.ringTexture(),
  ghost: TEX.ghostTexture(),
  wood: TEX.woodTexture(),
  barrel: TEX.barrelTexture(),
  lane: TEX.laneTexture(),
  slash: TEX.slashTexture(),
  moon: TEX.moonTexture(),
  cloth: TEX.clothTexture(),
  // v2
  arc: TEX.arcTexture(),
  bolt: TEX.boltTexture(),
  crackRing: TEX.crackRingTexture(),
  godray: TEX.godrayTexture(),
  cape: TEX.capeTexture(),
};
tex.lane.repeat.set(1, 4);

// ---------------------------------------------------------------- v3.1 PBR maps (all procedural, zero downloads)
// Albedo → normal / roughness / AO for the floor and pillar shafts; hammered-metal + masonry grain for the skins.
try {
  const floorMaps = TEX.deriveSurfaceMaps(tex.floor.image, { repeat: [7, 7], strength: 2.3, roughLo: 0.3, roughHi: 0.96 });
  tex.floorN = floorMaps.normalMap; tex.floorR = floorMaps.roughnessMap; tex.floorAO = floorMaps.aoMap;
  const pillarMaps = TEX.deriveSurfaceMaps(tex.pillar.image, { repeat: [1, 1], strength: 2.5, aoStrength: 1.5 });
  tex.pillarN = pillarMaps.normalMap; tex.pillarR = pillarMaps.roughnessMap; tex.pillarAO = pillarMaps.aoMap;
  const metalMaps = TEX.metalDetailMaps();
  tex.metalN = metalMaps.normalMap; tex.metalR = metalMaps.roughnessMap;
  const stoneMaps = TEX.stoneDetailMaps();
  tex.stoneN = stoneMaps.normalMap; tex.stoneR = stoneMaps.roughnessMap;
} catch (err) {
  console.warn('PBR map authoring skipped:', err && err.message);
}

// ---------------------------------------------------------------- hud, audio, game
const hud = new Hud();
const audio = new AudioEngine();
const game = new Game({ scene, camera, hud, audio, tex });
// v4.2: planar reflection overlay on the flagstones (polished centre slab + puddles), rendered in renderFrame
const reflection = new PlanarReflection({ scene, renderer, radius: 13.2 });
game.arena.attachReflection(reflection);
// ---------------------------------------------------------------- v4 asset bootstrap (CC0 GLB knights, props, PBR maps)
// The procedural canvas floor/wall stay as instant fallbacks; Poly Haven maps + the CC0 GLB props swap in when
// loaded. The title button unlocks only once the two character GLBs are mounted (no box-robot fallback).
let modelsReady = false;
const loadLine = document.getElementById('loadLine');
const startHintEl = document.getElementById('startHint');
function setLoad(msg, err = false) {
  if (!loadLine) return;
  loadLine.textContent = msg || '';
  loadLine.classList.toggle('error', !!err);
}
setLoad('SUMMONING THE HALL…');
const assetBoot = (async () => {
  try {
    const pbrPromise = loadPbrTextures();
    const models = await loadModels((p) => setLoad(`SUMMONING THE HALL · ${Math.round(p * 100)}%`));
    game.attachModels(models);
    modelsReady = true; game.modelsReady = true;
    setLoad('');
    if (startHintEl) startHintEl.textContent = 'CLICK OR PRESS ENTER';
    const pbr = await pbrPromise;
    if (game.arena.applyPbrTextures) game.arena.applyPbrTextures(pbr);
    if (params.has('autostart') && !game.started) { audio.init(); game.start(); }
    return models;
  } catch (err) {
    console.warn('[v4] asset bootstrap failed:', err && err.message);
    setLoad('ASSET LOAD FAILED — ' + (err && err.message ? err.message : 'unknown error'), true);
    return null;
  }
})();
game.touchMode = false;
game.onGamepadStart = () => { setPaused(!game.uiPaused); };
const profile = game.profile;
hud.setProfile(profile);

// ---------------------------------------------------------------- quality tiers + bloom
let composer = null, bloomPass = null, motionBlurPass = null;
let pauseOverlay, qualitySelect = null, resumeBtn, restartBtn, controlsBtn, muteBtn, volMaster, volMusic, volSfx, vowSel;
let qualityLocked = params.has('quality');
let currentQuality = 'mid';
function qualityTier() {
  if (params.has('quality')) {
    const q = params.get('quality');
    if (['low', 'mid', 'high'].includes(q)) return q;
  }
  if (profile.quality && ['low', 'mid', 'high'].includes(profile.quality)) return profile.quality;
  return 'mid';                       // v4: desktop-only — LOW only when asked for (?quality=low)
}
function ensureComposer() {
  if (composer) return composer;
  composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  // v4.2: motion blur sits before bloom so only real HDR light smears (and it is bypassed at rest)
  motionBlurPass = new ShaderPass(MotionBlurShader);
  motionBlurPass.enabled = false;
  composer.addPass(motionBlurPass);
  // v4.3: tighter, calmer bloom — only the few real emitters (brazier cores, molten seams, molten blade) clear the
  // threshold, so the floor seal, stone and gold trim keep their contrast instead of breathing orange haze.
  bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth * 0.5, window.innerHeight * 0.5), 0.22, 0.30, 1.05);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  return composer;
}
// v3.1: the PMREM light-box environment is baked once (lazily, never on LOW) and shared via scene.environment
let envMap = null;
function ensureEnv() {
  if (!envMap) { try { envMap = createEnvironmentMap(renderer); } catch (err) { console.warn('PMREM environment skipped:', err && err.message); envMap = null; } }
  return envMap;
}
let renderTier = { shadows: false, exposure: 1.0, env: false, fogDensity: 0 };
function applyQuality(q) {
  currentQuality = q;
  game.quality = q;
  const prMax = q === 'high' ? 2 : (q === 'mid' ? 1.5 : 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, prMax));
  if (composer) composer.setPixelRatio(renderer.getPixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (q === 'high') { ensureComposer(); if (composer) { composer.setSize(window.innerWidth, window.innerHeight); if (bloomPass) bloomPass.enabled = true; } }
  else if (composer) { if (bloomPass) bloomPass.enabled = false; }
  game.arena.setQuality(q);
  game.effects.setBudget(q === 'high' ? 1 : (q === 'mid' ? 0.6 : 0.25));
  // ---- v3.1 Wukong-style PBR realism tier: HIGH full · MID compromise (IBL + maps, no shadow pass) · LOW safe fallback
  const env = q === 'low' ? null : ensureEnv();
  scene.environment = env;
  const fogDensity = q === 'high' ? 0.0165 : (q === 'mid' ? 0.0175 : 0.012);
  if (!(scene.fog && scene.fog.isFogExp2) || Math.abs((scene.fog.density || 0) - fogDensity) > 1e-4) scene.fog = new THREE.FogExp2(0x060d19, fogDensity);
  const tier = applyRenderTier(renderer, game.arena, q);
  renderTier = { ...tier, env: !!env, fogDensity };
  if (qualitySelect) qualitySelect.value = q;
  return q;
}
function renderFrame(forceReflect = false) {
  if (reflection) { reflection.paused = game.paused; reflection.render(camera, forceReflect); }
  if (motionBlurPass) {
    const k = game.motionBlur ? game.motionBlur.k : 0;
    const strength = Math.min(MOTION_BLUR_MAX, Math.max(0, k) * MOTION_BLUR_MAX);
    motionBlurPass.uniforms.uStrength.value = strength;
    motionBlurPass.enabled = currentQuality === 'high' && !!composer && strength > 0.0008;
  }
  if (currentQuality === 'high' && composer) composer.render();
  else renderer.render(scene, camera);
}

applyQuality(qualityTier());

// ---------------------------------------------------------------- profile-driven volumes
function applyVolumes() {
  const v = profile.volume || { master: 1, music: 1, sfx: 1 };
  audio.setVolume(v.master ?? 1);
  audio.setMuted(!!profile.muted);
  setBusVolume('music', v.music ?? 1);
  setBusVolume('sfx', v.sfx ?? 1);
  setBusVolume('amb', v.sfx ?? 1);
}
function setBusVolume(name, v) {
  if (audio.nodes && audio.nodes[name] && BUS_BASE[name] !== undefined) audio.nodes[name].gain.value = BUS_BASE[name] * v;
}

// ---------------------------------------------------------------- input: keyboard
function syncKeyInput() {
  const k = game.input.keys;
  game.input.x = (k.right ? 1 : 0) - (k.left ? 1 : 0);
  game.input.y = (k.up ? 1 : 0) - (k.down ? 1 : 0);
}

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

function setPaused(v) {
  if (!game.started || game.over) v = false;
  game.paused = !!v;
  game.uiPaused = !!v;
  pauseOverlay.hidden = !game.paused;
  hud.setPaused(false);
  if (game.paused) { audio.stop(); } else { audio.start(); audio.init(); }
  if (game.paused) {
    if (volMaster) volMaster.value = String(Math.round((profile.volume.master ?? 1) * 100));
    if (volMusic) volMusic.value = String(Math.round((profile.volume.music ?? 1) * 100));
    if (volSfx) volSfx.value = String(Math.round((profile.volume.sfx ?? 1) * 100));
    if (muteBtn) muteBtn.textContent = audio.muted ? 'ON' : 'OFF';
    if (vowSel) vowSel.value = game.vow || 'none';
  }
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'Escape') {
    if (game.started && !game.over) setPaused(!game.uiPaused);
    return;
  }
  if (game.killcam && game.killcam.active && !game.defeat) { game.skipKillcam(); return; }
  if (game.introActive) { game.skipIntro(); return; }
  // v4.4 #14 INSTANT RETRY — on defeat one press of R or Enter restarts immediately (no confirm, no fade, no menu)
  if (game.defeat && (e.code === 'KeyR' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
    if (!e.repeat) restart();
    return;
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (!game.started) { startGame(); return; }
    if (game.endShown) { restart(); return; }
    return;
  }
  if (e.repeat) return;
  if (KEYMAP[e.code]) {
    game.input.keys[KEYMAP[e.code]] = true; syncKeyInput();
    if (!game.started) { startGame(); return; }
    if (game.uiPaused) return;
    return;
  }
  if (!game.started) return;                 // v3: M/H/P on the title no longer start the game
  if (e.code === 'KeyP') { setPaused(!game.uiPaused); return; }
  if (game.uiPaused) return;
  switch (e.code) {
    case 'KeyJ': game.tryLight(); break;
    case 'KeyK': game.tryHeavy(); break;
    case 'KeyE': game.tryCinder(); break;
    case 'KeyQ': game.tryLance(); break;
    case 'KeyG': game.tryMend(); break;
    case 'KeyF': case 'KeyL': game.tryParry(); break;
    case 'Space': case 'ShiftLeft': case 'ShiftRight': game.tryContext(); break;
    case 'KeyR': game.tryEstus(); break;
    case 'Tab': game.toggleLock(); break;
    case 'KeyM': audio.setMuted(!audio.muted); profile.muted = audio.muted; applyVolumes(); if (muteBtn) muteBtn.textContent = audio.muted ? 'ON' : 'OFF'; game.saveProfile(); break;
    case 'KeyH': hud.toggleLegend(); break;
    default: break;
  }
});

window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) { game.input.keys[KEYMAP[e.code]] = false; syncKeyInput(); }
});

window.addEventListener('blur', () => {
  for (const k in game.input.keys) game.input.keys[k] = false;
  syncKeyInput();
});

// ---------------------------------------------------------------- input: mouse + pointer lock (PC)
function requestLock() {
  if (game.touchMode) return;
  try {
    const p = canvas.requestPointerLock && canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* pointer lock unavailable (headless / iframe) — lock-on camera still works */ }
}

// v3.1 PC controls: LMB = Light, MMB = Parry, RMB = Heavy (or RMB-drag = free camera when pointer lock is not
// available). Every keyboard binding (J/K/F/Space/Shift/E/Q/R/Tab) keeps working in parallel.
let rmbDrag = null;
canvas.addEventListener('mousedown', (e) => {
  if (!game.started) { startGame(); return; }
  // v4.4 #14: a click during the death cam / defeat screen is a retry (one click, no confirmation)
  if (game.defeat) { restart(); return; }
  if (game.killcam && game.killcam.active) { game.skipKillcam(); return; }
  if (game.introActive) { game.skipIntro(); return; }
  if (game.endShown) { restart(); return; }
  if (game.uiPaused) return;
  if (game.touchMode) return;                 // touch uses its own buttons only — a tap on the canvas is a camera drag
  if (e.button === 0) {
    game.tryLight();
    if (!document.pointerLockElement && !game.over) requestLock();
  } else if (e.button === 2) {
    if (document.pointerLockElement === canvas) game.tryHeavy();
    else rmbDrag = { x: e.clientX, y: e.clientY, moved: 0 };
  } else if (e.button === 1) {
    e.preventDefault(); game.tryParry();
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 2 && rmbDrag) {
    if (rmbDrag.moved < 8 && game.started && !game.uiPaused && !game.paused && !game.over) game.tryHeavy();
    rmbDrag = null;
  }
});
window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) {
    if (!game.started || game.paused || game.overview) return;
    if (!game.lockOn) game.camYaw -= e.movementX * 0.0024;
    game.camPitch = clamp(game.camPitch + e.movementY * 0.0018, 0.08, 0.9);
    return;
  }
  if (rmbDrag && game.started && !game.paused && !game.overview) {
    const dx = e.clientX - rmbDrag.x, dy = e.clientY - rmbDrag.y;
    rmbDrag.moved += Math.abs(dx) + Math.abs(dy);
    rmbDrag.x = e.clientX; rmbDrag.y = e.clientY;
    if (rmbDrag.moved >= 8) {
      if (game.lockOn) game.lockOn = false;      // free-look: release the lock-on orbit
      game.camYaw -= dx * 0.006; game.camPitch = clamp(game.camPitch + dy * 0.004, 0.08, 0.9);
    }
  }
});

// ---------------------------------------------------------------- start / end / pause buttons
const startBtn = document.getElementById('startBtn');
const endBtn = document.getElementById('endBtn');
pauseOverlay = document.getElementById('pauseOverlay');
resumeBtn = document.getElementById('resumeBtn');
restartBtn = document.getElementById('restartBtn');
controlsBtn = document.getElementById('controlsBtn');
muteBtn = document.getElementById('muteBtn');
volMaster = document.getElementById('volMaster');
volMusic = document.getElementById('volMusic');
volSfx = document.getElementById('volSfx');
qualitySelect = document.getElementById('qualitySel');
vowSel = document.getElementById('vowSel');

function startGame(forceTutorial = false) {
  if (game.started || !modelsReady) return;            // v4: wait for the GLB knights
  if (forceTutorial) game.pendingTutorial = true;
  audio.init();
  applyVolumes();
  game.start();
  requestLock();
}
function restart() {
  const t0 = performance.now();
  game.reset();
  game.resume();
  audio.setMusicState('p1');
  hud.setEnd(null);
  game.lastRetryMs = +(performance.now() - t0).toFixed(2);
  game.retryCount = (game.retryCount || 0) + 1;
}
startBtn.addEventListener('click', (e) => { e.stopPropagation(); startGame(); });
// v3.1: title TRAINING button starts the hall straight into Practice Beats (?tutorial=1 also forces it)
const trainBtn = document.getElementById('trainBtn');
if (trainBtn) trainBtn.addEventListener('click', (e) => { e.stopPropagation(); startGame(true); });
const tutSkip = document.getElementById('tutSkip');
if (tutSkip) tutSkip.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); game.skipTutorial(); });
endBtn.addEventListener('click', (e) => { e.stopPropagation(); restart(); });
if (resumeBtn) resumeBtn.addEventListener('click', () => setPaused(false));
if (restartBtn) restartBtn.addEventListener('click', () => { setPaused(false); restart(); });
if (controlsBtn) controlsBtn.addEventListener('click', () => { hud.toggleLegend(); const on = !hud.el.legend.classList.contains('hidden'); controlsBtn.textContent = on ? 'HIDE' : 'SHOW'; });
if (muteBtn) muteBtn.addEventListener('click', () => { audio.setMuted(!audio.muted); profile.muted = audio.muted; applyVolumes(); muteBtn.textContent = audio.muted ? 'ON' : 'OFF'; game.saveProfile(); });
if (volMaster) volMaster.addEventListener('input', () => { profile.volume.master = Number(volMaster.value) / 100; applyVolumes(); game.saveProfile(); });
if (volMusic) volMusic.addEventListener('input', () => { profile.volume.music = Number(volMusic.value) / 100; applyVolumes(); game.saveProfile(); });
if (volSfx) volSfx.addEventListener('input', () => { profile.volume.sfx = Number(volSfx.value) / 100; applyVolumes(); game.saveProfile(); });
if (qualitySelect) qualitySelect.addEventListener('change', () => { qualityLocked = true; profile.quality = qualitySelect.value; applyQuality(qualitySelect.value); game.saveProfile(); });
if (vowSel) vowSel.addEventListener('change', () => { game.setVow(vowSel.value); });
document.querySelectorAll('.vow-btn').forEach((b) => b.addEventListener('click', () => {
  game.setVow(b.dataset.vow);
  document.querySelectorAll('.vow-btn').forEach((o) => o.classList.toggle('on', o === b));
  if (vowSel) vowSel.value = b.dataset.vow;
}));

// ---------------------------------------------------------------- resize
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  const prMax = currentQuality === 'high' ? 2 : (currentQuality === 'mid' ? 1.5 : 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, prMax));
  renderer.setSize(w, h, false);
  if (composer) composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);
onResize();

// ---------------------------------------------------------------- main loop (freeze guard + adaptive quality)
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, lowFpsWindow = 0, guardFrame = 0;
const _fwd = new THREE.Vector3(), _up = new THREE.Vector3();
function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = clamp(rawDt, 0, 0.05);
  // freeze guard: after a long stall (>250 ms) simulate every other frame only
  if (rawDt > 0.25) guardFrame = 2;
  if (guardFrame > 0) { guardFrame--; if (guardFrame > 0) return; }
  fpsAcc += rawDt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    const fps = fpsFrames / fpsAcc;
    game.fps = Math.round(fps);
    // adaptive quality: a 3 s rolling window under 45 FPS drops one tier (unless ?quality= is pinned)
    if (!qualityLocked && fps < 45) { lowFpsWindow += fpsAcc; if (lowFpsWindow >= 3 && currentQuality !== 'low') { applyQuality(currentQuality === 'high' ? 'mid' : 'low'); lowFpsWindow = 0; } }
    else lowFpsWindow = 0;
    fpsAcc = 0; fpsFrames = 0;
  }
  if (!game.paused) {
    // v4.2: adapt the reflection cadence to the measured frame rate — 60 fps GPU: every 3rd frame; a weak GPU
    // (fps < 40): every 12th; software GL (fps < 15): only the first frame (captures still force it)
    if (reflection) reflection.frameSkip = (game.fps > 0 && game.fps < 40) ? (game.fps < 15 ? 1000000 : 12) : 3;
    game.update(dt);
    game.render();
    renderFrame();
    // audio listener follows the camera; ambience crackle bed knows how many fires burn
    if (audio.ready) {
      camera.getWorldDirection(_fwd); _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      audio.setListener(camera.position, _fwd, _up);
      audio.tickAmbience(dt, game.arena ? game.arena.fireZones.filter((z) => z.active) : []);
    }
    // DOM letterbox state (riposte 0.4 s, killcam, epilogue, phase shift)
    document.body.classList.toggle('letterbox-on', (game.letterboxT > 0) || !!(game.killcam && game.killcam.active) || !!game.epilogueActive);
  }
}
requestAnimationFrame(loop);

// ---------------------------------------------------------------- debug / shorts capture hook
window.__SOULS_DEBUG__ = {
  game, scene, camera, renderer, hud, audio, tex, profile,
  ready: () => modelsReady,
  waitReady: () => assetBoot,
  modelInfo: () => game.getModelInfo(),
  start: () => { startGame(); return game.getState(); },
  pause: () => { game.paused = true; return true; },
  resume: () => { game.paused = false; return false; },
  setPaused: (v) => { setPaused(v); return game.paused; },
  step: (dt = 1 / 60) => { const s = game.step(dt); renderFrame(); return s; },
  advance: (dt = 1 / 60) => game.step(dt),
  // v3.1: batch fixed steps in one round-trip (same as advance() × n, returns the last state) — keeps long verification runs fast
  advanceN: (n = 1) => { let s = null; const dt = 1 / 60; for (let i = 0; i < n; i++) s = game.step(dt); return s; },
  reset: () => { game.reset(); game.render(); renderFrame(); return game.getState(); },
  renderOnce: () => { renderFrame(true); return true; },
  triggerBossChargeIntoPillar: (i) => game.triggerBossChargeIntoPillar(i),
  triggerBrazierTopple: (i) => game.triggerBrazierTopple(i),
  triggerPillarLeap: (i) => game.triggerPillarLeap(i),
  triggerParry: () => game.triggerParry(),
  triggerVault: () => game.triggerVault(),
  plunge: () => game.plunge(),
  attackLight: () => game.tryLight(),
  attackHeavy: () => game.tryHeavy(),
  cinder: () => game.tryCinder(),
  lance: () => game.tryLance(),
  mend: () => game.tryMend(),
  retry: () => { restart(); return game.getState(); },
  setEmber: (v) => game.setEmber(v),
  pressParry: () => game.tryParry(),
  roll: () => game.tryContext(),
  dodge: () => game.tryContext(),
  quickstep: (x = 0, z = -1) => game.startQuickstep({ x, z }),
  perfectDodge: () => { game.triggerPerfectDodge(); return game.getState(); },
  counterStep: () => game.startCounterStep(),
  setLock: (v) => { game.lockOn = !!v; return game.lockOn; },
  setCamDist: (v) => { game.camDistOverride = v || null; return game.camDistOverride; },
  setFlash: (k) => { game.playerRig.setFlash(k, 0xffd27a); game.bossRig.setFlash(k, 0xffd9a6); return k; },
  spawnAfterimage: () => !!game._spawnAfterimage(),
  estus: () => game.tryEstus(),
  toggleLock: () => game.toggleLock(),
  // v2.1 camera occlusion
  triggerCameraOcclusion: (i) => game.triggerCameraOcclusion(i),
  setCameraOcclusion: (on) => game.setCameraOcclusion(on),
  setOverview: (on) => { game.setOverview(on); renderFrame(); return game.overview; },
  // v3.1 PBR realism + touch/tutorial debug
  pbr: () => ({
    env: !!scene.environment, envMap: !!envMap, shadows: renderer.shadowMap.enabled,
    castShadow: !!(game.arena && game.arena.moonLight && game.arena.moonLight.castShadow),
    shadowMapSize: game.arena && game.arena.moonLight ? game.arena.moonLight.shadow.mapSize.x : 0,
    exposure: renderer.toneMappingExposure, toneMapping: renderer.toneMapping,
    fogExp2: !!(scene.fog && scene.fog.isFogExp2), fogDensity: scene.fog && scene.fog.density ? +scene.fog.density.toFixed(4) : 0,
    fogType: scene.fog ? scene.fog.type : '', quality: currentQuality, ...renderTier,
  }),
  touch: () => game.touchMode,
  startTutorial: () => game.startTutorial(true),
  skipTutorial: () => game.skipTutorial(),
  tutorialState: () => game.getTutorialState(),
  hideBanner: () => {
    const el = hud.el.banner;
    el.style.transition = 'none'; hud.hideBanner(); el.style.opacity = '0';
    return true;
  },
  // v3 capture hooks
  setQuality: (q) => applyQuality(q),
  getQuality: () => currentQuality,
  post: () => ({ composer: !!composer, bloom: !!(bloomPass && bloomPass.enabled), quality: currentQuality, locked: qualityLocked, motionBlurPass: !!motionBlurPass, motionBlurEnabled: !!(motionBlurPass && motionBlurPass.enabled) }),
  bloomPass: () => bloomPass,
  composer: () => composer,
  motionBlurPass: () => motionBlurPass,
  // v4.2 graphical / hit-feel readouts
  v42: () => game.getV42(),
  skeletal: () => game.getSkeletal(),
  reflection: () => reflection.info(),
  reflectionSetEnabled: (on) => { reflection.enabled = !!on; reflection.mesh.visible = !!on; return reflection.info(); },
  motionBlur: () => {
    const k = game.motionBlur ? game.motionBlur.k : 0;
    const strength = Math.min(MOTION_BLUR_MAX, Math.max(0, k) * MOTION_BLUR_MAX);
    const enabled = currentQuality === 'high' && !!composer && strength > 0.0008;
    return {
      k: +k.toFixed(3), tag: game.motionBlur ? game.motionBlur.tag : '',
      strength: +strength.toFixed(5), enabled,
      appliedStrength: motionBlurPass ? +motionBlurPass.uniforms.uStrength.value.toFixed(5) : 0,
      passEnabled: !!(motionBlurPass && motionBlurPass.enabled),
      hasPass: !!motionBlurPass, maxStrength: MOTION_BLUR_MAX, taps: 8, quality: currentQuality,
    };
  },
  skipIntro: () => game.skipIntro(),
  triggerPhaseShift: () => game.triggerPhaseShift(),
  triggerOathBroken: (i) => game.triggerOathBroken(i),
  triggerEndingChoice: (kind) => game.triggerEndingChoice(kind),
  playKillcam: (kind) => game.playKillcam(kind || 'kill'),
  setKillcamCamera: (v) => game.setKillcamCamera(v),
  setVow: (v) => game.setVow(v),
  getProfile: () => game.profile,
  saveProfile: () => game.saveProfile(),
  playAudioState: async (state, seconds, sfx) => {
    const mod = await import(new URL('../packages/choir-of-ash-audio.js', import.meta.url).href);
    return mod.renderState(state, seconds || 8, sfx || []);
  },
  playAudioConfig: async () => {
    const mod = await import(new URL('../packages/choir-of-ash-audio.js', import.meta.url).href);
    return { mix: mod.MUSIC_MIX, bus: mod.BUS_BASE, send: mod.REVERB_SEND };
  },
  getState: () => game.getState(),
  // v4.1 affordance readout: pillar seam/ring stages, brazier highlight + spill, parry glint state
  affordance: () => game.getAffordance(),
};

// (?autostart=1 is handled inside assetBoot once the GLBs are mounted)
