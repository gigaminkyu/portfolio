// TALISMAN: ASHES OF JOSEON — main bootstrap: renderer, post grade, quarter-view camera, input, wave director, loot, verdict cards
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { clamp, lerp, damp, dampAngle, TAU, mulberry32 } from './util.js';
import { loadAssets, ASSET } from './assets.js';
import { buildWorld, buildEnvironmentMap, YARD_HALF, WALL_POS } from './world.js';
import { Effects } from './effects.js';
import { AudioSys } from './audio.js';
import { Hud } from './hud.js';
import { PlanarReflection } from './reflection.js';
import { Player, PLAYER } from './player.js';
import { EnemyManager } from './enemies.js';
import { makeTalisman } from './textures.js';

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
const camera = new THREE.PerspectiveCamera(33, window.innerWidth / window.innerHeight, 0.5, 900);
scene.add(camera);

scene.environment = buildEnvironmentMap(renderer);

const world = buildWorld(scene, renderer);
const reflection = new PlanarReflection({ scene, renderer, size: 34 });

// ── post: render -> restrained bloom (only real emitters clear the threshold) -> split-tone ink grade -> tonemap ──
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.30, 0.42, 0.92);
composer.addPass(bloom);
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.07 }, uVig: { value: 0.34 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uSat, uVig;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split-tone: darks fall to cold moon-blue, lights lift to warm lantern amber (Hades / No Rest for the Wicked discipline:
      // one cool world, reserved warm accents, never the same hue everywhere)
      float sh = 1.0 - smoothstep(0.02, 0.40, l);
      float hi = smoothstep(0.42, 0.95, l);
      c *= mix(vec3(1.0), vec3(0.86, 0.95, 1.16), sh * 0.75);
      c *= mix(vec3(1.0), vec3(1.09, 1.0, 0.86), hi * 0.75);
      c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat), 0.0);
      // contrast that stays safe on HDR emissive values (linear space, before ACES): deepen the mids, lift the hot lights
      c = clamp(c, 0.0, 8.0);
      c = pow(c, vec3(1.18)) * 1.20;
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - smoothstep(0.36, 0.98, d) * uVig;
      float grain = fract(sin(dot(vUv * vec2(1280.0, 720.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += grain * 0.014;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);
composer.addPass(new OutputPass());

// ── camera constants (quarter view) ──
const CAM = { yaw: 0.26, pitch: 0.78, dist: 26.8, fov: 33 };
const TITLE_CAM = { yaw: 0.26, pitch: 0.165, dist: 33.5, fov: 42, tx: 0, ty: 3.1, tz: -4.5 };
const camState = { tx: 0, ty: 3.1, tz: -4.5, yaw: 0.26, pitch: 0.165, dist: 33.5 };

const audio = new AudioSys();
const hud = new Hud();
const effects = new Effects(scene, camera, world);
const input = { attackPressed: false, attackHeld: false, talismanPressed: false, drawPressed: false, dashPressed: false, parryPressed: false, mendPressed: false, move: { x: 0, z: 0 } };
const keys = new Set();
const mouseNdc = { x: 0, y: 0 };
const exState = { paused: false, lowFx: false, aimOverride: null, frames: 0, noWaves: false };

const game = {
  state: 'title', time: 0, playTime: 0,
  wave: 0, kills: 0, embers: 0, relics: 0, cardsTaken: 0,
  hitstop: 0, slowmoT: 0, punch: 0,
  aim: { x: 0, z: -2 }, moveInput: { x: 0, z: -1 },
  cards: [], ownedCards: new Set(), cardPool: [],
  loot: [], seals: [],
  waveQueue: [], waveKills: 0, waveTimer: 0, waveClearing: false, bossSpawned: false, boss: null,
  cine: null, deadT: 0, victoryT: 0, victoryShown: false,
  lastRun: null, lastStartMs: 0, lastParry: null, lastDodge: null, lastCounterHit: null,
  anims: ASSET.anims,
  player: null, enemies: null, effects, audio, hud, world, camera, renderer, scene,
};
game.anims = ASSET.anims;

// ── collision ──
const _res = { x: 0, z: 0 };
function resolveCollision(x, z, r = 0.42) {
  x = clamp(x, -YARD_HALF, YARD_HALF); z = clamp(z, -YARD_HALF, YARD_HALF);
  for (const c of world.colliders) {
    if (c.type === 'circle') {
      const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), min = c.r + r;
      if (d < min && d > 1e-4) { x = c.x + (dx / d) * min; z = c.z + (dz / d) * min; }
    } else {
      const nx = clamp(x, c.x0, c.x1), nz = clamp(z, c.z0, c.z1);
      const dx = x - nx, dz = z - nz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d > 1e-4) { x = nx + (dx / d) * r; z = nz + (dz / d) * r; }
        else {
          // inside the box: push out along the nearest face
          const l = x - c.x0, rr = c.x1 - x, t = z - c.z0, b = c.z1 - z;
          const m = Math.min(l, rr, t, b);
          if (m === l) x = c.x0 - r; else if (m === rr) x = c.x1 + r; else if (m === t) z = c.z0 - r; else z = c.z1 + r;
        }
      }
    }
  }
  _res.x = x; _res.z = z; return _res;
}
game.resolveCollision = (x, z, r) => resolveCollision(x, z, r);
game.resolveEnemy = (x, z, r) => resolveCollision(x, z, r);
game.resolveBoss = (x, z, r) => resolveCollision(x, z, r);
game.resolveBossCharge = (x, z, r) => {
  const lim = YARD_HALF - 0.2;
  let hit = false;
  let nx = x, nz = z;
  if (Math.abs(nx) > lim - r + 1.4) { nx = Math.sign(nx) * (lim - r + 1.4); hit = true; }
  if (Math.abs(nz) > lim - r + 1.4) { nz = Math.sign(nz) * (lim - r + 1.4); hit = true; }
  const r2 = resolveCollision(nx, nz, r * 0.9);
  if (Math.hypot(r2.x - nx, r2.z - nz) > 0.05) hit = true;
  _res.x = r2.x; _res.z = r2.z; _res.hit = hit; return _res;
};
game.dmgScale = (n) => n;
game.addHitstop = (s) => { if (game.state === 'play') game.hitstop = Math.max(game.hitstop, s); };

const player = new Player(scene, game);
game.player = player;
const enemies = new EnemyManager(scene, game);
game.enemies = enemies;

