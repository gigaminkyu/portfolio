// TALISMAN: ASHES OF JOSEON — procedural canvas textures (zero external art)
import * as THREE from 'three';
import { hash2, fbm2, clamp, lerp } from './util.js';

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(canvas, { repeat = [1, 1], srgb = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

// ── glow / spark sprites ──
export function makeSpark() {
  const s = 64, c = makeCanvas(s), g = c.getContext('2d');
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeGlow(size = 128, core = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const c = makeCanvas(size), g = c.getContext('2d');
  const r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, core);
  gr.addColorStop(0.35, mid);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeSmoke() {
  const s = 128, c = makeCanvas(s), g = c.getContext('2d');
  const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (x - s / 2) / (s / 2), dy = (y - s / 2) / (s / 2);
    const r = Math.hypot(dx, dy);
    const n = fbm2(x * 0.045 + 3.1, y * 0.045 + 7.7, 4);
    let a = clamp(1 - r, 0, 1);
    a = a * a * clamp(n * 1.9 - 0.45, 0, 1);
    const i = (y * s + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeMoon() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  const r = s / 2;
  const gr = g.createRadialGradient(r * 0.86, r * 0.86, r * 0.08, r, r, r * 0.96);
  gr.addColorStop(0, '#fbfdff');
  gr.addColorStop(0.55, '#dfe6ff');
  gr.addColorStop(0.86, '#aeb9e0');
  gr.addColorStop(1, '#7f8bb8');
  g.beginPath(); g.arc(r, r, r * 0.88, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
  // maria blotches
  g.save(); g.beginPath(); g.arc(r, r, r * 0.88, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 26; i++) {
    const a = hash2(i, 3) * Math.PI * 2, d = hash2(i, 5) * r * 0.78;
    const x = r + Math.cos(a) * d, y = r + Math.sin(a) * d, rr = 8 + hash2(i, 7) * 32;
    g.fillStyle = `rgba(120,134,180,${0.05 + hash2(i, 9) * 0.13})`;
    g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  return new THREE.CanvasTexture(c);
}

// ── yellow paper talisman with red brush seal-script (abstract strokes, not real script) ──
export function makeTalisman(seed = 1) {
  const w = 128, h = 256, c = makeCanvas(w, h), g = c.getContext('2d');
  // paper
  g.fillStyle = '#e6c24a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) {
    const x = hash2(i, 11 + seed) * w, y = hash2(i, 13 + seed) * h;
    g.fillStyle = hash2(i, 17 + seed) > 0.5 ? 'rgba(255,238,170,0.10)' : 'rgba(120,84,10,0.10)';
    g.fillRect(x, y, 2 + hash2(i, 19) * 8, 1.4);
  }
  // border + header ticks
  g.strokeStyle = '#b0261e'; g.lineWidth = 4;
  g.strokeRect(7, 7, w - 14, h - 14);
  g.lineWidth = 2; g.strokeRect(14, 14, w - 28, h - 28);
  // three pseudo seal glyphs drawn with brush bars and hooks
  g.strokeStyle = '#c01f1c'; g.lineCap = 'round';
  const cells = [50, 128, 206];
  for (let ci = 0; ci < 3; ci++) {
    const cx = w / 2, cy = cells[ci];
    g.lineWidth = 7;
    const k = seed * 31 + ci * 17;
    const n = 3 + Math.floor(hash2(k, 3) * 3);
    for (let i = 0; i < n; i++) {
      const kind = Math.floor(hash2(k + i, 5) * 4);
      const ox = (hash2(k + i, 7) - 0.5) * 46, oy = (hash2(k + i, 9) - 0.5) * 42;
      g.beginPath();
      if (kind === 0) { g.moveTo(cx + ox - 22, cy + oy); g.lineTo(cx + ox + 22, cy + oy); }
      else if (kind === 1) { g.moveTo(cx + ox, cy + oy - 20); g.lineTo(cx + ox, cy + oy + 20); }
      else if (kind === 2) { g.moveTo(cx + ox - 20, cy + oy - 16); g.lineTo(cx + ox - 20, cy + oy + 16); g.lineTo(cx + ox + 20, cy + oy + 16); }
      else { g.arc(cx + ox, cy + oy, 14, 0.4, 4.6); }
      g.stroke();
    }
    // circle seal accent
    g.lineWidth = 4;
    g.beginPath(); g.arc(cx, cy, 32, 0, Math.PI * 2); g.stroke();
  }
  // bottom flourish
  g.lineWidth = 5; g.beginPath(); g.moveTo(34, 238); g.quadraticCurveTo(64, 224, 94, 238); g.stroke();
  return tex(c);
}

// ── large crimson ritual seal circle for the altar top (bagua-style trigrams + spiral) ──
export function makeSealCircle(size = 1024) {
  const c = makeCanvas(size), g = c.getContext('2d');
  const r = size / 2;
  g.clearRect(0, 0, size, size);
  g.translate(r, r);
  g.strokeStyle = '#ff3344'; g.fillStyle = '#ff3344';
  g.shadowColor = '#ff1a2c'; g.shadowBlur = size * 0.02;
  g.lineCap = 'round';
  const ring = (rad, lw, alpha = 1) => { g.globalAlpha = alpha; g.lineWidth = lw; g.beginPath(); g.arc(0, 0, rad, 0, Math.PI * 2); g.stroke(); };
  ring(r * 0.94, 10, 0.95); ring(r * 0.90, 4, 0.7); ring(r * 0.66, 7, 0.9); ring(r * 0.44, 5, 0.8); ring(r * 0.24, 6, 0.9); ring(r * 0.10, 4, 0.9);
  // 8 trigrams around the mid band (3 bars, solid or broken)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.save(); g.rotate(a);
    const bits = (['111', '011', '101', '001', '110', '010', '100', '000'][i]);
    for (let b = 0; b < 3; b++) {
      const rr = r * (0.71 + b * 0.065);
      g.lineWidth = 13;
      g.globalAlpha = 0.95;
      g.beginPath();
      if (bits[b] === '1') { g.moveTo(-r * 0.085, -rr); g.lineTo(r * 0.085, -rr); }
      else { g.moveTo(-r * 0.085, -rr); g.lineTo(-r * 0.022, -rr); g.moveTo(r * 0.022, -rr); g.lineTo(r * 0.085, -rr); }
      g.stroke();
    }
    g.restore();
  }
  // 16 outer ticks
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    g.lineWidth = i % 2 ? 4 : 7; g.globalAlpha = 0.8;
    g.beginPath(); g.moveTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78); g.lineTo(Math.cos(a) * (i % 2 ? r * 0.86 : r * 0.89), Math.sin(a) * (i % 2 ? r * 0.86 : r * 0.89)); g.stroke();
  }
  // inner hexagram + spiral
  g.globalAlpha = 0.9; g.lineWidth = 6;
  for (let i = 0; i < 2; i++) {
    g.beginPath();
    for (let k = 0; k <= 3; k++) {
      const a = (i * 3 + k * 3) / 6 * Math.PI * 2 * 2 - Math.PI / 2;
      const x = Math.cos(a + i * Math.PI / 3) * r * 0.42, y = Math.sin(a + i * Math.PI / 3) * r * 0.42;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.beginPath();
  for (let t = 0; t <= 90; t++) {
    const a = t * 0.16, rad = r * (0.02 + 0.24 * (t / 90));
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    if (t === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
  g.fillStyle = '#ff3344'; g.beginPath(); g.arc(0, 0, r * 0.03, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ── red leaf (alpha shape) for confetti / ambient falling leaves ──
export function makeLeafTex(color = '#c8201c') {
  const s = 64, c = makeCanvas(s), g = c.getContext('2d');
  g.clearRect(0, 0, s, s);
  g.translate(s / 2, s / 2);
  g.fillStyle = color;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.62;
    g.save(); g.rotate(a);
    g.beginPath(); g.ellipse(0, -13, 5.5, 15, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  g.fillStyle = 'rgba(60,10,8,0.55)';
  g.fillRect(-1.2, -6, 2.4, 20);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── white leaf silhouette to tint with instance colors ──
export function makeLeafMask() {
  const s = 64, c = makeCanvas(s), g = c.getContext('2d');
  g.clearRect(0, 0, s, s);
  g.translate(s / 2, s / 2);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.62;
    g.save(); g.rotate(a);
    g.beginPath(); g.ellipse(0, -13, 5.5, 15, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── cheongsachorong silk lantern: red upper half, blue lower half, lattice ribs ──
export function makeLanternTex() {
  const w = 128, h = 128, c = makeCanvas(w, h), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0.0, '#ff5a3c');
  gr.addColorStop(0.10, '#ff2c34');
  gr.addColorStop(0.46, '#ff2438');
  gr.addColorStop(0.52, '#8f6fe8');
  gr.addColorStop(0.60, '#3452ff');
  gr.addColorStop(0.92, '#2a3fd0');
  gr.addColorStop(1.0, '#1d2a8a');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // ribs
  for (let i = 0; i <= 8; i++) {
    g.fillStyle = 'rgba(30,8,8,0.55)';
    g.fillRect(i * (w / 8) - 1.5, 0, 3, h);
  }
  g.fillStyle = 'rgba(255,225,150,0.85)';
  g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
  g.fillStyle = 'rgba(20,10,10,0.7)';
  g.fillRect(0, h / 2 - 2, w, 4);
  return tex(c);
}

// ── carved jangseung face (wood totem front) ──
export function makeTotemTex() {
  const s = 256, c = makeCanvas(s), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, s);
  gr.addColorStop(0, '#5a412a'); gr.addColorStop(0.5, '#6b4c30'); gr.addColorStop(1, '#3c2a1a');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 500; i++) {
    const x = hash2(i, 3) * s, y = hash2(i, 5) * s;
    g.strokeStyle = `rgba(${hash2(i, 7) > 0.5 ? '30,18,10' : '160,120,80'},${0.05 + hash2(i, 9) * 0.12})`;
    g.lineWidth = 1 + hash2(i, 11) * 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hash2(i, 13) - 0.5) * 6, y + 14 + hash2(i, 15) * 40); g.stroke();
  }
  // brows / eyes / nose / mouth carved
  g.strokeStyle = 'rgba(20,10,6,0.85)'; g.lineWidth = 12; g.lineCap = 'round';
  g.beginPath(); g.moveTo(48, 84); g.quadraticCurveTo(82, 62, 112, 84); g.stroke();
  g.beginPath(); g.moveTo(208, 84); g.quadraticCurveTo(174, 62, 144, 84); g.stroke();
  g.fillStyle = '#120a06';
  g.beginPath(); g.arc(76, 104, 17, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(180, 104, 17, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#d9a03a';
  g.beginPath(); g.arc(76, 104, 6, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(180, 104, 6, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(20,10,6,0.8)';
  g.beginPath(); g.moveTo(128, 110); g.lineTo(100, 166); g.lineTo(156, 166); g.closePath(); g.fill();
  g.fillStyle = '#150905';
  g.beginPath(); g.ellipse(128, 204, 56, 20, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e8dfc8';
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(84 + i * 22, 190); g.lineTo(94 + i * 22, 190); g.lineTo(89 + i * 22, 214); g.closePath(); g.fill(); }
  return tex(c);
}

// ── soft vertical gradient for light pillars ──
export function makeBeamTex() {
  const w = 16, h = 128, c = makeCanvas(w, h), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.5)');
  gr.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── fire flame sprite — a ragged, layered tongue: ember-red rim, orange body, hot amber core ──
// (fbm-warped silhouette so the tip licks and breaks instead of reading as one smooth teardrop)
export function makeFlame() {
  const w = 64, h = 128, c = makeCanvas(w, h), g = c.getContext('2d');
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = 1 - y / (h - 1);                 // 0 at the base (bottom row) → 1 at the tip
    for (let x = 0; x < w; x++) {
      const u = (x / (w - 1)) * 2 - 1;         // -1 .. 1 across the sprite
      const n = fbm2(x * 0.10 + 11.3, y * 0.085 + 4.7, 3);
      const n2 = fbm2(x * 0.24 + 3.1, y * 0.16 + 9.2, 2);
      // ragged silhouette: widest at the coal bed, tapering with a slow sway + licking notches
      const sway = Math.sin(v * 5.2 + 0.7) * 0.20 * v + Math.sin(v * 10.5) * 0.06 * v;
      const half = 0.07 + Math.pow(Math.max(0, 1 - v), 0.60) * (0.62 - 0.18 * Math.abs(Math.sin(v * 3.3 + 0.4)));
      const wob = (n2 - 0.5) * 0.36 * (0.30 + 0.70 * v);
      let body = clamp(1.0 - Math.abs(u - sway - wob) / Math.max(0.02, half), 0, 1);
      body = Math.pow(body, 0.85);
      body *= (0.55 + 0.45 * clamp(v * 12.0, 0, 1)) * (0.62 + 0.62 * n);
      body = clamp(body, 0, 1);
      // hot inner core hugging the base
      let core = clamp(1.0 - Math.abs(u - sway * 0.75) / Math.max(0.03, half * 0.44), 0, 1);
      core = Math.pow(core, 1.5) * clamp((1 - v) * 3.0, 0, 1) * (0.65 + 0.55 * n);
      core = clamp(core, 0, 1);
      // colour ramp: deep ember rim → orange → amber → pale hot core
      const k1 = clamp(body * 1.3, 0, 1);
      const gg = lerp(0.22, 0.62, k1) + (0.86 - 0.62) * core;
      const bb = lerp(0.015, 0.14, clamp(body * 1.3 - 0.3, 0, 1)) + (0.48 - 0.14) * core;
      const a = clamp(body * 0.90 + core * 0.45, 0, 1);
      const i = (y * w + x) * 4;
      img.data[i] = 255; img.data[i + 1] = Math.round(clamp(gg, 0, 1) * 255); img.data[i + 2] = Math.round(clamp(bb, 0, 1) * 255);
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── smoke / mist billboard ──
export function makeMist() { return makeSmoke(); }
