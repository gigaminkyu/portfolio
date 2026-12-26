// player.js — playable pixel traveller.
// Procedural: no sprite sheets. Stride, bob, lean, squash & stretch, scarf chain and the
// Verlet cape are all computed from velocity / state each step.
// Movement: walk, sprint (Shift), jump with coyote time + jump buffer + short-hop cut.

import { CapeCloth, windAt } from './cloth.js';
import { line } from './draw.js';
import { clamp } from './draw.js';

export const WALK = 56;
export const SPRINT = 120;
const ACCEL = 660;
const DECEL = 860;
const AIR_ACCEL = 430;
const GRAV = 580;
const JUMP_V = -172; // ≈ 25 px apex
const COYOTE = 0.10;
const BUFFER = 0.13;

export class Player {
  constructor(world, x) {
    this.world = world;
    this.x = x;
    this.y = world.GY + world.terrainH(x);
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;
    this.grounded = true;
    this.coyote = COYOTE;
    this.jumpBuf = 0;
    this.runPhase = 0;
    this.idleT = 0;
    this.footCycles = 0;
    this.squashY = 1;
    this.bob = 0;
    this.leanX = 0;
    this.events = [];
    this.cape = new CapeCloth();
    const ax = this.x - 2.4, ay = this.y - 12.2;
    this.scarf = [
      { x: ax, y: ay, px: ax, py: ay },
      { x: ax - 2.1, y: ay + 0.6, px: ax - 2.1, py: ay + 0.6 },
      { x: ax - 4.2, y: ay + 1.4, px: ax - 4.2, py: ay + 1.4 },
    ];
  }

  get speed() { return Math.abs(this.vx); }
  get vNorm() { return clamp(Math.abs(this.vx) / SPRINT, 0, 1); }