// ── v4.4 #13 / #14: localStorage profile (best night progress) + honest run progress from live state ──
const PROFILE_KEY = 'talisman.v1.profile';
function loadProfile() {
  const def = { bestPct: 0, bestWave: 0, runs: 0, victories: 0 };
  try {
    const raw = localStorage.getItem(PROFILE_KEY); if (!raw) return def;
    const p = JSON.parse(raw);
    def.bestPct = clamp(Number(p.bestPct) || 0, 0, 100); def.bestWave = Number(p.bestWave) || 0;
    def.runs = Number(p.runs) || 0; def.victories = Number(p.victories) || 0;
  } catch (e) { /* */ }
  return def;
}
const profile = loadProfile();
game.profile = profile;
function saveProfile() { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch (e) { /* */ } }
const WAVE_TOTAL = { 1: 16, 2: 20, 3: 0 };   // WAVES batches: wave 1 = 6+5+5, wave 2 = 8+7+5, wave 3 = the Warden
function runProgressPct() {
  // boss wave: the last third of the night is the Warden's vitality (real boss HP); earlier waves: waves cleared + kills in the wave
  if (game.wave >= 3 && game.boss && game.boss.maxHp > 0) {
    const b = game.boss;
    const bossK = clamp(1 - Math.max(0, b.hp) / b.maxHp, 0, 1);
    return { pct: clamp(((2 + bossK) / 3) * 100, 0, 100), boss: true, bossPct: bossK * 100, wave: 3 };
  }
  const w = clamp(game.wave || 1, 1, 2);
  const total = WAVE_TOTAL[w] || 1;
  const frac = clamp((game.waveKills || 0) / total, 0, 1);
  return { pct: clamp((((w - 1) + frac) / 3) * 100, 0, 100), boss: false, bossPct: 0, wave: w };
}
function recordRunDeath() {
  const r = runProgressPct();
  const prevBest = clamp(Number(profile.bestPct) || 0, 0, 100);
  const pct = Math.round(r.pct * 10) / 10;
  const newBest = pct > prevBest + 1e-6;
  if (newBest) { profile.bestPct = pct; profile.bestWave = r.wave; }
  profile.runs = (profile.runs || 0) + 1;
  saveProfile();
  game.lastRun = { pct, prevBest, best: profile.bestPct, newBest, boss: r.boss, bossPct: Math.round(r.bossPct * 10) / 10, wave: r.wave };
  return game.lastRun;
}

// ── v4.4 #4: PERFECT TIMING — F parry (general 0.03-0.20 s · PERFECT 0.03-0.13 s) and just-dodge (dash / draw first 0.10 s)
function showFloatWord(text, x, y, z) {
  try {
    const v = new THREE.Vector3(x, y, z).project(camera);
    hud.floatWord(text, (v.x * 0.5 + 0.5) * window.innerWidth, (-v.y * 0.5 + 0.5) * window.innerHeight - 42);
  } catch (e) { /* cosmetic only */ }
}
function onPlayerParry(perfect, dmg, fromX, fromZ, stateT) {
  const p = player;
  p.parryDone = true; p.parryActive = false; p.lastParryPerfect = !!perfect;
  p.state = 'parry_success'; p.stateT = 0;
  p.counters.parry++; if (perfect) p.counters.perfect++;
  p.stamina = Math.min(p.maxStamina, p.stamina + 10);
  game.addHitstop(perfect ? 0.11 : 0.06);
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
  const cx = p.pos.x + fx * 0.95, cz = p.pos.z + fz * 0.95;
  if (perfect) {
    p.counterT = PLAYER.COUNTER_TIME; p.counterMul = PLAYER.COUNTER_MUL;
    p.invuln = Math.max(p.invuln, 0.25);
    audio.perfect();
    hud.perfectFlash();
    showFloatWord('PERFECT', cx, 1.6, cz);
    effects.flash(cx, 1.4, cz, 0xffe9a8, 4.0, 0.2);
    effects.ring(cx, 0.12, cz, 0.4, 4.4, 0.34, 0xffe2a0, 0.95);
    effects.ring(cx, 0.1, cz, 0.3, 2.8, 0.28, 0xffb048, 0.9);
    effects.hitSparks(cx, 1.5, cz, fx, fz, 26, [1.0, 0.86, 0.5], 8.5);
    effects.talismanScraps(cx, 1.3, cz, 16, 5.5);
    effects.shake(0.38, 0.28);
  } else {
    audio.parry();
    effects.flash(cx, 1.3, cz, 0xffd27a, 2.4, 0.14);
    effects.ring(cx, 0.12, cz, 0.35, 3.0, 0.3, 0xffd27a, 0.9);
    effects.hitSparks(cx, 1.3, cz, fx, fz, 12, [1.0, 0.82, 0.45], 5.5);
    effects.shake(0.2, 0.2);
  }
  // horde blowback: light enemies in the frontal cone are staggered and knocked back
  const reach = perfect ? 3.6 : 2.8;
  for (const e of enemies.list) {
    if (e.dead || e.type === 'boss' || e.state === 'spawn' || e.state === 'intro') continue;
    const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, dd = Math.hypot(dx, dz) || 1;
    const dot = (dx * fx + dz * fz) / dd;
    if (dd < reach + e.radius && dot > 0.1) {
      e.kx += (dx / dd) * (perfect ? 7.5 : 4.2); e.kz += (dz / dd) * (perfect ? 7.5 : 4.2);
      if (e.state === 'windup' || e.state === 'strike' || e.state === 'chase' || e.state === 'recover') enemies._setState(e, 'stagger', perfect ? 0.55 : 0.32);
    }
  }
  game.lastParry = { perfect: !!perfect, stateT: +(+stateT || 0).toFixed(3), at: +game.time.toFixed(3) };
}
function onPerfectDodge(dmg, fromX, fromZ) {
  const p = player;
  p.counters.perfectDodge++;
  p.counterT = Math.max(p.counterT, PLAYER.COUNTER_TIME); p.counterMul = PLAYER.COUNTER_MUL;
  game.addHitstop(0.05);
  audio.perfect();
  hud.perfectFlash();
  showFloatWord('PERFECT', p.pos.x, 1.8, p.pos.z);
  effects.flash(p.pos.x, 1.3, p.pos.z, 0xffe9a8, 3.8, 0.2);
  effects.ring(p.pos.x, 0.12, p.pos.z, 0.4, 4.0, 0.34, 0xffe2a0, 0.95);
  effects.hitSparks(p.pos.x, 1.3, p.pos.z, 0, 0, 18, [1.0, 0.86, 0.5], 7);
  effects.shake(0.26, 0.22);
  game.lastDodge = { perfect: true, at: +game.time.toFixed(3) };
}
game.onPlayerParry = onPlayerParry;
game.onPerfectDodge = onPerfectDodge;

