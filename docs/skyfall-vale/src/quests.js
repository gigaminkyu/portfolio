// Skyfall Vale — NPCs, dialogue, sky lanterns, the wind rings and the quest state machine
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle, TAU } from './util.js';
import { terrainHeight, PLATEAU_Y } from './terrain.js';
import { SPOTS } from './world.js';
import { makeSoftDisc, makeSpark } from './textures.js';

function buildNpc(cfg) {
  const g = new THREE.Group();
  const S = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const robe = new THREE.MeshStandardMaterial({ color: cfg.robe, roughness: 0.95 });
  const shawl = new THREE.MeshStandardMaterial({ color: cfg.shawl, roughness: 0.95 });
  const skin = S(0xd6a784, 0.8);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.2, 0.46, 1.42, 10), robe, 0, 0.71, 0);
  add(new THREE.CylinderGeometry(0.26, 0.3, 0.34, 10), shawl, 0, 1.3, 0);
  add(new THREE.SphereGeometry(0.17, 12, 10), skin, 0, 1.66, 0);
  if (cfg.hood) add(new THREE.SphereGeometry(0.2, 12, 10, 0, TAU, 0, Math.PI * 0.62), robe, 0, 1.675, 0.02);
  if (cfg.hat === 'cone') add(new THREE.ConeGeometry(0.3, 0.5, 10), new THREE.MeshStandardMaterial({ color: cfg.hatColor || 0x3b5a6e, roughness: 0.9 }), 0, 1.98, 0);
  if (cfg.hat === 'circlet') add(new THREE.TorusGeometry(0.17, 0.03, 6, 14), new THREE.MeshStandardMaterial({ color: 0xd8a84a, metalness: 0.6, roughness: 0.4 }), 0, 1.78, 0, Math.PI / 2, 0, 0);
  if (cfg.beard) add(new THREE.ConeGeometry(0.13, 0.34, 8), new THREE.MeshStandardMaterial({ color: cfg.beard, roughness: 1 }), 0, 1.48, -0.1, -0.25, 0, 0);
  // arms folded in sleeves
  add(new THREE.CylinderGeometry(0.075, 0.1, 0.62, 8), robe, -0.3, 1.15, -0.06, 0.5, 0, 0.55);
  add(new THREE.CylinderGeometry(0.075, 0.1, 0.62, 8), robe, 0.3, 1.15, -0.06, 0.5, 0, -0.55);
  if (cfg.staff) {
    add(new THREE.CylinderGeometry(0.035, 0.045, 1.95, 6), new THREE.MeshStandardMaterial({ color: 0x5a4026, roughness: 0.85 }), 0.46, 0.98, -0.1);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffd58a, emissive: 0xffa640, emissiveIntensity: 1.6 }));
    orb.position.set(0.46, 1.98, -0.1); g.add(orb);
  }
  if (cfg.spear) {
    add(new THREE.CylinderGeometry(0.03, 0.035, 2.3, 6), new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 0.85 }), 0.42, 1.15, 0.05);
    add(new THREE.ConeGeometry(0.07, 0.34, 6), new THREE.MeshStandardMaterial({ color: 0xb9bec8, metalness: 0.7, roughness: 0.35 }), 0.42, 2.45, 0.05);
  }
  if (cfg.wing) { // rolled glider wing on the back
    const w = add(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 8), new THREE.MeshStandardMaterial({ color: 0xd2b385, roughness: 0.9 }), -0.05, 1.35, 0.3, 0, 0, 0.5);
  }
  if (cfg.cape) add(new THREE.PlaneGeometry(0.62, 1.05), new THREE.MeshStandardMaterial({ color: cfg.cape, roughness: 0.95, side: THREE.DoubleSide }), 0, 0.92, 0.26, 0.08, 0, 0);
  return g;
}

const LANTERN_GLOW = makeSoftDisc('rgba(255,214,140,1)', 'rgba(255,150,60,0)', 128);

export class Quests {
  constructor(game) {
    this.game = game;
    this.scene = game.scene; this.effects = game.effects; this.audio = game.audio; this.player = game.player; this.hud = game.hud;
    this.stage = 'intro';
    this.lanternsLit = 0; this.ringsPassed = 0;
    this.dialogue = { active: false, npc: null, lines: [], idx: 0 };
    this.npcs = [];
    this.lanterns = []; this.rings = [];
    this.time = 0;
    this.ringShow = 0;
    this.toastQueue = [];
    this._buildNpcs();
    this._buildLanterns();
    this._buildRings();
  }

