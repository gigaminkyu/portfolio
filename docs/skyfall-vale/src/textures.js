// Skyfall Vale — procedural canvas textures (zero external assets)
import * as THREE from 'three';
import { hash2, valueNoise2, fbm2, clamp, lerp } from './util.js';

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function finish(canvas, { repeat = [1, 1], srgb = true, aniso = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

// ── grass / ground detail (multiplies terrain vertex colours, mean ≈ 0.86) ──
export function makeGroundDetail() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    // tileable via wrapped noise: sample on a torus-ish by blending
    const n1 = fbm2(x * 0.045, y * 0.045, 4);
    const n2 = valueNoise2((x % s) * 0.21, (y % s) * 0.21);
    const blade = valueNoise2((x * 0.9) % s, (y * 0.12) % s);
    let v = 0.70 + 0.26 * n1 + 0.10 * n2 + 0.07 * blade;
    v = clamp(v, 0, 1) * 255;
    const i = (y * s + x) * 4;
    img.data[i] = v * 0.98; img.data[i + 1] = v; img.data[i + 2] = v * 0.90; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finish(c, { repeat: [46, 46], aniso: 8 });
}

// ── plaster walls ──
export function makePlaster() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#e6dcc6'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 1400; i++) {
    const x = hash2(i, 3) * s, y = hash2(i, 5) * s, r = 2 + hash2(i, 7) * 14;
    const a = 0.03 + hash2(i, 11) * 0.05;
    g.fillStyle = hash2(i, 13) > 0.5 ? `rgba(120,100,70,${a})` : `rgba(255,250,235,${a})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // faint cracks / lower damp
  g.strokeStyle = 'rgba(90,75,55,0.16)'; g.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    let x = hash2(i, 17) * s, y = hash2(i, 19) * s * 0.5;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (hash2(i * 7 + k, 23) - 0.5) * 26; y += hash2(i * 7 + k, 29) * 18; g.lineTo(x, y); }
    g.stroke();
  }
  return finish(c, { repeat: [2, 2] });
}

// ── wood planks (vertical) ──
export function makeWood(base = [104, 72, 44]) {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`; g.fillRect(0, 0, s, s);
  const planks = 6, pw = s / planks;
  for (let p = 0; p < planks; p++) {
    const shade = (hash2(p, 41) - 0.5) * 26;
    g.fillStyle = `rgba(${shade > 0 ? 255 : 0},${shade > 0 ? 240 : 0},${shade > 0 ? 210 : 0},${Math.abs(shade) / 190})`;
    g.fillRect(p * pw, 0, pw, s);
    g.strokeStyle = 'rgba(20,12,6,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(p * pw + 1, 0); g.lineTo(p * pw + 1, s); g.stroke();
    // grain
    for (let k = 0; k < 26; k++) {
      const gx = p * pw + 4 + hash2(p * 31 + k, 43) * (pw - 8);
      g.strokeStyle = `rgba(30,18,8,${0.06 + hash2(k, 47) * 0.10})`;
      g.lineWidth = 1; g.beginPath(); g.moveTo(gx, 0);
      g.bezierCurveTo(gx + 3, s * 0.3, gx - 3, s * 0.6, gx + 1, s); g.stroke();
    }
  }
  return finish(c, { repeat: [1, 1] });
}

// ── slate roof tiles ──
export function makeRoof() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#3d4654'; g.fillRect(0, 0, s, s);
  const rows = 10, cols = 8, rh = s / rows, cw = s / cols;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols + 1; k++) {
      const off = (r % 2) * cw * 0.5;
      const x = k * cw - off, y = r * rh;
      const v = hash2(r * 13 + k, 53);
      const b = 58 + v * 38;
      g.fillStyle = `rgb(${b * 0.86},${b * 0.96},${b * 1.14})`;
      g.fillRect(x + 1, y + 1, cw - 2, rh - 2);
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x + 1, y + 1, cw - 2, 2);
      g.fillStyle = 'rgba(0,0,0,0.30)'; g.fillRect(x + 1, y + rh - 3, cw - 2, 2);
    }
  }
  return finish(c, { repeat: [3, 2] });
}

// ── cobblestone ──
export function makeCobble() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#6e6759'; g.fillRect(0, 0, s, s);
  const n = 7, cell = s / n;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
    const off = (r % 2) * cell * 0.5;
    const cx = k * cell + off + cell * 0.5, cy = r * cell + cell * 0.5;
    const v = 120 + hash2(r * 17 + k, 59) * 55;
    g.fillStyle = `rgb(${v},${v * 0.96},${v * 0.86})`;
    g.beginPath(); g.ellipse(cx, cy, cell * 0.40, cell * 0.36, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(30,26,20,0.5)'; g.lineWidth = 2; g.stroke();
  }
  return finish(c, { repeat: [1, 1] });
}

// ── rock / stone blocks (cliff strata & masonry) ──
export function makeStone(light = 132, warm = 1.0) {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const band = Math.sin((y / s) * Math.PI * 12 + fbm2(x * 0.02, y * 0.02, 3) * 5) * 0.5 + 0.5;
    const n = fbm2(x * 0.035, y * 0.035, 4);
    const crack = Math.abs(fbm2(x * 0.05 + 9, y * 0.012, 3) - 0.5) < 0.02 ? 0.55 : 1;
    let v = (0.62 + 0.26 * n + 0.14 * band) * crack;
    v = clamp(v, 0, 1);
    const i = (y * s + x) * 4;
    img.data[i] = v * light * warm; img.data[i + 1] = v * light * 0.97; img.data[i + 2] = v * light * 0.90; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finish(c, { repeat: [1, 1] });
}

