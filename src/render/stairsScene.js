// Staircase tower: 5 floors, flights with gaps, corridor pits, pendulums door,
// moving platforms, strength tape gates and sale doors.
import * as THREE from 'three';
import { STAIRS, FLOORS, WORLD } from '../core/constants.js';
import {
  createMaterials, makeFloorMat, makeCeilMat, addBox, addFloorPlane, addCeilPlane, addSignPlane,
  addFlatSurface, addAdPoster,
} from './buildUtils.js';
import { signTexture } from './textures.js';
import { createHangingBulb, createRadiator, createPottedPlant, glowSprite } from './props.js';

const Y = (f) => f * 3.4;

export function buildStairsScene(scene) {
  const root = new THREE.Group();
  root.name = 'stairs-scene';
  root.visible = false;
  scene.add(root);

  const M = createMaterials();
  const colliders = [];
  const surfaces = [];
  const bulbs = [];
  const gates = [];
  const pendulums = [];
  const platforms = [];
  const doors = [];
  const floorPivots = []; // for HUD floor detection / respawn safety

  const T = WORLD.tower;
  const S = STAIRS;
  const FLIGHT_W = S.flightX; // 2.4
  const zLow = S.flightZLow;  // -22.4
  const zHigh = S.flightZHigh; // -31.5
  const riseTotal = 3.4;

  const rampHeight = (z, f) => Y(f - 1) + ((zLow - z) / (zLow - zHigh)) * riseTotal;

  // side walls (run below ground so the shaft bottom has no slit under the walls)
  const outerMat = M.concrete;
  addBox(root, T.x0 - 0.5, T.x0, -0.6, S.shaftRoof, T.z0 - 0.5, T.z1, outerMat, { colliders, collide: true, tag: 'tower-w' });
  addBox(root, T.x1, T.x1 + 0.5, -0.6, S.shaftRoof, T.z0 - 0.5, T.z1, outerMat, { colliders, collide: true, tag: 'tower-e' });
  addBox(root, T.x0 - 0.5, T.x1 + 0.5, -0.6, S.shaftRoof, T.z0 - 0.5, T.z0, outerMat, { colliders, collide: true, tag: 'tower-far' });
  // near wall with 5m ground-level opening
  addBox(root, T.x0 - 0.5, -2.5, 0, S.shaftRoof, T.z1 - 0.4, T.z1, outerMat, { colliders, collide: true, tag: 'tower-near-w' });
  addBox(root, 2.5, T.x1 + 0.5, 0, S.shaftRoof, T.z1 - 0.4, T.z1, outerMat, { colliders, collide: true, tag: 'tower-near-e' });
  addBox(root, -2.5, 2.5, 3.0, S.shaftRoof, T.z1 - 0.4, T.z1, outerMat, { colliders, collide: true, tag: 'tower-near-lintel' });
  // roof + dark shaft bottom
  addCeilPlane(root, T.x0, T.x1, T.z0, T.z1, S.shaftRoof, makeCeilMat(66, 4, 10));
  {
    const abyss = new THREE.Mesh(new THREE.PlaneGeometry(T.x1 - T.x0, T.z0 - (-22.4) >= 0 ? 1 : 37.1), new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 1 }));
    abyss.rotation.x = -Math.PI / 2; abyss.position.set(0, -0.5, -40.95); root.add(abyss);
  }
  // ground lobby (y=0) in front of flight 1
  {
    addFloorPlane(root, T.x0, T.x1, -22.4, T.z1, 0, makeFloorMat('#5c646c', '#2f343a', 61, 4, 1, 4));
    addBox(root, T.x0, T.x1, -0.3, -0.02, -22.4, T.z1, M.concreteDark);
    addFlatSurface(surfaces, T.x0, T.x1, -22.4, T.z1, 0, { tag: 'stairs-lobby', checkpoint: true, floor: 0 });
    // lobby side wall trims and radiator (only on wall segments, not across the doorway)
    addBox(root, T.x0 + 0.02, -2.52, 0, 1.2, T.z1 - 0.445, T.z1 - 0.405, M.paintedGreen);
    addBox(root, 2.52, T.x1 - 0.02, 0, 1.2, T.z1 - 0.445, T.z1 - 0.405, M.paintedGreen);
    const rad = createRadiator(1.8); rad.position.set(-4.4, 0.55, T.z1 - 0.26); root.add(rad);
    addBox(root, T.x0 + 0.02, -2.52, 0, 0.16, T.z1 - 0.45, T.z1 - 0.4, M.darkMetal);
    addBox(root, 2.52, T.x1 - 0.02, 0, 0.16, T.z1 - 0.45, T.z1 - 0.4, M.darkMetal);
    addSignPlane(root, signTexture({ title: 'ЛЕСТНИЦА', subtitle: '5 этажей · продажа у двери в конце коридора', accent: '#ffa040', width: 1024, height: 190 }), 0, 2.45, T.z1 - 0.43, 4.4, 0.82, Math.PI);
    // stairs info poster on ground near entrance
    addSignPlane(root, signTexture({ title: '↑ ЭТАЖ 1 · БАЗОВЫЙ ×1.0', subtitle: 'выше — сложнее и дороже', accent: '#56d88e', width: 768, height: 150, titlePx: 46 }), -5.0, 2.15, T.z0 + 0.03, 2.7, 0.53, 0);
    // corner decorations on ground
    const plant = createPottedPlant(1.1); plant.position.set(5.6, 0, -21.65); root.add(plant);
    const bulb = createHangingBulb({ x: 0, yTop: 3.1, z: -21.6, wireLength: 0.4, color: 0xffd08a, light: false, phase: 0.2, glowScale: 1.2 });
    root.add(bulb.group); bulbs.push(bulb);
  }
  void floorPivots;

  // ------------------------------------------------------------ per floor
  for (let f = 1; f <= 5; f++) {
    const F = Y(f);
    const floorDef = FLOORS[f - 1];
    const accent = new THREE.Color(floorDef.accent);
    const bandMat = new THREE.MeshStandardMaterial({ color: accent.clone().multiplyScalar(0.34).getHex(), roughness: 0.86 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: floorDef.accent, emissive: floorDef.accent, emissiveIntensity: 0.55, roughness: 0.4 });

    // ---------- landing slab + surface
    const landingMat = makeFloorMat('#6f7378', '#3b3e43', 70 + f, 5, 3, 4);
    addBox(root, T.x0, T.x1, F - 0.28, F, S.landingZ0, S.landingZ1, landingMat);
    addFlatSurface(surfaces, T.x0, T.x1, S.landingZ0, S.landingZ1, F, { tag: `landing-${f}`, checkpoint: true, floor: f });
    // slab edge accent underneath
    addBox(root, T.x0, T.x1, F - 0.32, F - 0.28, S.landingZ1 - 0.08, S.landingZ1, edgeMat);

    // ---------- walkway + connector (extend up to the near wall: no floor slit)
    const walkNearZ = T.z1 - 0.4 + 0.06; // near wall inner face is at z = -21.4
    const walkMat = makeFloorMat('#676b70', '#36393e', 80 + f, 2, 5, 4);
    addBox(root, S.walkwayX0, T.x1, F - 0.28, F, -31.5, walkNearZ, walkMat);
    addFlatSurface(surfaces, S.walkwayX0, T.x1, -31.5, walkNearZ, F, { tag: `walkway-${f}`, checkpoint: true, floor: f });
    addBox(root, S.flightX, S.walkwayX0, F - 0.28, F, -23.4, walkNearZ, walkMat);
    addFlatSurface(surfaces, S.flightX, S.walkwayX0, -23.4, walkNearZ, F, { tag: `connector-${f}`, checkpoint: true, floor: f });
    // railings (colliders + visual)
    const railMat = M.trims || M.steel;
    const addRail = (mnX, mxX, z, { collide = true, h = 1.05, axis = 'x' } = {}) => {
      // axis 'x': rail runs along X at fixed z; axis 'z' not handled here
      addBox(root, mnX, mxX, F + 0.98, F + 1.06, z - 0.05, z + 0.05, railMat);
      addBox(root, mnX, mxX, F + 0.5, F + 0.56, z - 0.03, z + 0.03, railMat);
      const n = Math.max(2, Math.round((mxX - mnX) / 1.2) + 1);
      for (let i = 0; i < n; i++) {
        const x = mnX + (mxX - mnX) * (i / (n - 1));
        addBox(root, x - 0.035, x + 0.035, F, F + 1.02, z - 0.035, z + 0.035, railMat);
      }
      if (collide) colliders.push({ minX: mnX, maxX: mxX, minY: F, maxY: F + 1.1, minZ: z - 0.08, maxZ: z + 0.08, tag: `rail-${f}` });
    };
    // landing south rail (west of stair top)
    addRail(T.x0, -(FLIGHT_W + 0.05), -31.5);
    // connector/walkway south end rail
    addRail(FLIGHT_W - 0.1, T.x1, -21.65);
    // walkway inner rail (between z -31.5 and -23.4), along Z
    {
      const x = FLIGHT_W + 0.82;
      addBox(root, x - 0.05, x + 0.05, F + 0.98, F + 1.06, -31.5, -23.42, railMat);
      addBox(root, x - 0.03, x + 0.03, F + 0.5, F + 0.56, -31.5, -23.42, railMat);
      for (let i = 0; i < 8; i++) {
        const z = -31.5 + (8.08) * (i / 7);
        addBox(root, x - 0.035, x + 0.035, F, F + 1.02, z - 0.035, z + 0.035, railMat);
      }
      colliders.push({ minX: x - 0.08, maxX: x + 0.08, minY: F, maxY: F + 1.1, minZ: -31.5, maxZ: -23.42, tag: `walk-rail-${f}` });
    }

    // ---------- wall at z=-38 flanking the corridor opening + floor lobby
    const openHalf = FLIGHT_W + 0.35;
    // floors 1-4 meet the slab of the floor above (bottom at F+3.12); floor 5 reaches the roof
    const backWallTop = f === 5 ? S.shaftRoof - F + 0.05 : 3.3;
    addBox(root, T.x0, -openHalf, F, F + backWallTop, -38.35, -37.95, M.concrete, { colliders, collide: true, tag: `landing-back-w-${f}` });
    addBox(root, openHalf, T.x1, F, F + backWallTop, -38.35, -37.95, M.concrete, { colliders, collide: true, tag: `landing-back-e-${f}` });
    addBox(root, -openHalf, -FLIGHT_W, F, F + backWallTop, -38.35, -37.95, M.concrete, { colliders, collide: true, tag: `landing-back-lintel-w-${f}` });
    addBox(root, FLIGHT_W, openHalf, F, F + backWallTop, -38.35, -37.95, M.concrete, { colliders, collide: true, tag: `landing-back-lintel-e-${f}` });
    // header above the corridor mouth: seals the gap between corridor ceiling and wall/roof
    addBox(root, -openHalf, openHalf, F + 3.02, F + backWallTop, -38.35, -37.95, M.concrete);
    // corridor ceiling is slightly lower than the header; thin closing strip at the mouth
    addBox(root, -FLIGHT_W, FLIGHT_W, F + 3.03, F + 3.09, -38.05, -37.93, M.concrete);
    // painted lower bands on the landing back wall facing +z
    addBox(root, T.x0 + 0.02, -(openHalf + 0.02), F, F + 1.25, -37.94, -37.9, bandMat);
    addBox(root, openHalf + 0.02, T.x1 - 0.02, F, F + 1.25, -37.94, -37.9, bandMat);
    // floor sign above corridor opening
    const floorSignTex = signTexture({
      title: `ЭТАЖ ${f} · ${floorDef.name.toUpperCase()}`, subtitle: `продажа ×${floorDef.mult}  ·  нужна сила ${floorDef.reqStr}`,
      accent: floorDef.accent, width: 1024, height: 160, titlePx: 62,
    });
    addSignPlane(root, floorSignTex, 0, F + 2.62, -37.92, 6.0, 0.94, 0);
    // Camera-only blocker: the sign hangs in the corridor mouth, so the orbit
    // camera must not sit behind it looking through it (players walk freely).
    colliders.push({
      minX: -3.05, maxX: 3.05, minY: F + 2.1, maxY: F + 3.15, minZ: -38.04, maxZ: -37.84,
      cameraOnly: true, tag: `floor-sign-cam-${f}`,
    });
    // posters / radiator on landing walls
    const posterX = FLIGHT_W + 0.35 + (T.x1 - openHalf) * 0.5;
    addAdPoster(root, [`ЭТАЖ ${f}`, floorDef.name, `×${floorDef.mult}`, 'к продаже'], f % 2 ? -posterX : posterX, F + 1.85, S.landingZ0 + 0.04, 0.95, 1.25, 0, { paper: '#e8dfc8', accent: floorDef.accent === '#ffd44d' ? '#8a6410' : '#8b2f25' });
    if (f === 1 || f === 3) {
      const r = createRadiator(1.7); r.position.set(f === 3 ? -(posterX - 0.9) : (posterX - 0.9), F + 0.55, S.landingZ0 + 0.26); r.rotation.y = 0; root.add(r);
    }
    // lounge props on west half of landing
    if (f === 2 || f === 5) {
      const p = createPottedPlant(1.0); p.position.set(-6.9, F, -33.0); root.add(p);
    }
    if (f === 4) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.0, 1.2), M.woodDark);
      crate.position.set(-6.8, F + 0.5, -34.2); crate.rotation.y = 0.25; root.add(crate);
    }
    // hanging bulb on landing (real light only on floors 1, 3, 5)
    {
      const real = f % 2 === 1;
      const b = createHangingBulb({
        x: 0.4 * (f % 2 ? 1 : -1), yTop: F + 3.35, z: -34.7, wireLength: 1.0,
        color: f === 5 ? 0xffe0a0 : 0xffcf8a, light: real, intensity: f === 5 ? 24 : 20, distance: 11,
        flicker: f === 3, phase: f * 1.3, glowScale: 1.55,
      });
      root.add(b.group); bulbs.push(b);
    }

    // ---------- strength gate (floors 2..5)
    if (floorDef.reqStr > 0) {
      const gate = new THREE.Group();
      const tapeMat = new THREE.MeshStandardMaterial({ color: floorDef.accent, emissive: floorDef.accent, emissiveIntensity: 0.35, roughness: 0.6 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1d23, roughness: 0.55, metalness: 0.3 });
      for (const gy of [0.55, 1.35, 2.0]) {
        addBox(gate, T.x0 + 0.05, T.x1 - 0.05, F + gy - 0.065, F + gy + 0.065, -32.86, -32.78, tapeMat);
      }
      // diagonal hazard stripes group
      const stripeN = Math.max(4, Math.round((T.x1 - T.x0 - 1.2) / 1.42));
      const stripeSpan = T.x1 - T.x0 - 1.6;
      for (let i = 0; i < stripeN; i++) {
        const sx = T.x0 + 0.8 + stripeSpan * (i / Math.max(1, stripeN - 1));
        addBox(gate, sx - 0.3, sx + 0.3, F + 0.81, F + 1.09, -32.9, -32.86, darkMat).rotation.z = 0.7;
      }
      for (const px of [T.x0 + 0.18, T.x1 - 0.18]) {
        addBox(gate, px - 0.12, px + 0.12, F, F + 2.35, -32.98, -32.68, M.steel);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff4055, toneMapped: false }));
        lamp.position.set(px, F + 2.48, -32.83); gate.add(lamp);
      }
      addBox(gate, T.x0 + 0.05, T.x1 - 0.05, F + 2.3, F + 2.36, -32.92, -32.74, M.darkMetal);
      const signTex = signTexture({
        title: `НУЖНА СИЛА ${floorDef.reqStr}`, subtitle: `этаж «${floorDef.name}» · прокачай силу в Центре`,
        accent: '#ff5b6d', bg: '#160d10', width: 1024, height: 190, titlePx: 70,
      });
      addSignPlane(gate, signTex, 0, F + 2.82, -32.72, 5.8, 1.08, 0);
      const gl = glowSprite(0xff4055, 2.2, 0.5); gl.position.set(0, F + 2.2, -32.6); gate.add(gl);
      root.add(gate);
      const gateCollider = { minX: T.x0, maxX: T.x1, minY: F, maxY: F + 2.4, minZ: -33.0, maxZ: -32.7, tag: `gate-${f}`, enabled: true, gateFloor: f };
      colliders.push(gateCollider);
      gates.push({ floor: f, reqStr: floorDef.reqStr, group: gate, collider: gateCollider });

      // ---------- climb barrier at the top of flight f: without enough strength
      // the player physically cannot step onto this floor's landing.
      {
        const climb = new THREE.Group();
        const cTapeMat = new THREE.MeshStandardMaterial({ color: floorDef.accent, emissive: floorDef.accent, emissiveIntensity: 0.4, roughness: 0.6 });
        const cStripeMat = new THREE.MeshStandardMaterial({ color: 0x1a1d23, roughness: 0.6 });
        const halfGate = FLIGHT_W + 0.16;
        for (const sx of [-1, 1]) {
          addBox(climb, sx * halfGate - 0.1, sx * halfGate + 0.1, F - 0.25, F + 2.45, -31.34, -31.14, M.steel);
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff4055, toneMapped: false }));
          lamp.position.set(sx * halfGate, F + 2.56, -31.24); climb.add(lamp);
        }
        for (const gy of [0.55, 1.35, 2.0]) {
          addBox(climb, -halfGate, halfGate, F + gy - 0.065, F + gy + 0.065, -31.29, -31.19, cTapeMat);
        }
        const cN = Math.max(5, Math.round((halfGate * 2 - 0.8) / 1.27));
        for (let i = 0; i < cN; i++) {
          const bx = -(halfGate - 0.65) + (halfGate * 2 - 1.3) * (i / Math.max(1, cN - 1));
          addBox(climb, bx - 0.22, bx + 0.22, F + 0.88, F + 0.98, -31.18, -31.14, cStripeMat).rotation.z = 0.65;
        }
        const cSignTex = signTexture({
          title: `НУЖНА СИЛА ${floorDef.reqStr}`, subtitle: `этаж «${floorDef.name}» закрыт · прокачай силу в Центре`,
          accent: '#ff5b6d', bg: '#160d10', width: 1024, height: 190, titlePx: 70,
        });
        addSignPlane(climb, cSignTex, 0, F + 1.7, -31.13, 5.2, 0.96, 0);
        const cGlow = glowSprite(0xff4055, 2.4, 0.4); cGlow.position.set(0, F + 1.7, -31.05); climb.add(cGlow);
        root.add(climb);
        const climbCollider = { minX: -(halfGate + 0.22), maxX: halfGate + 0.22, minY: F - 0.45, maxY: F + 2.45, minZ: -31.4, maxZ: -31.1, tag: `climb-gate-${f}`, enabled: true, gateFloor: f };
        colliders.push(climbCollider);
        gates.push({ floor: f, reqStr: floorDef.reqStr, group: climb, collider: climbCollider, climb: true });
      }
    }

    // ---------- corridor (x[-FLIGHT_W, FLIGHT_W], z[-59.5,-38])
    const corZ0 = S.corridorZ0, corZ1 = S.corridorZ1;
    const corFloorMat = makeFloorMat('#6a6f75', '#383c42', 90 + f, 2, 6, 4);
    // gaps in floor
    const pits = S.pits[f] || [];
    const gaps = [...pits].sort((a, b) => a[0] - b[0]);
    const solidSegs = [];
    let cursor = corZ0;
    for (const [g0, g1] of gaps) {
      if (g0 > cursor) solidSegs.push([cursor, g0]);
      cursor = Math.max(cursor, g1);
    }
    if (cursor < corZ1) solidSegs.push([cursor, corZ1]);
    for (const [s0, s1] of solidSegs) {
      addBox(root, -FLIGHT_W, FLIGHT_W, F - 0.28, F, s0, s1, corFloorMat);
      addFlatSurface(surfaces, -FLIGHT_W, FLIGHT_W, s0, s1, F, { tag: `corridor-${f}`, checkpoint: true, floor: f });
    }
    // hazard edge strips around every pit (thin lips on the solid floor)
    if (pits.length) {
      for (const [g0, g1] of gaps) {
        addBox(root, -FLIGHT_W + 0.05, FLIGHT_W - 0.05, F - 0.02, F + 0.022, g1 - 0.02, g1 + 0.16, M.hazardYellow);
        addBox(root, -FLIGHT_W + 0.05, FLIGHT_W - 0.05, F - 0.02, F + 0.022, g0 - 0.16, g0 + 0.02, M.hazardYellow);
      }
    }
    // side walls + painted bands
    for (const sx of [-1, 1]) {
      const wx0 = sx < 0 ? -(FLIGHT_W + 0.45) : FLIGHT_W;
      const wx1 = sx < 0 ? -FLIGHT_W : FLIGHT_W + 0.45;
      const wallMesh = addBox(root, wx0, wx1, F, F + 3.1, corZ0, corZ1, M.concrete, { colliders, collide: true, tag: `corr-wall-${f}` });
      void wallMesh;
      // inner painted band
      const bx0 = sx < 0 ? -FLIGHT_W + 0.0 : FLIGHT_W - 0.045;
      const bx1 = sx < 0 ? -FLIGHT_W + 0.045 : FLIGHT_W - 0.0;
      addBox(root, bx0, bx1, F, F + 1.18, corZ0 + 0.3, corZ1 - 0.1, bandMat);
      // doorway trim at corridor entrance
      addBox(root, sx * FLIGHT_W - 0.08, sx * FLIGHT_W + 0.08, F, F + 2.9, corZ1 - 0.16, corZ1 + 0.16, M.steel);
      // wall poster at different z per side
      const pz = sx < 0 ? -42.2 : -50.8;
      addAdPoster(root, sx < 0 ? ['ЭТАЖ', String(f), floorDef.name, 'не беги вниз'] : ['ПРОДАЖА', 'КОРОБОК', `×${floorDef.mult}`, 'дверь в конце'], sx * (FLIGHT_W - 0.045), F + 1.85, pz, 0.86, 1.12, sx < 0 ? Math.PI / 2 : -Math.PI / 2, { paper: '#e7ddc4', accent: '#8f2e24' });
    }
    // ceiling
    addCeilPlane(root, -FLIGHT_W, FLIGHT_W, corZ0, corZ1, F + 3.05, makeCeilMat(100 + f, 1, 6));
    // pipes along ceiling
    for (const px of [FLIGHT_W - 0.55, FLIGHT_W - 0.32]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, corZ1 - corZ0 - 0.8, 7), M.steel);
      pipe.rotation.x = Math.PI / 2; pipe.position.set(px, F + 2.88, (corZ0 + corZ1) / 2); root.add(pipe);
    }
    // corridor bulb (real light only floor 1 and 4)
    {
      const b = createHangingBulb({
        x: 0.15 * (f % 2 ? 1 : -1), yTop: F + 3.05, z: -40.8, wireLength: 0.55,
        color: f === 4 ? 0xffb0a0 : 0xffd08a, light: f === 1 || f === 4, intensity: 17, distance: 9,
        flicker: f === 4 || f === 3, phase: f * 0.9, glowScale: 1.35,
      });
      root.add(b.group); bulbs.push(b);
    }

    // ---------- sale door at corridor end
    {
      const dz = S.doorZ - 0.1; // -59.45 ish in front of outer far wall inner face -59.5
      const doorFrameMat = M.darkMetal;
      // frame (wide double door in the 8 m corridor)
      addBox(root, -2.05, 2.05, F, F + 2.72, dz - 0.1, dz, doorFrameMat);
      const doorMat = new THREE.MeshStandardMaterial({ color: f === 5 ? 0x8a6a23 : 0x394a5a, roughness: 0.48, metalness: 0.55, emissive: floorDef.accent, emissiveIntensity: 0.09 });
      addBox(root, -1.85, 1.85, F + 0.02, F + 2.52, dz, dz + 0.07, doorMat);
      // centre seam
      addBox(root, -0.025, 0.025, F + 0.06, F + 2.48, dz + 0.072, dz + 0.082, M.darkMetal);
      // panels -> text sign
      const signTex = signTexture({
        title: 'ПРОДАЖА КОРОБОК', subtitle: `этаж ${f} · ${floorDef.name} · множитель ×${floorDef.mult}`,
        accent: floorDef.accent, width: 1024, height: 200, titlePx: 66,
      });
      addSignPlane(root, signTex, 0, F + 2.95, dz + 0.09, 3.5, 0.68, 0);
      // door handles + letter slot + green light
      addBox(root, 1.38, 1.46, F + 1.05, F + 1.32, dz + 0.07, dz + 0.15, M.chrome);
      addBox(root, -1.46, -1.38, F + 1.05, F + 1.32, dz + 0.07, dz + 0.15, M.chrome);
      addBox(root, -0.8, 0.8, F + 0.68, F + 0.82, dz + 0.07, dz + 0.09, M.black);
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x4ff29a, toneMapped: false });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.16, 0.07), lampMat);
      lamp.position.set(0, F + 2.58, dz + 0.08); root.add(lamp);
      const gl = glowSprite(0x4ff29a, 1.8, 0.65); gl.position.set(0, F + 2.58, dz + 0.16); root.add(gl);
      // small "open" plate
      const openTex = signTexture({ title: 'ОТКРЫТО · НАЖМИ E', accent: '#4ff29a', width: 768, height: 110, titlePx: 46, bg: '#0e1512', stripe: false });
      addSignPlane(root, openTex, 0, F + 1.95, dz + 0.085, 1.3, 0.19, 0);
      // light over door (emissive, no dynamic light)
      addBox(root, -1.2, 1.2, F + 2.6, F + 2.64, dz + 0.2, dz + 0.32, new THREE.MeshBasicMaterial({ color: 0xc9ffe2, toneMapped: false }));
      addBox(root, -2.2, 2.2, F + 3.03, F + 3.09, dz - 0.15, dz + 0.35, M.darkMetal);
      doors.push({ floor: f, z: dz });
    }

    // ---------- corridor floor obstacles
    if (pits.length) {
      // abyss darkness + spikes / glow under pits
      for (const [g0, g1] of pits) {
        // Keep the pit dressing inside this floor's slab (0.28 thick): tower
        // floors are stacked only 3.4 apart, so a deep pit would poke through
        // the ceiling of the corridor one floor below.
        const depth = 0.24;
        addBox(root, -FLIGHT_W + 0.03, FLIGHT_W - 0.03, F - depth, F - depth + 0.08, g0, g1, new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 1 }));
        if (f === 3) {
          // static spikes look (tips peek just above the floor line)
          const spikeMat = new THREE.MeshStandardMaterial({ color: 0xcfd6df, roughness: 0.35, metalness: 0.7 });
          for (let x = -FLIGHT_W + 0.45; x <= FLIGHT_W - 0.45; x += 0.66) for (let z = g0 + 0.35; z < g1; z += 0.5) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 5), spikeMat);
            sp.position.set(x, F - depth + 0.17, z); root.add(sp);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ flights (ramps + step visuals)
  for (let f = 1; f <= 5; f++) {
    const yBot = Y(f - 1), yTop = Y(f);
    const F = yTop;
    const floorAccent = FLOORS[f - 1].accent;
    const stepMat = new THREE.MeshStandardMaterial({ color: f === 5 ? 0x86703f : 0x7b8086, roughness: 0.82, metalness: 0.05 });
    const stepEdgeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(floorAccent).multiplyScalar(0.45).getHex(), roughness: 0.7 });
    const flightGaps = S.gaps[f] || [];
    const segs = [];
    let cur = zHigh;
    // gaps sorted ascending (more negative first): e.g. [-29.2,-28.0], [-26.4,-25.2]
    const sorted = [...flightGaps].sort((a, b) => a[0] - b[0]);
    for (const [g0, g1] of sorted) {
      if (g0 > cur) segs.push([cur, g0]);
      cur = Math.max(cur, g1);
    }
    if (cur < zLow) segs.push([cur, zLow]);
    for (const [sMinZ, sMaxZ] of segs) {
      surfaces.push({
        type: 'ramp', minX: -FLIGHT_W, maxX: FLIGHT_W, minZ: sMinZ, maxZ: sMaxZ,
        zLow, zHigh, yLow: yBot, yHigh: yTop,
        tag: `flight-${f}`, checkpoint: false, floor: f,
      });
    }
    // visual steps
    const nSteps = 16;
    const run = (zLow - zHigh) / nSteps; // 0.56875
    const rise = riseTotal / nSteps;
    for (let k = 0; k < nSteps; k++) {
      const zNear = zLow - k * run, zFar = zNear - run;
      const zc = (zNear + zFar) / 2;
      let inGap = false;
      for (const [g0, g1] of flightGaps) {
        if (zc < g1 && zc > g0) { inGap = true; break; }
      }
      if (inGap) continue;
      const topY = yBot + (k + 1) * rise;
      const step = new THREE.Mesh(new THREE.BoxGeometry(FLIGHT_W * 2, 0.2, run + 0.02), stepMat);
      step.position.set(0, topY - 0.1, zc);
      root.add(step);
      // tread nosing accent
      const nose = new THREE.Mesh(new THREE.BoxGeometry(FLIGHT_W * 2, 0.035, 0.055), stepEdgeMat);
      nose.position.set(0, topY - 0.02, zNear - 0.028);
      root.add(nose);
      // riser filler beneath (thin) to close gaps visually
      const riser = new THREE.Mesh(new THREE.BoxGeometry(FLIGHT_W * 2, rise, 0.04), stepMat);
      riser.position.set(0, topY - rise / 2 - 0.002, zNear - 0.011);
      root.add(riser);
    }
    // side stringers for continuous flights; segmented ones get beams on solid parts
    for (const [sMinZ, sMaxZ] of segs) {
      const zA = Math.max(sMinZ, zHigh), zB = Math.min(sMaxZ, zLow);
      if (zB - zA < 0.6) continue;
      const yA = rampHeight(zA, f), yB = rampHeight(zB, f);
      const len = Math.hypot(zA - zB, yB - yA);
      const ang = Math.atan2(yB - yA, zB - zA); // zB > zA, moving +z lowers y → correct
      for (const sx of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, len), M.steel);
        beam.position.set(sx * (FLIGHT_W - 0.06), (yA + yB) / 2 - 0.24, (zA + zB) / 2);
        beam.rotation.x = ang;
        root.add(beam);
      }
    }
    // flight bottom/top info plate on wall (skip clutter)
    void yTop;
  }

  // rail / side curved trim? simple handrail along west flight edge (visual only; no collision to keep jumping fair)
  for (let f = 1; f <= 5; f++) {
    const yBot = Y(f - 1), yTop = Y(f);
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, Math.hypot(9.1, 3.4)), M.steel);
      rail.position.set(sx * (FLIGHT_W - 0.04), (yBot + yTop) / 2 + 0.95, (zLow + zHigh) / 2);
      rail.rotation.x = Math.atan2(3.4, 9.1);
      root.add(rail);
    }
  }

  // ------------------------------------------------------------ pendulums (floor 4)
  {
    const f = 4; const F = Y(f);
    const ceilY = F + 3.05;
    // Two hammers per row (left and right halves) cover the 8 m corridor.
    const pendX = 2.05;
    for (const def of S.pendulums) {
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        const offsetX = sx * pendX;
        const phase = def.phase + (sx > 0 ? Math.PI : 0);
        pivot.position.set(offsetX, ceilY, def.z);
        const mount = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.4), M.darkMetal); mount.position.y = 0.02; pivot.add(mount);
        const chainMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.35, metalness: 0.8 });
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 2.15, 7), chainMat); arm.position.y = -1.08; pivot.add(arm);
        const weight = new THREE.Group(); weight.position.y = -2.2;
        const bagMat = new THREE.MeshStandardMaterial({ color: 0x7a2c2a, roughness: 0.82, metalness: 0.08 });
        const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.55, 6, 12), bagMat); weight.add(bag);
        const strapMat = new THREE.MeshStandardMaterial({ color: 0x2a1c15, roughness: 0.8 });
        for (const sy of [-0.25, 0.25]) {
          const strap = new THREE.Mesh(new THREE.TorusGeometry(0.385, 0.035, 6, 18), strapMat);
          strap.rotation.x = Math.PI / 2; strap.position.y = sy; weight.add(strap);
        }
        const hazard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.08), new THREE.MeshStandardMaterial({ color: 0xffcf32, emissive: 0xffa000, emissiveIntensity: 0.5 })); hazard.position.set(0, 0.02, 0.39); weight.add(hazard);
        pivot.add(weight);
        root.add(pivot);
        pendulums.push({
          pivot, weight, z: def.z, offsetX, phase, floor: f,
          length: 2.2, maxAngle: 0.86, omega: 1.72,
          getHead(t) {
            const a = Math.sin(t * this.omega + this.phase) * this.maxAngle;
            return { x: this.offsetX + Math.sin(a) * this.length, y: ceilY - Math.cos(a) * this.length, z: this.z, angle: a };
          },
        });
      }
    }
    // warning sign at corridor entrance
    addSignPlane(root, signTexture({ title: 'ОСТОРОЖНО · МОЛОТЫ', subtitle: 'перепрыгивай или проскакивай между качелями', accent: '#ff6c7a', bg: '#160d10', width: 1024, height: 170, titlePx: 56 }), 0, F + 2.66, -38.25, 5.8, 0.9, 0);
    colliders.push({
      minX: -2.95, maxX: 2.95, minY: F + 2.14, maxY: F + 3.14, minZ: -38.36, maxZ: -38.14,
      cameraOnly: true, tag: `warn-sign-cam-${f}`,
    });
    // hazard floor glow near pendulums
    for (const d of S.pendulums) {
      for (const sx of [-1, 1]) {
        const disk = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24), new THREE.MeshBasicMaterial({ color: 0xffab30, transparent: true, opacity: 0.16, depthWrite: false }));
        disk.rotation.x = -Math.PI / 2; disk.position.set(sx * pendX, F + 0.02, d.z); root.add(disk);
      }
    }
  }

  // ------------------------------------------------------------ moving platforms (floor 5)
  {
    const f = 5; const F = Y(f);
    for (const def of S.platforms) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: 0x4a5563, roughness: 0.45, metalness: 0.6, emissive: 0xffc84a, emissiveIntensity: 0.07 });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.26, def.depth), mat);
      slab.position.y = -0.13; group.add(slab);
      // bright edge strips
      const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, toneMapped: false });
      for (const sz of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(def.width - 0.1, 0.06, 0.09), edgeMat);
        strip.position.set(0, 0.025, sz * (def.depth / 2 - 0.07)); group.add(strip);
      }
      // hazard stripes underneath/front
      const chevMat = new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.7 });
      for (let i = -2; i <= 2; i++) {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.07, 0.02), chevMat);
        ch.position.set(i * 0.8, -0.13, def.depth / 2 + 0.011); ch.rotation.z = 0.6; group.add(ch);
      }
      // corner bumpers
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.14), M.darkMetal);
        post.position.set(sx * (def.width / 2 - 0.07), 0.08, sz * (def.depth / 2 - 0.07)); group.add(post);
      }
      // short piston stub: stays inside the slab zone so it never hangs
      // through the ceiling into the floor 4 corridor below
      const under = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.18, 8), M.steel);
      under.position.y = -0.22; group.add(under);
      const gl = glowSprite(0xffd24a, 2.6, 0.5); gl.position.y = -0.1; group.add(gl);
      root.add(group);
      const nearCenter = def.nearZ - def.depth / 2;
      const farCenter = def.farZ + def.depth / 2;
      platforms.push({
        id: def.id, floor: f, group, width: def.width, depth: def.depth,
        nearZ: def.nearZ, farZ: def.farZ, nearCenter, farCenter, period: def.period, phase: def.phase,
        y: F, x: def.x, z: nearCenter, prevZ: nearCenter,
        update(t) {
          const k = 0.5 - 0.5 * Math.cos(this.phase + (t / this.period) * Math.PI * 2);
          this.prevZ = this.z;
          this.z = this.nearCenter + (this.farCenter - this.nearCenter) * k;
          group.position.set(this.x, F, this.z);
        },
        getSurface() {
          return { type: 'platform', platformId: this.id, minX: this.x - this.width / 2, maxX: this.x + this.width / 2, minZ: this.z - this.depth / 2, maxZ: this.z + this.depth / 2, y: F, tag: `platform-${this.id}`, checkpoint: false, floor: 5, dynamic: true, dz: this.z - this.prevZ };
        },
      });
    }
    // warning sign floor 5
    addSignPlane(root, signTexture({ title: 'ПРОПАСТЬ · ПЛАТФОРМЫ', subtitle: 'дождись платформу и переедь на ней через яму', accent: '#ffd44d', bg: '#141006', width: 1024, height: 170, titlePx: 56 }), 0, F + 2.66, -38.25, 5.8, 0.9, 0);
    colliders.push({
      minX: -2.95, maxX: 2.95, minY: F + 2.14, maxY: F + 3.14, minZ: -38.36, maxZ: -38.14,
      cameraOnly: true, tag: `warn-sign-cam-${f}`,
    });
  }

  // ------------------------------------------------------------ shaft lighting / ambience
  const shaftLight = new THREE.PointLight(0xffcf9a, 22, 22, 1.6);
  shaftLight.position.set(0, 11.5, -26.5); root.add(shaftLight);
  const shaftLight2 = new THREE.PointLight(0x9fc6ff, 16, 20, 1.7);
  shaftLight2.position.set(0, 4.2, -29); root.add(shaftLight2);
  // decorative old pipes running vertically in shaft corner
  for (const [px, pz] of [[8.2, -58.8], [8.05, -58.55], [-8.2, -22.0]]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 20.4, 8), M.steel);
    pipe.position.set(px, 10.2, pz); root.add(pipe);
  }

  return {
    root, colliders, surfaces, bulbs, gates, pendulums, platforms, doors, rampHeight,
    update(dt, t) {
      for (const b of bulbs) b.update(t);
      for (const p of pendulums) {
        const a = Math.sin(t * p.omega + p.phase) * p.maxAngle;
        p.pivot.rotation.z = a;
      }
      for (const pl of platforms) pl.update(t);
    },
    setStrength(strength) {
      for (const g of gates) {
        const locked = strength < g.reqStr;
        g.collider.enabled = locked;
        g.group.visible = locked;
      }
    },
    getDynamicSurfaces() {
      return platforms.map((p) => p.getSurface());
    },
    getPendulumHeads(t) {
      return pendulums.map((p) => p.getHead(t));
    },
  };
}