// #8 shared SPIRIT + #4 perfect counter: any damage dealt while counterT > 0 is ×2, then the window is consumed
game.hitArc = (x, z, yaw, radius, arc, dmg, kb, kind, src, heavy) => {
  const mul = player.counterT > 0 && dmg > 0 ? (player.counterMul || PLAYER.COUNTER_MUL) : 1;
  const res = enemies.hitArc(x, z, yaw, radius, arc, dmg * mul, kb, kind, src, heavy);
  if (mul > 1 && res.hits > 0) {
    player.counterT = 0; player.counters.counterHits++;
    game.lastCounterHit = { kind, mul, hits: res.hits, dmg: Math.round(dmg * mul), at: +game.time.toFixed(3) };
  }
  return res;
};
game.hitLine = (x0, z0, x1, z1, width, dmg, kb, kind) => {
  const mul = player.counterT > 0 && dmg > 0 ? (player.counterMul || PLAYER.COUNTER_MUL) : 1;
  const res = enemies.hitLine(x0, z0, x1, z1, width, dmg * mul, kb, kind);
  if (mul > 1 && res.hits > 0) {
    player.counterT = 0; player.counters.counterHits++;
    game.lastCounterHit = { kind, mul, hits: res.hits, dmg: Math.round(dmg * mul), at: +game.time.toFixed(3) };
  }
  return res;
};
game.castSeal = (x, z) => castSeal(x, z);

// ── verdict cards (build upgrades) ──
const CARD_POOL = [
  { id: 'cinder', seal: 'C', title: 'CINDER SEAL', desc: 'Talisman Seal radius +40%. Burn lasts longer and bites 50% deeper.', apply: (p) => { p.up.talRadius *= 1.4; p.up.burnMult *= 1.5; } },
  { id: 'swift', seal: 'S', title: 'SWIFT DRAW', desc: 'Spirit Draw recharges 30% faster.', apply: (p) => { p.up.drawCdMult *= 0.7; } },
  { id: 'thunder', seal: 'T', title: 'CHAINED THUNDER', desc: 'Talisman Seal arcs violet lightning to 3 nearby enemies for heavy damage.', apply: (p) => { p.up.chain += 3; } },
  { id: 'heavy', seal: 'H', title: 'HEAVY EDGE', desc: 'All damage +20%. Final combo strike +25% more.', apply: (p) => { p.up.dmg *= 1.2; p.up.comboMult *= 1.25; } },
  { id: 'blood', seal: 'B', title: 'BLOOD TALISMAN', desc: 'Every sword hit restores 2 vitality.', apply: (p) => { p.up.lifesteal += 2; } },
  { id: 'gale', seal: 'G', title: 'GALE STEP', desc: 'Dash recharges 40% faster and costs 30% less stamina.', apply: (p) => { p.up.dashCdMult *= 0.6; p.up.dashCostMult *= 0.7; } },
  { id: 'iron', seal: 'I', title: 'IRON SKIN', desc: 'Max vitality +35, and heal the same amount at once.', apply: (p) => { p.addMaxHp(35, true); } },
  { id: 'ash', seal: 'A', title: 'ASH BREATH', desc: 'Spirit gained from sword hits +50%.', apply: (p) => { p.up.spRegen *= 1.6; } },
  { id: 'redtide', seal: 'R', title: 'RED TIDE', desc: 'Spirit Draw is 25% wider and all your damage +15%.', apply: (p) => { p.up.drawWidth *= 1.25; p.up.dmg *= 1.15; } },
  { id: 'ward', seal: 'W', title: 'SEAL WARD', desc: 'Every cooldown recovers 15% faster.', apply: (p) => { p.up.cdRate *= 1.15; } },
];

// ── relic loot ──
const RELICS = {
  common: [
    { name: 'ASH CHARM', desc: '+3% damage', apply: (p) => { p.up.dmg *= 1.03; } },
    { name: 'BAMBOO WARD', desc: '+8 vitality', apply: (p) => { p.addMaxHp(8, true); } },
    { name: 'STRAW DOLL', desc: '+4% cooldown speed', apply: (p) => { p.up.cdRate *= 1.04; } },
  ],
  rare: [
    { name: 'TIGER FANG', desc: '+6% damage', apply: (p) => { p.up.dmg *= 1.06; } },
    { name: 'CRIMSON THREAD', desc: '+18 vitality', apply: (p) => { p.addMaxHp(18, true); } },
    { name: 'BRONZE BELL', desc: '+8% cooldown speed', apply: (p) => { p.up.cdRate *= 1.08; } },
  ],
  epic: [
    { name: 'FOUR-TIGER SEAL', desc: '+12% damage, +10% cooldown speed', apply: (p) => { p.up.dmg *= 1.12; p.up.cdRate *= 1.10; } },
    { name: 'MOONLIT VERDICT', desc: '+15% damage, +25 vitality', apply: (p) => { p.up.dmg *= 1.15; p.addMaxHp(25, true); } },
  ],
};
const RARITY_COLOR = { common: 0xd8cc96, rare: 0x4f9cff, epic: 0xffa23a };
const RARITY_HEX = { common: '#e6dcc0', rare: '#a9cbff', epic: '#ffcf7a' };

const talismanMatBase = new THREE.MeshBasicMaterial({ map: makeTalisman(6), side: THREE.DoubleSide, transparent: true, alphaTest: 0.25, toneMapped: true });

// ── loot ──
function rollRarity(boost = 0) {
  const r = Math.random() - boost;
  if (r < 0.07) return 'epic';
  if (r < 0.36) return 'rare';
  return 'common';
}
function spawnLoot(x, z, rarity = null) {
  rarity = rarity || rollRarity();
  const list = RELICS[rarity];
  const relic = list[Math.floor(Math.random() * list.length)];
  const r = resolveCollision(x, z, 0.5);
  const grp = new THREE.Group(); grp.position.set(r.x, 0, r.z);
  const mat = new THREE.MeshBasicMaterial({ map: talismanMatBase.map, color: new THREE.Color(RARITY_COLOR[rarity]).lerp(new THREE.Color(1, 1, 1), 0.25), side: THREE.DoubleSide, transparent: true, alphaTest: 0.25, toneMapped: true });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.52), mat);
  paper.position.y = 0.85; grp.add(paper);
  const pillar = effects.makePillar(RARITY_COLOR[rarity], rarity === 'epic' ? 7.0 : rarity === 'rare' ? 5.6 : 4.4);
  pillar.group.position.set(r.x, 0, r.z);
  scene.add(grp);
  const item = { x: r.x, z: r.z, rarity, relic, grp, paper, mat, pillar, t: 0, picked: false, age: 0 };
  game.loot.push(item);
  return item;
}
function updateLoot(dt) {
  for (let i = game.loot.length - 1; i >= 0; i--) {
    const it = game.loot[i];
    it.t += dt; it.age += dt;
    it.paper.position.y = 0.85 + Math.sin(it.t * 2.4) * 0.10;
    it.paper.rotation.y = CAM.yaw + Math.sin(it.t * 1.6) * 0.35;
    it.pillar._k = it.age > 24 ? Math.max(0, 1 - (it.age - 24) / 4) : 1;
    if (exState.lowFx) it.pillar.update(0, game.time, it.pillar._k);
    const d = Math.hypot(player.pos.x - it.x, player.pos.z - it.z);
    if (!it.picked && d < 1.55) {
      it.picked = true;
      it.relic.apply(player);
      game.relics++;
      hud.toast(`${it.rarity.toUpperCase()} — ${it.relic.name}`, it.relic.desc, it.rarity);
      audio.pickup(it.rarity);
      effects.flash(it.x, 1.0, it.z, RARITY_COLOR[it.rarity], 3.2, 0.3);
      effects.emberBurst(it.x, 0.9, it.z, 16, it.rarity === 'rare' ? [0.4, 0.65, 1.0] : it.rarity === 'epic' ? [1.0, 0.65, 0.25] : [1.0, 0.92, 0.7], 3.2, 3.2);
      effects.ring(it.x, 0.1, it.z, 0.4, 2.4, 0.36, RARITY_COLOR[it.rarity], 0.8);
    }
    if (it.picked || it.age > 28) {
      it.pillar.dispose(); scene.remove(it.grp); it.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      game.loot.splice(i, 1);
    }
  }
}

