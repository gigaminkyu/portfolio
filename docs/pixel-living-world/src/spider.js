// spider.js — procedural wayfarer spider: 8 legs, each a real 2-bone IK chain (hip → knee → foot).
// Feet are planted in world space. A leg only lifts & re-plants when its foot drifts too far
// from the ideal rest position under the moving body; opposite gait groups alternate, and
// every foot target samples the live terrain height (hills + rock mounds + pond banks).

import { line, ellipse, pix, clamp } from './draw.js';

const FEMUR = 5.6;
const TIBIA = 6.4;
const STEP_THRESHOLD = 4.2;
const REACH = [7.2, 9.8, 11.4, 12.4]; // rest foot distance from body centre, inner → outer slot

function easeInOut(t) { return t * t * (3 - 2 * t); }
function lerp(a, b, t) { return a + (b - a) * t; }

// Analytic two-bone IK. Returns knee position (chosen "up", smaller y) and the clamped foot.
export function solveTwoBoneIK(hx, hy, tx, ty, l1, l2) {
  const dx = tx - hx, dy = ty - hy;
  const dist = Math.hypot(dx, dy) || 1e-4;
  const dd = clamp(dist, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  const base = Math.atan2(dy, dx);
  const cosA = (l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd);
  const alpha = Math.acos(clamp(cosA, -1, 1));
  const a1 = base - alpha;
  const a2 = base + alpha;
  const k1x = hx + Math.cos(a1) * l1, k1y = hy + Math.sin(a1) * l1;
  const k2x = hx + Math.cos(a2) * l1, k2y = hy + Math.sin(a2) * l1;
  const knee = k1y <= k2y ? [k1x, k1y] : [k2x, k2y];
  return {
    kx: knee[0], ky: knee[1],
    fx: hx + (dx / dist) * dd, fy: hy + (dy / dist) * dd,
  };
}

export class Spider {
  constructor(world, x) {
    this.world = world;
    this.x = x;
    this.vx = 0;
    this.facing = 1;
    this.bodyH = 5.6;
    this.bodyY = world.terrainY(x) - this.bodyH;
    this.time = 0;
    this.gait = 0;
    this.legs = [];
    for (let side = -1; side <= 1; side += 2) {
      for (let s = 0; s < 4; s++) {
        const restDx = side * REACH[s];
        const fx = x + restDx;
        const leg = {
          side, slot: s,
          hipDx: side * (1.15 + s * 1.05),
          hipDy: -1.1,
          restDx,
          group: (s + (side > 0 ? 1 : 0)) & 1,
          footX: fx, footY: world.terrainY(fx),
          fromX: fx, fromY: 0, toX: fx, toY: 0,
          stepping: false, t: 0, dur: 0.11,
          curX: fx, curY: world.terrainY(fx),
          err: 0,
        };
        this.legs.push(leg);
      }
    }
  }

  update(h, player, time) {
    this.time = time;
    const world = this.world;
    const dxP = player.x - this.x;
    const dist = Math.abs(dxP);
    const dirToPlayer = dxP >= 0 ? 1 : -1;

    // follow the traveller, keep a little personal space
    let desired = 0;
    if (dist > 46) desired = dirToPlayer * (dist > 105 ? 104 : 50);
    else if (dist < 19) desired = -dirToPlayer * 26;
    this.vx += (desired - this.vx) * Math.min(1, h * 7);
    if (desired === 0 && Math.abs(this.vx) < 1.0) this.vx = 0;
    this.x += this.vx * h;
    if (Math.abs(this.vx) > 5) this.facing = this.vx > 0 ? 1 : -1;
    else if (dist > 5) this.facing = dirToPlayer;

    // body rides the terrain underneath, with a small gait bob
    const gy = world.terrainY(this.x);
    const speedK = Math.min(1, Math.abs(this.vx) / 55);
    this.gait += Math.abs(this.vx) * h * 0.2;
    const bob = Math.sin(this.time * 2.0) * 0.28 + Math.sin(this.gait * 2.0) * 0.65 * speedK;
    const targetY = gy - this.bodyH + bob;
    this.bodyY += (targetY - this.bodyY) * Math.min(1, h * 12);

    // gait: only legs whose planted foot drifted too far re-step, one leg per group at a time
    const busy = [false, false];
    for (const L of this.legs) if (L.stepping) busy[L.group] = true;

    for (const L of this.legs) {
      const restX = this.x + this.vx * 0.10 + L.restDx;
      const restY = world.terrainY(restX);
      if (L.stepping) {
        L.t += h / L.dur;
        if (L.t >= 1) {
          L.t = 1;
          L.stepping = false;
          L.footX = L.toX;
          L.footY = L.toY;
          L.curX = L.toX;
          L.curY = L.toY;
        } else {
          const u = easeInOut(L.t);
          const arc = Math.sin(Math.PI * L.t) * 3.3;
          L.curX = lerp(L.fromX, L.toX, u);
          L.curY = lerp(L.fromY, L.toY, u) - arc;
        }
      } else {
        L.curX = L.footX;
        L.curY = L.footY;
        L.err = Math.hypot(L.footX - restX, L.footY - restY);
        if (L.err > STEP_THRESHOLD && !busy[L.group]) {
          L.stepping = true;
          L.t = 0;
          L.fromX = L.footX;
          L.fromY = L.footY;
          L.toX = restX + this.vx * 0.07;
          L.toY = world.terrainY(L.toX);
          L.dur = 0.10 + Math.min(0.05, Math.abs(this.vx) * 0.0004);
          busy[L.group] = true;
        }
      }
    }
  }

  draw(ctx, css, camX) {
    const bx = this.x - camX;
    const by = this.bodyY;
    const gy = this.world.terrainY(this.x);

    // soft ground contact shadow (dithered 1px line)
    ctx.fillStyle = css.fgSil;
    for (let sx = -6; sx <= 6; sx += 2) ctx.fillRect(Math.round(bx + sx), Math.round(gy), 1, 1);

    // legs (behind body): 2-bone IK chains
    for (const L of this.legs) {
      const hx = bx + L.hipDx;
      const hy = by + L.hipDy;
      const ik = solveTwoBoneIK(hx, hy, L.curX - camX, L.curY - 0.4, FEMUR, TIBIA);
      line(ctx, hx, hy, ik.kx, ik.ky, css.spLeg, 2);
      line(ctx, ik.kx, ik.ky, ik.fx, ik.fy, css.spLeg, 1);
      // knee joint + foot tip
      ctx.fillStyle = css.spBody;
      ctx.fillRect(Math.round(ik.kx), Math.round(ik.ky), 1, 1);
      ctx.fillStyle = css.spLit;
      ctx.fillRect(Math.round(ik.fx), Math.round(ik.fy), 1, 1);
    }

    // abdomen + thorax + head
    ellipse(ctx, bx - this.facing * 1.2, by, 5.2, 3.3, css.spBody);
    ellipse(ctx, bx + this.facing * 2.4, by + 0.2, 3.2, 2.6, css.spBody);
    ellipse(ctx, bx + this.facing * 4.6, by + 0.8, 2.2, 1.8, css.spBody);
    // shell highlight + markings
    ellipse(ctx, bx - this.facing * 1.2, by - 1.4, 3.0, 1.1, css.spLit);
    pix(ctx, bx - this.facing * 3.2, by + 0.8, css.spLit);
    pix(ctx, bx - this.facing * 1.4, by + 1.0, css.spLit);
    pix(ctx, bx + this.facing * 0.2, by + 0.6, css.spLit);
    // eyes (glowing, always look toward the traveller side = facing)
    pix(ctx, bx + this.facing * 5.4, by + 0.0, css.spEye);
    pix(ctx, bx + this.facing * 4.4, by - 0.8, css.spEye);
  }
}
