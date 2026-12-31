// Procedural canvas textures (concrete panels, tiles, signs, labels, portraits).
// Keeping textures procedural avoids extra binary assets and gives the game a
// consistent Russian podъезд + arcade look.
import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { RARITIES, ZONES } from '../core/constants.js';
import { SKINS, HAIR_COLORS, SHIRTS } from '../core/rules.js';

const texCache = new Map();

export function hexToRgb(hex) {
  if (typeof hex === 'number') return { r: (hex >> 16) & 255, g: (hex >> 8) & 255, b: hex & 255 };
  const h = String(hex).replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}
export function rgbStr({ r, g, b }, a = 1) {
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
}
export function shade(hex, percent) {
  const { r, g, b } = hexToRgb(hex);
  const t = percent < 0 ? 0 : 255;
  const p = Math.abs(percent) / 100;
  return rgbStr({ r: Math.round((t - r) * p + r), g: Math.round((t - g) * p + g), b: Math.round((t - b) * p + b) });
}
export function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

export function finishTexture(canvas, { repeat = null, srgb = true, aniso = 4, wrap = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; }
  if (repeat) tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function fitText(ctx, text, maxWidth, startPx, { weight = 700, family = 'Manrope', minPx = 10 } = {}) {
  let px = startPx;
  do {
    ctx.font = `${weight} ${px}px "${family}", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth || px <= minPx) break;
    px -= 2;
  } while (px > minPx);
  return px;
}

// ---------------------------------------------------------------------------
// Architectural textures
// ---------------------------------------------------------------------------
export function concreteTexture(base = '#8d9292', seed = 7, { panels = true, repeat = null } = {}) {
  const key = `concrete:${base}:${seed}:${panels}:${repeat}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(512, 512);
  const rng = new RNG(seed);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, shade(base, 9));
  grad.addColorStop(0.5, base);
  grad.addColorStop(1, shade(base, -10));
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 512, 512);
  // large soft blotches
  for (let i = 0; i < 26; i++) {
    const x = rng.range(0, 512), y = rng.range(0, 512), r = rng.range(30, 130);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rng.chance(0.45);
    g.addColorStop(0, light ? 'rgba(255,255,255,0.055)' : 'rgba(20,22,24,0.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // fine noise
  for (let i = 0; i < 3600; i++) {
    const x = rng.range(0, 512), y = rng.range(0, 512);
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, rng.range(1, 3.2), rng.range(1, 3.2));
  }
  // streaks (water / rust stains)
  for (let i = 0; i < 9; i++) {
    const x = rng.range(20, 492), y = rng.range(0, 250), len = rng.range(50, 190), w = rng.range(2, 9);
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, 'rgba(42,34,24,0.18)'); g.addColorStop(1, 'rgba(42,34,24,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, len);
  }
  if (panels) {
    // concrete slab seams (tileable)
    ctx.strokeStyle = 'rgba(24, 26, 28, 0.36)'; ctx.lineWidth = 5;
    ctx.strokeRect(0, 0, 512, 512);
    ctx.beginPath(); ctx.moveTo(0, 256); ctx.lineTo(512, 256); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(512, 6); ctx.moveTo(0, 261); ctx.lineTo(512, 261); ctx.stroke();
    // formwork holes
    ctx.fillStyle = 'rgba(20,22,24,0.34)';
    for (const [x, y] of [[34, 34], [478, 34], [34, 478], [478, 478], [256, 40], [256, 472]]) {
      ctx.beginPath(); ctx.arc(x, y, 4.2, 0, Math.PI * 2); ctx.fill();
    }
    // thin cracks
    ctx.strokeStyle = 'rgba(30, 32, 34, 0.3)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      let x = rng.range(40, 460), y = rng.range(30, 480);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += rng.range(-26, 26); y += rng.range(8, 30); ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  const tex = finishTexture(canvas, { repeat, srgb: true, aniso: 4 });
  texCache.set(key, tex);
  return tex;
}

export function tileTexture(base = '#6e7378', grout = '#3a3d41', seed = 21, tiles = 4, repeat = null) {
  const key = `tile:${base}:${grout}:${seed}:${tiles}:${repeat}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(512, 512);
  const rng = new RNG(seed);
  ctx.fillStyle = grout; ctx.fillRect(0, 0, 512, 512);
  const size = 512 / tiles;
  for (let gy = 0; gy < tiles; gy++) {
    for (let gx = 0; gx < tiles; gx++) {
      const x = gx * size, y = gy * size;
      const variation = rng.range(-9, 9);
      ctx.fillStyle = shade(base, variation);
      ctx.fillRect(x + 4, y + 4, size - 8, size - 8);
      // tile bevel
      ctx.fillStyle = 'rgba(255,255,255,0.09)'; ctx.fillRect(x + 4, y + 4, size - 8, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.fillRect(x + 4, y + size - 7, size - 8, 3);
      // speckles
      for (let k = 0; k < 16; k++) {
        ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(x + rng.range(8, size - 12), y + rng.range(8, size - 12), rng.range(1, 4), rng.range(1, 4));
      }
    }
  }
  // scuffs & dirt
  for (let i = 0; i < 14; i++) {
    const x = rng.range(0, 512), y = rng.range(0, 512), r = rng.range(20, 75);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(22, 18, 12, 0.13)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // dark foot-worn spots
  for (let i = 0; i < 7; i++) {
    const x = rng.range(40, 470), y = rng.range(40, 470);
    ctx.fillStyle = 'rgba(18,16,12,0.14)';
    ctx.beginPath(); ctx.ellipse(x, y, rng.range(18, 42), rng.range(8, 18), rng.range(0, 3), 0, Math.PI * 2); ctx.fill();
  }
  const tex = finishTexture(canvas, { repeat, srgb: true });
  texCache.set(key, tex);
  return tex;
}

export function ceilingTexture(seed = 33, repeat = null) {
  const key = `ceiling:${seed}:${repeat}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(512, 512);
  const rng = new RNG(seed);
  ctx.fillStyle = '#9a9d9c'; ctx.fillRect(0, 0, 512, 512);
  for (let gy = 0; gy < 2; gy++) for (let gx = 0; gx < 2; gx++) {
    const x = gx * 256 + 4, y = gy * 256 + 4;
    ctx.fillStyle = shade('#a3a6a4', rng.range(-8, 6)); ctx.fillRect(x, y, 248, 248);
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(x, y, 248, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x, y + 245, 248, 3);
    // damp stains
    for (let k = 0; k < 3; k++) {
      const cx = x + rng.range(30, 210), cy = y + rng.range(30, 210), r = rng.range(20, 66);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(92, 76, 48, 0.16)'); g.addColorStop(0.75, 'rgba(92, 76, 48, 0.05)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 1700; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(rng.range(0, 512), rng.range(0, 512), 2, 2);
  }
  const tex = finishTexture(canvas, { repeat, srgb: true });
  texCache.set(key, tex);
  return tex;
}

export function woodTexture(base = '#7b5433', seed = 9, repeat = null) {
  const key = `wood:${base}:${seed}:${repeat}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(256, 256);
  const rng = new RNG(seed);
  ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const y = rng.range(0, 256);
    ctx.strokeStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.13)';
    ctx.lineWidth = rng.range(0.7, 2.6);
    ctx.beginPath(); ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, y + rng.range(-4, 4));
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const x = rng.range(20, 236), y = rng.range(20, 236);
    ctx.strokeStyle = 'rgba(30, 18, 8, 0.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y, rng.range(5, 12), rng.range(2, 5), 0, 0, Math.PI * 2); ctx.stroke();
  }
  const tex = finishTexture(canvas, { repeat, srgb: true });
  texCache.set(key, tex);
  return tex;
}

export function metalPlateTexture(base = '#68717c', seed = 4, repeat = null) {
  const key = `metal:${base}:${seed}:${repeat}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(256, 256);
  const rng = new RNG(seed);
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, shade(base, 12)); g.addColorStop(0.5, base); g.addColorStop(1, shade(base, -18));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 50; i++) {
    const y = rng.range(0, 256);
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, 256, rng.range(0.5, 2.2));
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(18,20,24,0.55)';
  for (const [x, y] of [[22, 22], [234, 22], [22, 234], [234, 234]]) { ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
  const tex = finishTexture(canvas, { repeat, srgb: true });
  texCache.set(key, tex);
  return tex;
}

export function cardboardTexture(seed = 5, { tape = true } = {}) {
  const key = `cardboard:${seed}:${tape ? 'tape' : 'plain'}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(256, 256);
  const rng = new RNG(seed);
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#d2a06a'); g.addColorStop(0.5, '#bd8850'); g.addColorStop(1, '#a87540');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.05)' : 'rgba(60,32,8,0.08)';
    ctx.fillRect(rng.range(0, 250), rng.range(0, 250), rng.range(8, 36), rng.range(1, 2.5));
  }
  ctx.strokeStyle = 'rgba(70, 40, 14, 0.28)'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 252, 252);
  if (tape) {
    // parcel tape strip (not used on the top face of the box model)
    ctx.fillStyle = 'rgba(238, 218, 178, 0.38)'; ctx.fillRect(104, 0, 48, 256);
    ctx.fillStyle = 'rgba(255, 244, 220, 0.25)'; ctx.fillRect(108, 0, 10, 256);
  }
  const tex = finishTexture(canvas, { repeat: null, srgb: true });
  texCache.set(key, tex);
  return tex;
}

// ---------------------------------------------------------------------------
// Signs, posters, decals
// ---------------------------------------------------------------------------
export function signTexture({
  title, subtitle = '', accent = '#ffcf4a', bg = '#11141a', fg = '#ffffff',
  width = 1024, height = 256, titleColor = null, border = true, align = 'center', titlePx = null, stripe = true,
}) {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
  // subtle brushed gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(255,255,255,0.08)'); grad.addColorStop(0.5, 'rgba(255,255,255,0.01)'); grad.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, width, height);
  if (stripe) {
    ctx.fillStyle = accent; ctx.fillRect(0, 0, width * 0.022, height);
    ctx.fillStyle = rgba(accent, 0.24); ctx.fillRect(width * 0.022, 0, width * 0.012, height);
  }
  if (border) {
    ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = Math.max(3, height * 0.018);
    ctx.strokeRect(height * 0.02, height * 0.02, width - height * 0.04, height - height * 0.04);
    // corner screws
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (const [x, y] of [[height * 0.1, height * 0.1], [width - height * 0.1, height * 0.1], [height * 0.1, height * 0.9], [width - height * 0.1, height * 0.9]]) {
      ctx.beginPath(); ctx.arc(x, y, height * 0.025, 0, 7); ctx.fill();
    }
  }
  const padL = width * 0.09, padR = width * 0.05;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  const tx = align === 'center' ? (width + width * 0.022) / 2 : padL;
  const maxW = width - padL - padR - (align === 'center' ? width * 0.02 : 0);
  if (subtitle) {
    const tPx = fitText(ctx, title, maxW, titlePx || Math.round(height * 0.42), { weight: 400, family: 'Russo One' });
    ctx.fillStyle = titleColor || accent; ctx.fillText(title, tx, height * 0.41, maxW);
    const sPx = fitText(ctx, subtitle, maxW, Math.round(height * 0.2), { weight: 700, family: 'Manrope' });
    ctx.fillStyle = fg === '#ffffff' ? 'rgba(255,255,255,0.82)' : fg;
    ctx.fillText(subtitle, tx, height * 0.74, maxW);
    return finishTexture(canvas, { wrap: false });
  }
  const tPx = fitText(ctx, title, maxW, titlePx || Math.round(height * 0.56), { weight: 400, family: 'Russo One' });
  ctx.fillStyle = titleColor || fg; ctx.fillText(title, tx, height * 0.52, maxW);
  return finishTexture(canvas, { wrap: false });
}

export function drawPoster(ctx, w, h, lines, { paper = '#e8dfc8', ink = '#2e2920', accent = '#b13a32' } = {}) {
  ctx.fillStyle = paper; ctx.fillRect(0, 0, w, h);
  const rng = new RNG(w * 13 + h);
  ctx.strokeStyle = 'rgba(60,40,20,0.25)'; ctx.lineWidth = 3; ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = accent; ctx.fillRect(0, 0, w, h * 0.09);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const lineH = (h * 0.8) / Math.max(lines.length, 1);
  lines.forEach((line, i) => {
    const big = i === 0;
    const px = fitText(ctx, line, w * 0.86, Math.round(lineH * (big ? 0.74 : 0.52)), { weight: big ? 800 : 700, family: big ? 'Russo One' : 'Manrope' });
    ctx.fillStyle = big ? ink : accent;
    ctx.fillText(line, w / 2, h * 0.16 + lineH * (i + 0.5));
  });
  // torn corners
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  for (let i = 0; i < 5; i++) { const x = rng.range(0, w); ctx.fillRect(x, 0, 2, rng.range(4, 14)); }
}

export function posterTexture(lines, opts = {}, w = 300, h = 400) {
  const { canvas, ctx } = makeCanvas(w, h);
  drawPoster(ctx, w, h, lines, opts);
  return finishTexture(canvas, { wrap: false });
}

export function hubEmblemTexture() {
  const { canvas, ctx } = makeCanvas(1024, 1024);
  const c = 512;
  ctx.clearRect(0, 0, 1024, 1024);
  // outer rings
  ctx.strokeStyle = 'rgba(255, 207, 74, 0.75)'; ctx.lineWidth = 18;
  ctx.beginPath(); ctx.arc(c, c, 430, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(c, c, 470, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(c, c, 330, 0, Math.PI * 2); ctx.stroke();
  // cardinal arrows
  const arrows = [
    { a: -Math.PI / 2, color: '#ffb648' }, // north: stairs
    { a: Math.PI / 2, color: '#4ee18b' },  // south: field
    { a: 0, color: '#50b5ff' },            // east: entrance
    { a: Math.PI, color: '#b386ff' },      // west: upgrades
  ];
  for (const { a, color } of arrows) {
    ctx.save(); ctx.translate(c, c); ctx.rotate(a);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, -410); ctx.lineTo(-42, -330); ctx.lineTo(-15, -330); ctx.lineTo(-15, -270); ctx.lineTo(15, -270); ctx.lineTo(15, -330); ctx.lineTo(42, -330); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // center
  ctx.fillStyle = 'rgba(25, 28, 34, 0.9)';
  ctx.beginPath(); ctx.arc(c, c, 250, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,74,0.8)'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.arc(c, c, 250, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffe08a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '400 134px "Russo One", sans-serif';
  ctx.fillText('ЦЕНТР', c, c - 22);
  ctx.font = '700 40px "Manrope", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText('БЕЗОПАСНАЯ ЗОНА', c, c + 86);
  return finishTexture(canvas, { wrap: false });
}

// ---------------------------------------------------------------------------
// Field section textures + glow sprites
// ---------------------------------------------------------------------------
export function fieldSectionTexture(tier) {
  const rarity = RARITIES[tier];
  const key = `field:${tier}`;
  if (texCache.has(key)) return texCache.get(key);
  const { canvas, ctx } = makeCanvas(512, 300);
  const rng = new RNG(1000 + tier * 97);
  const base = rarity.color;
  const g = ctx.createLinearGradient(0, 0, 512, 300);
  g.addColorStop(0, shade(base, -18)); g.addColorStop(0.5, shade(base, -4)); g.addColorStop(1, shade(base, -26));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 300);
  // tile cells with alternating shade
  const cols = 8, rows = 4;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    ctx.fillStyle = (x + y) % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.055)';
    ctx.fillRect(x * 64, y * 75, 64, 75);
  }
  // diagonal shine
  ctx.save();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    const x = rng.range(-100, 420);
    ctx.moveTo(x, 300); ctx.lineTo(x + 90, 300); ctx.lineTo(x + 250, 0); ctx.lineTo(x + 160, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // center lane pattern circles
  for (let i = 0; i < 4; i++) {
    const cx = 64 + i * 128, cy = 150;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(cx, cy, 40, 56, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath(); ctx.ellipse(cx, cy, 22, 32, 0, 0, Math.PI * 2); ctx.fill();
  }
  // border glow
  ctx.strokeStyle = shade(base, 36); ctx.lineWidth = 14; ctx.strokeRect(0, 0, 512, 300);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.strokeRect(12, 12, 488, 276);
  // sparkles
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    const x = rng.range(20, 492), y = rng.range(20, 280), s = rng.range(2, 5);
    ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill();
  }
  const tex = finishTexture(canvas, { wrap: false });
  texCache.set(key, tex);
  return tex;
}

export function meadowTexture() {
  if (texCache.has('meadow')) return texCache.get('meadow');
  const { canvas, ctx } = makeCanvas(512, 512);
  const rng = new RNG(77);
  const g = ctx.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, '#3e9a59'); g.addColorStop(1, '#2a7c4a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(140,230,140,0.13)' : 'rgba(10,70,40,0.14)';
    ctx.beginPath(); ctx.ellipse(rng.range(0, 512), rng.range(0, 512), rng.range(6, 30), rng.range(4, 16), rng.range(0, 3), 0, 7); ctx.fill();
  }
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = rng.pick(['#ffe27a', '#ff9bb5', '#ffffff', '#b6a2ff']);
    ctx.beginPath(); ctx.arc(rng.range(0, 512), rng.range(0, 512), rng.range(1.5, 3.5), 0, 7); ctx.fill();
  }
  const tex = finishTexture(canvas, { repeat: [10, 12], srgb: true });
  texCache.set('meadow', tex);
  return tex;
}

const glowCache = new Map();
export function glowTexture(color = 0xffffff) {
  const key = typeof color === 'number' ? color.toString(16) : String(color);
  if (glowCache.has(key)) return glowCache.get(key);
  const { canvas, ctx } = makeCanvas(128, 128);
  const c = typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.22, rgba(c, 0.82));
  g.addColorStop(0.55, rgba(c, 0.28));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const tex = finishTexture(canvas, { wrap: false });
  glowCache.set(key, tex);
  return tex;
}

export function sleepSpriteTexture() {
  const { canvas, ctx } = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '400 88px "Russo One", sans-serif';
  ctx.fillStyle = 'rgba(20, 28, 42, 0.72)';
  ctx.fillText('z', 88, 78);
  ctx.fillStyle = 'rgba(245, 250, 255, 0.95)';
  ctx.fillText('z', 86, 76);
  ctx.font = '400 58px "Russo One", sans-serif';
  ctx.fillStyle = 'rgba(20, 28, 42, 0.72)'; ctx.fillText('Z', 165, 50);
  ctx.fillStyle = '#bfe8ff'; ctx.fillText('Z', 163, 48);
  ctx.font = '400 42px "Russo One", sans-serif';
  ctx.fillStyle = 'rgba(20, 28, 42, 0.72)'; ctx.fillText('z', 216, 86);
  ctx.fillStyle = '#e8f7ff'; ctx.fillText('z', 214, 84);
  return finishTexture(canvas, { wrap: false });
}

export function alertSpriteTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#ffd43b';
  ctx.beginPath(); ctx.arc(64, 64, 52, 0, 7); ctx.fill();
  ctx.strokeStyle = '#1a1305'; ctx.lineWidth = 8; ctx.stroke();
  ctx.fillStyle = '#1a1305'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '400 82px "Russo One", sans-serif';
  ctx.fillText('!', 64, 68);
  return finishTexture(canvas, { wrap: false });
}

// ---------------------------------------------------------------------------
// Box label sprite canvas
// ---------------------------------------------------------------------------
export function drawBoxLabel(canvas, { tier, price, minutes, reqStr, strength, upgraded }) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const r = RARITIES[tier];
  ctx.clearRect(0, 0, W, H);
  // panel
  ctx.save();
  roundRect(ctx, 6, 6, W - 12, H - 12, 34);
  ctx.fillStyle = 'rgba(11, 14, 19, 0.9)'; ctx.fill();
  ctx.strokeStyle = r.color; ctx.lineWidth = 6; ctx.stroke();
  // accent strip
  ctx.save(); roundRect(ctx, 6, 6, W - 12, H - 12, 34); ctx.clip();
  ctx.fillStyle = r.color; ctx.fillRect(0, 0, W, 12);
  ctx.fillStyle = rgba(r.color, 0.16); ctx.fillRect(0, 0, 22, H);
  ctx.restore();
  const locked = strength != null && reqStr > strength;
  ctx.textBaseline = 'middle';
  // title
  ctx.textAlign = 'left';
  const title = `${upgraded ? '★ ' : ''}${r.name}`;
  const px = fitText(ctx, title, W - 70, 52, { weight: 400, family: 'Russo One' });
  ctx.fillStyle = r.color; ctx.fillText(title, 38, 56);
  // line 2
  ctx.font = '800 40px "Manrope", sans-serif';
  ctx.fillStyle = '#ffe9a8'; ctx.fillText(`₽ ${price}`, 38, 122);
  ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText('·', 195, 122);
  ctx.fillStyle = '#d8e7f7'; ctx.fillText(`⏳ ${minutes} мин`, 224, 122);
  // line 3
  ctx.font = '700 32px "Manrope", sans-serif';
  if (locked) {
    ctx.fillStyle = '#ff8190';
    const t = `🔒 Нужна сила ${reqStr} (у тебя ${strength})`;
    fitText(ctx, t, W - 70, 32, { weight: 700, family: 'Manrope' });
    ctx.fillText(t, 38, 178);
  } else {
    ctx.fillStyle = 'rgba(210, 224, 240, 0.8)';
    const line3 = `Сила ${reqStr}${upgraded ? '  ·  ★ редкость выше' : ''}`;
    fitText(ctx, line3, W - 70, 32, { weight: 700, family: 'Manrope' });
    ctx.fillText(line3, 38, 178);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Worker portrait (document photo)
// ---------------------------------------------------------------------------
export function drawPortrait(canvas, attrs) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const skin = SKINS[attrs.skin] || SKINS.light;
  const hair = HAIR_COLORS[attrs.hairColor] || HAIR_COLORS.dark;
  const shirt = SHIRTS[attrs.shirt] || SHIRTS.blue;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  // studio photo background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#b9c6cf'); bg.addColorStop(0.65, '#98a9b4'); bg.addColorStop(1, '#7e909c');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath(); ctx.ellipse(W * 0.28, H * 0.2, W * 0.5, H * 0.35, -0.4, 0, 7); ctx.fill();
  // scale helper relative to 256x300 design
  const sx = W / 256, sy = H / 300;
  const X = (v) => v * sx, Y = (v) => v * sy;
  ctx.save(); ctx.scale(sx, sy);

  // long hair back
  if (attrs.hairStyle === 'long') {
    ctx.fillStyle = hair.hex;
    ctx.beginPath(); ctx.ellipse(128, 146, 76, 88, 0, 0, 7); ctx.fill();
  }
  // shoulders / shirt
  ctx.fillStyle = shirt.hex;
  ctx.beginPath();
  ctx.moveTo(8, 300); ctx.lineTo(18, 244); ctx.quadraticCurveTo(42, 214, 94, 208);
  ctx.lineTo(162, 208); ctx.quadraticCurveTo(214, 214, 238, 244); ctx.lineTo(248, 300); ctx.closePath(); ctx.fill();
  // shirt shading and collar
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.beginPath(); ctx.moveTo(162, 208); ctx.quadraticCurveTo(214, 214, 238, 244); ctx.lineTo(248, 300); ctx.lineTo(182, 300); ctx.closePath(); ctx.fill();
  ctx.fillStyle = shade(shirt.hex, 22);
  ctx.beginPath(); ctx.moveTo(104, 208); ctx.lineTo(128, 238); ctx.lineTo(98, 252); ctx.lineTo(84, 216); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(152, 208); ctx.lineTo(128, 238); ctx.lineTo(158, 252); ctx.lineTo(172, 216); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.moveTo(128, 238); ctx.lineTo(118, 300); ctx.lineTo(138, 300); ctx.closePath(); ctx.fill();

  // neck
  ctx.fillStyle = skin.shade;
  roundRect(ctx, 108, 188, 40, 42, 12); ctx.fill();
  // ears
  ctx.fillStyle = skin.base;
  ctx.beginPath(); ctx.ellipse(63, 132, 13, 19, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(193, 132, 13, 19, 0, 0, 7); ctx.fill();
  ctx.fillStyle = skin.shade;
  ctx.beginPath(); ctx.ellipse(63, 134, 5, 10, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(193, 134, 5, 10, 0, 0, 7); ctx.fill();

  // head
  ctx.fillStyle = skin.base;
  ctx.beginPath(); ctx.ellipse(128, 128, 62, 74, 0, 0, 7); ctx.fill();
  // cheek shading
  ctx.fillStyle = rgba(skin.shade, 0.45);
  ctx.beginPath(); ctx.ellipse(164, 148, 24, 38, 0.15, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.ellipse(104, 104, 30, 36, 0, 0, 7); ctx.fill();

  // hair
  if (attrs.hairStyle !== 'bald') {
    ctx.fillStyle = hair.hex;
    if (attrs.hairStyle === 'short') {
      ctx.beginPath();
      ctx.moveTo(65, 124); ctx.quadraticCurveTo(56, 54, 128, 48);
      ctx.quadraticCurveTo(200, 54, 191, 124);
      ctx.quadraticCurveTo(176, 90, 150, 84); ctx.quadraticCurveTo(118, 98, 92, 86);
      ctx.quadraticCurveTo(78, 98, 65, 124); ctx.closePath(); ctx.fill();
    } else if (attrs.hairStyle === 'long') {
      ctx.beginPath();
      ctx.moveTo(62, 138); ctx.quadraticCurveTo(52, 52, 128, 46);
      ctx.quadraticCurveTo(204, 52, 194, 138);
      ctx.quadraticCurveTo(184, 98, 160, 88); ctx.quadraticCurveTo(140, 72, 128, 88);
      ctx.quadraticCurveTo(116, 72, 96, 88); ctx.quadraticCurveTo(72, 98, 62, 138); ctx.closePath(); ctx.fill();
      // side strands
      ctx.beginPath(); ctx.ellipse(64, 148, 13, 48, 0.08, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(192, 148, 13, 48, -0.08, 0, 7); ctx.fill();
    } else if (attrs.hairStyle === 'curly') {
      for (let i = 0; i < 14; i++) {
        const a = Math.PI + (i / 13) * Math.PI;
        ctx.beginPath(); ctx.arc(128 + Math.cos(a) * 60, 118 + Math.sin(a) * 66, 24, 0, 7); ctx.fill();
      }
      ctx.beginPath(); ctx.ellipse(128, 86, 56, 30, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(70, 120, 16, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(186, 120, 16, 0, 7); ctx.fill();
    }
  } else {
    // bald shine + side hair
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.ellipse(106, 78, 28, 16, -0.4, 0, 7); ctx.fill();
    ctx.fillStyle = hair.hex;
    ctx.beginPath(); ctx.ellipse(67, 124, 7, 20, 0.1, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(189, 124, 7, 20, -0.1, 0, 7); ctx.fill();
  }
  // hat
  if (attrs.hat === 'beanie') {
    ctx.fillStyle = '#8e3940';
    ctx.beginPath(); ctx.ellipse(128, 82, 65, 46, 0, Math.PI, 0); ctx.fill();
    ctx.fillRect(63, 74, 130, 24);
    ctx.fillStyle = '#b9545a'; ctx.fillRect(63, 74, 130, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(63, 92, 130, 6);
  } else if (attrs.hat === 'cap') {
    ctx.fillStyle = '#2f5fa8';
    ctx.beginPath(); ctx.ellipse(128, 84, 65, 46, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#244b87';
    roundRect(ctx, 110, 80, 124, 18, 9); ctx.fill();
    ctx.fillStyle = '#ffcf4a'; ctx.beginPath(); ctx.arc(128, 52, 9, 0, 7); ctx.fill();
  }

  // eyebrows
  ctx.strokeStyle = hair.hex; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(88, 112); ctx.quadraticCurveTo(100, 106, 114, 112); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(142, 112); ctx.quadraticCurveTo(156, 106, 168, 112); ctx.stroke();

  // eyes
  for (const ex of [100, 156]) {
    ctx.fillStyle = '#f8f7f2';
    ctx.beginPath(); ctx.ellipse(ex, 130, 13, 8.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a2d24';
    ctx.beginPath(); ctx.arc(ex, 130, 6, 0, 7); ctx.fill();
    ctx.fillStyle = '#0d0b0a';
    ctx.beginPath(); ctx.arc(ex, 130, 3.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ex - 2, 128, 1.6, 0, 7); ctx.fill();
  }
  // nose
  ctx.strokeStyle = rgba(skin.shade, 0.95); ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(128, 132); ctx.quadraticCurveTo(120, 156, 128, 160); ctx.quadraticCurveTo(135, 162, 140, 157); ctx.stroke();
  // beard
  if (attrs.beard === 'full') {
    ctx.fillStyle = hair.hex;
    ctx.beginPath();
    ctx.moveTo(68, 140); ctx.quadraticCurveTo(70, 200, 128, 214);
    ctx.quadraticCurveTo(186, 200, 188, 140);
    ctx.quadraticCurveTo(174, 170, 150, 164); ctx.quadraticCurveTo(128, 172, 106, 164);
    ctx.quadraticCurveTo(82, 170, 68, 140); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.ellipse(108, 188, 16, 9, -0.4, 0, 7); ctx.fill();
  }
  // mouth
  ctx.strokeStyle = attrs.beard === 'full' ? '#2a1813' : '#8a4a43'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(110, 177); ctx.quadraticCurveTo(128, 185, 146, 177); ctx.stroke();
  // blush
  ctx.fillStyle = 'rgba(214, 102, 96, 0.13)';
  ctx.beginPath(); ctx.ellipse(86, 156, 16, 9, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(170, 156, 16, 9, 0, 0, 7); ctx.fill();
  // glasses
  if (attrs.glasses) {
    ctx.strokeStyle = '#1b1b20'; ctx.lineWidth = 5;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (const ex of [100, 156]) {
      ctx.beginPath(); ctx.arc(ex, 131, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(121, 131); ctx.quadraticCurveTo(128, 125, 135, 131); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(79, 128); ctx.lineTo(64, 124); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(177, 128); ctx.lineTo(192, 124); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(94, 124, 4, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(150, 124, 4, 0, 7); ctx.fill();
  }
  ctx.restore(); // end 256x300 design space

  // photo grain + vignette
  ctx.fillStyle = 'rgba(15, 18, 22, 0.1)';
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * W, y = Math.random() * H;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(10,12,16,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Desk list, kiosk panels, misc
// ---------------------------------------------------------------------------
export function drawListPaper(canvas, employees, shiftNumber) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = '#f2ead7'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(120, 92, 44, 0.08)';
  for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 2);
  ctx.strokeStyle = '#4c3718'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(34, 112); ctx.lineTo(W - 34, 112); ctx.stroke();
  ctx.fillStyle = '#5c431c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 24px "Manrope", sans-serif';
  ctx.fillText(`СМЕНА №${shiftNumber} · СПИСОК СОТРУДНИКОВ`, W / 2, 52);
  ctx.font = '600 19px "Manrope", sans-serif'; ctx.fillStyle = '#80683e';
  ctx.fillText('Имя и кабинет должны совпадать с документом', W / 2, 84);
  const startY = 152, rowH = Math.min(54, (H - startY - 40) / Math.max(employees.length, 1));
  ctx.textAlign = 'left'; ctx.font = '700 24px "Manrope", sans-serif';
  employees.forEach((e, i) => {
    const y = startY + i * rowH + rowH / 2;
    ctx.fillStyle = '#2c2418'; ctx.fillText(`${i + 1}. ${e.name}`, 42, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#6a4f24'; ctx.fillText(`каб. ${e.cabinet}`, W - 42, y);
    ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(86, 64, 30, 0.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(42, y + rowH / 2 - 2); ctx.lineTo(W - 42, y + rowH / 2 - 2); ctx.stroke();
  });
  ctx.fillStyle = '#b13a32'; ctx.beginPath(); ctx.arc(W - 52, 52, 14, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(W - 56, 48, 4, 0, 7); ctx.fill();
}

export function drawKioskPanel(canvas, { key, name, icon, accent, level, max, cost, canAfford }) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = '#11141b'; ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgba(accent, 0.24)); g.addColorStop(0.6, rgba(accent, 0.06)); g.addColorStop(1, 'rgba(0,0,0,0.15)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = accent; ctx.lineWidth = 8; ctx.strokeRect(4, 4, W - 8, H - 8);
  ctx.textBaseline = 'middle';
  // left icon block
  ctx.fillStyle = rgba(accent, 0.18); roundRect(ctx, 26, 26, 150, 150, 28); ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.5); ctx.lineWidth = 4; ctx.stroke();
  ctx.font = '84px "Segoe UI Emoji", "Apple Color Emoji", sans-serif'; ctx.textAlign = 'center';
  ctx.fillStyle = '#fff'; ctx.fillText(icon, 101, 104);
  // title
  ctx.textAlign = 'left'; ctx.fillStyle = accent;
  ctx.font = '400 58px "Russo One", sans-serif';
  let px = 58; while (ctx.measureText(name).width > W - 240 && px > 30) { px -= 2; ctx.font = `400 ${px}px "Russo One", sans-serif`; }
  ctx.fillText(name, 200, 68);
  // level (no progress bars; speed/strength are unlimited, luck is capped)
  ctx.font = '700 28px "Manrope", sans-serif'; ctx.fillStyle = '#d5ddea';
  const capped = Number.isFinite(max);
  ctx.fillText(capped ? `Уровень ${level} / ${max}` : `Уровень ${level} · без ограничений`, 200, 120);
  // price row
  ctx.font = '800 34px "Manrope", sans-serif';
  if (cost == null) {
    ctx.fillStyle = '#78e3a8'; ctx.fillText('МАКСИМАЛЬНЫЙ УРОВЕНЬ', 30, 224);
  } else {
    ctx.fillStyle = canAfford ? '#ffe27a' : '#ff8d9a';
    ctx.fillText(`Цена: ${cost} монет`, 30, 224);
    ctx.font = '700 24px "Manrope", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textAlign = 'right'; ctx.fillText(canAfford ? 'E — КУПИТЬ' : 'НЕ ХВАТАЕТ МОНЕТ', W - 28, 226);
  }
  ctx.strokeStyle = rgba(accent, 0.45); ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(26, 184); ctx.lineTo(W - 26, 184); ctx.stroke();
}

export function drawZoneArchSign(canvas, zone, rarity) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(13, 16, 24, 0.88)';
  roundRect(ctx, 4, 4, W - 8, H - 8, 42); ctx.fill();
  ctx.strokeStyle = rarity.color; ctx.lineWidth = 9; ctx.stroke();
  ctx.fillStyle = rarity.color;
  roundRect(ctx, 18, 18, 116, H - 36, 26); ctx.fill();
  ctx.fillStyle = '#101218'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '400 64px "Russo One", sans-serif';
  ctx.fillText(String(zone.number).padStart(2, '0'), 76, H / 2 + 3);
  ctx.textAlign = 'left'; ctx.fillStyle = rarity.color;
  let px = 84; const title = rarity.name.toUpperCase() + ' ЗОНА';
  while (true) { ctx.font = `400 ${px}px "Russo One", sans-serif`; if (ctx.measureText(title).width <= W - 190 || px <= 34) break; px -= 2; }
  ctx.fillText(title, 156, H * 0.4);
  ctx.font = '700 27px "Manrope", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.fillText(`зона ${zone.number} / ${ZONES.length}  ·  монстр быстрее с каждой зоной`, 158, H * 0.72);
  return finishTexture(canvas, { wrap: false });
}

export function simpleLabelTexture(text, { bg = 'rgba(10,12,16,0.82)', fg = '#fff', accent = '#ffcf4a', w = 512, h = 128, px = 44 } = {}) {
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 3, 3, w - 6, h - 6, 22); ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const size = fitText(ctx, text, w - 46, px, { weight: 400, family: 'Russo One' });
  ctx.fillText(text, w / 2, h / 2 + 2);
  return finishTexture(canvas, { wrap: false });
}

export function skyGradientTexture() {
  const { canvas, ctx } = makeCanvas(64, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1f58d6');
  g.addColorStop(0.42, '#4c9cf5');
  g.addColorStop(0.68, '#9fdcff');
  g.addColorStop(0.86, '#ffe0ad');
  g.addColorStop(1, '#ffb98f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 512);
  return finishTexture(canvas, { wrap: false });
}

export function clearTextureCache() { texCache.clear(); glowCache.clear(); }