// ── talisman seals ──
function castSeal(x, z) {
  const r = resolveCollision(x, z, 0.3);
  const cx = r.x, cz = r.z;
  const grp = new THREE.Group(); grp.position.set(cx, 0, cz);
  const offs = [[-0.42, -0.10], [0.42, -0.12], [0.0, 0.44]];
  const papers = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.46), talismanMatBase);
    m.position.set(offs[i][0], 1.0, offs[i][1]);
    m.rotation.y = -offs[i][0] * 0.6;
    grp.add(m); papers.push(m);
  }
  scene.add(grp);
  const radius = 2.9 * player.up.talRadius;
  game.seals.push({ x: cx, z: cz, grp, papers, offs, t: 0, fly: 0.18, fuse: 0.45, stage: 'fly', telegraph: null, radius, from: { x: player.pos.x, z: player.pos.z } });
  effects.smokePuff(player.pos.x, 1.2, player.pos.z, 3, [0.9, 0.8, 0.5], 10, 1.2);
}
function updateSeals(dt) {
  for (let i = game.seals.length - 1; i >= 0; i--) {
    const s = game.seals[i];
    s.t += dt;
    if (s.stage === 'fly') {
      const k = clamp(s.t / s.fly, 0, 1);
      s.papers.forEach((m, j) => {
        const ox = s.from.x, oz = s.from.z, y0 = 1.1;
        const tx = s.offs[j][0], tz = s.offs[j][1], ty = 0.95;
        m.position.set(lerp(ox - s.x, tx, k), lerp(y0, ty, k) + Math.sin(k * Math.PI) * 1.3, lerp(oz - s.z, tz, k));
        m.rotation.z += dt * 9; m.rotation.y = (1 - k) * 4 + (1 - k) * j;
      });
      if (k >= 1) {
        s.stage = 'fuse'; s.t = 0;
        s.papers.forEach((m) => { m.rotation.set(0, 0, 0); });
        s.telegraph = effects.telegraphCircle(s.x, s.z, s.radius, s.fuse, [1.0, 0.36, 0.14]);
        audio.talismanFuse();
      }
    } else if (s.stage === 'fuse') {
      if (s.t >= s.fuse) {
        s.stage = 'done';
        explodeSeal(s);
        scene.remove(s.grp); s.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        game.seals.splice(i, 1);
      }
    }
  }
}
function explodeSeal(s) {
  const dmg = 30 * player.up.dmg;
  const res = game.hitArc(s.x, s.z, 0, s.radius, TAU, dmg, 5.0, 'talisman', null, true);
  const burnDps = 8 * player.up.burnMult, burnT = 3.0 + (player.up.burnMult - 1) * 1.2;
  for (const e of enemies.list) {
    if (e.dead || e.state === 'spawn') continue;
    const d = Math.hypot(e.pos.x - s.x, e.pos.z - s.z);
    if (d < s.radius + e.radius * 0.5) e.burn = { t: burnT, dps: burnDps, acc: 0 };
  }
  // chained thunder card
  if (player.up.chain > 0) {
    const cands = enemies.list.filter((e) => !e.dead && e.state !== 'spawn' && Math.hypot(e.pos.x - s.x, e.pos.z - s.z) < 6.5)
      .sort((a, b) => Math.hypot(a.pos.x - s.x, a.pos.z - s.z) - Math.hypot(b.pos.x - s.x, b.pos.z - s.z)).slice(0, player.up.chain);
    for (const e of cands) {
      effects.lightning(s.x, 1.2, s.z, e.pos.x, 1.4, e.pos.z, 0.26);
      enemies.applyDamage(e, 22 * player.up.dmg, 'chain', 2.5, (e.pos.x - s.x) / 6, (e.pos.z - s.z) / 6, null);
      effects.emberBurst(e.pos.x, 1.4, e.pos.z, 8, [0.72, 0.5, 1.0], 3, 2.5);
    }
  }
  effects.flash(s.x, 1.0, s.z, 0xff9a4a, s.radius * 2.6, 0.22);
  effects.ring(s.x, 0.14, s.z, 0.5, s.radius * 1.15, 0.42, 0xffa050, 0.95);
  effects.ring(s.x, 0.1, s.z, 0.3, s.radius * 0.8, 0.3, 0xff4028, 0.9);
  effects.fireBurst(s.x, 0.15, s.z, s.radius * 0.82, 58);
  effects.burnDecal(s.x, s.z, s.radius * 0.95, burnT + 0.4, [1.0, 0.34, 0.10]);
  effects.smokePuff(s.x, 0.4, s.z, 10, [0.16, 0.12, 0.12], 34, 3.2);
  effects.talismanScraps(s.x, 1.0, s.z, 18, 6.2, 1.2);
  effects.leafBurst(s.x, s.z, 8, 4.2);
  effects.shake(0.46, 0.34);
  audio.talismanBoom();
  if (res.hits > 0) game.addHitstop(0.06);
}

