// Staircase tower: 6 floors (floor 6 is the biology classroom maze), flights
// with gaps, corridor pits, pendulums, moving platforms, strength tape gates
// and sale doors.
import * as THREE from 'three';
import { STAIRS, FLOORS, WORLD, BIOLOGY_CLASS } from '../core/constants.js';
import { MAZE, getMazeWallSegments } from '../core/biologyMaze.js';
import {
  createMaterials, makeFloorMat, makeCeilMat, addBox, addFloorPlane, addCeilPlane, addSignPlane,
  addFlatSurface, addAdPoster,
} from './buildUtils.js';
import { signTexture } from './textures.js';
import { createHangingBulb, createRadiator, createPottedPlant, glowSprite } from './props.js';

const Y = (f) => f * 3.4;
const NUM_FLOORS = FLOORS.length;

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
  const FLIGHT_W = S.flightX; // 4.0 half-width of flights and corridor
  const zLow = S.flightZLow;  // -22.4 (flights 2..6 bottom)
  const zHigh = S.flightZHigh; // -31.5
  const riseTotal = 3.4;

  // Biology floor (6): the room spans the whole tower width and its walls are
  // painted green; the maze partitions use the exact same green material.
  const bioF = Y(BIOLOGY_CLASS.floor);
  const bioWallMat = new THREE.MeshStandardMaterial({ color: 0x4a8a63, roughness: 0.86 });
  const bioMazeCapMat = new THREE.MeshStandardMaterial({ color: 0x7ef0a2, emissive: 0x3f9b62, emissiveIntensity: 0.35, roughness: 0.6 });
  const mazeGroup = new THREE.Group();
  mazeGroup.name = 'bio-maze';
  root.add(mazeGroup);
  const mazeColliders = [];
  const MAZE_WALL_H = 2.6;
  const rebuildMaze = () => {
    for (const c of mazeColliders) {
      const i = colliders.indexOf(c);
      if (i >= 0) colliders.splice(i, 1);
    }
    mazeColliders.length = 0;
    while (mazeGroup.children.length) {
      const ch = mazeGroup.children[mazeGroup.children.length - 1];
      mazeGroup.remove(ch);
      ch.geometry?.dispose?.();
    }
    const segs = getMazeWallSegments();
    for (const seg of segs) {
      addBox(mazeGroup, seg.minX, seg.maxX, bioF, bioF + MAZE_WALL_H, seg.minZ, seg.maxZ, bioWallMat);
      addBox(mazeGroup, seg.minX + 0.01, seg.maxX - 0.01, bioF + MAZE_WALL_H - 0.12, bioF + MAZE_WALL_H - 0.05, seg.minZ - 0.012, seg.maxZ + 0.012, bioMazeCapMat);
      const col = {
        minX: seg.minX, maxX: seg.maxX, minY: bioF, maxY: bioF + MAZE_WALL_H,
        minZ: seg.minZ, maxZ: seg.maxZ, tag: `maze-${seg.tag}`,
      };
      colliders.push(col);
      mazeColliders.push(col);
    }
    return { segments: segs.length, colliders: mazeColliders.length };
  };

  // Floor 1 starts at firstFlightZLow so the lobby platform in front of the
  // first step is deeper than a narrow strip.
  const rampHeight = (z, f, lowZ = zLow) => Y(f - 1) + ((lowZ - z) / (lowZ - zHigh)) * riseTotal;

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
  // ground lobby (y=0) in front of flight 1: full-width platform extending
  // up to the first step (z = firstFlightZLow)
  const lobbyZ0 = S.firstFlightZLow;
  {
    addFloorPlane(root, T.x0, T.x1, lobbyZ0, T.z1, 0, makeFloorMat('#5c646c', '#2f343a', 61, 5, 1, 4));
    addBox(root, T.x0, T.x1, -0.3, -0.02, lobbyZ0, T.z1, M.concreteDark);
    addFlatSurface(surfaces, T.x0, T.x1, lobbyZ0, T.z1, 0, { tag: 'stairs-lobby', checkpoint: true, floor: 0 });
    // hazard edge strip at the foot of the first flight (visual only)
    addBox(root, -FLIGHT_W, FLIGHT_W, 0.001, 0.014, lobbyZ0 - 0.09, lobbyZ0 + 0.05, M.hazardYellow);
    // lobby side wall trims and radiator (only on wall segments, not across the doorway)
    addBox(root, T.x0 + 0.02, -2.52, 0, 1.2, T.z1 - 0.445, T.z1 - 0.405, M.paintedGreen);
    addBox(root, 2.52, T.x1 - 0.02, 0, 1.2, T.z1 - 0.445, T.z1 - 0.405, M.paintedGreen);
    const rad = createRadiator(1.8); rad.position.set(-4.4, 0.55, T.z1 - 0.26); root.add(rad);
    addBox(root, T.x0 + 0.02, -2.52, 0, 0.16, T.z1 - 0.45, T.z1 - 0.4, M.darkMetal);
    addBox(root, 2.52, T.x1 - 0.02, 0, 0.16, T.z1 - 0.45, T.z1 - 0.4, M.darkMetal);
    addSignPlane(root, signTexture({ title: 'ЛЕСТНИЦА', subtitle: '6 этажей · продажа у двери в конце коридора', accent: '#ffa040', width: 1024, height: 190 }), 0, 2.45, T.z1 - 0.43, 4.4, 0.82, Math.PI);
    // stairs info poster on ground near entrance
    addSignPlane(root, signTexture({ title: '↑ ЭТАЖ 1 · БАЗОВЫЙ ×1.0', subtitle: 'выше — сложнее и дороже', accent: '#56d88e', width: 768, height: 150, titlePx: 46 }), -5.0, 2.15, T.z0 + 0.03, 2.7, 0.53, 0);
    // corner decorations on ground
    const plant = createPottedPlant(1.1); plant.position.set(5.6, 0, -21.65); root.add(plant);
    const bulb = createHangingBulb({ x: 0, yTop: 3.1, z: -21.6, wireLength: 0.4, color: 0xffd08a, light: false, phase: 0.2, glowScale: 1.2 });
    root.add(bulb.group); bulbs.push(bulb);
  }
  void floorPivots;

  // ------------------------------------------------------------ per floor
  for (let f = 1; f <= NUM_FLOORS; f++) {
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
    // The top floor has no floor above it: give its landing a ceiling slab too.
    if (f === NUM_FLOORS) addBox(root, T.x0, T.x1, F + 3.12, F + 3.4, S.landingZ0, S.landingZ1, M.concrete);
    // The biology floor is painted green everywhere — landing walls included.
    if (f === BIOLOGY_CLASS.floor) {
      addBox(root, T.x0, T.x0 + 0.04, F, F + 3.05, S.landingZ0, S.landingZ1, bioWallMat);
      addBox(root, T.x1 - 0.04, T.x1, F, F + 3.05, S.landingZ0, S.landingZ1, bioWallMat);
    }

    // ---------- walkway + connector (extend up to the near wall: no floor slit)
    const walkNearZ = T.z1 - 0.4 + 0.06; // near wall inner face is at z = -21.4
    const walkMat = makeFloorMat('#676b70', '#36393e', 80 + f, 2, 5, 4);
    addBox(root, S.walkwayX0, T.x1, F - 0.28, F, -31.5, walkNearZ, walkMat);
    addFlatSurface(surfaces, S.walkwayX0, T.x1, -31.5, walkNearZ, F, { tag: `walkway-${f}`, checkpoint: true, floor: f });
    addBox(root, S.flightX, S.walkwayX0, F - 0.28, F, -23.4, walkNearZ, walkMat);
    addFlatSurface(surfaces, S.flightX, S.walkwayX0, -23.4, walkNearZ, F, { tag: `connector-${f}`, checkpoint: true, floor: f });
    // Front landing strip in front of the first step of the next flight
    // (floors 1..5). Without it, the area between the flight bottom (zLow)
    // and the near wall was a void, so stepping onto the first step from the
    // near wall side meant jumping over a hole. Covers the full width next to
    // the connector/walkway so the floor is continuous there.
    if (f < NUM_FLOORS) {
      addBox(root, T.x0, S.flightX, F - 0.28, F, zLow, walkNearZ, walkMat);
      addFlatSurface(surfaces, T.x0, S.flightX, zLow, walkNearZ, F, { tag: `front-landing-${f}`, checkpoint: true, floor: f });
    }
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
    // floors 1..(N-1) meet the slab of the floor above (bottom at F+3.12); the top floor reaches the roof
    const backWallTop = f === NUM_FLOORS ? S.shaftRoof - F + 0.05 : 3.3;
    const backWallMat = f === BIOLOGY_CLASS.floor ? bioWallMat : M.concrete;
    addBox(root, T.x0, -openHalf, F, F + backWallTop, -38.35, -37.95, backWallMat, { colliders, collide: true, tag: `landing-back-w-${f}` });
    addBox(root, openHalf, T.x1, F, F + backWallTop, -38.35, -37.95, backWallMat, { colliders, collide: true, tag: `landing-back-e-${f}` });
    addBox(root, -openHalf, -FLIGHT_W, F, F + backWallTop, -38.35, -37.95, backWallMat, { colliders, collide: true, tag: `landing-back-lintel-w-${f}` });
    addBox(root, FLIGHT_W, openHalf, F, F + backWallTop, -38.35, -37.95, backWallMat, { colliders, collide: true, tag: `landing-back-lintel-e-${f}` });
    // header above the corridor mouth: seals the gap between corridor ceiling and wall/roof
    addBox(root, -openHalf, openHalf, F + 3.02, F + backWallTop, -38.35, -37.95, backWallMat);
    // corridor ceiling is slightly lower than the header; thin closing strip at the mouth
    addBox(root, -FLIGHT_W, FLIGHT_W, F + 3.03, F + 3.09, -38.05, -37.93, backWallMat);
    // painted lower bands on the landing back wall facing +z
    addBox(root, T.x0 + 0.02, -(openHalf + 0.02), F, F + 1.25, -37.94, -37.9, bandMat);
    addBox(root, openHalf + 0.02, T.x1 - 0.02, F, F + 1.25, -37.94, -37.9, bandMat);
    // floor sign above corridor opening
    const floorSignTex = signTexture({
      title: `ЭТАЖ ${f} · ${floorDef.name.toUpperCase()}`, subtitle: `продажа ×${floorDef.mult}  ·  нужна сила ${floorDef.reqStr}`,
      accent: floorDef.accent, width: 1024, height: 160, titlePx: 62,
    });
    addSignPlane(root, floorSignTex, 0, F + 2.5, -37.92, 5.8, 0.84, 0);
    // Camera-only blocker: the sign hangs in the corridor mouth, so the orbit
    // camera must not sit behind it looking through it (players walk freely).
    colliders.push({
      minX: -3.05, maxX: 3.05, minY: F + 2.0, maxY: F + 3.0, minZ: -38.04, maxZ: -37.84,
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
    // hanging bulb on landing (real light on floors 1, 3, 5 and the biology floor 6)
    {
      const real = f % 2 === 1 || f === BIOLOGY_CLASS.floor;
      const b = createHangingBulb({
        x: 0.4 * (f % 2 ? 1 : -1), yTop: f === NUM_FLOORS ? F + 3.08 : F + 3.35, z: -34.7, wireLength: 1.0,
        color: f === 5 ? 0xffe0a0 : f === BIOLOGY_CLASS.floor ? 0xd8ffe4 : 0xffcf8a,
        light: real, intensity: f === 5 ? 24 : 20, distance: 11,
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
      // Kept below the ceiling/next slab (F + 3.12): the sign used to poke into it.
      addSignPlane(gate, signTex, 0, F + 2.53, -32.72, 5.6, 0.8, 0);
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

    // ---------- corridor (x[-FLIGHT_W, FLIGHT_W], z[-59.5,-38]);
    // floor 6 is a full-width (x[T.x0, T.x1]) biology classroom room.
    const corZ0 = S.corridorZ0, corZ1 = S.corridorZ1;
    const isBioFloor = f === BIOLOGY_CLASS.floor;
    const corFloorMat = makeFloorMat(isBioFloor ? '#687a70' : '#6a6f75', isBioFloor ? '#35423b' : '#383c42', 90 + f, isBioFloor ? 5 : 2, 6, 4);
    // gaps in floor
    const pits = S.pits[f] || [];
    const gaps = [...pits].sort((a, b) => a[0] - b[0]);
    if (isBioFloor) {
      addBox(root, T.x0, T.x1, F - 0.28, F, corZ0, corZ1, corFloorMat);
      addFlatSurface(surfaces, T.x0, T.x1, corZ0, corZ1, F, { tag: `corridor-${f}`, checkpoint: true, floor: f });
    } else {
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
    }
    // hazard edge strips around every pit (thin lips on the solid floor)
    if (pits.length) {
      for (const [g0, g1] of gaps) {
        addBox(root, -FLIGHT_W + 0.05, FLIGHT_W - 0.05, F - 0.02, F + 0.022, g1 - 0.02, g1 + 0.16, M.hazardYellow);
        addBox(root, -FLIGHT_W + 0.05, FLIGHT_W - 0.05, F - 0.02, F + 0.022, g0 - 0.16, g0 + 0.02, M.hazardYellow);
      }
    }
    // side walls + painted bands
    if (isBioFloor) {
      // The outer tower walls already enclose the full-width room; clad their
      // inner faces in green so the room's walls and the maze walls match.
      addBox(root, T.x0, T.x0 + 0.04, F, F + 3.05, corZ0, corZ1, bioWallMat);
      addBox(root, T.x1 - 0.04, T.x1, F, F + 3.05, corZ0, corZ1, bioWallMat);
      // ...and the far wall behind the sale door (door frame/panels sit in front of it).
      addBox(root, T.x0, T.x1, F, F + 3.05, corZ0, corZ0 + 0.04, bioWallMat);
      addBox(root, T.x0 + 0.04, T.x0 + 0.085, F, F + 1.18, corZ0 + 0.3, corZ1 - 0.1, bandMat);
      addBox(root, T.x1 - 0.085, T.x1 - 0.04, F, F + 1.18, corZ0 + 0.3, corZ1 - 0.1, bandMat);
      addAdPoster(root, ['БИОЛОГИЯ', '6 этаж', 'лабиринт', 'не шуми'], T.x0 + 0.085, F + 1.85, -42.2, 0.86, 1.12, Math.PI / 2, { paper: '#e7ddc4', accent: '#8f2e24' });
      addAdPoster(root, ['ПРОДАЖА', 'КОРОБОК', `×${floorDef.mult}`, 'дверь в конце'], T.x1 - 0.085, F + 1.85, -50.8, 0.86, 1.12, -Math.PI / 2, { paper: '#e7ddc4', accent: '#8f2e24' });
    } else {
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
    }
    // ceiling
    if (isBioFloor) {
      addCeilPlane(root, T.x0, T.x1, corZ0, corZ1, F + 3.05, makeCeilMat(100 + f, 4, 6));
      addBox(root, T.x0, T.x1, F + 3.12, F + 3.4, corZ0, corZ1, M.concrete);
    } else {
      addCeilPlane(root, -FLIGHT_W, FLIGHT_W, corZ0, corZ1, F + 3.05, makeCeilMat(100 + f, 1, 6));
    }
    // pipes along ceiling
    const pipeXs = isBioFloor ? [T.x1 - 0.55, T.x1 - 0.32] : [FLIGHT_W - 0.55, FLIGHT_W - 0.32];
    for (const px of pipeXs) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, corZ1 - corZ0 - 0.8, 7), M.steel);
      pipe.rotation.x = Math.PI / 2; pipe.position.set(px, F + 2.88, (corZ0 + corZ1) / 2); root.add(pipe);
    }
    // corridor bulb (real light only floors 1, 4 and the biology floor 6)
    {
      const b = createHangingBulb({
        x: 0.15 * (f % 2 ? 1 : -1), yTop: F + 3.05, z: -40.8, wireLength: 0.55,
        color: f === 4 ? 0xffb0a0 : f === BIOLOGY_CLASS.floor ? 0xd8ffe4 : 0xffd08a,
        light: f === 1 || f === 4 || f === BIOLOGY_CLASS.floor, intensity: 17, distance: 9,
        flicker: f === 4 || f === 3, phase: f * 0.9, glowScale: 1.35,
      });
      root.add(b.group); bulbs.push(b);
    }

    // ---------- floor 6: biology classroom lighting + sign (maze is rebuilt dynamically)
    if (isBioFloor) {
      const midZ = (MAZE.zEntry + MAZE.zEnd) / 2;
      for (const lx of [-4.6, 4.6]) {
        for (const lz of [midZ + 4.4, midZ - 4.4]) {
          const l = new THREE.PointLight(0xd8ffe4, 11, 16, 1.7);
          l.position.set(lx, F + 2.65, lz); root.add(l);
        }
      }
      // warning/instruction sign over the maze entrance (kept below the ceiling)
      addSignPlane(root, signTexture({
        title: 'УЧИТЕЛЬ БИОЛОГИИ', subtitle: 'не попадись: вопрос за 7 класс · верно +50 · ошибка — конфуз и возврат к началу лабиринта',
        accent: '#7ef0a2', bg: '#0c140f', width: 1024, height: 170, titlePx: 56,
      }), 0, F + 2.54, -38.25, 5.8, 0.78, 0);
      colliders.push({
        minX: -2.95, maxX: 2.95, minY: F + 2.1, maxY: F + 3.0, minZ: -38.36, maxZ: -38.14,
        cameraOnly: true, tag: `bio-warn-sign-cam-${f}`,
      });
    }

    // ---------- sale door at corridor end
    {
      const dz = S.doorZ - 0.1; // -59.45 ish in front of outer far wall inner face -59.5
      const doorFrameMat = M.darkMetal;
      // frame (wide double door in the 8 m corridor)
      addBox(root, -2.05, 2.05, F, F + 2.72, dz - 0.1, dz, doorFrameMat);
      const doorMat = new THREE.MeshStandardMaterial({ color: f === 5 ? 0x8a6a23 : f === BIOLOGY_CLASS.floor ? 0x2f6b4a : 0x394a5a, roughness: 0.48, metalness: 0.55, emissive: floorDef.accent, emissiveIntensity: 0.09 });
      addBox(root, -1.85, 1.85, F + 0.02, F + 2.52, dz, dz + 0.07, doorMat);
      // centre seam
      addBox(root, -0.025, 0.025, F + 0.06, F + 2.48, dz + 0.072, dz + 0.082, M.darkMetal);
      // panels -> text sign. Mounted on the door panels (below the ceiling)
      // instead of sticking up through the corridor ceiling (F + 3.05).
      const signTex = signTexture({
        title: 'ПРОДАЖА КОРОБОК', subtitle: `этаж ${f} · ${floorDef.name} · множитель ×${floorDef.mult}`,
        accent: floorDef.accent, width: 1024, height: 200, titlePx: 62,
      });
      addSignPlane(root, signTex, 0, F + 2.19, dz + 0.09, 2.9, 0.52, 0);
      // door handles + letter slot + green light
      addBox(root, 1.38, 1.46, F + 1.05, F + 1.32, dz + 0.07, dz + 0.15, M.chrome);
      addBox(root, -1.46, -1.38, F + 1.05, F + 1.32, dz + 0.07, dz + 0.15, M.chrome);
      addBox(root, -0.8, 0.8, F + 0.68, F + 0.82, dz + 0.07, dz + 0.09, M.black);
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x4ff29a, toneMapped: false });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.16, 0.07), lampMat);
      lamp.position.set(0, F + 2.58, dz + 0.08); root.add(lamp);
      const gl = glowSprite(0x4ff29a, 1.8, 0.65); gl.position.set(0, F + 2.58, dz + 0.16); root.add(gl);
      // small "open" plate (below the main door sign)
      const openTex = signTexture({ title: 'ОТКРЫТО · НАЖМИ E', accent: '#4ff29a', width: 768, height: 110, titlePx: 46, bg: '#0e1512', stripe: false });
      addSignPlane(root, openTex, 0, F + 1.66, dz + 0.085, 1.3, 0.17, 0);
      // light over door (emissive, no dynamic light)
      addBox(root, -1.2, 1.2, F + 3.0, F + 3.04, dz + 0.2, dz + 0.32, new THREE.MeshBasicMaterial({ color: 0xc9ffe2, toneMapped: false }));
      addBox(root, -2.2, 2.2, F + 2.97, F + 3.02, dz - 0.15, dz + 0.35, M.darkMetal);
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
  for (let f = 1; f <= NUM_FLOORS; f++) {
    const yBot = Y(f - 1), yTop = Y(f);
    const F = yTop;
    // Flight 1 starts at firstFlightZLow: a full platform lies before the first step.
    const lowZ = f === 1 ? S.firstFlightZLow : zLow;
    const floorAccent = FLOORS[f - 1].accent;
    const stepMat = new THREE.MeshStandardMaterial({ color: f === 5 ? 0x86703f : f === BIOLOGY_CLASS.floor ? 0x6f8a7b : 0x7b8086, roughness: 0.82, metalness: 0.05 });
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
    if (cur < lowZ) segs.push([cur, lowZ]);
    for (const [sMinZ, sMaxZ] of segs) {
      surfaces.push({
        type: 'ramp', minX: -FLIGHT_W, maxX: FLIGHT_W, minZ: sMinZ, maxZ: sMaxZ,
        zLow: lowZ, zHigh, yLow: yBot, yHigh: yTop,
        tag: `flight-${f}`, checkpoint: false, floor: f,
      });
    }
    // visual steps
    const nSteps = 16;
    const run = (lowZ - zHigh) / nSteps;
    const rise = riseTotal / nSteps;
    for (let k = 0; k < nSteps; k++) {
      const zNear = lowZ - k * run, zFar = zNear - run;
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
      const zA = Math.max(sMinZ, zHigh), zB = Math.min(sMaxZ, lowZ);
      if (zB - zA < 0.6) continue;
      const yA = rampHeight(zA, f, lowZ), yB = rampHeight(zB, f, lowZ);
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
  for (let f = 1; f <= NUM_FLOORS; f++) {
    const yBot = Y(f - 1), yTop = Y(f);
    const lowZ = f === 1 ? S.firstFlightZLow : zLow;
    const runLen = lowZ - zHigh;
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, Math.hypot(runLen, 3.4)), M.steel);
      rail.position.set(sx * (FLIGHT_W - 0.04), (yBot + yTop) / 2 + 0.95, (lowZ + zHigh) / 2);
      rail.rotation.x = Math.atan2(3.4, runLen);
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
    // warning sign at corridor entrance (below the ceiling)
    addSignPlane(root, signTexture({ title: 'ОСТОРОЖНО · МОЛОТЫ', subtitle: 'перепрыгивай или проскакивай между качелями', accent: '#ff6c7a', bg: '#160d10', width: 1024, height: 170, titlePx: 56 }), 0, F + 2.54, -38.25, 5.8, 0.78, 0);
    colliders.push({
      minX: -2.95, maxX: 2.95, minY: F + 2.1, maxY: F + 3.0, minZ: -38.36, maxZ: -38.14,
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
    // warning sign floor 5 (below the ceiling)
    addSignPlane(root, signTexture({ title: 'ПРОПАСТЬ · ПЛАТФОРМЫ', subtitle: 'дождись платформу и переедь на ней через яму', accent: '#ffd44d', bg: '#141006', width: 1024, height: 170, titlePx: 56 }), 0, F + 2.54, -38.25, 5.8, 0.78, 0);
    colliders.push({
      minX: -2.95, maxX: 2.95, minY: F + 2.1, maxY: F + 3.0, minZ: -38.36, maxZ: -38.14,
      cameraOnly: true, tag: `warn-sign-cam-${f}`,
    });
  }

  // ------------------------------------------------------------ shaft lighting / ambience
  const shaftLight = new THREE.PointLight(0xffcf9a, 22, 22, 1.6);
  shaftLight.position.set(0, 11.5, -26.5); root.add(shaftLight);
  const shaftLight2 = new THREE.PointLight(0x9fc6ff, 16, 20, 1.7);
  shaftLight2.position.set(0, 4.2, -29); root.add(shaftLight2);
  const shaftLight3 = new THREE.PointLight(0xcfe8ff, 16, 20, 1.7);
  shaftLight3.position.set(0, 20.6, -29); root.add(shaftLight3);
  // decorative old pipes running vertically in shaft corner
  for (const [px, pz] of [[8.2, -58.8], [8.05, -58.55], [-8.2, -22.0]]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, S.shaftRoof, 8), M.steel);
    pipe.position.set(px, S.shaftRoof / 2, pz); root.add(pipe);
  }

  // Build the maze walls/colliders for the current layout (re-run on every ascent).
  rebuildMaze();

  return {
    root, colliders, surfaces, bulbs, gates, pendulums, platforms, doors, rampHeight,
    mazeGroup, rebuildMaze,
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
