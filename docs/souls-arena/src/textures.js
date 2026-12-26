// Every texture in Souls Arena is drawn at runtime on a <canvas>.
// Zero image files, zero external assets. MIT-licensed Three.js is the only dependency.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, TAU } from './util.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function finalize(canvas, { repeat = [1, 1], srgb = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** Per-pixel value noise over the whole canvas (cheap grain). */
function addGrain(ctx, w, h, rng, amp = 14) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const n = (rng() - 0.5) * 2 * amp;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 1.15));
  }
  ctx.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------- stone floor
export function floorTexture() {
  const S = 512, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(1337);
  x.fillStyle = '#2a2e39'; x.fillRect(0, 0, S, S);
  const rows = 4, cols = 4, rh = S / rows, cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let k = -1; k <= cols; k++) {
      const cx = k * cw + off, cy = r * rh;
      const v = 52 + Math.floor(rng() * 22);
      const tint = rng() * 8;
      x.fillStyle = `rgb(${v + 4},${v + 7},${v + 17 + tint})`;
      x.fillRect(cx + 2, cy + 2, cw - 4, rh - 4);
      // bevel: light top edge, dark bottom edge
      x.fillStyle = 'rgba(210,220,240,0.07)'; x.fillRect(cx + 2, cy + 2, cw - 4, 2);
      x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(cx + 2, cy + rh - 5, cw - 4, 3);
      // chisel marks
      x.strokeStyle = 'rgba(0,0,0,0.13)'; x.lineWidth = 1;
      for (let m = 0; m < 5; m++) {
        const mx = cx + 8 + rng() * (cw - 16), my = cy + 8 + rng() * (rh - 16);
        x.beginPath(); x.moveTo(mx, my); x.lineTo(mx + (rng() - 0.5) * 34, my + (rng() - 0.5) * 12); x.stroke();
      }
    }
  }
  // mortar gaps
  x.strokeStyle = '#0d0f15'; x.lineWidth = 4;
  for (let r = 0; r <= rows; r++) { x.beginPath(); x.moveTo(0, r * rh); x.lineTo(S, r * rh); x.stroke(); }
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let k = 0; k <= cols; k++) {
      x.beginPath(); x.moveTo(k * cw + off, r * rh); x.lineTo(k * cw + off, (r + 1) * rh); x.stroke();
    }
  }
  // hairline cracks
  x.strokeStyle = 'rgba(5,6,10,0.55)'; x.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) {
    let px = rng() * S, py = rng() * S, ang = rng() * TAU;
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < 8; s++) { ang += (rng() - 0.5) * 1.1; px += Math.cos(ang) * 14; py += Math.sin(ang) * 14; x.lineTo(px, py); }
    x.stroke();
  }
  addGrain(x, S, S, rng, 11);
  // darker worn edges so tiles read at distance
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return finalize(c, { repeat: [7, 7] });
}

