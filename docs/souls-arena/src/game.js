// Core simulation: player, boss AI, combat, destructible environment interplay, camera, poses, debug hooks.
import * as THREE from '../vendor/three.module.min.js';
import {
  clamp, lerp, damp, dampAngle, angleDelta, rand, randInt,
  easeOutCubic, easeInQuad, easeOutQuad, easeInOutQuad, TAU,
} from './util.js';
import { Arena } from './arena.js';
import { Effects } from './effects.js';
import { createPlayerRig, createBossRig, createPlayerSilhouette, attachPlayerModel, attachBossModel, createAfterimagePool } from './rigs.js';
import { KillcamRecorder, KillcamDirector, snapshotOf } from '../packages/last-breath-killcam.js';

// ---- v3 SIX OATHS (CARD 01): six pillars, six vows. Index = arena.js angle formula (i*60+30).
export const OATHS = [
  { name: 'HOLD', inscription: 'I held the north door. They got out.' },
  { name: 'WAIT', inscription: 'No one came back.' },
  { name: 'COUNT', inscription: 'Six names. I said them every night.' },
  { name: 'BURN', inscription: 'I fed the pyre my own cloak.' },
  { name: 'KNEEL', inscription: 'I knelt. Nothing answered.' },
  { name: 'REMAIN', inscription: 'I stayed. Someone had to.' },
];

// ---- v3 barks (one line, once only, priority ordered)
export const BARKS = {
  B1: { text: '…So. You remember the drill.', dur: 2.6, pri: 5 },
  B2: { text: '…I felt that one.', dur: 2.2, pri: 3 },
  B3: { text: 'Half of me, then.', dur: 2.0, pri: 4 },
  B4: { text: 'I kept my word. No one kept theirs.', dur: 3.0, pri: 6 },
  B5: { text: 'Not yet. Not while I stand.', dur: 2.4, pri: 7 },
  B6: { text: '…Then nothing is left to keep.', dur: 2.6, pri: 6.5 },
  B7: { text: 'Stay down.', dur: 1.8, pri: 2 },
};

const PROFILE_KEY = 'pillarwarden.v3.profile';
const DEFAULT_INTRO_SKIP = 'skipintro';

const PLAYER_R = 0.42;
const ARENA_R = 16.7;
const BOSS_R = 1.55;
const PLAYER_MAX_HP = 100;
const STAMINA_MAX = 100;
const BOSS_MAX_HP = 1000;
const PLAYER_SPEED = 6.0;
const GRAVITY = 24;

const PILLAR_LEAP_RANGE = 2.15;   // distance from pillar centre to offer a wall-kick
const PILLAR_LEAP_COST = 18;
const ROLL_COST = 20;
const LIGHT_COST = 12;
const HEAVY_COST = 26;
const PARRY_COST = 14;
const VAULT_COST = 8;

// ---- v4.0 feel tuning (steering 2026-12-28): input buffer 160 ms · dodge / counter-step / oneshot guard
const INPUT_BUFFER = 0.16;
const QUICKSTEP_COST = 16;
const QUICKSTEP_DUR = 0.34;
const COUNTER_STEP_DMG = 46;
const COUNTER_WINDOW = 1.2;
const ONESHOT_HP_FRAC = 0.15;
const HITSTOP = { light: [0.045, 0.06, 0.075], heavy: 0.095, parry: 0.13, riposte: 0.15, hurt: 0.065, arts: 0.095 };
// ---- v4.1 affordance pass — the cross glint fires this long before a parryable strike lands, so a press on the glint
//      lands inside the 0.03–0.20 s parry window (0.16 s lead → hit arrives ≈ 0.15-0.18 s after the press)
const PARRY_GLINT_LEAD = 0.16;
// ---- v4.4 ADDICTION PASS: #4 perfect timing · #8 one gauge two uses · #13 near-miss · #14 instant retry
//   PARRY: the generous window is 0.03-0.20 s after the press (170 ms); the PERFECT sub-window is the first
//   100 ms of it (0.03-0.13 s). Pressing on the pre-strike glint (160 ms early) lands in the general window;
//   waiting a beat and pressing into the blow itself earns PERFECT.
const PARRY_ACTIVE_START = 0.03;
const PERFECT_PARRY = 0.10;               // 100 ms perfect sub-window (inside the card's 80-120 ms range)
const HITSTOP_PERFECT_PARRY = 0.17;       // micro hit-stop on top of the 130 ms parry
const PERFECT_POSTURE_MULT = 2;           // 50 -> 100 posture: a perfect parry breaks the Warden outright
const PERFECT_EMBER_MULT = 2;             // 24 -> 48 EMBER
const PERFECT_COUNTER_WINDOW = 2.0;       // seconds to land the ×2 counter after a perfect parry
const PERFECT_RIPOSTE_MULT = 2;           // 110 -> 220 riposte execution
//   EMBER is one gauge with three mouths: Cinder 40 · Lance 35 · Mend 60 (heal 30). There is never enough for both.
const MEND_COST = 60;
const MEND_HEAL = 30;
const MEND_DUR = 0.5;
const MEND_APPLY_T = 0.25;
// ---- v4.2 graphical / hit-feel pass (steering 2026-12-28): squash & stretch · hit reaction · motion blur
//   muted souls-like elastic, never cartoonish: body squash ≤ 9.5 % (boss) / 7.5 % (player), ~140 ms decay
const V42_SQUASH = { playerMax: 0.075, bossMax: 0.095, dur: 0.14, kneelBoss: 0.22 };
/** Elastic impulse envelope: 1 at the hit → zero-crossing → small stretch rebound (-0.12) → 0 at u = 1. */
function squashShape(u) {
  if (u <= 0) return 1;
  if (u >= 1) return 0;
  return Math.pow(1 - u, 1.6) * Math.cos(u * Math.PI * 1.35);
}

const LIGHT_DMG = [14, 16, 24];
const LIGHT_POSTURE = [9, 10, 15];
const LIGHT_DUR = [0.36, 0.36, 0.56];
const LIGHT_HIT_T = [0.12, 0.12, 0.20];
// ---- v2 combo / ember arts
const EMBER_MAX = 100;
const CINDER_COST = 40;
const LANCE_COST = 35;
const CINDER_CD = 1.0;
const LANCE_CD = 1.8;
const CHAIN_MULT = 1.35;
const CHAIN_WINDOW = 1.5;
const RIPOSTE_DMG = 110;
const RIPOSTE_STUNNED_DMG = 90;     // v3 balance: a pillar-redirect stun is no longer a full execution
const PILLAR_REDIRECT_DMG = 30;     // v3: 45 -> 30
const PILLAR_STUN_DUR = 2.2;        // v3: 3.0 -> 2.2 s
const CANCEL_STAMINA = 8;           // v3: attack -> roll/parry cancel cost after hitTime + 0.04
const THRUST_DMG = 34;
const SUNDER_DMG = 55;
const ROLL_SLASH_DMG = 22;
const CINDER_DMG = 45;
const LANCE_DMG = 36;
const ROLL_SLASH_WINDOW = 0.28;
const TRAIL_COLORS = {
  attack: 0xffe9b8, heavy: 0xffd27a, thrust: 0xff8a3a, sunder: 0xffc45a,
  roll_slash: 0xfff0c8, riposte: 0xfff3d0, cinder: 0xff7a2a, lance: 0xffa04a,
};

export class Game {
  constructor({ scene, camera, hud, audio, tex }) {
    this.scene = scene;
    this.camera = camera;
    this.hud = hud;
    this.audio = audio;
    this.tex = tex;

    this.effects = new Effects(scene, tex);
    this.arena = new Arena(scene, tex, this.effects, audio);

    this.playerRig = createPlayerRig(tex, scene);
    this.bossRig = createBossRig(tex);
    scene.add(this.playerRig.root, this.playerRig.shadow, this.playerRig.capeMesh);
    scene.add(this.bossRig.root, this.bossRig.shadow);
    // v2.1 camera occlusion: amber x-ray echo of the Fallen, shown only while the sight line is blocked
    this.silhouette = createPlayerSilhouette(this.playerRig);
    // v4: GLB knights mount asynchronously (Game.attachModels); dodge afterimage pool + camera feel state
    this.models = null; this.modelsReady = false;
    this.afterimage = createAfterimagePool(scene, 12);
    this.dodgeFovKick = 0; this.afterimageSpawned = 0; this.lastAfterimageAt = 0;
    this.camFxPunchDir = { x: 0, z: 0 };
    this.oneshotSaved = 0;
    // ---- v4.2: squash & stretch · boss recoil / kneel buckle · motion blur envelope · sheen feedback
    this.v42 = { squashCount: 0, reelCount: 0, kneelCount: 0, blurPeak: 0 };
    this.motionBlur = { k: 0, target: 0, hold: 0, holdK: 0, peak: 0, count: 0, activeFrames: 0, tag: '', counted: false };
    this.bossReelShape = 0; this.bossKneelK = 0;

    this.started = false;
    this.paused = false;
    this.over = false;
    this.victory = false;
    this.defeat = false;
    this.endShown = false;
    this.endT = 0;
    this.hitstop = 0;
    this.time = 0;
    this.menuTime = 0;
    this.fps = 0;
    this.frames = 0;
    this.lastAction = 'idle';
    this.lockOn = true;
    this.overview = false;
    this.camYaw = 0;
    this.camPitch = 0.19;
    this.camPos = new THREE.Vector3(0, 5, 19);
    this.camLook = new THREE.Vector3(0, 2, 5);
    this._camInit = false;
    this.camFov = 55;
    this.autoParryT = 0;
    this.bannerCd = 0;
    this.touchMode = false;
    // v2: camera punch/zoom, slow-motion, combo counter, blade trail state
    this.camPunch = 0;
    this.camZoom = 0;
    this.slowmoT = 0;
    this.slowmoScale = 0.35;
    this.letterboxT = 0;
    this.quality = 'mid';
    this.vow = 'none';
    this.playerParryWindow = 0.20;
    // v4.4: perfect-parry telemetry + the last near-miss record shown on the death screen
    this.lastParryPerfect = false;
    this.lastNearMiss = null;
    // v4.1 affordance: parry-window glint state (set when the Warden's blade / chest rune flashes before a parryable strike)
    this.parryGlint = { active: false, t: 0, dur: 0.20, kind: '', stateDur: 0, lead: 0, x: 0, y: 0, z: 0, chest: [0, 0, 0] };
    this.parryGlintCount = 0;
    // ---- v3 story / endings / killcam state
    this.profile = this.loadProfile();
    this.lastStandUsed = false; this.lastBark = ''; this._barkDone = {}; this._barkQueue = []; this._barkPrio = 0; this._barkT = 0;
    this.doubleStage = 0; this._psStunDone = false; this._psCollapseDone = false;
    this.introActive = false; this.introT = 0; this.introChimes = 0;
    this.epilogueActive = false; this.epilogueT = 0; this.choiceStarted = false; this.choiceActive = false; this.choiceT = 0;
    this.endingShown = ''; this.endingChoice = ''; this.deathCamT = 0; this._lowHpK = 0;
    this.recorder = new KillcamRecorder();
    this.killcamDirector = new KillcamDirector();
    this.killcam = { active: false, t: 0, dur: 2.6, kind: '', skipped: false, samples: [] };
    this._killcamCamOverride = null;
    this.gamepadConnected = 0; this._gpPrev = {};
    // assign the six oaths onto the arena pillars (CARD 01)
    for (let i = 0; i < this.arena.pillars.length && i < OATHS.length; i++) {
      this.arena.pillars[i].oath = OATHS[i].name; this.arena.pillars[i].inscription = OATHS[i].inscription;
    }
    if (this.audio && this.audio.setMusicState) this.audio.setMusicState('title');
    // v2.1 camera occlusion state (method ② pillar/wall fade + method ① x-ray silhouette)
    this.cameraOcclusionEnabled = true;
    this.occludedPillars = [];
    this.occludedWalls = 0;
    this.occlusionByBoss = false;
    this.playerOccluded = false;
    this.occlusionSilK = 0;
    this.playerSilhouetteVisible = false;
    this.comboCount = 0;
    this.comboT = 0;
    this.comboLabel = '';
    this.chainFlashT = 0;
    this._trailSlot = -1;
    this._trailTip = new THREE.Vector3(999, 999, 999);
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this.input = { x: 0, y: 0, keys: { up: false, down: false, left: false, right: false } };

    this.player = {
      pos: new THREE.Vector3(0, 0, 9.6), yaw: Math.PI,
      y: 0, vy: 0, velX: 0, velZ: 0,
      hp: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP,
      stamina: STAMINA_MAX, maxStamina: STAMINA_MAX, estus: 3, estusMax: 3,
      state: 'idle', stateT: 0, combo: 0,
      buffer: null, bufferT: 0,
      rollDir: { x: 0, z: -1 }, iframe: false,
      attackIndex: 0, attackKind: 'light', hitTime: 0, dur: 0, attackHitDone: false,
      parryActive: false, parryDone: false,
      leapDir: { x: 0, z: -1 }, leapPillar: null,
      plungeDir: { x: 0, z: -1 },
      vault: null,
      knockDir: { x: 0, z: 1 }, knockSpeed: 0,
      speedBoost: 0, staminaDelay: 0, stepT: 0, ghostT: 0, flashT: 0, trailT: 0,
      healLeft: 0, healApplied: true, dead: false,
      // v2 combat state
      ember: 0, cdE: 0, cdQ: 0, rollSlashWindow: 0,
      attackMult: 1, dashDir: { x: 0, z: -1 }, dashDist: 0,
      chainFrom: null, chainT: 0, ripStep: null, ghostN: 0,
      lastParryT: -9, parryWindow: 0.20, parrySpam: false, lastAttackT: -9,
      // v4.4: perfect-parry counter window (×2 on the next riposte / counter hit) + mend cast state
      perfectCounterT: 0, lastParryPerfect: false, mendDone: true, mendHeal: 0, mendHealed: 0,
      // v3.1 motion physics: gait blend (0 idle … 1 sprint), stride phase, banking roll, settle timer
      gait: 0, gaitPhase: 0, bank: 0, turnRate: 0, settleT: 0, prevGait: 0, sprintT: 0,
      // v4.0 dodge / feel: quickstep vs roll, perfect dodge, counter-step window, oneshot guard, drift assist
      dodgeKind: 'roll', dodgeDir: { x: 0, z: -1 }, perfectDodgeDone: false, perfectDodgeT: 0, perfectFlashT: 0,
      counterWindow: 0, counterStepT: 0, oneshotUsed: false, driftAssist: false, lastAimAssist: false, rollCancelAt: 0,
    };
    // v3.1 pose-blending chains: each joint is a damped spring; omegas fall along the chain
    // (hips → spine → shoulder → elbow → wrist) so every swing whips with real follow-through.
    this.pPose = this._newPoseState(['bodyX', 'bodyY', 'bodyTwist', 'bodyRoll', 'spineX', 'spineY', 'spineZ', 'chestY', 'chestX', 'headX', 'headY',
      'armRx', 'armRy', 'armRz', 'elbowRx', 'elbowRz', 'handRx', 'armLx', 'armLy', 'armLz', 'elbowLx', 'elbowLz',
      'legLx', 'legLz', 'legRx', 'legRz', 'kneeLx', 'kneeRx']);
    this.bPose = this._newPoseState(['bodyX', 'bodyY', 'bodyTwist', 'bodyRoll', 'spineX', 'spineY', 'spineZ', 'spineYpos', 'headX', 'headY',
      'armRx', 'armRy', 'armRz', 'elbowRx', 'armLx', 'armLy', 'armLz', 'elbowLx', 'legLx', 'legRx', 'kneeLx', 'kneeRx']);
    // v3.1 camera springs (position / look / fov / roll tilt)
    this.camVel = new THREE.Vector3();
    this.camLookVel = new THREE.Vector3();
    this.camFov = 55; this.camFovVel = 0;
    this.camRollK = 0; this.camRollVel = 0;
    // v3.1 practice beats (tutorial)
    this.tutorial = { active: false, step: 0, t: 0, stepT: 0, moveDist: 0, lastX: 0, lastZ: 0, baseRoll: 0, baseLight: 0,
      parryDone: false, doneT: 0, finished: false, retryT: 0, targetName: '', reason: '' };
    this.pendingTutorial = false;
    this._tutEls = null;
    this.boss = {
      pos: new THREE.Vector3(0, 0, -4.6), yaw: 0,
      hp: BOSS_MAX_HP, maxHp: BOSS_MAX_HP, phase: 1,
      posture: 0, postureMax: 100, postureTimer: 0,
      state: 'idle', stateT: 0, stateDur: 0, cooldown: 2.4, lastAttack: '',
      atkDir: new THREE.Vector3(0, 0, 1), atkPoint: new THREE.Vector3(),
      wave: null, burning: false, burnTickT: 0, burnEmberAcc: 0, burnBannerShown: false,
      hitFlash: 0, walkPhase: 0, moveAmt: 0, chargeLocked: false,
      hitApplied: false, whirlTick: 0, whirlEnvDone: false, whirlEmberAcc: 0,
      // v4.2 hit reaction: backward reel impulse + forced kneel-buckle overlay (riposte / stagger)
      reel: 0, reelT: 0, reelDur: 0.42, kneelT: 0, kneelDur: 0, kneelAmp: 0, reelCount: 0, kneelCount: 0,
    };

    this.counters = this._zeroCounters();

    this._buildWarnings();
    this._resetPlayer();
    this._resetBoss();
    this.updateCamera(0.016);
  }

  // ================================================================ v4.0 — GLB model mount (called by main.js once loaded)
  attachModels(models) {
    if (!models || !models.player || !models.boss) return false;
    this.models = models;
    attachPlayerModel(this.playerRig, models.player);
    attachBossModel(this.bossRig, models.boss);
    // rebuild the X-ray echo so it copies the mounted GLB knight mesh
    this.silhouette = createPlayerSilhouette(this.playerRig);
    if (this.arena && this.arena.attachProps) this.arena.attachProps(models);
    this.modelsReady = true;
    this.updatePoses(0.016);
    this.updateCamera(0.016);
    return true;
  }

  /** Telemetry for verify.py: mounted models, triangle counts, sword anchors. */
  getModelInfo() {
    const info = (rig) => {
      if (!rig || !rig.model) return { attached: false };
      let tris = 0, meshes = 0, texMaps = 0;
      const mats = new Set();
      rig.model.traverse((o) => {
        if (!o.isMesh || !o.geometry || o.userData.noSilhouette) return;
        meshes++;
        const g = o.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        const m = o.material;
        if (m && !mats.has(m)) { mats.add(m); texMaps += (m.map ? 1 : 0) + (m.normalMap ? 1 : 0) + (m.roughnessMap ? 1 : 0); }
      });
      return { attached: rig.attached, meshes, triangles: Math.round(tris), textureMaps: texMaps, height: rig.height, scale: rig.scale, swordLine: rig.swordLine };
    };
    return {
      ready: this.modelsReady,
      player: info(this.playerRig),
      boss: info(this.bossRig),
      props: this.arena && this.arena.glbProps ? this.arena.glbProps : { placed: 0 },
      pbr: this.arena && this.arena.pbrStats ? this.arena.pbrStats : null,
      silhouetteMeshes: this.silhouette ? this.silhouette.total : 0,
    };
  }

  _zeroCounters() {
    return {
      parryCount: 0, parryAttempts: 0, leapCount: 0, plungeCount: 0, vaultCount: 0, rollCount: 0,
      lightCount: 0, heavyCount: 0, hitCount: 0, dodgeCount: 0,
      pillarShatterCount: 0, crateBreakCount: 0, brazierToppleCount: 0, blockedCount: 0,
      bossStaggerCount: 0, phase2Count: 0, estusUsed: 0,
      // v4.4
      parryPerfectCount: 0, parryNormalCount: 0, perfectRiposteCount: 0, perfectCounterHits: 0, mendCount: 0,
      // v2 arts
      thrustCount: 0, sunderCount: 0, rollSlashCount: 0, riposteCount: 0,
      cinderCount: 0, lanceCount: 0, chainCount: 0, vaultCleaveCount: 0, lanceGhostCount: 0,
      // v4 feel counters
      quickstepCount: 0, perfectDodgeCount: 0, counterStepCount: 0, driftAssistCount: 0, cancelRollCount: 0, oneshotSavedCount: 0, afterimageCount: 0,
    };
  }

  // ================================================================ v3.1 pose blending (springs)
  _newPoseState(keys) {
    const s = {};
    for (const k of keys) s[k] = { v: 0, vel: 0, init: false };
    return s;
  }

  /** Critically-ish damped spring: semi-implicit Euler. zeta < 1 gives the follow-through overshoot. */
  _spring(s, target, omega, zeta, dt) {
    if (!s.init) { s.v = target; s.vel = 0; s.init = true; return s.v; }
    const h = Math.min(dt, 1 / 30);
    const a = (target - s.v) * omega * omega - s.vel * 2 * zeta * omega;
    s.vel += a * h;
    s.v += s.vel * h;
    return s.v;
  }

  _resetPoseState(st) { for (const k in st) { st[k].init = false; st[k].v = 0; st[k].vel = 0; } }

  /** Scalar damped spring: returns [value, velocity]. Used by the camera (pos / look / fov / tilt). */
  _spring2(v, vel, target, omega, zeta, dt) {
    const h = Math.min(dt, 1 / 30);
    const a = (target - v) * omega * omega - vel * 2 * zeta * omega;
    vel += a * h; v += vel * h;
    return [v, vel];
  }

  // ================================================================ v4.2 — squash & stretch / hit reaction / sheen
  /** Impulse a short, muted elastic squash (amount > 0 = compress down & widen, < 0 = stretch up & narrow). */
  _kickSquash(rig, amount, dur = V42_SQUASH.dur) {
    if (!rig || !rig.squash) return;
    const maxAmp = rig === this.bossRig ? V42_SQUASH.bossMax : V42_SQUASH.playerMax;
    const sq = rig.squash;
    const amp = clamp(amount, -maxAmp, maxAmp);
    const cur = sq.t < sq.dur ? sq.k * squashShape(sq.t / sq.dur) : 0;
    if (Math.abs(amp) >= Math.abs(cur) * 0.85) {
      sq.k = amp; sq.t = 0; sq.dur = dur; sq.count++; sq.lastAmt = amp; sq.peak = Math.max(sq.peak, Math.abs(amp));
      this.v42.squashCount++;
    }
  }

  /** Advance the elastic envelope and write it onto the mounted GLB (volume preserving: scaleXZ = 1/√scaleY).
   *  `kneelK` (0..1) adds the static-mesh knee-drop: the whole silhouette compresses downward from the soles (no
   *  leg rig on a single GLB) with a matching widening — the Warden crouches low without the robe sinking in. */
  _applySquash(rig, dt, kneelK = 0) {
    const sq = rig.squash;
    if (!sq) return;
    if (sq.t < sq.dur) sq.t = Math.min(sq.dur, sq.t + Math.max(0, dt));
    const k = sq.k * squashShape(sq.dur > 0 ? sq.t / sq.dur : 1);
    const kneelComp = rig === this.bossRig ? V42_SQUASH.kneelBoss * clamp(kneelK, 0, 1) : 0;
    const sy = (1 + k) * (1 - kneelComp);
    const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
    sq.y = sy; sq.xz = sxz; sq.kneelComp = kneelComp; sq.totalY = sy;
    const S = rig.baseScale || rig.scale;
    if (rig.attached) rig.holder.scale.set(S * sxz, S * sy, S * sxz);
  }

  /** Boss recoil: the upper body snaps backwards when a heavy blow lands (seconds-decay cosine impulse). */
  _triggerBossReel(amount, dur = 0.42) {
    const b = this.boss;
    if (!amount || b.state === 'dead') return;
    if (b.state === 'stagger' || b.state === 'stunned' || b.state === 'last_stand' || b.state === 'phase_shift') return;
    const cur = b.reelT < b.reelDur ? b.reel * Math.exp(-b.reelT * 9.5) : 0;
    if (Math.abs(amount) >= Math.abs(cur) * 0.8) {
      b.reel = amount; b.reelT = 0; b.reelDur = dur; b.reelCount = (b.reelCount || 0) + 1;
      this.v42.reelCount++;
    }
  }

  /** Forced kneel-buckle overlay (riposte / phase shift): the Warden drops onto one knee for `dur` seconds. */
  _bossBuckle(dur = 0.55, amp = 1.0) {
    const b = this.boss;
    b.kneelT = 0; b.kneelDur = dur; b.kneelAmp = amp;
    b.kneelCount = (b.kneelCount || 0) + 1; this.v42.kneelCount++;
  }

  /** v4.2 floor-clearance clamp: no sample of the static GLB (robe hem, cape, boots, sword tip) may sink below
   *  `floorY + clearance`. Raises the hip pivot by the measured penetration (the kneel then bottoms out on the floor). */
  _floorClampRig(rig, floorY, clearance = 0.03) {
    if (!rig.floorSamples || !rig.model) return 0;
    rig.root.updateMatrixWorld(true);
    const e = rig.model.matrixWorld.elements;
    const s = rig.floorSamples;
    let minY = 1e9;
    for (let i = 0; i < s.length; i += 3) {
      const y = e[1] * s[i] + e[5] * s[i + 1] + e[9] * s[i + 2] + e[13];
      if (y < minY) minY = y;
    }
    rig.floorPenRaw = floorY - minY;
    const pen = floorY + clearance - minY;
    if (pen > 0.0005) {
      rig.body.position.y += pen;
      rig.root.updateMatrixWorld(true);
      rig.floorClampRaised = pen;
      rig.floorClampCount = (rig.floorClampCount || 0) + 1;
      minY += pen;
    } else {
      rig.floorClampRaised = 0;
    }
    rig.floorMinY = minY;
    return pen > 0 ? pen : 0;
  }

  /** v4.2 warm source for the translucent sheen: nearest upright brazier / floor fire (+ the Warden's core for the player). */
  _nearestWarmLight(x, z, includeCore = false) {
    let bx = 0, by = 1.8, bz = 0, bd = 1e9;
    for (const b of this.arena.braziers) {
      if (b.state !== 'upright') continue;
      const d = Math.hypot(b.x0 - x, b.z0 - z);
      if (d < bd) { bd = d; bx = b.x0; by = 1.55; bz = b.z0; }
    }
    const fl = this.arena.fireLight;
    if (fl) { const d = Math.hypot(fl.position.x - x, fl.position.z - z) * 0.85; if (d < bd) { bd = d; bx = fl.position.x; by = fl.position.y; bz = fl.position.z; } }
    if (includeCore && this.boss.state !== 'dead') {
      const d = Math.hypot(this.boss.pos.x - x, this.boss.pos.z - z) * 0.9;
      if (d < bd) { bd = d; bx = this.boss.pos.x; by = 3.3; bz = this.boss.pos.z; }
    }
    return { x: bx, y: by, z: bz, d: bd };
  }

  /** Push the sheen uniforms (warm back-lit Fresnel rim) onto the compiled knight materials. */
  _updateSheen(rig, light, k) {
    if (!rig.sheen) rig.sheen = { compiled: false, power: 2.6, k: 0, light: [0, 0, 0] };
    if (!rig.sheenList || !rig.sheenList.length) { rig.sheen.compiled = false; rig.sheen.k = 0; return; }
    rig.sheen.compiled = true;
    const fk = 0.86 + 0.14 * Math.sin(this.time * 9.5 + light.x * 0.7);
    const kk = clamp(k, 0, 0.42) * fk;
    for (const u of rig.sheenList) {
      u.uSheenK.value = kk;
      u.uSheenLight.value.set(light.x, light.y, light.z);
    }
    rig.sheen.k = kk; rig.sheen.light = [+light.x.toFixed(2), +light.y.toFixed(2), +light.z.toFixed(2)];
  }

  /** v4.2 motion-blur envelope: only heavy swings, dashes, dodges, perfect dodge and camera punches push it up;
   *  it is clamped to 1, snaps up fast and decays quickly so the resting view stays crisp. */
  _updateMotionBlur(dt) {
    const p = this.player, b = this.boss, mb = this.motionBlur;
    let target = 0, tag = '';
    const st = p.state, t = p.stateT, ht = p.hitTime || 0;
    if (st === 'heavy') { const w = clamp(1 - Math.abs(t - (ht + 0.02)) / 0.16, 0, 1); if (w > 0.1) { target = Math.max(target, 0.72 * w); tag = 'heavy'; } }
    if (st === 'sunder') { const w = clamp(1 - Math.abs(t - (ht + 0.02)) / 0.16, 0, 1); if (w > 0.1) { target = Math.max(target, 0.78 * w); tag = 'sunder'; } }
    if (st === 'lance') { const w = clamp(1 - t / 0.34, 0, 1); if (w > 0.1) { target = Math.max(target, 0.92 * w); tag = 'lance'; } }
    if (st === 'thrust') { const w = clamp(1 - t / 0.4, 0, 1); if (w > 0.1) { target = Math.max(target, 0.65 * w); tag = 'thrust'; } }
    if (st === 'quickstep') { const w = clamp(1 - t / Math.max(0.05, p.dur * 0.75), 0, 1); if (w > 0.1) { target = Math.max(target, 0.85 * w); tag = 'quickstep'; } }
    if (st === 'roll') { const w = clamp(1 - t / Math.max(0.05, p.dur * 0.7), 0, 1); if (w > 0.1) { target = Math.max(target, 0.5 * w); tag = 'roll'; } }
    if (st === 'counter_step') { const w = clamp(1 - t / 0.3, 0, 1); if (w > 0.1) { target = Math.max(target, 0.72 * w); tag = 'counter_step'; } }
    if (st === 'riposte') { const w = clamp(1 - Math.abs(t - (ht + 0.03)) / 0.22, 0, 1); if (w > 0.1) { target = Math.max(target, 0.8 * w); tag = 'riposte'; } }
    if (b.state === 'charge_go') { target = Math.max(target, 0.6); tag = tag || 'charge'; }
    const punch = clamp((this.camPunch - 0.35) / 0.75, 0, 1) * 0.55 + clamp((this.camZoom - 0.25) / 0.8, 0, 1) * 0.35;
    if (punch > target) { target = punch; tag = tag || 'cam_punch'; }
    if (mb.hold > 0) {
      mb.hold = Math.max(0, mb.hold - dt);
      const hk = mb.holdK * clamp(mb.hold / 0.12, 0, 1);
      if (hk > target) { target = hk; tag = tag || 'perfect_dodge'; }
    }
    target = clamp(target, 0, 1);
    if (target > mb.k) mb.k = mb.k + (target - mb.k) * Math.min(1, dt * 26);
    else mb.k = Math.max(target, mb.k - dt * 5.2);
    if (mb.k < 0.002 && target === 0) mb.k = 0;
    mb.target = target; mb.tag = mb.k > 0.02 ? tag : '';
    if (mb.k > mb.peak) { mb.peak = mb.k; this.v42.blurPeak = mb.peak; }
    if (mb.k > 0.02) { mb.activeFrames++; if (mb.k >= 0.25 && !mb.counted) { mb.counted = true; mb.count++; } }
    if (mb.k <= 0.02) mb.counted = false;
  }

  // ================================================================ warnings
  _buildWarnings() {
    const add = (geo, color, opacity) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    // sweep sector: centred on local +Z (theta = -PI/2 in ring space before laying flat)
    this.sweepPivot = new THREE.Group(); this.scene.add(this.sweepPivot);
    this.sweepWarn = add(new THREE.RingGeometry(0.9, 5.25, 40, 1, -Math.PI / 2 - 1.3, 2.6), 0xff4a28, 0.2);
    this.sweepWarn.rotation.x = -Math.PI / 2; this.sweepWarn.position.y = 0.06; this.sweepWarn.renderOrder = 2;
    this.sweepPivot.add(this.sweepWarn); this.sweepPivot.visible = false;

    // slam circle
    this.slamWarn = new THREE.Group(); this.scene.add(this.slamWarn);
    const ring = add(new THREE.RingGeometry(0.9, 1.0, 56), 0xff4a28, 0.85);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.065; ring.renderOrder = 2; this.slamWarn.add(ring);
    const disc = add(new THREE.CircleGeometry(0.94, 48), 0xff3a20, 0.14);
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.058; disc.renderOrder = 1; this.slamWarn.add(disc);
    this.slamWarnRing = ring; this.slamWarnDisc = disc; this.slamWarn.visible = false;

    // charge lane
    this.lanePivot = new THREE.Group(); this.scene.add(this.lanePivot);
    const laneMat = new THREE.MeshBasicMaterial({ map: this.tex.lane, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.laneMat = laneMat;
    this.laneMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 15), laneMat);
    this.laneMesh.rotation.x = -Math.PI / 2; this.laneMesh.position.set(0, 0.06, 7.3); this.laneMesh.renderOrder = 2;
    this.lanePivot.add(this.laneMesh); this.lanePivot.visible = false;

    // whirlwind ring
    this.whirlWarn = new THREE.Group(); this.scene.add(this.whirlWarn);
    const wring = add(new THREE.RingGeometry(4.3, 4.6, 72), 0xff7a2a, 0.8);
    wring.rotation.x = -Math.PI / 2; wring.position.y = 0.065; wring.renderOrder = 2; this.whirlWarn.add(wring);
    const wdisc = add(new THREE.CircleGeometry(4.4, 56), 0xff5a20, 0.1);
    wdisc.rotation.x = -Math.PI / 2; wdisc.position.y = 0.056; wdisc.renderOrder = 1; this.whirlWarn.add(wdisc);
    this.whirlWarnRing = wring; this.whirlWarnDisc = wdisc; this.whirlWarn.visible = false;

    // lock-on reticle
    this.reticle = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.ring, color: 0xf5d68c, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.reticle.scale.set(1.0, 1.0, 1); this.reticle.renderOrder = 12; this.reticle.visible = false;
    this.scene.add(this.reticle);
  }

  _hideWarnings() {
    this.sweepPivot.visible = false; this.slamWarn.visible = false;
    this.lanePivot.visible = false; this.whirlWarn.visible = false;
  }

  updateWarnings(dt) {
    const b = this.boss, t = this.time;
    const pulse = 0.55 + 0.45 * Math.sin(t * 21);
    const show = (obj, st) => { obj.visible = b.state === st && !this.overview; };
    show(this.sweepPivot, b.state === 'sweep_tele' || b.state === 'sweep2_tele');
    show(this.slamWarn, b.state === 'slam_tele' || b.state === 'slam_hold');
    show(this.lanePivot, 'charge_tele');
    show(this.whirlWarn, 'whirl_tele');

    if (this.sweepPivot.visible) {
      const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
      this.sweepPivot.position.set(b.pos.x, this._floorY(b.pos.x, b.pos.z) + 0.02, b.pos.z); this.sweepPivot.rotation.y = b.yaw;
      this.sweepWarn.material.opacity = (0.12 + 0.14 * pulse) * (0.35 + 0.65 * k);
    }
    if (this.slamWarn.visible) {
      const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
      const r = 0.3 + 2.3 * easeOutQuad(Math.min(1, k));
      this.slamWarn.position.set(b.atkPoint.x, this._floorY(b.atkPoint.x, b.atkPoint.z) + 0.02, b.atkPoint.z);
      this.slamWarn.scale.set(r, 1, r);
      this.slamWarnRing.material.opacity = (0.55 + 0.4 * pulse) * (0.4 + 0.6 * k);
      this.slamWarnDisc.material.opacity = 0.1 + 0.1 * k;
    }
    if (this.lanePivot.visible) {
      const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
      this.lanePivot.position.set(b.pos.x, this._floorY(b.pos.x, b.pos.z) + 0.02, b.pos.z);
      this.lanePivot.rotation.y = Math.atan2(b.atkDir.x, b.atkDir.z);
      this.laneMat.opacity = (0.4 + 0.35 * pulse) * (0.4 + 0.6 * k);
      this.tex.lane.offset.y -= dt * 1.6;
    }
    if (this.whirlWarn.visible) {
      const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
      this.whirlWarn.position.set(b.pos.x, this._floorY(b.pos.x, b.pos.z) + 0.02, b.pos.z);
      const sc = 0.45 + 0.55 * easeOutQuad(k);
      this.whirlWarn.scale.set(sc, 1, sc);
      this.whirlWarnRing.material.opacity = (0.45 + 0.4 * pulse) * (0.4 + 0.6 * k);
      this.whirlWarnDisc.material.opacity = 0.08 + 0.08 * k;
    }
    // reticle
    if (this.lockOn && this.started && !this.overview && b.state !== 'dead') {
      this.reticle.visible = true;
      this.reticle.position.set(b.pos.x, 3.3 + Math.sin(t * 2.6) * 0.1, b.pos.z);
      const s = 0.95 + 0.1 * Math.sin(t * 5);
      this.reticle.scale.set(s, s, 1);
      this.reticle.material.rotation += dt * 0.8;
    } else {
      this.reticle.visible = false;
    }
  }

  // ================================================================ v3 profile / vow / oaths
  loadProfile() {
    const def = { bestTime: 0, clears: 0, endings: 0, bestBossPct: 0, seenIntro: false, seenTutorial: false, quality: '', volume: { master: 1, music: 1, sfx: 1 }, muted: false, inscriptions: [], telemetry: { deaths: 0, oathOrder: [], endings: [] } };
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PROFILE_KEY) : null;
      if (!raw) return def;
      const p = JSON.parse(raw);
      def.bestTime = Number(p.bestTime) || 0; def.clears = Number(p.clears) || 0; def.endings = Number(p.endings) || 0;
      def.bestBossPct = Math.max(0, Math.min(100, Number(p.bestBossPct) || 0));
      def.seenIntro = !!p.seenIntro; def.seenTutorial = !!p.seenTutorial; def.quality = p.quality || ''; def.muted = !!p.muted;
      if (p.volume) { def.volume.master = p.volume.master ?? 1; def.volume.music = p.volume.music ?? 1; def.volume.sfx = p.volume.sfx ?? 1; }
      if (Array.isArray(p.inscriptions)) def.inscriptions = p.inscriptions.slice(0, 6);
      if (p.telemetry) { def.telemetry.deaths = p.telemetry.deaths || 0; def.telemetry.oathOrder = p.telemetry.oathOrder || []; def.telemetry.endings = p.telemetry.endings || []; }
      return def;
    } catch (e) { return def; }
  }
  saveProfile() {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILE_KEY, JSON.stringify(this.profile)); } catch (e) { /* */ }
  }
  /** v3 NEW VOW (NG+): none | unbroken (pillars cannot break, damage x0.8) | unbound (imprecise parry). */
  setVow(v) {
    this.vow = ['none', 'unbroken', 'unbound'].includes(v) ? v : 'none';
    if (this.arena) this.arena.pillarsInvulnerable = this.vow === 'unbroken';
    return this.vow;
  }
  _oathIntact(name) {
    const p = this.arena.pillars.find((q) => q.oath === name);
    return !!(p && p.intact);
  }
  _oathBuffs() {
    return {
      HOLD: this._oathIntact('HOLD'), WAIT: this._oathIntact('WAIT'), COUNT: this._oathIntact('COUNT'),
      BURN: this._oathIntact('BURN'), KNEEL: this._oathIntact('KNEEL'), REMAIN: this._oathIntact('REMAIN'),
      postureTakenMult: this._postureTakenMult(), parryPosture: this._parryPostureGain(),
      fireDps: this._fireZoneDps(), firePosture: this._fireZonePosture(), staggerDur: this._oathIntact('KNEEL') ? 2.0 : 2.6,
      recoverMult: this._oathIntact('WAIT') ? 0.8 : 1.2, swordMult: this._oathIntact('COUNT') ? 1.1 : 1.0,
      lastStandArmed: this._oathIntact('REMAIN') && !this.lastStandUsed,
    };
  }
  _fireZoneDps() { return this._oathIntact('BURN') ? 11 : 22; }
  _fireZonePosture() { return this._oathIntact('BURN') ? 5 : 10; }
  _swordDmg(base) { return Math.round(base * (this._oathIntact('COUNT') ? 1.1 : 1)); }
  _recoverDur(base) { return base * (this._oathIntact('WAIT') ? 0.8 : 1.2); }

  // ================================================================ v3 barks (one line, once only)
  bark(id) {
    const b = BARKS[id]; if (!b || this._barkDone[id]) return false;
    const sub = this.hud.el.subtitle;
    const busy = this._barkT > 0;
    if (busy && b.pri < this._barkPrio) { this._barkQueue.push(id); return false; }
    this._barkDone[id] = true; this.lastBark = id; this._barkPrio = b.pri; this._barkT = b.dur;
    this._barkQueue = this._barkQueue.filter((q) => q !== id);
    if (sub) this.hud.subtitle(b.text, b.dur);
    return true;
  }
  _updateBarks(dt) {
    if (this._barkT > 0) {
      this._barkT -= dt;
      if (this._barkT <= 0) {
        this._barkT = 0; this._barkPrio = 0;
        if (this._barkQueue.length) { const n = this._barkQueue.shift(); this.bark(n); }
      }
    }
  }

  // ================================================================ v3 P2-2 intro cut-sheet (5.0 s, 0 words)
  _startIntro() {
    this.introActive = true; this.introT = 0; this.introChimes = 0;
    this.boss.cooldown = 99; this.lockOn = false;
    this.hud.setStart(false); this.hud.resetTransient();
    document.body.classList.add('intro');
    this.audio.setMusicState('intro');
  }
  skipIntro() {
    if (!this.introActive) return false;
    if (this.introT < 0.8) return false;
    this.introT = 4.2;
    return true;
  }
  _endIntro() {
    this.introActive = false; this.introT = 5.0;
    document.body.classList.remove('intro');
    this.lockOn = true; this._camInit = false;
    this.boss.cooldown = 2.2;
    this.audio.setMusicState('p1');
    this.hud.banner('THE PILLAR WARDEN', 'KEEPER OF THE BROKEN HALL', 'bone', 2.4);
    this.bannerCd = 2.4;
    if (!this.profile.seenIntro) { this.profile.seenIntro = true; this.saveProfile(); }
    if (this.touchMode) this.hud.hideHintStrip();     // v3.1: no keyboard wall on touch — the practice beats guide by pulsing buttons
    else this.hud.hintStrip('WASD · SPACE · J · K · F · R — H: HOW TO FIGHT', 6.0);
    this._maybeStartTutorial();
  }
  _updateIntro(dt) {
    const cam = this.camera;
    this.introT += dt;
    const t = this.introT;
    const p = this.player;
    // the Fallen walks in two steps then stops (0.0 - 1.2)
    p.pos.set(0, 0, 9.6 + Math.max(0, 1.2 - t) * 0.9); p.yaw = Math.PI; p.state = 'run'; p.stateT = 0;
    // six pillar chimes, ascending, 0.22 s apart from t = 1.2
    while (this.introChimes < 6 && t >= 1.2 + this.introChimes * 0.22) {
      if (this.audio.playBell) this.audio.playBell(293.66 * Math.pow(2, this.introChimes / 12), 0.16);
      // light each pillar's gold a touch during the intro
      this.introChimes++;
    }
    let cx, cy, cz, lx, ly, lz, fov;
    if (t < 1.2) {
      const k = t / 1.2;
      cx = 0; cy = 1.6; cz = 15.8 - k * 1.2; lx = 0; ly = 2.0; lz = 0; fov = 58;
    } else if (t < 2.8) {
      const k = (t - 1.2) / 1.6; const a = (-15 + 30 * k) * Math.PI / 180; const rr = 13.2 - 2.6 * k;
      cx = Math.sin(a) * rr; cy = 2.3 + k * 0.4; cz = Math.cos(a) * rr; lx = 0; ly = 2.5; lz = 0; fov = 56;
    } else if (t < 4.2) {
      const k = (t - 2.8) / 1.4;
      cx = 1.7 - 0.3 * k; cy = 2.8; cz = 12.8 - 0.6 * k; lx = 0; ly = 2.6; lz = 0.5; fov = 55;
    } else {
      // 4.2 -> 5.0 crossfade back to the combat camera
      const k = (t - 4.2) / 0.8;
      cx = 1.4; cy = 2.8; cz = 12.2; lx = 0; ly = 2.6; lz = 0.5; fov = 55;
      if (k >= 1) { this._endIntro(); return; }
    }
    cam.position.set(cx, cy, cz); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(lx, ly, lz);
    this.hud.update(dt);
  }

  // ================================================================ v3 P3-2 kill cam / death cam
  _captureRecorder(dt) {
    if (!this.recorder) return;
    this.recorder.capture(dt, snapshotOf(this));
  }
  playKillcam(kind = 'kill') {
    const dur = kind === 'death' ? 1.1 : (kind === 'riposte' ? 1.4 : 2.6);
    this.killcam = { active: true, t: 0, dur, kind, skipped: false, samples: this.recorder.samples.slice(-90) };
    this.killcamDirector.start(this.recorder, { kind, preset: this._killcamCamOverride });
    this.hud.hideBanner();
    document.body.classList.add('killcam-on', 'letterbox-on');
    return this.killcam;
  }
  setKillcamCamera(v) { this._killcamCamOverride = ['side', 'front', 'low'].includes(v) ? v : null; return this._killcamCamOverride; }
  skipKillcam() {
    if (!this.killcam.active) return false;
    if (this.killcam.t < 0.4) return false;
    this.killcam.t = this.killcam.dur; this.killcam.skipped = true;
    return true;
  }
  _updateKillcam(dt) {
    const k = this.killcam;
    k.t += dt;
    const t01 = clamp(k.t / k.dur, 0, 1);
    // 0.25x slow-motion for the world effects while the camera flies the spline
    this.effects.update(dt * 0.25); this.effects.updateShake(dt * 0.25);
    this.killcamDirector.sample(t01);
    const cam = this.camera;
    cam.position.copy(this.killcamDirector.pos);
    cam.fov = 56; cam.updateProjectionMatrix();
    cam.lookAt(this.killcamDirector.look.x, this.killcamDirector.look.y, this.killcamDirector.look.z);
    // CSS grade hook: grayscale(.2) contrast(1.05) while the cam runs
    document.body.style.setProperty('--killcam', '1');
    this.updatePoses(dt);
    this.hud.update(dt);
    if (k.t >= k.dur) {
      k.active = false;
      document.body.classList.remove('killcam-on');
      if (!this.victory) document.body.classList.remove('letterbox-on');
      document.body.style.removeProperty('--killcam');
      this._camInit = false; this._lowHpK = 0;
      if (this.victory) this._startEpilogue();
      else if (this.defeat) { this.endT = 0.35; }      // v4.4 #14: the RETRY card arrives 0.35 s after the death cam (was 1.2 s)
    }
  }

  // ================================================================ v3 P2-3 epilogue + endings
  _startEpilogue() {
    if (this.epilogueActive) return;
    this.epilogueActive = true; this.epilogueT = 0; this.choiceStarted = false; this.choiceActive = false;
    document.body.classList.add('epilogue', 'letterbox-on');
    this.hud.prompt(null); this.hud.hideBanner();
    this.hud.setOaths(this.arena.pillars);
    const remainIntact = this._oathIntact('REMAIN');
    this.audio.setMusicState(remainIntact ? 'ending_b' : 'ending_a');
  }
  chooseEnding(kind) {
    if (!this.choiceActive && this.endingShown) return this.endingShown;
    this.choiceActive = false; this.choiceStarted = false;
    const which = kind === 'kneel' || kind === 'keep' ? 'ending_b' : 'ending_a';
    this.endingChoice = which;
    this._showEnd(which);
    return which;
  }
  triggerEndingChoice(kind) {
    if (!this.victory) { this._ensureStarted(); this.killBoss(); }
    if (!this.epilogueActive) this._startEpilogue();
    this.choiceActive = true;
    return this.chooseEnding(kind === 'keep' ? 'kneel' : 'sunder');
  }
  _updateOverSequence(dt) {
    if (this.killcam.active) { this._updateKillcam(dt); return; }
    if (this.victory) {
      if (!this.epilogueActive && !this.endShown) { this._startEpilogue(); }
      if (this.epilogueActive && !this.endShown) {
        this.epilogueT += dt;
        // epilogue camera: low angle, 11 m, drifting toward the last pillar when REMAIN stands
        const cam = this.camera, px = this.player.pos.x, pz = this.player.pos.z, bx = this.boss.pos.x, bz = this.boss.pos.z;
        const remain = this.arena.pillars[5];
        const tx = this._oathIntact('REMAIN') ? remain.x * 0.35 : bx, tz = this._oathIntact('REMAIN') ? remain.z * 0.35 : bz;
        cam.position.set(px * 0.3 + Math.sin(this.time * 0.25) * 0.6, 1.2, pz + 7.6);
        cam.fov = 50; cam.updateProjectionMatrix();
        cam.lookAt(tx * 0.5 + bx * 0.5, 2.3, tz * 0.5 + bz * 0.5);
        this.updatePoses(dt); this.effects.update(dt); this.arena.update(dt); this.hud.update(dt);
        if (this.epilogueT >= 3.0 && !this.choiceStarted) {
          if (this._oathIntact('REMAIN')) {
            this.choiceStarted = true; this.choiceActive = true; this.choiceT = 4.0;
            this.hud.prompt(this.touchMode ? 'PARRY — KNEEL · TAKE THE OATH   ·   LIGHT — SUNDER THE LAST OATH' : 'F — KNEEL · TAKE THE OATH   ·   J — SUNDER THE LAST OATH');
          } else this._showEnd('ending_a');
        }
        if (this.choiceActive) {
          this.choiceT -= dt;
          if (this.choiceT <= 0) this.chooseEnding('sunder');
        }
      }
    } else if (this.defeat) {
      if (this.endT > 0 && !this.endShown) { this.endT -= dt; if (this.endT <= 0) this._showEnd('defeat'); }
    }
  }

  // ================================================================ lifecycle
  _ensureStarted() {
    if (this.started) return;
    this.started = true;
    this.introActive = false;
    document.body.classList.remove('intro');
    this.hud.setStart(false);
    this.hud.resetTransient();
    this.boss.cooldown = Math.max(this.boss.cooldown, 2.2);
    if (this.audio) this.audio.init();
    if (this.tutorial.active) this._endTutorial('skipped');
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.audio.init();
    this.hud.setStart(false);
    this.hud.resetTransient();
    const skip = this.profile.seenIntro || /[?&]skipintro=1/.test(location.search);
    this.lastAction = 'started';
    this._camInit = false;
    if (skip) {
      this.introActive = false;
      document.body.classList.remove('intro');
      this.audio.setMusicState('p1');
      this.hud.banner('THE PILLAR WARDEN', 'KEEPER OF THE BROKEN HALL', 'bone', 2.4);
      this.boss.cooldown = 2.6;
      if (!this.profile.seenIntro) { this.profile.seenIntro = true; this.saveProfile(); }
      this._maybeStartTutorial();
    } else {
      this._startIntro();
    }
  }

  reset() {
    this.arena.reset();
    this.arena.setPhase(1);
    this.effects.clear();
    this._trailSlot = -1; this._trailTip.set(999, 999, 999);
    this._resetPlayer();
    this._resetBoss();
    this.playerRig.cape.reset();
    this._hideWarnings();
    this.time = 0; this.hitstop = 0; this.autoParryT = 0; this.bannerCd = 0;
    this.camPunch = 0; this.camZoom = 0; this.slowmoT = 0; this.slowmoScale = 0.35; this.letterboxT = 0; this._lowHpK = 0;
    this.dodgeFovKick = 0; if (this.afterimage) this.afterimage.clear();
    // v3 reset: story state, killcam, intro
    this.lastStandUsed = false; this.lastBark = ''; this._barkDone = {}; this._barkQueue = []; this._barkPrio = 0; this._barkT = 0;
    this.doubleStage = 0; this._psStunDone = false; this._psCollapseDone = false;
    this.parryGlint = { active: false, t: 0, dur: 0.20, kind: '', stateDur: 0, lead: 0, x: 0, y: 0, z: 0, chest: [0, 0, 0] };
    this.parryGlintCount = 0;
    this.epilogueActive = false; this.epilogueT = 0; this.choiceStarted = false; this.choiceActive = false; this.choiceT = 0;
    this.endingShown = ''; this.endingChoice = ''; this.deathCamT = 0;
    this.killcam = { active: false, t: 0, dur: 2.6, kind: '', skipped: false, samples: [] };
    this.recorder.reset();
    document.body.classList.remove('killcam-on', 'epilogue', 'intro', 'letterbox-on', 'ended');
    this.introActive = false;
    if (this.arena) this.arena.pillarsInvulnerable = this.vow === 'unbroken';
    this.occludedPillars = []; this.occludedWalls = 0; this.occlusionByBoss = false; this.playerOccluded = false;
    this.occlusionSilK = 0; this.playerSilhouetteVisible = false;
    if (this.silhouette) this.silhouette.set(false, 0);
    this.comboCount = 0; this.comboT = 0; this.comboLabel = ''; this.chainFlashT = 0;
    this.over = false; this.victory = false; this.defeat = false; this.endShown = false; this.endT = 0;
    this.counters = this._zeroCounters();
    this.lastParryPerfect = false; this.lastNearMiss = null;
    this.lastAction = 'reset';
    this.lockOn = true;
    this.camYaw = 0; this.camPitch = this.touchMode ? 0.32 : 0.19;
    this._camInit = false;
    this.input.x = 0; this.input.y = 0;
    for (const k in this.input.keys) this.input.keys[k] = false;
    this.hud.setEnd(null);
    this.hud.resetTransient();
    // v3.1: a reset always closes any running practice lesson (no stray overlays / pulses)
    if (this.tutorial.active) { this.tutorial.active = false; this.tutorial.step = 0; this.tutorial.parryDone = false; }
    this.tutorial.finished = false; this.tutorial.reason = '';
    document.body.classList.remove('tutorial-on');
    this._updateTutorialDom();
    this._resetPoseState(this.pPose); this._resetPoseState(this.bPose);
    this.camVel.set(0, 0, 0); this.camLookVel.set(0, 0, 0); this.camFovVel = 0; this.camRollK = 0; this.camRollVel = 0;
    if (this.player) { this.player.gait = 0; this.player.bank = 0; this.player.turnRate = 0; this.player.settleT = 0; this.player.prevGait = 0; }
    // v4.2 reset: squash & stretch, reel / kneel, motion blur, cloth audit, sheen, floor-clearance counters
    this.v42 = { squashCount: 0, reelCount: 0, kneelCount: 0, blurPeak: 0 };
    this.motionBlur = { k: 0, target: 0, hold: 0, holdK: 0, peak: 0, count: 0, activeFrames: 0, tag: '', counted: false };
    this.bossReelShape = 0; this.bossKneelK = 0;
    for (const rg of [this.playerRig, this.bossRig]) {
      if (rg.squash) { rg.squash.k = 0; rg.squash.t = rg.squash.dur; rg.squash.y = 1; rg.squash.xz = 1; rg.squash.peak = 0; rg.squash.count = 0; rg.squash.lastAmt = 0; }
      if (rg.baseScale) rg.holder.scale.setScalar(rg.baseScale);
      rg.floorClampRaised = 0; rg.floorClampCount = 0; rg.floorPenRaw = 0; rg.floorMinY = 0;
    }
    if (this.playerRig.cape) this.playerRig.cape.resetStats();
  }

  _resetPlayer() {
    const p = this.player;
    p.pos.set(0, 0, 9.6); p.yaw = Math.PI;
    p.y = 0; p.vy = 0; p.velX = 0; p.velZ = 0;
    p.hp = p.maxHp; p.stamina = p.maxStamina; p.estus = p.estusMax;
    p.state = 'idle'; p.stateT = 0; p.combo = 0;
    p.buffer = null; p.bufferT = 0; p.iframe = false;
    p.rollDir = { x: 0, z: -1 }; p.attackIndex = 0; p.attackKind = 'light'; p.hitTime = 0; p.dur = 0; p.attackHitDone = false;
    p.parryActive = false; p.parryDone = false;
    p.leapDir = { x: 0, z: -1 }; p.leapPillar = null; p.plungeDir = { x: 0, z: -1 }; p.vault = null;
    p.knockDir = { x: 0, z: 1 }; p.knockSpeed = 0;
    p.speedBoost = 0; p.staminaDelay = 0; p.stepT = 0; p.ghostT = 0; p.flashT = 0; p.trailT = 0;
    p.healLeft = 0; p.healApplied = true; p.dead = false;
    p.ember = 0; p.cdE = 0; p.cdQ = 0; p.rollSlashWindow = 0;
    p.attackMult = 1; p.dashDir = { x: 0, z: -1 }; p.dashDist = 0;
    p.chainFrom = null; p.chainT = 0; p.ripStep = null; p.ghostN = 0;
    p.lastParryT = -9; p.lastAttackT = -9; p.parryWindow = 0.20; p.parrySpam = false;
    p.dodgeKind = 'roll'; p.perfectDodgeDone = false; p.perfectDodgeT = 0; p.perfectFlashT = 0;
    p.counterWindow = 0; p.counterStepT = 0; p.oneshotUsed = false; p.driftAssist = false; p.lastAimAssist = false; p.rollCancelAt = 0;
    p.perfectCounterT = 0; p.lastParryPerfect = false; p.mendDone = true; p.mendHeal = 0; p.mendHealed = 0;
  }

  _resetBoss() {
    const b = this.boss;
    b.pos.set(0, 0, -4.6); b.yaw = 0;
    b.hp = b.maxHp; b.phase = 1; b.posture = 0; b.postureTimer = 0;
    b.state = 'idle'; b.stateT = 0; b.stateDur = 0; b.cooldown = 2.4; b.lastAttack = '';
    b.atkDir.set(0, 0, 1); b.atkPoint.set(0, 0, 0);
    b.wave = null; b.burning = false; b.burnTickT = 0; b.burnEmberAcc = 0; b.burnBannerShown = false;
    b.hitFlash = 0; b.walkPhase = 0; b.moveAmt = 0; b.chargeLocked = false;
    b.hitApplied = false; b.whirlTick = 0; b.whirlEnvDone = false; b.whirlEmberAcc = 0;
    b.slamDelayed = false; b.rubbleStumbled = false; b.glintFired = false;
    b.reel = 0; b.reelT = 0; b.reelDur = 0.42; b.kneelT = 0; b.kneelDur = 0; b.kneelAmp = 0; b.reelCount = 0; b.kneelCount = 0;
  }

  _resetActorTransient() {
    const p = this.player, b = this.boss;
    this.hitstop = 0; this.autoParryT = 0;
    p.state = 'idle'; p.stateT = 0; p.y = 0; p.vy = 0; p.velX = 0; p.velZ = 0;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.iframe = false; p.parryActive = false;
    p.speedBoost = 0; p.healLeft = 0; p.vault = null; p.leapPillar = null;
    p.rollSlashWindow = 0; p.attackMult = 1; p.chainFrom = null; p.chainT = 0; p.ripStep = null; p.dashDist = 0;
    if (this._trailSlot === 0) { this.effects.trailStop(0); this._trailSlot = -1; }
    b.state = 'idle'; b.stateT = 0; b.stateDur = 0; b.cooldown = 2.0; b.wave = null;
    b.burning = false; b.chargeLocked = false; b.hitApplied = false; b.atkPoint.set(b.pos.x, 0, b.pos.z);
    this._hideWarnings();
  }

  setTimeScale() { /* reserved */ }

  // ================================================================ input helpers
  _moveVector() {
    const ix = this.input.x, iy = this.input.y;
    if (Math.abs(ix) < 0.01 && Math.abs(iy) < 0.01) return { x: 0, z: 0 };
    const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw), rightZ = -Math.sin(this.camYaw);
    let dx = fwdX * iy + rightX * ix;
    let dz = fwdZ * iy + rightZ * ix;
    const l = Math.hypot(dx, dz);
    if (l > 1) { dx /= l; dz /= l; }
    return { x: dx, z: dz };
  }

  toggleLock() {
    if (!this.started || this.player.dead) return;
    this.lockOn = !this.lockOn;
    this.lastAction = this.lockOn ? 'lock_on' : 'lock_off';
  }

  // ================================================================ context action (leap / vault / roll)
  getContextAction() {
    const p = this.player;
    if (!(p.state === 'idle' || p.state === 'run')) return { type: null };
    const mv = this._moveVector();
    const hasInput = Math.hypot(mv.x, mv.z) > 0.15;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    // 1. intact pillar ahead → pillar leap
    let best = null, bestD = 1e9;
    for (const pillar of this.arena.pillars) {
      if (!pillar.intact) continue;
      const dx = pillar.x - p.pos.x, dz = pillar.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > PILLAR_LEAP_RANGE) continue;
      const nx = dx / d, nz = dz / d;
      const align = hasInput ? (mv.x * nx + mv.z * nz) : (fx * nx + fz * nz);
      if (align > 0.3 && d < bestD) { bestD = d; best = pillar; }
    }
    if (best) return { type: 'leap', pillar: best };
    // 2. low obstacle ahead (broken pillar stub, crate, barrel) → vault
    best = null; bestD = 1e9;
    for (const o of this.arena.lowObstacles()) {
      const dx = o.x - p.pos.x, dz = o.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > o.r + 0.95) continue;
      const nx = dx / d, nz = dz / d;
      const align = hasInput ? (mv.x * nx + mv.z * nz) : (fx * nx + fz * nz);
      if (align > 0.32 && d < bestD) { bestD = d; best = o; }
    }
    if (best) return { type: 'vault', obs: best };
    return { type: 'roll' };
  }

  // ================================================================ player actions
  _stamina(cost) {
    const p = this.player;
    // v3 stamina rule: a cost is only allowed when at least half of it is in the tank
    if (p.stamina < cost * 0.5) { this.audio.noStamina(); return false; }
    p.stamina = Math.max(0, p.stamina - cost);
    p.staminaDelay = 0.55;
    return true;
  }

  /** v3: stagger 1.5x, pillar-stun 1.25x (staggered checks were previously staggered-only). */
  _bossDamageMult() {
    const s = this.boss.state;
    return s === 'stagger' ? 1.5 : (s === 'stunned' ? 1.25 : 1);
  }

  /** v4 drift forgiveness: with lock-on released, a slightly off-line attack/dodge direction is bent back
   *  toward the Warden (max ±0.62 rad, 70 % of the error corrected — never a full snap). Returns the corrected
   *  unit direction and records whether the assist fired. */
  _aimAssist(dx, dz, maxAngle = 0.62, correction = 0.7) {
    const p = this.player, b = this.boss;
    p.driftAssist = false;
    if (this.lockOn || b.state === 'dead') return { x: dx, z: dz };
    const bx = b.pos.x - p.pos.x, bz = b.pos.z - p.pos.z;
    const bd = Math.hypot(bx, bz);
    if (bd > 15) return { x: dx, z: dz };
    const dl = Math.hypot(dx, dz);
    const ang = Math.atan2(dx, dz), target = Math.atan2(bx, bz);
    const err = angleDelta(target, ang);
    if (Math.abs(err) > maxAngle || (dl > 0.01 && err === 0)) return { x: dx, z: dz };
    const fixed = ang + err * correction;
    p.driftAssist = true; p.lastAimAssist = true;
    this.counters.driftAssistCount++;
    return { x: Math.sin(fixed), z: Math.cos(fixed) };
  }

  _faceBossOrMove() {
    const p = this.player, b = this.boss;
    if (this.lockOn && b.state !== 'dead') {
      p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    } else {
      const mv = this._moveVector();
      if (Math.hypot(mv.x, mv.z) > 0.1) {
        const d = this._aimAssist(mv.x, mv.z);
        p.yaw = Math.atan2(d.x, d.z);
      }
    }
  }

  startLight(idx, forced = false) {
    const p = this.player;
    if (!forced && p.stamina < LIGHT_COST * 0.5) { this.audio.noStamina(); return false; }
    if (!forced) this._stamina(LIGHT_COST);
    p.lastParryT = -9; p.lastAttackT = this.time;
    this._faceBossOrMove();
    p.state = 'attack'; p.stateT = 0; p.attackIndex = idx; p.attackKind = 'light'; p.attackMult = 1;
    p.dur = LIGHT_DUR[idx - 1]; p.hitTime = LIGHT_HIT_T[idx - 1]; p.attackHitDone = false;
    p.combo = idx; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0;
    this.counters.lightCount++;
    this.lastAction = 'attack_light';
    this.audio.swing(idx === 3);
    return true;
  }

  startHeavy(forced = false) {
    const p = this.player;
    if (!forced && p.stamina < HEAVY_COST * 0.5) { this.audio.noStamina(); return false; }
    if (!forced) this._stamina(HEAVY_COST);
    p.lastParryT = -9; p.lastAttackT = this.time;
    this._faceBossOrMove();
    // Q → K chain bonus
    const chained = this._consumeChain('lance');
    p.attackMult = chained ? this._applyChain() : 1;
    p.state = 'heavy'; p.stateT = 0; p.attackKind = 'heavy';
    p.dur = 0.62; p.hitTime = 0.32; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0;
    this.counters.heavyCount++;
    this.lastAction = chained ? 'chain_heavy' : 'attack_heavy';
    this.audio.swing(true);
    return true;
  }

  // ================================================================ v2 combo arts (EMBER gauge, chains)
  _addEmber(v, silent = false) {
    const p = this.player;
    const before = p.ember;
    p.ember = clamp(p.ember + v, 0, EMBER_MAX);
    if (!silent && before < CINDER_COST && p.ember >= CINDER_COST && this.audio) this.audio.emberReady();
  }

  _registerCombo(label, hits = 1) {
    if (hits > 0) this.comboCount += hits;
    this.comboT = 2.4;
    this.comboLabel = label;
  }

  _openChain(from) { const p = this.player; p.chainFrom = from; p.chainT = CHAIN_WINDOW; }
  _consumeChain(expected) {
    const p = this.player;
    if (p.chainFrom === expected && p.chainT > 0) { p.chainFrom = null; p.chainT = 0; return true; }
    return false;
  }
  /** Arms the CHAIN ×1.35 bonus display/counter and returns the multiplier. */
  _applyChain() {
    this.counters.chainCount++;
    this.chainFlashT = 1.8;
    this.audio.chain();
    return CHAIN_MULT;
  }

  _canRiposteNow() {
    const p = this.player, b = this.boss;
    return b.state !== 'dead' && (b.state === 'stagger' || b.state === 'stunned')
      && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 4.6;
  }

  startThrust() {
    const p = this.player;
    if (p.stamina < 8) { this.audio.noStamina(); return false; }
    this._stamina(16);
    p.lastParryT = -9; p.lastAttackT = this.time;
    this._faceBossOrMove();
    p.state = 'thrust'; p.stateT = 0; p.attackKind = 'thrust'; p.attackMult = 1;
    p.dur = 0.52; p.hitTime = 0.05; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0;
    p.dashDir = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) }; p.dashDist = 0; p.ghostT = 0;
    p.chainFrom = null; p.chainT = 0;
    this.counters.thrustCount++;
    this.lastAction = 'ember_thrust';
    this.audio.thrust();
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    this.effects.slashArc({ x: p.pos.x, y: 1.2, z: p.pos.z, yaw: p.yaw, radius: 2.3, color: 0xff8a3a, dur: 0.24, sweep: 1.4, w: 0.38, grow: 0.6, opacity: 0.9 });
    this.effects.glow(new THREE.Vector3(p.pos.x + fx * 0.8, 1.2, p.pos.z + fz * 0.8), { size: 2.2, life: 0.18, color: 0xff9a4a, o0: 0.7 });
    return true;
  }

  startSunder() {
    const p = this.player;
    if (p.stamina < 11) { this.audio.noStamina(); return false; }
    this._stamina(22);
    p.lastParryT = -9; p.lastAttackT = this.time;
    this._faceBossOrMove();
    p.state = 'sunder'; p.stateT = 0; p.attackKind = 'sunder'; p.attackMult = 1;
    p.dur = 0.84; p.hitTime = 0.3; p.attackHitDone = false; p.y = 0.02; p.vy = 0;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0;
    p.chainFrom = null; p.chainT = 0;
    this.counters.sunderCount++;
    this.lastAction = 'sunder_slam';
    this.audio.swing(true);
    this.audio.telegraph();
    this.effects.glow(new THREE.Vector3(p.pos.x, 2.2, p.pos.z), { size: 3.2, life: 0.25, color: 0xffd27a, o0: 0.7 });
    this.effects.bolt(p.pos.x + Math.sin(p.yaw) * 1.2, p.pos.z + Math.cos(p.yaw) * 1.2, { color: 0xffe2a0, height: 10, w: 1.2, dur: 0.26, opacity: 0.8 });
    return true;
  }

  startRollSlash() {
    const p = this.player;
    if (p.stamina < 4) { this.audio.noStamina(); return false; }
    this._stamina(8);
    p.lastParryT = -9; p.lastAttackT = this.time;
    let dx, dz;
    if (this.lockOn && this.boss.state !== 'dead') { dx = this.boss.pos.x - p.pos.x; dz = this.boss.pos.z - p.pos.z; }
    else {
      const mv = this._moveVector();
      if (Math.hypot(mv.x, mv.z) > 0.1) { dx = mv.x; dz = mv.z; }
      else { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); }
    }
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    p.yaw = Math.atan2(dx, dz);
    p.dashDir = { x: dx, z: dz };
    p.state = 'roll_slash'; p.stateT = 0; p.attackKind = 'roll_slash'; p.attackMult = 1;
    p.dur = 0.46; p.hitTime = 0.12; p.attackHitDone = false; p.y = 0; p.vy = 0;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0; p.ghostT = 0;
    p.chainFrom = null; p.chainT = 0;
    this.counters.rollSlashCount++;
    this.lastAction = 'roll_slash';
    this.audio.swing(false);
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.2, p.pos.z), { count: 4, spread: 0.3, up: 0.4, size: 0.8, life: 0.4, alpha: 0.3, dir: { x: dx, z: dz }, speed: 1.6 });
    return true;
  }

  startRiposte() {
    const p = this.player, b = this.boss;
    this._faceBossOrMove();
    const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, l = Math.hypot(dx, dz) || 1;
    const tx = b.pos.x + (dx / l) * (BOSS_R + 1.05), tz = b.pos.z + (dz / l) * (BOSS_R + 1.05);
    p.state = 'riposte'; p.stateT = 0; p.attackKind = 'riposte'; p.attackMult = 1;
    p.dur = 0.98; p.hitTime = 0.32; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0; p.y = 0; p.vy = 0;
    p.ripStep = { sx: p.pos.x, sz: p.pos.z, tx, tz };
    p.chainFrom = null; p.chainT = 0;
    this.counters.riposteCount++;
    this.lastAction = 'riposte_start';
    this.addCamFx(0.5, 0.65);
    this.audio.telegraph();
    this.effects.glow(new THREE.Vector3(p.pos.x, 1.4, p.pos.z), { size: 2.4, life: 0.22, color: 0xffe6b0, o0: 0.7 });
    return true;
  }

  /** E — Cinder Arc: fan of fire that also ignites nearby braziers. Costs EMBER 40. */
  tryCinder() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (!(p.state === 'idle' || p.state === 'run')) {
      if (['attack', 'heavy', 'thrust', 'sunder', 'roll_slash', 'recover'].includes(p.state)) { p.buffer = { type: 'cinder' }; p.bufferT = INPUT_BUFFER; return true; }
      return false;
    }
    if (p.cdE > 0 || p.ember < CINDER_COST) { this.audio.noStamina(); this.lastAction = p.ember < CINDER_COST ? 'cinder_no_ember' : 'cinder_cd'; return false; }
    p.lastParryT = -9; p.lastAttackT = this.time;
    p.ember -= CINDER_COST; p.cdE = CINDER_CD;
    this._faceBossOrMove();
    p.state = 'cinder'; p.stateT = 0; p.attackKind = 'cinder'; p.attackMult = 1;
    p.dur = 0.64; p.hitTime = 0.2; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0;
    this._openChain('cinder');
    this.counters.cinderCount++;
    this.lastAction = 'cinder_arc';
    this.audio.cinder();
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    this.effects.glow(new THREE.Vector3(p.pos.x + fx * 1.0, 1.25, p.pos.z + fz * 1.0), { size: 3.4, life: 0.26, color: 0xff8a3a, o0: 0.85 });
    this.effects.embers(new THREE.Vector3(p.pos.x + fx * 0.6, 1.1, p.pos.z + fz * 0.6), { count: 12, spread: 0.5, up: 2.2, size: 0.2, life: 0.7 });
    return true;
  }

  /** Q — Lance Dash: quick invulnerable piercing lunge with afterimages. Costs EMBER 35. */
  tryLance() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (!(p.state === 'idle' || p.state === 'run')) {
      if (['attack', 'heavy', 'thrust', 'sunder', 'roll_slash', 'recover'].includes(p.state)) { p.buffer = { type: 'lance' }; p.bufferT = INPUT_BUFFER; return true; }
      return false;
    }
    if (p.cdQ > 0 || p.ember < LANCE_COST) { this.audio.noStamina(); this.lastAction = p.ember < LANCE_COST ? 'lance_no_ember' : 'lance_cd'; return false; }
    p.lastParryT = -9; p.lastAttackT = this.time;
    p.ember -= LANCE_COST; p.cdQ = LANCE_CD;
    this._faceBossOrMove();
    const chained = this._consumeChain('cinder');          // E → Q chain bonus
    p.attackMult = chained ? this._applyChain() : 1;
    p.dashDir = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) }; p.dashDist = 0; p.ghostT = 0; p.ghostN = 0;
    p.state = 'lance'; p.stateT = 0; p.attackKind = 'lance';
    p.dur = 0.44; p.hitTime = 0.04; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0; p.y = 0; p.vy = 0;
    this._openChain('lance');                               // Q always arms Q → K
    this.counters.lanceCount++;
    this.lastAction = chained ? 'chain_lance' : 'lance_dash';
    this.audio.lance();
    this.effects.slashArc({ x: p.pos.x, y: 1.25, z: p.pos.z, yaw: p.yaw, radius: 2.6, color: chained ? 0xffc45a : 0xffa04a, dur: 0.24, sweep: 1.4, w: 0.4, grow: 0.6, opacity: 1 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 1.25, p.pos.z), { size: 2.6, life: 0.18, color: 0xffc070, o0: 0.8 });
    return true;
  }

  startParry() {
    const p = this.player;
    if (p.stamina < PARRY_COST * 0.5) { this.audio.noStamina(); return false; }
    this._stamina(PARRY_COST);
    this._faceBossOrMove();
    // v3 parry spam penalty: a second parry within 0.45 s, with no attack in between, shrinks the window to 100 ms
    const now = this.time;
    if (now - p.lastParryT < 0.45 && p.lastAttackT < p.lastParryT) { p.parrySpam = true; p.parryWindow = 0.13; }
    else { p.parrySpam = false; p.parryWindow = 0.20; }
    p.lastParryT = now;
    this.playerParryWindow = p.parryWindow;
    p.state = 'parry'; p.stateT = 0; p.dur = 0.38; p.parryActive = false; p.parryDone = false;
    p.buffer = null; p.bufferT = 0;
    this.counters.parryAttempts++;
    this.lastAction = 'parry_attempt';
    return true;
  }

  startRoll(dir) {
    const p = this.player;
    if (!this._stamina(ROLL_COST)) return false;
    const l = Math.hypot(dir.x, dir.z) || 1;
    p.rollDir = { x: dir.x / l, z: dir.z / l };
    p.dodgeDir = { x: dir.x / l, z: dir.z / l };
    p.dodgeKind = 'roll';
    p.state = 'roll'; p.stateT = 0; p.dur = 0.42; p.y = 0; p.vy = 0;
    p.buffer = null; p.bufferT = 0; p.ghostT = 0; p.perfectDodgeDone = false;
    p.yaw = Math.atan2(p.rollDir.x, p.rollDir.z);
    this.counters.rollCount++;
    this.lastAction = 'roll';
    this.audio.roll();
    this.dodgeFovKick = Math.max(this.dodgeFovKick, 2.6);      // +2.6° lens snap that eases back
    this._spawnAfterimage(0xb9a480, 0.26, 0.15);
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.15, p.pos.z), { count: 5, spread: 0.3, up: 0.55, size: 0.85, life: 0.5, alpha: 0.28, dir: p.rollDir, speed: 1.4 });
    return true;
  }

  /** v4 SNAP QUICKSTEP (Bloodborne / Wukong dodge): low sliding dash, instant accel → long ease-out, strong lean.
   *  Costs 16 stamina · 0.34 s · i-frames 0.03–0.24 s · leaves 3–4 amber afterimages + a dust puff trail. */
  startQuickstep(dir) {
    const p = this.player;
    if (!this._stamina(QUICKSTEP_COST)) return false;
    const l = Math.hypot(dir.x, dir.z) || 1;
    const dx = dir.x / l, dz = dir.z / l;
    p.quickDir = { x: dx, z: dz }; p.dodgeDir = { x: dx, z: dz };
    p.dodgeKind = 'quickstep'; p.rollDir = { x: dx, z: dz };
    p.state = 'quickstep'; p.stateT = 0; p.dur = QUICKSTEP_DUR; p.y = 0; p.vy = 0;
    p.buffer = null; p.bufferT = 0; p.ghostT = 0; p.ghostN = 0; p.dashDist = 0; p.perfectDodgeDone = false;
    p.yaw = Math.atan2(dx, dz);
    this.counters.dodgeCount++; this.counters.quickstepCount++;
    this.lastAction = 'quickstep';
    this.audio.quickstep();
    this.dodgeFovKick = Math.max(this.dodgeFovKick, 3.4);
    this._spawnAfterimage(0xd08a40, 0.26, 0.18);
    this._kickSquash(this.playerRig, -0.04, 0.12);
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.12, p.pos.z), { count: 5, spread: 0.25, up: 0.35, size: 0.7, life: 0.45, alpha: 0.3, dir: p.quickDir, speed: 2.0 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 0.9, p.pos.z), { size: 1.5, life: 0.16, color: 0xffc070, o0: 0.35 });
    return true;
  }

  /** Spawns one translucent amber/ash afterimage of the mounted GLB knight at its current pose. */
  _spawnAfterimage(color = 0xc98a3a, life = 0.26, opacity = 0.16) {
    const rig = this.playerRig;
    if (!this.afterimage || !rig || !rig.modelMesh) return null;
    rig.root.updateMatrixWorld(true);
    const g = this.afterimage.spawn(rig.modelMesh.geometry, rig.modelMesh.matrixWorld, { color, life, opacity });
    if (g) { this.afterimageSpawned++; this.counters.afterimageCount++; this.lastAfterimageAt = this.time; }
    return g;
  }

  /** v4 PERFECT DODGE — the Warden's blow passed through i-frames: 0.22 s slow-mo (0.35×), gold flash,
   *  doubled afterimages, choir duck + breath/wind snap, and a 1.2 s COUNTER-STEP window. */
  triggerPerfectDodge() {
    const p = this.player, b = this.boss;
    p.perfectDodgeDone = true;
    p.perfectDodgeT = 0.22; p.perfectFlashT = 0.34;
    p.counterWindow = COUNTER_WINDOW;
    // v4.2: perfect dodge = the one full-strength motion blur beat (short 0.24 s hold, then decays)
    this.motionBlur.hold = 0.24; this.motionBlur.holdK = 1.0;
    this._kickSquash(this.playerRig, -0.05);
    this._kickSquash(this.bossRig, 0.04);
    this.counters.perfectDodgeCount++;
    this.lastAction = 'perfect_dodge';
    this.slowmoT = Math.max(this.slowmoT, 0.22); this.slowmoScale = 0.35;
    this.addCamFx(0.35, 0.28);
    this.audio.perfectDodge();
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    this.effects.glow(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { size: 3.6, life: 0.24, color: 0xffd27a, o0: 0.85 });
    this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.4, r1: 2.8, dur: 0.32, color: 0xffd27a, opacity: 0.85 });
    this.effects.sparks(new THREE.Vector3(p.pos.x, 1.1, p.pos.z), { count: 16, color: 0xffe2a0, speed: 5, life: 0.4, size: 0.18, up: 1.6, gravity: 4 });
    // doubled afterimages: three bright gold echoes fanned behind the dodge direction
    const dd = p.dodgeDir || { x: fx, z: fz };
    for (let i = 0; i < 2; i++) {
      this._spawnAfterimage(i === 0 ? 0xe0a860 : 0xc07a38, 0.34 + i * 0.06, 0.24);
    }
    if (b && b.state !== 'dead') this.effects.glow(new THREE.Vector3(b.pos.x, 2.4, b.pos.z), { size: 2.6, life: 0.2, color: 0xffc070, o0: 0.5 });
    this.announce('PERFECT DODGE', 'COUNTER-STEP OPEN · J', 'gold', 1.15, true, true);
  }

  /** v4 COUNTER-STEP SLASH — the retaliation unlocked by a perfect dodge: a lunging golden cut at the Warden. */
  startCounterStep() {
    const p = this.player, b = this.boss;
    if (p.counterWindow <= 0 || p.dead) return false;
    if (p.stamina < 6) { this.audio.noStamina(); return false; }
    this._stamina(14);
    p.counterWindow = 0;
    p.lastParryT = -9; p.lastAttackT = this.time;
    // lock onto the Warden's flank
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    p.yaw = Math.atan2(dx / d, dz / d);
    const reach = Math.max(0, d - (BOSS_R + 1.15));
    p.ripStep = { sx: p.pos.x, sz: p.pos.z, tx: p.pos.x + (dx / d) * reach, tz: p.pos.z + (dz / d) * reach };
    p.state = 'counter_step'; p.stateT = 0; p.attackKind = 'counter_step'; p.attackMult = 1;
    p.dur = 0.52; p.hitTime = 0.12; p.attackHitDone = false;
    p.combo = 0; p.buffer = null; p.bufferT = 0; p.rollSlashWindow = 0; p.chainFrom = null; p.chainT = 0;
    this.counters.counterStepCount++;
    this.lastAction = 'counter_step_start';
    this.audio.counterStep();
    p.dashDir = { x: dx / d, z: dz / d }; p.ghostT = 0;
    this.effects.slashArc({ x: p.pos.x, y: 1.15, z: p.pos.z, yaw: p.yaw, radius: 3.4, color: 0xffe0a0, dur: 0.24, tilt: 0.1, sweep: 1.2, w: 0.9, grow: 0.34, opacity: 0.95 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { size: 2.2, life: 0.18, color: 0xffe2ac, o0: 0.7 });
    return true;
  }

  startLeap(pillar) {
    const p = this.player;
    if (!this._stamina(PILLAR_LEAP_COST)) return false;
    let dx = p.pos.x - pillar.x, dz = p.pos.z - pillar.z;
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    p.leapDir = { x: dx, z: dz }; p.leapPillar = pillar;
    p.state = 'leap'; p.stateT = 0; p.y = Math.max(p.y, 0.02); p.vy = 9.6;
    p.yaw = Math.atan2(dx, dz);
    p.buffer = null; p.bufferT = 0;
    this.counters.leapCount++;
    this.lastAction = 'pillar_leap';
    this.audio.leap();
    // kick-off dust & gold sparks where the boot meets the stone
    const cx = pillar.x + dx * 0.66, cz = pillar.z + dz * 0.66;
    this.effects.dust(new THREE.Vector3(cx, 0.8, cz), { count: 5, spread: 0.3, up: 0.6, size: 0.9, life: 0.5, alpha: 0.35, dir: { x: dx, z: dz }, speed: 1.8 });
    this.effects.sparks(new THREE.Vector3(cx, 1.2, cz), { count: 10, color: 0xffc062, speed: 5, life: 0.35, size: 0.16, gravity: 10, coneDir: { x: dx, z: dz }, coneSpread: 0.9, up: 1.5 });
    this.effects.shockwave({ x: pillar.x, z: pillar.z, r0: 0.5, r1: 1.9, dur: 0.3, color: 0xffcf80, opacity: 0.6 });
    return true;
  }

  startVault(obs) {
    const p = this.player;
    if (!this._stamina(VAULT_COST)) return false;
    let dx = obs.x - p.pos.x, dz = obs.z - p.pos.z;
    const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    const tx = obs.x + dx * (obs.r + 0.95), tz = obs.z + dz * (obs.r + 0.95);
    p.vault = { sx: p.pos.x, sz: p.pos.z, tx, tz, dur: 0.5, peak: obs.h + 0.62, dir: { x: dx, z: dz } };
    p.state = 'vault'; p.stateT = 0; p.y = 0; p.vy = 0;
    p.yaw = Math.atan2(dx, dz);
    p.buffer = null; p.bufferT = 0;
    this.counters.vaultCount++;
    this.lastAction = 'vault';
    this.audio.vault();
    return true;
  }

  tryEstus() {
    const p = this.player;
    if (!(p.state === 'idle' || p.state === 'run')) return false;
    if (p.estus <= 0) { this.audio.noStamina(); return false; }
    if (p.hp >= p.maxHp) return false;
    p.state = 'estus'; p.stateT = 0; p.dur = 0.55;
    p.estus--; p.healLeft = 45; p.healApplied = false;
    p.buffer = null; p.bufferT = 0;
    this.counters.estusUsed++;
    this.lastAction = 'estus';
    this.audio.estus();
    this.effects.sparks(new THREE.Vector3(p.pos.x, 1.3, p.pos.z), { count: 14, color: 0xf0cf7a, speed: 2.2, life: 0.7, size: 0.16, gravity: -1.5, up: 2.2 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 1.4, p.pos.z), { size: 2.6, life: 0.5, color: 0xffd98a, o0: 0.7 });
    return true;
  }

  /** v4.4 #8 MEND — the same EMBER gauge that feeds Cinder 40 / Lance 35 can instead be burned (60) to heal 30.
   *  Attack hits are the only source of EMBER, so healing always costs the counter-attack you were saving for. */
  tryMend() {
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (!(p.state === 'idle' || p.state === 'run')) return false;
    if (p.hp >= p.maxHp) { this.lastAction = 'mend_full'; return false; }
    if (p.ember < MEND_COST) { this.audio.noStamina(); this.lastAction = 'mend_no_ember'; return false; }
    p.lastParryT = -9;
    p.ember -= MEND_COST; p.mendDone = false; p.mendHeal = MEND_HEAL;
    p.state = 'mend'; p.stateT = 0; p.dur = MEND_DUR; p.buffer = null; p.bufferT = 0;
    p.rollSlashWindow = 0; p.combo = 0;
    this.counters.mendCount++;
    this.lastAction = 'mend';
    this.audio.mend();
    this.effects.embers(new THREE.Vector3(p.pos.x, 1.0, p.pos.z), { count: 8, spread: 0.4, up: 1.4, size: 0.16, life: 0.6, color: 0xffc060 });
    return true;
  }

  tryLight() {
    if (this.killcam.active) { this.skipKillcam(); return false; }
    if (this.choiceActive) { this.chooseEnding('sunder'); return true; }
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (p.state === 'leap') return this.doPlunge();
    if (p.state === 'vault') { if (p.stateT >= 0.1) return this.doVaultCleave(); return false; }
    if (p.state === 'plunge' || p.state === 'hurt' || p.state === 'knock' || p.state === 'estus' || p.state === 'mend'
      || p.state === 'sunder' || p.state === 'riposte' || p.state === 'thrust' || p.state === 'lance' || p.state === 'cinder') return false;
    // ★ RIPOSTE — J while the warden is posture-broken / stunned and in reach
    if (this._canRiposteNow() && (p.state === 'idle' || p.state === 'run' || p.state === 'parry_success' || p.state === 'roll_slash')) return this.startRiposte();
    // ★ v4 COUNTER-STEP — J inside the 1.2 s window opened by a perfect dodge
    if (p.counterWindow > 0 && (p.state === 'idle' || p.state === 'run' || p.state === 'quickstep' || p.state === 'roll' || p.state === 'parry_success')) {
      if (p.state !== 'roll' || p.stateT >= 0.08) return this.startCounterStep();
    }
    // roll / quickstep → J: Roll Slash (can cut the dodge short once it is already moving)
    if (p.state === 'roll' || p.state === 'quickstep') {
      if (p.stateT >= 0.1) return this.startRollSlash();
      p.buffer = { type: 'light' }; p.bufferT = INPUT_BUFFER;
      return true;
    }
    if (p.state === 'roll_slash') { p.buffer = { type: 'light' }; p.bufferT = INPUT_BUFFER; return true; }
    p.buffer = { type: 'light' }; p.bufferT = INPUT_BUFFER;
    if (p.state === 'attack') {
      const canChain = p.attackIndex < 3 && p.stateT >= p.hitTime + 0.04 && p.stateT < p.dur - 0.03;
      if (canChain) { return this.startLight(p.attackIndex + 1); }
      if (p.attackIndex === 3 && p.stateT >= p.hitTime + 0.16) { return this.startLight(1); }
      return true;
    }
    if (p.state === 'heavy') { if (p.stateT >= p.hitTime + 0.08 && p.stateT < p.dur - 0.03) return this.startLight(1); return true; }
    if (p.state === 'idle' || p.state === 'run') {
      if (p.rollSlashWindow > 0) return this.startRollSlash();
      return this.startLight(1);
    }
    return true; // buffered through parry etc.
  }

  tryHeavy() {
    if (this.killcam.active) { this.skipKillcam(); return false; }
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    // combo-derived heavy finishers: J → K = Ember Thrust, J → J → J → K = Sunder Slam
    if (p.state === 'attack') {
      if (p.stateT >= p.hitTime + 0.04 && p.stateT < p.dur - 0.02) {
        if (p.attackIndex >= 3) return this.startSunder();
        return this.startThrust();
      }
      p.buffer = { type: 'heavy' }; p.bufferT = INPUT_BUFFER;
      return true;
    }
    if (p.state === 'roll_slash') {
      if (p.stateT >= p.hitTime + 0.04) return this.startThrust();
      p.buffer = { type: 'heavy' }; p.bufferT = INPUT_BUFFER;
      return true;
    }
    if (p.state !== 'idle' && p.state !== 'run') {
      if (p.state !== 'roll' && p.state !== 'parry') return false;
      p.buffer = { type: 'heavy' }; p.bufferT = INPUT_BUFFER;
      return true;
    }
    return this.startHeavy();
  }

  tryParry() {
    if (this.killcam.active) { this.skipKillcam(); return false; }
    if (this.choiceActive) { this.chooseEnding('kneel'); return true; }
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    // v3: attack -> parry guard cancel after hitTime + 0.04 (extra stamina 8)
    if (p.state === 'attack' && p.stateT >= p.hitTime + 0.04) {
      if (!this._stamina(CANCEL_STAMINA)) return false;
      p.state = 'idle'; p.stateT = 0; p.attackHitDone = true;
      return this.startParry();
    }
    if (p.state !== 'idle' && p.state !== 'run') {
      if (p.state === 'roll' || p.state === 'attack') { p.buffer = { type: 'parry' }; p.bufferT = INPUT_BUFFER; return true; }
      return false;
    }
    return this.startParry();
  }

  tryContext() {
    if (this.killcam.active) { this.skipKillcam(); return false; }
    if (!this.started || this.over) return false;
    const p = this.player;
    if (p.dead || p.state === 'dead') return false;
    if (p.state === 'leap') return this.doPlunge();
    // v3/v4: attack → dodge/parry cancel after hitTime + 0.04, and always through the back half of recovery
    const cancelable = ['attack', 'heavy', 'thrust', 'sunder', 'roll_slash', 'cinder', 'lance', 'recover', 'counter_step'];
    if (cancelable.includes(p.state) && p.hitTime > 0) {
      // v3 rule: a light swing can be cancelled 40 ms after the hit lands; every other art opens on the
      // back half of its recovery (hitTime + 50 % of the remaining animation) — the dodge always wins over recovery.
      const backHalf = p.hitTime + Math.max(0.01, (p.dur - p.hitTime) * 0.5);
      const open = p.state === 'attack' ? p.stateT >= p.hitTime + 0.04 : p.stateT >= backHalf;
      if (open) {
        if (!this._stamina(CANCEL_STAMINA)) return false;
        this.counters.cancelRollCount++;
        p.state = 'idle'; p.stateT = 0; p.attackHitDone = true;
        return this._doContext();
      }
      p.buffer = { type: 'context' }; p.bufferT = INPUT_BUFFER;
      return true;
    }
    if (p.state !== 'idle' && p.state !== 'run') {
      if ((p.state === 'roll' || p.state === 'quickstep') && p.stateT > p.dur * 0.68) { p.buffer = { type: 'context' }; p.bufferT = INPUT_BUFFER; }
      return false;
    }
    return this._doContext();
  }

  _doContext() {
    const p = this.player, b = this.boss;
    const ctx = this.getContextAction();
    if (ctx.type === 'leap') return this.startLeap(ctx.pillar);
    if (ctx.type === 'vault') return this.startVault(ctx.obs);
    const mv = this._moveVector();
    const hasInput = Math.hypot(mv.x, mv.z) >= 0.1;
    let dir = hasInput ? { x: mv.x, z: mv.z } : { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    if (!hasInput && this.lockOn && b.state !== 'dead') {
      // locked on with no stick: backstep away from the Warden (Bloodborne-style quick backstep)
      const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, l = Math.hypot(dx, dz) || 1;
      dir = { x: dx / l, z: dz / l };
    } else if (hasInput && !this.lockOn) {
      dir = this._aimAssist(dir.x, dir.z, 0.62, 0.6);       // drift forgiveness on the dodge vector too
    }
    // v4 dodge choice: lock-on ON = snap quickstep · lock-on OFF or a huge escape away from the boss = tactical roll
    let awayK = 0;
    if (this.lockOn && b.state !== 'dead') {
      const bx = b.pos.x - p.pos.x, bz = b.pos.z - p.pos.z, bl = Math.hypot(bx, bz) || 1;
      const dl = Math.hypot(dir.x, dir.z) || 1;
      awayK = (dir.x / dl) * (bx / bl) + (dir.z / dl) * (bz / bl);   // -1 = straight away from the Warden
    }
    // locked-on backstep (no stick) and any locked-on sideways/forward dodge = quickstep;
    // releasing lock-on, or holding a direction sharply away from the Warden, keeps the heavy tactical roll
    const quick = this.lockOn && b.state !== 'dead' && (!hasInput || awayK > -0.35);
    if (quick) return this.startQuickstep(dir);
    return this.startRoll(dir);
  }

  _tryConsumeBuffer() {
    const p = this.player;
    const buf = p.buffer;
    if (!buf) return;
    if (!(p.state === 'idle' || p.state === 'run')) return;
    p.buffer = null; p.bufferT = 0;
    if (buf.type === 'light') {
      if (this._canRiposteNow()) this.startRiposte();
      else if (p.rollSlashWindow > 0) this.startRollSlash();
      else this.startLight(1);
    }
    else if (buf.type === 'heavy') this.startHeavy();
    else if (buf.type === 'parry') this.startParry();
    else if (buf.type === 'context') this._doContext();
    else if (buf.type === 'cinder') this.tryCinder();
    else if (buf.type === 'lance') this.tryLance();
  }

  doPlunge() {
    const p = this.player, b = this.boss;
    if (p.state !== 'leap' || p.y < 0.2 || p.dead) return false;
    p.state = 'plunge'; p.stateT = 0; p.vy = -13.5; p.trailT = 0;
    let dx, dz;
    if (this.lockOn && b.state !== 'dead') { dx = b.pos.x - p.pos.x; dz = b.pos.z - p.pos.z; }
    else { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); }
    const l = Math.hypot(dx, dz) || 1;
    p.plungeDir = { x: dx / l, z: dz / l };
    p.yaw = Math.atan2(dx / l, dz / l);
    this.lastAction = 'plunge';
    this.audio.swing(true);
    return true;
  }

  /** Vault (or Pillar Leap) → J: Plunge Cleave — down it comes with a golden fissure ring. */
  doVaultCleave() {
    const p = this.player, b = this.boss;
    if (p.state !== 'vault' || p.dead) return false;
    p.state = 'plunge'; p.stateT = 0; p.vy = -13.5; p.trailT = 0;
    p.y = Math.max(0.35, Math.min(p.y, 1.5));
    let dx, dz;
    if (this.lockOn && b.state !== 'dead') { dx = b.pos.x - p.pos.x; dz = b.pos.z - p.pos.z; }
    else { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); }
    const l = Math.hypot(dx, dz) || 1;
    p.plungeDir = { x: dx / l, z: dz / l };
    p.yaw = Math.atan2(dx / l, dz / l);
    p.vault = null;
    this.counters.vaultCleaveCount++;
    this.lastAction = 'vault_cleave';
    this.audio.swing(true);
    this.effects.slashArc({ x: p.pos.x, y: p.y + 0.6, z: p.pos.z, yaw: p.yaw, radius: 2.4, color: 0xffe0a0, dur: 0.24, tilt: 0.3, sweep: 1.1, w: 0.9, grow: 0.3, opacity: 0.95 });
    return true;
  }

  _landPlunge() {
    const p = this.player, b = this.boss;
    const wasCleave = this.lastAction === 'vault_cleave' || this.lastAction === 'plunge';
    p.y = 0; p.vy = 0;
    p.state = 'recover'; p.stateT = 0; p.dur = 0.32; p.combo = 0;
    this.counters.plungeCount++;
    // ---- AoE vs boss
    const bd = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    let hitBoss = false;
    if (b.state !== 'dead' && bd < 4.6) {
      hitBoss = true;
      let dmg = 60; // 2.5x the 3rd-hit light attack (24)
      dmg *= this._bossDamageMult();
      this.damageBoss(Math.round(dmg), 40, 'plunge');
      this.effects.sparks(new THREE.Vector3(b.pos.x - (b.pos.x - p.pos.x) * 0.4, 2.0, b.pos.z - (b.pos.z - p.pos.z) * 0.4), { count: 26, color: 0xffd27a, speed: 10, life: 0.55, size: 0.26, up: 3.2 });
    }
    // ---- AoE vs environment
    const arena = this.arena;
    for (const pl of arena.pillars) {
      if (pl.intact && Math.hypot(pl.x - p.pos.x, pl.z - p.pos.z) < 2.9) {
        const dx = pl.x - p.pos.x, dz = pl.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
        arena.damagePillar(pl, 1, { x: dx / l, z: dz / l });
      }
    }
    for (const c of arena.crates) {
      if (c.alive && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 2.8) {
        const dx = c.x - p.pos.x, dz = c.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
        arena.breakCrate(c, { x: dx / l, z: dz / l });
      }
    }
    for (const bz of arena.braziers) {
      if (bz.state === 'upright' && Math.hypot(bz.x0 - p.pos.x, bz.z0 - p.pos.z) < 2.3) {
        const dx = bz.x0 - p.pos.x, dz = bz.z0 - p.pos.z, l = Math.hypot(dx, dz) || 1;
        arena.toppleBrazier(bz, { x: dx / l, z: dz / l });
      }
    }
    // ---- impact VFX
    this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.5, r1: 5.2, dur: 0.5, color: 0xffd08a, opacity: 0.95 });
    this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.3, r1: 3.2, dur: 0.34, color: 0xfff2cc, opacity: 0.8 });
    // v2: golden fissure ring + wide ribbon arc + camera zoom punch
    this.effects.groundCrack({ x: p.pos.x, z: p.pos.z, r: 5.2, color: 0xffd27a, dur: 1.5, opacity: 0.95 });
    this.effects.slashArc({ x: p.pos.x, y: 0.95, z: p.pos.z, yaw: p.yaw, radius: 4.8, color: wasCleave ? 0xffe0a0 : 0xffd08a, dur: 0.34, sweep: 2.4, w: 1.1, grow: 0.3, opacity: 0.95 });
    this.effects.bolt(p.pos.x + rand(-1.5, 1.5), p.pos.z + rand(-1.5, 1.5), { color: 0xffe2a0, height: 10, w: wasCleave ? 1.4 : 1.0, dur: 0.22, opacity: wasCleave ? 1 : 0.75 });
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.25, p.pos.z), { count: 16, spread: 1.6, up: 1.4, size: 2.2, life: 1.0, alpha: 0.45, speed: 4.0 });
    this.effects.glow(new THREE.Vector3(p.pos.x, 0.6, p.pos.z), { size: 5.5, life: 0.25, color: 0xffe0a8, o0: 0.9 });
    this.effects.sparks(new THREE.Vector3(p.pos.x, 0.4, p.pos.z), { count: 22, color: 0xffd27a, speed: 9, life: 0.45, size: 0.22, up: 3.5 });
    this.effects.shake(0.8);
    this.hitstop = Math.max(this.hitstop, 0.11);
    this.addCamFx(1.0, 0.5);
    this.audio.plunge();
    if (hitBoss) this.counters.hitCount++;
    this._addEmber(hitBoss ? 16 : 6);
    if (hitBoss) this._registerCombo(wasCleave ? 'PLUNGE CLEAVE' : 'PLUNGE', 1);
    this.lastAction = 'plunge_hit';
  }

  // ================================================================ v2 art resolution
  addCamFx(punch = 0, zoom = 0, dx = 0, dz = 0) {
    this.camPunch = Math.max(this.camPunch, punch);
    this.camZoom = Math.max(this.camZoom, zoom);
    if (dx || dz) {
      const l = Math.hypot(dx, dz) || 1;
      this.camFxPunchDir = { x: dx / l, z: dz / l };
    }
  }

  /** Generic boss hit resolver for the v2 arts: damage, ember, hitstop, sparks, camera, combo label. */
  _hitBossArt({ dmg, posture = 0, label = '', sound = 'heavy', hitstop = HITSTOP.arts, shake = 0.3, camPunch = 0.5, camZoom = 0.25, sparks = 18, sparkColor = 0xffc46a, sparkSpeed = 9, sparkSize = 0.22, slowmo = 0, noStaggerMult = false, ring = 0 }) {
    const b = this.boss, p = this.player;
    if (b.state === 'dead') return 0;
    let d = dmg;
    if (!noStaggerMult) d *= this._bossDamageMult();
    d = Math.round(d);
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, dist = Math.hypot(dx, dz) || 1;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const cp = new THREE.Vector3(
      lerp(p.pos.x + fx * Math.min(dist, 3.0), b.pos.x - (dx / dist) * 0.95, 0.5), 2.0,
      lerp(p.pos.z + fz * Math.min(dist, 3.0), b.pos.z - (dz / dist) * 0.95, 0.5),
    );
    this.damageBoss(d, posture, 'art');
    this._kickSquash(this.bossRig, 0.075);
    this._kickSquash(this.playerRig, -0.038);
    this._triggerBossReel(0.9, 0.4);
    this.effects.sparks(cp, { count: sparks, color: sparkColor, speed: sparkSpeed, life: 0.5, size: sparkSize, gravity: 14, coneDir: { x: fx, z: fz }, coneSpread: 1.1, up: 2.0 });
    this.effects.sparks(cp, { count: Math.round(sparks * 0.4), color: 0xfff2d0, speed: 4.5, life: 0.24, size: sparkSize * 0.8, gravity: 4 });
    this.effects.glow(cp, { size: 0.9 + sparkSize * 1.9, life: 0.13, color: 0xffd590, o0: 0.24 });
    if (sound === 'heavy') this.audio.heavyHit(1.02); else this.audio.hit(false, 1.1);
    this.hitstop = Math.max(this.hitstop, hitstop);
    this.effects.shake(shake);
    this.effects.shakeDir(fx, fz, shake * 1.6, 0.2);
    this.addCamFx(camPunch, camZoom, fx, fz);
    this.effects.shockwave({ x: cp.x, z: cp.z, r0: 0.35, r1: ring > 0 ? ring : 2.2 + camPunch, dur: 0.3, color: sparkColor, opacity: 0.8 });
    if (slowmo > 0) this.slowmoT = Math.max(this.slowmoT, slowmo);
    this.counters.hitCount++;
    if (label) this._registerCombo(label, 1);
    this.lastAction = 'boss_hit';
    return d;
  }

  /** Sweep the environment around a point (pillars / crates / braziers). Returns true if anything broke. */
  _artEnvHit(p, cx, cz, radius, { pillarDmg = 1, dir = null } = {}) {
    const arena = this.arena;
    let touched = false;
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const dx = pl.x - cx, dz = pl.z - cz, d = Math.hypot(dx, dz);
      if (d < radius + pl.colliderR) {
        const r = arena.damagePillar(pl, pillarDmg, { x: dx / (d || 1), z: dz / (d || 1) });
        if (r) touched = true;
      }
    }
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const dx = c.x - cx, dz = c.z - cz, d = Math.hypot(dx, dz);
      if (d < radius + c.colliderR) { arena.breakCrate(c, dir || { x: dx / (d || 1), z: dz / (d || 1) }); touched = true; }
    }
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const dx = bz.x0 - cx, dz = bz.z0 - cz, d = Math.hypot(dx, dz);
      if (d < radius + 0.55) { arena.toppleBrazier(bz, dir || { x: dx / (d || 1), z: dz / (d || 1) }); touched = true; }
    }
    return touched;
  }

  _thrustSweep() {
    const p = this.player, b = this.boss;
    if (!p.attackHitDone && b.state !== 'dead') {
      const d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
      if (d < 1.65 + BOSS_R) {
        p.attackHitDone = true;
        this._hitBossArt({ dmg: THRUST_DMG * (p.attackMult || 1), posture: 20, label: 'EMBER THRUST', sound: 'heavy', hitstop: 0.08, shake: 0.4, camPunch: 0.7, camZoom: 0.3, sparks: 26, sparkSpeed: 11, sparkSize: 0.26 });
        this._addEmber(12);
        this.lastAction = 'ember_thrust_hit';
        this.effects.slashArc({ x: p.pos.x, y: 1.25, z: p.pos.z, yaw: p.yaw, radius: 2.6, color: 0xffa04a, dur: 0.26, tilt: 0.1, sweep: 1.3, w: 0.35, grow: 0.5, opacity: 1 });
        this.effects.shockwave({ x: b.pos.x - Math.sin(p.yaw) * 1.0, z: b.pos.z - Math.cos(p.yaw) * 1.0, r0: 0.4, r1: 2.6, dur: 0.32, color: 0xffa050, opacity: 0.8 });
      }
    }
    this._artEnvHit(p, p.pos.x, p.pos.z, 1.15, { pillarDmg: 1, dir: p.dashDir });
  }

  _lanceSweep() {
    const p = this.player, b = this.boss;
    if (!p.attackHitDone && b.state !== 'dead') {
      const d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
      if (d < 1.6 + BOSS_R) {
        p.attackHitDone = true;
        const chained = (p.attackMult || 1) > 1;
        this._hitBossArt({ dmg: LANCE_DMG * (p.attackMult || 1), posture: 20, label: 'LANCE DASH', sound: 'heavy', hitstop: 0.09, shake: 0.45, camPunch: 0.85, camZoom: 0.35, sparks: chained ? 36 : 28, sparkColor: chained ? 0xffd27a : 0xffb066, sparkSpeed: 12, sparkSize: 0.26 });
        this._addEmber(12);
        this.effects.slashArc({ x: p.pos.x, y: 1.25, z: p.pos.z, yaw: p.yaw, radius: 3.0, color: chained ? 0xffd27a : 0xffa04a, dur: 0.28, sweep: 1.4, w: 0.42, grow: 0.55, opacity: 1 });
        this.effects.shockwave({ x: b.pos.x - Math.sin(p.yaw) * 1.2, z: b.pos.z - Math.cos(p.yaw) * 1.2, r0: 0.4, r1: 2.8, dur: 0.3, color: 0xffa050, opacity: 0.8 });
        this.lastAction = 'lance_hit';
      }
    }
    this._artEnvHit(p, p.pos.x, p.pos.z, 1.1, { pillarDmg: 1, dir: p.dashDir });
  }

  _resolveRollSlash() {
    const p = this.player, b = this.boss, arena = this.arena;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    this.effects.slashArc({ x: p.pos.x, y: 1.05, z: p.pos.z, yaw: p.yaw, radius: 3.5, color: 0xfff0c8, dur: 0.24, tilt: 0.05, sweep: 1.15, w: 1.15, grow: 0.22, opacity: 1 });
    this.effects.slash({ x: p.pos.x + fx * 1.3, y: 1.1, z: p.pos.z + fz * 1.3, yaw: p.yaw, size: 3.6, dur: 0.2, color: 0xfff1d2, tilt: 0.35, sweep: 0.8 });
    this.effects.glow(new THREE.Vector3(p.pos.x + fx * 1.5, 1.1, p.pos.z + fz * 1.5), { size: 2.2, life: 0.18, color: 0xffe6b0, o0: 0.5 });
    let hit = false;
    if (b.state !== 'dead') {
      const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      // wide crescent — also catches the warden if the lunge swept past it
      if (d < 3.5 + BOSS_R && (diff < 1.45 || d < 2.8)) {
        this._hitBossArt({ dmg: ROLL_SLASH_DMG, posture: 14, label: 'ROLL SLASH', sound: 'light', hitstop: 0.06, shake: 0.22, camPunch: 0.45, camZoom: 0.22, sparks: 16, sparkSpeed: 8, sparkSize: 0.2 });
        this._addEmber(7);
        this.lastAction = 'roll_slash_hit';
        hit = true;
      }
    }
    for (const pl of arena.pillars) { if (!pl.intact) continue; const dx = pl.x - p.pos.x, dz = pl.z - p.pos.z, d = Math.hypot(dx, dz); if (d < 3.5 + pl.colliderR && Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw)) < 1.5) arena.damagePillar(pl, 1, { x: dx / (d || 1), z: dz / (d || 1) }); }
    for (const c of arena.crates) { if (!c.alive) continue; const dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz); if (d < 3.4 + c.colliderR && Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw)) < 1.5) arena.breakCrate(c, { x: dx / (d || 1), z: dz / (d || 1) }); }
    for (const bz of arena.braziers) { if (bz.state !== 'upright') continue; const dx = bz.x0 - p.pos.x, dz = bz.z0 - p.pos.z, d = Math.hypot(dx, dz); if (d < 3.4 + 0.55 && Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw)) < 1.5) arena.toppleBrazier(bz, { x: dx / (d || 1), z: dz / (d || 1) }); }
    if (!hit) this.lastAction = 'roll_slash';
  }

  /** v4 COUNTER-STEP hit: a wide golden crescent with a ground ring — the perfect-dodge payoff. */
  _resolveCounterStep() {
    const p = this.player, b = this.boss;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    this.effects.slashArc({ x: p.pos.x, y: 1.15, z: p.pos.z, yaw: p.yaw, radius: 4.0, color: 0xffe0a0, dur: 0.28, tilt: 0.08, sweep: 1.35, w: 1.15, grow: 0.3, opacity: 1 });
    this.effects.slashArc({ x: p.pos.x, y: 1.35, z: p.pos.z, yaw: p.yaw, radius: 3.2, color: 0xffb45a, dur: 0.34, tilt: -0.18, sweep: 1.2, flip: true, w: 0.95, grow: 0.34, opacity: 0.9 });
    this.effects.shockwave({ x: p.pos.x + fx * 1.0, z: p.pos.z + fz * 1.0, r0: 0.4, r1: 3.4, dur: 0.36, color: 0xffd27a, opacity: 0.9 });
    this.effects.glow(new THREE.Vector3(p.pos.x + fx * 1.6, 1.2, p.pos.z + fz * 1.6), { size: 3.0, life: 0.2, color: 0xffe2a8, o0: 0.8 });
    let hit = false;
    if (b.state !== 'dead') {
      const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d < 3.6 + BOSS_R) {
        this._hitBossArt({ dmg: COUNTER_STEP_DMG, posture: 28, label: 'COUNTER STEP', sound: 'heavy', hitstop: 0.11, shake: 0.5, camPunch: 0.95, camZoom: 0.45, sparks: 34, sparkColor: 0xffd88a, sparkSpeed: 12, sparkSize: 0.27, slowmo: 0.1 });
        this._addEmber(16);
        hit = true;
      }
    }
    this._artEnvHit(p, p.pos.x + fx * 1.4, p.pos.z + fz * 1.4, 2.2, { pillarDmg: 1 });
    this.lastAction = hit ? 'counter_step_hit' : 'counter_step';
  }

  /** Sunder Slam impact: lightning, golden fissure ring, AoE that shatters cracked pillars & nearby props. */
  _resolveSunder() {
    const p = this.player, b = this.boss, arena = this.arena;
    const cx = p.pos.x + Math.sin(p.yaw) * 1.1, cz = p.pos.z + Math.cos(p.yaw) * 1.1;
    const R = 4.2;
    if (b.state !== 'dead' && Math.hypot(b.pos.x - cx, b.pos.z - cz) < R + BOSS_R * 0.5) {
      this._hitBossArt({ dmg: SUNDER_DMG * (p.attackMult || 1), posture: 30, label: 'SUNDER SLAM', sound: 'heavy', hitstop: 0.11, shake: 0.75, camPunch: 0.9, camZoom: 0.42, sparks: 34, sparkSpeed: 12, sparkSize: 0.28 });
      this._addEmber(14);
    }
    this.lastAction = 'sunder_hit';
    this._artEnvHit(p, cx, cz, R - 0.3, { pillarDmg: 1 });
    for (let i = 0; i < 3; i++) {
      const a = rand(0, TAU), rr = i === 0 ? 0 : rand(1.4, 3.2);
      this.effects.bolt(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, { color: i === 0 ? 0xfff0c8 : 0xffd27a, height: 10, w: i === 0 ? 1.5 : 1.1, dur: 0.26, opacity: 1 });
    }
    this.effects.groundCrack({ x: cx, z: cz, r: R + 0.9, color: 0xffc470, dur: 1.5, opacity: 0.95 });
    this.effects.shockwave({ x: cx, z: cz, r0: 0.5, r1: R + 1.6, dur: 0.55, color: 0xffd08a, opacity: 0.95 });
    this.effects.shockwave({ x: cx, z: cz, r0: 0.3, r1: R * 0.65, dur: 0.35, color: 0xfff2cc, opacity: 0.85 });
    this.effects.slashArc({ x: p.pos.x, y: 1.0, z: p.pos.z, yaw: p.yaw, radius: 4.2, color: 0xffc45a, dur: 0.32, tilt: 0.05, sweep: 2.2, w: 1.15, grow: 0.28, opacity: 1 });
    this.effects.dust(new THREE.Vector3(cx, 0.3, cz), { count: 18, spread: 1.8, up: 1.5, size: 2.2, life: 1.0, alpha: 0.45, speed: 4.5 });
    this.effects.sparks(new THREE.Vector3(cx, 0.5, cz), { count: 26, color: 0xffd27a, speed: 10, life: 0.5, size: 0.24, up: 3.4 });
    this.effects.glow(new THREE.Vector3(cx, 0.8, cz), { size: 6, life: 0.28, color: 0xffe0a8, o0: 0.9 });
    this.audio.sunder();
  }

  /** ★ RIPOSTE / RECKONING — the execution strike after a posture break. */
  _resolveRiposte() {
    const p = this.player, b = this.boss;
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    const cp = new THREE.Vector3(b.pos.x - (dx / d) * 0.9, 2.6, b.pos.z - (dz / d) * 0.9);
    const perfectCounter = (p.perfectCounterT || 0) > 0;
    const ripDmg = ((b.state === 'stunned') ? RIPOSTE_STUNNED_DMG : RIPOSTE_DMG) * (perfectCounter ? PERFECT_RIPOSTE_MULT : 1);
    if (perfectCounter) { p.perfectCounterT = 0; this.counters.perfectRiposteCount++; this.counters.perfectCounterHits++; }
    if (b.state !== 'dead') {
      this.damageBoss(ripDmg, 0, 'riposte');
      this.counters.hitCount++;
      this.effects.sparks(cp, { count: 52, color: 0xffd27a, speed: 13, life: 0.6, size: 0.3, gravity: 10, up: 3.2 });
      this.effects.sparks(cp, { count: 22, color: 0xff8a3a, speed: 8, life: 0.5, size: 0.24, gravity: 6, up: 2.4 });
      this.effects.glow(cp, { size: 4.4, life: 0.26, color: 0xffe2a8, o0: 0.8 });
      this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 0.6, r1: 6.2, dur: 0.5, color: 0xffc470, opacity: 0.95 });
      this.effects.slashArc({ x: p.pos.x, y: 1.5, z: p.pos.z, yaw: p.yaw, radius: 4.4, color: 0xfff0c8, dur: 0.34, tilt: -0.25, sweep: 1.5, w: 1.1, grow: 0.3, opacity: 1 });
      this.effects.slashArc({ x: p.pos.x, y: 0.9, z: p.pos.z, yaw: p.yaw, radius: 3.8, color: 0xffb45a, dur: 0.4, tilt: 0.2, sweep: 1.4, flip: true, w: 1.0, grow: 0.35, opacity: 0.9 });
      this.effects.groundCrack({ x: b.pos.x, z: b.pos.z, r: 4.2, color: 0xffd27a, dur: 1.2, opacity: 0.85 });
      this.audio.riposte();
      // C-01: the one place Impact-Lab DNA is allowed in full — 160 ms hitstop, 0.42 s slow-mo, letterbox, one gold number
      this.hitstop = Math.max(this.hitstop, HITSTOP.riposte);      // v4: 150 ms execution freeze
      this.slowmoT = Math.max(this.slowmoT, 0.42); this.slowmoScale = 0.3;
      this.letterboxT = 0.4;
      this.addCamFx(1.2, 1.0);
      this.effects.shake(0.65);
      if (this.hud.damageNumber) this.hud.damageNumber(ripDmg);
      // consume the posture break: the warden staggers back to recover
      if (b.state !== 'dead' && (b.state === 'stagger' || b.state === 'stunned')) {
        b.posture = 0;
        this.setBossState('recover', 1.0);
        b.cooldown = 0.6;
      }
    }
    this._registerCombo('RIPOSTE', 1);
    this._addEmber(25);
    this.lastAction = 'riposte_hit';
    // v4.2 execution reaction: deep compression, backward reel and a knee-drop buckle before the Warden rises
    if (b.state !== 'dead') {
      this._kickSquash(this.bossRig, 0.095, 0.16);
      this._kickSquash(this.playerRig, -0.05);
      this._triggerBossReel(1.15, 0.5);
      this._bossBuckle(0.62, 1.0);
    }
    this.announce(perfectCounter ? 'PERFECT RIPOSTE' : 'RIPOSTE', perfectCounter ? '×2' : '', 'gold', 1.5, false, true);
  }

  /** E — Cinder Arc: fiery fan that lights nearby braziers and shatters props. */
  _resolveCinderArc() {
    const p = this.player, b = this.boss, arena = this.arena;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const RANGE = 6.8, HALF = 0.9;
    this.effects.slashArc({ x: p.pos.x, y: 1.1, z: p.pos.z, yaw: p.yaw, radius: RANGE, color: 0xff7a2a, dur: 0.42, sweep: 1.05, w: 1.05, grow: 0.3, opacity: 1 });
    this.effects.slashArc({ x: p.pos.x, y: 1.25, z: p.pos.z, yaw: p.yaw, radius: RANGE * 0.78, color: 0xffc45a, dur: 0.34, sweep: 1.05, w: 1.0, grow: 0.26, opacity: 0.95 });
    this.effects.slash({ x: p.pos.x + fx * 2.2, y: 1.2, z: p.pos.z + fz * 2.2, yaw: p.yaw, size: 6.4, dur: 0.3, color: 0xffb060, tilt: 0.15, sweep: 0.85 });
    for (let i = 0; i < 26; i++) {
      const a = p.yaw + rand(-HALF, HALF), rr = rand(1.5, RANGE);
      this.effects.embers(new THREE.Vector3(p.pos.x + Math.sin(a) * rr, rand(0.3, 1.3), p.pos.z + Math.cos(a) * rr), { count: 1, spread: 0.3, up: 2.4, size: 0.22 + rr * 0.02, life: 0.9, color: i % 3 ? 0xff8a3a : 0xffc060 });
    }
    this.effects.glow(new THREE.Vector3(p.pos.x + fx * 2.0, 1.2, p.pos.z + fz * 2.0), { size: 4.6, life: 0.25, color: 0xff9a4a, o0: 0.85 });
    this.effects.shockwave({ x: p.pos.x + fx * 1.0, z: p.pos.z + fz * 1.0, r0: 0.6, r1: RANGE * 0.9, dur: 0.45, color: 0xff8a3a, opacity: 0.7 });
    let hit = false;
    if (b.state !== 'dead') {
      const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < RANGE + BOSS_R && diff < HALF + 0.3) {
        this._hitBossArt({ dmg: CINDER_DMG, posture: 26, label: 'CINDER ARC', sound: 'heavy', hitstop: 0.09, shake: 0.5, camPunch: 0.8, camZoom: 0.35, sparks: 30, sparkColor: 0xff9a4a, sparkSpeed: 11, sparkSize: 0.26 });
        this._addEmber(10);
        this.lastAction = 'cinder_hit';
        hit = true;
      }
    }
    for (const pl of arena.pillars) { if (!pl.intact) continue; const dx = pl.x - p.pos.x, dz = pl.z - p.pos.z, d = Math.hypot(dx, dz); if (d < RANGE + pl.colliderR && Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw)) < HALF + 0.25) arena.damagePillar(pl, 1, { x: dx / (d || 1), z: dz / (d || 1) }); }
    for (const c of arena.crates) { if (!c.alive) continue; const dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz); if (d < RANGE + c.colliderR && Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw)) < HALF + 0.25) arena.breakCrate(c, { x: dx / (d || 1), z: dz / (d || 1) }); }
    for (const bz of arena.braziers) { if (bz.state !== 'upright') continue; const dx = bz.x0 - p.pos.x, dz = bz.z0 - p.pos.z, d = Math.hypot(dx, dz); if (d < RANGE + 0.55 && Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw)) < HALF + 0.25) arena.toppleBrazier(bz, { x: dx / (d || 1), z: dz / (d || 1) }); }
    if (!hit) this.lastAction = 'cinder_arc';
    this.audio.cinder();
  }

  // ================================================================ melee resolution
  resolveMelee(heavy, index) {
    const p = this.player, b = this.boss, arena = this.arena;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const reach = heavy ? 3.1 : (index === 3 ? 2.9 : 2.5);
    const spread = heavy ? 0.95 : (index === 3 ? 1.25 : 1.0);
    const mult = heavy ? (p.attackMult || 1) : 1;
    const chained = heavy && mult > 1;
    // slash VFX — sprite crescent + 3D ribbon arc
    const tilt = heavy ? 0.4 : (index === 3 ? 0.45 : (index === 2 ? 0.18 : -0.14));
    const size = heavy ? 3.8 : (index === 3 ? 3.6 : 3.0);
    const col = heavy ? (chained ? 0xffc45a : 0xffdf9c) : [0xfff1d2, 0xffe9c0, 0xffd890][index - 1];
    this.effects.slash({
      x: p.pos.x + fx * 1.25, y: 1.12, z: p.pos.z + fz * 1.25, yaw: p.yaw,
      size, dur: heavy ? 0.26 : 0.2, color: col, tilt, sweep: 0.7,
    });
    this.effects.slashArc({
      x: p.pos.x + fx * 0.35, y: 1.1, z: p.pos.z + fz * 0.35, yaw: p.yaw,
      radius: size * 0.98, color: col, dur: heavy ? 0.26 : 0.22,
      tilt, sweep: index === 2 ? 0.95 : 0.9, flip: index === 2, w: heavy ? 1.0 : (index === 3 ? 1.05 : 0.92), grow: 0.22, opacity: 0.95,
    });
    let hitSomething = false;

    // ---- boss
    if (b.state !== 'dead') {
      const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz);
      const diff = Math.abs(angleDelta(bearing, p.yaw));
      if (d < reach + BOSS_R && diff < spread + 0.25) {
        let dmg = heavy ? 38 * mult : LIGHT_DMG[index - 1];
        const posture = heavy ? 18 : LIGHT_POSTURE[index - 1];
        dmg = Math.round(dmg * this._bossDamageMult());
        const cp = new THREE.Vector3(p.pos.x + fx * Math.min(d, 3.2), 2.0, p.pos.z + fz * Math.min(d, 3.2));
        this.damageBoss(dmg, posture, heavy || index === 3 ? 'heavy' : 'light');
        // v4.2 squash & stretch + recoil: heavy / finisher compresses the Warden, stretches the knight
        const strongHit = heavy || index === 3;
        this._kickSquash(this.bossRig, strongHit ? (chained ? 0.09 : 0.08) : 0.03 + index * 0.004);
        this._kickSquash(this.playerRig, strongHit ? -0.042 : -0.018);
        this._triggerBossReel(strongHit ? 1.0 : 0.32, strongHit ? 0.42 : 0.26);
        const sparkCount = heavy ? (chained ? 30 : 22) : 8 + index * 4;
        this.effects.sparks(cp, { count: sparkCount, color: 0xffc46a, speed: heavy ? (chained ? 11 : 9) : 6.5 + index, life: 0.4, size: heavy ? 0.24 : (0.16 + index * 0.015), gravity: 14, coneDir: { x: fx, z: fz }, coneSpread: 1.0, up: 1.6 });
        this.effects.sparks(cp, { count: heavy ? 7 : 2 + index, color: 0xfff4d8, speed: 4, life: 0.22, size: 0.16, gravity: 4 });
        this.effects.glow(cp, { size: heavy ? 2.4 : 1.7 + index * 0.25, life: 0.16, color: 0xffd590, o0: 0.62 });
        // v4 hit-stop tiers: LIGHT 45 / 60 / 75 ms · HEAVY 95 ms (chain heavier still)
        const hs = heavy ? HITSTOP.heavy : HITSTOP.light[index - 1];
        if (heavy) this.audio.heavyHit(1 + (chained ? 0.08 : 0)); else this.audio.hit(index === 3, 1 + 0.07 * (index - 1));
        this.hitstop = Math.max(this.hitstop, hs);
        this.effects.shake(heavy ? 0.3 : 0.12 + index * 0.03);
        this.effects.shakeDir(fx, fz, heavy ? 0.55 : 0.26 + index * 0.05, heavy ? 0.22 : 0.16);
        this.addCamFx(0.22 + index * 0.08 + (heavy ? 0.3 : 0), 0.08 + index * 0.035 + (heavy ? 0.18 : 0), fx, fz);
        if (heavy || index === 3) {
          // heavy / finisher: a ground shock ring + kicked-up dust at the Warden's feet (3rd feedback layer)
          this.effects.shockwave({ x: cp.x, z: cp.z, r0: 0.4, r1: heavy ? 3.0 : 2.2, dur: 0.34, color: 0xffd08a, opacity: 0.85 });
          this.effects.dust(new THREE.Vector3(cp.x, 0.25, cp.z), { count: heavy ? 8 : 5, spread: 0.6, up: 0.8, size: 1.2, life: 0.6, alpha: 0.32, speed: 2.4 });
        }
        this.counters.hitCount++;
        this._addEmber(heavy ? 10 : [5, 6, 8][index - 1]);
        if (chained) this.chainFlashT = 1.8;
        this.lastAction = 'boss_hit';
        hitSomething = true;
      }
    }
    // ---- environment: pillars
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const dx = pl.x - p.pos.x, dz = pl.z - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < reach + pl.colliderR + 0.1 && diff < spread + 0.35) {
        const nx = dx / (d || 1), nz = dz / (d || 1);
        const res = arena.damagePillar(pl, heavy ? 2 : 1, { x: nx, z: nz });
        if (res) {
          this.effects.shake(res === 'shattered' ? 0.4 : 0.16);
          hitSomething = true;
        }
      }
    }
    // ---- crates & barrels
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < reach + c.colliderR + 0.1 && diff < spread + 0.35) {
        arena.breakCrate(c, { x: dx / (d || 1), z: dz / (d || 1) });
        this.effects.shake(0.18);
        hitSomething = true;
      }
    }
    // ---- braziers
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const dx = bz.x0 - p.pos.x, dz = bz.z0 - p.pos.z, d = Math.hypot(dx, dz);
      const diff = Math.abs(angleDelta(Math.atan2(dx, dz), p.yaw));
      if (d < reach + 0.8 && diff < spread + 0.35) {
        arena.toppleBrazier(bz, { x: dx / (d || 1), z: dz / (d || 1) });
        this.effects.shake(0.14);
        hitSomething = true;
      }
    }
    if (hitSomething) {
      const label = heavy ? (chained ? 'CHAIN · K' : 'K') : (index === 1 ? 'J' : index === 2 ? 'J · J' : 'J · J · J');
      this._registerCombo(label, 1);
    }
    return hitSomething;
  }

  // ================================================================ boss damage / state helpers
  setBossState(s, dur = 0) {
    const b = this.boss;
    b.state = s; b.stateT = 0; b.stateDur = dur; b.hitApplied = false; b.glintFired = false;      // v4.1: one glint per telegraph
    if (s === 'charge_go') { b.chargeDist = 0; b.chargeHitPlayer = false; b.rubbleStumbled = false; }
    if (s === 'whirl_spin') { b.whirlTick = 0; b.whirlEnvDone = false; b.whirlEmberAcc = 0; }
  }

  damageBoss(amount, posture, source) {
    const b = this.boss;
    if (b.state === 'dead' || b.state === 'phase_shift' || b.state === 'last_stand') return;
    // VOW OF THE UNBROKEN: while all six oaths stand, the Warden takes 20% less
    if (this.vow === 'unbroken' && this.arena.intactPillarCount() === 6) amount = Math.max(1, Math.round(amount * 0.8));
    b.hp = Math.max(0, b.hp - amount);
    b.hitFlash = 1;
    b.postureTimer = 0;
    if (posture > 0) this.addBossPosture(posture);
    if (b.hp <= 0) {
      if (this._tryLastStand()) return;
      this.killBoss(); return;
    }
    if (b.phase === 1 && b.hp <= b.maxHp * 0.5) this.enterPhase2();
  }

  /** P2-1: REMAIN oath intact -> one last stand at 0 HP: 2.4 s on one knee, then rises with 120 HP. */
  _tryLastStand() {
    if (this.lastStandUsed) return false;
    if (!this._oathIntact('REMAIN')) return false;
    if (this.boss.state === 'phase_shift' || this.boss.state === 'dead') return false;
    this.lastStandUsed = true;
    const b = this.boss;
    b.hp = 0; b.posture = 0; b.wave = null; b.burning = false;
    this._hideWarnings();
    b.phase = 2;
    this.arena.setPhase(2);
    this.setBossState('last_stand', 2.4);
    this.audio.setMusicState('last_stand');
    this.audio.roar();
    this.hitstop = Math.max(this.hitstop, 0.12);
    this.effects.shake(0.7);
    this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 0.8, r1: 11, dur: 0.9, color: 0xff7a2a, opacity: 1 });
    this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 12, life: 0.6, color: 0xffb060, o0: 1 });
    this.effects.embers(new THREE.Vector3(b.pos.x, 1.5, b.pos.z), { count: 40, spread: 1.8, up: 4.2, size: 0.26, life: 1.2 });
    this.bark('B5');
    return true;
  }

  /** P2-1 hook: REMAIN oath intact -> one last stand (override in Phase 2). */
  _tryLastStandOld() { return false; }

  addBossPosture(v) {
    const b = this.boss;
    if (b.state === 'dead' || b.state === 'stagger' || b.state === 'stunned' || b.state === 'phase_shift') return;
    v *= this._postureTakenMult();
    b.posture = Math.min(b.postureMax, b.posture + v);
    b.postureTimer = 0;
    if (b.posture >= b.postureMax) this.enterBossStagger();
  }

  /** P2-1 hook: HOLD oath intact -> posture damage x0.75. */
  _postureTakenMult() { return this._oathIntact('HOLD') ? 0.75 : 1; }

  enterBossStagger() {
    const b = this.boss;
    if (b.state === 'dead' || b.state === 'stagger') return;
    this.setBossState('stagger', this._oathIntact('KNEEL') ? 2.0 : 2.6);
    b.posture = b.postureMax;
    this._hideWarnings();
    this.counters.bossStaggerCount++;
    this.lastAction = 'stagger';
    this.audio.stagger();
    this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 1.2, r1: 6.5, dur: 0.55, color: 0xffd27a, opacity: 0.9 });
    this.effects.dust(new THREE.Vector3(b.pos.x, 1.0, b.pos.z), { count: 12, spread: 1.6, up: 1.0, size: 2.4, life: 1.0, alpha: 0.4, speed: 3.5 });
    this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 7, life: 0.32, color: 0xffd88a, o0: 0.8 });
    this.effects.shake(0.45);
    // v4.2: the greatsword slams down onto the flagstones as the Warden's knees give way
    this._kickSquash(this.bossRig, 0.09, 0.16);
    this._kickSquash(this.playerRig, -0.02);
    b.kneelCount = (b.kneelCount || 0) + 1; this.v42.kneelCount++;
    const tipX = b.pos.x + Math.sin(b.yaw) * 1.45, tipZ = b.pos.z + Math.cos(b.yaw) * 1.45;
    this.effects.sparks(new THREE.Vector3(tipX, 0.3, tipZ), { count: 14, color: 0xffd27a, speed: 6, life: 0.4, size: 0.18, up: 1.4 });
    this.effects.dust(new THREE.Vector3(tipX, 0.25, tipZ), { count: 8, spread: 0.5, up: 0.8, size: 1.3, life: 0.7, alpha: 0.3, speed: 2.6 });
    if (this.audio.hitMaterial) this.audio.hitMaterial('iron');
    this.announce('STAGGER', '', 'gold', 1.6, true, true);
  }

  /** v3 P1-2: 1.6 s invulnerable phase-shift state (kneel, sword into the floor, shockwave ring, camera retreat). */
  enterPhase2() {
    const b = this.boss;
    if (b.phase >= 2) return;
    b.phase = 2;
    this.counters.phase2Count++;
    this.lastAction = 'phase2';
    this._hideWarnings();
    this.doubleStage = 0;
    this.setBossState('phase_shift', 1.6);
    b.wave = null;
    this._kickSquash(this.bossRig, 0.08, 0.16);
    this._kickSquash(this.playerRig, -0.03);
    b.kneelCount = (b.kneelCount || 0) + 1; this.v42.kneelCount++;
    this.hitstop = Math.max(this.hitstop, 0.15);
    this.slowmoT = Math.max(this.slowmoT, 0.4); this.slowmoScale = 0.35;
    this.addCamFx(0.4, 0.4);
    this.arena.setPhase(2);
    this.audio.roar();
    this.audio.setMusicState('p2');
    this.audio.duck(0.1, 0.25);
    this.announce('EMBER UNBOUND', '', 'red', 1.9, true, true);
    this.bark('B4');
  }

  _updatePhaseShift(dt) {
    const b = this.boss;
    if (b.stateT >= 0.25 && !this._psStunDone) {
      this._psStunDone = true;
      this.effects.shake(0.55);
      this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 0.8, r1: 12, dur: 0.8, color: 0xff7a2a, opacity: 0.9 });
      this.effects.sparks(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { count: 40, color: 0xff8a3a, speed: 10, life: 0.7, size: 0.26, up: 4 });
      this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 10, life: 0.45, color: 0xff8a3a, o0: 0.9 });
    }
    if (b.stateT >= 1.0 && !this._psCollapseDone) {
      this._psCollapseDone = true;
      if (this.arena.beginCollapse) this.arena.beginCollapse();
    }
    if (b.stateT >= b.stateDur) {
      this._psStunDone = false; this._psCollapseDone = false;
      this.setBossState('idle', 0);
      b.cooldown = 0.8;
    }
  }

  killBoss() {
    const b = this.boss;
    b.hp = 0; b.state = 'dead'; b.stateT = 0; b.stateDur = 0; b.wave = null; b.burning = false;
    this._hideWarnings();
    this.over = true; this.victory = true; this.defeat = false; this.endT = 0; this.endShown = false;
    this.lockOn = false;
    const ripKill = this.lastAction === 'riposte_hit';
    this.lastAction = 'boss_defeated';
    this.audio.victory();
    this.audio.setMusicState('ending_a');
    this.effects.shake(0.7);
    this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 1.0, r1: 9, dur: 0.8, color: 0xffd27a, opacity: 1 });
    this.effects.sparks(new THREE.Vector3(b.pos.x, 2.6, b.pos.z), { count: 46, color: 0xffce7a, speed: 10, life: 0.9, size: 0.28, up: 4 });
    this.effects.dust(new THREE.Vector3(b.pos.x, 1.2, b.pos.z), { count: 16, spread: 2.0, up: 1.4, size: 3.0, life: 1.4, alpha: 0.45, speed: 4 });
    this.effects.glow(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { size: 12, life: 0.5, color: 0xffe2a8, o0: 1 });
    // v3: the epilogue owns the screen — no duplicate victory banner
    this.bannerCd = 2.6;
    this.playKillcam(ripKill ? 'riposte' : 'kill');
  }

  playerDie() {
    const p = this.player, b = this.boss;
    p.hp = 0; p.state = 'dead'; p.stateT = 0; p.dead = true; p.y = 0; p.vy = 0;
    this.over = true; this.defeat = true; this.endT = 0.35; this.endShown = false;
    // v4.4 #13 NEAR-MISS — record how much of the Warden's vitality this attempt broke (real boss HP only).
    const pct = Math.max(0, Math.min(100, (1 - Math.max(0, b.hp) / b.maxHp) * 100));
    const prevBest = Math.max(0, Math.min(100, Number(this.profile.bestBossPct) || 0));
    const newBest = pct > prevBest + 1e-6;
    if (newBest) this.profile.bestBossPct = +pct.toFixed(1);
    this.lastNearMiss = {
      pct: +pct.toFixed(1), prevBest: +prevBest.toFixed(1), best: +(this.profile.bestBossPct || 0).toFixed(1),
      newBest, bossHp: Math.round(Math.max(0, b.hp)), bossMaxHp: b.maxHp, bossPct: +pct.toFixed(1),
    };
    if (newBest) try { this.saveProfile(); } catch (e) { /* */ }
    this.setBossState('idle', 0); b.cooldown = 999; b.wave = null;
    this._hideWarnings();
    this.lastAction = 'player_defeated';
    this.audio.defeat();
    this.audio.setMusicState('defeat');
    this.effects.shake(0.5);
    this.hud.hurt(1);
    this.hud.setRetryHint(true);          // v4.4 #14: R — RETRY is on screen from the first frame of the death cam
    this.playKillcam('death');
    this.hud.banner('YOU DIED', 'The hall keeps its keeper.', 'red', 2.0, false);
    this.bannerCd = 2.0;
  }

  announce(main, sub, kind, dur, small = false, force = false) {
    if (!force && this.bannerCd > 0) return;
    this.hud.banner(main, sub, kind, dur, small);
    this.bannerCd = dur;
  }

  // ================================================================ boss attacking player
  bossAttackPlayer(dmg, dir, knock = 0.3, opts = {}) {
    const p = this.player;
    if (p.dead || p.state === 'dead') return 'none';
    if (this.boss.state === 'phase_shift' && !opts.env) return 'none';
    // armed auto-parry (debug / capture hook)
    if (opts.parryable && this.autoParryT > 0) {
      this.autoParryT = 0;
      this.onParrySuccess();
      return 'parried';
    }
    // active parry window — v4.4: the front 100 ms of the 170 ms window is PERFECT
    if (opts.parryable && p.state === 'parry' && p.parryActive && !p.parryDone) {
      const sincePress = p.stateT;
      const perfect = sincePress >= PARRY_ACTIVE_START - 1e-6 && sincePress <= PARRY_ACTIVE_START + PERFECT_PARRY + 1e-6;
      this.onParrySuccess(perfect);
      return 'parried';
    }
    // v3 NEW VOW: VOW OF THE UNBOUND — imprecise parry (0.20 - 0.34 s early) chips 40% damage, no posture
    if (this.vow === 'unbound' && opts.parryable && p.state === 'parry' && !p.parryDone && p.stateT >= 0.20 && p.stateT <= 0.34) {
      p.parryDone = true; p.parryActive = false;
      this.counters.parryChipCount = (this.counters.parryChipCount || 0) + 1;
      dmg = Math.max(1, Math.round(dmg * 0.4));
      this.lastAction = 'parry_chip';
    } else
    // i-frames during roll / quickstep (and airborne leap/plunge)
    if (p.iframe || p.state === 'leap' || p.state === 'plunge') {
      this.counters.dodgeCount++;
      // v4 PERFECT DODGE: a real boss blow swept through the dodge i-frames
      if (p.iframe && (p.state === 'quickstep' || p.state === 'roll') && !p.perfectDodgeDone) {
        this.triggerPerfectDodge();
        return 'dodged';
      }
      this.lastAction = 'dodge';
      return 'dodged';
    }
    // ---- v4 ONESHOT PROTECTION: above 15 % HP a single blow can never kill outright — it leaves 1 % HP, once
    let savedByGuard = false;
    if (dmg >= p.hp && p.hp > p.maxHp * ONESHOT_HP_FRAC && !p.oneshotUsed) {
      p.oneshotUsed = true; savedByGuard = true;
      const floor = Math.max(1, Math.round(p.maxHp * 0.01));
      dmg = Math.max(1, p.hp - floor);
      this.counters.oneshotSavedCount++; this.oneshotSaved++;
      this.lastAction = 'oneshot_saved';
    }
    // ---- hit lands
    p.hp = Math.max(0, p.hp - dmg);
    p.flashT = 0.30;
    // v4.2: the knight's armour compresses under the blow; the Warden's backswing stretches a touch
    this._kickSquash(this.playerRig, 0.07);
    this._kickSquash(this.bossRig, -0.022);
    this.hud.hurt(0.9);
    this.audio.playerHurt();
    const l = Math.hypot(dir.x, dir.z) || 1;
    this.effects.shake(0.4);
    this.effects.shakeDir(dir.x / l, dir.z / l, 0.55, 0.22);       // directional kick along the blow
    this.addCamFx(0.35, 0.12, dir.x / l, dir.z / l);
    this.effects.sparks(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { count: 12, color: 0xd94a3a, speed: 6, life: 0.4, size: 0.2, up: 2 });
    this.effects.dust(new THREE.Vector3(p.pos.x, 0.4, p.pos.z), { count: 4, spread: 0.4, up: 0.6, size: 0.9, life: 0.5, alpha: 0.3 });
    if (savedByGuard) {
      // the blow that should have killed: a red-amber heartbeat pulse, the knight staggers back onto 1 HP
      this.effects.glow(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { size: 3.2, life: 0.3, color: 0xffa24a, o0: 0.85 });
      this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.3, r1: 2.4, dur: 0.34, color: 0xffa24a, opacity: 0.85 });
      this.announce('NOT YET', 'THE HALL DOES NOT TAKE YOU', 'red', 1.35, true, true);
    }
    p.knockDir = { x: dir.x / l, z: dir.z / l };
    if (opts.heavyKnock || savedByGuard) {
      p.state = 'knock'; p.stateT = 0; p.dur = 0.7; p.knockSpeed = savedByGuard ? 7 : 9; p.y = 0; p.vy = 0;
    } else {
      p.state = 'hurt'; p.stateT = 0; p.dur = 0.34; p.knockSpeed = knock * 7;
    }
    p.buffer = null; p.bufferT = 0; p.iframe = false; p.parryActive = false; p.vault = null;
    p.perfectDodgeDone = false; p.counterWindow = 0;
    if (!savedByGuard) this.lastAction = 'player_hit';
    this.hitstop = Math.max(this.hitstop, HITSTOP.hurt);            // v4: 65 ms hurt freeze
    if (p.hp <= 0) this.playerDie();
    return 'hit';
  }

  onParrySuccess(perfect = false) {
    const p = this.player, b = this.boss;
    this.counters.parryCount++;
    if (perfect) this.counters.parryPerfectCount++; else this.counters.parryNormalCount++;
    this.lastParryPerfect = !!perfect;
    p.lastParryPerfect = !!perfect;
    this.lastAction = 'parry';
    // v4 parry beat: 130 ms hit-stop (v4.4 PERFECT: 170 ms micro hit-stop), 0.25 s slow-mo at 0.35×, choir ducked
    // ~-10.5 dB + bell (audio.parry), EMBER +24 (PERFECT ×2 = +48); PERFECT also arms a 2.0 s ×2 counter window
    this.hitstop = Math.max(this.hitstop, perfect ? HITSTOP_PERFECT_PARRY : HITSTOP.parry);
    this.slowmoT = Math.max(this.slowmoT, 0.25); this.slowmoScale = 0.35;
    // v3.1 Practice Beats: a tutorial parry pays out with a longer 0.3 s slow-motion beat
    if (this.tutorial.active && this.tutorial.step === 3 && !this.tutorial.parryDone) {
      this.tutorial.parryDone = true; this.tutorial.doneT = 0;
      this.slowmoT = Math.max(this.slowmoT, 0.3); this.slowmoScale = 0.4;
      this.hitstop = Math.max(this.hitstop, 0.16);
      this._updateTutorialDom();
    }
    this.effects.shake(0.28);
    // v4.2 parry snap: the Warden's blow is thrown back — compress on the recoil, stretch on the knight's rebound
    this._kickSquash(this.bossRig, 0.068);
    this._kickSquash(this.playerRig, -0.05);
    this._triggerBossReel(0.75, 0.34);
    { // directional recoil: the blocked blow bounces back toward the Warden, a gold shock ring blows out from the blades
      const bx = this.boss.pos.x - p.pos.x, bz = this.boss.pos.z - p.pos.z, bl = Math.hypot(bx, bz) || 1;
      this.effects.shakeDir(bx / bl, bz / bl, 0.5, 0.2);
      this.addCamFx(0.55, 0.3, -bx / bl, -bz / bl);
      this.effects.shockwave({ x: p.pos.x + (bx / bl) * 0.8, z: p.pos.z + (bz / bl) * 0.8, r0: 0.3, r1: 3.0, dur: 0.3, color: 0xffe6b0, opacity: 0.8 });
      p.perfectFlashT = 0.3;                          // gold rim flash on the knight + Warden (applied in _posePlayer)
      if (this.boss && this.boss.hitFlash !== undefined) this.boss.hitFlash = Math.max(this.boss.hitFlash, 0.9);
    }
    p.state = 'parry_success'; p.stateT = 0; p.dur = 0.45; p.parryActive = false; p.parryDone = true; p.iframe = false;
    p.stamina = Math.min(p.maxStamina, p.stamina + 14);
    // metal sparks at the blade crossing
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const cp = new THREE.Vector3(p.pos.x + fx * 0.85, 1.35, p.pos.z + fz * 0.85);
    // v4.1: the clash flash is a crisp cross star right at the blade crossing plus a tight spark burst — the old
    // wide soft halo washed the whole knight out through bloom, so only a whisper of glow stays now
    this.effects.glint(cp, { size: 1.9, life: 0.18, color: 0xfff6dc, o0: 0.9, rot: 0.0 });
    this.effects.glint(cp, { size: 1.2, life: 0.16, color: 0xffc466, o0: 0.75, rot: Math.PI / 4 });
    this.effects.sparks(cp, { count: 22, color: 0xfff0c4, speed: 11, life: 0.5, size: 0.19, gravity: 12, up: 2 });
    this.effects.sparks(cp, { count: 8, color: 0xffc466, speed: 6, life: 0.36, size: 0.15, gravity: 8 });
    this.effects.glow(cp, { size: 0.8, life: 0.12, color: 0xfff2cc, o0: 0.14 });
    this.effects.shockwave({ x: p.pos.x + fx * 0.6, z: p.pos.z + fz * 0.6, r0: 0.3, r1: 2.4, dur: 0.3, color: 0xfff0c0, opacity: 0.72 });
    this.audio.parry();
    // v4.4 #4 PERFECT — 2-frame gold flash, high+low strike sound, float word, ×2 EMBER and ×2 posture (instant stagger),
    // plus a 2.0 s window in which the riposte / counter hit deals ×2.
    if (perfect) {
      this.audio.perfectParry();
      this.hud.perfectFlash();
      this.effects.glint(cp, { size: 2.6, life: 0.22, color: 0xffe9a8, o0: 0.92, rot: Math.PI / 8 });
      this.effects.shockwave({ x: p.pos.x + fx * 0.6, z: p.pos.z + fz * 0.6, r0: 0.4, r1: 3.6, dur: 0.36, color: 0xffe6a8, opacity: 0.85 });
      p.perfectFlashT = 0.34;
      p.perfectCounterT = PERFECT_COUNTER_WINDOW;
      try {
        const v = this._v2.copy(cp).project(this.camera);
        const sw = window.innerWidth, sh = window.innerHeight;
        this.hud.floatWord('PERFECT', (v.x * 0.5 + 0.5) * sw, (-v.y * 0.5 + 0.5) * sh - 52, 'perfect');
      } catch (e) { /* projection is cosmetic only */ }
    }
    this._addEmber(perfect ? 24 * PERFECT_EMBER_MULT : 24);
    // boss recoils, posture surges (KNEEL oath may cap the posture gain); PERFECT doubles the posture surge
    if (b.state !== 'dead') {
      b.postureTimer = 0;
      if (b.state !== 'stagger' && b.state !== 'stunned') {
        // PERFECT: x2 the parry posture (30 -> 60 under the KNEEL oath, 50 -> 100 without it) and never less than a full break
        const gain = perfect ? Math.max(this._parryPostureGain() * PERFECT_POSTURE_MULT, b.postureMax) : this._parryPostureGain();
        b.posture = Math.min(b.postureMax, b.posture + gain);
      }
      if (b.posture >= b.postureMax) {
        this.enterBossStagger();
      } else {
        this.setBossState('recover', 0.6);
        this.effects.sparks(new THREE.Vector3(b.pos.x, 3.0, b.pos.z), { count: 16, color: 0xffd27a, speed: 7, life: 0.4, size: 0.22, up: 1 });
      }
    }
    if (perfect) this.announce('PERFECT PARRY', 'COUNTER ×2 · J', 'gold', 1.05, true, true);
    else this.announce('PARRY', '', 'gold', 0.95, true, true);
  }

  /** P2-1 hook: KNEEL oath intact -> parry posture +30 instead of +50. */
  _parryPostureGain() { return this._oathIntact('KNEEL') ? 30 : 50; }

  // ================================================================ boss AI
  chooseBossAttack() {
    const b = this.boss, p = this.player;
    const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    const opts = [];
    if (d < 5.8) opts.push(['sweep', 3.0]);
    if (d < 10.5) opts.push(['slam', 3.0]);
    opts.push(['charge', d > 3.8 ? 2.6 : 1.0]);
    if (b.phase === 2 && d < 7.0) opts.push(['whirl', b.lastAttack === 'whirl' ? 0 : 3.4]);
    // v3 P1-2: phase-2 adds exactly one new move (the chained sweep) plus a delayed slam variant
    if (b.phase === 2 && d < 5.8) opts.push(['sweep_double', 2.8]);
    if (b.phase === 2 && d < 10.5) opts.push(['slam_delayed', 2.0]);
    let pool = opts.filter((o) => o[0] !== b.lastAttack && o[1] > 0);
    if (!pool.length) pool = opts.filter((o) => o[1] > 0);
    let total = 0; for (const o of pool) total += o[1];
    let r = Math.random() * total, pickName = pool[0][0];
    for (const o of pool) { r -= o[1]; if (r <= 0) { pickName = o[0]; break; } }
    b.lastAttack = pickName;
    const p2 = b.phase === 2;
    this.doubleStage = 0; b.slamDelayed = false;
    if (pickName === 'sweep') {
      this.setBossState('sweep_tele', p2 ? 0.6 : 0.72);
      this.audio.telegraph('sweep');
      this.lastAction = 'boss_sweep_telegraph';
    } else if (pickName === 'sweep_double') {
      this.setBossState('sweep_tele', 0.55);
      this.audio.telegraph('sweep');
      this.lastAction = 'boss_sweep_telegraph';
    } else if (pickName === 'slam') {
      let dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z; const dd = Math.hypot(dx, dz) || 1;
      const reach = Math.min(dd + 0.4, 6.5);
      b.atkPoint.set(b.pos.x + dx / dd * reach, 0, b.pos.z + dz / dd * reach);
      this.setBossState('slam_tele', p2 ? 0.72 : 0.9);
      this.audio.telegraph('slam');
      this.lastAction = 'boss_slam_telegraph';
    } else if (pickName === 'slam_delayed') {
      let dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z; const dd = Math.hypot(dx, dz) || 1;
      const reach = Math.min(dd + 0.4, 6.5);
      b.atkPoint.set(b.pos.x + dx / dd * reach, 0, b.pos.z + dz / dd * reach);
      b.slamDelayed = true;
      this.setBossState('slam_tele', 0.72);
      this.audio.telegraph('slam');
      this.lastAction = 'boss_slam_telegraph';
    } else if (pickName === 'charge') {
      const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, dd = Math.hypot(dx, dz) || 1;
      b.atkDir.set(dx / dd, 0, dz / dd);
      b.chargeLocked = false;
      b.yaw = Math.atan2(dx, dz);
      this.setBossState('charge_tele', p2 ? 0.56 : 0.7);
      this.audio.telegraph('charge');
      this.lastAction = 'boss_charge_telegraph';
    } else {
      this.setBossState('whirl_tele', 0.9);
      this.audio.telegraph('whirl');
      this.lastAction = 'boss_whirl_telegraph';
    }
  }

  moveBoss(dx, dz) {
    const b = this.boss, arena = this.arena;
    b.pos.x += dx; b.pos.z += dz;
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const min = pl.colliderR + 1.35;
      const ex = b.pos.x - pl.x, ez = b.pos.z - pl.z, d = Math.hypot(ex, ez);
      if (d < min) {
        if (d < 1e-4) { b.pos.x += min; }
        else { b.pos.x += ex / d * (min - d); b.pos.z += ez / d * (min - d); }
      }
    }
    // the warden simply tramples crates & barrels in its path
    for (const c of arena.crates) {
      if (c.alive && Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 1.4 + c.colliderR) {
        const ex = c.x - b.pos.x, ez = c.z - b.pos.z, l = Math.hypot(ex, ez) || 1;
        arena.breakCrate(c, { x: ex / l, z: ez / l });
      }
    }
    const r = Math.hypot(b.pos.x, b.pos.z);
    if (r > 15.4) { b.pos.x *= 15.4 / r; b.pos.z *= 15.4 / r; }
  }

  resolveSweepHit() {
    const b = this.boss, p = this.player, arena = this.arena;
    this.audio.swing(true);
    this.effects.slash({ x: b.pos.x, y: 1.9, z: b.pos.z, yaw: b.yaw, size: 11.0, dur: 0.24, color: 0xffb070, tilt: 0, sweep: 0.85, opacity: 0.95 });
    this.effects.dust(new THREE.Vector3(b.pos.x + Math.sin(b.yaw) * 3.4, 0.3, b.pos.z + Math.cos(b.yaw) * 3.4), { count: 10, spread: 1.4, up: 0.8, size: 1.6, life: 0.7, alpha: 0.3, speed: 3 });
    // player
    const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z, d = Math.hypot(dx, dz);
    // v3.1 Practice Beats: the PARRY lesson uses a slow, light training sweep (8 dmg, parryable, no hall damage)
    if (this.tutorial.active && this.tutorial.step === 3) {
      if (d < 5.6 && Math.abs(angleDelta(Math.atan2(dx, dz), b.yaw)) < 1.32) {
        this.bossAttackPlayer(8, { x: dx / (d || 1), z: dz / (d || 1) }, 0.18, { parryable: true, source: 'tutorial' });
      }
      return;
    }
    if (d < 5.4 && Math.abs(angleDelta(Math.atan2(dx, dz), b.yaw)) < 1.32) {
      // ---- sword damage (COUNT oath intact: x1.1 -> 22->24, 28->31, 32->35, 18->20)
      this.bossAttackPlayer(this._swordDmg(22), { x: dx / (d || 1), z: dz / (d || 1) }, 0.35, { parryable: true, source: 'sweep' });
    }
    // environment in the arc
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const ddx = pl.x - b.pos.x, ddz = pl.z - b.pos.z, dd = Math.hypot(ddx, ddz);
      if (dd < 5.6 && Math.abs(angleDelta(Math.atan2(ddx, ddz), b.yaw)) < 1.4) arena.damagePillar(pl, 1, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const ddx = c.x - b.pos.x, ddz = c.z - b.pos.z, dd = Math.hypot(ddx, ddz);
      if (dd < 5.6 && Math.abs(angleDelta(Math.atan2(ddx, ddz), b.yaw)) < 1.4) arena.breakCrate(c, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const ddx = bz.x0 - b.pos.x, ddz = bz.z0 - b.pos.z, dd = Math.hypot(ddx, ddz);
      if (dd < 5.6 && Math.abs(angleDelta(Math.atan2(ddx, ddz), b.yaw)) < 1.4) arena.toppleBrazier(bz, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
  }

  resolveSlamImpact() {
    const b = this.boss, p = this.player, arena = this.arena;
    const ix = b.atkPoint.x, iz = b.atkPoint.z;
    this.audio.slam();
    this.effects.shockwave({ x: ix, z: iz, r0: 1.6, r1: 9.2, dur: 0.62, color: 0xffb066, opacity: 1 });
    this.effects.shockwave({ x: ix, z: iz, r0: 0.6, r1: 3.2, dur: 0.35, color: 0xffe0b0, opacity: 0.9 });
    this.effects.dust(new THREE.Vector3(ix, 0.3, iz), { count: 20, spread: 2.0, up: 1.8, size: 2.8, life: 1.1, alpha: 0.5, speed: 5 });
    this.effects.sparks(new THREE.Vector3(ix, 0.4, iz), { count: 26, color: 0xffc46a, speed: 9, life: 0.5, size: 0.24, up: 3.5 });
    this.effects.glow(new THREE.Vector3(ix, 0.8, iz), { size: 7, life: 0.3, color: 0xffc880, o0: 0.9 });
    this.effects.shake(0.55);
    this.hitstop = Math.max(this.hitstop, 0.035);
    this.lastAction = 'boss_slam';
    // direct hit
    const dx = p.pos.x - ix, dz = p.pos.z - iz, d = Math.hypot(dx, dz);
    this._kickSquash(this.bossRig, 0.055);
    if (d < 2.65) {
      this.bossAttackPlayer(this._swordDmg(28), { x: dx / (d || 1), z: dz / (d || 1) }, 0.5, { parryable: true, source: 'slam' });
    }
    // environment around impact
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const ddx = pl.x - ix, ddz = pl.z - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 2.75) arena.damagePillar(pl, 1, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const c of arena.crates) {
      if (!c.alive) continue;
      const ddx = c.x - ix, ddz = c.z - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 2.9) arena.breakCrate(c, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    for (const bz of arena.braziers) {
      if (bz.state !== 'upright') continue;
      const ddx = bz.x0 - ix, ddz = bz.z0 - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 2.7) arena.toppleBrazier(bz, { x: ddx / (dd || 1), z: ddz / (dd || 1) });
    }
    // expanding shockwave — blocked by intact pillars
    const blocks = [];
    for (const pl of arena.pillars) {
      if (!pl.intact) continue;
      const ddx = pl.x - ix, ddz = pl.z - iz, dd = Math.hypot(ddx, ddz);
      if (dd < 8.6 && dd > 0.5) blocks.push({ pillar: pl, dist: dd, ang: Math.atan2(ddx, ddz), half: Math.atan2(1.05, dd) + 0.06, triggered: false });
    }
    b.wave = { x: ix, z: iz, r: 2.2, maxR: 9.2, speed: 11.5, hit: false, blocked: false, blocks };
  }

  updateWave(dt) {
    const w = this.boss.wave;
    if (!w) return;
    w.r += w.speed * dt;
    for (const bl of w.blocks) {
      if (!bl.triggered && w.r >= bl.dist) {
        bl.triggered = true;
        const dx = bl.pillar.x - w.x, dz = bl.pillar.z - w.z, l = Math.hypot(dx, dz) || 1;
        this.arena.damagePillar(bl.pillar, 1, { x: dx / l, z: dz / l });
      }
    }
    const p = this.player;
    const pd = Math.hypot(p.pos.x - w.x, p.pos.z - w.z);
    if (!w.hit && Math.abs(pd - w.r) < 0.9 && p.y < 0.9) {
      let blocked = false;
      const pa = Math.atan2(p.pos.x - w.x, p.pos.z - w.z);
      for (const bl of w.blocks) {
        if (bl.triggered && bl.pillar.intact && pd > bl.dist && Math.abs(angleDelta(pa, bl.ang)) < bl.half) { blocked = true; break; }
      }
      if (blocked) {
        w.hit = true; w.blocked = true;
        this.counters.blockedCount++;
        this.lastAction = 'shockwave_blocked';
        this.effects.dust(new THREE.Vector3(p.pos.x, 0.6, p.pos.z), { count: 4, spread: 0.4, up: 0.7, size: 1.0, life: 0.6, alpha: 0.35, color: 0x9a9080 });
      } else {
        const res = this.bossAttackPlayer(16, { x: (p.pos.x - w.x) / (pd || 1), z: (p.pos.z - w.z) / (pd || 1) }, 0.35, { parryable: false, source: 'shockwave' });
        if (res !== 'dodged') w.hit = true;
      }
    }
    if (w.r >= w.maxR) this.boss.wave = null;
  }

  // ================================================================ v4.1 PARRY-WINDOW GLINT
  /** Seconds until the Warden's next *parryable* strike actually lands, or -1 when none is coming
   *  (charge / whirl / shockwave / chimneys are not parryable → no glint, the tell stays honest). */
  _parryStrikeIn(b) {
    switch (b.state) {
      case 'sweep_tele': return b.slamDelayed ? -1 : (b.stateDur - b.stateT) + 0.07;   // sweep_hit lands 0.07 s in
      case 'sweep2_tele': return (b.stateDur - b.stateT) + 0.07;
      case 'slam_tele': return b.slamDelayed ? -1 : (b.stateDur - b.stateT);            // delayed slam lands after slam_hold
      case 'slam_hold': return b.stateDur - b.stateT;
      default: return -1;
    }
  }

  /** Fires the cross glint on the greatsword blade + chest rune once per telegraph, PARRY_GLINT_LEAD before impact. */
  _updateParryGlint(dt) {
    const pg = this.parryGlint;
    if (pg.active) { pg.t += dt; if (pg.t >= pg.dur) pg.active = false; }
    const b = this.boss;
    if (b.state === 'dead') return;
    const rem = this._parryStrikeIn(b);
    if (b.glintFired || rem < 0 || rem > PARRY_GLINT_LEAD) return;
    b.glintFired = true;
    this._fireParryGlint(rem);
  }

  _fireParryGlint(rem) {
    const b = this.boss, rig = this.bossRig;
    if (!rig || !rig.attached) return null;
    rig.root.updateMatrixWorld(true);
    // blade point: 42 % down the greatsword line measured on the GLB (hilt → planted tip), taken through the
    // mounted model's own matrix so it rides every swing / coil; chest point: the ember sigil on the breastplate
    // (v4.2: `modelHilt/modelTip` are the raw model-space line — localToWorld already adds the footY lift)
    const sl = rig.swordLine || { hilt: [0, 0.5, 0.4], tip: [0, -1, 0.5] };
    const sh = sl.modelHilt || sl.hilt, st = sl.modelTip || sl.tip;
    const blade = new THREE.Vector3(
      sh[0] + (st[0] - sh[0]) * 0.42,
      sh[1] + (st[1] - sh[1]) * 0.42,
      sh[2] + (st[2] - sh[2]) * 0.42);
    if (rig.model) rig.model.localToWorld(blade); else rig.sword.getWorldPosition(blade);
    const chest = rig.coreGlow.getWorldPosition(new THREE.Vector3());
    // ① sharp cross glint: long cold-white flare on the greatsword blade, gold echo inside it, cool diamond on the chest rune
    this.effects.glint(blade, { size: 3.3, life: 0.20, color: 0xe6f3ff, o0: 0.95, rot: 0.05 });
    this.effects.glint(blade, { size: 2.0, life: 0.20, color: 0xffd98a, o0: 0.80, rot: -0.18 });
    this.effects.glint(chest, { size: 1.7, life: 0.18, color: 0xbfe4ff, o0: 0.82, rot: Math.PI / 4 });
    // ② cold + gold spark flicker (never a wide blob — the silhouette stays readable)
    this.effects.sparks(blade, { count: 10, color: 0xcfe8ff, speed: 5.5, life: 0.22, size: 0.15, gravity: 4, up: 1.2 });
    this.effects.sparks(blade, { count: 8, color: 0xffd27a, speed: 4.6, life: 0.24, size: 0.14, gravity: 4, up: 1.0 });
    this.effects.glow(chest, { size: 0.9, life: 0.14, color: 0xcfe6ff, o0: 0.22 });
    this.parryGlint = {
      active: true, t: 0, dur: 0.20, kind: b.state, stateDur: +b.stateDur.toFixed(2), lead: +rem.toFixed(3),
      x: +blade.x.toFixed(2), y: +blade.y.toFixed(2), z: +blade.z.toFixed(2),
      chest: [+chest.x.toFixed(2), +chest.y.toFixed(2), +chest.z.toFixed(2)],
    };
    this.parryGlintCount++;
    return this.parryGlint;
  }

  updateBoss(dt) {
    const b = this.boss, p = this.player, arena = this.arena;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 9);
    if (b.state === 'dead') {
      b.stateT += dt;
      return;
    }
    b.stateT += dt;
    // v4.2 hit-reaction timers: recoil impulse + kneel buckle overlay
    if (b.reelT < b.reelDur) b.reelT = Math.min(b.reelDur, b.reelT + dt);
    if (b.kneelT < b.kneelDur) b.kneelT = Math.min(b.kneelDur, b.kneelT + dt);
    if (b.state === 'phase_shift') { this._updatePhaseShift(dt); return; }
    this._updateParryGlint(dt);      // v4.1: pre-strike tell (before the state switch so it uses the telegraph state)
    if (b.state === 'last_stand') {
      if (b.stateT >= b.stateDur) {
        b.hp = 120; b.posture = 0;
        this.setBossState('idle', 0); b.cooldown = 0.8;
        this.audio.setMusicState('p2');
        this.effects.shockwave({ x: b.pos.x, z: b.pos.z, r0: 0.8, r1: 9, dur: 0.7, color: 0xff7a2a, opacity: 1 });
        this.effects.embers(new THREE.Vector3(b.pos.x, 2.4, b.pos.z), { count: 34, spread: 1.4, up: 4.0, size: 0.24, life: 1.1 });
      }
      return;
    }
    // posture regen when left alone
    if (b.state !== 'stagger' && b.state !== 'stunned') {
      b.postureTimer += dt;
      if (b.postureTimer > 3.5 && b.posture > 0) b.posture = Math.max(0, b.posture - 7 * dt);
    }
    // ---- burning (fire zones hurt the warden too; BURN oath halves this)
    const zone = arena.fireAt(b.pos.x, b.pos.z, 0.85);
    if (zone) {
      b.burning = true;
      b.hp = Math.max(0, b.hp - this._fireZoneDps() * dt);
      b.postureTimer = 0;
      if (b.state !== 'stagger' && b.state !== 'stunned') {
        b.posture = Math.min(b.postureMax, b.posture + this._fireZonePosture() * dt);
        if (b.posture >= b.postureMax) this.enterBossStagger();
      }
      b.burnEmberAcc += dt;
      if (b.burnEmberAcc > 0.1) {
        b.burnEmberAcc = 0;
        this.effects.embers(new THREE.Vector3(b.pos.x, 0.6 + Math.random() * 2.4, b.pos.z), { count: 2, spread: 1.1, up: 2.4, size: 0.24, life: 0.9 });
      }
      b.burnTickT += dt;
      if (b.burnTickT > 0.45) {
        b.burnTickT = 0;
        this._addEmber(2, true);
        this.audio.burnTick();
        if (!['player_hit', 'parry', 'pillar_redirect', 'boss_hit', 'stagger'].includes(this.lastAction)) this.lastAction = 'burn_tick';
      }
      if (b.hp <= 0) { if (!this._tryLastStand()) this.killBoss(); return; }
      if (b.phase === 1 && b.hp <= b.maxHp * 0.5) { this.enterPhase2(); return; }
      if (b.state === 'dead') return;
    } else {
      b.burning = false;
    }

    const dxp = p.pos.x - b.pos.x, dzp = p.pos.z - b.pos.z;
    const distP = Math.hypot(dxp, dzp) || 1;
    const p2 = b.phase === 2;
    b.moveAmt = damp(b.moveAmt, 0, 6, dt);

    switch (b.state) {
      case 'idle': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), p2 ? 3.0 : 2.2, dt);
        b.cooldown -= dt;
        if (distP > 4.6 && !this.over) {
          const sp = p2 ? 2.7 : 1.9;
          this.moveBoss(dxp / distP * sp * dt, dzp / distP * sp * dt);
          b.walkPhase += dt * sp * 2.4;
          b.moveAmt = 1;
        }
        if (b.cooldown <= 0 && distP < 12.5 && !this.over && !p.dead) this.chooseBossAttack();
        break;
      }
      case 'sweep_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), 1.6, dt);
        if (b.stateT >= b.stateDur) { this.setBossState('sweep_hit', 0.3); }
        break;
      }
      case 'sweep_hit': {
        if (!b.hitApplied && b.stateT >= 0.07) { b.hitApplied = true; this.resolveSweepHit(); if (b.state === 'dead') return; }
        if (b.stateT >= b.stateDur) {
          if (b.lastAttack === 'sweep_double' && this.doubleStage === 0) {
            this.doubleStage = 1;
            this.setBossState('sweep2_tele', 0.35);
            this.audio.telegraph('sweep');
          } else {
            this.setBossState('recover', this._recoverDur(p2 ? 0.55 : 0.78));
          }
        }
        break;
      }
      case 'sweep2_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), 3.2, dt);
        if (b.stateT >= b.stateDur) { this.setBossState('sweep_hit', 0.3); }
        break;
      }
      case 'slam_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(b.atkPoint.x - b.pos.x, b.atkPoint.z - b.pos.z), 1.5, dt);
        if (b.stateT < b.stateDur - 0.22) {
          let dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z; const dd = Math.hypot(dx, dz) || 1;
          const reach = Math.min(dd + 0.3, 6.5);
          b.atkPoint.x = damp(b.atkPoint.x, b.pos.x + dx / dd * reach, 7, dt);
          b.atkPoint.z = damp(b.atkPoint.z, b.pos.z + dz / dd * reach, 7, dt);
        }
        if (b.stateT >= b.stateDur) {
          if (b.slamDelayed) { this.setBossState('slam_hold', 0.35); }
          else { this.setBossState('slam_hit', 0.45); this.resolveSlamImpact(); if (b.state === 'dead') return; }
        }
        break;
      }
      case 'slam_hold': {
        // v3: the delayed slam hangs at the apex for 0.35 s before it lands
        if (b.stateT >= b.stateDur) { this.setBossState('slam_hit', 0.45); this.resolveSlamImpact(); if (b.state === 'dead') return; }
        break;
      }
      case 'slam_hit': {
        if (b.stateT >= b.stateDur) this.setBossState('recover', this._recoverDur(p2 ? 0.8 : 1.05));
        break;
      }
      case 'charge_tele': {
        if (!b.chargeLocked && b.stateT < b.stateDur * 0.55) {
          const want = Math.atan2(dxp, dzp);
          b.yaw = dampAngle(b.yaw, want, 2.4, dt);
          b.atkDir.set(Math.sin(b.yaw), 0, Math.cos(b.yaw));
        } else {
          b.yaw = Math.atan2(b.atkDir.x, b.atkDir.z);
        }
        if (b.stateT >= b.stateDur) {
          this.setBossState('charge_go', 0);
          this.audio.chargeGo();
          this.lastAction = 'boss_charge';
        }
        break;
      }
      case 'charge_go': {
        const speed = p2 ? 19 : 17;
        const step = speed * dt;
        b.pos.x += b.atkDir.x * step; b.pos.z += b.atkDir.z * step;
        b.chargeDist += step;
        b.walkPhase += dt * 22;
        // --- intact pillar in the path → the warden breaks ITSELF against it
        let hitPillar = null;
        for (const pl of arena.pillars) {
          if (!pl.intact) continue;
          const ddx = pl.x - b.pos.x, ddz = pl.z - b.pos.z;
          if (Math.hypot(ddx, ddz) < 1.35 + pl.colliderR + 0.2 && (ddx * b.atkDir.x + ddz * b.atkDir.z) > -0.6) { hitPillar = pl; break; }
        }
        if (hitPillar) {
          // snap boss to the collision spot so it visually slams the pillar
          const back = 1.35 + hitPillar.colliderR;
          b.pos.x = hitPillar.x - b.atkDir.x * back; b.pos.z = hitPillar.z - b.atkDir.z * back;
          arena.shatterPillar(hitPillar, b.atkDir);
          this.effects.shake(0.8);
          this.audio.pillarRedirect();
          this.hitstop = Math.max(this.hitstop, 0.09);
          // self-inflicted damage (v3: 45 -> 30, stun 3.0 -> 2.2 s)
          this.damageBoss(PILLAR_REDIRECT_DMG, 0, 'pillar_redirect');
          if (b.state === 'dead') return;
          if (b.state === 'phase_shift') return;
          this._addEmber(15);
          b.wave = null;
          this.setBossState('stunned', PILLAR_STUN_DUR);
          this.lastAction = 'pillar_redirect';
          this.effects.sparks(new THREE.Vector3(b.pos.x, 4.6, b.pos.z), { count: 26, color: 0xffd27a, speed: 8, life: 0.6, size: 0.24, up: 2 });
          this.announce('PILLAR REDIRECT', '', 'gold', 1.9, true, true);
          if (this.bark) this.bark('B2');
          return;
        }
        // --- CARD 05: a rubble mound in the charge lane trips the Warden (1.0 s stumble, self damage 15)
        const rub = arena.rubbleAt ? arena.rubbleAt(b.pos.x, b.pos.z, 0.9) : null;
        if (rub && !b.rubbleStumbled) {
          b.rubbleStumbled = true;
          this.effects.shake(0.6);
          this.effects.dust(new THREE.Vector3(b.pos.x, 0.6, b.pos.z), { count: 14, spread: 1.4, up: 1.4, size: 2.2, life: 1.0, alpha: 0.45, speed: 4 });
          this.audio.slam();
          this.counters.rubbleStumbleCount = (this.counters.rubbleStumbleCount || 0) + 1;
          this.damageBoss(15, 0, 'rubble_stumble');
          if (b.state === 'dead' || b.state === 'phase_shift') return;
          this.setBossState('stunned', 1.0);
          this.lastAction = 'rubble_stumble';
          return;
        }
        // --- crates & braziers in the path
        for (const c of arena.crates) {
          if (c.alive && Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 1.5 + c.colliderR) arena.breakCrate(c, b.atkDir);
        }
        for (const bz of arena.braziers) {
          if (bz.state === 'upright' && Math.hypot(bz.x0 - b.pos.x, bz.z0 - b.pos.z) < 1.5 + 0.7) arena.toppleBrazier(bz, b.atkDir);
        }
        // --- player in the path
        if (!b.chargeHitPlayer && distP < 1.55 + PLAYER_R + 0.35) {
          const res = this.bossAttackPlayer(this._swordDmg(32), b.atkDir, 0.9, { parryable: false, source: 'charge', heavyKnock: true });
          if (res === 'hit') {
            b.chargeHitPlayer = true;
            this.setBossState('recover', 0.95);
            this.effects.dust(new THREE.Vector3(b.pos.x, 0.4, b.pos.z), { count: 10, spread: 1.2, up: 1.0, size: 2.0, life: 0.8, alpha: 0.4, speed: 3 });
            return;
          }
        }
        // --- wall / arena edge / max distance
        const rad = Math.hypot(b.pos.x, b.pos.z);
        if (rad > 15.6) {
          b.pos.x *= 15.6 / rad; b.pos.z *= 15.6 / rad;
          this.effects.dust(new THREE.Vector3(b.pos.x, 1.0, b.pos.z), { count: 16, spread: 1.6, up: 2.0, size: 2.8, life: 1.0, alpha: 0.45, speed: 4 });
          this.effects.shake(0.5);
          this.audio.slam();
          this.setBossState('recover', 0.95);
          this.lastAction = 'boss_charge_wall';
          return;
        }
        if (b.chargeDist > 15 || b.stateT > 1.3) this.setBossState('recover', 0.9);
        break;
      }
      case 'whirl_tele': {
        b.yaw = dampAngle(b.yaw, Math.atan2(dxp, dzp), 1.2, dt);
        if (b.stateT >= b.stateDur) {
          this.setBossState('whirl_spin', 2.0);
          this.audio.roar();
          this.lastAction = 'boss_whirl';
          // sweep environment once at spin start
          for (const pl of arena.pillars) {
            if (pl.intact && Math.hypot(pl.x - b.pos.x, pl.z - b.pos.z) < 4.7) {
              const ddx = pl.x - b.pos.x, ddz = pl.z - b.pos.z, dd = Math.hypot(ddx, ddz) || 1;
              arena.damagePillar(pl, 1, { x: ddx / dd, z: ddz / dd });
            }
          }
          for (const c of arena.crates) {
            if (c.alive && Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 4.4) {
              const ddx = c.x - b.pos.x, ddz = c.z - b.pos.z, dd = Math.hypot(ddx, ddz) || 1;
              arena.breakCrate(c, { x: ddx / dd, z: ddz / dd });
            }
          }
          for (const bz of arena.braziers) {
            if (bz.state === 'upright' && Math.hypot(bz.x0 - b.pos.x, bz.z0 - b.pos.z) < 4.5) {
              const ddx = bz.x0 - b.pos.x, ddz = bz.z0 - b.pos.z, dd = Math.hypot(ddx, ddz) || 1;
              arena.toppleBrazier(bz, { x: ddx / dd, z: ddz / dd });
            }
          }
        }
        break;
      }
      case 'whirl_spin': {
        b.yaw += 10.5 * dt;
        // drift toward the player
        if (distP > 1.8) this.moveBoss(dxp / distP * 1.3 * dt, dzp / distP * 1.3 * dt);
        b.walkPhase += dt * 8;
        // fire ring embers
        b.whirlEmberAcc += dt;
        while (b.whirlEmberAcc > 0.035) {
          b.whirlEmberAcc -= 0.035;
          const a = Math.random() * TAU, rr = 4.0 + Math.random() * 0.5;
          this.effects.embers(new THREE.Vector3(b.pos.x + Math.cos(a) * rr, 0.4 + Math.random() * 0.8, b.pos.z + Math.sin(a) * rr), { count: 1, spread: 0.2, up: 1.8, size: 0.22, life: 0.6, color: 0xff7a2a });
        }
        // damage ticks
        b.whirlTick += dt;
        if (b.whirlTick >= 0.55) {
          b.whirlTick = 0;
          if (distP < 4.35) this.bossAttackPlayer(this._swordDmg(18), { x: dxp / distP, z: dzp / distP }, 0.45, { parryable: false, source: 'whirl' });
        }
        if (b.stateT >= b.stateDur) { this.setBossState('recover', 1.15); }
        break;
      }
      case 'recover': {
        if (b.stateT >= b.stateDur) { this.setBossState('idle', 0); b.cooldown = this._recoverDur(b.phase === 2 ? 0.35 : 0.7); }
        break;
      }
      case 'stagger': {
        if (b.stateT >= b.stateDur) { this.setBossState('idle', 0); b.posture = 0; b.cooldown = 0.45; }
        break;
      }
      case 'stunned': {
        if (b.stateT >= b.stateDur) { this.setBossState('idle', 0); b.cooldown = 0.55; }
        break;
      }
      default: break;
    }
  }

  // ================================================================ player update
  updatePlayer(dt) {
    const p = this.player, b = this.boss, arena = this.arena;
    p.stateT += dt;
    if (p.bufferT > 0) { p.bufferT -= dt; if (p.bufferT <= 0) p.buffer = null; }
    if (p.flashT > 0) p.flashT = Math.max(0, p.flashT - dt);
    if (p.speedBoost > 0) p.speedBoost = Math.max(0, p.speedBoost - dt);
    // v2 timers: skill cooldowns, roll-slash window, chain window
    if (p.cdE > 0) p.cdE = Math.max(0, p.cdE - dt);
    if (p.cdQ > 0) p.cdQ = Math.max(0, p.cdQ - dt);
    if (p.rollSlashWindow > 0) p.rollSlashWindow = Math.max(0, p.rollSlashWindow - dt);
    if (p.chainT > 0) { p.chainT -= dt; if (p.chainT <= 0) { p.chainT = 0; p.chainFrom = null; } }
    // v4 timers: perfect-dodge window / flash / counter-step window
    if (p.counterWindow > 0) { p.counterWindow = Math.max(0, p.counterWindow - dt); if (p.counterWindow === 0) p.lastAction = p.lastAction === 'perfect_dodge' ? 'counter_expired' : p.lastAction; }
    if (p.perfectDodgeT > 0) p.perfectDodgeT = Math.max(0, p.perfectDodgeT - dt);
    if (p.perfectFlashT > 0) p.perfectFlashT = Math.max(0, p.perfectFlashT - dt);
    if (p.perfectCounterT > 0) p.perfectCounterT = Math.max(0, p.perfectCounterT - dt);
    // stamina regen
    if (p.staminaDelay > 0) p.staminaDelay -= dt;
    else if (p.stamina < p.maxStamina && p.state !== 'dead') p.stamina = Math.min(p.maxStamina, p.stamina + 34 * dt);

    p.iframe = false;

    switch (p.state) {
      case 'idle':
      case 'run': {
        const mv = this._moveVector();
        const speed = PLAYER_SPEED * (this.lockOn ? 0.95 : 1.0) * (p.speedBoost > 0 ? 1.26 : 1);
        const moving = Math.hypot(mv.x, mv.z) > 0.08;
        // v3.1 weight physics: quick acceleration but never a teleport; releasing the stick glides to a stop
        const lam = moving ? 18 : 9.5;
        p.velX = damp(p.velX, mv.x * speed, lam, dt);
        p.velZ = damp(p.velZ, mv.z * speed, lam, dt);
        p.pos.x += p.velX * dt; p.pos.z += p.velZ * dt;
        const prevYaw = p.yaw;
        if (moving) {
          p.state = 'run';
          p.yaw = dampAngle(p.yaw, Math.atan2(mv.x, mv.z), p.speedBoost > 0 ? 9 : 11.5, dt);
          p.stepT += dt * Math.hypot(p.velX, p.velZ);
          if (p.stepT > 2.05) { p.stepT = 0; this.audio.step(); }
        } else {
          p.state = 'idle';
          if (this.lockOn && b.state !== 'dead') p.yaw = dampAngle(p.yaw, Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z), 8, dt);
        }
        // v3.1 banking: turn rate and lateral slip tilt the whole body into the move (roll / lean)
        const dYaw = angleDelta(p.yaw, prevYaw);
        p.turnRate = damp(p.turnRate, dYaw / Math.max(dt, 1e-4), 10, dt);
        const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
        const lat = fx * p.velZ - fz * p.velX;
        const spdNow = Math.hypot(p.velX, p.velZ);
        const bk = clamp(spdNow / (PLAYER_SPEED * 0.9), 0, 1);
        p.bank = damp(p.bank, clamp(lat * 0.055 - p.turnRate * 0.12, -0.42, 0.42) * bk, 7, dt);
        this._tryConsumeBuffer();
        break;
      }
      case 'quickstep': {
        // snap accel → long ease-out slide (integral ≈ 4.3 m over 0.34 s)
        const k = clamp(p.stateT / p.dur, 0, 1);
        const sp = 34.0 * Math.exp(-3.2 * k);      // initial burst 34 m/s → ∫ ≈ 3.47 m over 0.34 s
        p.pos.x += p.quickDir.x * sp * dt; p.pos.z += p.quickDir.z * sp * dt;
        p.dashDist += sp * dt;
        p.iframe = p.stateT >= 0.03 && p.stateT <= 0.24;
        p.ghostT += dt;
        if (p.ghostT >= 0.055 && p.ghostN < 5) {
          p.ghostT = 0;
          p.ghostN++;
          this._spawnAfterimage(0xc98038, 0.28, 0.24);
          this.effects.dust(new THREE.Vector3(p.pos.x - p.quickDir.x * 0.3, 0.1, p.pos.z - p.quickDir.z * 0.3), { count: 2, spread: 0.18, up: 0.28, size: 0.62, life: 0.42, alpha: 0.26, dir: p.quickDir, speed: 1.6 });
        }
        for (const c of arena.crates) {
          if (c.alive && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < c.colliderR + 0.5) arena.breakCrate(c, p.quickDir);
        }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0; p.y = 0;
          p.rollSlashWindow = ROLL_SLASH_WINDOW;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'roll': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        const sp = 9.0 * (1 - 0.55 * k);
        p.pos.x += p.rollDir.x * sp * dt; p.pos.z += p.rollDir.z * sp * dt;
        p.iframe = p.stateT >= 0.05 && p.stateT <= 0.30;
        p.ghostT += dt;
        if (p.ghostT >= 0.04 && p.stateT < 0.30) {
          p.ghostT = 0;
          this._spawnAfterimage(p.dodgeKind === 'roll' ? 0xa89878 : 0xc98038, 0.28, 0.2);
          this.effects.dust(new THREE.Vector3(p.pos.x - p.rollDir.x * 0.25, 0.1, p.pos.z - p.rollDir.z * 0.25), { count: 2, spread: 0.2, up: 0.32, size: 0.66, life: 0.45, alpha: 0.26, dir: p.rollDir, speed: 1.3 });
        }
        // rolling smashes crates/barrels and knocks braziers over
        for (const c of arena.crates) {
          if (c.alive && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < c.colliderR + 0.55) {
            arena.breakCrate(c, p.rollDir);
          }
        }
        for (const bz of arena.braziers) {
          if (bz.state === 'upright' && Math.hypot(bz.x0 - p.pos.x, bz.z0 - p.pos.z) < 0.55 + 0.62) {
            arena.toppleBrazier(bz, p.rollDir);
          }
        }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0; p.y = 0;
          p.rollSlashWindow = ROLL_SLASH_WINDOW;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'attack': {
        if (!p.attackHitDone && p.stateT >= p.hitTime) {
          p.attackHitDone = true;
          this.resolveMelee(false, p.attackIndex);
        }
        // combo chaining from buffer
        if (p.buffer && p.buffer.type === 'light' && p.stateT >= p.hitTime + 0.05) {
          if (p.attackIndex < 3) { this.startLight(p.attackIndex + 1); break; }
          if (p.stateT >= p.hitTime + 0.18) { this.startLight(1); break; }
        }
        if (p.buffer && p.buffer.type === 'heavy' && p.stateT >= p.hitTime + 0.05) { if (p.attackIndex >= 3) this.startSunder(); else this.startThrust(); break; }
        if (p.buffer && p.buffer.type === 'parry' && p.stateT >= p.hitTime + 0.12) { this.startParry(); break; }
        // v3: E / Q buffer (0.2 s) fires as soon as the swing can be released
        if (p.buffer && (p.buffer.type === 'cinder' || p.buffer.type === 'lance') && p.stateT >= p.hitTime + 0.05) {
          const bt = p.buffer.type; p.buffer = null; p.bufferT = 0; p.state = 'idle'; p.stateT = 0; p.attackHitDone = true;
          if (bt === 'cinder') this.tryCinder(); else this.tryLance();
          break;
        }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0; p.combo = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'heavy': {
        if (!p.attackHitDone && p.stateT >= p.hitTime) {
          p.attackHitDone = true;
          this.resolveMelee(true, 0);
        }
        if (p.buffer && p.buffer.type === 'light' && p.stateT >= p.hitTime + 0.1) { this.startLight(1); break; }
        if (p.stateT >= p.dur) {
          p.state = 'idle'; p.stateT = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'parry': {
        p.parryActive = p.stateT >= 0.03 && p.stateT <= p.parryWindow;
        if (p.stateT >= p.dur) {
          p.parryActive = false; p.state = 'idle'; p.stateT = 0;
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'parry_success': {
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'hurt': {
        p.pos.x += p.knockDir.x * p.knockSpeed * dt; p.pos.z += p.knockDir.z * p.knockSpeed * dt;
        p.knockSpeed = damp(p.knockSpeed, 0, 8, dt);
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'knock': {
        p.pos.x += p.knockDir.x * p.knockSpeed * dt; p.pos.z += p.knockDir.z * p.knockSpeed * dt;
        p.knockSpeed = damp(p.knockSpeed, 0, 5, dt);
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; }
        break;
      }
      case 'estus': {
        if (!p.healApplied && p.stateT >= 0.3) {
          p.healApplied = true;
          p.hp = Math.min(p.maxHp, p.hp + p.healLeft);
          this.effects.sparks(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { count: 8, color: 0xf7dc8c, speed: 1.6, life: 0.6, size: 0.14, gravity: -1.5, up: 1.8 });
        }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'mend': {
        // v4.4 #8: the EMBER payout lands mid-cast, a committed 0.5 s kneel — the price of spending attack fuel on survival
        if (!p.mendDone && p.stateT >= MEND_APPLY_T) {
          p.mendDone = true;
          const before = p.hp;
          p.hp = Math.min(p.maxHp, p.hp + p.mendHeal);
          this.effects.glow(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { size: 2.6, life: 0.34, color: 0xffc46a, o0: 0.55 });
          this.effects.sparks(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), { count: 14, color: 0xffd98a, speed: 2.4, life: 0.6, size: 0.16, gravity: -2.2, up: 2.2 });
          this.effects.shockwave({ x: p.pos.x, z: p.pos.z, r0: 0.3, r1: 1.9, dur: 0.32, color: 0xffc46a, opacity: 0.7 });
          this.lastAction = 'mend_healed';
          p.mendHealed = +(p.hp - before).toFixed(1);
        }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'leap': {
        p.y += p.vy * dt; p.vy -= GRAVITY * dt;
        p.pos.x += p.leapDir.x * 4.4 * dt; p.pos.z += p.leapDir.z * 4.4 * dt;
        if (this.lockOn && b.state !== 'dead') p.yaw = dampAngle(p.yaw, Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z), 10, dt);
        else p.yaw = dampAngle(p.yaw, Math.atan2(p.leapDir.x, p.leapDir.z), 10, dt);
        if (p.y <= 0) {
          p.y = 0; p.vy = 0; p.state = 'idle'; p.stateT = 0;
          this.effects.dust(new THREE.Vector3(p.pos.x, 0.2, p.pos.z), { count: 6, spread: 0.6, up: 0.7, size: 1.2, life: 0.6, alpha: 0.32, speed: 2 });
          this.audio.step();
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'plunge': {
        p.y += p.vy * dt;
        p.pos.x += p.plungeDir.x * 5.2 * dt; p.pos.z += p.plungeDir.z * 5.2 * dt;
        p.trailT += dt;
        // golden descent trail: blade tip glow every frame, body streak + embers
        this.effects.glow(new THREE.Vector3(p.pos.x + Math.sin(p.yaw) * 0.3, p.y + 0.55, p.pos.z + Math.cos(p.yaw) * 0.3), { size: 2.0, life: 0.2, color: 0xffdf9a, o0: 0.8, s1: 0.4 });
        if (p.trailT > 0.03) {
          p.trailT = 0;
          this.effects.glow(new THREE.Vector3(p.pos.x, p.y + 1.1, p.pos.z), { size: 2.8, life: 0.24, color: 0xffc470, o0: 0.5, s1: 0.8 });
          this.effects.embers(new THREE.Vector3(p.pos.x, p.y + 0.5, p.pos.z), { count: 2, spread: 0.3, up: 0.6, size: 0.16, life: 0.35, color: 0xffd78a });
        }
        if (p.y <= 0) this._landPlunge();
        break;
      }
      case 'vault': {
        const v = p.vault;
        const k = clamp(p.stateT / v.dur, 0, 1);
        const e = easeInOutQuad(k);
        p.pos.x = lerp(v.sx, v.tx, e); p.pos.z = lerp(v.sz, v.tz, e);
        p.y = Math.sin(k * Math.PI) * v.peak;
        if (k >= 1) {
          p.y = 0; p.state = 'idle'; p.stateT = 0; p.speedBoost = 0.75; p.vault = null;
          this.effects.dust(new THREE.Vector3(p.pos.x, 0.2, p.pos.z), { count: 5, spread: 0.4, up: 0.5, size: 1.0, life: 0.5, alpha: 0.3, dir: v.dir, speed: 1.6 });
          this._tryConsumeBuffer();
        }
        break;
      }
      case 'recover': {
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; this._tryConsumeBuffer(); }
        break;
      }
      // ---------------- v2 combo arts ----------------
      case 'thrust': {
        const k = clamp(p.stateT / 0.28, 0, 1);
        const sp = 22 * (1 - 0.6 * k);
        if (p.stateT <= 0.3) {
          p.pos.x += p.dashDir.x * sp * dt; p.pos.z += p.dashDir.z * sp * dt;
          p.dashDist += sp * dt;
        }
        if (p.stateT >= 0.05 && p.stateT <= 0.34) this._thrustSweep();
        if (p.buffer && p.buffer.type === 'parry' && p.stateT >= 0.24) { this.startParry(); break; }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'sunder': {
        const ht = p.hitTime;
        if (p.stateT < ht) {
          const k = clamp(p.stateT / ht, 0, 1);
          p.y = Math.sin(k * Math.PI * 0.85) * 1.15;
          const adv = 2.6 * dt;
          p.pos.x += Math.sin(p.yaw) * adv; p.pos.z += Math.cos(p.yaw) * adv;
          if (this.lockOn && b.state !== 'dead') p.yaw = dampAngle(p.yaw, Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z), 8, dt);
        } else {
          p.y = Math.max(0, p.y - 18 * dt);
          if (!p.attackHitDone) { p.attackHitDone = true; p.y = 0; this._resolveSunder(); }
        }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.y = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'roll_slash': {
        const k = clamp(p.stateT / 0.24, 0, 1);
        const sp = 15 * (1 - 0.65 * k);
        if (p.stateT <= 0.26) { p.pos.x += p.dashDir.x * sp * dt; p.pos.z += p.dashDir.z * sp * dt; p.dashDist += sp * dt; }
        p.ghostT += dt;
        if (p.ghostT > 0.045) { p.ghostT = 0; this._spawnAfterimage(0xd8b070, 0.22, 0.15); }
        if (!p.attackHitDone && p.stateT >= p.hitTime) { p.attackHitDone = true; this._resolveRollSlash(); }
        if (p.buffer && p.buffer.type === 'light' && p.stateT >= p.hitTime + 0.08) { this.startLight(1); break; }
        if (p.buffer && p.buffer.type === 'heavy' && p.stateT >= p.hitTime + 0.08) { this.startThrust(); break; }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'counter_step': {
        // COUNTER-STEP SLASH: glide to the Warden's flank, then the golden cut lands at hitTime
        const rs = p.ripStep;
        if (rs && p.stateT < p.hitTime) {
          const k = easeOutCubic(clamp(p.stateT / p.hitTime, 0, 1));
          p.pos.x = lerp(rs.sx, rs.tx, k); p.pos.z = lerp(rs.sz, rs.tz, k);
          p.iframe = p.stateT <= 0.16;
          p.ghostT += dt;
          if (p.ghostT >= 0.04) { p.ghostT = 0; this._spawnAfterimage(0xd09040, 0.24, 0.18); }
        }
        if (!p.attackHitDone && p.stateT >= p.hitTime) {
          p.attackHitDone = true;
          this._resolveCounterStep();
        }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'riposte': {
        const rs = p.ripStep;
        if (rs && p.stateT < p.hitTime) {
          const k = easeOutCubic(clamp(p.stateT / p.hitTime, 0, 1));
          p.pos.x = lerp(rs.sx, rs.tx, k); p.pos.z = lerp(rs.sz, rs.tz, k);
          if (b.state !== 'dead') p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
        }
        if (!p.attackHitDone && p.stateT >= p.hitTime) { p.attackHitDone = true; this._resolveRiposte(); }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'cinder': {
        if (!p.attackHitDone && p.stateT >= p.hitTime) { p.attackHitDone = true; this._resolveCinderArc(); }
        if (p.buffer && p.buffer.type === 'parry' && p.stateT >= p.hitTime + 0.1) { this.startParry(); break; }
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'lance': {
        const k = clamp(p.stateT / 0.24, 0, 1);
        const sp = 24 * (1 - 0.55 * k);
        if (p.stateT <= 0.26) {
          p.pos.x += p.dashDir.x * sp * dt; p.pos.z += p.dashDir.z * sp * dt;
          p.iframe = p.stateT >= 0.02 && p.stateT <= 0.26;
          p.dashDist += sp * dt;
        }
        p.ghostT += dt;
        if (p.ghostT > 0.05 && p.ghostN < 6) {
          p.ghostT = 0; p.ghostN++;
          this.counters.lanceGhostCount++;
          this._spawnAfterimage(0xc98a3a, 0.26, 0.18);
          this.effects.glow(new THREE.Vector3(p.pos.x, 1.15, p.pos.z), { size: 1.8, life: 0.18, color: 0xffb066, o0: 0.5 });
        }
        if (!p.attackHitDone && p.stateT >= 0.04 && p.stateT <= 0.32) this._lanceSweep();
        if (p.stateT >= p.dur) { p.state = 'idle'; p.stateT = 0; p.combo = 0; this._tryConsumeBuffer(); }
        break;
      }
      case 'dead': break;
      default: break;
    }

    // ---- v3.1 locomotion blend: gait (0..1) drives the stride amplitude and the idle↔run pose blend
    const spd = Math.hypot(p.velX, p.velZ);
    const gTarget = (p.state === 'idle' || p.state === 'run') ? clamp(spd / (PLAYER_SPEED * 0.95), 0, 1) : 0;
    p.prevGait = p.gait;
    p.gait = damp(p.gait, gTarget, 12, dt);
    p.gaitPhase += dt * (1.6 + 12.4 * p.gait);
    if (p.state === 'idle' || p.state === 'run') {
      if (p.prevGait > 0.55 && p.gait < 0.3) p.settleT = 0.3;      // coming to rest → the weight settles into the knees
    }
    if (p.settleT > 0) p.settleT = Math.max(0, p.settleT - dt);
    // non-locomotion states bleed residual velocity so nothing keeps sliding after a dodge / hit
    if (!(p.state === 'idle' || p.state === 'run' || p.state === 'hurt' || p.state === 'knock')) {
      p.velX = damp(p.velX, 0, 8, dt); p.velZ = damp(p.velZ, 0, 8, dt);
    }

    if (p.state !== 'dead') {
      this._collidePlayer();
      // standing in a fire zone burns the fallen too
      const fz = arena.fireAt(p.pos.x, p.pos.z, -0.15);
      if (fz && p.y < 0.5) {
        p.hp = Math.max(0, p.hp - 9 * dt);
        if (Math.random() < dt * 5) this.effects.embers(new THREE.Vector3(p.pos.x, 1.0, p.pos.z), { count: 1, spread: 0.3, up: 1.2, size: 0.14, life: 0.5 });
        if (p.hp <= 0) this.playerDie();
      }
    }
  }

  _collidePlayer() {
    const p = this.player, arena = this.arena;
    const airHigh = p.y > 0.55 || p.state === 'vault' || p.state === 'leap' || p.state === 'plunge'
      || p.state === 'thrust' || p.state === 'lance' || p.state === 'roll_slash' || p.state === 'sunder' || p.state === 'riposte';
    const push = (cx, cz, minDist) => {
      const dx = p.pos.x - cx, dz = p.pos.z - cz, d = Math.hypot(dx, dz);
      if (d < minDist) {
        if (d < 1e-4) { p.pos.x += minDist; return; }
        const k = (minDist - d) / d;
        p.pos.x += dx * k; p.pos.z += dz * k;
      }
    };
    for (const pl of arena.pillars) {
      if (pl.intact) push(pl.x, pl.z, pl.colliderR + PLAYER_R);
      else if (!airHigh) push(pl.x, pl.z, pl.vaultR + PLAYER_R - 0.25);
    }
    if (!airHigh) {
      for (const c of arena.crates) if (c.alive) push(c.x, c.z, c.colliderR + PLAYER_R);
      for (const bz of arena.braziers) if (bz.state === 'upright') push(bz.x0, bz.z0, 0.55 + PLAYER_R);
    }
    const b = this.boss;
    if (b.state !== 'dead' && !airHigh && p.state !== 'roll') push(b.pos.x, b.pos.z, BOSS_R * 0.9 + PLAYER_R);
    const r = Math.hypot(p.pos.x, p.pos.z);
    if (r > ARENA_R) { p.pos.x *= ARENA_R / r; p.pos.z *= ARENA_R / r; }
  }

  _drainArenaEvents() {
    const keepAction = ['parry', 'stagger', 'pillar_redirect', 'plunge_hit', 'ember_thrust_hit', 'sunder_hit', 'roll_slash_hit', 'riposte_hit', 'cinder_hit', 'lance_hit'];
    for (const ev of this.arena.drainEvents()) {
      switch (ev.type) {
        case 'pillar_cracked':
          if (!keepAction.includes(this.lastAction)) this.lastAction = 'pillar_cracked';
          if (!this.overview) this.effects.shake(0.18);
          break;
        case 'pillar_shattered': {
          const redirected = this.lastAction === 'pillar_redirect';
          const kept = keepAction.includes(this.lastAction);
          if (!kept && !redirected) this.lastAction = 'pillar_shattered';
          this.counters.pillarShatterCount++;
          this.hitstop = Math.max(this.hitstop, redirected ? 0.09 : 0.06);
          if (!this.overview) this.effects.shake(redirected ? 0.7 : 0.55);
          // ---- v3 CARD 01: one oath breaks
          const pl = ev.pillar;
          const oath = pl.oath || OATHS[pl.index % 6].name;
          const insc = pl.inscription || OATHS[pl.index % 6].inscription;
          this._oathJustBroken = { index: pl.index, oath, inscription: insc };
          if (this.profile) {
            this.profile.telemetry.oathOrder.push(oath);
            if (!this.profile.inscriptions.includes(insc)) this.profile.inscriptions.push(insc);
            this.saveProfile();
          }
          if (!redirected) this.announce('OATH BROKEN · ' + oath, '', 'bone', 1.5, true, true);
          this._showInscription(pl, insc);
          // barks: B1 on the first pillar, B3 on the third, B6 when REMAIN falls
          if (this.counters.pillarShatterCount === 1) this.bark('B1');
          else if (this.counters.pillarShatterCount === 3) this.bark('B3');
          if (oath === 'REMAIN') this.bark('B6');
          break;
        }
        case 'chimney_erupt': {
          // CARD 02: 12 damage in r 1.4, roll i-frames pass, not parryable
          const p = this.player;
          const ddx = p.pos.x - ev.x, ddz = p.pos.z - ev.z, dd = Math.hypot(ddx, ddz);
          if (dd < ev.r + PLAYER_R && p.y < 1.0) {
            this.bossAttackPlayer(12, { x: ddx / (dd || 1), z: ddz / (dd || 1) }, 0.4, { parryable: false, source: 'chimney', env: true });
          }
          break;
        }
        case 'rubble_formed': break;
        case 'floor_collapsed': break;
        case 'crate_shattered':
          if (!keepAction.includes(this.lastAction)) this.lastAction = 'crate_shattered';
          this.counters.crateBreakCount++;
          this.hitstop = Math.max(this.hitstop, 0.03);
          if (!this.overview) this.effects.shake(0.16);
          break;
        case 'brazier_toppling':
          if (!keepAction.includes(this.lastAction)) this.lastAction = 'brazier_toppled';
          this.counters.brazierToppleCount++;
          this.effects.shake(0.14);
          break;
        case 'fire_ignited':
          this.lastAction = 'fire_ignited';
          this.effects.shake(0.2);
          this.announce('THE FLOOR BURNS', '', 'gold', 1.5, true);
          break;
        case 'fire_expired': break;
        default: break;
      }
    }
  }

  // ================================================================ camera
  updateCamera(dt) {
    const cam = this.camera, p = this.player, b = this.boss;
    const aspect = cam.aspect || 16 / 9;
    const portrait = aspect < 0.8;
    // v2 camera FX decay (runs even during hitstop so punches settle smoothly)
    if (this.camPunch > 0) this.camPunch = Math.max(0, this.camPunch - dt * 4.2);
    if (this.camZoom > 0) this.camZoom = Math.max(0, this.camZoom - dt * 2.2);
    // v4: dodge FOV snap decays fast (+2.6°..+3.4° kick that springs back)
    if (this.dodgeFovKick > 0) this.dodgeFovKick = Math.max(0, this.dodgeFovKick - dt * 13);

    if (this.overview) {
      // wide establishing shot: shows all six pillars, four braziers and the warden
      const sway = Math.sin(this.time * 0.1) * 0.6;
      cam.position.set(sway, portrait ? 19 : 14.5, portrait ? 27 : 21.5);
      cam.fov = portrait ? 62 : 52;
      cam.updateProjectionMatrix();
      cam.lookAt(0, portrait ? 0.4 : 1.2, 1.5);
      cam.rotation.z = 0;
      this._clearCameraOcclusion(dt);
      return;
    }

    const wantFov = portrait ? 74 : 55;
    // v3: phase-shift pulls the FOV in (55 -> 48) while the camera retreats; low HP tightens the frame 10%
    let psK = 0;
    if (b.state === 'phase_shift') psK = Math.sin(Math.PI * clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1));
    const lowHpK = (!this.over && p.hp > 0 && p.hp < 30) ? 1 : 0;
    this._lowHpK = damp(this._lowHpK || 0, lowHpK, 3, dt);
    // v3.1: sprint stretches the lens slightly, a dodge tucks it in — every change runs through a spring (no FOV snap)
    const sprintK = portrait ? 0 : p.gait * 1.6;
    const dodgeK = (p.state === 'roll' || p.state === 'quickstep' || p.state === 'lance' || p.state === 'thrust' || p.state === 'counter_step') ? 1 : 0;
    const fovTarget = wantFov + sprintK - dodgeK * 1.4 + this.dodgeFovKick - this.camZoom * 9 + this.camPunch * 3.5 - psK * 7 - this._lowHpK * 3;
    if (this._camInit) {
      [this.camFov, this.camFovVel] = this._spring2(this.camFov, this.camFovVel, fovTarget, 9, 0.85, dt);
    }
    if (Math.abs(cam.fov - this.camFov) > 0.01) { cam.fov = this.camFov; cam.updateProjectionMatrix(); }

    const locked = this.lockOn && b.state !== 'dead';
    if (locked) {
      const targetYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      this.camYaw = dampAngle(this.camYaw, targetYaw, 5.2, dt);
    }
    // camera orbits the player; the look target leans toward the warden while locked on
    const pgy = this._floorY(p.pos.x, p.pos.z);
    const bgy = this._floorY(b.pos.x, b.pos.z);
    const ax = p.pos.x, az = p.pos.z, ay = 1.55 + p.y * 0.7 + pgy * 0.6;
    const dist = (this.camDistOverride || (portrait ? 11.4 : 7.9)) * (1 - this._lowHpK * 0.10) + p.y * 0.55 + psK * (portrait ? 4.6 : 3.9);
    let lx = p.pos.x, lz = p.pos.z, ly = 2.1 + p.y * 0.55 + pgy * 0.6;
    if (locked) {
      lx = p.pos.x + (b.pos.x - p.pos.x) * 0.22;
      lz = p.pos.z + (b.pos.z - p.pos.z) * 0.22;
      ly = 2.25 + p.y * 0.5 + (pgy * 0.78 + bgy * 0.22);
    }
    const cp = clamp(this.camPitch, 0.08, 0.9);
    const hd = Math.cos(cp) * dist;
    const vh = Math.sin(cp) * dist + 0.8;
    let cx = ax + Math.sin(this.camYaw) * hd;
    let cz = az + Math.cos(this.camYaw) * hd;
    let cy = ay + vh;
    const cr = Math.hypot(cx, cz);
    if (cr > 18.0) { cx *= 18.0 / cr; cz *= 18.0 / cr; cy += Math.min(1.4, (cr - 18.0) * 0.4); }
    if (cy < 0.9) cy = 0.9;

    if (!this._camInit) {
      this.camPos.set(cx, cy, cz); this.camLook.set(lx, ly, lz); this._camInit = true;
      this.camVel.set(0, 0, 0); this.camLookVel.set(0, 0, 0);
      this.camFov = fovTarget; this.camFovVel = 0; this.camRollK = 0; this.camRollVel = 0;
    } else {
      // v3.1 spring-damped camera: smooth follow with a hint of trailing weight, never a rigid lock
      [this.camPos.x, this.camVel.x] = this._spring2(this.camPos.x, this.camVel.x, cx, 10.5, 0.9, dt);
      [this.camPos.y, this.camVel.y] = this._spring2(this.camPos.y, this.camVel.y, cy, 10.5, 0.9, dt);
      [this.camPos.z, this.camVel.z] = this._spring2(this.camPos.z, this.camVel.z, cz, 10.5, 0.9, dt);
      [this.camLook.x, this.camLookVel.x] = this._spring2(this.camLook.x, this.camLookVel.x, lx, 13, 0.9, dt);
      [this.camLook.y, this.camLookVel.y] = this._spring2(this.camLook.y, this.camLookVel.y, ly, 13, 0.9, dt);
      [this.camLook.z, this.camLookVel.z] = this._spring2(this.camLook.z, this.camLookVel.z, lz, 13, 0.9, dt);
    }
    // v3.1 micro tilt: lean with the body bank, kick the horizon on a dodge / lance dash (spring-settled)
    const rollTarget = clamp(-p.bank * 0.24
      + (p.state === 'roll' ? (p.rollDir.x * Math.cos(this.camYaw) - p.rollDir.z * Math.sin(this.camYaw)) * 0.05 : 0)
      + ((p.state === 'lance' || p.state === 'thrust') ? 0.022 : 0), -0.08, 0.08);
    [this.camRollK, this.camRollVel] = this._spring2(this.camRollK, this.camRollVel, rollTarget, 8, 0.8, dt);
    // camera punch/zoom: dolly toward the look point for close-up finishers
    const zk = clamp(this.camZoom * 0.48, 0, 0.55);
    const fx = this.camPos.x + (this.camLook.x - this.camPos.x) * zk;
    const fy = this.camPos.y + (this.camLook.y - this.camPos.y) * zk;
    const fz = this.camPos.z + (this.camLook.z - this.camPos.z) * zk;
    const sdx = this.effects.shakeDirX, sdz = this.effects.shakeDirZ;
    cam.position.set(fx + this.effects.shakeX * 1.15 + sdx * 1.25, fy + this.effects.shakeY * 1.15 + this.effects.shakeDirR * 6, fz + this.effects.shakeX * 0.5 + sdz * 1.25);
    cam.lookAt(this.camLook.x + sdx * 0.4, this.camLook.y, this.camLook.z + sdz * 0.4);
    cam.rotation.z += this.camRollK + this.effects.shakeR + this.effects.shakeDirR;

    // v2.1 camera occlusion: same camera, now with anything blocking the view of the Fallen handled
    if (this.cameraOcclusionEnabled) this._updateCameraOcclusion(dt);
    else this._clearCameraOcclusion(dt);
  }

  // ================================================================ v2.1 camera occlusion
  _clearCameraOcclusion(dt) {
    this.arena.updateCameraOcclusion(null, null, null, dt);
    this.occludedPillars = [];
    this.occludedWalls = 0;
    this.occlusionByBoss = false;
    this.playerOccluded = false;
    this._updateOcclusionSilhouette(dt);
  }

  _updateCameraOcclusion(dt) {
    const cam = this.camera, p = this.player, b = this.boss;
    // three sight lines: shins → chest (y+1.0) → head — a pillar that crosses any of them is faded
    const px = p.pos.x, pz = p.pos.z, py = p.y;
    const targets = [
      { x: px, y: py + 0.3, z: pz },
      { x: px, y: py + 1.0, z: pz },
      { x: px, y: py + 1.5, z: pz },
    ];
    // the Warden counts as an occluder too (no fade — the x-ray echo handles it)
    const bossCyl = b.state !== 'dead' ? { x: b.pos.x, z: b.pos.z, r: 1.25, h: 5.2 } : null;
    const res = this.arena.updateCameraOcclusion(cam.position, targets, bossCyl, dt);
    this.occludedPillars = res.pillars;
    this.occludedWalls = res.walls;
    this.occlusionByBoss = res.boss;
    this.playerOccluded = res.occluded;
    this._updateOcclusionSilhouette(dt);
  }

  /** Method ① — the x-ray echo fades in while the Fallen is occluded and fades back out when clear. */
  _updateOcclusionSilhouette(dt) {
    const target = this.playerOccluded ? 1 : 0;
    this.occlusionSilK = damp(this.occlusionSilK, target, target ? 14 : 9, dt);
    if (Math.abs(this.occlusionSilK - target) < 0.004) this.occlusionSilK = target;
    this.playerSilhouetteVisible = this.occlusionSilK > 0.01;
    if (this.silhouette) this.silhouette.set(this.playerSilhouetteVisible, this.occlusionSilK);
  }

  // ================================================================ poses (animation)
  updatePoses(dt) {
    this._posePlayer(dt);
    this._poseBoss(dt);
  }

  /** v3: floor height at (x, z) — 0 outside, ember basin (-1.2) after the phase-2 collapse (arena). */
  _floorY(x, z) {
    return this.arena.floorHeight ? this.arena.floorHeight(x, z) : 0;
  }

  _posePlayer(dt) {
    const rig = this.playerRig, p = this.player, t = this.time;
    const gy = this._floorY(p.pos.x, p.pos.z);
    rig.root.position.set(p.pos.x, p.y + gy, p.pos.z);
    rig.root.rotation.y = p.yaw;
    const shScale = clamp(1 - p.y * 0.16, 0.45, 1);
    rig.shadow.position.set(p.pos.x, gy + 0.026, p.pos.z);
    rig.shadow.scale.set(shScale, shScale, 1);
    rig.shadow.material.opacity = 0.62 * clamp(1 - p.y * 0.25, 0.2, 1);

    // ---------------- pose targets (v3.1: knee / elbow / spine / wrist channels, gait-blended idle↔run)
    const g = clamp(p.gait, 0, 1), ph = p.gaitPhase, s = Math.sin(ph), c = Math.cos(ph);
    const br = Math.sin(t * 1.7);                    // breathing wave (idle)
    // relaxed guard: sword low on the right, elbow softly bent, tip angled forward; breathing rocks the grip
    let armRx = lerp(-0.34 + br * 0.025, -0.5 + s * 0.16, g), armRy = 0, armRz = lerp(-0.12, -0.2, g);
    let elbowRx = lerp(-0.5 + br * 0.02, -0.62, g), elbowRz = 0, handRx = lerp(-0.34 + Math.sin(t * 1.3) * 0.04, -0.3, g);
    let armLx = lerp(-0.14 - br * 0.025, -0.12 - s * 0.6, g), armLy = 0, armLz = -0.15;
    let elbowLx = lerp(-0.26, -0.5 - Math.max(0, -s) * 0.55, g), elbowLz = 0;
    let bodyX = lerp(0.02 + br * 0.006, 0.17, g), bodyY = 0.92, bodyTwist = lerp(0, s * 0.10, g), bodyRoll = p.bank;
    let spineX = lerp(0.015 + br * 0.004, 0.06, g), spineY = lerp(Math.sin(t * 0.43) * 0.035, -s * 0.22, g), spineZ = 0;
    let chestY = lerp(br * 0.011, 0, g), chestX = lerp(br * 0.008, 0.03, g);
    let headX = lerp(0.02 + br * 0.012, 0.05, g), headY = lerp(Math.sin(t * 0.31) * 0.07, -s * 0.07, g);
    // stride: hips swing the thighs, knees fold on the recovering leg → the foot lifts in an arc (never digs in)
    let legLx = lerp(0.03, s * 0.78, g), legRx = lerp(-0.03, -s * 0.78, g), legLz = -0.03, legRz = 0.03;
    let kneeLx = lerp(0.06 + br * 0.015, 0.08 + Math.max(0, -Math.sin(ph + 0.55)) * 1.02, g);
    let kneeRx = lerp(0.06 + br * 0.015, 0.08 + Math.max(0, Math.sin(ph + 0.55)) * 1.02, g);
    bodyRoll += lerp(Math.sin(t * 0.52) * 0.022, 0, g);                        // idle weight sways hip to hip
    bodyY += lerp(br * 0.008, -0.012 + Math.abs(c) * 0.055, g);               // two bounces per stride
    if (p.state === 'idle' && p.settleT > 0) {                                 // arriving from a run: weight sinks into the knees
      const sk = Math.sin(clamp(1 - p.settleT / 0.3, 0, 1) * Math.PI);
      bodyY -= 0.035 * sk; kneeLx += 0.16 * sk; kneeRx += 0.16 * sk; spineX += 0.05 * sk;
    }
    bodyX += g * clamp(Math.hypot(p.velX, p.velZ) / PLAYER_SPEED - 0.6, 0, 0.45) * 0.24;   // sprint leans harder

    let lambda = 20;
    let directBody = false;

    switch (p.state) {
      case 'idle':
      case 'run': break;      // fully handled by the gait blend above
      case 'roll': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        directBody = true;
        bodyX = k * TAU;
        bodyY = 0.92 - Math.sin(k * Math.PI) * 0.28;
        legLx = 1.05; legRx = 1.05; kneeLx = 1.5; kneeRx = 1.5;
        armRx = -1.35; armRz = -0.35; elbowRx = -1.2; armLx = -1.25; armLz = 0.35; elbowLx = -1.2;
        headX = 0.35; spineX = 0.35; spineY = 0;
        lambda = 30;
        break;
      }
      case 'attack': {
        const idx = p.attackIndex;
        const ht = p.hitTime, dur = p.dur;
        const wind = p.stateT < ht ? easeOutCubic(clamp(p.stateT / ht, 0, 1)) : 1;
        const rel = p.stateT < ht ? 0 : easeInOutQuad(clamp((p.stateT - ht) / (dur - ht), 0, 1));
        lambda = 40;
        if (idx === 1) {
          // right-to-left cut: the shoulder winds back, the elbow folds, then both whip out (elbow trails the shoulder)
          if (p.stateT < ht) {
            armRx = lerp(-0.34, -2.3, wind); armRz = lerp(-0.12, 0.98, wind); elbowRx = lerp(-0.5, -1.25, wind); elbowRz = 0.25 * wind;
            handRx = lerp(-0.34, -0.1, wind);
            bodyTwist = lerp(0, 0.42, wind); spineY = lerp(0, 0.4, wind); bodyX = -0.06; bodyRoll = lerp(-0.02, 0.05, wind);
            legLx = lerp(0.03, -0.15, wind); legRx = lerp(-0.03, 0.2, wind); kneeLx = 0.18;
          } else {
            armRx = lerp(-2.3, -0.72, rel); armRz = lerp(0.98, -0.55, rel); elbowRx = lerp(-1.25, -0.12, rel); elbowRz = lerp(0.25, -0.2, rel);
            handRx = lerp(-0.1, -0.6, rel);
            bodyTwist = lerp(0.42, -0.5, rel); spineY = lerp(0.4, -0.55, rel); bodyX = lerp(-0.06, 0.24, rel); bodyRoll = lerp(0.05, -0.06, rel);
            legLx = lerp(-0.15, 0.3, rel); legRx = lerp(0.2, -0.22, rel); kneeLx = 0.25; kneeRx = 0.2;
          }
        } else if (idx === 2) {
          // left-to-right return cut
          if (p.stateT < ht) {
            armRx = lerp(-0.34, -1.5, wind); armRz = lerp(-0.12, -0.7, wind); armRy = lerp(0, 0.45, wind);
            elbowRx = lerp(-0.5, -1.05, wind); elbowRz = -0.35 * wind; handRx = -0.2;
            bodyTwist = lerp(0, -0.4, wind); spineY = lerp(0, -0.42, wind); bodyX = -0.04; bodyRoll = lerp(0.02, -0.05, wind);
            legRx = 0.18;
          } else {
            armRx = lerp(-1.5, -0.68, rel); armRz = lerp(-0.7, 0.62, rel); armRy = lerp(0.45, -0.2, rel);
            elbowRx = lerp(-1.05, -0.1, rel); elbowRz = lerp(-0.35, 0.25, rel); handRx = lerp(-0.2, -0.55, rel);
            bodyTwist = lerp(-0.4, 0.5, rel); spineY = lerp(-0.42, 0.55, rel); bodyX = lerp(-0.04, 0.22, rel); bodyRoll = lerp(-0.05, 0.06, rel);
            legRx = lerp(0.18, -0.25, rel); legLx = 0.25;
          }
        } else {
          // third beat: both hands rise overhead and come down like a hammer
          if (p.stateT < ht) {
            armRx = lerp(-0.34, -2.85, wind); armRz = lerp(-0.12, 0.08, wind); elbowRx = lerp(-0.5, -0.85, wind);
            armLx = lerp(-0.14, -2.5, wind); armLz = lerp(-0.15, 0.12, wind); elbowLx = lerp(-0.26, -0.8, wind);
            bodyX = lerp(0.02, -0.24, wind); bodyY = 0.92 + 0.06 * wind; spineX = lerp(0.02, -0.16, wind);
            kneeLx = 0.12 + 0.2 * wind; kneeRx = 0.12 + 0.2 * wind; legLx = -0.1 * wind; legRx = 0.12 * wind;
          } else {
            armRx = lerp(-2.85, -0.72, rel); armLx = lerp(-2.5, -0.68, rel);
            elbowRx = lerp(-0.85, -0.08, rel); elbowLx = lerp(-0.8, -0.1, rel);
            bodyX = lerp(-0.24, 0.36, rel); bodyY = 0.92 - 0.13 * rel; spineX = lerp(-0.16, 0.2, rel);
            kneeLx = 0.32 + 0.3 * rel; kneeRx = 0.32 + 0.3 * rel; legLx = -0.1 + 0.35 * rel; legRx = 0.12 - 0.3 * rel;
          }
        }
        break;
      }
      case 'heavy': {
        const ht = p.hitTime, dur = p.dur;
        const wind = p.stateT < ht ? easeOutCubic(clamp(p.stateT / ht, 0, 1)) : 1;
        const rel = p.stateT < ht ? 0 : easeOutCubic(clamp((p.stateT - ht) / (dur - ht), 0, 1));
        lambda = 42;
        if (p.stateT < ht) {
          armRx = lerp(-0.34, -2.95, wind); armRz = lerp(-0.12, 0.05, wind); elbowRx = lerp(-0.5, -0.95, wind);
          armLx = lerp(-0.14, -2.6, wind); armLz = lerp(-0.15, 0.12, wind); elbowLx = lerp(-0.26, -0.85, wind);
          bodyX = lerp(0.02, -0.24, wind); bodyY = 0.92 + 0.05 * wind; spineX = lerp(0.02, -0.17, wind);
          kneeLx = 0.12 + 0.22 * wind; kneeRx = 0.12 + 0.22 * wind;
        } else {
          armRx = lerp(-2.95, -0.6, rel); armRz = -0.05; elbowRx = lerp(-0.95, -0.06, rel);
          armLx = lerp(-2.6, -0.55, rel); armLz = 0.05; elbowLx = lerp(-0.85, -0.08, rel);
          bodyX = lerp(-0.24, 0.42, rel); bodyY = 0.92 - 0.12 * rel; spineX = lerp(-0.17, 0.26, rel);
          kneeLx = 0.34 + 0.3 * rel; kneeRx = 0.34 + 0.3 * rel; legLx = 0.2 * rel; legRx = -0.2 * rel;
        }
        break;
      }
      case 'parry': {
        armRx = -1.72; armRz = 0.32; armRy = 0.1; elbowRx = -0.95; elbowRz = 0.2; handRx = -0.15;
        armLx = -0.5; armLz = -0.42; elbowLx = -0.7;
        bodyX = -0.06; bodyTwist = 0.18; spineY = 0.2; legLx = 0.15; legRx = -0.15; kneeLx = 0.25; kneeRx = 0.25;
        lambda = 36;
        break;
      }
      case 'parry_success': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        armRx = -1.95; armRz = 0.55 + 0.12 * Math.sin(k * Math.PI); elbowRx = -1.05; handRx = -0.25;
        armLx = -0.4; armLz = -0.5; elbowLx = -0.6;
        bodyX = -0.1; bodyTwist = -0.15 * Math.sin(k * Math.PI); spineY = -0.2 * Math.sin(k * Math.PI);
        kneeLx = 0.3; kneeRx = 0.3;
        lambda = 36;
        break;
      }
      case 'hurt': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        bodyX = -0.38 * (1 - k * 0.5); spineX = -0.2 * (1 - k * 0.5);
        armRx = -0.9 * (1 - k * 0.4); armRz = 0.45; elbowRx = -0.6;
        armLx = -0.5; armLz = -0.6; elbowLx = -0.5;
        headX = -0.25 * (1 - k); kneeLx = 0.25; kneeRx = 0.25;
        lambda = 26;
        break;
      }
      case 'knock': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        bodyX = -1.1 * Math.sin(Math.min(1, k * 2.2) * Math.PI / 2) * (1 - Math.max(0, (k - 0.55) / 0.45) * 0.75);
        bodyY = 0.92 - 0.35 * Math.sin(Math.min(1, k * 2) * Math.PI) * (1 - k * 0.4);
        armRx = -1.2; armRz = 0.8; armLx = -1.1; armLz = -0.8; elbowRx = -0.5; elbowLx = -0.5;
        legLx = -0.4; legRx = 0.3; kneeLx = 0.5; kneeRx = 0.4; spineX = -0.25;
        lambda = 20;
        break;
      }
      case 'estus': {
        const k = clamp(p.stateT / p.dur, 0, 1);
        const lift = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - Math.max(0, (k - 0.7) / 0.3));
        armLx = lerp(-0.14, -2.15, lift); armLz = lerp(-0.15, 0.42, lift); elbowLx = lerp(-0.26, -1.1, lift);
        bodyX = -0.08 * lift; headX = -0.28 * lift; spineX = -0.05 * lift;
        armRx = -0.35; armRz = -0.2; elbowRx = -0.55;
        kneeLx = 0.15; kneeRx = 0.15;
        lambda = 26;
        break;
      }
      case 'mend': {
        // v4.4 #8: a short planted kneel — both hands gather the ember at the chest, knees bend, sword kept low
        const k = clamp(p.stateT / p.dur, 0, 1);
        const lift = Math.sin(Math.min(1, k * 1.5) * Math.PI * 0.5) * (1 - Math.max(0, (k - 0.72) / 0.28));
        armLx = lerp(-0.14, -1.72, lift); armLz = lerp(-0.15, 0.24, lift); elbowLx = lerp(-0.26, -1.28, lift);
        armRx = lerp(-0.34, -0.82, lift); armRz = lerp(-0.12, 0.3, lift); elbowRx = lerp(-0.5, -0.95, lift);
        bodyX = 0.09 * lift; bodyY = 0.92 - 0.11 * lift; headX = 0.2 * lift; spineX = 0.07 * lift;
        kneeLx = 0.42 * lift; kneeRx = 0.42 * lift; legLx = 0.1 * lift; legRx = -0.1 * lift;
        lambda = 24;
        break;
      }
      case 'leap': {
        bodyX = -0.18; bodyY = 0.98; spineX = -0.1;
        armRx = -2.5; armRz = 0.3; elbowRx = -0.9; armLx = -1.05; armLz = -0.55; elbowLx = -0.8;
        legLx = 0.85; legRx = 0.45; kneeLx = 1.1; kneeRx = 0.7; headX = -0.15;
        lambda = 20;
        break;
      }
      case 'plunge': {
        bodyX = 0.5; bodyY = 0.98; spineX = 0.25;
        armRx = -0.28; armRz = 0.0; armRy = 0.05; elbowRx = -0.12; handRx = -0.2;
        armLx = -0.62; armLz = -0.35; elbowLx = -0.7;
        legLx = 0.55; legRx = 0.25; kneeLx = 0.85; kneeRx = 0.55; headX = 0.25;
        lambda = 30;
        break;
      }
      case 'vault': {
        const k = clamp(p.stateT / p.vault.dur, 0, 1);
        directBody = true;
        bodyX = Math.sin(k * Math.PI) * 1.08;
        bodyY = 0.92 + Math.sin(k * Math.PI) * 0.12;
        armLx = -1.15 * Math.sin(k * Math.PI); armLz = -0.2; elbowLx = -0.9 * Math.sin(k * Math.PI);
        armRx = -0.7; armRz = 0.35; elbowRx = -0.6;
        legLx = -0.95 * Math.sin(k * Math.PI); legRx = -0.55 * Math.sin(k * Math.PI);
        kneeLx = 1.2 * Math.sin(k * Math.PI); kneeRx = 1.0 * Math.sin(k * Math.PI);
        headX = 0.2;
        lambda = 30;
        break;
      }
      case 'quickstep': {
        // v4 snap quickstep: deep crouch, hard forward lean, long low slide
        const k = clamp(p.stateT / p.dur, 0, 1);
        const dig = Math.sin(Math.min(1, k * 3) * Math.PI * 0.5) * (1 - 0.55 * k);
        bodyX = 0.26 + 0.12 * (1 - k); bodyY = 0.92 - 0.24 * dig; bodyTwist = 0; bodyRoll = 0;
        spineX = 0.12; spineY = 0; headX = -0.2;
        legLx = 0.7 * dig; legRx = -0.5 * dig; kneeLx = 0.75 * dig + 0.12; kneeRx = 0.85 * dig + 0.12;
        armRx = -0.5; armRz = -0.28; elbowRx = -0.75; armLx = 0.3 * dig; armLz = -0.42; elbowLx = -0.7;
        lambda = 48;
        break;
      }
      case 'counter_step': {
        const ht = p.hitTime;
        if (p.stateT < ht) {
          const k = easeOutCubic(clamp(p.stateT / ht, 0, 1));
          bodyTwist = lerp(0.35, -0.85, k); spineY = lerp(0.3, -0.75, k); bodyX = 0.42; bodyY = 0.78;
          armRx = -1.05; armRz = lerp(0.9, -0.8, k); elbowRx = lerp(-0.9, -0.08, k); armLx = -0.5; armLz = -0.4; elbowLx = -0.6;
          legLx = 0.7; legRx = -0.6; kneeLx = 0.72; kneeRx = 0.6; headX = -0.2;
        } else {
          const rel = easeOutCubic(clamp((p.stateT - ht) / 0.26, 0, 1));
          bodyTwist = lerp(-0.85, -0.1, rel); spineY = lerp(-0.75, 0, rel); bodyX = lerp(0.42, 0.1, rel); bodyY = lerp(0.78, 0.92, rel);
          armRx = -0.75; armRz = -0.5; elbowRx = -0.3; armLx = -0.3; legLx = 0.3; legRx = -0.2; kneeLx = 0.35; kneeRx = 0.25;
        }
        lambda = 40;
        break;
      }
      case 'recover': {
        armRx = -0.7; armRz = 0.1; elbowRx = -0.5; armLx = -0.35; elbowLx = -0.4; bodyX = 0.25; bodyY = 0.86;
        kneeLx = 0.4; kneeRx = 0.4; spineX = 0.14;
        lambda = 22;
        break;
      }
      case 'dead': {
        const k = clamp(p.stateT / 0.75, 0, 1);
        bodyX = -1.45 * easeOutCubic(k);
        bodyY = 0.92 - easeOutCubic(k) * 0.42;
        armRx = -0.7; armRz = 0.7; armLx = -0.4; armLz = -0.75; elbowRx = -0.3; elbowLx = -0.4;
        legLx = 0.25; legRx = -0.2; kneeLx = 0.25; kneeRx = 0.15;
        lambda = 18;
        break;
      }
      // ---------------- v2 combo arts
      case 'thrust': {
        const lunge = p.stateT < 0.34;
        bodyX = lunge ? 0.5 : 0.22; bodyY = lunge ? 0.86 : 0.9; bodyTwist = lunge ? 0.28 : 0.1; spineY = lunge ? 0.3 : 0.08;
        armRx = lunge ? -1.52 : -0.9; armRz = 0.08; armRy = 0.1; elbowRx = lunge ? -0.06 : -0.6; handRx = -0.1;
        armLx = lunge ? 0.5 : -0.2; armLz = -0.42; elbowLx = -0.4;
        legLx = lunge ? 0.82 : 0.3; legRx = lunge ? -0.72 : -0.25; kneeLx = lunge ? 0.5 : 0.2; kneeRx = lunge ? 0.7 : 0.25;
        headX = lunge ? -0.3 : 0;
        lambda = 38;
        break;
      }
      case 'sunder': {
        const ht = p.hitTime;
        if (p.stateT < ht) {
          const k = easeOutCubic(clamp(p.stateT / ht, 0, 1));
          armRx = lerp(-0.34, -3.05, k); armRz = lerp(-0.12, 0.06, k); elbowRx = lerp(-0.5, -0.8, k);
          armLx = lerp(-0.14, -2.72, k); armLz = 0.08; elbowLx = lerp(-0.26, -0.75, k);
          bodyX = lerp(0.02, -0.3, k); bodyY = 0.92 + 0.1 * k; spineX = lerp(0.02, -0.2, k);
          headX = -0.2 * k; kneeLx = 0.12 + 0.25 * k; kneeRx = 0.12 + 0.25 * k;
        } else {
          armRx = -0.45; armRz = -0.06; elbowRx = -0.08; armLx = -0.42; armLz = 0.06; elbowLx = -0.1;
          bodyX = 0.54; bodyY = 0.8; headX = 0.3; spineX = 0.3;
          legLx = -0.32; legRx = 0.34; kneeLx = 0.65; kneeRx = 0.55;
        }
        lambda = 44;
        break;
      }
      case 'roll_slash': {
        const wind = p.stateT < p.hitTime ? easeOutCubic(clamp(p.stateT / p.hitTime, 0, 1)) : 1;
        const rel = p.stateT < p.hitTime ? 0 : easeOutCubic(clamp((p.stateT - p.hitTime) / 0.24, 0, 1));
        bodyX = 0.34; bodyY = 0.78 + 0.06 * rel;
        bodyTwist = lerp(0.55 * wind, -0.85, rel); spineY = lerp(0.5 * wind, -0.8, rel);
        armRx = -1.05; armRz = lerp(0.95, -0.85, rel); armRy = lerp(0.35, -0.25, rel); elbowRx = lerp(-0.9, -0.1, rel);
        armLx = -0.5; armLz = -0.4; elbowLx = -0.6;
        legLx = lerp(0.7, 0.3, rel); legRx = lerp(-0.6, -0.3, rel); kneeLx = 0.75; kneeRx = 0.65;
        lambda = 36;
        break;
      }
      case 'riposte': {
        const ht = p.hitTime;
        if (p.stateT < ht) {
          const k = easeOutCubic(clamp(p.stateT / ht, 0, 1));
          bodyX = lerp(0.1, -0.16, k); bodyY = lerp(0.9, 0.96, k); bodyTwist = lerp(0, 0.5, k); spineY = lerp(0, 0.5, k);
          armRx = lerp(-0.6, -2.7, k); armRz = lerp(-0.1, 0.55, k); elbowRx = lerp(-0.6, -0.8, k);
          armLx = lerp(-0.2, -2.3, k); armLz = 0.2; elbowLx = lerp(-0.3, -0.7, k);
          legLx = 0.45 * k; legRx = -0.4 * k; kneeLx = 0.2 + 0.3 * k; kneeRx = 0.2 + 0.3 * k;
        } else {
          const rel = easeOutCubic(clamp((p.stateT - ht) / 0.26, 0, 1));
          bodyX = lerp(-0.16, 0.5, rel); bodyY = lerp(0.96, 0.84, rel); bodyTwist = lerp(0.5, -0.7, rel); spineY = lerp(0.5, -0.65, rel);
          armRx = lerp(-2.7, -0.55, rel); armRz = lerp(0.55, -0.55, rel); elbowRx = lerp(-0.8, -0.08, rel);
          armLx = lerp(-2.3, -0.5, rel); armLz = 0.1; elbowLx = lerp(-0.7, -0.1, rel);
          legLx = lerp(0.45, -0.25, rel); legRx = lerp(-0.4, 0.45, rel); kneeLx = 0.5; kneeRx = 0.55;
        }
        lambda = 46;
        break;
      }
      case 'cinder': {
        const ht = p.hitTime;
        if (p.stateT < ht) {
          const k = easeOutCubic(clamp(p.stateT / ht, 0, 1));
          bodyTwist = 0.72 * k; spineY = 0.68 * k; bodyX = 0.06; bodyY = 0.92 - 0.04 * k;
          armRx = lerp(-0.34, -1.35, k); armRz = lerp(-0.12, 1.15, k); armRy = 0.3 * k; elbowRx = lerp(-0.5, -0.75, k);
          armLx = -0.45 * k; armLz = -0.4; elbowLx = -0.5;
          kneeLx = 0.2; kneeRx = 0.2;
        } else {
          const rel = easeOutCubic(clamp((p.stateT - ht) / 0.3, 0, 1));
          bodyTwist = lerp(0.72, -0.95, rel); spineY = lerp(0.68, -0.9, rel); bodyX = 0.22; bodyY = 0.88;
          armRx = -1.2; armRz = lerp(1.15, -0.9, rel); armRy = lerp(0.3, -0.35, rel); elbowRx = lerp(-0.75, -0.08, rel);
          armLx = lerp(-0.45, -0.75, rel); armLz = -0.3; elbowLx = -0.4;
          legLx = 0.25; legRx = -0.2; kneeLx = 0.3; kneeRx = 0.28;
        }
        lambda = 38;
        break;
      }
      case 'lance': {
        const dash = p.stateT <= 0.3;
        bodyX = dash ? 0.74 : 0.4; bodyY = dash ? 0.82 : 0.88; bodyTwist = 0.15; spineY = 0.22;
        armRx = -1.52; armRz = 0.04; armRy = 0.12; elbowRx = -0.04; handRx = -0.05;
        armLx = dash ? 0.72 : 0.1; armLz = -0.3; elbowLx = -0.5;
        legLx = dash ? 0.9 : 0.4; legRx = dash ? -0.8 : -0.3; kneeLx = dash ? 0.5 : 0.25; kneeRx = dash ? 0.75 : 0.3;
        headX = -0.34;
        lambda = 44;
        break;
      }
      default: break;
    }

    // ---------------- spring chain (v3.1): hips lead → spine → shoulder → elbow → wrist, each slower & looser
    const S = this.pPose, d = dt;
    if (directBody) {
      // tumble / vault: the torso spins directly; the limbs still spring into their tuck
      rig.body.rotation.x = bodyX; rig.body.rotation.y = 0; rig.body.rotation.z = 0; rig.body.position.y = bodyY;
      S.bodyX.v = bodyX; S.bodyX.vel = 0; S.bodyY.v = bodyY; S.bodyY.vel = 0;
    } else {
      rig.body.rotation.x = this._spring(S.bodyX, bodyX, 30, 0.9, d);
      rig.body.rotation.y = this._spring(S.bodyTwist, bodyTwist, 26, 0.86, d);
      rig.body.rotation.z = this._spring(S.bodyRoll, bodyRoll, 22, 0.82, d);
      rig.body.position.y = this._spring(S.bodyY, bodyY, 30, 0.86, d);
    }
    rig.spine.rotation.x = this._spring(S.spineX, spineX, 24, 0.86, d);
    rig.spine.rotation.y = this._spring(S.spineY, spineY, 21, 0.8, d);
    rig.spine.rotation.z = this._spring(S.spineZ, spineZ, 18, 0.8, d);
    rig.chest.position.y = 1.44 + this._spring(S.chestY, chestY, 20, 0.9, d);
    rig.chest.rotation.x = this._spring(S.chestX, chestX, 18, 0.86, d);
    rig.head.rotation.x = this._spring(S.headX, headX, 16, 0.84, d);
    rig.head.rotation.y = this._spring(S.headY, headY, 14, 0.8, d);
    rig.armR.rotation.x = this._spring(S.armRx, armRx, 20, 0.72, d);
    rig.armR.rotation.y = this._spring(S.armRy, armRy, 20, 0.72, d);
    rig.armR.rotation.z = this._spring(S.armRz, armRz, 20, 0.72, d);
    rig.elbowR.rotation.x = this._spring(S.elbowRx, elbowRx, 16, 0.66, d);
    rig.elbowR.rotation.z = this._spring(S.elbowRz, elbowRz, 16, 0.66, d);
    rig.handR.rotation.x = this._spring(S.handRx, handRx, 12, 0.62, d);
    rig.armL.rotation.x = this._spring(S.armLx, armLx, 18, 0.78, d);
    rig.armL.rotation.y = this._spring(S.armLy, armLy, 18, 0.78, d);
    rig.armL.rotation.z = this._spring(S.armLz, armLz, 18, 0.78, d);
    rig.elbowL.rotation.x = this._spring(S.elbowLx, elbowLx, 14, 0.7, d);
    rig.elbowL.rotation.z = this._spring(S.elbowLz, elbowLz, 14, 0.7, d);
    rig.legL.rotation.x = this._spring(S.legLx, legLx, 28, 0.86, d);
    rig.legL.rotation.z = this._spring(S.legLz, legLz, 20, 0.86, d);
    rig.legR.rotation.x = this._spring(S.legRx, legRx, 28, 0.86, d);
    rig.legR.rotation.z = this._spring(S.legRz, legRz, 20, 0.86, d);
    rig.kneeL.rotation.x = this._spring(S.kneeLx, kneeLx, 24, 0.82, d);
    rig.kneeR.rotation.x = this._spring(S.kneeRx, kneeRx, 24, 0.82, d);

    // ---- v4 GLB pose layer: the spine / chest springs are folded back onto the mounted knight (the hip pivot
    //      `body` already carries the whole model), then the hit flash tints the PBR materials.
    if (rig.attached) {
      rig.modelPivot.rotation.x = rig.spine.rotation.x * 0.85 + rig.chest.rotation.x * 0.55;
      rig.modelPivot.rotation.y = rig.spine.rotation.y * 0.8 + rig.body.rotation.y * 0.22;
      rig.modelPivot.rotation.z = rig.spine.rotation.z * 0.8;
      rig.modelPivot.position.y = (rig.spine.position.y - 1.04) * 0.5 + (rig.chest.position.y - 1.44) * 0.55;
      const hitK = clamp(p.flashT / 0.30, 0, 1);
      const perfK = clamp(p.perfectFlashT / 0.34, 0, 1);
      const flK = Math.max(hitK * 0.95, perfK * 0.34);
      rig.setFlash(flK, perfK > hitK ? 0xffd27a : 0xff5a3a);
      // afterimage ghost for the hit frame / perfect dodge flash
      if (perfK > 0.8 && p.counterWindow > COUNTER_WINDOW - 0.02 && p.counterWindow > 0) this._spawnAfterimage(0xe0a860, 0.36, 0.3);
    }

    // ---- v4.2: elastic squash & stretch on the mounted knight + floor-clearance clamp (a roll tumble or a
    //      quickstep lean may never push the helmet / cape through the flagstones) + warm back-lit sheen
    this._applySquash(rig, this.hitstop > 0 ? 0 : dt);
    this._floorClampRig(rig, gy, 0.004);
    {
      const wl = this._nearestWarmLight(p.pos.x, p.pos.z, true);
      const prox = clamp(1 - wl.d / 6.5, 0, 1);
      this._updateSheen(rig, wl, 0.15 + 0.12 * prox + (p.perfectFlashT > 0 ? 0.08 : 0));
    }

    // v2: physics cape, plume lag, glowing visor, blade ribbon trail
    rig.cape.update(rig, dt, t, { floorY: gy });
    const rush = (p.state === 'run' ? 0.9 : 0) + (p.state === 'roll' || p.state === 'lance' || p.state === 'thrust' || p.state === 'roll_slash' ? 1.5 : 0) + (p.state === 'leap' ? 1.2 : 0);
    for (let i = 0; i < rig.plumeSegs.length; i++) {
      const seg = rig.plumeSegs[i];
      seg.rotation.x = damp(seg.rotation.x, seg.userData.base + rush * 0.24 + Math.sin(t * 3.4 + i * 0.85) * 0.07, 10, dt);
      seg.rotation.z = Math.sin(t * 2.6 + i * 0.7) * 0.05;
    }
    rig.visorGlow.material.opacity = 0.4 + 0.14 * Math.sin(t * 5.2) + (p.state === 'riposte' ? 0.3 : 0) + (p.state === 'cinder' || p.state === 'thrust' || p.state === 'sunder' ? 0.2 : 0);
    rig.bladeGlow.material.opacity = 0.3 + 0.1 * Math.sin(t * 5) + (this._trailSlot === 0 ? 0.25 : 0);
    rig.bladeGlow.material.color.setHex(this._trailSlot === 0 ? 0xffb060 : 0xffd590);
    this._updateBladeTrail(p);
  }

  /** Pushes blade base/tip world samples into the ribbon trail while a swing is in its active arc. */
  _updateBladeTrail(p) {
    const color = TRAIL_COLORS[p.state];
    let want = false;
    if (color !== undefined && p.state !== 'dead') {
      const k0 = p.hitTime - 0.12;
      const k1 = p.hitTime + 0.14;
      if (p.stateT >= k0 && p.stateT <= k1) want = true;
    }
    if (want) {
      if (this._trailSlot !== 0) { this.effects.trailStart(0, color); this._trailSlot = 0; }
      const rig = this.playerRig;
      rig.root.updateMatrixWorld(true);
      const base = this._v1.set(0, -0.2, 0).applyMatrix4(rig.sword.matrixWorld);
      const tip = this._v2.set(0, -1.25, 0).applyMatrix4(rig.sword.matrixWorld);
      if (this._trailTip.distanceToSquared(tip) > 0.0004) {
        this._trailTip.copy(tip);
        this.effects.trailPush(0, base.x, base.y, base.z, tip.x, tip.y, tip.z, 0.24);
      }
    } else if (this._trailSlot === 0) {
      this.effects.trailStop(0);
      this._trailSlot = -1;
    }
  }

  _poseBoss(dt) {
    const rig = this.bossRig, b = this.boss, t = this.time, p2 = b.phase === 2;
    const bgy = this._floorY(b.pos.x, b.pos.z);
    rig.root.position.set(b.pos.x, bgy, b.pos.z);
    rig.root.rotation.y = b.yaw;
    rig.shadow.position.set(b.pos.x, bgy + 0.03, b.pos.z);

    // v3.1 defaults: the Warden breathes — shoulders heave, weight rocks with each stride, the greatsword hangs
    // heavy in the right hand and sways a beat behind the body.
    const walk = b.moveAmt, ws = Math.sin(b.walkPhase), wc = Math.cos(b.walkPhase);
    let armRx = -1.0 + Math.sin(t * 1.6) * 0.045, armRy = 0, armRz = 0.22 + Math.sin(t * 0.8) * 0.025;
    let elbowRx = -0.22 + Math.sin(t * 1.6 + 0.6) * 0.03;
    let armLx = -0.06 - ws * 0.2 * walk, armLy = 0, armLz = -0.26, elbowLx = -0.2;
    let bodyX = 0.03 + 0.05 * walk + Math.sin(t * 1.6 + 0.5) * 0.012;
    let bodyY = 2.15 + Math.sin(t * 1.6) * 0.05 + Math.abs(wc) * 0.14 * walk;
    let bodyTwist = ws * 0.06 * walk, bodyRoll = ws * 0.03 * walk;
    let spineX = Math.sin(t * 1.6 + 0.3) * 0.02, spineY = -ws * 0.12 * walk + Math.sin(t * 0.6) * 0.02, spineZ = ws * 0.05 * walk;
    let spineYpos = 2.45 + Math.sin(t * 1.6 + 0.2) * 0.035;          // shoulder heave
    let headX = 0.06 + Math.sin(t * 1.6 + 0.8) * 0.02, headY = -ws * 0.08 * walk;
    let legLx = ws * 0.4 * walk, legRx = -ws * 0.4 * walk;
    let kneeLx = 0.05 + Math.max(0, -ws) * 0.5 * walk, kneeRx = 0.05 + Math.max(0, ws) * 0.5 * walk;
    let lambda = 10;
    const deadK = b.state === 'dead' ? clamp(b.stateT / 1.8, 0, 1) : 0;

    switch (b.state) {
      case 'idle': break;     // defaults above already carry the idle breathing + walk
      case 'sweep_tele': {
        // anticipation: the whole torso coils back, shoulders load, knees sink
        const k = easeOutCubic(clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1));
        bodyTwist = 0.75 * k; bodyX = 0.05; bodyY = 2.15 - 0.12 * k;
        spineY = 0.52 * k; spineZ = -0.06 * k; spineYpos = 2.45 - 0.06 * k;
        armRx = lerp(-1.0, -0.3, k); armRz = lerp(0.22, 1.45, k); elbowRx = lerp(-0.22, -0.95, k);
        armLx = -0.35 * k; armLz = -0.6 * k; elbowLx = -0.4 * k;
        legRx = -0.12 * k; kneeLx = 0.2 * k + 0.05; kneeRx = 0.34 * k + 0.05; headY = 0.16 * k;
        lambda = 14;
        break;
      }
      case 'sweep_hit': {
        // explosive release — the hips fire first, the shoulder and elbow whip after (spring lag gives the trail)
        const k = easeOutCubic(clamp(b.stateT / 0.3, 0, 1));
        bodyTwist = lerp(0.75, -0.9, k); bodyX = 0.12; bodyRoll = -0.04 * k;
        spineY = lerp(0.52, -0.82, k); spineZ = 0.07 * k;
        armRx = lerp(-0.3, -0.85, k); armRz = 1.38; elbowRx = lerp(-0.95, 0.14, k);
        armLx = -0.35; armLz = -0.6; elbowLx = -0.35;
        legRx = 0.16 * k; kneeRx = 0.3 * k + 0.05; kneeLx = 0.2 * k + 0.05;
        lambda = 34;
        break;
      }
      case 'slam_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        armRx = lerp(-1.0, -2.95, k); armRz = lerp(0.22, 0.06, k); elbowRx = lerp(-0.22, -0.7, k);
        armLx = lerp(-0.06, -2.55, k); armLz = lerp(-0.26, -0.05, k); elbowLx = lerp(-0.2, -0.62, k);
        bodyX = lerp(0, -0.22, k); bodyY = 2.15 + 0.1 * k; spineX = -0.16 * k; spineYpos = 2.45 + 0.15 * k;
        headX = -0.05 * k; kneeLx = 0.05 + 0.24 * k; kneeRx = 0.05 + 0.24 * k;
        lambda = 12;
        break;
      }
      case 'slam_hit': {
        // the blade crashes down: the spine folds, shoulders drop, knees absorb the weight
        armRx = -0.62; armRz = 0.04; elbowRx = -0.06; armLx = -0.55; armLz = -0.05; elbowLx = -0.06;
        bodyX = 0.46; bodyY = 2.15 - 0.38; headX = 0.25; spineX = 0.3; spineYpos = 2.45 - 0.2;
        legLx = -0.25; legRx = 0.22; kneeLx = 0.6; kneeRx = 0.48;
        lambda = 34;
        break;
      }
      case 'charge_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        bodyX = 0.32 * k; bodyY = 2.15 - 0.45 * k; spineX = 0.16 * k; spineYpos = 2.45 - 0.12 * k;
        armRx = lerp(-1.0, -1.32, k); armRz = lerp(0.22, 0.05, k); elbowRx = lerp(-0.22, -0.6, k);
        armLx = -0.65 * k; armLz = -0.45 * k; elbowLx = -0.5 * k;
        legLx = 0.35 * k; legRx = -0.3 * k; kneeLx = 0.05 + 0.55 * k; kneeRx = 0.05 + 0.45 * k;
        headX = -0.12 * k;
        lambda = 14;
        break;
      }
      case 'charge_go': {
        const s = Math.sin(b.walkPhase);
        bodyX = 0.36; bodyY = 2.15 - 0.42 + Math.abs(s) * 0.1; spineX = 0.18;
        armRx = -1.32; armRz = 0.05; elbowRx = -0.6; armLx = -0.65; armLz = -0.45; elbowLx = -0.5;
        legLx = s * 0.75; legRx = -s * 0.75; kneeLx = 0.3 + Math.max(0, -s) * 0.6; kneeRx = 0.3 + Math.max(0, s) * 0.6;
        headX = -0.12; lambda = 30;
        break;
      }
      case 'whirl_tele': {
        const k = easeOutCubic(clamp(b.stateT / b.stateDur, 0, 1));
        armRx = lerp(-1.0, 0, k); armRz = lerp(0.22, 1.45, k); elbowRx = lerp(-0.22, -0.1, k);
        armLx = lerp(-0.06, 0, k); armLz = lerp(-0.26, -1.45, k); elbowLx = lerp(-0.2, -0.1, k);
        bodyX = -0.08 * k; bodyY = 2.15 + 0.15 * k; spineX = -0.06 * k; spineYpos = 2.45 + 0.12 * k;
        kneeLx = 0.05 + 0.2 * k; kneeRx = 0.05 + 0.2 * k;
        lambda = 12;
        break;
      }
      case 'whirl_spin': {
        armRx = 0; armRz = 1.45; elbowRx = -0.1; armLx = 0; armLz = -1.45; elbowLx = -0.1;
        bodyX = 0.05; bodyY = 2.15 + 0.12; spineYpos = 2.45 + 0.1; spineX = 0.04;
        legLx = 0.15; legRx = -0.15; kneeLx = 0.25; kneeRx = 0.25;
        lambda = 26;
        break;
      }
      case 'sweep2_tele': {
        const k = easeOutCubic(clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1));
        bodyTwist = 0.75 * k; bodyX = 0.05; bodyY = 2.15 - 0.12 * k;
        spineY = 0.52 * k; spineZ = -0.06 * k;
        armRx = lerp(-1.0, -0.3, k); armRz = lerp(0.22, 1.45, k); elbowRx = lerp(-0.22, -0.95, k);
        armLx = -0.35 * k; armLz = -0.6 * k; elbowLx = -0.4 * k;
        legRx = -0.12 * k; kneeLx = 0.2 * k + 0.05; kneeRx = 0.34 * k + 0.05;
        lambda = 20;
        break;
      }
      case 'slam_hold': {
        const shake = Math.sin(t * 42) * 0.02;
        armRx = -2.95; armRz = 0.06; elbowRx = -0.7; armLx = -2.55; armLz = -0.05; elbowLx = -0.62;
        bodyX = -0.26 + shake; bodyY = 2.15 + 0.12; headX = -0.08; spineX = -0.18; spineYpos = 2.45 + 0.16;
        kneeLx = 0.28; kneeRx = 0.28;
        lambda = 16;
        break;
      }
      case 'phase_shift': {
        const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
        const kneel = Math.sin(Math.PI * clamp(k * 1.15, 0, 1));
        // v4.2: a full knee-drop — the silhouette compresses down from the soles (see _applySquash kneelComp), bows & tilts
        bodyX = 0.16 + 0.12 * kneel; bodyY = 2.15; spineX = 0.14 * kneel; spineZ = Math.sin(t * 1.8 + 0.3) * 0.14 * kneel; spineYpos = 2.45 - 0.1 * kneel;
        bodyRoll = (0.08 + Math.sin(t * 1.5 + 0.7) * 0.05) * kneel;
        armRx = lerp(-1.0, -0.5, kneel); armRz = lerp(0.22, 0.04, kneel); elbowRx = lerp(-0.22, -0.05, kneel);
        armLx = lerp(-0.06, -0.5, kneel); armLz = lerp(-0.26, -0.05, kneel); elbowLx = lerp(-0.2, -0.1, kneel);
        legLx = 0.55 * kneel; legRx = -0.38 * kneel; kneeLx = 0.05 + 1.05 * kneel; kneeRx = 0.05 + 0.8 * kneel; headX = 0.4 * kneel;
        lambda = 14;
        break;
      }
      case 'last_stand': {
        const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
        const sway = Math.sin(t * 1.4) * 0.02;
        bodyX = 0.14 + sway; bodyY = 2.15; spineX = 0.14; spineYpos = 2.45 - 0.12;
        bodyRoll = 0.075 + Math.sin(t * 1.3) * 0.045;
        armRx = 0.5; armRz = -0.2; elbowRx = 0.1; armLx = 0.45; armLz = 0.25; elbowLx = 0.1;
        headX = 0.45; legLx = 0.58 * (1 - k * 0.4); legRx = -0.4; kneeLx = 0.9; kneeRx = 0.8;
        lambda = 10;
        break;
      }
      case 'stagger': {
        // v4.2 knee-drop: the wide-hemmed static colossus compresses down from its soles (kneelComp 22 %), bows a
        // little, hangs its head and lets the torso tilt/sway — the hem stays planted on the flagstones
        const sway = Math.sin(t * 2.4) * 0.022;
        bodyX = 0.12 + sway; bodyY = 2.15; spineX = 0.14; spineY = Math.sin(t * 1.9) * 0.06; spineZ = Math.sin(t * 1.7 + 0.4) * 0.16; spineYpos = 2.45 - 0.12;
        bodyRoll = 0.085 + Math.sin(t * 1.7 + 0.4) * 0.06;
        armRx = 0.55; armRz = -0.15; elbowRx = 0.14; armLx = 0.45; armLz = 0.2; elbowLx = 0.1;
        headX = 0.45; legLx = 0.62; legRx = -0.42; kneeLx = 1.15; kneeRx = 0.85;
        lambda = 16;
        break;
      }
      case 'stunned': {
        const sway = Math.sin(t * 1.7) * 0.028;
        bodyX = 0.13 + sway; bodyY = 2.15; spineX = 0.14; spineY = Math.sin(t * 1.3) * 0.07; spineZ = Math.sin(t * 1.4 + 1.1) * 0.14; spineYpos = 2.45 - 0.12;
        bodyRoll = 0.075 + Math.sin(t * 1.4 + 1.1) * 0.055;
        armRx = 0.6; armRz = -0.22; elbowRx = 0.12; armLx = 0.55; armLz = 0.26; elbowLx = 0.1;
        headX = 0.48; legLx = 0.6; legRx = -0.45; kneeLx = 1.1; kneeRx = 0.9;
        lambda = 14;
        break;
      }
      case 'recover': {
        // v3.1: the swing carries through — the blade drags out wide and the body slowly straightens (weight returning)
        const k = clamp(b.stateT / Math.max(0.01, b.stateDur), 0, 1);
        const e = easeOutCubic(k);
        bodyX = 0.28 * (1 - e); bodyY = 2.15 - 0.22 * (1 - e); bodyTwist = -0.25 * (1 - e);
        spineX = 0.1 * (1 - e); spineY = -0.3 * (1 - e); spineYpos = 2.45 - 0.08 * (1 - e);
        armRx = lerp(-0.7, -1.0, e); armRz = lerp(1.2, 0.22, e); elbowRx = lerp(0.1, -0.22, e);
        armLx = -0.2; armLz = -0.3; elbowLx = -0.25;
        kneeLx = 0.05 + 0.2 * (1 - e); kneeRx = 0.05 + 0.2 * (1 - e);
        lambda = 12;
        break;
      }
      case 'dead': {
        bodyX = easeOutCubic(deadK) * 1.2;
        bodyY = 2.15 - easeOutCubic(deadK) * 1.55; spineX = 0.3 * deadK; spineYpos = 2.45 - 0.2 * deadK;
        armRx = 0.35; armRz = 0.35; elbowRx = 0.05; armLx = 0.3; armLz = -0.4; elbowLx = 0.05;
        headX = 0.55; legLx = 0.4; legRx = -0.3; kneeLx = 0.6; kneeRx = 0.5;
        lambda = 6;
        break;
      }
      default: break;
    }

    // ---------------- spring chain: heavy, slightly under-damped so the greatsword trails and settles on its own
    const S = this.bPose, d = dt;
    rig.body.rotation.x = this._spring(S.bodyX, bodyX, 14, 0.86, d);
    rig.body.rotation.y = this._spring(S.bodyTwist, bodyTwist, 12, 0.8, d);
    rig.body.rotation.z = this._spring(S.bodyRoll, bodyRoll, 10, 0.8, d);
    rig.body.position.y = this._spring(S.bodyY, bodyY, 14, 0.8, d);
    rig.spine.rotation.x = this._spring(S.spineX, spineX, 11, 0.82, d);
    rig.spine.rotation.y = this._spring(S.spineY, spineY, 10, 0.72, d);
    rig.spine.rotation.z = this._spring(S.spineZ, spineZ, 9, 0.72, d);
    rig.spine.position.y = this._spring(S.spineYpos, spineYpos, 10, 0.78, d);
    rig.head.rotation.x = this._spring(S.headX, headX, 8, 0.8, d);
    rig.head.rotation.y = this._spring(S.headY, headY, 8, 0.78, d);
    rig.armR.rotation.x = this._spring(S.armRx, armRx, 10, 0.66, d);
    rig.armR.rotation.y = this._spring(S.armRy, armRy, 10, 0.66, d);
    rig.armR.rotation.z = this._spring(S.armRz, armRz, 10, 0.66, d);
    rig.elbowR.rotation.x = this._spring(S.elbowRx, elbowRx, 8.5, 0.62, d);
    rig.armL.rotation.x = this._spring(S.armLx, armLx, 9, 0.7, d);
    rig.armL.rotation.y = this._spring(S.armLy, armLy, 9, 0.7, d);
    rig.armL.rotation.z = this._spring(S.armLz, armLz, 9, 0.7, d);
    rig.elbowL.rotation.x = this._spring(S.elbowLx, elbowLx, 8, 0.64, d);
    rig.legL.rotation.x = this._spring(S.legLx, legLx, 13, 0.86, d);
    rig.legR.rotation.x = this._spring(S.legRx, legRx, 13, 0.86, d);
    rig.kneeL.rotation.x = this._spring(S.kneeLx, kneeLx, 12, 0.84, d);
    rig.kneeR.rotation.x = this._spring(S.kneeRx, kneeRx, 12, 0.84, d);

    // ---- v4 GLB pose layer: spine springs folded into the mounted colossus + hit flash on the PBR armour
    if (rig.attached) {
      rig.modelPivot.rotation.x = rig.spine.rotation.x * 0.9;
      rig.modelPivot.rotation.y = rig.spine.rotation.y * 0.8 + rig.body.rotation.y * 0.15;
      rig.modelPivot.rotation.z = rig.spine.rotation.z * 0.9;
      rig.modelPivot.position.y = (rig.spine.position.y - 2.45) * 0.7;
      rig.setFlash(clamp(b.hitFlash, 0, 1) * 0.95, p2 ? 0xffb070 : 0xffd9a6);
    }

    // ---- v4.2 hit reaction: backward reel impulse (heavy / parry / art) + forced kneel-buckle overlay
    const rt = Math.min(b.reelT, b.reelDur);
    const reelK = b.reelDur > 0 && rt < b.reelDur ? b.reel * Math.exp(-rt * 9.5) * Math.cos(rt * 14) : 0;
    let buckleK = 0;
    if (b.kneelDur > 0 && b.kneelT < b.kneelDur) {
      const u = clamp(b.kneelT / b.kneelDur, 0, 1);
      buckleK = b.kneelAmp * Math.sin(Math.PI * Math.pow(u, 0.72));
    }
    const stateKneel = (b.state === 'stagger' || b.state === 'stunned') ? 1
      : (b.state === 'last_stand' ? 0.92
      : (b.state === 'phase_shift' ? Math.sin(Math.PI * clamp(b.stateT / Math.max(0.01, b.stateDur) * 1.15, 0, 1)) : 0));
    this.bossReelShape = reelK; this.bossKneelK = Math.max(stateKneel, buckleK);
    if (rig.attached) {
      if (Math.abs(reelK) > 0.001) {
        // the upper body snaps backwards from the hip and the torso — never from the feet (the robe stays planted)
        rig.body.rotation.x -= 0.115 * reelK;
        rig.modelPivot.rotation.x -= 0.135 * reelK;
        rig.body.position.y += 0.03 * Math.max(0, reelK);
      }
      if (buckleK > 0.001) {
        // knee-buckle: slight bow + torso tilt & sway; the silhouette compression comes from _applySquash(kneelK)
        const tilt = 0.10 + Math.sin(t * 2.1) * 0.06;
        rig.body.rotation.x += 0.12 * buckleK;
        rig.body.rotation.z += tilt * buckleK;
        rig.modelPivot.rotation.x += 0.06 * buckleK;
        rig.modelPivot.rotation.z += 0.08 * buckleK * Math.sin(t * 1.6 + 0.5);
        rig.spine.rotation.x += 0.05 * buckleK;
        rig.head.rotation.x += 0.10 * buckleK;
      }
      // ---- v4.2 elastic squash & stretch + knee compression + floor-clearance clamp (robe hem / sword tip never sink)
      this._applySquash(rig, this.hitstop > 0 ? 0 : dt, Math.max(stateKneel, buckleK));
      this._floorClampRig(rig, bgy, 0.004);
      const wl = this._nearestWarmLight(b.pos.x, b.pos.z, false);
      const prox = clamp(1 - wl.d / 7.5, 0, 1);
      this._updateSheen(rig, wl, 0.17 + (p2 ? 0.10 : 0) + (stateKneel > 0.5 ? 0.08 : 0) + 0.08 * prox);
    }

    // v3.1 warm rim light hugging the Warden's back (camera-relative) — the silhouette pops out of the haze
    const rim = this.arena ? this.arena.bossRim : null;
    if (rim) {
      const cam = this.camera;
      const rx = b.pos.x - cam.position.x, rz = b.pos.z - cam.position.z;
      const rl = Math.hypot(rx, rz) || 1;
      rim.position.set(b.pos.x + (rx / rl) * 3.2, bgy + 4.4, b.pos.z + (rz / rl) * 3.2);
      const rimBase = this.quality === 'low' ? 0 : (this.quality === 'high' ? 30 : 18);
      rim.intensity = rimBase * (p2 ? 1.25 : 1) * (b.state === 'dead' ? 0.2 : 1);
    }

    // ---- emissive states: eyes, blade, seams
    const mats = rig.mats;
    const fl = b.hitFlash;
    const em = fl > 0 ? 0.075 * fl : 0;
    mats.stone.emissive.setRGB(em, em * 0.55, em * 0.28);
    mats.stoneDark.emissive.setRGB(em, em * 0.55, em * 0.28);
    mats.stoneLight.emissive.setRGB(em, em * 0.55, em * 0.28);
    mats.swordStone.emissive.setRGB(em, em * 0.55, em * 0.28);

    // telegraph eye boil
    let eyeBoost = 1;
    if (['sweep_tele', 'sweep2_tele', 'slam_tele', 'slam_hold', 'charge_tele', 'whirl_tele'].includes(b.state)) eyeBoost = 1.2 + 0.45 * Math.sin(t * 24);
    if (b.state === 'stagger' || b.state === 'stunned' || b.state === 'last_stand' || b.state === 'phase_shift') eyeBoost = 0.45;
    if (b.state === 'dead') eyeBoost = Math.max(0, 0.8 - b.stateT * 0.6);
    const eyeCol = p2 ? 0xffa040 : 0xff3a1e;
    mats.eye.color.setHex(eyeCol);
    mats.eyeGlow.color.setHex(p2 ? 0xffa040 : 0xff4422);
    rig.eyeGlowL.scale.setScalar(0.42 * eyeBoost);
    rig.eyeGlowR.scale.setScalar(0.42 * eyeBoost);
    mats.eyeGlow.opacity = 0.62 * clamp(eyeBoost, 0.2, 1.5);

    // blade fire in phase 2
    const edgeCol = p2 ? 0xff7a2a : 0xffc27a;
    mats.swordEdge.color.setHex(edgeCol);
    let bladeGlow = p2 ? 0.42 + 0.14 * Math.sin(t * 6) : 0.0;
    if (b.state === 'whirl_tele' || b.state === 'whirl_spin') bladeGlow = 0.85;
    if (b.state === 'slam_tele') bladeGlow = Math.max(bladeGlow, 0.5 + 0.25 * Math.sin(t * 20));
    if (b.state === 'dead') bladeGlow *= Math.max(0, 1 - b.stateT * 0.7);
    rig.swordGlow.material.opacity = bladeGlow;
    rig.swordGlow.material.color.setHex(p2 ? 0xff7a2a : 0xffb060);

    // core sigil pulse
    const coreBoost = (p2 ? 1.2 : 0.8) + 0.18 * Math.sin(t * 3.4);
    mats.core.color.setRGB(clamp(coreBoost, 0, 2), clamp(coreBoost * 0.62, 0, 2), clamp(coreBoost * 0.2, 0, 2));
    rig.coreGlow.scale.setScalar(1.4 * coreBoost + 0.2 * Math.sin(t * 7));
    // v2: rotating ember core rings, shoulder vent glow, rune-etched blade
    rig.coreRingA.rotation.z += dt * 0.8;
    rig.coreRingB.rotation.z -= dt * 1.25;
    rig.coreRingC.rotation.z += dt * 1.9;
    rig.coreRingB.rotation.x = Math.sin(t * 0.7) * 0.3;
    rig.coreRingC.rotation.y = Math.cos(t * 0.9) * 0.35;
    mats.runeGlow.color.setHex(p2 ? 0xffa040 : 0xffd28a);
    mats.coreRune.color.setHex(p2 ? 0xff9a3a : 0xffc27a);
    if (p2) mats.coreRune.color.multiplyScalar(1.2 + 0.22 * Math.sin(t * 6));
    let gapK = p2 ? clamp(0.55 + 0.25 * Math.sin(t * 7 + 0.4), 0, 1) : 0;
    if (b.state === 'dead' || b.state === 'stagger' || b.state === 'stunned' || b.state === 'last_stand' || b.state === 'phase_shift') gapK *= 0.25;
    mats.gapGlow.opacity = gapK;
    mats.gapGlow.color.setHex(0xff7a2a);
    // vent glow sprites follow the shoulder gaps
    for (const sh of rig.shards) sh.glow.material.opacity = (p2 ? 0.55 : 0.45) + gapK * 0.3;

    // floating shoulder shards orbit
    for (const sh of rig.shards) {
      const a = t * (p2 ? 1.6 : 0.9) + sh.phase + sh.k * 2.1;
      const rr = 0.55 + 0.2 * Math.sin(t * 1.3 + sh.phase);
      sh.glow.position.set(sh.side * (1.28 + Math.cos(a) * rr * 0.5), 4.05 + Math.sin(a) * 0.38, Math.sin(a) * rr);
      sh.mesh.position.copy(sh.glow.position);
      sh.mesh.rotation.y = t * 1.4 + sh.phase;
      sh.glow.material.color.setHex(p2 ? 0xff8a3a : 0xffc060);
    }
    // banners sway
    rig.bannerL.rotation.x = 0.12 + Math.sin(t * 1.8) * 0.06 + (b.state === 'charge_go' ? 0.5 : 0);
    rig.bannerR.rotation.x = 0.16 + Math.sin(t * 2.1 + 1) * 0.07 + (b.state === 'charge_go' ? 0.55 : 0);

    // phase-2 burning embers aura
    if (p2 && b.state !== 'dead' && Math.random() < dt * 8) {
      this.effects.embers(new THREE.Vector3(b.pos.x, 1.0 + Math.random() * 3.5, b.pos.z), { count: 1, spread: 1.2, up: 1.4, size: 0.18, life: 0.8 });
    }
    // stunned: dizzy sparks
    if (b.state === 'stunned' && Math.random() < dt * 10) {
      this.effects.sparks(new THREE.Vector3(b.pos.x + rand(-0.5, 0.5), 4.0, b.pos.z + rand(-0.5, 0.5)), { count: 2, color: 0xffd27a, speed: 2, life: 0.5, size: 0.14, up: 1, gravity: 2 });
    }
    if (b.state === 'stagger' && Math.random() < dt * 12) {
      this.effects.embers(new THREE.Vector3(b.pos.x, 1.5 + Math.random() * 2.5, b.pos.z), { count: 1, spread: 1.2, up: 1.6, size: 0.2, life: 0.8, color: 0xffc060 });
    }
  }

  // ================================================================ v3.1 Practice Beats (diegetic tutorial)
  /** Called at the end of the intro / on a skipped intro: first visit (or ?tutorial=1 / TRAINING) enters Practice Beats. */
  _maybeStartTutorial() {
    let q = null; try { q = new URLSearchParams(location.search); } catch (e) { q = null; }
    const off = !!q && q.get('tutorial') === '0';
    const forced = this.pendingTutorial || (!!q && q.get('tutorial') === '1');
    this.pendingTutorial = false;
    if (off) return false;
    if (!forced && this.profile.seenTutorial) return false;
    return this.startTutorial(true);
  }

  _tutDom() {
    if (!this._tutEls) {
      const root = document.getElementById('tut');
      this._tutEls = {
        root, steps: root ? [...root.querySelectorAll('.tut-step')] : [],
        skip: document.getElementById('tutSkip'),
      };
    }
    return this._tutEls;
  }

  _updateTutorialDom() {
    const d = this._tutDom(), tu = this.tutorial;
    if (d && d.root) {
      d.root.hidden = !tu.active;
      d.root.classList.toggle('done', tu.finished || (tu.active && tu.parryDone));
      d.steps.forEach((el, i) => {
        const done = tu.finished || i < tu.step || (i === 3 && tu.parryDone);
        el.classList.toggle('on', tu.active && !tu.finished && i === tu.step && !(i === 3 && tu.parryDone));
        el.classList.toggle('done', done);
      });
    }
    // v4 PC-only: the keycap chips in the practice panel carry the prompt (no touch pulses)
    const acts = ['', 'context', 'light', 'parry'];
    const live = tu.active && !tu.finished && tu.step < 4 && !(tu.step === 3 && tu.parryDone);
    tu.targetName = live ? (tu.step === 0 ? 'move' : acts[tu.step] || '') : '';
  }

  /** Start (or restart) the four-beat practice lesson. Never blocks input; SKIP is always one tap away. */
  startTutorial(force = false) {
    if (this.over || this.player.dead) return false;
    if (!this.started) {
      this.started = true; this.introActive = false; this.introT = 5.0;
      document.body.classList.remove('intro');
      this.hud.setStart(false); this.hud.resetTransient();
      if (this.audio) { this.audio.init(); this.audio.setMusicState('p1'); }
    }
    if (!force && this.profile.seenTutorial && !this.pendingTutorial) return false;
    this.pendingTutorial = false;
    const p = this.player, b = this.boss, tu = this.tutorial;
    this.introActive = false; document.body.classList.remove('intro');
    tu.active = true; tu.finished = false; tu.step = 0; tu.stepT = 0; tu.t = 0;
    tu.moveDist = 0; tu.parryDone = false; tu.doneT = 0; tu.retryT = 0; tu.reason = '';
    tu.baseRoll = this.counters.rollCount; tu.baseLight = this.counters.lightCount; tu.baseStrike = 0;
    // clean practice stage: the Fallen at the south gate, the Warden waiting just out of reach
    p.pos.set(0, 0, 9.6); p.yaw = Math.PI; p.state = 'idle'; p.stateT = 0; p.velX = 0; p.velZ = 0; p.y = 0; p.vy = 0;
    p.stamina = p.maxStamina; p.buffer = null; p.bufferT = 0; p.hp = Math.max(p.hp, p.maxHp * 0.6);
    tu.lastX = p.pos.x; tu.lastZ = p.pos.z;
    b.pos.set(0, 0, 4.4); b.yaw = 0; b.state = 'idle'; b.stateT = 0; b.stateDur = 0; b.cooldown = 99; b.hitApplied = false;
    b.hp = b.maxHp; b.phase = 1; b.posture = 0; b.postureTimer = 0; b.attackPhase = 0;
    this.lockOn = true; this.camYaw = 0; this.camPitch = this.touchMode ? 0.32 : 0.19; this._camInit = false;
    this.profile.seenTutorial = true; this.saveProfile();
    document.body.classList.add('tutorial-on');
    this._updateTutorialDom();
    return true;
  }

  skipTutorial() {
    if (!this.tutorial.active) return false;
    this._endTutorial('skipped');
    return true;
  }

  _endTutorial(reason) {
    const tu = this.tutorial, b = this.boss;
    if (!tu.active) return;
    tu.active = false; tu.finished = reason === 'done'; tu.reason = reason; tu.targetName = '';
    document.body.classList.remove('tutorial-on');
    if (b.state === 'sweep_tele' || b.state === 'sweep_hit') { b.hitApplied = true; this.setBossState('idle', 0); }
    b.cooldown = reason === 'done' ? 2.2 : 2.6;
    this.lastAction = reason === 'done' ? 'tutorial_complete' : 'tutorial_skipped';
    if (reason === 'done') {
      if (this.audio && this.audio.playBell) this.audio.playBell(392, 0.14);
      this.hud.hintStrip(this.touchMode ? 'MOVE · ROLL · LIGHT · PARRY — THE HALL IS YOURS' : 'WASD · SPACE · J · K · F · R — H: HOW TO FIGHT', 5.0);
    }
    this._updateTutorialDom();
  }

  _tutAdvance(step) {
    const tu = this.tutorial;
    tu.step = step; tu.stepT = 0; tu.retryT = 0;
    if (step === 2) tu.baseStrike = this._tutStrikes();     // any swing counts from here (light, heavy, roll slash, thrust…)
    if (step === 3) tu.retryT = 0.45;      // a short breath, then the Warden winds up the first slow sweep
    this.lastAction = 'tutorial_step_' + step;
    this._updateTutorialDom();
  }

  _tutStrikes() {
    const c = this.counters;
    return c.lightCount + c.heavyCount + c.rollSlashCount + c.thrustCount + c.sunderCount;
  }

  /** Four hand-pressed beats: MOVE → ROLL → STRIKE → PARRY. Watches the existing counters; never blocks a button. */
  _updateTutorial(dt) {
    const tu = this.tutorial, p = this.player, b = this.boss;
    if (!tu.active) return;
    tu.t += dt; tu.stepT += dt;
    b.cooldown = 99;                                  // the Warden only attacks when the lesson asks him to
    tu.moveDist += Math.hypot(p.pos.x - tu.lastX, p.pos.z - tu.lastZ);
    tu.lastX = p.pos.x; tu.lastZ = p.pos.z;
    if (p.hp <= 0 || p.state === 'dead') { this._endTutorial('skipped'); return; }
    if (tu.step === 0) {
      if (tu.moveDist >= 1.8) this._tutAdvance(1);
    } else if (tu.step === 1) {
      if (this.counters.rollCount > tu.baseRoll) this._tutAdvance(2);
    } else if (tu.step === 2) {
      if (this._tutStrikes() > (tu.baseStrike || 0)) this._tutAdvance(3);
    } else if (tu.step === 3) {
      if (tu.retryT > 0) tu.retryT -= dt;
      if (!tu.parryDone) {
        // keep the Warden squared up and at arm's length
        const ddx = p.pos.x - b.pos.x, ddz = p.pos.z - b.pos.z; const dd = Math.hypot(ddx, ddz) || 1;
        if (b.state === 'idle' || b.state === 'recover') {
          b.yaw = Math.atan2(ddx, ddz);
          if (dd > 4.6) { const k = Math.min(dd - 4.3, 2.2 * dt); b.pos.x += ddx / dd * k; b.pos.z += ddz / dd * k; }
        } else if (b.state === 'sweep_tele' || b.state === 'sweep_hit') {
          b.yaw = Math.atan2(ddx, ddz);              // the lesson sweep always faces the learner (never whiffs off-arc)
        }
        if (b.state === 'idle' && tu.retryT <= 0) {
          b.lastAttack = 'tutorial';
          b.yaw = Math.atan2(ddx, ddz);
          this.setBossState('sweep_tele', 1.15);     // slow, unmistakable telegraph
          if (this.audio && this.audio.telegraph) this.audio.telegraph('sweep');
          tu.retryT = 0.5;
        }
      } else {
        tu.doneT += dt;
        if (tu.doneT >= 0.9) this._endTutorial('done');
      }
    }
  }

  getTutorialState() {
    const tu = this.tutorial, d = this._tutDom();
    let targetBtn = '';
    return {
      active: !!tu.active, step: tu.step, stepT: +tu.stepT.toFixed(2), t: +tu.t.toFixed(2), moveDist: +tu.moveDist.toFixed(2),
      parryDone: !!tu.parryDone, finished: !!tu.finished, doneT: +tu.doneT.toFixed(2), retryT: +(tu.retryT || 0).toFixed(2),
      reason: tu.reason || '', layout: this.touchMode ? 'touch' : 'pc',
      panelVisible: !!(d && d.root && !d.root.hidden),
      onStep: d && d.steps ? d.steps.map((e) => e.classList.contains('on')) : [],
      doneStep: d && d.steps ? d.steps.map((e) => e.classList.contains('done')) : [],
      targetBtn, targetName: tu.targetName || '', seen: !!this.profile.seenTutorial, bossState: this.boss.state,
    };
  }

  /** v3.1 motion diagnostics for verification: joint angles + spring-chain state. */
  getPoseDebug() {
    const r = this.playerRig, br = this.bossRig, p = this.player, b = this.boss;
    return {
      bodyX: r.body.rotation.x, bodyY: r.body.position.y, bodyTwist: r.body.rotation.y, bodyRoll: r.body.rotation.z,
      spineX: r.spine.rotation.x, spineY: r.spine.rotation.y, spineZ: r.spine.rotation.z,
      chestY: r.chest.position.y, chestX: r.chest.rotation.x, headX: r.head.rotation.x, headY: r.head.rotation.y,
      armRx: r.armR.rotation.x, armRz: r.armR.rotation.z, elbowRx: r.elbowR.rotation.x, handRx: r.handR.rotation.x,
      armLx: r.armL.rotation.x, elbowLx: r.elbowL.rotation.x, legLx: r.legL.rotation.x, legRx: r.legR.rotation.x,
      kneeLx: r.kneeL.rotation.x, kneeRx: r.kneeR.rotation.x,
      gait: p.gait, gaitPhase: p.gaitPhase, bank: p.bank, turnRate: p.turnRate, settleT: p.settleT,
      velX: p.velX, velZ: p.velZ, speed: Math.hypot(p.velX, p.velZ),
      boss: { bodyX: br.body.rotation.x, bodyY: br.body.position.y, bodyTwist: br.body.rotation.y, spineY: br.spine.rotation.y, spineX: br.spine.rotation.x,
        spineYpos: br.spine.position.y, armRx: br.armR.rotation.x, armRz: br.armR.rotation.z, elbowRx: br.elbowR.rotation.x,
        legLx: br.legL.rotation.x, kneeLx: br.kneeL.rotation.x, kneeRx: br.kneeR.rotation.x, state: b.state, stateT: b.stateT },
      cam: { fov: this.camera.fov, roll: this.camRollK, px: this.camera.position.x, py: this.camera.position.y, pz: this.camera.position.z, fovVel: this.camFovVel },
    };
  }

  // ================================================================ main update
  update(dt) {
    if (!this.started) { this.updateMenu(dt); return; }
    if (this.introActive) { this._updateIntro(dt); return; }
    if (this.killcam.active) { this._updateKillcam(dt); return; }
    if (this.over && (this.epilogueActive || (this.victory && !this.endShown))) { this._updateOverSequence(dt); return; }
    if (this.over && this.defeat && !this.endShown && this.killcam.active) { this._updateKillcam(dt); return; }
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      if (this.hitstop < 0) this.hitstop = 0;
      this.effects.updateShake(dt);
      this.updateCamera(dt);
      this.updatePoses(dt);
      this.updateWarnings(dt);
      this.hud.update(dt);
      return;
    }
    // v2: brief slow-motion after riposte finishers
    let sdt = dt;
    if (this.slowmoT > 0) { this.slowmoT = Math.max(0, this.slowmoT - dt); sdt = dt * (this.slowmoScale || 0.35); if (this.slowmoT <= 0) this.slowmoScale = 0.35; }
    if (this.letterboxT > 0) this.letterboxT = Math.max(0, this.letterboxT - dt);
    this.time += sdt;
    this.frames++;
    if (this.autoParryT > 0) this.autoParryT -= dt;
    if (this.bannerCd > 0) this.bannerCd -= dt;
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) { this.comboCount = 0; this.comboLabel = ''; } }
    if (this.chainFlashT > 0) this.chainFlashT = Math.max(0, this.chainFlashT - dt);

    this.updatePlayer(sdt);
    this.updateBoss(sdt);
    if (this.tutorial.active) this._updateTutorial(sdt);
    if (this.boss.wave) this.updateWave(sdt);
    this.arena.update(sdt, { px: this.player.pos.x, pz: this.player.pos.z, bx: this.boss.pos.x, bz: this.boss.pos.z });
    this._drainArenaEvents();
    this.effects.update(sdt);
    if (this.afterimage) this.afterimage.update(sdt);
    this.effects.updateShake(sdt);
    this.updateCamera(sdt);
    this.updatePoses(sdt);
    this._updateMotionBlur(sdt);
    this.updateWarnings(sdt);
    this.hud.update(sdt);
    this._updateBarks(dt);
    this._pollGamepad();
    this._captureRecorder(sdt);
    this._updateMusicState();
    if (!this._barkDone.B7 && !this.over && this.boss.state !== 'dead' && this.boss.hp < this.boss.maxHp * 0.15 || (!this._barkDone.B7 && !this.over && this.player.hp > 0 && this.player.hp < this.player.maxHp * 0.20)) this.bark('B7');
    if (this.over && this.endT > 0 && !this.endShown) { this.endT -= dt; if (this.endT <= 0) this._showEnd(this.victory ? 'ending_a' : 'defeat'); }
  }

  _updateMusicState() {
    if (!this.audio || !this.audio.setMusicState) return;
    const b = this.boss, p = this.player, c = this.counters;
    if (this.over) return;
    let st = 'p1';
    if (b.state === 'last_stand') st = 'last_stand';
    else if (p.hp > 0 && p.hp < 30) st = 'low_hp';
    else if (b.phase === 2) st = 'p2';
    if (this.audio.state !== st) this.audio.setMusicState(st);
  }

  /** v3: standard-mapping gamepad poll (left stick move, A context, X light, Y heavy, B parry, LB cinder, RB lance, LT estus, Start pause, R3 lock). */
  _pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    let pads = [];
    try { pads = navigator.getGamepads() || []; } catch (e) { return; }
    const pad = pads && Array.from(pads).find((g) => g && g.connected);
    this.gamepadConnected = pad ? 1 : 0;
    if (!pad) { this._gpPrev = {}; return; }
    const ax = pad.axes || [];
    const dz = 0.22;
    const gx = Math.abs(ax[0] || 0) > dz ? ax[0] : 0;
    const gy = Math.abs(ax[1] || 0) > dz ? -ax[1] : 0;
    if (gx || gy) { this.input.x = gx; this.input.y = gy; }
    else if (this._gpStick) { this.input.x = 0; this.input.y = 0; }
    this._gpStick = !!(gx || gy);
    const btn = (i) => !!(pad.buttons && pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.5));
    const edge = (i) => { const now = btn(i); const was = !!this._gpPrev[i]; this._gpPrev[i] = now; return now && !was; };
    if (edge(0)) this.tryContext();
    if (edge(2)) this.tryLight();
    if (edge(3)) this.tryHeavy();
    if (edge(1)) this.tryParry();
    if (edge(4)) this.tryCinder();
    if (edge(5)) this.tryLance();
    if (edge(6)) this.tryEstus();
    if (edge(11)) this.toggleLock();
    if (edge(9)) { if (this.onGamepadStart) this.onGamepadStart(); }
    this._gpEdges = { a: edge(0), x: btn(2), y: btn(3), b: btn(1), lb: btn(4), rb: btn(5), lt: btn(6), start: btn(9), r3: btn(11) };
  }

  updateMenu(dt) {
    this.menuTime += dt;
    this.time += dt;
    // slow cinematic orbit around the arena while the title screen is up
    const a = 0.55 + Math.sin(this.menuTime * 0.07) * 0.45;
    const cam = this.camera;
    cam.position.set(Math.sin(a) * 15.5, 9.2 + Math.sin(this.menuTime * 0.11) * 0.8, Math.cos(a) * 15.5);
    cam.fov = 58; cam.updateProjectionMatrix();
    cam.lookAt(0, 2.4, 0);
    this.arena.update(dt);
    this.effects.update(dt);
    this.effects.updateShake(dt);
    this.arena.drainEvents();
    this._posePlayer(dt);
    this._poseBoss(dt);
    this.updateWarnings(dt);
    this.reticle.visible = false;
    this.motionBlur.k = 0; this.motionBlur.target = 0;
  }

  _showEnd(kind) {
    if (this.endShown) return;
    this.endShown = true;
    this.endingShown = kind;
    this.epilogueActive = false; this.choiceActive = false;
    document.body.classList.remove('epilogue', 'letterbox-on', 'killcam-on');
    document.body.classList.add('ended');
    this.hud.prompt(null);
    const c = this.counters;
    const pr = this.profile;
    if (kind === 'ending_a' || kind === 'ending_b' || kind === 'win') {
      pr.clears = (pr.clears || 0) + 1;
      pr.endings = (pr.endings || 0) | (kind === 'ending_b' ? 2 : 1);
      if (this.time > 1 && (!pr.bestTime || this.time < pr.bestTime)) pr.bestTime = +this.time.toFixed(2);
      pr.telemetry.endings.push(kind);
      const w = kind === 'win' ? 'ending_a' : kind;
      this.endingShown = w;
      this.saveProfile();
      this.hud.setProfile(pr);
    } else if (kind === 'defeat') {
      pr.telemetry.deaths = (pr.telemetry.deaths || 0) + 1;
      this.saveProfile();
    }
    const found = (pr.endings & 1 ? 1 : 0) + (pr.endings & 2 ? 1 : 0);
    if (kind === 'defeat') this.hud.setRetryHint(false);
    this.hud.setEnd(kind, {
      time: this.time,
      parries: c.parryCount,
      oathsBroken: c.pillarShatterCount,
      debris: this.arena.debrisCount(),
      endingsFound: found, endingsTotal: 2,
      bestTime: pr.bestTime || 0,
      nearMiss: kind === 'defeat' ? this.lastNearMiss : null,
    });
  }

  // ================================================================ render (DOM sync)
  render() {
    const p = this.player, b = this.boss;
    this.hud.setPlayer({ hp: p.hp, maxHp: p.maxHp, stamina: p.stamina, maxStamina: p.maxStamina, estus: p.estus, ember: p.ember, emberMax: EMBER_MAX });
    this.hud.setSkills({
      eCd: p.cdE, eMaxCd: CINDER_CD, qCd: p.cdQ, qMaxCd: LANCE_CD,
      eReady: p.ember >= CINDER_COST && p.cdE <= 0, qReady: p.ember >= LANCE_COST && p.cdQ <= 0,
      mendReady: p.ember >= MEND_COST && p.hp < p.maxHp && (p.state === 'idle' || p.state === 'run'),
      eCost: CINDER_COST, qCost: LANCE_COST, mendCost: MEND_COST, ember: p.ember,
    });
    const chainOpen = !!(p.chainFrom && p.chainT > 0);
    this.hud.setCombo({
      hits: this.comboCount, label: this.comboLabel,
      chain: chainOpen || this.chainFlashT > 0, chainMul: CHAIN_MULT,
      show: this.started && (this.comboCount > 0 || chainOpen || this.chainFlashT > 0),
    });
    const parts = [];
    // gkurttech #6: only exceptions earn a status badge
    if (b.state === 'stagger') parts.push('STAGGERED');
    if (b.state === 'stunned') parts.push('STUNNED ' + Math.max(0, b.stateDur - b.stateT).toFixed(1) + 's');
    if (b.posture >= 60 && b.state !== 'stagger' && b.state !== 'stunned' && b.state !== 'dead' && b.state !== 'phase_shift') parts.push('POSTURE BREAK NEAR');
    this.hud.setBoss({ visible: this.started, hp: b.hp, maxHp: b.maxHp, posture: b.posture, status: parts.join(' · ') });
    this.hud.setOaths(this.arena.pillars);

    let prompt = null;
    if (this.choiceActive) {
      prompt = this.touchMode ? 'PARRY — KNEEL · TAKE THE OATH   ·   LIGHT — SUNDER THE LAST OATH' : 'F — KNEEL · TAKE THE OATH   ·   J — SUNDER THE LAST OATH';
    } else if (this.started && !this.over && !this.overview && !this.tutorial.active) {
      const t = this.touchMode;   // v3.1 mobile polish: touch prompts name the buttons, never keyboard keys
      if (p.state === 'leap') prompt = (t ? 'LIGHT — ' : 'J — ') + 'PLUNGE';
      else if (p.state === 'vault') prompt = (t ? 'LIGHT — ' : 'J — ') + 'AIRBORNE CLEAVE';
      else if (p.state === 'roll') prompt = p.stateT >= 0.1 ? (t ? 'LIGHT — ROLL SLASH' : 'J — ROLL SLASH') : null;
      else if (p.state === 'attack') prompt = t ? (p.attackIndex < 3 ? 'LIGHT — COMBO · HEAVY — THRUST' : 'HEAVY — SUNDER') : (p.attackIndex < 3 ? 'J — COMBO · K — THRUST' : 'K — SUNDER');
      else if (p.state === 'idle' || p.state === 'run') {
        const ctx = this.getContextAction();
        if (this._canRiposteNow()) prompt = t ? 'LIGHT — RIPOSTE' : 'J — RIPOSTE';
        else if (ctx.type === 'leap') prompt = (t ? 'ROLL button — ' : 'SPACE — ') + 'PILLAR LEAP';
        else if (ctx.type === 'vault') prompt = (t ? 'ROLL button — ' : 'SPACE — ') + 'VAULT';
        else if (b.state === 'stagger') prompt = t ? 'LIGHT — RIPOSTE' : 'J — RIPOSTE';
        else if (p.hp < p.maxHp * 0.35 && p.estus > 0) prompt = (t ? 'ESTUS ×' + p.estus : 'R — ESTUS ×' + p.estus);
        else if (p.hp < p.maxHp * 0.6 && p.ember >= MEND_COST && p.estus <= 0) prompt = (t ? 'MEND — EMBER ' + MEND_COST : 'G — MEND · EMBER ' + MEND_COST);
      }
    }
    this.hud.prompt(prompt);
  }

  /** Project a broken pillar's base to screen space and flash its one-line inscription for 2.6 s. */
  _showInscription(pillar, text) {
    const v = this._v1.set(pillar.x, 1.35, pillar.z);
    v.project(this.camera);
    const w = window.innerWidth, h = window.innerHeight;
    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    const x = clamp(sx, 110, w - 110), y = clamp(sy, 120, h - 90);
    if (this.hud.inscription) this.hud.inscription(text, x, y, 2.6);
  }

  // ================================================================ v3 capture / test hooks
  triggerPhaseShift() {
    this._ensureStarted();
    if (this.over) this.reset();
    const b = this.boss;
    this.introActive = false; document.body.classList.remove('intro');
    b.hp = 520; b.phase = 1; b.state = 'idle'; b.stateT = 0; b.stateDur = 0; b.cooldown = 99;
    this.damageBoss(30, 0, 'test');
    return { bossPhase: b.phase, bossState: b.state, stateDur: b.stateDur };
  }
  triggerOathBroken(i = 0) {
    this._ensureStarted();
    if (this.over) this.reset();
    this.introActive = false; document.body.classList.remove('intro');
    const pl = this.arena.pillars[((i | 0) % 6 + 6) % 6];
    if (pl.intact) this.arena.shatterPillar(pl, { x: 0, z: 1 });
    this._drainArenaEvents();
    return { index: pl.index, oath: pl.oath, intact: pl.intact };
  }

  step(dt) {
    dt = clamp(Number(dt) || 0, 0, 0.5);
    let remaining = dt;
    let guard = 0;
    while (remaining > 1e-6 && guard++ < 120) {
      const h = Math.min(remaining, 1 / 60);
      this.update(h);
      remaining -= h;
    }
    this.render();
    return this.getState();
  }

  // ================================================================ state
  getState() {
    const p = this.player, b = this.boss, c = this.counters, arena = this.arena;
    return {
      ready: true, started: this.started, paused: this.paused, time: +this.time.toFixed(3), frames: this.frames,
      playerHp: Math.round(p.hp * 10) / 10, playerMaxHp: p.maxHp, stamina: Math.round(p.stamina * 10) / 10, staminaMax: p.maxStamina,
      estus: p.estus, playerState: p.state, playerPos: [+p.pos.x.toFixed(2), +p.y.toFixed(2), +p.pos.z.toFixed(2)],
      airborne: p.y > 0.05 || p.state === 'leap' || p.state === 'plunge', lockOn: this.lockOn,
      bossHp: Math.round(b.hp * 10) / 10, bossMaxHp: b.maxHp, bossPosture: Math.round(b.posture * 10) / 10, bossPhase: b.phase,
      bossState: b.state, bossStunned: b.state === 'stunned', bossBurning: b.burning,
      bossPos: [+b.pos.x.toFixed(2), 0, +b.pos.z.toFixed(2)],
      intactPillars: arena.intactPillarCount(), brokenPillars: arena.brokenPillarCount(),
      cratesIntact: arena.intactCrateCount(), braziersUpright: arena.uprightBrazierCount(),
      debrisCount: arena.debrisCount(), activeFires: arena.activeFireCount(),
      lastAction: this.lastAction, fps: this.fps, hitstop: +this.hitstop.toFixed(3),
      parryCount: c.parryCount, leapCount: c.leapCount, plungeCount: c.plungeCount, vaultCount: c.vaultCount,
      rollCount: c.rollCount, lightCount: c.lightCount, heavyCount: c.heavyCount, hitCount: c.hitCount, dodgeCount: c.dodgeCount,
      pillarShatterCount: c.pillarShatterCount, crateBreakCount: c.crateBreakCount, brazierToppleCount: c.brazierToppleCount,
      blockedCount: c.blockedCount, bossStaggerCount: c.bossStaggerCount, phase2Count: c.phase2Count,
      // ---- v2 combo / ember / skills state
      ember: Math.round(p.ember * 10) / 10, emberMax: EMBER_MAX,
      mendCost: MEND_COST, mendHeal: MEND_HEAL, mendCount: c.mendCount, mendHealed: +(p.mendHealed || 0), mendReady: p.ember >= MEND_COST && p.hp < p.maxHp && (p.state === 'idle' || p.state === 'run'),
      skillECd: +p.cdE.toFixed(2), skillQCd: +p.cdQ.toFixed(2),
      attackKind: p.attackKind, attackIndex: p.attackIndex, attackT: +p.stateT.toFixed(3), attackHitDone: p.attackHitDone,
      playerInvuln: p.iframe, rollSlashWindow: +p.rollSlashWindow.toFixed(2),
      chainFrom: p.chainFrom, chainActive: !!(p.chainFrom && p.chainT > 0), chainT: +p.chainT.toFixed(2), attackMult: p.attackMult || 1,
      comboHits: this.comboCount, comboLabel: this.comboLabel, comboT: +Math.max(0, this.comboT).toFixed(2), chainFlash: +this.chainFlashT.toFixed(2),
      thrustCount: c.thrustCount, sunderCount: c.sunderCount, rollSlashCount: c.rollSlashCount, riposteCount: c.riposteCount,
      cinderCount: c.cinderCount, lanceCount: c.lanceCount, chainCount: c.chainCount, vaultCleaveCount: c.vaultCleaveCount,
      lanceGhosts: c.lanceGhostCount,
      ribbonsActive: this.effects.ribbonActiveCount(), trailSamples: this.effects.trailSampleCount(),
      capeNodes: this.playerRig.cape.count, capeTip: [this.playerRig.cape.pos[(this.playerRig.cape.count - 1) * 3], this.playerRig.cape.pos[(this.playerRig.cape.count - 1) * 3 + 1], this.playerRig.cape.pos[(this.playerRig.cape.count - 1) * 3 + 2]].map((v) => +v.toFixed(2)),
      camZoom: +this.camZoom.toFixed(2), camPunch: +this.camPunch.toFixed(2), slowmo: +this.slowmoT.toFixed(2),
      arenaPhase: arena.phase, dashDist: +(p.dashDist || 0).toFixed(2),
      victory: this.victory, defeat: this.defeat, endShown: !!this.endShown, overview: this.overview, camYaw: +this.camYaw.toFixed(3),
      // ---- v2.1 camera occlusion
      cameraOcclusionEnabled: !!this.cameraOcclusionEnabled,
      occludedPillars: this.occludedPillars.slice(), playerOccluded: !!this.playerOccluded,
      occludedWalls: this.occludedWalls, occlusionByBoss: !!this.occlusionByBoss,
      playerSilhouetteVisible: !!this.playerSilhouetteVisible, silhouetteK: +this.occlusionSilK.toFixed(2),
      silhouetteMeshes: this.silhouette ? this.silhouette.total : 0,
      pillarFade: arena.pillars.map((q) => +q.fadeOp.toFixed(3)),
      camPos: [this.camera.position.x, this.camera.position.y, this.camera.position.z].map((v) => +v.toFixed(2)),
      audioReady: this.audio.ready,
      // ---- v3
      quality: this.quality, vow: this.vow, slowmoScale: this.slowmoScale, letterbox: +this.letterboxT.toFixed(2),
      playerParryWindow: +this.playerParryWindow.toFixed(2), parrySpam: !!this.player.parrySpam,
      // ---- v4.4 addiction pass (#4 perfect timing · #13 near-miss · #14 instant retry · #8 shared EMBER)
      parryActiveStart: PARRY_ACTIVE_START, parryPerfectWindow: PERFECT_PARRY, parryPerfectEnd: +(PARRY_ACTIVE_START + PERFECT_PARRY).toFixed(2),
      parryPerfectCount: c.parryPerfectCount, parryNormalCount: c.parryNormalCount, lastParryPerfect: !!this.lastParryPerfect,
      perfectCounterT: +(p.perfectCounterT || 0).toFixed(2), perfectRiposteCount: c.perfectRiposteCount, perfectCounterHits: c.perfectCounterHits,
      perfectSfxCount: this.audio.perfectParryCount || 0, lastPerfectSfx: this.audio.lastPerfectParry || null,
      parryPostureGain: this._parryPostureGain(), perfectPostureMult: PERFECT_POSTURE_MULT, perfectEmberMult: PERFECT_EMBER_MULT, perfectRiposteMult: PERFECT_RIPOSTE_MULT,
      floatWord: this.hud && this.hud.el.floatWord ? this.hud.el.floatWord.textContent : '', floatWordShown: !!(this.hud && this.hud.el.floatWord && this.hud.el.floatWord.classList.contains('show')),
      perfectFlashK: this.hud ? +this.hud.pflash.toFixed(3) : 0, retryHintVisible: !!(this.hud && this.hud.el.retryHint && !this.hud.el.retryHint.hidden),
      bannerMain: this.hud && this.hud.el.bannerMain ? this.hud.el.bannerMain.textContent : '',
      endBtnText: this.hud && this.hud.el.endBtn ? this.hud.el.endBtn.textContent : '',
      nearMiss: this.lastNearMiss ? { ...this.lastNearMiss } : null, bestBossPct: +(this.profile.bestBossPct || 0).toFixed(1),
      lastRetryMs: +(this.lastRetryMs || 0), retryCount: this.retryCount || 0,
      musicState: this.audio.state || '', audioBuses: !!(this.audio.nodes && this.audio.nodes.sfx),
      doubleStage: this.doubleStage || 0, lastBossAttack: b.lastAttack || '',
      floorY: +this._floorY(p.pos.x, p.pos.z).toFixed(2), basinActive: !!(this.arena.basinActive), chimneys: this.arena.chimneyCount ? this.arena.chimneyCount() : 0,
      introT: +(this.introT || 0).toFixed(2), introActive: !!this.introActive,
      oaths: this.arena.pillars ? this.arena.pillars.map((q) => ({ oath: q.oath || '', intact: q.intact })) : [],
      oathBuffs: this._oathBuffs ? this._oathBuffs() : null,
      lastStandUsed: !!this.lastStandUsed, barkId: this.lastBark || '', subtitle: this.hud && this.hud.el.subtitle ? this.hud.el.subtitle.textContent : '',
      inscription: this.hud && this.hud.el.inscription ? this.hud.el.inscription.textContent : '',
      killcam: this.killcam ? { active: !!this.killcam.active, t: +(this.killcam.t || 0).toFixed(2), dur: this.killcam.dur || 0, kind: this.killcam.kind || '', samples: this.killcam.samples ? this.killcam.samples.length : 0, skipped: !!this.killcam.skipped } : null,
      ringBufferLen: this.recorder ? this.recorder.samples.length : 0,
      endings: this.profile ? this.profile.endings : 0, endingChoice: this.endingChoice || '', endingShown: this.endingShown || '',
      epilogueT: +(this.epilogueT || 0).toFixed(2), epilogueActive: !!this.epilogueActive, choiceActive: !!this.choiceActive, choiceT: +(this.choiceT || 0).toFixed(2),
      rubbleCount: this.arena.rubble ? this.arena.rubble.length : 0, lowObstacles: this.arena.lowObstacles ? this.arena.lowObstacles().length : 0,
      gamepads: this.gamepadConnected || 0,
      // ---- v3.1 motion / tutorial
      gait: +p.gait.toFixed(3), bank: +p.bank.toFixed(3), turnRate: +p.turnRate.toFixed(3), speed: +Math.hypot(p.velX, p.velZ).toFixed(3),
      settleT: +(p.settleT || 0).toFixed(2), parryAttempts: c.parryAttempts,
      tutorialActive: !!this.tutorial.active, tutorialStep: this.tutorial.step, tutorialFinished: !!this.tutorial.finished,
      tutorialParryDone: !!this.tutorial.parryDone, tutorialSeen: !!this.profile.seenTutorial, tutorialReason: this.tutorial.reason || '',
      // ---- v4.0 GLB / dodge / feel telemetry
      modelsReady: !!this.modelsReady,
      dodgeKind: p.dodgeKind || 'roll', quickstepCount: c.quickstepCount, perfectDodgeCount: c.perfectDodgeCount,
      counterStepCount: c.counterStepCount, driftAssistCount: c.driftAssistCount, cancelRollCount: c.cancelRollCount,
      oneshotSavedCount: c.oneshotSavedCount, oneshotUsed: !!p.oneshotUsed, afterimageCount: c.afterimageCount,
      afterimagesActive: this.afterimage ? this.afterimage.activeCount() : 0, afterimagesSpawned: this.afterimageSpawned,
      counterWindow: +(p.counterWindow || 0).toFixed(2), perfectDodgeT: +(p.perfectDodgeT || 0).toFixed(2),
      bufferT: +(p.bufferT || 0).toFixed(3), buffer: p.buffer ? p.buffer.type : null, driftAssist: !!p.driftAssist,
      dodgeFovKick: +this.dodgeFovKick.toFixed(2), camFov: +this.camFov.toFixed(2),
      dirShake: this.effects.lastDirShake ? { x: +this.effects.lastDirShake.x.toFixed(2), z: +this.effects.lastDirShake.z.toFixed(2), amount: this.effects.lastDirShake.amount, dur: this.effects.lastDirShake.dur } : null,
      shakeDirNow: [+this.effects.shakeDirX.toFixed(3), +this.effects.shakeDirZ.toFixed(3)],
      lastDuck: this.audio.lastDuck || null, duckCount: this.audio.duckCount || 0,
      playerFlashT: +(p.flashT || 0).toFixed(2), bossFlashK: +b.hitFlash.toFixed(2),
      // ---- v4.1 affordance telemetry
      parryGlintActive: !!this.parryGlint.active, parryGlintKind: this.parryGlint.kind || '',
      parryGlintT: +this.parryGlint.t.toFixed(3), parryGlintLead: this.parryGlint.lead || 0,
      parryGlintCount: this.parryGlintCount || 0, parryGlintPos: [this.parryGlint.x, this.parryGlint.y, this.parryGlint.z],
      glintsActive: this.effects.glintActiveCount ? this.effects.glintActiveCount() : 0,
      bossGlintFired: !!b.glintFired,
      playerModelTri: this.playerRig.modelMesh ? Math.round((this.playerRig.modelMesh.geometry.index ? this.playerRig.modelMesh.geometry.index.count : this.playerRig.modelMesh.geometry.attributes.position.count) / 3) : 0,
      bossModelAttached: !!this.bossRig.attached, playerModelAttached: !!this.playerRig.attached,
      // ---- v4.2 graphical / hit-feel telemetry (full readout in getV42 / __SOULS_DEBUG__.v42())
      motionBlurK: +this.motionBlur.k.toFixed(3), motionBlurTag: this.motionBlur.tag,
      bossSquashY: +this.bossRig.squash.y.toFixed(4), playerSquashY: +this.playerRig.squash.y.toFixed(4),
      bossReelShape: +this.bossReelShape.toFixed(3), bossKneelK: +this.bossKneelK.toFixed(3),
      bossBodyX: +this.bossRig.body.rotation.x.toFixed(3), bossBodyY: +this.bossRig.body.position.y.toFixed(3),
    };
  }

  // ================================================================ v4.2 graphical / hit-feel readout
  /** Squash & stretch, boss hit reaction, motion blur, warm sheen, cloth colliders, floor clamp, sword anchor. */
  getV42() {
    const pr = this.playerRig, br = this.bossRig, b = this.boss, mb = this.motionBlur, cape = pr.cape;
    const sqInfo = (rg) => ({
      k: +rg.squash.k.toFixed(4), t: +rg.squash.t.toFixed(3), dur: rg.squash.dur,
      y: +rg.squash.y.toFixed(4), xz: +rg.squash.xz.toFixed(4),
      kneelComp: +(rg.squash.kneelComp || 0).toFixed(4), totalY: +(rg.squash.totalY ?? rg.squash.y).toFixed(4),
      scaleY: +rg.holder.scale.y.toFixed(4), scaleXZ: +rg.holder.scale.x.toFixed(4), baseScale: rg.baseScale,
      count: rg.squash.count, peak: +rg.squash.peak.toFixed(4), lastAmt: +rg.squash.lastAmt.toFixed(4),
    });
    const anchorCheck = (rig) => {
      if (!rig || !rig.model || !rig.swordLine || !rig.sword) return null;
      const md = rig.swordLine;
      const want = new THREE.Vector3(md.modelHilt[0], md.modelHilt[1] + md.footY, md.modelHilt[2]);
      const holderErr = rig.sword.position.distanceTo(want) * rig.scale;
      const wa = rig.sword.getWorldPosition(new THREE.Vector3());
      const wb = rig.model.localToWorld(new THREE.Vector3(md.modelHilt[0], md.modelHilt[1], md.modelHilt[2]));
      return { holderLocalErrM: +holderErr.toFixed(4), worldErrM: +wa.distanceTo(wb).toFixed(4), anchorWorld: [wa.x, wa.y, wa.z].map((v) => +v.toFixed(3)), bladeWorld: [wb.x, wb.y, wb.z].map((v) => +v.toFixed(3)), footY: md.footY };
    };
    const capeTipIdx = (cape.count - 1) * 3;
    return {
      squash: {
        boss: sqInfo(br), player: sqInfo(pr),
        volumeErrBoss: +(br.squash.xz * br.squash.xz * br.squash.y - 1).toFixed(4),
        volumeErrPlayer: +(pr.squash.xz * pr.squash.xz * pr.squash.y - 1).toFixed(4),
        maxAmpBoss: V42_SQUASH.bossMax, maxAmpPlayer: V42_SQUASH.playerMax, total: this.v42.squashCount,
      },
      reaction: {
        state: b.state, stateT: +b.stateT.toFixed(3), reel: +b.reel.toFixed(3), reelT: +b.reelT.toFixed(3), reelDur: b.reelDur,
        reelShape: +this.bossReelShape.toFixed(4), kneelK: +this.bossKneelK.toFixed(3), kneelT: +b.kneelT.toFixed(3), kneelDur: b.kneelDur, kneelAmp: b.kneelAmp,
        bodyX: +br.body.rotation.x.toFixed(3), bodyY: +br.body.position.y.toFixed(3), bodyZ: +br.body.rotation.z.toFixed(3),
        modelPivotX: +br.modelPivot.rotation.x.toFixed(3), modelPivotZ: +br.modelPivot.rotation.z.toFixed(3),
        headX: +br.head.rotation.x.toFixed(3), spineX: +br.spine.rotation.x.toFixed(3), spineZ: +br.spine.rotation.z.toFixed(3),
        sink: +(2.15 - br.body.position.y).toFixed(3), kneelRaised: +br.floorClampRaised.toFixed(3), kneelPenRaw: +br.floorPenRaw.toFixed(3),
        hipY: +br.body.position.y.toFixed(3), reelCount: b.reelCount || 0, kneelCount: b.kneelCount || 0, totalReel: this.v42.reelCount, totalKneel: this.v42.kneelCount,
      },
      blur: { k: +mb.k.toFixed(3), target: +mb.target.toFixed(3), tag: mb.tag, peak: +mb.peak.toFixed(3), count: mb.count, activeFrames: mb.activeFrames, hold: +mb.hold.toFixed(3) },
      sheen: {
        player: { compiled: pr.sheenList.length > 0, shaderMats: pr.sheenList.length, materials: pr.materials.length, k: +pr.sheen.k.toFixed(3), power: pr.sheen.power, light: pr.sheen.light },
        boss: { compiled: br.sheenList.length > 0, shaderMats: br.sheenList.length, materials: br.materials.length, k: +br.sheen.k.toFixed(3), power: br.sheen.power, light: br.sheen.light },
      },
      cloth: {
        cape: {
          nodes: cape.count, collide: cape.collide, visible: cape.mesh.visible,
          stats: cape.stats, totals: cape.totals,
          tip: [+cape.pos[capeTipIdx].toFixed(2), +cape.pos[capeTipIdx + 1].toFixed(2), +cape.pos[capeTipIdx + 2].toFixed(2)],
        },
        floorClamp: {
          playerRaised: +pr.floorClampRaised.toFixed(3), playerCount: pr.floorClampCount, playerPenRaw: +pr.floorPenRaw.toFixed(3), playerMinY: +pr.floorMinY.toFixed(3),
          bossRaised: +br.floorClampRaised.toFixed(3), bossCount: br.floorClampCount, bossPenRaw: +br.floorPenRaw.toFixed(3), bossMinY: +br.floorMinY.toFixed(3),
          playerSamples: pr.floorSamples ? pr.floorSamples.length / 3 : 0, bossSamples: br.floorSamples ? br.floorSamples.length / 3 : 0,
        },
      },
      swordAnchor: { player: anchorCheck(pr), boss: anchorCheck(br) },
      reflection: this.arena && this.arena.reflection ? this.arena.reflection.info() : null,
      chimneyAura: this.arena && this.arena.chimneyAuraInfo ? this.arena.chimneyAuraInfo() : null,
    };
  }

  // ================================================================ v4.1 affordance readout
  /** Pillar seam/ring stages, brazier highlight + spill, and the parry glint — all in one snapshot. */
  getAffordance() {
    const a = this.arena.affordanceSnapshot ? this.arena.affordanceSnapshot() : { pillars: [], braziers: [] };
    return {
      ...a,
      glint: {
        active: !!this.parryGlint.active, t: +this.parryGlint.t.toFixed(3), dur: this.parryGlint.dur, kind: this.parryGlint.kind || '',
        lead: this.parryGlint.lead || 0, count: this.parryGlintCount || 0, sprites: this.effects.glintActiveCount ? this.effects.glintActiveCount() : 0,
        pos: [this.parryGlint.x, this.parryGlint.y, this.parryGlint.z], chest: this.parryGlint.chest || [0, 0, 0],
        last: this.effects.lastGlint || null,
      },
      parryWindow: { start: PARRY_ACTIVE_START, end: this.playerParryWindow, perfect: PERFECT_PARRY, perfectEnd: +(PARRY_ACTIVE_START + PERFECT_PARRY).toFixed(2), buffered: INPUT_BUFFER },
    };
  }

  // ================================================================ debug / shorts capture hooks
  setOverview(on) {
    this.overview = !!on;
    if (on) { this._hideWarnings(); }
    else { this._camInit = false; }
    return this.overview;
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; this.uiPaused = false; this.hud.setPaused(false); }

  /** Debug helper: set the EMBER gauge directly (0–100). */
  setEmber(v) { this.player.ember = clamp(Number(v) || 0, 0, EMBER_MAX); return this.player.ember; }

  /** v2.1 debug helper: toggle the camera occlusion system (pillar/wall fade + x-ray silhouette). */
  setCameraOcclusion(on) {
    this.cameraOcclusionEnabled = !!on;
    if (!this.cameraOcclusionEnabled) this._clearCameraOcclusion(1 / 60);
    return this.cameraOcclusionEnabled;
  }

  /**
   * v2.1 debug helper: tuck the player behind an intact pillar along the camera→player line.
   * Lock-on is switched off and the camera yaw is pointed straight through the pillar, so the
   * occluder is deterministic without needing pointer-lock mouse movement. If the radial spot
   * for the requested pillar is crowded (crate / brazier / other pillar), the next clear
   * pillar + stand-off distance along the same line is picked instead.
   */
  triggerCameraOcclusion(idx = 0) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const order = [];
    for (let k = 0; k < arena.pillars.length; k++) order.push(arena.pillars[((idx || 0) + k) % arena.pillars.length]);
    const blocked = (x, z, pad = 0.2) => {
      for (const c of arena.crates) if (c.alive && Math.hypot(c.x - x, c.z - z) < c.colliderR + PLAYER_R + pad) return true;
      for (const bz of arena.braziers) if (bz.state === 'upright' && Math.hypot(bz.x0 - x, bz.z0 - z) < 0.55 + PLAYER_R + pad) return true;
      return false;
    };
    let pillar = null, stand = 2.4;
    for (const q of order) {
      if (!q.intact || q.hp <= 0) continue;
      const ql = Math.hypot(q.x, q.z) || 1;
      for (const d of [2.4, 2.8, 3.2, 3.6, 4.0]) {
        const x = q.x - (q.x / ql) * d, z = q.z - (q.z / ql) * d;
        if (Math.hypot(x, z) > 16.2) continue;
        if (!blocked(x, z)) { pillar = q; stand = d; break; }
      }
      if (pillar) break;
    }
    if (!pillar) pillar = order.find((q) => q.intact && q.hp > 0);
    if (!pillar) return { ok: false, reason: 'no intact pillar' };
    this._resetActorTransient();
    const len = Math.hypot(pillar.x, pillar.z) || 1;
    const ux = pillar.x / len, uz = pillar.z / len;     // outward radial unit (pillar → arena wall)
    p.pos.set(pillar.x - ux * stand, 0, pillar.z - uz * stand);
    p.yaw = Math.atan2(ux, uz);                          // facing the camera side
    p.stamina = Math.max(p.stamina, 50);
    // Warden waits off to the side (never on the camera→player sight line) so the column and the
    // x-ray echo are framed cleanly
    const perpX = uz, perpZ = -ux;
    b.pos.set(p.pos.x + perpX * 5.0 - ux * 2.0, 0, p.pos.z + perpZ * 5.0 - uz * 2.0);
    b.yaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    b.cooldown = 99;
    this.lockOn = false;
    this.overview = false;
    this.camYaw = Math.atan2(ux, uz);                    // camera orbits out past the pillar, looking in at the player
    this.camPitch = 0.19;
    this._camInit = false;
    this.lastAction = 'camera_occlusion_pose';
    this.updateCamera(1 / 60);
    return { ok: true, pillarIndex: pillar.index, stand, pillarPos: [+pillar.x.toFixed(2), +pillar.z.toFixed(2)], playerPos: [+p.pos.x.toFixed(2), +p.pos.z.toFixed(2)] };
  }

  triggerBossChargeIntoPillar(idx) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const pillar = (idx != null && arena.pillars[idx] && arena.pillars[idx].intact)
      ? arena.pillars[idx] : arena.pillars.find((q) => q.intact);
    if (!pillar) return { ok: false, reason: 'no intact pillar' };
    this._resetActorTransient();
    const len = Math.hypot(pillar.x, pillar.z) || 1;
    const dir = { x: -pillar.x / len, z: -pillar.z / len };
    // warden lines up on the outer side of the pillar, 6.2 out (inside the arena wall)
    b.pos.set(pillar.x - dir.x * 6.2, 0, pillar.z - dir.z * 6.2);
    b.yaw = Math.atan2(dir.x, dir.z);
    b.atkDir.set(dir.x, 0, dir.z);
    b.chargeLocked = true;
    b.cooldown = 99;
    this.setBossState('charge_tele', 0.55);
    // player tucked just behind the pillar (the pillar shields them), offset clear of the brazier
    const px = -dir.z, pz = dir.x;
    p.pos.set(pillar.x + dir.x * 2.7 - px * 1.5, 0, pillar.z + dir.z * 2.7 - pz * 1.5);
    p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    p.stamina = Math.max(p.stamina, 50);
    this.lockOn = true; this.overview = false;
    this.camYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    this._camInit = false;
    this.lastAction = 'charge_telegraph';
    return { ok: true, pillarIndex: pillar.index, pillarPos: [pillar.x, pillar.z], bossPos: [b.pos.x, b.pos.z], playerPos: [p.pos.x, p.pos.z] };
  }

  triggerBrazierTopple(idx) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const bz = (idx != null && arena.braziers[idx]) ? arena.braziers[idx] : arena.braziers.find((q) => q.state === 'upright');
    if (!bz || bz.state !== 'upright') return { ok: false, reason: 'no upright brazier' };
    this._resetActorTransient();
    const len = Math.hypot(bz.x, bz.z) || 1;
    const dir = { x: -bz.x / len, z: -bz.z / len };     // falls toward the arena centre
    const fx = bz.x + dir.x * 1.55, fz = bz.z + dir.z * 1.55;
    // warden stands with its feet in the fire circle
    b.pos.set(fx + dir.x * 0.9, 0, fz + dir.z * 0.9);
    b.yaw = Math.atan2(-dir.x, -dir.z);
    b.cooldown = 99; b.state = 'idle'; b.stateT = 0; b.stateDur = 0;
    // player beside the brazier, on the dry side and clear of the camera→boss line
    p.pos.set(bz.x - dir.x * 0.9 - dir.z * 2.6, 0, bz.z - dir.z * 0.9 + dir.x * 2.6);
    p.yaw = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    p.stamina = Math.max(p.stamina, 50);
    this.lockOn = true; this.overview = false;
    this.camYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    this._camInit = false;
    arena.toppleBrazier(bz, dir);
    this.lastAction = 'brazier_toppled';
    return { ok: true, brazierIndex: bz.index, fireCenter: [fx, fz], bossPos: [b.pos.x, b.pos.z], playerPos: [p.pos.x, p.pos.z] };
  }

  triggerPillarLeap(idx) {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const pillar = (idx != null && arena.pillars[idx] && arena.pillars[idx].intact)
      ? arena.pillars[idx] : arena.pillars.find((q) => q.intact);
    if (!pillar) return { ok: false, reason: 'no intact pillar' };
    this._resetActorTransient();
    const len = Math.hypot(pillar.x, pillar.z) || 1;
    const inward = { x: -pillar.x / len, z: -pillar.z / len };
    const perp = { x: inward.z, z: -inward.x };
    // player stands beside the pillar (1.1 in, 1.7 sideways → 2.02 from the centre, inside leap range)
    p.pos.set(pillar.x + inward.x * 1.1 + perp.x * 1.7, 0, pillar.z + inward.z * 1.1 + perp.z * 1.7);
    p.stamina = p.maxStamina;
    // warden waits off-axis under the landing arc, so the pillar never sits between camera and fight
    b.pos.set(pillar.x + inward.x * 5.5 + perp.x * 1.5, 0, pillar.z + inward.z * 5.5 + perp.z * 1.5);
    b.yaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    b.cooldown = 99; b.state = 'idle'; b.stateT = 0; b.stateDur = 0;
    p.yaw = Math.atan2(-inward.x, -inward.z);
    this.lockOn = true; this.overview = false;
    this.camYaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    this._camInit = false;
    const ok = this.startLeap(pillar);
    return { ok, pillarIndex: pillar.index, pillarPos: [pillar.x, pillar.z], bossPos: [b.pos.x, b.pos.z] };
  }

  plunge() { return this.doPlunge(); }

  triggerParry() {
    this._ensureStarted();
    if (this.over) this.reset();
    const p = this.player, b = this.boss;
    // do NOT clear posture here: two chained parries must break the warden
    this.hitstop = 0;
    p.pos.set(0, 0, 6.6); p.yaw = Math.PI;
    p.state = 'idle'; p.stateT = 0; p.y = 0; p.vy = 0; p.velX = 0; p.velZ = 0; p.buffer = null; p.bufferT = 0;
    p.stamina = p.maxStamina; p.iframe = false; p.parryActive = false;
    b.pos.set(0, 0, 3.5); b.yaw = 0;
    b.wave = null; b.cooldown = 99;
    this.setBossState('sweep_tele', 0.72);
    this.autoParryT = 3.0;
    this.lockOn = true; this.overview = false;
    this.camYaw = 0;
    this._camInit = false;
    this.lastAction = 'parry_armed';
    return { ok: true, postureBefore: b.posture };
  }

  triggerVault() {
    this._ensureStarted();
    if (this.over) this.reset();
    const arena = this.arena, p = this.player, b = this.boss;
    const list = arena.lowObstacles();
    const obs = list.find((o) => o.kind === 'stub') || list[0];
    if (!obs) return { ok: false, reason: 'no low obstacle' };
    this._resetActorTransient();
    const len = Math.hypot(obs.x, obs.z) || 1;
    const inward = { x: -obs.x / len, z: -obs.z / len };
    p.pos.set(obs.x + inward.x * (obs.r + 0.75), 0, obs.z + inward.z * (obs.r + 0.75));
    p.stamina = Math.max(p.stamina, 40);
    p.yaw = Math.atan2(inward.x, inward.z);
    b.pos.set(obs.x - inward.x * 7.0, 0, obs.z - inward.z * 7.0);
    b.yaw = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
    b.cooldown = 99; b.state = 'idle'; b.stateT = 0; b.stateDur = 0;
    this.lockOn = false;
    this.camYaw = Math.atan2(inward.x, inward.z);
    this._camInit = false;
    const ok = this.startVault(obs);
    return { ok, kind: obs.kind, at: [obs.x, obs.z], h: obs.h };
  }
}