// ── kill handlers ──
game.onEnemyKilled = (e, kind) => {
  game.kills++;
  game.waveKills = (game.waveKills || 0) + 1;
  const n = e.type === 'wraith' ? 3 + Math.floor(Math.random() * 3) : 5 + Math.floor(Math.random() * 4);
  game.embers += n;
  effects.spawnSouls(e.pos.x, 1.1, e.pos.z, Math.min(7, 2 + Math.floor(n / 2)));
  if (Math.random() < 0.5) audio.ember();
  const dropChance = e.type === 'ghoul' ? 0.34 : 0.20;
  if (Math.random() < dropChance) spawnLoot(e.pos.x + (Math.random() - 0.5) * 0.8, e.pos.z + (Math.random() - 0.5) * 0.8);
};
game.onBossDeath = (e) => {
  game.kills++; game.slowmoT = 1.35; game.punch = 3.5;
  game.embers += 150;
  effects.shake(0.85, 0.8);
  effects.flash(e.pos.x, 3.0, e.pos.z, 0xffb060, 12, 0.5);
  effects.ring(e.pos.x, 0.2, e.pos.z, 1, 12, 0.7, 0xff8a3a, 0.95);
  effects.ring(e.pos.x, 0.2, e.pos.z, 1, 8, 0.5, 0xff4030, 0.9);
  effects.fireBurst(e.pos.x, 1.0, e.pos.z, 5.5, 110);
  effects.emberBurst(e.pos.x, 3.0, e.pos.z, 70, [1.0, 0.62, 0.25], 9, 6.5);
  effects.smokePuff(e.pos.x, 2.0, e.pos.z, 16, [0.3, 0.24, 0.24], 60, 5);
  effects.talismanScraps(e.pos.x, 3.0, e.pos.z, 26, 8.5, 2.5);
  effects.leafBurst(e.pos.x, e.pos.z, 18, 7.5);
  effects.spawnSouls(e.pos.x, 3.0, e.pos.z, 24);
  audio.bossRoar(); audio.kill();
  spawnLoot(e.pos.x - 1.2, e.pos.z + 1.4, 'epic');
  spawnLoot(e.pos.x + 1.4, e.pos.z + 1.0, 'rare');
  spawnLoot(e.pos.x, e.pos.z + 2.3, 'rare');
  game.victoryT = 2.0;
};
game.onPlayerDeath = () => {
  game.state = 'dead'; game.deadT = 0;
  recordRunDeath();                       // v4.4 #13: the honest near-miss record is written the moment the exorcist falls
  effects.shake(0.5, 0.5);
};

// ── waves ──
const WAVES = {
  1: { main: 'WAVE I', sub: 'THE RESTLESS DEAD', batches: [['wraith', 6], ['ghoul', 2, 'wraith', 3], ['ghoul', 3, 'wraith', 2]] },
  2: { main: 'WAVE II', sub: 'HUNGRY GHOSTS', batches: [['ghoul', 4, 'wraith', 4], ['ghoul', 3, 'wraith', 4], ['ghoul', 3, 'wraith', 2]] },
  3: { main: 'WAVE III', sub: 'THE CURSED WARDEN', batches: [] },
};
function randomSpawnPoint() {
  for (let tries = 0; tries < 30; tries++) {
    const a = Math.random() * TAU;
    const r = 10.6 + Math.random() * 2.8;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) > 13.2 || Math.abs(z) > 13.2) continue;
    if (x > -14.2 && x < -5.2 && z > -9.8 && z < -2.6) continue; // not inside the pavilion
    if (Math.hypot(x, z) < 5.2) continue;                        // not on the altar
    return { x, z };
  }
  return { x: 0, z: -11 };
}
function startWave(n) {
  game.wave = n; game.waveQueue = []; game.waveKills = 0; game.waveClearing = false; game.waveTimer = 1.1;
  const cfg = WAVES[n];
  for (const b of cfg.batches) {
    const batch = [];
    for (let i = 0; i < b.length; i += 2) for (let k = 0; k < b[i + 1]; k++) batch.push(b[i]);
    game.waveQueue.push(batch);
  }
  hud.banner(cfg.main, cfg.sub, 2.8);
  audio.bell(); setTimeout(() => audio.moktak(), 420); setTimeout(() => audio.moktak(), 620);
  if (n === 3) {
    game.bossSpawned = true;
    game.boss = enemies.spawn('boss', 0, -20.2, { yaw: 0 });
    game.boss.state = 'intro'; game.boss.stateDur = 2.6; game.boss.stateT = 0;
    game.boss.showBar = false; game.boss.introSlammed = false;
    game.cine = { t: 0, dur: 2.6 };
    enemies._play(game.boss, 'Sword_Idle', 0.2, 0.7, false);
    setTimeout(() => audio.bossRoar(), 900);
  }
}
function spawnBatch(batch) {
  const pts = [];
  for (const type of batch) {
    let pt = randomSpawnPoint();
    let guard = 0;
    while (pts.some((q) => Math.hypot(q.x - pt.x, q.z - pt.z) < 1.5) && guard++ < 8) pt = randomSpawnPoint();
    pts.push(pt);
    const e = enemies.spawn(type, pt.x, pt.z, { yaw: Math.atan2(-pt.x, -pt.z) });
    e.state = 'spawn'; e.stateT = 0; e.stateDur = 0.7;
    effects.smokePuff(pt.x, 0.5, pt.z, 7, type === 'wraith' ? [0.42, 0.3, 0.82] : [0.3, 0.45, 0.38], 26, 2.2);
    effects.ring(pt.x, 0.06, pt.z, 0.3, 1.8, 0.45, type === 'wraith' ? 0x9a6bff : 0x6fd0a0, 0.5);
  }
  audio.spawnMist();
  if (batch.includes('wraith')) setTimeout(() => audio.wraithWhisper(), 160);
  if (batch.includes('ghoul')) setTimeout(() => audio.ghoulGrowl(), 260);
}
function anySpawn() {
  // debug/test helper: spawn a batch immediately at chosen points
}
function updateWaves(dt) {
  if (game.state !== 'play' || exState.noWaves) return;
  if (game.bossSpawned) {
    if (game.boss && game.boss.dead && game.victoryT > 0) {
      game.victoryT -= dt;
      if (game.victoryT <= 0 && !game.victoryShown) {
        game.victoryShown = true;
        game.state = 'victory';
        profile.bestPct = 100; profile.bestWave = 3; profile.victories = (profile.victories || 0) + 1; saveProfile();
        hud.showVictory({ kills: game.kills, time: fmtTime(game.playTime), embers: game.embers, maxCombo: player.stats.maxCombo, relics: game.relics, cards: game.cardsTaken });
        hud.setMode('victory');
        audio.victory();
      }
    }
    return;
  }
  if (game.waveQueue.length === 0) {
    if (!game.waveClearing && enemies.aliveCount() === 0 && game.wave > 0) waveCleared();
    return;
  }
  game.waveTimer -= dt;
  const alive = enemies.aliveCount();
  if (game.waveTimer <= 0 && (alive <= 5 || game.waveTimer < -2.5)) {
    spawnBatch(game.waveQueue.shift());
    game.waveTimer = 1.25;
  }
}
function waveCleared() {
  game.waveClearing = true;
  audio.waveClear();
  game.embers += 25;
  if (game.wave < 3) openCards();
}
function fmtTime(s) { const m = Math.floor(s / 60), ss = Math.floor(s % 60); return `${m}:${String(ss).padStart(2, '0')}`; }

