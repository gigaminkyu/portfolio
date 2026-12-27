// Bootstrap: renderer, scene, procedural textures, input (keyboard / mouse / touch), RAF loop, debug hook.
import * as THREE from '../vendor/three.module.min.js';
import * as TEX from './textures.js';
import { Hud } from './hud.js';
import { AudioEngine } from './audio.js';
import { Game } from './game.js';
import { clamp } from './util.js';

const canvas = document.getElementById('stage');
const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- renderer & scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070d);
scene.fog = new THREE.Fog(0x070a13, 27, 64);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 240);

// ---------------------------------------------------------------- procedural textures
const tex = {
  floor: TEX.floorTexture(),
  wall: TEX.wallTexture(),
  pillar: TEX.pillarTexture(),
  crack: TEX.crackTexture(77),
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

// ---------------------------------------------------------------- hud, audio, game
const hud = new Hud();
const audio = new AudioEngine();
const game = new Game({ scene, camera, hud, audio, tex });

// ---------------------------------------------------------------- touch mode
function isTouchDevice() {
  if (params.has('touch')) return true;
  if (params.has('notouch')) return false;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return !!coarse || (navigator.maxTouchPoints > 0) || window.innerWidth <= 700;
}
function applyTouchMode() {
  const t = isTouchDevice();
  document.body.classList.toggle('touch', t);
  game.touchMode = t;
  if (t) game.lockOn = true;
  const lockBtn = document.querySelector('.tbtn[data-act="lock"]');
  if (lockBtn) lockBtn.classList.toggle('on', game.lockOn);
}
applyTouchMode();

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

window.addEventListener('keydown', (e) => {
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (!game.started) { startGame(); return; }
    if (game.endShown) { restart(); return; }
  }
  if (e.repeat) return;
  if (KEYMAP[e.code]) {
    game.input.keys[KEYMAP[e.code]] = true; syncKeyInput();
    if (!game.started) startGame();
    return;
  }
  if (!game.started) { if (e.code !== 'Escape') startGame(); return; }
  switch (e.code) {
    case 'KeyJ': game.tryLight(); break;
    case 'KeyK': game.tryHeavy(); break;
    case 'KeyE': game.tryCinder(); break;
    case 'KeyQ': game.tryLance(); break;
    case 'KeyF': case 'KeyL': game.tryParry(); break;
    case 'Space': case 'ShiftLeft': case 'ShiftRight': game.tryContext(); break;
    case 'KeyR': game.tryEstus(); break;
    case 'Tab': game.toggleLock(); break;
    case 'KeyM': audio.setMuted(!audio.muted); break;
    case 'KeyP': if (!game.over) { game.paused = !game.paused; hud.setPaused(game.paused); } break;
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

// ---------------------------------------------------------------- input: mouse + pointer lock
function requestLock() {
  if (game.touchMode) return;
  try {
    const p = canvas.requestPointerLock && canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* pointer lock unavailable (headless / iframe) — lock-on camera still works */ }
}

canvas.addEventListener('mousedown', (e) => {
  if (!game.started) { startGame(); return; }
  if (game.endShown) { restart(); return; }
  if (e.button === 0) {
    game.tryLight();
    if (!document.pointerLockElement && !game.over) requestLock();
  } else if (e.button === 2) {
    game.tryHeavy();
  }
});
window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (!game.started || game.paused || game.overview) return;
  if (!game.lockOn) game.camYaw -= e.movementX * 0.0024;
  game.camPitch = clamp(game.camPitch + e.movementY * 0.0018, 0.08, 0.9);
});

// ---------------------------------------------------------------- input: touch
const joyEl = document.getElementById('joystick');
const knobEl = document.getElementById('joyKnob');
let joyId = null, joyCx = 0, joyCy = 0;
const JOY_R = 40;

function joyStart(e) {
  if (joyId !== null) return;
  joyId = e.pointerId;
  const r = joyEl.getBoundingClientRect();
  joyCx = r.left + r.width / 2; joyCy = r.top + r.height / 2;
  try { joyEl.setPointerCapture(e.pointerId); } catch (err) { /* */ }
  e.preventDefault();
}
function joyMove(e) {
  if (e.pointerId !== joyId) return;
  let dx = e.clientX - joyCx, dy = e.clientY - joyCy;
  const l = Math.hypot(dx, dy);
  if (l > JOY_R) { dx *= JOY_R / l; dy *= JOY_R / l; }
  knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  game.input.x = dx / JOY_R;
  game.input.y = -dy / JOY_R;
  e.preventDefault();
}
function joyEnd(e) {
  if (e.pointerId !== joyId) return;
  joyId = null;
  knobEl.style.transform = 'translate(0px, 0px)';
  game.input.x = 0; game.input.y = 0;
}
joyEl.addEventListener('pointerdown', joyStart);
joyEl.addEventListener('pointermove', joyMove);
joyEl.addEventListener('pointerup', joyEnd);
joyEl.addEventListener('pointercancel', joyEnd);
joyEl.addEventListener('lostpointercapture', joyEnd);

document.querySelectorAll('.tbtn').forEach((btn) => {
  const act = btn.dataset.act;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    btn.classList.add('down');
    if (!game.started) { startGame(); return; }
    if (game.endShown) { restart(); return; }
    switch (act) {
      case 'light': game.tryLight(); break;
      case 'heavy': game.tryHeavy(); break;
      case 'cinder': game.tryCinder(); break;
      case 'lance': game.tryLance(); break;
      case 'parry': game.tryParry(); break;
      case 'context': game.tryContext(); break;
      case 'estus': game.tryEstus(); break;
      case 'lock':
        game.toggleLock();
        btn.classList.toggle('on', game.lockOn);
        break;
      default: break;
    }
  });
  const up = () => btn.classList.remove('down');
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
});

