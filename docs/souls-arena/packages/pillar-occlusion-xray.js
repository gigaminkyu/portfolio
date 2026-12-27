// PILLAR OCCLUSION + X-RAY — third-person sight-line occlusion for gothic pillar arenas (MIT).
// 1) raycast fade: any pillar/wall cylinder or box crossing the camera->target sight line fades to 0.24
// 2) double-layer amber x-ray echo: a depth-test-off fill + rim silhouette of the player shows through
// 3) FireChimneyField: broken pillar bases become cyclical fire chimneys (warn 1.0 s -> erupt 0.6 s)
// 4) helper geometry builders for fluted columns + their destructible stub.
// Peer dependency: three (>= r150). No assets.
import * as THREE from 'three';

export const CAM_FADE_OPACITY = 0.24;
export const PILLAR_OCC_RADIUS = 0.88;
export const PILLAR_OCC_HEIGHT = 6.4;
export const GHOST_EMISSIVE = { r: 0.032, g: 0.058, b: 0.125 };
export const XRAY_FILL = { color: 0xffb24a, opacity: 0.30, renderOrder: 18 };
export const XRAY_RIM = { color: 0xffe2a8, opacity: 0.92, renderOrder: 19 };

/**
 * Eye-to-target line (a -> b, 3D) against an upright cylinder (cx, cz, r, height).
 * Returns the hit parameter t in (0,1) measured from the camera, or -1 when clear.
 */
export function sightHitsCylinder(ax, ay, az, bx, by, bz, cx, cz, r, h) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-6) return -1;
  const t = ((cx - ax) * dx + (cz - az) * dz) / len2;
  if (t <= 0.001 || t >= 0.985) return -1;
  const px = ax + dx * t, pz = az + dz * t;
  const ddx = px - cx, ddz = pz - cz;
  if (ddx * ddx + ddz * ddz > r * r) return -1;
  const y = ay + (by - ay) * t;
  if (y < -0.05 || y > h) return -1;
  return t;
}

