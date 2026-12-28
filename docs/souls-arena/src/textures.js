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

// ---------------------------------------------------------------- stone floor (wet gothic flagstones)
export function floorTexture() {
  const S = 512, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(1337);
  x.fillStyle = '#20242e'; x.fillRect(0, 0, S, S);
  const rows = 4, cols = 4, rh = S / rows, cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let k = -1; k <= cols; k++) {
      const cx = k * cw + off, cy = r * rh;
      const v = 44 + Math.floor(rng() * 26);
      const tint = rng() * 10;
      x.fillStyle = `rgb(${v + 2},${v + 6},${v + 18 + tint})`;
      x.fillRect(cx + 2, cy + 2, cw - 4, rh - 4);
      // bevel: crisp moonlit top edge, deep bottom edge
      x.fillStyle = 'rgba(190,210,245,0.10)'; x.fillRect(cx + 2, cy + 2, cw - 4, 2);
      x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(cx + 2, cy + rh - 5, cw - 4, 3);
      // chisel marks
      x.strokeStyle = 'rgba(0,0,0,0.16)'; x.lineWidth = 1;
      for (let m = 0; m < 6; m++) {
        const mx = cx + 8 + rng() * (cw - 16), my = cy + 8 + rng() * (rh - 16);
        x.beginPath(); x.moveTo(mx, my); x.lineTo(mx + (rng() - 0.5) * 34, my + (rng() - 0.5) * 12); x.stroke();
      }
      // wet sheen: dark pooled stain + cold highlight streak (reads as standing water)
      if (rng() < 0.72) {
        const wx = cx + 8 + rng() * (cw - 40), wy = cy + 8 + rng() * (rh - 34), ww = 18 + rng() * 36, wh = 8 + rng() * 18;
        const wg = x.createRadialGradient(wx + ww / 2, wy + wh / 2, 2, wx + ww / 2, wy + wh / 2, Math.max(ww, wh) * 0.62);
        wg.addColorStop(0, 'rgba(6,9,16,0.5)'); wg.addColorStop(0.7, 'rgba(8,11,20,0.22)'); wg.addColorStop(1, 'rgba(8,11,20,0)');
        x.fillStyle = wg; x.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
        x.fillStyle = 'rgba(150,178,225,0.14)'; x.fillRect(wx + ww * 0.2, wy + wh * 0.28, ww * 0.5, 1.6);
        x.fillStyle = 'rgba(150,178,225,0.07)'; x.fillRect(wx + ww * 0.1, wy + wh * 0.62, ww * 0.7, 1.2);
      }
    }
  }
  // mortar gaps
  x.strokeStyle = '#0a0c12'; x.lineWidth = 4;
  for (let r = 0; r <= rows; r++) { x.beginPath(); x.moveTo(0, r * rh); x.lineTo(S, r * rh); x.stroke(); }
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let k = 0; k <= cols; k++) {
      x.beginPath(); x.moveTo(k * cw + off, r * rh); x.lineTo(k * cw + off, (r + 1) * rh); x.stroke();
    }
  }
  // hairline cracks
  x.strokeStyle = 'rgba(5,6,10,0.6)'; x.lineWidth = 1.4;
  for (let i = 0; i < 10; i++) {
    let px = rng() * S, py = rng() * S, ang = rng() * TAU;
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < 8; s++) { ang += (rng() - 0.5) * 1.1; px += Math.cos(ang) * 14; py += Math.sin(ang) * 14; x.lineTo(px, py); }
    x.stroke();
  }
  addGrain(x, S, S, rng, 10);
  // broad damp darkening so tiles read at distance
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.24)');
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