// stop iOS double-tap zoom / scrolling on the canvas
canvas.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });

// ---------------------------------------------------------------- start / end buttons
const startBtn = document.getElementById('startBtn');
const endBtn = document.getElementById('endBtn');

function startGame() {
  if (game.started) return;
  audio.init();
  game.start();
  if (!game.touchMode) requestLock();
}
function restart() {
  game.reset();
  game.resume();
  hud.setEnd(null);
  const lockBtn = document.querySelector('.tbtn[data-act="lock"]');
  if (lockBtn) lockBtn.classList.toggle('on', game.lockOn);
}
startBtn.addEventListener('click', (e) => { e.stopPropagation(); startGame(); });
endBtn.addEventListener('click', (e) => { e.stopPropagation(); restart(); });

// ---------------------------------------------------------------- resize
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  applyTouchMode();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);
onResize();

// ---------------------------------------------------------------- main loop
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) { game.fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0; }
  // While paused the simulation is frozen, so the last presented frame stays on the canvas:
  // skip the full re-render (explicit __SOULS_DEBUG__.step() calls still draw when needed).
  if (!game.paused) {
    game.update(dt);
    game.render();
    renderer.render(scene, camera);
  }
}
requestAnimationFrame(loop);

// ---------------------------------------------------------------- debug / shorts capture hook
window.__SOULS_DEBUG__ = {
  game, scene, camera, renderer, hud, audio, tex,
  start: () => { startGame(); return game.getState(); },
  pause: () => { game.pause(); return true; },
  resume: () => { game.resume(); return false; },
  step: (dt = 1 / 60) => { const s = game.step(dt); renderer.render(scene, camera); return s; },
  advance: (dt = 1 / 60) => game.step(dt),
  reset: () => { game.reset(); game.render(); renderer.render(scene, camera); return game.getState(); },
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
  setEmber: (v) => game.setEmber(v),
  pressParry: () => game.tryParry(),
  roll: () => game.tryContext(),
  estus: () => game.tryEstus(),
  toggleLock: () => game.toggleLock(),
  // v2.1 camera occlusion (method ② pillar/wall fade + method ① x-ray silhouette)
  triggerCameraOcclusion: (i) => game.triggerCameraOcclusion(i),
  setCameraOcclusion: (on) => game.setCameraOcclusion(on),
  setOverview: (on) => { game.setOverview(on); renderer.render(scene, camera); return game.overview; },
  hideBanner: () => {
    const el = hud.el.banner;
    el.style.transition = 'none'; hud.hideBanner(); el.style.opacity = '0';
    return true;
  },
  getState: () => game.getState(),
};

// optional autostart for capture pipelines (?autostart=1)
if (params.has('autostart')) {
  setTimeout(() => { if (!game.started) { audio.init(); game.start(); } }, 60);
}