  _buildNpcs() {
    const defs = [
      { id: 'elder', name: 'Elder Maren', x: SPOTS.elder.x, z: SPOTS.elder.z, yaw: SPOTS.elder.yaw, cfg: { robe: 0x8a7a5e, shawl: 0x5d7458, hood: true, staff: true, beard: 0xd8d4c8 } },
      { id: 'tobin', name: 'Tobin', x: SPOTS.tobin.x, z: SPOTS.tobin.z, yaw: SPOTS.tobin.yaw, cfg: { robe: 0x4a5566, shawl: 0x7b2f28, hat: 'circlet', spear: true, cape: 0x7b2f28 } },
      { id: 'wynn', name: 'Wynn the Skywright', x: SPOTS.wynn.x, z: SPOTS.wynn.z, yaw: SPOTS.wynn.yaw, cfg: { robe: 0x2f5670, shawl: 0x9a7c4a, hat: 'cone', hatColor: 0x2c4f63, wing: true } },
    ];
    for (const d of defs) {
      const g = buildNpc(d.cfg);
      const y = terrainHeight(d.x, d.z);
      // forecourt / launch platform decks are slightly raised: use max with platform height
      let gy = y;
      if (d.id === 'wynn') gy = Math.max(y, PLATEAU_Y + 0.55);
      g.position.set(d.x, gy, d.z);
      g.rotation.y = d.yaw;
      this.scene.add(g);
      this.npcs.push({ ...d, group: g, y: gy, baseYaw: d.yaw });
    }
  }