// ---------------------------------------------------------------- pillar shaft (deep gothic fluting)
export function pillarTexture() {
  const W = 256, H = 512, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(4242);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5a6479'); g.addColorStop(0.45, '#485067'); g.addColorStop(1, '#333949');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // 16 flutes: dark concave grooves alternating with moonlit ribs
  const FL = 16, fw = W / FL;
  for (let i = 0; i < FL; i++) {
    const gx = i * fw;
    const fg = x.createLinearGradient(gx, 0, gx + fw, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0.5)');
    fg.addColorStop(0.42, 'rgba(0,0,0,0.28)');
    fg.addColorStop(0.68, 'rgba(200,216,246,0.16)');
    fg.addColorStop(1, 'rgba(0,0,0,0.45)');
    x.fillStyle = fg; x.fillRect(gx, 0, fw, H);
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(gx, 0, 1.5, H);
  }
  // carved bands with a hairline of old gold + filigree dots
  const bands = [54, 168, 322, 446];
  for (const by of bands) {
    x.fillStyle = 'rgba(8,10,15,0.7)'; x.fillRect(0, by, W, 9);
    x.fillStyle = 'rgba(224,190,112,0.62)'; x.fillRect(0, by + 9, W, 2.5);
    x.fillStyle = 'rgba(224,190,112,0.22)'; x.fillRect(0, by - 3, W, 1.5);
    for (let d = 8; d < W; d += 16) { x.fillStyle = 'rgba(240,208,130,0.5)'; x.beginPath(); x.arc(d, by + 4.5, 1.6, 0, TAU); x.fill(); }
  }
  // block seams (ashlar joints) + masons' zigzag
  for (let r = 0; r < 5; r++) {
    const y = r * (H / 5) + 20;
    x.fillStyle = 'rgba(5,7,10,0.5)'; x.fillRect(0, y, W, 3);
    x.fillStyle = 'rgba(200,214,240,0.08)'; x.fillRect(0, y + 3, W, 1.4);
  }
  // weather wear & moss-dark drips
  for (let i = 0; i < 18; i++) {
    const px = rng() * W, py = rng() * H, pr = 12 + rng() * 30;
    const rg = x.createRadialGradient(px, py, 0, px, py, pr);
    rg.addColorStop(0, 'rgba(0,0,0,0.3)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = rg; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  for (let i = 0; i < 8; i++) {
    const sx = rng() * W, sy = rng() * H * 0.5;
    const dg = x.createLinearGradient(0, sy, 0, sy + 120);
    dg.addColorStop(0, 'rgba(0,0,0,0.35)'); dg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = dg; x.fillRect(sx, sy, 4 + rng() * 8, 140);
  }
  addGrain(x, W, H, rng, 12);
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

// ---------------------------------------------------------------- v4.1 pillar seam (thin rune-jointed kintsugi seams)
/** Delicate gold seams + tiny rune joints laid over an intact column: restrained amber at full health,
 *  so a standing pillar already whispers "this stone can be broken" before a single hit lands. */
export function seamTexture(seed = 421) {
  const W = 256, H = 512, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(seed);
  x.clearRect(0, 0, W, H);
  x.lineCap = 'round'; x.lineJoin = 'round';
  function vein(sx, sy, len, width, hue) {
    let px = sx, py = sy, ang = -0.3 + rng() * 0.6 + Math.PI / 2;
    const pts = [[px, py]];
    for (let i = 0; i < len; i++) {
      ang += (rng() - 0.5) * 0.9;
      ang = ang * 0.88 + (Math.PI / 2 + (rng() - 0.5) * 1.0) * 0.12;
      px += Math.cos(ang) * 10; py += Math.sin(ang) * 13;
      if (px < 4) px = 4 + rng() * 6; if (px > W - 4) px = W - 4 - rng() * 6;
      pts.push([px, py]);
      if (rng() < 0.18 && width > 1.3) vein(px, py, Math.max(2, (len - i) >> 1), width * 0.55, hue);
    }
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]);
    x.shadowColor = hue; x.shadowBlur = 9;
    x.strokeStyle = hue; x.lineWidth = width + 1.6; x.globalAlpha = 0.42; x.stroke();
    x.strokeStyle = '#ffe6ad'; x.lineWidth = width; x.globalAlpha = 0.95; x.shadowBlur = 2; x.stroke();
  }
  vein(66, 18, 30, 2.6, '#ffb454');
  vein(196, 70, 24, 2.1, '#ff9c3e');
  vein(36, 210, 22, 1.9, '#ffc266');
  vein(168, 248, 24, 2.2, '#ffac48');
  vein(96, 380, 20, 2.0, '#ffb958');
  vein(226, 430, 18, 1.8, '#ffa548');
  // rune joints: small diamond / ring nodes set along the seams
  const nodes = [[70, 130], [192, 160], [44, 310], [150, 360], [104, 470], [224, 472]];
  for (const [nx, ny] of nodes) {
    x.save(); x.translate(nx, ny);
    x.strokeStyle = '#ffe2a6'; x.fillStyle = '#ffe9bc'; x.shadowColor = '#ffb040'; x.shadowBlur = 7; x.lineWidth = 1.8;
    x.beginPath(); x.moveTo(0, -8); x.lineTo(6, 0); x.lineTo(0, 8); x.lineTo(-6, 0); x.closePath(); x.stroke();
    x.beginPath(); x.arc(0, 0, 2.1, 0, TAU); x.fill();
    x.restore();
  }
  x.globalAlpha = 1; x.shadowBlur = 0;
  return finalize(c, { srgb: true });
}