// ── verdict cards ──
function openCards() {
  const avail = CARD_POOL.filter((c) => !game.ownedCards.has(c.id));
  const pool = avail.length >= 3 ? avail.slice() : CARD_POOL.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  game.cards = pool.slice(0, 3);
  game.state = 'cards';
  hud.showCards(game.cards);
  hud.setMode('cards');
  audio.uiClick();
}
function pickCard(i) {
  if (game.state !== 'cards') return;
  const c = game.cards[i]; if (!c) return;
  c.apply(player);
  game.ownedCards.add(c.id); game.cardsTaken++;
  hud.toast(`VERDICT — ${c.title}`, c.desc, 'epic');
  audio.cardPick();
  effects.flash(player.pos.x, 1.4, player.pos.z, 0xffd070, 4.0, 0.3);
  effects.emberBurst(player.pos.x, 1.0, player.pos.z, 18, [1.0, 0.8, 0.4], 3.2, 3.5);
  game.state = 'play';
  hud.setMode('play');
  startWave(game.wave + 1);
}

// ── game flow ──
function startGame() {
  const t0 = performance.now();
  audio.init();
  enemies.clearAll();
  for (const s of game.seals) { scene.remove(s.grp); }
  for (const it of game.loot) { it.pillar.dispose(); scene.remove(it.grp); }
  game.seals.length = 0; game.loot.length = 0; game.cards = [];
  game.wave = 0; game.kills = 0; game.waveKills = 0; game.embers = 0; game.relics = 0; game.cardsTaken = 0;
  game.hitstop = 0; game.slowmoT = 0; game.punch = 0; game.playTime = 0;
  game.waveQueue = []; game.waveClearing = false; game.bossSpawned = false; game.boss = null;
  game.cine = null; game.deadT = 0; game.victoryT = 0; game.victoryShown = false;
  game.lastRun = null; game.lastParry = null; game.lastDodge = null; game.lastCounterHit = null;
  // v4.4 #14: wipe every transient on retry — telegraphs, burn decals, toasts, damage numbers, flashes, combo meter
  for (let i = effects.telegraphs.length - 1; i >= 0; i--) { try { effects.telegraphs[i].dispose(); } catch (e) { /* */ } }
  effects.telegraphs.length = 0;
  for (let i = effects.decals.length - 1; i >= 0; i--) { try { effects.decals[i].dispose(); } catch (e) { /* */ } }
  effects.decals.length = 0;
  hud.resetTransient();
  game.ownedCards.clear();
  player.reset();
  game.aim.x = player.pos.x; game.aim.z = player.pos.z - 4;
  camState.tx = player.pos.x; camState.ty = 1.25; camState.tz = player.pos.z - 1.5; camState.yaw = CAM.yaw; camState.pitch = CAM.pitch; camState.dist = CAM.dist;
  game.state = 'play';
  hud.setMode('play');
  audio.uiClick();
  startWave(1);
  game.lastStartMs = +(performance.now() - t0).toFixed(2);
}