// ── white marble (Skyhold) ──
export function makeMarble() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#e9e5da'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 22; i++) {
    g.strokeStyle = `rgba(150,150,160,${0.10 + hash2(i, 61) * 0.12})`;
    g.lineWidth = 1 + hash2(i, 67) * 1.6;
    let x = hash2(i, 71) * s, y = hash2(i, 73) * s;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (hash2(i * 9 + k, 79) - 0.3) * 70; y += (hash2(i * 9 + k, 83) - 0.5) * 60; g.lineTo(x, y); }
    g.stroke();
  }
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(200,195,180,${hash2(i, 89) * 0.12})`;
    g.fillRect(hash2(i, 97) * s, hash2(i, 101) * s, 2, 2);
  }
  // ashlar lines
  g.strokeStyle = 'rgba(120,118,110,0.22)'; g.lineWidth = 1.5;
  for (let r = 1; r < 5; r++) { g.beginPath(); g.moveTo(0, (r * s) / 5); g.lineTo(s, (r * s) / 5); g.stroke(); }
  return finish(c, { repeat: [1, 1] });
}

// ── glider canvas wing ──
export function makeWingCanvas() {
  const w = 256, h = 128, c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#d8b98c'; g.fillRect(0, 0, w, h);
  // ribs shading
  for (let i = 0; i <= 6; i++) {
    const x = (i / 6) * w;
    const grd = g.createLinearGradient(x - 14, 0, x + 14, 0);
    grd.addColorStop(0, 'rgba(90,60,30,0)'); grd.addColorStop(0.5, 'rgba(90,60,30,0.26)'); grd.addColorStop(1, 'rgba(90,60,30,0)');
    g.fillStyle = grd; g.fillRect(x - 14, 0, 28, h);
  }
  // stitches
  g.strokeStyle = 'rgba(70,45,20,0.35)'; g.setLineDash([5, 4]); g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, h * 0.5); g.lineTo(w, h * 0.5); g.stroke(); g.setLineDash([]);
  // emblem — a small sun-and-feather mark near centre
  g.fillStyle = 'rgba(60,90,150,0.55)';
  g.beginPath(); g.moveTo(w * 0.5, h * 0.22); g.lineTo(w * 0.56, h * 0.5); g.lineTo(w * 0.5, h * 0.78); g.lineTo(w * 0.44, h * 0.5); g.closePath(); g.fill();
  return finish(c, { repeat: [1, 1] });
}

// ── banner / flag ──
export function makeFlag(colA = '#2f5fc4', colB = '#e9eef8') {
  const w = 128, h = 64, c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = colA; g.fillRect(0, 0, w, h);
  g.fillStyle = colB; g.fillRect(0, h - 9, w, 4);
  // simple tower emblem
  g.fillStyle = colB;
  g.beginPath(); g.moveTo(w * 0.5, h * 0.14); g.lineTo(w * 0.62, h * 0.40); g.lineTo(w * 0.57, h * 0.40); g.lineTo(w * 0.57, h * 0.72);
  g.lineTo(w * 0.43, h * 0.72); g.lineTo(w * 0.43, h * 0.40); g.lineTo(w * 0.38, h * 0.40); g.closePath(); g.fill();
  return finish(c);
}

// ── soft radial disc (mist / glow sprite) ──
export function makeSoftDisc(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const c = makeCanvas(size), g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner); grd.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.55)')); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── spark / ember ──
export function makeSpark() {
  const s = 64, c = makeCanvas(s), g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,236,190,0.95)');
  grd.addColorStop(0.6, 'rgba(255,180,90,0.35)'); grd.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── faint rainbow band for waterfall spray ──
export function makeSpraybow() {
  const w = 256, h = 256, c = makeCanvas(w, h), g = c.getContext('2d');
  const cx = w * 0.5, cy = h * 1.05;
  const cols = ['rgba(255,80,80,0.55)', 'rgba(255,170,70,0.5)', 'rgba(255,240,120,0.45)', 'rgba(120,230,140,0.42)', 'rgba(100,180,255,0.42)', 'rgba(150,120,255,0.40)'];
  for (let i = 0; i < cols.length; i++) {
    const r0 = 150 + i * 9, r1 = r0 + 9;
    g.strokeStyle = cols[i]; g.lineWidth = 9;
    g.beginPath(); g.arc(cx, cy, (r0 + r1) / 2, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
  }
  // soften with blur-ish alpha: draw overlay
  g.globalCompositeOperation = 'destination-in';
  const grd = g.createRadialGradient(cx, cy, 140, cx, cy, 220);
  grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── window glow (warm leaded-glass) ──
export function makeWindowGlow() {
  const s = 64, c = makeCanvas(s), g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, s);
  grd.addColorStop(0, '#ffe8a8'); grd.addColorStop(1, '#f2a444');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(40,24,10,0.85)'; g.lineWidth = 4;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  return finish(c);
}

// ── straw / hay ──
export function makeStraw() {
  const s = 128, c = makeCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#c9a34e'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 360; i++) {
    const x = hash2(i, 103) * s, y = hash2(i, 107) * s;
    g.strokeStyle = hash2(i, 109) > 0.5 ? 'rgba(90,64,20,0.35)' : 'rgba(255,224,140,0.35)';
    g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hash2(i, 113) - 0.5) * 5, y + 14); g.stroke();
  }
  return finish(c, { repeat: [2, 1] });
}