// ---------------------------------------------------------------- v4.1 oath rune ring (floor ring around a pillar base)
/** One thin, elegant oath ring: double hairline rings, 24 rune ticks, 12 small oath glyphs and 6 diamonds —
 *  drawn in warm white so the mesh material tints it amber. Laid flat around each pillar's plinth. */
export function oathRingTexture() {
  const S = 512, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(616);
  x.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  const gold = (a) => `rgba(255,224,170,${a})`;
  x.strokeStyle = gold(0.9); x.lineWidth = 3.4; x.shadowColor = 'rgba(255,170,70,0.9)'; x.shadowBlur = 6;
  x.beginPath(); x.arc(cx, cy, 238, 0, TAU); x.stroke();
  x.shadowBlur = 0;
  x.strokeStyle = gold(0.5); x.lineWidth = 1.4;
  x.beginPath(); x.arc(cx, cy, 214, 0, TAU); x.stroke();
  x.beginPath(); x.arc(cx, cy, 196, 0, TAU); x.stroke();
  // rune ticks between the two hairlines (24, every third longer)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const r0 = i % 3 === 0 ? 198 : 208, r1 = 236;
    x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    x.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    x.strokeStyle = gold(0.55 + rng() * 0.3); x.lineWidth = i % 3 === 0 ? 3 : 1.4; x.stroke();
  }
  // 12 abstract oath glyphs around the inner ring (stacked strokes, not readable text)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.12;
    x.save(); x.translate(cx + Math.cos(a) * 172, cy + Math.sin(a) * 172); x.rotate(a + Math.PI / 2);
    x.strokeStyle = gold(0.78); x.lineWidth = 2.0;
    x.beginPath();
    x.moveTo(-6, -9); x.lineTo(-6, 9); x.moveTo(-6, -4); x.lineTo(6, -7); x.moveTo(-6, 5); x.lineTo(5, 8);
    if (i % 4 === 0) { x.moveTo(2, -9); x.lineTo(2, 9); }
    x.stroke(); x.restore();
  }
  // six diamonds on the main ring — one per oath
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 6;
    x.save(); x.translate(cx + Math.cos(a) * 238, cy + Math.sin(a) * 238); x.rotate(a + Math.PI / 2);
    x.strokeStyle = gold(0.95); x.lineWidth = 2.2;
    x.beginPath(); x.moveTo(0, -10); x.lineTo(7, 0); x.lineTo(0, 10); x.lineTo(-7, 0); x.closePath(); x.stroke();
    x.restore();
  }
  const t = finalize(c, { srgb: true });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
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

// ---------------------------------------------------------------- v4.1 parry-window cross glint (sharp four-point star)
/** A razor-thin four-point star: two long orthogonal flares, two short diagonals and a hot core.
 *  Used (tinted cold white / gold) as the parry-timing affordance on the Warden's blade and chest rune. */