// ---------------------------------------------------------------- wall masonry
export function wallTexture() {
  const S = 512, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(9001);
  x.fillStyle = '#171a22'; x.fillRect(0, 0, S, S);
  const rows = 6, rh = S / rows;
  for (let r = 0; r < rows; r++) {
    let cx = -(r % 2) * 40;
    while (cx < S) {
      const bw = 70 + Math.floor(rng() * 70);
      const v = 40 + Math.floor(rng() * 20);
      x.fillStyle = `rgb(${v + 2},${v + 5},${v + 13})`;
      x.fillRect(cx + 2, r * rh + 2, bw - 4, rh - 4);
      x.fillStyle = 'rgba(190,205,235,0.06)'; x.fillRect(cx + 2, r * rh + 2, bw - 4, 3);
      x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(cx + 2, r * rh + rh - 5, bw - 4, 3);
      // chipped corners
      if (rng() < 0.5) {
        x.fillStyle = 'rgba(8,10,14,0.55)';
        x.beginPath(); x.arc(cx + bw - 3, r * rh + 3, 7 + rng() * 8, 0, TAU); x.fill();
      }
      cx += bw;
    }
  }
  // grime streaks running down
  for (let i = 0; i < 26; i++) {
    const sx = rng() * S, sy = rng() * S * 0.6;
    const g = x.createLinearGradient(0, sy, 0, sy + 90 + rng() * 120);
    g.addColorStop(0, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(sx, sy, 3 + rng() * 7, 150 + rng() * 120);
  }
  addGrain(x, S, S, rng, 12);
  return finalize(c, { repeat: [10, 1.4] });
}

// ---------------------------------------------------------------- pillar shaft
export function pillarTexture() {
  const W = 256, H = 512, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(4242);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#4a5264'); g.addColorStop(0.5, '#3f4656'); g.addColorStop(1, '#343a48');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // fluted vertical striations
  for (let i = 0; i < 30; i++) {
    const sx = rng() * W;
    x.strokeStyle = rng() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(200,212,235,0.07)';
    x.lineWidth = 1 + rng() * 2;
    x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx + (rng() - 0.5) * 6, H); x.stroke();
  }
  // carved bands with a hairline of old gold
  const bands = [54, 168, 322, 446];
  for (const by of bands) {
    x.fillStyle = 'rgba(8,10,15,0.55)'; x.fillRect(0, by, W, 7);
    x.fillStyle = 'rgba(214,186,120,0.5)'; x.fillRect(0, by + 7, W, 2);
    x.fillStyle = 'rgba(220,230,250,0.08)'; x.fillRect(0, by - 2, W, 2);
  }
  // block seams (ashlar joints)
  for (let r = 0; r < 5; r++) {
    const y = r * (H / 5) + 20;
    x.fillStyle = 'rgba(5,7,10,0.45)'; x.fillRect(0, y, W, 3);
  }
  // weather wear
  for (let i = 0; i < 18; i++) {
    const px = rng() * W, py = rng() * H, pr = 12 + rng() * 30;
    const rg = x.createRadialGradient(px, py, 0, px, py, pr);
    rg.addColorStop(0, 'rgba(0,0,0,0.28)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = rg; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  addGrain(x, W, H, rng, 13);
  return finalize(c, { repeat: [1, 1] });
}

// ---------------------------------------------------------------- kintsugi cracks
/** Gold seams on transparent ground. Shown over a pillar once it has taken a hit. */
export function crackTexture(seed = 77) {
  const W = 256, H = 512, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(seed);
  x.clearRect(0, 0, W, H);
  x.lineCap = 'round'; x.lineJoin = 'round';
  function vein(sx, sy, len, width, hue) {
    let px = sx, py = sy, ang = -0.35 + rng() * 0.7 + Math.PI / 2;
    const pts = [[px, py]];
    for (let i = 0; i < len; i++) {
      ang += (rng() - 0.5) * 0.96;
      // bias toward moving down the shaft
      ang = ang * 0.86 + (Math.PI / 2 + (rng() - 0.5) * 1.3) * 0.14;
      px += Math.cos(ang) * 10; py += Math.sin(ang) * 12;
      if (px < 4) px = 4 + rng() * 6; if (px > W - 4) px = W - 4 - rng() * 6;
      pts.push([px, py]);
      if (rng() < 0.22 && width > 1.4) vein(px, py, Math.max(2, (len - i) >> 1), width * 0.55, hue);
    }
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]);
    x.shadowColor = hue; x.shadowBlur = 14;
    x.strokeStyle = hue; x.lineWidth = width + 2.4; x.globalAlpha = 0.55; x.stroke();
    x.strokeStyle = '#ffe2a1'; x.lineWidth = width; x.globalAlpha = 1; x.shadowBlur = 4; x.stroke();
  }
  vein(48, 30, 26, 4.6, '#ffae3f');
  vein(196, 60, 22, 3.8, '#ff8f2e');
  vein(120, 210, 18, 3.4, '#ffc25a');
  vein(30, 300, 14, 2.6, '#ff9a35');
  vein(214, 360, 12, 2.4, '#ffb44a');
  x.globalAlpha = 1; x.shadowBlur = 0;
  return finalize(c, { srgb: true });
}

