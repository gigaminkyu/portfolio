// draw.js — pixel-exact raster helpers. Everything is drawn as integer fillRects so the
// low-res buffer stays crisp (no antialiased polygon edges, no muddy gradients).

export function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function disc(ctx, cx, cy, r, color) {
  cx = Math.round(cx); cy = Math.round(cy);
  r = Math.max(0, Math.round(r));
  if (r <= 0) { ctx.fillStyle = color; ctx.fillRect(cx, cy, 1, 1); return; }
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}

export function ellipse(ctx, cx, cy, rx, ry, color) {
  cx = Math.round(cx); cy = Math.round(cy);
  ry = Math.max(0, Math.round(ry));
  ctx.fillStyle = color;
  for (let dy = -ry; dy <= ry; dy++) {
    const k = 1 - (dy * dy) / (ry * ry + 0.0001);
    const w = Math.floor(rx * Math.sqrt(Math.max(0, k)));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}

export function pix(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

// Bresenham line. thick = pixel block size (1 = 1px, 2 = 2px).
export function line(ctx, x0, y0, x1, y1, color, thick) {
  thick = thick || 1;
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  ctx.fillStyle = color;
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  const o = thick > 1 ? -(thick >> 1) : 0;
  let guard = 0;
  for (;;) {
    ctx.fillRect(x0 + o, y0 + o, thick, thick);
    if ((x0 === x1 && y0 === y1) || guard++ > 4000) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

// Scanline-fill a convex quad given 4 corner points (any winding) with exact integer pixels.
export function quad(ctx, ax, ay, bx, by, cx, cy, dx, dy, color) {
  const xs = [ax, bx, cx, dx];
  const ys = [ay, by, cy, dy];
  let minY = Math.floor(Math.min(ys[0], ys[1], ys[2], ys[3]) + 0.5);
  let maxY = Math.floor(Math.max(ys[0], ys[1], ys[2], ys[3]) + 0.5);
  if (maxY - minY > 400) return;
  ctx.fillStyle = color;
  const P = [[ax, ay], [bx, by], [cx, cy], [dx, dy]];
  for (let y = minY; y <= maxY; y++) {
    const sy = y + 0.5;
    let xl = Infinity, xr = -Infinity;
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = P[i];
      const [x2, y2] = P[(i + 1) % 4];
      if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
        const xx = x1 + ((sy - y1) / (y2 - y1)) * (x2 - x1);
        if (xx < xl) xl = xx;
        if (xx > xr) xr = xx;
      }
    }
    if (xl <= xr) {
      const x0 = Math.round(xl), x1 = Math.round(xr);
      ctx.fillRect(x0, y, Math.max(1, x1 - x0 + 1), 1);
    }
  }
}

// Dithered fill: checkerboard of 1px pixels (phase shifts the pattern).
export function dither(ctx, x, y, w, h, color, density, phase) {
  ctx.fillStyle = color;
  const d = density === undefined ? 0.5 : density;
  const ph = phase || 0;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const v = ((xx + ph + (yy & 1) * 0.5) % 1 + 1) % 1;
      if (v < d) ctx.fillRect(Math.round(x) + xx, Math.round(y) + yy, 1, 1);
    }
  }
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function mod(n, m) { return ((n % m) + m) % m; }