// ── input ──
function resetInputEdges() {
  input.attackPressed = false; input.talismanPressed = false; input.drawPressed = false; input.dashPressed = false;
  input.parryPressed = false; input.mendPressed = false;
}
window.addEventListener('keydown', (e) => {
  if (e.repeat) { if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) return; }
  keys.add(e.code);
  if (e.code === 'KeyM') { audio.init(); audio.toggleMute(); return; }
  if (game.state === 'title' && (e.code === 'Enter' || e.code === 'Space')) { startGame(); return; }
  if (game.state === 'cards') {
    if (e.code === 'Digit1') pickCard(0); else if (e.code === 'Digit2') pickCard(1); else if (e.code === 'Digit3') pickCard(2);
    return;
  }
  // v4.4 #14 INSTANT RETRY — one press of R (or Enter) on the death screen restarts at once (no confirm, no fade, no menu)
  if (game.state === 'dead' && (e.code === 'Enter' || e.code === 'KeyR')) { if (!e.repeat) startGame(); return; }
  if (game.state === 'victory' && e.code === 'Enter') { startGame(); return; }
  if (game.state !== 'play') return;
  if (e.code === 'KeyQ') input.talismanPressed = true;
  if (e.code === 'KeyE' || e.code === 'Space') { input.drawPressed = true; e.preventDefault && e.preventDefault(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.dashPressed = true;
  if (e.code === 'KeyF') input.parryPressed = true;
  if (e.code === 'KeyR') input.mendPressed = true;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  audio.init();
  if (game.state !== 'play') return;
  if (e.button === 0) { input.attackPressed = true; input.attackHeld = true; }
  else if (e.button === 2) input.talismanPressed = true;
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) input.attackHeld = false; });
window.addEventListener('mousemove', (e) => {
  mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

document.getElementById('btn-play').addEventListener('click', () => startGame());
document.getElementById('btn-retry').addEventListener('click', () => startGame());
document.getElementById('btn-again').addEventListener('click', () => startGame());
document.getElementById('cards-row').addEventListener('click', (e) => {
  const c = e.target.closest ? e.target.closest('.card') : null;
  if (c) pickCard(Number(c.dataset.idx));
});
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloom.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const _ray = new THREE.Vector3();
function updateAim() {
  if (exState.aimOverride) { game.aim.x = exState.aimOverride.x; game.aim.z = exState.aimOverride.z; return; }
  _ray.set(mouseNdc.x, mouseNdc.y, 0.5).unproject(camera);
  const dir = _ray.sub(camera.position).normalize();
  if (dir.y < -0.001) {
    const t = -camera.position.y / dir.y;
    game.aim.x = clamp(camera.position.x + dir.x * t, -17, 17);
    game.aim.z = clamp(camera.position.z + dir.z * t, -17, 17);
  }
}
function updateMoveInput() {
  const f = { x: -Math.sin(CAM.yaw), z: -Math.cos(CAM.yaw) };
  const r = { x: Math.cos(CAM.yaw), z: -Math.sin(CAM.yaw) };
  let x = 0, z = 0;
  if (keys.has('KeyW')) { x += f.x; z += f.z; }
  if (keys.has('KeyS')) { x -= f.x; z -= f.z; }
  if (keys.has('KeyD')) { x += r.x; z += r.z; }
  if (keys.has('KeyA')) { x -= r.x; z -= r.z; }
  const l = Math.hypot(x, z);
  if (l > 0.01) { x /= l; z /= l; }
  game.moveInput.x = x; game.moveInput.z = z;
  input.move.x = x; input.move.z = z;
  if (input.attackHeld && player.state === 'idle') input.attackPressed = true;
}

// ── camera ──
const _off = new THREE.Vector3();
function updateCamera(dt, realDt) {
  let tx, ty, tz, yaw = CAM.yaw, pitch = CAM.pitch, dist = CAM.dist;
  const isTitle = game.state === 'title';
  if (isTitle) {
    const t = game.time;
    tx = TITLE_CAM.tx + Math.sin(t * 0.085) * 1.6; ty = TITLE_CAM.ty; tz = TITLE_CAM.tz + Math.cos(t * 0.07) * 0.9;
    yaw = TITLE_CAM.yaw + Math.sin(t * 0.055) * 0.10; pitch = TITLE_CAM.pitch; dist = TITLE_CAM.dist;
  } else {
    const p = player.pos;
    let lx = game.aim.x - p.x, lz = game.aim.z - p.z; const ll = Math.hypot(lx, lz) || 1;
    const k = Math.min(3.0, ll * 0.32) / ll;
    tx = p.x + lx * k; tz = p.z + lz * k; ty = 1.25;
    if (game.cine) {
      const u = clamp(game.cine.t / game.cine.dur, 0, 1);
      const w = Math.sin(u * Math.PI) * 0.62;
      tx = lerp(tx, 0, w); tz = lerp(tz, -12.6, w); ty = lerp(ty, 2.6, w); dist = lerp(dist, 25.0, w);
    }
  }
  const lam = isTitle ? 2.2 : 5.5;
  camState.tx = damp(camState.tx, tx, lam, dt); camState.ty = damp(camState.ty, ty, lam, dt); camState.tz = damp(camState.tz, tz, lam, dt);
  camState.yaw = damp(camState.yaw, yaw, isTitle ? 2.0 : 3, dt); camState.pitch = damp(camState.pitch, pitch, isTitle ? 2.0 : 3, dt); camState.dist = damp(camState.dist, dist, isTitle ? 2.2 : 3, dt);
  const cp = Math.cos(camState.pitch), sp = Math.sin(camState.pitch);
  _off.set(Math.sin(camState.yaw) * cp, sp, Math.cos(camState.yaw) * cp).multiplyScalar(camState.dist);
  const sh = effects.shakeOffset(game.time);
  camera.position.set(camState.tx + _off.x + sh.x, camState.ty + _off.y + sh.y, camState.tz + _off.z);
  camera.lookAt(camState.tx + sh.x * 0.4, camState.ty, camState.tz);
  game.punch = damp(game.punch, 0, 8, realDt || dt);
  camera.fov = (isTitle ? TITLE_CAM.fov : CAM.fov) - game.punch;
  camera.updateProjectionMatrix();
}

// ── simulation ──
function simulate(dt) {
  game.time += dt;
  const W = window.innerWidth, H = window.innerHeight;
  if (game.state === 'title') {
    world.update(dt);
    effects.update(dt, game.time, { x: camState.tx, z: camState.tz }, null);
    updateCamera(dt, dt);
    audio.update(dt, {});
    hud.update(dt, game, camera, W, H);
    return;
  }
  if (game.hitstop > 0) {
    game.hitstop -= dt;
    updateCamera(dt * 0.4, dt);
    hud.update(dt, game, camera, W, H);
    resetInputEdges();
    return;
  }
  let sdt = dt;
  if (game.slowmoT > 0) { game.slowmoT -= dt; sdt = dt * 0.30; }

  if (game.state === 'play') {
    game.playTime += dt;
    if (game.cine) { game.cine.t += dt; if (game.cine.t > game.cine.dur) game.cine = null; }
    updateAim(); updateMoveInput();
    player.update(sdt, input, game.time);
    enemies.update(sdt, game.time);
    updateSeals(sdt);
    updateLoot(sdt);
    updateWaves(dt);
  } else if (game.state === 'dead') {
    game.deadT += dt;
    player.update(sdt, input, game.time);
    enemies.update(sdt * 0.35, game.time);
    updateLoot(sdt);
    if (game.deadT > 0.25 && hud.dead.classList.contains('hidden')) { hud.showNearMiss(game.lastRun); hud.setMode('dead'); }
  } else if (game.state === 'victory') {
    player.update(sdt, input, game.time);
    enemies.update(sdt, game.time);
    updateLoot(sdt);
  } else if (game.state === 'cards') {
    // world idles behind the verdict cards
  }
  world.update(sdt);
  effects.update(sdt, game.time, player.pos, player.pos);
  audio.update(dt, { boss: !!game.boss && !game.boss.dead });
  updateCamera(dt, dt);
  hud.update(dt, game, camera, W, H);
  resetInputEdges();
}

function render() {
  reflection.render(camera, game.time, false);
  composer.render();
}

// ── main loop ──
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const realDt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000)); last = now;
  exState.frames++;
  if (!exState.paused) simulate(realDt);
  if (!exState.lowFx) render();
}

hud.setMode('title');
updateCamera(0.016, 0.016);
frame(performance.now());

