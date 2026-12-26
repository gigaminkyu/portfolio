// Procedural character rigs built from primitives only — no model files, no textures on characters
// except the cloth banner. Player ("The Fallen") and boss ("The Pillar Warden").
import * as THREE from '../vendor/three.module.min.js';

const lambert = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, ...opts });
const basic = (color, opts = {}) => new THREE.MeshBasicMaterial({ color, ...opts });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

export function createPlayerRig(tex) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 0.92, 0);
  const inner = new THREE.Group(); inner.position.set(0, -0.92, 0);
  root.add(body); body.add(inner);

  const mats = {
    steel: lambert(0x5f6c84),
    steelDark: lambert(0x404859),
    steelLight: lambert(0x8694ad),
    ivory: lambert(0xe4dbc4),
    cloak: lambert(0xb5ab90, { side: THREE.DoubleSide }),
    gold: lambert(0xc29a4c, { emissive: 0x3d2c08 }),
    crimson: lambert(0x7c2121),
    black: basic(0x07080b),
    blade: basic(0xffe9b8),
  };

  // pelvis + torso
  inner.add(box(0.34, 0.22, 0.24, mats.steelDark, 0, 0.9, 0));
  const torso = box(0.46, 0.56, 0.29, mats.steel, 0, 1.24, 0);
  inner.add(torso);
  // tabard
  inner.add(box(0.25, 0.66, 0.035, mats.ivory, 0, 1.0, 0.155));
  inner.add(box(0.035, 0.66, 0.045, mats.gold, -0.135, 1.0, 0.155));
  inner.add(box(0.035, 0.66, 0.045, mats.gold, 0.135, 1.0, 0.155));
  inner.add(box(0.17, 0.035, 0.045, mats.gold, 0, 1.31, 0.16));
  // belt
  inner.add(box(0.48, 0.065, 0.31, mats.steelDark, 0, 0.965, 0));
  inner.add(box(0.1, 0.075, 0.04, mats.gold, 0, 0.965, 0.16));
  // collar / shoulder pads
  const padGeo = new THREE.SphereGeometry(0.155, 7, 5);
  for (const s of [-1, 1]) {
    const pad = new THREE.Mesh(padGeo, mats.steelLight);
    pad.position.set(s * 0.335, 1.47, 0); pad.scale.set(1.15, 0.78, 1.0);
    inner.add(pad);
  }
  // head
  const head = new THREE.Group(); head.position.set(0, 1.63, 0);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.165, 8, 6), mats.steelLight);
  helm.scale.set(1, 1.16, 1.04); head.add(helm);
  head.add(box(0.24, 0.032, 0.04, mats.black, 0, 0.01, 0.15));       // visor slit
  head.add(box(0.27, 0.028, 0.05, mats.gold, 0, 0.075, 0.14));       // brow band
  head.add(box(0.04, 0.17, 0.3, mats.ivory, 0, 0.2, -0.03));         // crest
  head.add(box(0.045, 0.06, 0.32, mats.crimson, 0, 0.09, -0.05));
  inner.add(head);
  // cloak
  const cloak = box(0.46, 0.86, 0.035, mats.cloak, 0, 1.06, -0.19);
  cloak.rotation.x = 0.17;
  inner.add(cloak);

  // left arm
  const armL = new THREE.Group(); armL.position.set(-0.35, 1.42, 0);
  armL.add(box(0.13, 0.32, 0.14, mats.steel, 0, -0.16, 0));
  armL.add(box(0.115, 0.3, 0.12, mats.steelDark, 0, -0.46, 0));
  const handL = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), mats.steelLight);
  handL.position.set(0, -0.64, 0); armL.add(handL);
  inner.add(armL);

  // right arm + sword
  const armR = new THREE.Group(); armR.position.set(0.35, 1.42, 0);
  armR.add(box(0.13, 0.32, 0.14, mats.steel, 0, -0.16, 0));
  armR.add(box(0.115, 0.3, 0.12, mats.steelDark, 0, -0.46, 0));
  const handR = new THREE.Group(); handR.position.set(0, -0.64, 0); armR.add(handR);
  const sword = new THREE.Group(); handR.add(sword);
  // blade extends along local -Y from the grip
  sword.add(box(0.052, 0.27, 0.052, mats.steelDark, 0, 0.05, 0));    // grip
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.048, 6, 5), mats.gold);
  pommel.position.set(0, 0.205, 0); sword.add(pommel);
  sword.add(box(0.36, 0.05, 0.075, mats.gold, 0, -0.1, 0));           // guard
  sword.add(box(0.075, 1.1, 0.022, mats.blade, 0, -0.68, 0));         // blade
  sword.add(box(0.02, 0.9, 0.027, mats.gold, 0, -0.64, 0.002));       // rune fuller
  const bladeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffd590, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  bladeGlow.scale.set(0.34, 1.5, 1); bladeGlow.position.set(0, -0.68, 0); sword.add(bladeGlow);
  inner.add(armR);

  // legs
  function makeLeg(side) {
    const g = new THREE.Group(); g.position.set(side * 0.125, 0.88, 0);
    g.add(box(0.16, 0.38, 0.18, mats.steel, 0, -0.19, 0));
    g.add(box(0.155, 0.07, 0.19, mats.gold, 0, -0.39, 0.0));
    g.add(box(0.13, 0.36, 0.15, mats.steelDark, 0, -0.57, 0));
    g.add(box(0.15, 0.11, 0.27, mats.steelDark, 0, -0.79, 0.055));
    return g;
  }
  const legL = makeLeg(-1), legR = makeLeg(1);
  inner.add(legL, legR);

  // soft blob shadow (kept on floor, follows x/z, shrinks when airborne)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 1.8),
    new THREE.MeshBasicMaterial({ map: tex.glow, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.026; shadow.renderOrder = 1;

  return { root, body, inner, head, torso, armL, armR, handR, sword, bladeGlow, legL, legR, cloak, shadow, mats };
}

export function createBossRig(tex) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 2.15, 0);   // waist pivot
  const inner = new THREE.Group(); inner.position.set(0, -2.15, 0);
  root.add(body); body.add(inner);

  const mats = {
    stone: lambert(0x6d768b, { emissive: 0x000000 }),
    stoneDark: lambert(0x4c5468, { emissive: 0x000000 }),
    stoneLight: lambert(0x818ba3, { emissive: 0x000000 }),
    gold: lambert(0xc49a4a, { emissive: 0x5a3f0c }),
    goldDim: lambert(0x8f7238, { emissive: 0x221806 }),
    eye: basic(0xff3a1e),
    eyeGlow: new THREE.SpriteMaterial({ map: tex.glow, color: 0xff4422, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    core: basic(0xffb050),
    swordEdge: basic(0xffc27a),
    swordStone: lambert(0x525b72, { emissive: 0x000000 }),
    cloth: lambert(0x5e1c1c, { side: THREE.DoubleSide, map: tex.cloth }),
    clothDark: lambert(0x3c1313, { side: THREE.DoubleSide }),
  };

  // ---- legs (pivot at hips y=2.0)
  function makeLeg(side) {
    const g = new THREE.Group(); g.position.set(side * 0.72, 2.0, 0);
    g.add(box(0.72, 1.05, 0.78, mats.stoneDark, 0, -0.52, 0));
    g.add(box(0.82, 0.3, 0.86, mats.stone, 0, -1.06, 0.05));         // knee plate
    g.add(box(0.62, 0.95, 0.66, mats.stone, 0, -1.5, 0));
    g.add(box(0.8, 0.3, 1.12, mats.stoneDark, 0, -1.84, 0.16));      // foot
    g.add(box(0.05, 0.85, 0.03, mats.gold, side * 0.12, -0.55, 0.4)); // gold seam
    g.add(box(0.06, 0.05, 0.7, mats.gold, 0, -1.06, 0.48));
    return g;
  }
  const legL = makeLeg(-1), legR = makeLeg(1);
  inner.add(legL, legR);

  // ---- pelvis + loincloth
  inner.add(box(1.72, 0.6, 1.0, mats.stoneDark, 0, 2.16, 0));
  inner.add(box(1.9, 0.16, 1.12, mats.goldDim, 0, 2.44, 0));
  const loin = box(0.72, 1.25, 0.05, mats.cloth, 0, 1.5, 0.52);
  inner.add(loin);
  inner.add(box(0.24, 0.55, 0.07, mats.goldDim, 0, 2.02, 0.54));

  // ---- torso: six-sided tapering prism
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.34, 0.98, 1.86, 6), mats.stone);
  torso.rotation.y = Math.PI / 6;
  torso.position.set(0, 3.4, 0);
  inner.add(torso);
  // chest plate & sigil
  inner.add(box(1.5, 0.42, 0.3, mats.stoneLight, 0, 4.05, 0.9));
  const sigil = new THREE.Group(); sigil.position.set(0, 3.45, 1.12); inner.add(sigil);
  const sigilRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 6, 20), mats.gold);
  sigil.add(sigilRing);
  sigil.add(box(0.07, 0.72, 0.06, mats.gold, 0, 0, 0));
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), mats.core);
  core.position.set(0, 0, 0.08); sigil.add(core);
  const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffb050, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
  coreGlow.scale.set(1.5, 1.5, 1); coreGlow.position.set(0, 0, 0.25); sigil.add(coreGlow);
  // gold kintsugi seams across torso
  const seamSpecs = [
    [0.06, 1.3, 0.03, -0.55, 4.0, 1.03], [0.05, 1.0, 0.03, 0.62, 3.15, 1.16],
    [0.05, 0.9, 0.03, -0.8, 2.95, 0.92], [0.045, 0.8, 0.03, 0.35, 4.15, 0.85],
  ];
  for (const [w, h, d, x, y, z] of seamSpecs) {
    const s = box(w, h, d, mats.gold, x, y, z);
    s.rotation.z = (x < 0 ? -1 : 1) * 0.42;
    inner.add(s);
  }

  // ---- shoulders (boulders) + floating shards
  const shoulderGeo = new THREE.IcosahedronGeometry(0.8, 0);
  const shards = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(shoulderGeo, mats.stoneLight);
    sh.position.set(s * 1.78, 4.42, 0); sh.scale.set(1.16, 0.95, 1.06);
    sh.rotation.set(0.3 * s, 0.5, 0.2 * s);
    inner.add(sh);
    // gold trim ring on shoulder
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 6, 16), mats.gold);
    trim.position.set(s * 1.78, 4.42, 0); trim.rotation.y = Math.PI / 2; trim.scale.set(1.05, 0.95, 1);
    inner.add(trim);
    for (let k = 0; k < 2; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffc060, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.set(1.3, 1.3, 1);
      inner.add(sp);
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.14 + k * 0.05, 0), k === 0 ? mats.gold : mats.core);
      inner.add(shard);
      shards.push({ mesh: shard, glow: sp, side: s, k, phase: Math.random() * 6 });
    }
  }

  // ---- head
  const head = new THREE.Group(); head.position.set(0, 4.82, 0.12);
  const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 0.64, 6), mats.stoneDark);
  head.add(helm);
  head.add(box(0.86, 0.12, 0.5, mats.stone, 0, 0.3, 0.16));            // brow
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.42 + (i === 2 ? 0.3 : 0), 4), mats.goldDim);
    spike.position.set(Math.sin(a) * 0.34, 0.55 + (i === 2 ? 0.08 : 0), Math.cos(a) * 0.34 - 0.05);
    head.add(spike);
  }
  // eyes: dark sockets + burning slits
  head.add(box(0.7, 0.16, 0.08, mats.black, 0, 0.05, 0.39));
  const eyeL = box(0.17, 0.055, 0.07, mats.eye, -0.17, 0.05, 0.42);
  const eyeR = box(0.17, 0.055, 0.07, mats.eye, 0.17, 0.05, 0.42);
  head.add(eyeL, eyeR);
  const eyeGlowL = new THREE.Sprite(mats.eyeGlow); eyeGlowL.scale.set(0.75, 0.75, 1); eyeGlowL.position.set(-0.17, 0.05, 0.5); head.add(eyeGlowL);
  const eyeGlowR = new THREE.Sprite(mats.eyeGlow); eyeGlowR.scale.set(0.75, 0.75, 1); eyeGlowR.position.set(0.17, 0.05, 0.5); head.add(eyeGlowR);
  inner.add(head);

  // ---- arms (pivot at shoulders y=4.3)
  const armL = new THREE.Group(); armL.position.set(-1.95, 4.3, 0);
  armL.add(box(0.64, 1.15, 0.68, mats.stone, 0, -0.56, 0));
  const elbowL = new THREE.Mesh(new THREE.SphereGeometry(0.36, 7, 5), mats.stoneDark); elbowL.position.set(0, -1.16, 0); armL.add(elbowL);
  armL.add(box(0.56, 1.15, 0.6, mats.stoneDark, 0, -1.72, 0));
  armL.add(box(0.06, 0.9, 0.05, mats.gold, 0, -1.7, 0.31));
  const fistL = new THREE.Mesh(new THREE.IcosahedronGeometry(0.47, 0), mats.stone); fistL.position.set(0, -2.5, 0); armL.add(fistL);
  inner.add(armL);

  const armR = new THREE.Group(); armR.position.set(1.95, 4.3, 0);
  armR.add(box(0.64, 1.15, 0.68, mats.stone, 0, -0.56, 0));
  const elbowR = new THREE.Mesh(new THREE.SphereGeometry(0.36, 7, 5), mats.stoneDark); elbowR.position.set(0, -1.16, 0); armR.add(elbowR);
  armR.add(box(0.56, 1.15, 0.6, mats.stoneDark, 0, -1.72, 0));
  armR.add(box(0.06, 0.9, 0.05, mats.gold, 0, -1.7, 0.31));
  const handR = new THREE.Group(); handR.position.set(0, -2.5, 0); armR.add(handR);
  // greatsword — a quarried slab of the same pillar stone
  const sword = new THREE.Group(); handR.add(sword);
  sword.add(box(0.26, 0.8, 0.26, mats.stoneDark, 0, 0.2, 0));           // grip
  sword.add(box(1.34, 0.3, 0.4, mats.goldDim, 0, -0.24, 0));            // guard
  sword.add(box(0.66, 3.5, 0.16, mats.swordStone, 0, -2.14, 0));        // blade
  sword.add(box(0.06, 3.3, 0.19, mats.swordEdge, -0.33, -2.14, 0));     // glowing edge L
  sword.add(box(0.06, 3.3, 0.19, mats.swordEdge, 0.33, -2.14, 0));      // glowing edge R
  sword.add(box(0.1, 2.7, 0.19, mats.gold, 0, -2.14, 0));               // fuller
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 4), mats.swordStone);
  tip.rotation.set(Math.PI, Math.PI / 4, 0); tip.scale.set(1, 1, 0.26); tip.position.set(0, -4.29, 0); sword.add(tip);
  const swordGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xffb060, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
  swordGlow.scale.set(1.8, 4.6, 1); swordGlow.position.set(0, -2.2, 0); sword.add(swordGlow);
  inner.add(armR);

  // ---- back banner (two tattered cloth strips)
  const bannerL = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 2.5), mats.cloth);
  bannerL.position.set(-0.5, 3.05, -0.82); bannerL.rotation.x = 0.12; inner.add(bannerL);
  const bannerR = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 2.1), mats.clothDark);
  bannerR.position.set(0.5, 3.25, -0.86); bannerR.rotation.x = 0.16; inner.add(bannerR);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.0, 5.0),
    new THREE.MeshBasicMaterial({ map: tex.glow, color: 0x000000, transparent: true, opacity: 0.72, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.renderOrder = 1;

  return {
    root, body, inner, torso, head, armL, armR, handR, sword, swordGlow, legL, legR, headBase: 4.82,
    eyeL, eyeR, eyeGlowL, eyeGlowR, sigil, sigilRing, core, coreGlow, shards, bannerL, bannerR, shadow, mats,
  };
}