  update(h, input, time) {
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const maxSpeed = input.sprint ? SPRINT : WALK;

    // horizontal: accelerate toward target, decelerate to stop
    const target = dir * maxSpeed;
    const rate = this.grounded ? (dir !== 0 ? ACCEL : DECEL) : AIR_ACCEL;
    if (this.vx < target) this.vx = Math.min(target, this.vx + rate * h);
    else if (this.vx > target) this.vx = Math.max(target, this.vx - rate * h);
    if (dir !== 0) this.facing = dir;

    // jump buffer + coyote time
    if (input.jumpQueued) { this.jumpBuf = BUFFER; input.jumpQueued = false; }
    this.jumpBuf -= h;

    if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0)) {
      this.vy = JUMP_V;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuf = 0;
      this.squashY = 1.17;
      this.events.push({ type: 'jump' });
    }

    this.x += this.vx * h;
    const groundY = this.world.GY + this.world.terrainH(this.x);

    if (this.grounded) {
      this.y = groundY;
      this.vy = 0;
      this.coyote = COYOTE;
      this.airTime = 0;
    } else {
      this.vy += GRAV * h;
      if (!input.jumpHeld && this.vy < -60) this.vy += 1650 * h; // short-hop cut
      this.y += this.vy * h;
      this.coyote -= h;
      this.airTime += h;
      if (this.y >= groundY && this.vy >= 0) {
        const impact = this.vy;
        this.y = groundY;
        this.vy = 0;
        this.grounded = true;
        this.squashY = clamp(1 - Math.abs(impact) * 0.0012, 0.76, 0.94);
        this.events.push({ type: 'land', impact });
      }
    }

    // squash recovery
    this.squashY += (1 - this.squashY) * Math.min(1, h * 13);

    // procedural cycle
    const spd = Math.abs(this.vx);
    const vn = clamp(spd / SPRINT, 0, 1);
    if (this.grounded && spd > 4) {
      this.runPhase += h * (3.0 + spd * 0.105);
      this.idleT = 0;
      const cyc = Math.floor(this.runPhase / Math.PI);
      if (cyc !== this.footCycles) {
        this.footCycles = cyc;
        if (spd > 30) this.events.push({ type: 'step', speed: spd });
      }
    } else if (this.grounded) {
      this.idleT += h;
    }
    const moving = this.grounded && spd > 6;
    this.bob = moving
      ? Math.abs(Math.sin(this.runPhase)) * (0.5 + 0.85 * vn)
      : (this.grounded ? Math.sin(this.idleT * 2.2) * 0.32 : 0);
    this.leanX = (this.grounded ? vn * 2.0 : vn * 0.8 + 0.4) * this.facing;

    // cape anchors at the shoulders (back edge outer, inner near the neck)
    const shUp = 12.3 + this.bob;
    this.cape.attach(
      this.x - this.facing * 3.0, this.y - shUp,
      this.x - this.facing * 0.5, this.y - shUp - 0.3,
    );
    this.cape.step(h, windAt(time), this.vx);
    this.cape.collideGround(this.world);

    // scarf tail: tiny 3-point Verlet chain behind the neck
    this._stepScarf(h, time);
  }

  _stepScarf(h, time) {
    const s = this.scarf;
    const anchorX = this.x - this.facing * 2.3;
    const anchorY = this.y - 12.1 - this.bob;
    s[0].x = anchorX; s[0].y = anchorY; s[0].px = anchorX; s[0].py = anchorY;
    const ax = windAt(time) * 2.0 - this.vx * 2.1;
    const ay = 70;
    const damp = 0.94;
    for (let i = 1; i < s.length; i++) {
      const p = s[i];
      const vx = (p.x - p.px) * damp;
      const vy = (p.y - p.py) * damp;
      p.px = p.x; p.py = p.y;
      p.x += vx + ax * h * h;
      p.y += vy + ay * h * h;
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1], b = s[i];
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-3;
        const f = (d - 2.1) / d;
        b.x -= dx * f; b.y -= dy * f;
      }
    }
    for (let i = 1; i < s.length; i++) {
      const gy = this.world.terrainY(s[i].x) - 0.5;
      if (s[i].y > gy) s[i].y = gy;
    }
  }

  box() {
    return { x0: this.x - 4, x1: this.x + 4, y0: this.y - 18.5, y1: this.y };
  }

  draw(ctx, css, camX) {
    const footX = this.x - camX;
    const footY = this.y;
    const f = this.facing;
    const S = this.squashY;
    const cx = Math.round(footX);
    const cy = Math.round(footY);

    // p(dx, up) → screen ints (dx forward-positive relative to facing)
    const PX = (dx) => Math.round(footX + f * dx);
    const PY = (up) => Math.round(footY - up * S);
    // rect: dx = left edge in facing-space, up = bottom
    const R = (dx, up, w, h, col) => {
      const x0 = f === 1 ? footX + dx : footX - dx - w;
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(x0), Math.round(footY - (up + h) * S), Math.max(1, Math.round(w)), Math.max(1, Math.round(h * S)));
    };
    const seg = (x1, y1, x2, y2, thick, col) => {
      line(ctx, footX + f * x1, footY - y1 * S, footX + f * x2, footY - y2 * S, col, thick);
    };

    // 1) cape behind everything
    this.cape.draw(ctx, css, camX);

    // 2) scarf tail
    for (let i = 1; i < this.scarf.length; i++) {
      const a = this.scarf[i - 1], b = this.scarf[i];
      line(ctx, a.x - camX, a.y, b.x - camX, b.y, css.scarf, i === 2 ? 1 : 2);
    }

    // pose numbers
    const vn = Math.min(1, Math.abs(this.vx) / SPRINT);
    const grounded = this.grounded;
    const bob = this.bob;
    const hipUp = 6.6 + bob;
    const stride = grounded ? 1.4 + 4.4 * vn : 0;
    const lift = grounded ? 1.8 + 1.7 * vn : 0;
    const lean = this.leanX;

    const legPose = (ph, front) => {
      if (grounded) {
        const fx = Math.sin(ph) * stride + (front ? 0.4 : -0.4);
        const fy = Math.max(0, Math.sin(ph + Math.PI / 2)) * lift;
        return { fx, fy };
      }
      if (this.vy < 0) return front ? { fx: 2.6, fy: 2.8 } : { fx: -2.8, fy: 0.8 };
      return front ? { fx: 3.2, fy: 0.5 } : { fx: -2.6, fy: 1.9 };
    };

    const drawLeg = (ph, front, dark) => {
      const pose = legPose(ph, front);
      const hx = (front ? 0.8 : -0.8) + lean * 0.3;
      const hy = hipUp;
      const fx = pose.fx;
      const fy = pose.fy;
      const kx = hx * 0.5 + fx * 0.5 + 1.5;
      const ky = (hy + fy) * 0.5 + 0.5;
      seg(hx, hy, kx, ky, 2, dark ? css.tunicDark : css.tunic);
      seg(kx, ky, fx, fy + 1.0, 2, dark ? css.tunicDark : css.tunic);
      // boot
      R(fx - 1, fy, 2.8, 1.6, css.boot);
    };

    // 3) back arm (behind torso)
    const armPh = this.runPhase + Math.PI;
    const armSwing = (ph) => {
      if (grounded) return Math.sin(ph) * (1.0 + 2.4 * vn);
      return this.vy < 0 ? 2.4 : 2.9;
    };
    const armUp = (ph) => {
      if (grounded) return 7.2 + Math.max(0, Math.cos(ph)) * (0.4 + 0.9 * vn);
      return this.vy < 0 ? 14.6 : 11.2;
    };
    const drawArm = (ph, dark) => {
      const shx = 0.4 + lean * 0.7;
      const shy = 11.9 + bob;
      const hx = shx + armSwing(ph);
      const hy = armUp(ph) + bob * 0.5;
      seg(shx, shy, hx, hy, 2, dark ? css.tunicDark : css.tunic);
      R(hx - 0.8, hy - 1.2, 1.8, 1.9, css.skin);
    };

    drawArm(armPh, true);

    // 4) legs: back leg then front leg
    const backPh = this.runPhase + Math.PI;
    drawLeg(backPh, false, true);
    drawLeg(this.runPhase, true, false);

    // 5) torso
    const tx = -3 + lean * 0.55;
    R(tx, 6.9 + bob, 6, 5.8, css.tunic);
    R(tx + 3.4, 8.0 + bob, 1.8, 4.2, css.tunicLit);
    R(tx, 7.2 + bob, 6, 1.0, css.belt);
    // belt buckle
    R(tx + 3.4, 7.2 + bob, 1.4, 1.0, css.clothStripe);

    // 6) scarf wrap
    R(tx - 0.3, 12.0 + bob, 6.6, 1.7, css.scarf);
    R(tx - 0.3, 12.0 + bob, 6.6, 0.6, css.scarfShade);
    // scarf tail root (where the verlet chain attaches)
    R(tx - 1.2, 11.6 + bob, 1.8, 1.6, css.scarf);

    // 7) head
    const hx0 = -2 + lean * 0.8;
    const hb = 12.7 + bob;
    R(hx0, hb, 6, 6, css.skin);
    R(hx0, hb, 6, 1.0, css.skinShade);            // jaw shade
    R(hx0 - 0.6, hb + 4.2, 7.0, 2.3, css.hair);   // hair cap
    R(hx0 - 1.2, hb + 1.6, 1.8, 3.4, css.hair);   // hair back
    R(hx0 + 2.4, hb + 5.8, 2.6, 1.0, css.hairHi); // hair highlight
    // eye
    ctx.fillStyle = css.eye;
    ctx.fillRect(PX(hx0 + 4.2), PY(hb + 3.3), 1, 2);
    // brow / face shadow pixel
    ctx.fillStyle = css.skinShade;
    ctx.fillRect(PX(hx0 + 5.0), PY(hb + 1.6), 1, 1);

    // 8) front arm (in front of torso)
    drawArm(this.runPhase, false);
  }
}