// ══════════════════════════════════════════════════════════════════════════════
// debug / verification API
// ══════════════════════════════════════════════════════════════════════════════
const ex = {
  ready: true,
  audio, game, player, enemies, effects, world, reflection, camera, renderer, scene, bloom, composer, hud,
  state() {
    const p = player;
    const b = game.boss;
    return {
      mode: game.state, time: +game.time.toFixed(3), wave: game.wave, kills: game.kills, embers: game.embers, relics: game.relics,
      cardsTaken: game.cardsTaken, hitstop: +game.hitstop.toFixed(3), slowmo: +game.slowmoT.toFixed(2), frames: exState.frames,
      lowFx: exState.lowFx, paused: exState.paused, waveQueue: game.waveQueue.length,
      player: {
        x: +p.pos.x.toFixed(2), z: +p.pos.z.toFixed(2), yaw: +p.yaw.toFixed(2), hp: +p.hp.toFixed(1), maxHp: p.maxHp,
        spirit: +p.spirit.toFixed(1), maxSpirit: p.maxSpirit, stamina: +p.stamina.toFixed(1), state: p.state, dead: p.dead,
        cdTalisman: +p.cdTalisman.toFixed(2), cdDraw: +p.cdDraw.toFixed(2), cdDash: +p.cdDash.toFixed(2),
        anim: p._anim, attackIdx: p.attackIdx, up: { ...p.up },
        // ---- v4.4 #4 / #8 telemetry
        parryCount: p.counters.parry, parryPerfect: p.counters.perfect, parryAttempts: p.counters.parryAttempts,
        perfectDodge: p.counters.perfectDodge, mendCount: p.counters.mend, counterHits: p.counters.counterHits,
        counterT: +p.counterT.toFixed(2), counterMul: p.counterMul, lastParryPerfect: !!p.lastParryPerfect,
        parryActive: !!p.parryActive, parryCd: +p.parryCd.toFixed(2), stateT: +p.stateT.toFixed(3), invuln: +p.invuln.toFixed(2),
        combo: { count: p.stats.comboCount, max: p.stats.maxCombo, t: +p.stats.comboT.toFixed(2) },
      },
      enemies: enemies.list.map((e) => ({ type: e.type, x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1), hp: +e.hp.toFixed(1), state: e.state, dead: e.dead, yaw: +e.yaw.toFixed(2), burn: !!e.burn })),
      enemyCount: enemies.aliveCount(), fireballs: enemies.fireballs.length,
      boss: b ? { hp: +b.hp.toFixed(1), maxHp: b.maxHp, state: b.state, dead: b.dead, phase: b.phase, showBar: b.showBar, x: +b.pos.x.toFixed(1), z: +b.pos.z.toFixed(1), pattern: b.lastPattern, telegraphs: effects.telegraphs.length } : null,
      loot: game.loot.map((l) => ({ rarity: l.rarity, name: l.relic.name, x: +l.x.toFixed(1), z: +l.z.toFixed(1) })),
      cards: game.cards.map((c) => c.id),
      seals: game.seals.length,
      audio: { ready: audio.ready, played: audio.played, peak: +audio.peak.toFixed(3), peakEver: +audio.peakEver.toFixed(3), muted: audio.muted,
               perfectCount: audio.perfectCount || 0, parryCount: audio.parryCount || 0, mendCount: audio.mendCount || 0, lastPerfect: audio.lastPerfect || null },
      mirror: reflection.renderCount,
      // ---- v4.4 #13 / #14 telemetry
      lastRun: game.lastRun ? { ...game.lastRun } : null,
      profile: { bestPct: profile.bestPct, bestWave: profile.bestWave, runs: profile.runs, victories: profile.victories },
      lastStartMs: +(game.lastStartMs || 0), lastParry: game.lastParry || null, lastDodge: game.lastDodge || null, lastCounterHit: game.lastCounterHit || null,
      telegraphs: effects.telegraphs.length, decals: effects.decals.length, waveKills: game.waveKills || 0,
      comboHud: { show: !!(hud.comboEl && hud.comboEl.classList.contains('show')), n: hud.comboNEl ? hud.comboNEl.textContent : '', fill: hud.comboFillEl ? hud.comboFillEl.style.width : '' },
      floatWord: hud.floatWordEl ? hud.floatWordEl.textContent : '', floatShow: !!(hud.floatWordEl && hud.floatWordEl.classList.contains('show')),
      flashOpacity: hud.flashEl ? +(+(hud.flashEl.style.opacity || 0)).toFixed(3) : 0,
      perfectFlashK: +(hud.pflash || 0),
      skillReady: { parry: !!(hud.skills.parry && hud.skills.parry.el.classList.contains('ready')), mend: !!(hud.skills.mend && hud.skills.mend.el.classList.contains('ready')) },
      waveFlash: null,
    };
  },
  devPause(b) { exState.paused = !!b; },
  devLowFx(b) {
    exState.lowFx = !!b; effects.lowFxMode(!!b);
    if (b) reflection.setEnabled(false); else reflection.setEnabled(true);
  },
  step(sec) { const n = Math.max(1, Math.round(sec * 60)); for (let i = 0; i < n; i++) simulate(1 / 60); },
  renderOnce(n = 1) { reflection.setEnabled(true); for (let i = 0; i < n; i++) { reflection.render(camera, game.time, true); composer.render(); } },
  startGame,
  teleport(x, z, yaw = null) { player.pos.set(x, 0, z); if (yaw !== null) player.yaw = yaw; player.sync(0); camState.tx = x; camState.tz = z; },
  setAim(x, z) { exState.aimOverride = { x, z }; },
  clearAim() { exState.aimOverride = null; },
  setCam(o = {}) { if (o.dist != null) CAM.dist = o.dist; if (o.pitch != null) CAM.pitch = o.pitch; if (o.yaw != null) CAM.yaw = o.yaw; if (o.fov != null) CAM.fov = o.fov; if (o.snap) { camState.dist = CAM.dist; camState.pitch = CAM.pitch; camState.yaw = CAM.yaw; } },
  spawnEnemy(type, x, z, opts = {}) {
    const e = enemies.spawn(type, x, z, opts);
    e.state = 'chase'; e.stateT = 0; e.stateDur = 0; enemies._play(e, 'Jog_Fwd_Loop', 0.1, 1.0, false); e._anim = 'walk';
    e.pos.y = e.type === 'wraith' ? e.hover : 0;
    return enemies.list.indexOf(e);
  },
  spawnBoss(x = 0, z = -20.2) { return enemies.list.indexOf(enemies.spawn('boss', x, z, { yaw: 0 })); },
  startWave(n) { startWave(n); },
  clearEnemies() { enemies.clearAll(); game.waveQueue = []; game.boss = null; game.bossSpawned = false; },
  setNoWaves(b) { exState.noWaves = !!b; },
  god(b) { game.god = !!b; },
  killAll() { for (const e of enemies.list) if (!e.dead && e.type !== 'boss') enemies.applyDamage(e, 9999, 'draw', 0, 0, 0, null); },
  damageEnemy(i, n) { const e = enemies.list[i]; if (e) enemies.applyDamage(e, n, 'heavy', 0, 0, 0, null); },
  hurtBoss(n) { const b = game.boss; if (b) enemies.applyDamage(b, n, 'heavy', 0, 0, 0, null); },
  hurtPlayer(n) { player.invuln = 0; return player.hurt(n); },
  addLoot(x, z, rarity) { return spawnLoot(x, z, rarity || null); },
  castSeal(x, z) { castSeal(x, z); },
  setSpirit(v) { player.spirit = clamp(Number(v) || 0, 0, player.maxSpirit); return player.spirit; },
  pressParry() { input.parryPressed = true; },
  pressMend() { input.mendPressed = true; },
  retry() { startGame(); return { ms: game.lastStartMs, mode: game.state }; },
  runProgress: () => runProgressPct(),
  openCards, pickCard,
  forceBossPattern(name) { const b = game.boss; if (b && b.type === 'boss') { b.lastPattern = name; if (b.state === 'idle') b.stateT = 99; } },
  bossStartPattern(name) { const b = game.boss; if (b && b.type === 'boss') { b.lastPattern = name; b.state = 'idle'; b.stateT = 99; } },
  input,
};
window.__ex = ex;
