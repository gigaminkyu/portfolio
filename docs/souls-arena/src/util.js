// Small math / RNG helpers shared by the arena, rigs and game loop.

export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : clamp((v - a) / (b - a), 0, 1));
export const damp = (a, b, lambda, dt) => (dt > 0 ? lerp(a, b, 1 - Math.exp(-lambda * dt)) : a);
export const smoothstep = (t) => t * t * (3 - 2 * t);
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInQuad = (t) => t * t;
export const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
export const easeInOutQuad = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

/** Shortest signed difference from angle b to angle a, in (-PI, PI]. */
export function angleDelta(a, b) {
  let d = (a - b + Math.PI) % TAU;
  if (d < 0) d += TAU;
  return d - Math.PI;
}

export function dampAngle(a, b, lambda, dt) {
  if (!(dt > 0)) return a;
  return a + angleDelta(b, a) * (1 - Math.exp(-lambda * dt));
}

export function rand(a = 0, b = 1) {
  return a + Math.random() * (b - a);
}

export function randInt(a, b) {
  return Math.floor(a + Math.random() * (b - a + 1));
}

export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Deterministic PRNG for procedural textures. */
export function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dist2D(ax, az, bx, bz) {
  const dx = ax - bx, dz = az - bz;
  return Math.hypot(dx, dz);
}

export function normalize2D(x, z) {
  const l = Math.hypot(x, z);
  if (l < 1e-6) return { x: 0, z: 1 };
  return { x: x / l, z: z / l };
}