/** Eye-to-target line against an oriented box (wall segment / buttress): 2D slab test in the box's XZ frame. */
export function sightHitsBox(ax, ay, az, bx, by, bz, box) {
  const c = Math.cos(box.yaw), s = Math.sin(box.yaw);
  const rx0 = ax - box.cx, rz0 = az - box.cz;
  const lx0 = rx0 * c - rz0 * s, lz0 = rx0 * s + rz0 * c;
  const rx1 = bx - box.cx, rz1 = bz - box.cz;
  const lx1 = rx1 * c - rz1 * s, lz1 = rx1 * s + rz1 * c;
  const dx = lx1 - lx0, dz = lz1 - lz0;
  let tmin = 0, tmax = 1;
  if (Math.abs(dx) < 1e-9) { if (Math.abs(lx0) > box.hx) return -1; }
  else {
    let t1 = (-box.hx - lx0) / dx, t2 = (box.hx - lx0) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  if (Math.abs(dz) < 1e-9) { if (Math.abs(lz0) > box.hz) return -1; }
  else {
    let t1 = (-box.hz - lz0) / dz, t2 = (box.hz - lz0) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  if (tmin <= 0.001 || tmin >= 0.985) return -1;
  const y = ay + (by - ay) * tmin;
  if (y < -0.05 || y > box.h) return -1;
  return tmin;
}

/** Fade a material set to opacity `op` (<1) with a slight cool ghost self-glow, or restore it to opaque. */
export function applyFade(mats, op) {
  const transparent = op < 0.999;
  const k = transparent ? (1 - op) / (1 - CAM_FADE_OPACITY) : 0;
  for (const m of mats) {
    if (transparent) {
      if (!m.transparent) { m.transparent = true; m.depthWrite = false; m.needsUpdate = true; }
      m.opacity = op;
      if (m.emissive) {
        if (!m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone();
        const b = m.userData.baseEmissive;
        m.emissive.setRGB(b.r + GHOST_EMISSIVE.r * k, b.g + GHOST_EMISSIVE.g * k, b.b + GHOST_EMISSIVE.b * k);
      }
    } else if (m.transparent || m.opacity !== 1) {
      m.transparent = false; m.depthWrite = true; m.opacity = 1; m.needsUpdate = true;
      if (m.userData.baseEmissive) m.emissive.copy(m.userData.baseEmissive);
    }
  }
}

/** Tracks fade state for a list of cylinder occluders + box occluders and returns which ones blocked. */
export class OcclusionFader {
  constructor() {
    this.state = { pillars: [], walls: 0, boss: false, occluded: false };
  }
  /**
   * occluders: [{ id, x, z, r, h, mats, fadeOp, occluded, intact }]
   * boxes:     [{ mesh, baseMat, fadeMat, hx, hz, h, yaw, cx, cz, fadeOp, occluded }]
   */
  update(camPos, targets, occluders, boxes = [], bossCyl = null, dt = 1 / 60) {
    const active = !!(camPos && targets && targets.length);
    const res = { pillars: [], walls: 0, boss: false, occluded: false };
    for (const p of occluders) {
      let hit = false;
      if (active && p.intact !== false) {
        for (const t of targets) {
          if (sightHitsCylinder(camPos.x, camPos.y, camPos.z, t.x, t.y, t.z, p.x, p.z, p.r ?? PILLAR_OCC_RADIUS, p.h ?? PILLAR_OCC_HEIGHT) >= 0) { hit = true; break; }
        }
      }
      p.occluded = hit;
      if (hit) res.pillars.push(p.id);
      const targetOp = hit ? CAM_FADE_OPACITY : 1;
      p.fadeOp += (targetOp - p.fadeOp) * (1 - Math.exp(-(hit ? 12 : 7) * dt));
      if (Math.abs(p.fadeOp - targetOp) < 0.002) p.fadeOp = targetOp;
      if (p.intact !== false && p.mats) applyFade(p.mats, p.fadeOp);
    }
    for (const o of boxes) {
      let hit = false;
      if (active) {
        for (const t of targets) {
          if (sightHitsBox(camPos.x, camPos.y, camPos.z, t.x, t.y, t.z, o) >= 0) { hit = true; break; }
        }
      }
      o.occluded = hit;
      if (hit) res.walls++;
      const targetOp = hit ? CAM_FADE_OPACITY : 1;
      o.fadeOp += (targetOp - o.fadeOp) * (1 - Math.exp(-(hit ? 12 : 7) * dt));
      if (Math.abs(o.fadeOp - targetOp) < 0.002) o.fadeOp = targetOp;
      if (hit || o.fadeOp < 0.999 || (o.mesh && o.mesh.material !== o.baseMat)) {
        if (o.fadeOp < 0.999) {
          if (!o.fadeMat) o.fadeMat = o.baseMat.clone();
          o.fadeMat.transparent = true; o.fadeMat.depthWrite = false; o.fadeMat.opacity = o.fadeOp;
          if (o.mesh.material !== o.fadeMat) { o.mesh.material = o.fadeMat; o.fadeMat.needsUpdate = true; }
        } else if (o.mesh && o.mesh.material !== o.baseMat) {
          o.mesh.material = o.baseMat;
        }
      }
    }
    if (active && bossCyl && bossCyl.mats) {
      for (const t of targets) {
        if (sightHitsCylinder(camPos.x, camPos.y, camPos.z, t.x, t.y, t.z, bossCyl.x, bossCyl.z, bossCyl.r, bossCyl.h) >= 0) { res.boss = true; break; }
      }
    }
    res.occluded = res.pillars.length > 0 || res.walls > 0 || res.boss;
    this.state = res;
    return res;
  }
}

/**
 * Double-layer amber x-ray silhouette cloned from any Object3D rig source.
 * Layer 1 (fill): depthTest off, drawn first, warm amber at low opacity.
 * Layer 2 (rim): depthTest off, additive bright edges.
 * Returns { fill, rim, fillMat, rimMat, total, group, set(visible, k) }.
 */
export function createXraySilhouette(source, { fillColor = XRAY_FILL.color, rimColor = XRAY_RIM.color } = {}) {
  const fillMat = new THREE.MeshBasicMaterial({ color: fillColor, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false, toneMapped: false });
  const rimMat = new THREE.MeshBasicMaterial({ color: rimColor, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, fog: false, toneMapped: false });
  const fill = [], rim = [];
  const group = new THREE.Group(); group.visible = false;
  source.updateMatrixWorld(true);
  source.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const mk = (mat, scale, order, arr) => {
      const m = new THREE.Mesh(o.geometry, mat);
      o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
      m.scale.multiplyScalar(scale);
      m.renderOrder = order; m.visible = false; m.frustumCulled = false;
      m.matrixAutoUpdate = false; m.updateMatrix();
      arr.push(m); group.add(m);
    };
    mk(fillMat, 1.035, XRAY_FILL.renderOrder, fill);
    mk(rimMat, 1.0, XRAY_RIM.renderOrder, rim);
  });
  return {
    fill, rim, fillMat, rimMat, group, total: fill.length + rim.length,
    set(visible, k = 1) {
      group.visible = !!visible;
      fillMat.opacity = visible ? XRAY_FILL.opacity * k : 0;
      rimMat.opacity = visible ? XRAY_RIM.opacity * k : 0;
      for (const m of fill) m.visible = !!visible;
      for (const m of rim) m.visible = !!visible;
    },
  };
}

/** Fluted gothic column shaft geometry (concave grooves). */
export function makeFlutedGeometry(rTop, rBot, h, flutes = 12, segments = 48, depth = 0.085) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, h, segments, 1, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rr = Math.hypot(x, z);
    if (rr < 1e-4) continue;
    const th = Math.atan2(z, x);
    const f = 1 - depth * (0.5 + 0.5 * Math.cos(th * flutes));
    pos.setX(i, x * f); pos.setZ(i, z * f);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Fire chimney field (CARD 02): every broken pillar base erupts every 9 s.
 * cycle: 7.9 s idle -> 1.0 s warn (ring grows, pulsing) -> 0.6 s erupt (r 1.4, 12 dmg, roll i-frames pass).
 * onErupt({ x, z, r, index }) is called once per eruption; visuals are left to the host via onWarn/onErupt.
 */
export class FireChimneyField {
  constructor({ cycle = 9.0, warn = 1.0, erupt = 0.6, radius = 1.4, stagger = 0 } = {}) {
    this.cycle = cycle; this.warn = warn; this.erupt = erupt; this.radius = radius; this.stagger = stagger;
    this.list = [];
  }
  add(index, x, z) {
    if (this.list.some((c) => c.index === index)) return;
    this.list.push({ index, x, z, timer: (index * 2.3) % this.cycle, phase: 'idle', t: 0, eruptions: 0 });
  }
  remove(index) { this.list = this.list.filter((c) => c.index !== index); }
  clear() { this.list.length = 0; }
  force(index = 0) { const c = this.list[index % Math.max(1, this.list.length)]; if (c) { c.timer = this.cycle - this.warn; c.phase = 'idle'; c.t = 0; } return c || null; }
  update(dt, { onWarn, onErupt, onTick, onEnd } = {}) {
    for (const c of this.list) {
      c.timer += dt;
      if (c.phase === 'idle' && c.timer >= this.cycle - this.warn) { c.phase = 'warn'; c.t = 0; if (onWarn) onWarn(c); }
      if (c.phase === 'warn') {
        c.t += dt;
        if (onTick) onTick(c, Math.min(1, c.t / this.warn));
        if (c.t >= this.warn) {
          c.phase = 'erupt'; c.t = 0; c.eruptions++;
          if (onErupt) onErupt({ x: c.x, z: c.z, r: this.radius, index: c.index });
        }
      } else if (c.phase === 'erupt') {
        c.t += dt;
        if (onTick) onTick(c, Math.min(1, c.t / this.erupt));
        if (c.t >= this.erupt) { c.phase = 'idle'; c.t = 0; c.timer = 0; if (onEnd) onEnd(c); }
      }
    }
  }
}