export function glintTexture() {
  const S = 256, c = makeCanvas(S, S), x = c.getContext('2d');
  const cx = S / 2, cy = S / 2;
  x.clearRect(0, 0, S, S);
  x.globalCompositeOperation = 'lighter';
  const spike = (len, halfW, rot, alpha) => {
    x.save(); x.translate(cx, cy); x.rotate(rot);
    const g = x.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.32, `rgba(255,248,225,${0.55 * alpha})`);
    g.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.68, `rgba(255,248,225,${0.55 * alpha})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(-len, 0);
    x.quadraticCurveTo(0, -halfW * 2.2, len, 0);
    x.quadraticCurveTo(0, halfW * 2.2, -len, 0);
    x.fill();
    x.restore();
  };
  spike(124, 2.6, 0, 1.0);
  spike(112, 2.4, Math.PI / 2, 0.95);
  spike(56, 2.0, Math.PI / 4, 0.65);
  spike(56, 2.0, -Math.PI / 4, 0.65);
  const cg = x.createRadialGradient(cx, cy, 0, cx, cy, 30);
  cg.addColorStop(0, 'rgba(255,255,255,1)');
  cg.addColorStop(0.35, 'rgba(255,246,220,0.85)');
  cg.addColorStop(1, 'rgba(255,220,160,0)');
  x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, 30, 0, TAU); x.fill();
  x.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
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
  g.addColorStop(0, '#5a1919'); g.addColorStop(0.6, '#3d1113'); g.addColorStop(1, '#1f0a0c');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // gold border seams + sigil
  x.fillStyle = 'rgba(206,170,96,0.72)'; x.fillRect(0, 0, W, 5); x.fillRect(0, 0, 5, H); x.fillRect(W - 5, 0, 5, H);
  x.strokeStyle = 'rgba(214,176,98,0.5)'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(W / 2, 30); x.lineTo(W / 2 + 22, 66); x.lineTo(W / 2, 102); x.lineTo(W / 2 - 22, 66); x.closePath(); x.stroke();
  x.beginPath(); x.moveTo(W / 2, 44); x.lineTo(W / 2, 90); x.moveTo(W / 2 - 10, 62); x.lineTo(W / 2 + 10, 62); x.stroke();
  // kintsugi veins
  for (let v = 0; v < 4; v++) {
    let px = rng() * W, py = 110 + rng() * 60, ang = Math.PI / 2 + (rng() - 0.5) * 0.8;
    x.beginPath(); x.moveTo(px, py); x.strokeStyle = 'rgba(236,196,110,0.55)'; x.lineWidth = 1.4;
    for (let s = 0; s < 6; s++) { ang += (rng() - 0.5) * 0.9; px += Math.cos(ang) * 10; py += Math.sin(ang) * 10; x.lineTo(px, py); }
    x.stroke();
  }
  // ragged hem
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 22; i++) {
    const px = rng() * W, ph = 14 + rng() * 34;
    x.beginPath(); x.moveTo(px - 6, H); x.lineTo(px + 6, H); x.lineTo(px + (rng() - 0.5) * 10, H - ph); x.closePath(); x.fill();
  }
  x.globalCompositeOperation = 'source-over';
  // weave lines
  x.strokeStyle = 'rgba(0,0,0,0.16)'; x.lineWidth = 1;
  for (let i = 0; i < 16; i++) { const yy = rng() * H; x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy + (rng() - 0.5) * 8); x.stroke(); }
  return finalize(c, { repeat: [1, 1] });
}

// ---------------------------------------------------------------- v2: slash ribbon arc
/** UV.x = along the arc, UV.y = radial (0 inner → 1 outer). White with alpha, tinted per use. */
export function arcTexture() {
  const W = 256, H = 64, c = makeCanvas(W, H), x = c.getContext('2d');
  const img = x.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    // bright cutting edge near the outer rim, soft trail falling inward
    const edge = Math.exp(-Math.pow((v - 0.86) / 0.055, 2));
    const body = Math.exp(-Math.pow((v - 0.62) / 0.2, 2)) * 0.62;
    const inner = Math.exp(-Math.pow((v - 0.42) / 0.2, 2)) * 0.22;
    const rad = Math.min(1, edge * 1.05 + body + inner);
    for (let xx = 0; xx < W; xx++) {
      const u = xx / (W - 1);
      const lead = Math.min(1, Math.max(0, (u - 0.1) / 0.55));
      const tail = 1 - Math.min(1, Math.max(0, (u - 0.82) / 0.18));
      const head = Math.exp(-Math.pow((u - 0.86) / 0.075, 2)) * 0.85;
      const streak = 0.86 + 0.14 * Math.sin(v * 46 + u * 20) * Math.sin(v * 17 + 1.3);
      let a = (lead * tail * 0.95 + head) * rad * streak;
      a = Math.max(0, Math.min(1, a));
      const i = (y * W + xx) * 4;
      d[i] = 255; d[i + 1] = 250; d[i + 2] = 238; d[i + 3] = Math.round(a * 255);
    }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- v2: lightning bolt
/** Vertical jagged bolt, white-hot core with warm glow (top → bottom). */
export function boltTexture() {
  const W = 96, H = 256, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(7331);
  x.clearRect(0, 0, W, H);
  x.lineCap = 'round'; x.lineJoin = 'round';
  function strokeBolt(pts, width, alpha) {
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]);
    x.shadowColor = 'rgba(255,190,90,0.95)'; x.shadowBlur = 16;
    x.strokeStyle = `rgba(255,214,130,${alpha * 0.85})`; x.lineWidth = width * 2.6; x.stroke();
    x.shadowBlur = 4;
    x.strokeStyle = `rgba(255,252,240,${alpha})`; x.lineWidth = width; x.stroke();
  }
  function makePts(x0, y0, x1, y1, steps, jitter) {
    const pts = [[x0, y0]];
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      pts.push([x0 + (x1 - x0) * k + (rng() - 0.5) * jitter, y0 + (y1 - y0) * k + (rng() - 0.5) * jitter * 0.4]);
    }
    pts.push([x1, y1]);
    return pts;
  }
  strokeBolt(makePts(W / 2, 4, W / 2 + (rng() - 0.5) * 14, H - 4, 13, 30), 2.6, 1);
  for (let b = 0; b < 3; b++) {
    const y0 = 30 + rng() * (H - 120);
    const dir = rng() < 0.5 ? -1 : 1;
    strokeBolt(makePts(W / 2 + (rng() - 0.5) * 16, y0, W / 2 + dir * (18 + rng() * 24), y0 + 40 + rng() * 50, 7, 16), 1.3, 0.8);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- v2: golden ground crack ring
/** Radial impact fissure with concentric broken rings, additive. */
export function crackRingTexture() {
  const S = 512, c = makeCanvas(S, S), x = c.getContext('2d'), rng = mulberry32(9151);
  x.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  x.lineCap = 'round'; x.lineJoin = 'round';
  // hot core
  const cg = x.createRadialGradient(cx, cy, 0, cx, cy, 90);
  cg.addColorStop(0, 'rgba(255,244,210,0.95)'); cg.addColorStop(0.45, 'rgba(255,196,100,0.55)'); cg.addColorStop(1, 'rgba(255,150,40,0)');
  x.fillStyle = cg; x.fillRect(cx - 100, cy - 100, 200, 200);
  // radial cracks
  const N = 15;
  for (let i = 0; i < N; i++) {
    let a = (i / N) * TAU + (rng() - 0.5) * 0.22;
    let r = 26 + rng() * 14;
    const maxR = 130 + rng() * 104;
    const pts = [[cx + Math.cos(a) * r, cy + Math.sin(a) * r]];
    while (r < maxR) {
      r += 16 + rng() * 26; a += (rng() - 0.5) * 0.42;
      pts.push([cx + Math.cos(a) * Math.min(r, maxR), cy + Math.sin(a) * Math.min(r, maxR)]);
    }
    const fade = 0.55 + rng() * 0.45;
    for (let pass = 0; pass < 2; pass++) {
      x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) x.lineTo(pts[k][0], pts[k][1]);
      x.shadowColor = 'rgba(255,170,60,0.9)'; x.shadowBlur = pass === 0 ? 14 : 4;
      x.strokeStyle = pass === 0 ? `rgba(255,150,50,${0.55 * fade})` : `rgba(255,240,200,${fade})`;
      x.lineWidth = pass === 0 ? 7 : 2.4; x.stroke();
    }
    if (rng() < 0.6) {
      let a2 = a + (rng() - 0.5) * 1.4, r2 = r * (0.45 + rng() * 0.3);
      const bx = cx + Math.cos(a2) * r2, by = cy + Math.sin(a2) * r2;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      for (let s = 0; s < 3; s++) { a2 += (rng() - 0.5) * 0.7; r2 += 14 + rng() * 14; x.lineTo(cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2); }
      x.shadowBlur = 5; x.strokeStyle = `rgba(255,214,140,${0.7 * fade})`; x.lineWidth = 1.8; x.stroke();
    }
  }
  // concentric shock rings (broken arcs)
  for (const rr of [96, 168, 226]) {
    for (let k = 0; k < 4; k++) {
      const a0 = rng() * TAU, span = 0.6 + rng() * 1.4;
      x.beginPath(); x.arc(cx, cy, rr + (rng() - 0.5) * 10, a0, a0 + span);
      x.shadowColor = 'rgba(255,180,80,0.9)'; x.shadowBlur = 10;
      x.strokeStyle = `rgba(255,206,120,${0.5 + rng() * 0.3})`; x.lineWidth = 3; x.stroke();
    }
  }
  x.shadowBlur = 0;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- v2: god-ray light shaft
/** Vertical beam: bright cool top dissolving downward, soft across the width. */
export function godrayTexture() {
  const W = 128, H = 256, c = makeCanvas(W, H), x = c.getContext('2d');
  const img = x.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);               // 0 top → 1 bottom
    const vert = Math.pow(1 - v, 1.5) * (0.35 + 0.65 * Math.sin(Math.min(1, v * 6) * Math.PI * 0.5));
    for (let xx = 0; xx < W; xx++) {
      const u = xx / (W - 1);
      const across = Math.exp(-Math.pow((u - 0.5) / 0.3, 2));
      const rays = 0.78 + 0.22 * Math.sin(u * 31 + v * 4) * Math.sin(u * 13 + 1.1);
      const a = Math.max(0, Math.min(1, vert * across * rays));
      const i = (y * W + xx) * 4;
      d[i] = 200; d[i + 1] = 220; d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
    }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- v2: hero cape cloth (verlet mesh)
/** Top of canvas = shoulders, bottom = ragged hem with gold border. flipY=false so UV.v runs down. */
export function capeTexture() {
  const W = 128, H = 256, c = makeCanvas(W, H), x = c.getContext('2d'), rng = mulberry32(4747);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2c1a20'); g.addColorStop(0.4, '#3a1519'); g.addColorStop(0.8, '#2a0e13'); g.addColorStop(1, '#170709');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // deep folds
  for (let i = 0; i < 7; i++) {
    const fx = (i + 0.5) / 7 * W + (rng() - 0.5) * 10;
    const fg = x.createLinearGradient(fx - 12, 0, fx + 12, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.5, 'rgba(0,0,0,0.42)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = fg; x.fillRect(fx - 12, 0, 24, H);
  }
  // gold hem stripes
  x.fillStyle = 'rgba(210,170,90,0.8)'; x.fillRect(0, H - 34, W, 4); x.fillRect(0, H - 24, W, 1.6);
  x.fillStyle = 'rgba(210,170,90,0.45)'; x.fillRect(0, 0, W, 3);
  // kintsugi gold veins
  x.lineCap = 'round';
  for (let v = 0; v < 5; v++) {
    let px = rng() * W, py = 20 + rng() * 60, ang = Math.PI / 2 + (rng() - 0.5) * 0.9;
    x.beginPath(); x.moveTo(px, py); x.strokeStyle = 'rgba(236,194,104,0.55)'; x.lineWidth = 1.5;
    for (let s = 0; s < 7; s++) { ang += (rng() - 0.5) * 0.8; px += Math.cos(ang) * 11; py += Math.sin(ang) * 11; x.lineTo(px, py); }
    x.stroke();
  }
  // weave
  x.strokeStyle = 'rgba(0,0,0,0.15)'; x.lineWidth = 1;
  for (let i = 0; i < 18; i++) { const yy = rng() * H; x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy + (rng() - 0.5) * 8); x.stroke(); }
  // ragged hem
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 16; i++) {
    const px = rng() * W, ph = 10 + rng() * 24;
    x.beginPath(); x.moveTo(px - 6, H); x.lineTo(px + 6, H); x.lineTo(px + (rng() - 0.5) * 8, H - ph); x.closePath(); x.fill();
  }
  x.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ================================================================ v3.1 PBR map authors
// Everything here is authored from pixels at runtime (no downloads, no image files):
//   · deriveSurfaceMaps(source)  luminance → tangent-space normal + roughness + AO maps from an albedo canvas/image
//   · metalDetailMaps()          hammered dents + brushed scratches for the armour skins
//   · stoneDetailMaps()          multi-octave masonry grain for the arena stone
// Normal / roughness / AO are linear data maps (NoColorSpace) — never sRGB.

/** 3×3 toroidal box blur of a luminance field. */
function blurField(src, w, h, passes = 1) {
  let a = src;
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const ym = ((y - 1 + h) % h) * w, y0 = y * w, yp = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w, xp = (x + 1) % w;
        b[y0 + x] = (a[ym + xm] + a[ym + x] * 2 + a[ym + xp] + a[y0 + xm] * 2 + a[y0 + x] * 4 + a[y0 + xp] * 2 + a[yp + xm] + a[yp + x] * 2 + a[yp + xp]) / 16;
      }
    }
    a = b;
  }
  return a;
}

/** Height field (0..1 luminance) → RGB tangent-space normal map CanvasTexture. */
function normalTextureFromField(field, w, h, { strength = 2.2, repeat = [1, 1] } = {}) {
  const c = makeCanvas(w, h), x = c.getContext('2d');
  const out = x.createImageData(w, h), d = out.data;
  const at = (ix, iy) => field[(((iy % h) + h) % h) * w + (((ix % w) + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let xx = 0; xx < w; xx++) {
      const dx = (at(xx + 1, y - 1) + 2 * at(xx + 1, y) + at(xx + 1, y + 1)) - (at(xx - 1, y - 1) + 2 * at(xx - 1, y) + at(xx - 1, y + 1));
      const dy = (at(xx - 1, y + 1) + 2 * at(xx, y + 1) + at(xx + 1, y + 1)) - (at(xx - 1, y - 1) + 2 * at(xx, y - 1) + at(xx + 1, y - 1));
      let nx = -dx * strength, ny = -dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const i = (y * w + xx) * 4;
      d[i] = Math.round((nx * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  x.putImageData(out, 0, 0);
  return finalize(c, { repeat, srgb: false, aniso: 4 });
}

function grayTextureFromField(vals, w, h, { repeat = [1, 1] } = {}) {
  const c = makeCanvas(w, h), x = c.getContext('2d');
  const out = x.createImageData(w, h), d = out.data;
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(Math.max(0, Math.min(1, vals[i])) * 255);
    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
  }
  x.putImageData(out, 0, 0);
  return finalize(c, { repeat, srgb: false, aniso: 4 });
}

function pixelLuminance(source, maxDim = 512) {
  const sw = source.width || source.videoWidth || maxDim, sh = source.height || source.videoHeight || maxDim;
  const k = Math.min(1, maxDim / Math.max(sw, sh));
  const w = Math.max(8, Math.round(sw * k)), h = Math.max(8, Math.round(sh * k));
  const c = makeCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(source, 0, 0, w, h);
  const data = x.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    lum[i] = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114) / 255;
  }
  return { lum, w, h };
}

/**
 * Albedo → { normalMap, roughnessMap, aoMap }. Bright stone reads as worn & wet (low roughness), dark mortar/grooves as
 * rough & occluded. Works on a <canvas> (procedural albedo) or a loaded <img> (the stone-relief art slot).
 */
export function deriveSurfaceMaps(source, { repeat = [1, 1], strength = 2.6, roughLo = 0.34, roughHi = 0.97, aoStrength = 1.35, blur = 1 } = {}) {
  const { lum, w, h } = pixelLuminance(source, 512);
  const sharp = blur > 0 ? blurField(lum, w, h, blur) : lum;
  const normalMap = normalTextureFromField(sharp, w, h, { strength, repeat });
  const wide = blurField(lum, w, h, 5);
  const rough = new Float32Array(w * h), ao = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const t = Math.max(0, Math.min(1, (sharp[i] - 0.07) / 0.5));
    rough[i] = roughHi - t * (roughHi - roughLo);
    const cav = Math.max(0, wide[i] - lum[i]) * aoStrength;
    ao[i] = Math.max(0.32, Math.min(1, 1 - cav * 2.6));
  }
  return {
    normalMap,
    roughnessMap: grayTextureFromField(rough, w, h, { repeat }),
    aoMap: grayTextureFromField(ao, w, h, { repeat }),
    size: [w, h],
  };
}

/** Hammered / brushed metal micro-detail: { normalMap, roughnessMap } (roughness modulates nominal ×0.72..1.0). */
export function metalDetailMaps({ size = 256, repeat = [3, 3] } = {}) {
  const w = size, h = size, rng = mulberry32(8123);
  const hc = makeCanvas(w, h), hx = hc.getContext('2d', { willReadFrequently: true });
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, w, h);
  // hammered dimples — soft radial dents, alternating raised / sunken
  for (let i = 0; i < 110; i++) {
    const cx = rng() * w, cy = rng() * h, r = 5 + rng() * 15;
    const g = hx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const up = rng() < 0.5;
    g.addColorStop(0, up ? 'rgba(255,255,255,0.26)' : 'rgba(0,0,0,0.26)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    hx.fillStyle = g; hx.beginPath(); hx.arc(cx, cy, r, 0, TAU); hx.fill();
  }
  // brushed scratches — fine directional streaks (two dominant axes)
  hx.lineCap = 'round';
  for (let i = 0; i < 320; i++) {
    const x0 = rng() * w, y0 = rng() * h, a = (rng() < 0.55 ? 0.06 : Math.PI / 2 + 0.06) + (rng() - 0.5) * 0.5;
    const len = 8 + rng() * 38;
    hx.strokeStyle = rng() < 0.5 ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.22)';
    hx.lineWidth = 0.5 + rng() * 0.9;
    hx.beginPath(); hx.moveTo(x0, y0); hx.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len); hx.stroke();
  }
  const img = hx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 22;
    d[i] = Math.max(0, Math.min(255, d[i] + n)); d[i + 1] = d[i]; d[i + 2] = d[i];
  }
  hx.putImageData(img, 0, 0);
  const field = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) field[i] = d[i * 4] / 255;
  const normalMap = normalTextureFromField(blurField(field, w, h, 1), w, h, { strength: 3.4, repeat });
  const rough = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) rough[i] = Math.max(0.70, Math.min(1, 0.93 - (field[i] - 0.5) * 0.55));
  return { normalMap, roughnessMap: grayTextureFromField(rough, w, h, { repeat }) };
}

/** Multi-octave stone grain: { normalMap, roughnessMap } for architecture (pillars, walls, plinths). */
export function stoneDetailMaps({ size = 256, repeat = [2, 2] } = {}) {
  const w = size, h = size, rng = mulberry32(5151);
  const grid = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < n * n; i++) a[i] = rng(); return a; };
  const octs = [[4, 0.46], [8, 0.26], [16, 0.17], [32, 0.11]].map(([n, amp]) => ({ a: grid(n), n, amp }));
  const sample = (o, u, v) => {
    const x = ((u % 1) + 1) % 1 * o.n, y = ((v % 1) + 1) % 1 * o.n;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const g = (i, j) => o.a[(((j % o.n) + o.n) % o.n) * o.n + (((i % o.n) + o.n) % o.n)];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx) * (1 - sy) + (g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx) * sy;
  };
  const field = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0; for (const o of octs) v += sample(o, x / w, y / h) * o.amp;
    field[y * w + x] = v;
  }
  const normalMap = normalTextureFromField(field, w, h, { strength: 5.2, repeat });
  const rough = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) rough[i] = Math.max(0.74, Math.min(1, 0.95 - (field[i] - 0.5) * 0.5));
  return { normalMap, roughnessMap: grayTextureFromField(rough, w, h, { repeat }) };
}
