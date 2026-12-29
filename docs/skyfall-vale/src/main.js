// Skyfall Vale — main bootstrap: renderer, post-processing, camera, input, game loop, debug API
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { clamp, lerp, damp, dampAngle } from './util.js';
import { SkySystem } from './sky.js';
import { buildTerrain, buildWater, terrainHeight, WATER_Y, PLATEAU_Y } from './terrain.js';
import { buildWorld, SPOTS } from './world.js';
import { Effects } from './effects.js';
import { AudioSys } from './audio.js';
import { Player } from './player.js';
import { Enemies } from './enemies.js';
import { Quests } from './quests.js';
import { Hud } from './hud.js';
import { loadAssets, ASSET } from './assets.js';

// v2: preload the bundled CC0 PBR textures + photoscanned models before building the world (all local, zero CDN)
await loadAssets();

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 2600);
scene.add(camera);

// ── build world ──
const sky = new SkySystem(scene);
const terrain = buildTerrain(scene, ASSET);
const water = buildWater(scene);
const world = buildWorld(scene, ASSET);
const effects = new Effects(scene, camera);
const audio = new AudioSys();
const hud = new Hud();

// post-processing: render → restrained bloom → tonemap/output
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.3, 0.62, 0.86);
composer.addPass(bloom);
// gentle grade: warm golden-hour tint, mild saturation lift and a soft lens vignette (applied before the tonemap)
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uWarm: { value: new THREE.Vector3(1.06, 1.0, 0.92) }, uSat: { value: 1.1 }, uVig: { value: 0.22 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec3 uWarm; uniform float uSat, uVig;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(l), c, uSat), 0.0);
      c *= uWarm;
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - smoothstep(0.38, 0.98, d) * uVig;
      gl_FragColor = vec4(c, 1.0);
    }`,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);
composer.addPass(new OutputPass());

// ── game state ──
const game = {
  state: 'title', // title | play | dead | clear
  dialogue: false,
  hitstop: 0,
  time: 0, playTime: 0,
  camYaw: SPOTS.spawn.yaw, camPitch: 0.2, camDist: 6.9,
  freeCam: null,
  shotMode: null,
  stats: { hits: 0, kills: 0, deaths: 0, landings: 0, hitsTaken: 0 },
  lastSafe: { x: SPOTS.spawn.x, z: SPOTS.spawn.z, yaw: SPOTS.spawn.yaw },
  safeTimer: 0,
  sky, terrain, water, world, effects, audio, hud, scene, camera, renderer, composer, bloom,
  toast(msg, dur) { hud.toast(msg, dur); },
  onDialogue(on) { game.dialogue = on; },
  onClear() { onClear(); },
};

const player = new Player(scene, effects, audio, world.T.wing, {
  onHurt(n) { hud.hurtFlash(); audio.hurt(); game.stats.hitsTaken++; },
  onDeath() { onPlayerDeath(); },
  onLand() { },
  onAttackActive(pl, info) {
    const res = enemies.hitTest(pl, info);
    if (!res) return;
    pl.markHitLanded();
    const heavy = res.heavy;
    game.hitstop = Math.max(game.hitstop, heavy ? 0.105 : 0.062);
    effects.shake(heavy ? 0.5 : 0.26);
    audio.hit(heavy);
    const p = new THREE.Vector3(res.x, res.y, res.z);
    effects.burst(p, { tex: 'spark', count: heavy ? 20 : 12, color: [1.0, 0.8, 0.45], speed: heavy ? 10 : 7.5, up: 2.4, life: 0.45, s0: 0.26, s1: 0.02, gravity: -15, radius: 0.45 });
    effects.burst(p, { tex: 'dust', count: heavy ? 12 : 7, color: [0.74, 0.7, 0.62], speed: 4.5, up: 1.2, life: 0.6, s0: 0.5, s1: 1.8, gravity: -3, drag: 1.8, radius: 0.5 });
    effects.ring(new THREE.Vector3(p.x, p.y - 0.6, p.z), { r0: 0.4, r1: heavy ? 3.4 : 2.3, life: 0.28, color: 0xffd9a0 });
    game.stats.hits++;
    if (res.killed) hud.hurtFlash && null;
  },
});
game.player = player;
player.teleport(SPOTS.spawn.x, SPOTS.spawn.z, SPOTS.spawn.yaw);
game.lastSafe = { x: SPOTS.spawn.x, z: SPOTS.spawn.z, yaw: SPOTS.spawn.yaw };

const enemies = new Enemies(scene, effects, audio, player, {
  onEnemyKilled(e) {
    game.stats.kills++;
    if (e.type === 'warden') {
      quests.onWardenKilled();
      game.toast('The Ancient Warden falls', 3.0);
    } else {
      game.toast('Stone Sentinel shattered', 1.8);
    }
  },
  // the knight's blade actually lands on the player: a brief hit-stop sells the weight of the cleave
  onEnemySlamHit(warden) { game.hitstop = Math.max(game.hitstop, warden ? 0.085 : 0.05); },
});
enemies.init(ASSET.tex['rock_wall_02']);
game.enemies = enemies;

const quests = new Quests(game);
game.quests = quests;

// ── input ──
const keys = new Set();
const edges = { jump: false, glide: false, attack: false, roll: false, interact: false, time: false, mute: false };
let pointerLocked = false;
let unlockedMode = false;
let dragging = false;
let lockAttemptAt = 0;

const isPlay = () => game.state === 'play';

window.addEventListener('keydown', (e) => {
  if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); return; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'Space') edges.jump = true;
  if (e.code === 'KeyG') edges.glide = true;
  if (e.code === 'KeyE') edges.interact = true;
  if (e.code === 'KeyT') edges.time = true;
  if (e.code === 'KeyM') edges.mute = true;
  if (e.code === 'KeyK') edges.attack = true; // keyboard fallback for strike
  if (e.code === 'KeyL' || e.code === 'ControlLeft' || e.code === 'ControlRight') edges.roll = true;
  if ((e.code === 'Enter') && game.state === 'title') startGame();
});
window.addEventListener('keyup', (e) => { keys.delete(e.code); });
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (!isPlay()) return;
  if (e.button === 1) return;
  if (!pointerLocked && !unlockedMode) {
    lockAttemptAt = performance.now();
    try { const p = canvas.requestPointerLock && canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { unlockedMode = true; }); } catch (_) { unlockedMode = true; }
    // if the lock does not arrive soon, fall back to unlocked (drag-look) mode
    setTimeout(() => { if (!pointerLocked) unlockedMode = true; }, 350);
    dragging = true;
  }
  if (e.button === 0) { edges.attack = true; dragging = true; }
  if (e.button === 2) { edges.roll = true; }
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) dragging = false; });
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (pointerLocked) unlockedMode = false; else dragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (!isPlay()) return;
  if (pointerLocked || (unlockedMode && dragging && e.buttons)) {
    const mx = pointerLocked ? e.movementX : e.movementX || 0, my = pointerLocked ? e.movementY : e.movementY || 0;
    game.camYaw -= mx * 0.0023;
    game.camPitch = clamp(game.camPitch + my * 0.0019, -0.3, 1.12);
  }
});
window.addEventListener('wheel', (e) => {
  if (!isPlay()) return;
  game.camDist = clamp(game.camDist + Math.sign(e.deltaY) * 0.6, 3.6, 12);
}, { passive: true });

// ── start / clear / death flows ──
function startGame() {
  if (game.state !== 'title') return;
  audio.init();
  audio.uiClick();
  hud.showTitle(false);
  hud.showHud(true);
  game.state = 'play';
  hud.fadeTo(false, 0.8);
  try { if (canvas.requestPointerLock) { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { unlockedMode = true; }); } } catch (_) { unlockedMode = true; }
  setTimeout(() => { if (!pointerLocked) unlockedMode = true; }, 300);
  hud.toast('Find Elder Maren by the village well', 3.6);
  hud.timeFlash(sky.presets[sky.index].name);
}
document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('keepBtn').addEventListener('click', () => {
  hud.hideClear();
  game.state = 'play';
  audio.uiClick();
  try { canvas.requestPointerLock && canvas.requestPointerLock(); } catch (_) { /* unlocked drag-look */ }
});

let deadT = 0;
function onPlayerDeath() {
  game.state = 'dead'; deadT = 0; game.stats.deaths++;
  audio.death();
  hud.fadeTo(true, 0.9);
}
function respawn() {
  enemies.resetAggro();
  player.dead = false; player.hp = player.maxHp; player.stamina = player.maxStamina;
  player.invuln = 2.0;
  player.teleport(game.lastSafe.x, game.lastSafe.z, game.lastSafe.yaw);
  game.camYaw = game.lastSafe.yaw; game.camPitch = 0.2;
  game.state = 'play';
  hud.fadeTo(false, 0.9);
  game.toast('The wind carries you back', 2.8);
}
function onClear() {
  if (game.state === 'clear') return;
  game.state = 'clear';
  try { document.exitPointerLock && document.exitPointerLock(); } catch (_) { /* noop */ }
  const s = game.stats;
  const mm = Math.floor(game.playTime / 60), ss = Math.floor(game.playTime % 60);
  setTimeout(() => {
    hud.showClear({ time: `${mm}:${String(ss).padStart(2, '0')}`, kills: s.kills, rings: 3, deaths: s.deaths });
  }, 900);
}

// ── camera placement ──
const camTarget = new THREE.Vector3();
const camDesired = new THREE.Vector3();
const camShake = new THREE.Vector3();
const camPos = new THREE.Vector3();

function updateCamera(dt, simDt) {
  if (game.freeCam) {
    const f = game.freeCam;
    camera.position.set(f.pos[0], f.pos[1], f.pos[2]);
    camera.lookAt(f.look[0], f.look[1], f.look[2]);
    camera.fov = f.fov || 55; camera.updateProjectionMatrix();
    return;
  }
  if (game.state === 'title' || game.shotMode === 'title') {
    const t = game.time;
    const px = -13 + Math.sin(t * 0.045) * 1.4, py = 9.6 + Math.sin(t * 0.06) * 0.3, pz = 55 + Math.cos(t * 0.04) * 1.0;
    camera.position.set(px, py, pz);
    camera.lookAt(22, 23, -42);
    camera.fov = 56; camera.updateProjectionMatrix();
    return;
  }
  // orbit camera with terrain collision (march along the boom)
  camTarget.set(player.pos.x, player.pos.y + 1.7, player.pos.z);
  const cp = Math.cos(game.camPitch), sp = Math.sin(game.camPitch);
  const bx = Math.sin(game.camYaw) * cp, by = sp, bz = Math.cos(game.camYaw) * cp;
  let bestT = 0.12;
  for (let i = 1; i <= 18; i++) {
    const t = i / 18;
    const d = game.camDist * t;
    const x = camTarget.x + bx * d, y = camTarget.y + by * d, z = camTarget.z + bz * d;
    const gh = terrainHeight(x, z);
    if (y < gh + 0.55) break;
    bestT = t;
  }
  const d = game.camDist * bestT;
  camPos.set(camTarget.x + bx * d, camTarget.y + by * d, camTarget.z + bz * d);
  const gh = terrainHeight(camPos.x, camPos.z);
  if (camPos.y < gh + 0.45) camPos.y = gh + 0.45;
  if (camPos.y < WATER_Y + 0.35) camPos.y = WATER_Y + 0.35;
  effects.shakeOffset(camShake);
  camera.position.copy(camPos).add(camShake);
  camera.lookAt(camTarget.x, camTarget.y - 0.15, camTarget.z);
  // FOV: widen with glide speed / sprint
  const spd = Math.hypot(player.hvx, player.hvz);
  const targetFov = player.gliding ? 60 + clamp((spd - 9) * 1.5, 0, 22) : (player.sprinting ? 64 : 60);
  camera.fov = damp(camera.fov, targetFov, 5, dt);
  camera.updateProjectionMatrix();
}

// ── resize ──
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);

// ── main loop ──
const clock = new THREE.Clock();
let ready = false;
let devSkipRender = false;
let devPaused = false;
let fadeAt = -1;

function buildInput() {
  const active = isPlay() && !game.dialogue;
  const inp = {
    moveZ: active ? ((keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)) : 0,
    moveX: active ? ((keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)) : 0,
    sprint: active && (keys.has('ShiftLeft') || keys.has('ShiftRight')),
    jumpPressed: active && edges.jump,
    jumpHeld: active && keys.has('Space'),
    glidePressed: active && edges.glide,
    attackPressed: active && edges.attack,
    rollPressed: active && edges.roll,
  };
  // global keys
  if (edges.time) { sky.cycle(); hud.timeFlash(sky.presets[sky.index].name); audio.uiClick(); }
  if (edges.mute) { audio.init(); const m = audio.toggleMute(); document.body.classList.toggle('muted', m); }
  if (edges.interact && isPlay()) { quests.interact(); }
  edges.jump = edges.glide = edges.attack = edges.roll = edges.interact = edges.time = edges.mute = false;
  return inp;
}

function frame() {
  requestAnimationFrame(frame);
  const rawDt = devPaused ? 0 : Math.min(clock.getDelta(), 0.05);
  if (devPaused) clock.getDelta();
  game.time += rawDt;

  // hit-stop: briefly slow the simulation while keeping the camera/UI alive
  let simDt = rawDt;
  if (game.hitstop > 0) { game.hitstop -= rawDt; simDt = rawDt * 0.03; }

  const inp = buildInput();

  if (game.state === 'play' || game.state === 'dead' || game.state === 'clear') {
    if (game.state === 'play') game.playTime += rawDt;
    player.update(game.state === 'dead' ? 0 : simDt, inp, game.camYaw, world.colliders);
    if (player.gliding) game.camYaw = dampAngle(game.camYaw, player.yaw, 3.2, rawDt);
    // safe-point memory for respawn
    game.safeTimer += rawDt;
    if (game.safeTimer > 1.2 && player.grounded && !player.dead) {
      game.safeTimer = 0;
      let danger = false;
      for (const e of enemies.list) if (e.alive && e.aggro && Math.hypot(e.x - player.pos.x, e.z - player.pos.z) < 34) { danger = true; break; }
      if (!danger) { game.lastSafe.x = player.pos.x; game.lastSafe.z = player.pos.z; game.lastSafe.yaw = player.yaw; }
    }
    enemies.update(simDt, player);
    quests.update(rawDt, camera);

    if (game.state === 'dead') {
      deadT += rawDt;
      if (deadT > 1.9) { player.dead = false; respawn(); }
    }
    // audio ambience
    const distFall = Math.hypot(player.pos.x - 18, (player.pos.z + 44) * 0.8, (player.pos.y - 30) * 1.2);
    audio.update(rawDt, {
      speed: Math.hypot(player.hvx, player.hvz) * (player.gliding ? 1.4 : 1), gliding: player.gliding,
      altitude: player.pos.y - terrainHeight(player.pos.x, player.pos.z), distFall: Math.hypot(player.pos.x - 18, player.pos.z + 44),
      night: sky.cur.night,
    });
    effects.update(rawDt, player.gliding, clamp((Math.hypot(player.hvx, player.hvz) - 8) / 14, 0, 1));
    hud.update(rawDt, { player, quests, sky, groundY: terrainHeight(player.pos.x, player.pos.z) });
  } else {
    effects.update(rawDt, false, 0);
  }

  sky.update(rawDt, camera, { x: player.pos.x, y: player.pos.y, z: player.pos.z });
  water.update(simDt, sky, camera);
  world.update(simDt, sky, camera);
  updateCamera(rawDt, simDt);

  renderer.toneMappingExposure = sky.cur.exposure;
  bloom.strength = sky.cur.bloom;
  gradePass.uniforms.uWarm.value.set(sky.cur.grade.r, sky.cur.grade.g, sky.cur.grade.b);
  if (!devSkipRender) composer.render();

  if (!ready) {
    ready = true;
    hud.setLoading(false);
    fadeAt = game.time + 0.05;
    window.__skyReady = true;
  }
  if (fadeAt >= 0 && game.time >= fadeAt) { hud.fadeTo(false, 1.0); fadeAt = -1; }
}

// keep the canvas crisp after the first gesture too
window.addEventListener('pointerdown', () => { audio.init(); }, { once: true });

// ── debug / verification API ──
window.__sky = {
  game, player, enemies, quests, sky, world, effects, audio, hud, camera, renderer, scene, bloom, composer,
  start: startGame,
  state() {
    return {
      mode: game.state, stage: quests.stage, dialogue: quests.dialogue.active,
      pos: { x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2) },
      yaw: +player.yaw.toFixed(3), camYaw: +game.camYaw.toFixed(3),
      grounded: player.grounded, gliding: player.gliding, vy: +player.vy.toFixed(2),
      speed: +Math.hypot(player.hvx, player.hvz).toFixed(2),
      hp: +player.hp.toFixed(1), stamina: +player.stamina.toFixed(1),
      attacking: player.attackT >= 0, rolling: player.rollT >= 0, hitstop: +game.hitstop.toFixed(3),
      lanternsLit: quests.lanternsLit, ringsPassed: quests.ringsPassed,
      time: sky.index, timeName: sky.presets[sky.index].name,
      enemiesAlive: enemies.aliveCount(), wardenHp: enemies.warden ? enemies.warden.hp : -1, wardenState: enemies.warden ? enemies.warden.state : '-',
      objective: quests.getObjective(), prompt: quests.getPrompt(),
      stats: { ...game.stats, playerLandings: player.stats.landings, swings: player.stats.swings, steps: player.stats.steps, rolls: player.stats.rolls },
      audio: { ready: audio.ready, peak: +audio.peak.toFixed(4), peakEver: +audio.peakEver.toFixed(4), played: audio.played, muted: audio.muted },
      fov: +camera.fov.toFixed(1),
    };
  },
  teleport(x, z, yaw = null) {
    player.teleport(x, z, yaw);
    if (yaw !== null) game.camYaw = yaw;
  },
  glideAt(x, y, z, yaw) {
    player.teleport(x, z, yaw, y);
    player.grounded = false; player.gliding = true; player.glideSpeed = 15; player.vy = -2.35;
    player.hvx = -Math.sin(yaw) * 15; player.hvz = -Math.cos(yaw) * 15;
    game.camYaw = yaw; game.camPitch = 0.22;
  },
  setCam(yaw, pitch, dist) { game.camYaw = yaw; if (pitch !== undefined) game.camPitch = pitch; if (dist !== undefined) game.camDist = dist; },
  setTime(i, instant = true) { sky.setTime(i, instant); hud.timeFlash(sky.presets[sky.index].name); },
  freeCam(px, py, pz, lx, ly, lz, fov = 55) { game.freeCam = { pos: [px, py, pz], look: [lx, ly, lz], fov }; },
  clearFreeCam() { game.freeCam = null; },
  shotTitle(on) { game.shotMode = on ? 'title' : null; },
  interact() { return quests.interact(); },
  attack() { edges.attack = true; },
  roll() { edges.roll = true; },
  setHp(frac) { player.hp = player.maxHp * frac; },
  setWardenHp(h) { if (enemies.warden && enemies.warden.alive) enemies.warden.hp = h; },
  killWarden() { if (enemies.warden && enemies.warden.alive) enemies.damage(enemies.warden, 9999, true, player.pos.x, player.pos.z); },
  setStage(stage) { quests.stage = stage; if (stage === 'rings' || stage === 'done') { for (const r of quests.rings) r.group.visible = true; } },
  lightLantern(i) { const l = quests.lanterns[i]; if (l && !l.lit) quests._lightLantern(l); },
  passRing(i) { const r = quests.rings[i]; if (r && !r.passed) quests._passRing(r); },
  hideHud(hide) { document.body.style.setProperty('--hud-hidden', hide ? '1' : '0'); hudEl().style.display = hide ? 'none' : ''; },
  domText() { return document.body.innerText || ''; },
  forceUnlocked() { unlockedMode = true; try { document.exitPointerLock && document.exitPointerLock(); } catch (_) { /* noop */ } },
  face(x, z) { const dx = x - player.pos.x, dz = z - player.pos.z; player.yaw = Math.atan2(-dx, -dz); game.camYaw = player.yaw; },
  setYaw(y) { player.yaw = y; game.camYaw = y; },
  camState() { return { pos: camera.position.toArray().map(v => +v.toFixed(2)), fov: +camera.fov.toFixed(1), free: !!game.freeCam }; },
  activeEffects() { return { rings: effects.rings.filter(r => r.active).length, trail: effects.trailPts.length, shake: +effects.shakeAmp.toFixed(3) }; },
  // verification helper: skip rendering so logic tests run fast under software WebGL (screenshots re-enable it)
  devLowFx(on) { devSkipRender = !!on; return devSkipRender; },
  // freeze the simulation (but not renderOnce screenshots) so evidence captures land on an exact animation frame
  devPause(on) { devPaused = !!on; return devPaused; },
  // render N frames synchronously on demand (keeps the main thread idle between frames so headless captures never starve)
  renderOnce(n = 1) { for (let i = 0; i < n; i++) composer.render(); return true; },
};
function hudEl() { return document.getElementById('hud'); }

frame();