  _buildLanterns() {
    const iron = new THREE.MeshStandardMaterial({ color: 0x3a3b42, roughness: 0.55, metalness: 0.55 });
    const stone = new THREE.MeshStandardMaterial({ color: 0xcfc9bb, roughness: 0.85 });
    SPOTS.lanterns.forEach((p, i) => {
      const y = terrainHeight(p.x, p.z);
      const g = new THREE.Group(); g.position.set(p.x, y, p.z);
      const add = (geo, mat, x, yy, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, yy, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
      add(new THREE.CylinderGeometry(1.0, 1.25, 0.5, 8), stone, 0, 0.25, 0);
      add(new THREE.CylinderGeometry(0.24, 0.34, 1.5, 8), iron, 0, 1.25, 0);
      add(new THREE.CylinderGeometry(0.62, 0.36, 0.42, 10), iron, 0, 2.2, 0);
      add(new THREE.TorusGeometry(0.5, 0.06, 6, 16), iron, 0, 2.48, 0, Math.PI / 2, 0, 0);
      // rune ring on the plinth (dim blue when unlit)
      const runeMat = new THREE.MeshBasicMaterial({ color: 0x5f86c8, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const rune = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, 32), runeMat);
      rune.rotation.x = -Math.PI / 2; rune.position.y = 0.52; g.add(rune);

      // flame: sphere + cone core, hidden until lit
      const flameMat = new THREE.MeshBasicMaterial({ color: 0xffcf7a, transparent: true, opacity: 0.95, fog: false });
      const flame = new THREE.Group(); flame.position.set(0, 2.75, 0);
      const fCore = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), flameMat); flame.add(fCore);
      const fTip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 10), new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.85, fog: false }));
      fTip.position.y = 0.42; flame.add(fTip);
      flame.visible = false; g.add(flame);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: LANTERN_GLOW, color: 0xffc070, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.set(7, 7, 1); glow.position.set(0, 2.85, 0); g.add(glow);
      const light = new THREE.PointLight(0xffa850, 0, 34, 2); light.position.set(0, 3.0, 0); g.add(light);

      this.scene.add(g);
      this.lanterns.push({ x: p.x, y, z: p.z, group: g, flame, glow, light, rune, runeMat, flameMat, lit: false, t: i * 1.7, i });
    });
  }

  _buildRings() {
    const dir = new THREE.Vector3();
    SPOTS.rings.forEach((p, i) => {
      const prev = i === 0 ? new THREE.Vector3(SPOTS.launch.x, 62, SPOTS.launch.z) : new THREE.Vector3(SPOTS.rings[i - 1].x, SPOTS.rings[i - 1].y, SPOTS.rings[i - 1].z);
      dir.set(p.x - prev.x, p.y - prev.y, p.z - prev.z).normalize();
      const g = new THREE.Group();
      g.position.set(p.x, p.y, p.z);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      const mat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa23c, emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.3 });
      const torus = new THREE.Mesh(new THREE.TorusGeometry(5.4, 0.2, 10, 56), mat);
      torus.castShadow = false; g.add(torus);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(5.05, 0.045, 6, 56), new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      g.add(inner);
      // drifting motes around the rim
      const pointGeo = new THREE.BufferGeometry();
      const pts = new Float32Array(24 * 3);
      for (let k = 0; k < 24; k++) { const a = (k / 24) * TAU; pts[k * 3] = Math.cos(a) * 5.4; pts[k * 3 + 1] = Math.sin(a) * 5.4; pts[k * 3 + 2] = Math.sin(a * 3) * 0.4; }
      pointGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const motes = new THREE.Points(pointGeo, new THREE.PointsMaterial({ color: 0xffe6b0, size: 0.42, map: makeSpark(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false }));
      g.add(motes);
      g.visible = false; g.scale.setScalar(0.01);
      this.scene.add(g);
      this.rings.push({ i, x: p.x, y: p.y, z: p.z, group: g, torus, mat, inner, motes, passed: false, passedT: 0, baseQuat: g.quaternion.clone() });
    });
  }

  // ── text ──
  getObjective() {
    switch (this.stage) {
      case 'intro': return { title: 'THE SILENT LANTERNS', text: 'Speak with Elder Maren in the village' };
      case 'lanterns': return { title: 'THE SILENT LANTERNS', text: `Kindle the sky lanterns of Skyhold  ${this.lanternsLit}/3` };
      case 'warden': return { title: 'THE ANCIENT WARDEN', text: 'Defeat the Ancient Warden before the gate' };
      case 'rings': return { title: 'RIDE THE WIND', text: `Glide from the cliff through the wind rings  ${this.ringsPassed}/3` };
      default: return { title: 'SKYFALL VALE', text: 'The vale is yours — wander freely' };
    }
  }

  _nearestNpc(maxD = 3.4) {
    let best = null, bd = maxD;
    for (const n of this.npcs) {
      const d = Math.hypot(n.x - this.player.pos.x, n.z - this.player.pos.z);
      if (d < bd && Math.abs(n.y - this.player.pos.y) < 2.5) { bd = d; best = n; }
    }
    return best;
  }
  _nearestLantern(maxD = 3.6) {
    if (this.stage !== 'lanterns') return null;
    let best = null, bd = maxD;
    for (const l of this.lanterns) {
      if (l.lit) continue;
      const d = Math.hypot(l.x - this.player.pos.x, l.z - this.player.pos.z);
      if (d < bd && Math.abs(l.y - this.player.pos.y) < 2.5) { bd = d; best = l; }
    }
    return best;
  }

  getPrompt() {
    if (this.dialogue.active) return '';
    if (this.game.state !== 'play') return '';
    const l = this._nearestLantern();
    if (l) return 'Kindle the sky lantern';
    const n = this._nearestNpc();
    if (n) return `Speak with ${n.name}`;
    return '';
  }

  _linesFor(npc) {
    if (npc.id === 'elder') {
      if (this.stage === 'intro') return [
        'The lanterns upon Skyhold have gone dark, and the wind has turned cold over the vale.',
        'Climb the Pilgrim Stair on the east flank and kindle all three sky lanterns on the forecourt.',
        'Light them and the Ancient Warden will wake before the gate. End it, and the sky is ours again.',
      ];
      if (this.stage === 'lanterns') return ['The stair climbs the east flank. Follow the cobbles up, child.', 'Three lanterns wait on the forecourt. Three.'];
      if (this.stage === 'warden') return ['The Warden is awake. Strike when the fire in its chest burns brightest.'];
      if (this.stage === 'rings') return ['The ring stones lean toward the cliff edge. Leap, and let the wind carry you home.'];
      return ['The lanterns burn again. The vale breathes easier tonight.'];
    }
    if (npc.id === 'tobin') {
      if (this.stage === 'intro') return ['Elder Maren is by the well. She has been asking after you.', 'Mind the stone sentinels past the bridge. They wake when you draw near.'];
      if (this.stage === 'rings') return ['A wing? The skywright left one on the cliff ledge. Fly true, Windrunner.'];
      return ['Stone and grudge, that Warden. Its core is the only soft spot it has.', 'Roll through the slam — stay light on your feet.'];
    }
    // wynn
    if (this.stage === 'rings') return [
      "She's a good wing. Took me nine winters to stitch.",
      'Run off the ledge, leap, then press G to open her — or hold Space in the air. W dives, S flares, A and D lean.',
      'Three wind rings trace the old way down to the vale. Thread them all and the sky is yours.',
    ];
    if (this.stage === 'done') return ['You flew the old path. The wind still remembers your name.'];
    return ['The wing on the ledge is ready whenever the wind is. Come back once the Warden sleeps.', 'A dive with W buys speed. A flare with S buys time.'];
  }

  interact() {
    if (this.game.state !== 'play') return false;
    // advance dialogue
    if (this.dialogue.active) {
      this.dialogue.idx++;
      this.audio.uiClick();
      if (this.dialogue.idx >= this.dialogue.lines.length) this._closeDialogue();
      else this.hud.setDialogue(this.dialogue.npc.name, this.dialogue.lines[this.dialogue.idx]);
      return true;
    }
    const lan = this._nearestLantern();
    if (lan) { this._lightLantern(lan); return true; }
    const npc = this._nearestNpc();
    if (npc) {
      this.dialogue = { active: true, npc, lines: this._linesFor(npc), idx: 0 };
      this.hud.setDialogue(npc.name, this.dialogue.lines[0]);
      this.audio.uiClick();
      this.game.onDialogue(true);
      return true;
    }
    return false;
  }

  _closeDialogue() {
    const npc = this.dialogue.npc;
    this.dialogue.active = false;
    this.hud.setDialogue(null);
    this.game.onDialogue(false);
    if (npc && npc.id === 'elder' && this.stage === 'intro') {
      this.stage = 'lanterns';
      this.game.toast('New quest — The Silent Lanterns', 3.2);
      this.audio.chime();
    }
  }

  _lightLantern(l) {
    l.lit = true; l.t = 0;
    l.flame.visible = true;
    l.runeMat.opacity = 0.0;
    this.lanternsLit++;
    this.audio.lanternLit(l.i);
    this.effects.burst(new THREE.Vector3(l.x, l.y + 2.8, l.z), { tex: 'spark', count: 26, color: [1.0, 0.78, 0.4], speed: 3.5, up: 3.5, life: 1.1, s0: 0.3, s1: 0.04, gravity: 1.5, drag: 1.2, radius: 0.5 });
    this.effects.ring(new THREE.Vector3(l.x, l.y + 2.6, l.z), { r0: 0.4, r1: 4.5, life: 0.6, color: 0xffc878 });
    this.game.toast(`Sky lantern lit  ${this.lanternsLit}/3`, 2.0);
    if (this.lanternsLit >= 3) {
      this.stage = 'warden';
      this.audio.roar();
      this.audio.chime();
      this.game.toast('The Ancient Warden awakens before the gate', 3.8);
      this.effects.shake(0.8);
      if (this.game.enemies) this.game.enemies.awakenWarden();
    }
  }

  onWardenKilled() {
    if (this.stage !== 'warden') return;
    this.stage = 'rings';
    this.ringShow = 0;
    for (const r of this.rings) r.group.visible = true;
    this.audio.chime();
    this.game.toast('The wind answers — leap from the ledge and fly the rings', 4.2);
  }

  update(dt, camera) {
    this.time += dt;
    const pl = this.player, c = this.game.sky.cur;
    // ── NPCs look at player when close ──
    for (const n of this.npcs) {
      const d = Math.hypot(n.x - pl.pos.x, n.z - pl.pos.z);
      const want = d < 7 ? Math.atan2(-(pl.pos.x - n.x), -(pl.pos.z - n.z)) : n.baseYaw;
      n.group.rotation.y = dampAngle(n.group.rotation.y, want, 4, dt);
      n.group.position.y = n.y + Math.sin(this.time * 1.6 + n.x) * 0.015;
    }
    // ── lanterns ──
    for (const l of this.lanterns) {
      l.t += dt;
      l.runeMat.opacity = l.lit ? 0.0 : 0.35 + 0.25 * Math.sin(this.time * 2.2 + l.i);
      if (l.lit) {
        const k = clamp(l.t * 1.4, 0, 1);
        const flick = 0.9 + Math.sin(l.t * 13 + l.i) * 0.08 + Math.sin(l.t * 7.3) * 0.05;
        l.flame.scale.setScalar(k * flick * (1 + Math.sin(l.t * 17) * 0.04));
        l.flame.rotation.y = l.t * 1.5;
        l.glow.material.opacity = k * (0.55 + 0.08 * Math.sin(l.t * 9));
        l.light.intensity = k * (22 + c.lantern * 26) * flick;
        // rising embers
        if (Math.random() < dt * 6) {
          this.effects.burst(new THREE.Vector3(l.x, l.y + 2.9, l.z), { tex: 'spark', count: 1, color: [1.0, 0.72, 0.36], speed: 0.5, up: 2.6, life: 1.4, s0: 0.16, s1: 0.02, gravity: 0.8, drag: 0.4, radius: 0.35 });
        }
      } else {
        l.light.intensity = 0;
        l.glow.material.opacity = 0;
      }
    }
    // ── wind rings ──
    if (this.stage === 'rings' || this.stage === 'done') {
      this.ringShow = Math.min(1, this.ringShow + dt * 1.1);
      for (const r of this.rings) {
        if (!r.group.visible) continue;
        const s = this.ringShow < 1 ? 1 - Math.pow(1 - this.ringShow, 3) : 1;
        if (!r.passed) {
          r.group.scale.setScalar(Math.max(0.01, s) * (1 + Math.sin(this.time * 2.4 + r.i) * 0.02));
          r.group.rotateZ(dt * 0.25);
          r.mat.emissiveIntensity = 1.5 + Math.sin(this.time * 3.2 + r.i * 2) * 0.5 + (1 - s) * 2.5;
          r.inner.material.opacity = 0.5 + 0.3 * Math.sin(this.time * 4 + r.i);
          if (this.stage === 'rings') {
            const dx = pl.pos.x - r.x, dy = (pl.pos.y + 1.0) - r.y, dz = pl.pos.z - r.z;
            if (dx * dx + dy * dy + dz * dz < 7.0 * 7.0) this._passRing(r);
          }
        } else {
          r.passedT += dt;
          const k = clamp(r.passedT / 0.7, 0, 1);
          r.group.scale.setScalar(1 + k * k * 1.4);
          r.mat.emissiveIntensity = 4 * (1 - k);
          r.inner.material.opacity = 0.9 * (1 - k);
          if (k >= 1) r.group.visible = false;
        }
      }
    }
  }

  _passRing(r) {
    r.passed = true; r.passedT = 0;
    this.ringsPassed++;
    this.audio.ringPass(r.i);
    this.effects.burst(new THREE.Vector3(r.x, r.y, r.z), { tex: 'spark', count: 34, color: [1.0, 0.84, 0.5], speed: 9, up: 1, life: 0.8, s0: 0.36, s1: 0.03, gravity: -2, drag: 1.6, radius: 2.5 });
    this.game.toast(`Wind ring threaded  ${this.ringsPassed}/3`, 2.0);
    if (this.ringsPassed >= 3) {
      this.stage = 'done';
      this.audio.fanfare();
      this.effects.ring(new THREE.Vector3(this.player.pos.x, this.player.pos.y + 1.0, this.player.pos.z), { r0: 1, r1: 24, life: 1.4, color: 0xffe2a0 });
      this.effects.burst(new THREE.Vector3(this.player.pos.x, this.player.pos.y + 1.2, this.player.pos.z), { tex: 'spark', count: 70, color: [1.0, 0.85, 0.55], speed: 12, up: 4, life: 1.8, s0: 0.4, s1: 0.04, gravity: -3, drag: 0.9, radius: 1.0 });
      this.game.onClear();
    }
  }
}
