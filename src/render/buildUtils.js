// Shared geometry + material helpers for world construction modules.
import * as THREE from 'three';
import {
  concreteTexture, tileTexture, ceilingTexture, woodTexture, metalPlateTexture,
  signTexture, posterTexture, makeCanvas, drawPoster, finishTexture,
} from './textures.js';

export function retex(tex, rx, ry) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

export function makeFloorMat(base, grout, seed, rx, ry, tiles = 4) {
  const t = retex(tileTexture(base, grout, seed, tiles), rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.84, metalness: 0.04 });
}
export function makeCeilMat(seed, rx, ry) {
  const t = retex(ceilingTexture(seed), rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, metalness: 0.0 });
}
export function makeConcreteMat(base, seed, panels, rx = 1, ry = 1) {
  const t = retex(concreteTexture(base, seed, { panels }), rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.93, metalness: 0.02 });
}

export function createMaterials() {
  const plain = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0.04, ...opts });
  const concreteBase = concreteTexture('#8c9192', 7, { panels: true });
  const concreteLightBase = concreteTexture('#a7a9a6', 18, { panels: true });
  const concreteDarkBase = concreteTexture('#686d70', 33, { panels: true });
  return {
    concrete: new THREE.MeshStandardMaterial({ map: concreteBase, roughness: 0.93 }),
    concreteLight: new THREE.MeshStandardMaterial({ map: concreteLightBase, roughness: 0.94 }),
    concreteDark: new THREE.MeshStandardMaterial({ map: concreteDarkBase, roughness: 0.93 }),
    paintedGreen: plain(0x4f675c, { roughness: 0.88 }),
    paintedBlue: plain(0x455b6b, { roughness: 0.88 }),
    paintedWarm: plain(0x6e5d4d, { roughness: 0.9 }),
    paintedDark: plain(0x2a3038, { roughness: 0.8 }),
    trim: plain(0x3b4046, { roughness: 0.6, metalness: 0.25 }),
    darkMetal: plain(0x22262d, { roughness: 0.45, metalness: 0.65 }),
    chrome: plain(0x9ca4ad, { roughness: 0.28, metalness: 0.85 }),
    steel: plain(0x69717b, { roughness: 0.42, metalness: 0.7 }),
    woodDark: new THREE.MeshStandardMaterial({ map: woodTexture('#4c3625', 12), roughness: 0.78 }),
    woodLight: new THREE.MeshStandardMaterial({ map: woodTexture('#8a633f', 14), roughness: 0.8 }),
    woodDesk: new THREE.MeshStandardMaterial({ map: woodTexture('#5d4633', 16), roughness: 0.62 }),
    black: plain(0x0d0f12, { roughness: 0.6 }),
    white: plain(0xece9e1, { roughness: 0.85 }),
    paper: plain(0xf1e9d6, { roughness: 0.95 }),
    redPaint: plain(0x9e2b35, { roughness: 0.72 }),
    greenPaint: plain(0x2f6a4d, { roughness: 0.72 }),
    bluePaint: plain(0x2f5580, { roughness: 0.72 }),
    yellowPaint: plain(0xd9a520, { roughness: 0.7 }),
    hazardYellow: new THREE.MeshStandardMaterial({ color: 0xffcf32, emissive: 0xff9d00, emissiveIntensity: 0.35, roughness: 0.5 }),
  };
}

export function disposeObject(obj) {
  obj.traverse?.((child) => {
    if (child.geometry) child.geometry.dispose?.();
  });
  obj.parent?.remove(obj);
}

// Axis-aligned box defined by min/max bounds. Bounds are normalized, so
// callers may pass them in any order (e.g. sx * halfWidth for the left side).
export function addBox(parent, x0, x1, y0, y1, z0, z1, mat, { colliders = null, tag = '', collide = false } = {}) {
  const mnX = Math.min(x0, x1), mxX = Math.max(x0, x1);
  const mnY = Math.min(y0, y1), mxY = Math.max(y0, y1);
  const mnZ = Math.min(z0, z1), mxZ = Math.max(z0, z1);
  const geo = new THREE.BoxGeometry(Math.max(0.001, mxX - mnX), Math.max(0.001, mxY - mnY), Math.max(0.001, mxZ - mnZ));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((mnX + mxX) / 2, (mnY + mxY) / 2, (mnZ + mxZ) / 2);
  parent.add(mesh);
  if (collide && colliders) {
    colliders.push({ minX: mnX, maxX: mxX, minY: mnY, maxY: mxY, minZ: mnZ, maxZ: mxZ, tag });
  }
  return mesh;
}