// ---------------------------------------------------------------- centre seal
export function sealTexture() {
  const S = 1024, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(2026);
  x.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  const gold = (a) => `rgba(214,178,102,${a})`;
  // concentric broken rings
  const rings = [470, 440, 392, 330, 214, 150];
  rings.forEach((r, i) => {
    x.beginPath();
    const gapA = rng() * TAU, gap = 0.1 + rng() * 0.25;
    x.arc(cx, cy, r, gapA + gap / 2, gapA + TAU - gap / 2);
    x.strokeStyle = gold(i < 3 ? 0.85 : 0.55); x.lineWidth = i === 0 ? 4 : i < 3 ? 2 : 2.5; x.stroke();
  });
  // rune ticks between ring 2 and 3
  const N = 48;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    const r0 = 398, r1 = 436;
    x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    x.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    x.strokeStyle = gold(0.55 + rng() * 0.35); x.lineWidth = i % 4 === 0 ? 4 : 1.5; x.stroke();
  }
  // glyphs around the 330 ring (stacked strokes, abstract, not readable text)
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU + 0.07;
    x.save();
    x.translate(cx + Math.cos(a) * 358, cy + Math.sin(a) * 358);
    x.rotate(a + Math.PI / 2);
    x.strokeStyle = gold(0.8); x.lineWidth = 2.5;
    x.beginPath();
    x.moveTo(-9, -11); x.lineTo(-9, 11);
    x.moveTo(-9, -5); x.lineTo(8, -9);
    x.moveTo(-9, 6); x.lineTo(7, 9);
    if (i % 3 === 0) { x.moveTo(2, -11); x.lineTo(2, 11); }
    x.stroke();
    x.restore();
  }
  // inner star / spokes
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    x.beginPath(); x.moveTo(cx + Math.cos(a) * 150, cy + Math.sin(a) * 150);
    x.lineTo(cx + Math.cos(a) * 330, cy + Math.sin(a) * 330);
    x.strokeStyle = gold(0.22); x.lineWidth = 2; x.stroke();
  }
  // central sigil: diamond + vertical sword line
  x.strokeStyle = gold(0.9); x.lineWidth = 4;
  x.beginPath(); x.moveTo(cx, cy - 108); x.lineTo(cx + 74, cy); x.lineTo(cx, cy + 108); x.lineTo(cx - 74, cy); x.closePath(); x.stroke();
  x.beginPath(); x.moveTo(cx, cy - 66); x.lineTo(cx, cy + 66); x.stroke();
  x.beginPath(); x.moveTo(cx - 34, cy - 16); x.lineTo(cx + 34, cy - 16); x.stroke();
  // kintsugi cracks running out from the centre
  x.lineCap = 'round';
  for (let k = 0; k < 7; k++) {
    let a = rng() * TAU, r = 90;
    let px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    x.beginPath(); x.moveTo(px, py);
    const steps = 9 + Math.floor(rng() * 8);
    for (let s = 0; s < steps; s++) {
      a += (rng() - 0.5) * 0.5; r += 18 + rng() * 20;
      px = cx + Math.cos(a) * r; py = cy + Math.sin(a) * r;
      x.lineTo(px, py);
    }
    x.strokeStyle = gold(0.55 + rng() * 0.3); x.lineWidth = 2 + rng() * 2.5;
    x.shadowColor = 'rgba(255,180,70,0.8)'; x.shadowBlur = 8; x.stroke(); x.shadowBlur = 0;
  }
  // wear: punch soft holes so the seal looks ancient
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 60; i++) {
    const a = rng() * TAU, r = 40 + rng() * 440;
    const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    const pr = 8 + rng() * 26;
    const rg = x.createRadialGradient(px, py, 0, px, py, pr);
    rg.addColorStop(0, 'rgba(0,0,0,0.85)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = rg; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  x.globalCompositeOperation = 'source-over';
  return finalize(c, { repeat: [1, 1] });
}

// ---------------------------------------------------------------- scorch decal
export function scorchTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(313);
  x.clearRect(0, 0, S, S);
  const blobs = 34;
  for (let i = 0; i < blobs; i++) {
    const a = rng() * TAU, r = Math.pow(rng(), 0.7) * S * 0.33;
    const px = S / 2 + Math.cos(a) * r, py = S / 2 + Math.sin(a) * r;
    const pr = 18 + rng() * 42;
    const rg = x.createRadialGradient(px, py, 0, px, py, pr);
    rg.addColorStop(0, 'rgba(6,5,4,0.30)'); rg.addColorStop(0.6, 'rgba(10,8,6,0.14)'); rg.addColorStop(1, 'rgba(10,8,6,0)');
    x.fillStyle = rg; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  // soot ring
  x.strokeStyle = 'rgba(5,4,3,0.35)'; x.lineWidth = 10; x.filter = 'blur(6px)';
  x.beginPath(); x.arc(S / 2, S / 2, S * 0.36, 0, TAU); x.stroke();
  x.filter = 'none';
  return finalize(c, { repeat: [1, 1] });
}

// ---------------------------------------------------------------- sprite sheets
export function glowTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function flameTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  // teardrop flame body
  x.save();
  x.shadowColor = 'rgba(255,120,30,0.9)'; x.shadowBlur = 16;
  x.beginPath();
  x.moveTo(64, 8);
  x.bezierCurveTo(88, 44, 108, 70, 104, 92);
  x.bezierCurveTo(100, 114, 80, 122, 64, 122);
  x.bezierCurveTo(48, 122, 28, 114, 24, 92);
  x.bezierCurveTo(20, 70, 40, 44, 64, 8);
  x.closePath();
  const g = x.createRadialGradient(64, 98, 4, 64, 80, 66);
  g.addColorStop(0, 'rgba(255,250,210,1)');
  g.addColorStop(0.28, 'rgba(255,214,110,0.95)');
  g.addColorStop(0.6, 'rgba(255,126,32,0.8)');
  g.addColorStop(1, 'rgba(190,40,6,0.0)');
  x.fillStyle = g; x.fill();
  x.restore();
  // inner core
  const g2 = x.createRadialGradient(64, 98, 0, 64, 92, 34);
  g2.addColorStop(0, 'rgba(255,255,240,0.95)');
  g2.addColorStop(0.5, 'rgba(255,220,120,0.5)');
  g2.addColorStop(1, 'rgba(255,160,60,0)');
  x.fillStyle = g2; x.beginPath(); x.ellipse(64, 96, 22, 26, 0, 0, TAU); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function smokeTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(55);
  x.clearRect(0, 0, S, S);
  for (let i = 0; i < 12; i++) {
    const a = rng() * TAU, r = rng() * 26;
    const px = S / 2 + Math.cos(a) * r, py = S / 2 + Math.sin(a) * r, pr = 20 + rng() * 22;
    const g = x.createRadialGradient(px, py, 0, px, py, pr);
    g.addColorStop(0, 'rgba(255,255,255,0.34)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function sparkTexture() {
  const S = 64, c = makeCanvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,240,190,0.95)');
  g.addColorStop(0.5, 'rgba(255,170,70,0.45)');
  g.addColorStop(1, 'rgba(255,120,30,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function ringTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  x.strokeStyle = 'rgba(255,255,255,0.95)'; x.lineWidth = 5;
  x.shadowColor = 'rgba(255,230,170,0.9)'; x.shadowBlur = 8;
  x.beginPath(); x.arc(S / 2, S / 2, 44, 0, TAU); x.stroke();
  // four ticks
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    x.beginPath();
    x.moveTo(S / 2 + Math.cos(a) * 52, S / 2 + Math.sin(a) * 52);
    x.lineTo(S / 2 + Math.cos(a) * 62, S / 2 + Math.sin(a) * 62);
    x.lineWidth = 4; x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Afterimage: vertical soft oval silhouette used for roll ghosts. */
export function ghostTexture() {
  const W = 64, H = 128, c = makeCanvas(W, H), x = c.getContext('2d');
  const g = x.createRadialGradient(W / 2, H / 2, 2, W / 2, H / 2, H / 2);
  g.addColorStop(0, 'rgba(232,224,200,0.85)');
  g.addColorStop(0.55, 'rgba(232,224,200,0.32)');
  g.addColorStop(1, 'rgba(232,224,200,0)');
  x.fillStyle = g;
  x.beginPath(); x.ellipse(W / 2, H / 2, W * 0.36, H * 0.46, 0, 0, TAU); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- wood & iron
export function woodTexture() {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(808);
  x.fillStyle = '#4a3220'; x.fillRect(0, 0, S, S);
  const planks = 4;
  for (let i = 0; i < planks; i++) {
    const px = i * (S / planks);
    const v = 58 + Math.floor(rng() * 22);
    x.fillStyle = `rgb(${v + 22},${v - 4},${v - 24})`;
    x.fillRect(px + 1, 0, S / planks - 2, S);
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(px, 0, 2, S);
    x.strokeStyle = 'rgba(20,10,4,0.35)'; x.lineWidth = 1;
    for (let k = 0; k < 7; k++) {
      const gx = px + 4 + rng() * (S / planks - 8);
      x.beginPath(); x.moveTo(gx, rng() * S); x.lineTo(gx + (rng() - 0.5) * 4, rng() * S); x.stroke();
    }
  }
  // iron bands
  for (const by of [22, 96]) {
    x.fillStyle = '#2a2d33'; x.fillRect(0, by, S, 12);
    x.fillStyle = 'rgba(200,210,225,0.14)'; x.fillRect(0, by, S, 2);
    x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(0, by + 10, S, 2);
    for (let n = 8; n < S; n += 24) { x.fillStyle = '#6a6e76'; x.beginPath(); x.arc(n, by + 6, 1.8, 0, TAU); x.fill(); }
  }
  addGrain(x, S, S, rng, 10);
  return finalize(c, { repeat: [1, 1] });
}

export function barrelTexture() {
  const W = 128, H = 128, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(909);
  x.fillStyle = '#46301f'; x.fillRect(0, 0, W, H);
  const staves = 8;
  for (let i = 0; i < staves; i++) {
    const px = i * (W / staves);
    const v = 52 + Math.floor(rng() * 24);
    x.fillStyle = `rgb(${v + 24},${v - 2},${v - 22})`;
    x.fillRect(px + 1, 0, W / staves - 2, H);
    x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(px, 0, 2, H);
  }
  for (const by of [14, 96]) {
    x.fillStyle = '#26292f'; x.fillRect(0, by, W, 12);
    x.fillStyle = 'rgba(205,215,230,0.16)'; x.fillRect(0, by, W, 2);
  }
  addGrain(x, W, H, rng, 10);
  return finalize(c, { repeat: [1, 1] });
}

// ---------------------------------------------------------------- charge lane & slash
/** Warning lane drawn on the floor in front of a charging boss (texture repeats along length). */
export function laneTexture() {
  const W = 128, H = 256, c = makeCanvas(W, H), x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,60,30,0.05)'); g.addColorStop(0.7, 'rgba(255,70,35,0.20)'); g.addColorStop(1, 'rgba(255,110,50,0.34)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,92,52,0.9)'; x.fillRect(0, 0, 5, H); x.fillRect(W - 5, 0, 5, H);
  // chevrons
  x.strokeStyle = 'rgba(255,166,110,0.85)'; x.lineWidth = 6; x.lineCap = 'square';
  for (let y = 30; y < H; y += 56) {
    x.beginPath(); x.moveTo(28, y); x.lineTo(W / 2, y + 26); x.lineTo(W - 28, y); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

/** Sword arc: a brushy crescent in the top half of the texture (= +Z forward once laid flat). */
export function slashTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(606);
  x.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  // layered arcs with soft alpha — wide faint outer, bright inner
  const layers = [
    { r: 116, w: 22, a: 0.28 }, { r: 102, w: 18, a: 0.5 }, { r: 90, w: 10, a: 0.95 }, { r: 78, w: 4, a: 0.6 },
  ];
  for (const L of layers) {
    x.beginPath();
    x.arc(cx, cy, L.r, Math.PI * 1.08, Math.PI * 1.92);
    x.strokeStyle = `rgba(255,244,220,${L.a})`;
    x.lineWidth = L.w; x.lineCap = 'round';
    x.shadowColor = 'rgba(255,220,150,0.9)'; x.shadowBlur = 14;
    x.stroke();
  }
  // trailing streaks
  for (let i = 0; i < 5; i++) {
    const a0 = Math.PI * (1.12 + rng() * 0.16), a1 = Math.PI * (1.82 + rng() * 0.08);
    x.beginPath(); x.arc(cx, cy, 70 + rng() * 40, a0, a1);
    x.strokeStyle = 'rgba(255,250,235,0.35)'; x.lineWidth = 1.5 + rng() * 2; x.shadowBlur = 6; x.stroke();
  }
  x.shadowBlur = 0;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- moon & sky
export function moonTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(12);
  x.clearRect(0, 0, S, S);
  // halo
  const halo = x.createRadialGradient(S / 2, S / 2, 30, S / 2, S / 2, S / 2);
  halo.addColorStop(0, 'rgba(220,228,255,0.55)');
  halo.addColorStop(0.35, 'rgba(170,190,235,0.22)');
  halo.addColorStop(1, 'rgba(120,140,200,0)');
  x.fillStyle = halo; x.fillRect(0, 0, S, S);
  // disc
  x.save();
  x.beginPath(); x.arc(S / 2, S / 2, S * 0.2, 0, TAU); x.clip();
  const disc = x.createRadialGradient(S * 0.44, S * 0.44, 4, S / 2, S / 2, S * 0.2);
  disc.addColorStop(0, '#f6f2e2'); disc.addColorStop(0.7, '#cfd4dc'); disc.addColorStop(1, '#9aa4b8');
  x.fillStyle = disc; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 25; i++) {
    const px = S / 2 + (rng() - 0.5) * S * 0.34, py = S / 2 + (rng() - 0.5) * S * 0.34, pr = 2 + rng() * 10;
    x.fillStyle = `rgba(70,80,100,${0.08 + rng() * 0.12})`;
    x.beginPath(); x.arc(px, py, pr, 0, TAU); x.fill();
  }
  x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function clothTexture() {
  const W = 128, H = 256, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(150);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5e1c1c'); g.addColorStop(0.65, '#4a1515'); g.addColorStop(1, '#2a0d0d');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // gold border seams
  x.fillStyle = 'rgba(206,170,96,0.7)'; x.fillRect(0, 0, W, 5); x.fillRect(0, 0, 5, H); x.fillRect(W - 5, 0, 5, H);
  // ragged hem
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 16; i++) {
    const px = rng() * W, ph = 12 + rng() * 26;
    x.beginPath(); x.moveTo(px - 5, H); x.lineTo(px + 5, H); x.lineTo(px + (rng() - 0.5) * 8, H - ph); x.closePath(); x.fill();
  }
  x.globalCompositeOperation = 'source-over';
  // weave lines
  x.strokeStyle = 'rgba(0,0,0,0.14)'; x.lineWidth = 1;
  for (let i = 0; i < 14; i++) { const yy = rng() * H; x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy + (rng() - 0.5) * 8); x.stroke(); }
  return finalize(c, { repeat: [1, 1] });
}