export function addFloorPlane(parent, x0, x1, z0, z1, y, mat) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  parent.add(mesh);
  return mesh;
}

export function addCeilPlane(parent, x0, x1, z0, z1, y, mat) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  parent.add(mesh);
  return mesh;
}

export function addSignPlane(parent, tex, x, y, z, w, h, rotY = 0, { doubleSide = false } = {}) {
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: false, toneMapped: false, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  parent.add(mesh);
  return mesh;
}

export function addFlatSurface(surfaces, minX, maxX, minZ, maxZ, y, { tag = '', checkpoint = false, floor = 0 } = {}) {
  surfaces.push({ type: 'flat', minX, maxX, minZ, maxZ, y, tag, checkpoint, floor });
}

// Wall sign + optional lower painted panel on the inside face.
export function addWallSign(parent, opts) {
  const tex = signTexture(opts);
  return addSignPlane(parent, tex, opts.x, opts.y, opts.z, opts.w, opts.h, opts.rotY || 0);
}

export function addAdPoster(parent, lines, x, y, z, w, h, rotY = 0, opts = {}) {
  const tex = posterTexture(lines, opts);
  return addSignPlane(parent, tex, x, y, z, w, h, rotY);
}

// Dynamic canvas sign helper (returns mutable texture + draw function).
export function makeDynamicPanel(w, h, drawFn) {
  const { canvas, ctx } = makeCanvas(w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const redraw = (data) => { drawFn(ctx, w, h, data, canvas); texture.needsUpdate = true; };
  return { canvas, ctx, texture, redraw };
}

/**
 * A concrete wall segment with a darker/green painted lower band on its inside
 * face. `face` picks which side of the AABB gets the decorative band:
 * '+x' | '-x' | '+z' | '-z'.
 */
export function addDecorWall(parent, colliders, mnX, mxX, mnY, mxY, mnZ, mxZ, mat, {
  bandMat = null, bandHeight = 1.35, face = '-z', tag = 'wall', collide = true,
} = {}) {
  addBox(parent, mnX, mxX, mnY, mxY, mnZ, mxZ, mat, { colliders, collide, tag });
  if (bandMat) {
    const eps = 0.012;
    const bh = Math.min(bandHeight, (mxY - mnY) * 0.55);
    if (face === '-z') addBox(parent, mnX + 0.02, mxX - 0.02, mnY, mnY + bh, mnZ - 0.035, mnZ - eps, bandMat);
    else if (face === '+z') addBox(parent, mnX + 0.02, mxX - 0.02, mnY, mnY + bh, mxZ + eps, mxZ + 0.035, bandMat);
    else if (face === '-x') addBox(parent, mnX - 0.035, mnX - eps, mnY, mnY + bh, mnZ + 0.02, mxZ - 0.02, bandMat);
    else if (face === '+x') addBox(parent, mxX + eps, mxX + 0.035, mnY, mnY + bh, mnZ + 0.02, mxZ - 0.02, bandMat);
    // thin baseboard
    const bb = new THREE.MeshStandardMaterial({ color: 0x2f3338, roughness: 0.7 });
    if (face === '-z') addBox(parent, mnX + 0.015, mxX - 0.015, mnY, mnY + 0.14, mnZ - 0.05, mnZ - 0.02, bb);
    else if (face === '+z') addBox(parent, mnX + 0.015, mxX - 0.015, mnY, mnY + 0.14, mxZ + 0.02, mxZ + 0.05, bb);
    else if (face === '-x') addBox(parent, mnX - 0.05, mnX - 0.02, mnY, mnY + 0.14, mnZ + 0.015, mxZ - 0.015, bb);
    else if (face === '+x') addBox(parent, mxX + 0.02, mxX + 0.05, mnY, mnY + 0.14, mnZ + 0.015, mxZ - 0.015, bb);
  }
}

export function drawCanvasPoster(ctx, w, h, lines, opts = {}) { drawPoster(ctx, w, h, lines, opts); }
export { finishTexture };
