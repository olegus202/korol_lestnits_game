// Hub + corridors + room shells (Entrance / Upgrades). Field and Staircase
// geometry live in fieldScene.js and stairsScene.js.
import * as THREE from 'three';
import { WORLD, PLAYER, RARITIES } from '../core/constants.js';
import {
  createMaterials, retex, makeFloorMat, makeCeilMat, addBox, addFloorPlane, addCeilPlane,
  addSignPlane, addFlatSurface, addWallSign, addAdPoster, addDecorWall,
} from './buildUtils.js';
import { hubEmblemTexture, signTexture } from './textures.js';
import {
  createHangingBulb, createRadiator, createMailboxes, createBench, createPottedPlant, createTrashBin, createCloud,
} from './props.js';

function wallAlongX(parent, colliders, x0, x1, zCenter, thick, y0, y1, mat, tag = 'wall') {
  return addBox(parent, x0, x1, y0, y1, zCenter - thick / 2, zCenter + thick / 2, mat, { colliders, collide: true, tag });
}
function wallAlongZ(parent, colliders, xCenter, z0, z1, thick, y0, y1, mat, tag = 'wall') {
  return addBox(parent, xCenter - thick / 2, xCenter + thick / 2, y0, y1, z0, z1, mat, { colliders, collide: true, tag });
}

export function buildHubWorld(scene) {
  const root = new THREE.Group();
  root.name = 'hub-world';
  scene.add(root);

  const M = createMaterials();
  const colliders = [];
  const surfaces = [];
  const bulbs = [];
  let deskButtons = null;
  const H = WORLD.hubHalf;       // 8.5
  const CH = WORLD.hubCeil;      // 4.4
  const WALL = 0.5;
  const DOOR_H = 3.0;

  // ------------------------------------------------------------------ HUB
  const hubFloorMat = makeFloorMat('#727b84', '#3b4148', 21, 6, 6, 4);
  addFloorPlane(root, -H, H, -H, H, 0, hubFloorMat);
  addCeilPlane(root, -H, H, -H, H, CH, makeCeilMat(33, 4, 4));
  addFlatSurface(surfaces, -H, H, -H, H, 0, { tag: 'hub', checkpoint: true, floor: 0 });

  // emblem on the floor
  const emblem = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 7.2),
    new THREE.MeshBasicMaterial({ map: hubEmblemTexture(), transparent: true, opacity: 0.82, depthWrite: false, toneMapped: false }),
  );
  emblem.rotation.x = -Math.PI / 2;
  emblem.position.set(0, 0.012, 0);
  root.add(emblem);

  // Visual lower painted band helper (purely decorative, just inside hub walls)
  const bandGreen = M.paintedGreen;
  const bandBlue = M.paintedBlue;
  const bandWarm = M.paintedWarm;

  // --- north wall (stairs opening x in [-2.5, 2.5]) ---
  addBox(root, -H - WALL, -2.5, 0, CH, -H - WALL, -H, M.concrete, { colliders, collide: true, tag: 'hub-n' });
  addBox(root, 2.5, H + WALL, 0, CH, -H - WALL, -H, M.concrete, { colliders, collide: true, tag: 'hub-n' });
  addBox(root, -2.5, 2.5, DOOR_H, CH, -H - WALL, -H, M.concrete, { colliders, collide: true, tag: 'hub-n-lintel' });
  addBox(root, -H + 0.02, -2.52, 0, 1.3, -H + 0.005, -H + 0.045, bandGreen);
  addBox(root, 2.52, H - 0.02, 0, 1.3, -H + 0.005, -H + 0.045, bandGreen);
  // --- south wall (field opening x in [-3, 3]) ---
  addBox(root, -H - WALL, -3, 0, CH, H, H + WALL, M.concrete, { colliders, collide: true, tag: 'hub-s' });
  addBox(root, 3, H + WALL, 0, CH, H, H + WALL, M.concrete, { colliders, collide: true, tag: 'hub-s' });
  addBox(root, -3, 3, DOOR_H, CH, H, H + WALL, M.concrete, { colliders, collide: true, tag: 'hub-s-lintel' });
  addBox(root, -H + 0.02, -3.02, 0, 1.3, H - 0.045, H - 0.005, bandGreen);
  addBox(root, 3.02, H - 0.02, 0, 1.3, H - 0.045, H - 0.005, bandGreen);
  // --- west wall (upgrades opening z in [-2.5, 2.5]) ---
  addBox(root, -H - WALL, -H, 0, CH, -H - WALL, -2.5, M.concrete, { colliders, collide: true, tag: 'hub-w' });
  addBox(root, -H - WALL, -H, 0, CH, 2.5, H + WALL, M.concrete, { colliders, collide: true, tag: 'hub-w' });
  addBox(root, -H - WALL, -H, DOOR_H, CH, -2.5, 2.5, M.concrete, { colliders, collide: true, tag: 'hub-w-lintel' });
  addBox(root, -H + 0.005, -H + 0.045, 0, 1.3, -H + 0.02, -2.52, bandBlue);
  addBox(root, -H + 0.005, -H + 0.045, 0, 1.3, 2.52, H - 0.02, bandBlue);
  // --- east wall (entrance opening z in [-2.5, 2.5]) ---
  addBox(root, H, H + WALL, 0, CH, -H - WALL, -2.5, M.concrete, { colliders, collide: true, tag: 'hub-e' });
  addBox(root, H, H + WALL, 0, CH, 2.5, H + WALL, M.concrete, { colliders, collide: true, tag: 'hub-e' });
  addBox(root, H, H + WALL, DOOR_H, CH, -2.5, 2.5, M.concrete, { colliders, collide: true, tag: 'hub-e-lintel' });
  addBox(root, H - 0.045, H - 0.005, 0, 1.3, -H + 0.02, -2.52, bandBlue);
  addBox(root, H - 0.045, H - 0.005, 0, 1.3, 2.52, H - 0.02, bandBlue);
  // corner pilasters
  for (const [x, z] of [[-H + 0.22, -H + 0.22], [H - 0.22, -H + 0.22], [-H + 0.22, H - 0.22], [H - 0.22, H - 0.22]]) {
    addBox(root, x - 0.24, x + 0.24, 0, CH, z - 0.24, z + 0.24, M.concreteDark);
  }

  // door frames (dark steel trim around the four openings)
  function frameNorth(z, halfW, h) {
    for (const sx of [-1, 1]) addBox(root, sx * halfW - 0.1, sx * halfW + 0.1, 0, h, z - 0.16, z + 0.16, M.steel);
    addBox(root, -halfW - 0.1, halfW + 0.1, h - 0.02, h + 0.18, z - 0.16, z + 0.16, M.steel);
  }
  function frameEast(x, halfD, h) {
    for (const sz of [-1, 1]) addBox(root, x - 0.2, x + 0.2, 0, h, sz * halfD - 0.1, sz * halfD + 0.1, M.steel);
    addBox(root, x - 0.2, x + 0.2, h - 0.02, h + 0.18, -halfD - 0.1, halfD + 0.1, M.steel);
  }
  frameNorth(-H, 2.5, DOOR_H);
  frameNorth(H, 3.0, DOOR_H);
  frameEast(-H, 2.5, DOOR_H);
  frameEast(H, 2.5, DOOR_H);

  // --- Signs above openings inside the hub ---
  addWallSign(root, {
    title: 'ЛЕСТНИЦА', subtitle: '6 этажей · продажа коробок · чем выше, тем дороже',
    accent: '#ffa040', width: 1024, height: 192,
    x: 0, y: 3.68, z: -H + 0.035, w: 4.6, h: 0.86, rotY: 0,
  });
  addWallSign(root, {
    title: 'ПОЛЕ', subtitle: '10 зон · 10 редкостей · 0 IQ MONSTER',
    accent: '#4ee18b', width: 1024, height: 192,
    x: 0, y: 3.68, z: H - 0.035, w: 5.2, h: 0.86, rotY: Math.PI,
  });
  addWallSign(root, {
    title: 'ЗОНА ВХОДА', subtitle: 'проверка документов · смена 15 человек',
    accent: '#50b5ff', width: 1024, height: 192,
    x: H - 0.035, y: 3.68, z: 0, w: 4.3, h: 0.8, rotY: -Math.PI / 2,
  });
  addWallSign(root, {
    title: 'ПРОКАЧКИ', subtitle: 'скорость · сила · удача',
    accent: '#b386ff', width: 1024, height: 192,
    x: -H + 0.035, y: 3.68, z: 0, w: 4.3, h: 0.8, rotY: Math.PI / 2,
  });

  // side wall posters (Podъезд mood, more jokes, fewer boring notices)
  addAdPoster(root, ['ОБЪЯВЛЕНИЕ', 'не бегать', 'по лестнице', 'без коробки'], -5.9, 2.0, -H + 0.04, 1.0, 1.32, 0, { paper: '#e6dcc2', accent: '#8f2a24' });
  addAdPoster(root, ['КОД ОТ', 'ДОМОФОНА', '67-67', 'спроси у Тихона'], 5.9, 2.0, -H + 0.04, 1.0, 1.32, 0, { paper: '#dfe5d4', accent: '#27466f' });
  addAdPoster(root, ['ПОТЕРЯЛСЯ', '0 IQ MONSTER', 'вернуть', 'когда догонит'], -5.8, 2.02, H - 0.04, 1.0, 1.32, Math.PI, { paper: '#efe3c6', accent: '#1d6e48' });
  addAdPoster(root, ['ЛИФТ', 'НЕ РАБОТАЕТ', 'ходите', 'пешком'], 5.8, 2.02, H - 0.04, 1.0, 1.32, Math.PI, { paper: '#e8d9bd', accent: '#8a2d22' });
  addAdPoster(root, ['СДАЁТСЯ', 'КОРОБКА', '6 этаж', 'торг'], H - 0.045, 2.0, 5.9, 1.0, 1.3, -Math.PI / 2, { paper: '#e4d6ec', accent: '#6a3c9c' });
  addAdPoster(root, ['ВНИМАНИЕ', '0 IQ MONSTER', 'спит —', 'не буди'], -H + 0.045, 2.0, -5.9, 1.0, 1.3, Math.PI / 2, { paper: '#e8d7bb', accent: '#a4362a' });

  // Hub props in corners
  const mailbox = createMailboxes();
  mailbox.position.set(-6.4, 1.15, -6.65); mailbox.scale.setScalar(0.92);
  root.add(mailbox);
  addBox(root, -6.95, -5.85, 0.75, 1.75, -6.95, -6.5, M.steel, { colliders, collide: true, tag: 'mailboxes' });
  addBox(root, -6.95, -5.85, 0, 0.75, -6.8, -6.55, M.darkMetal);

  const rad1 = createRadiator(1.9); rad1.position.set(5.9, 0.55, -H + 0.22); rad1.rotation.y = 0; root.add(rad1);
  const rad2 = createRadiator(1.9); rad2.position.set(-4.2, 0.55, H - 0.22); rad2.rotation.y = Math.PI; root.add(rad2);

  const bench = createBench(); bench.position.set(5.65, 0, -4.6); bench.rotation.y = -Math.PI / 2; root.add(bench);
  addBox(root, 5.0, 6.0, 0, 0.95, -5.75, -3.45, M.darkMetal, { colliders, collide: true, tag: 'bench' });

  const plant1 = createPottedPlant(1.05); plant1.position.set(-7.3, 0, -4.55); root.add(plant1);
  const plant2 = createPottedPlant(0.92); plant2.position.set(7.25, 0, 4.35); root.add(plant2);
  addBox(root, -7.65, -6.95, 0, 0.8, -4.9, -4.2, M.paintedWarm, { colliders, collide: true, tag: 'plant' });
  addBox(root, 6.9, 7.6, 0, 0.8, 4.0, 4.7, M.paintedWarm, { colliders, collide: true, tag: 'plant' });

  const bin = createTrashBin(); bin.position.set(6.6, 0, 7.25); root.add(bin);

  // hanging bulbs in hub (3 real lights + 2 glow-only)
  const hubBulbs = [
    { x: 0, y: CH, z: 0.8, wire: 1.25, light: true, intensity: 42, dist: 17, color: 0xffd49a, glow: 2.6, real: 3.0 },
    { x: -5.4, y: CH, z: -4.6, wire: 0.95, light: true, intensity: 26, dist: 12, color: 0xffcf8a, flicker: true, phase: 1.2 },
    { x: 5.4, y: CH, z: 4.4, wire: 1.05, light: true, intensity: 26, dist: 12, color: 0xffd08a, phase: 2.6 },
    { x: 5.6, y: CH, z: -4.4, wire: 0.8, light: false, color: 0xffcf8a, phase: 0.4, glow: 1.7 },
    { x: -5.6, y: CH, z: 4.6, wire: 0.85, light: false, color: 0xffcf8a, phase: 3.4, glow: 1.7 },
  ];
  for (const b of hubBulbs) {
    const bulb = createHangingBulb({
      x: b.x, yTop: b.y, z: b.z, wireLength: b.wire, color: b.color, light: b.light,
      intensity: b.intensity || 22, distance: b.dist || 11, flicker: b.flicker, phase: b.phase || 0,
      glowScale: b.glow || 1.5,
    });
    root.add(bulb.group); bulbs.push(bulb);
  }

  // ------------------------------------------------------- CORRIDORS
  // North corridor (hub -> staircase tower): x[-2.5,2.5], z[-21,-8.5], h 3.2
  const corrFloorMat = makeFloorMat('#646c74', '#343940', 24, 2, 8, 4);
  const corrCeilMat = makeCeilMat(37, 1, 6);
  {
    const z0 = -21, z1 = -8.5, hw = 2.5, ch = 3.2;
    addFloorPlane(root, -hw, hw, z0, z1, 0, corrFloorMat);
    addCeilPlane(root, -hw, hw, z0, z1, ch, corrCeilMat);
    addFlatSurface(surfaces, -hw, hw, z0, z1, 0, { tag: 'north-corridor', checkpoint: true });
    for (const sx of [-1, 1]) {
      addDecorWall(root, colliders, sx * hw, sx * (hw + 0.45), 0, ch, z0, z1, M.concrete, {
        bandMat: bandGreen, bandHeight: 1.25, face: sx < 0 ? '+x' : '-x', tag: 'north-corr-wall',
      });
    }
    // decorative pipes along ceiling
    for (const px of [-1.7, -1.45]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 12.5, 8), M.steel);
      pipe.rotation.x = Math.PI / 2; pipe.position.set(px, 2.95, -14.75); root.add(pipe);
    }
    // floor path arrows / posters
    addAdPoster(root, ['ЛЕСТНИЦА', '↑', 'дальше', 'прямо'], 2.455, 1.95, -14.2, 0.82, 1.08, -Math.PI / 2, { paper: '#efe2c6', accent: '#b76617' });
    addAdPoster(root, ['ТИХОН', 'БЫЛ ЗДЕСЬ', 'мусорить', 'не надо'], -2.455, 1.95, -17.5, 0.82, 1.08, Math.PI / 2, { paper: '#e2dfd0', accent: '#385b3e' });
    for (const [z, phase] of [[-11.2, 0.2], [-15.6, 2.1], [-19.6, 4.2]]) {
      const bulb = createHangingBulb({ x: 0.1, yTop: ch, z, wireLength: 0.55, color: 0xffc878, light: z > -13 || z < -18, intensity: 18, distance: 8.5, flicker: z < -15 && z > -17, phase, glowScale: 1.35 });
      root.add(bulb.group); bulbs.push(bulb);
    }
    addBox(root, -hw, hw, 2.7, 2.76, -15.2, -14.6, M.darkMetal);
  }

  // East corridor (hub -> entrance): x[8.5,20], z[-2.5,2.5], h 3.2
  {
    const x0 = 8.5, x1 = 20, hw = 2.5, ch = 3.2;
    addFloorPlane(root, x0, x1, -hw, hw, 0, corrFloorMat);
    addCeilPlane(root, x0, x1, -hw, hw, ch, corrCeilMat);
    addFlatSurface(surfaces, x0, x1, -hw, hw, 0, { tag: 'east-corridor', checkpoint: true });
    for (const sz of [-1, 1]) {
      addDecorWall(root, colliders, x0, x1, 0, ch, sz * hw, sz * (hw + 0.45), M.concrete, {
        bandMat: bandBlue, bandHeight: 1.25, face: sz < 0 ? '+z' : '-z', tag: 'east-corr-wall',
      });
    }
    addAdPoster(root, ['ПРОПУСКНОЙ', 'РЕЖИМ', 'предъяви', 'документ'], 12.2, 1.9, -2.455, 0.86, 1.1, 0, { paper: '#e8ddc4', accent: '#28528a' });
    addAdPoster(root, ['СМЕНА', '15 ЧЕЛОВЕК', 'ошибка', '−10 монет'], 16.6, 1.9, 2.455, 0.86, 1.1, Math.PI, { paper: '#e9dfca', accent: '#913026' });
    const glassStrip = new THREE.Mesh(new THREE.BoxGeometry(9, 0.16, 0.05), new THREE.MeshStandardMaterial({ color: 0x7fc6ff, emissive: 0x3b93d8, emissiveIntensity: 0.65, roughness: 0.3 }));
    glassStrip.position.set(14.2, 2.2, -2.44); root.add(glassStrip);
    for (const [x, phase] of [[11.0, 0.3], [14.4, 1.7], [17.8, 3.1]]) {
      const bulb = createHangingBulb({ x, yTop: ch, z: 0, wireLength: 0.55, color: 0xbfe2ff, light: x < 13, intensity: 16, distance: 8, flicker: false, phase, glowScale: 1.3 });
      root.add(bulb.group); bulbs.push(bulb);
    }
  }

  // West corridor (hub -> upgrades): x[-20,-8.5], z[-2.5,2.5], h 3.2
  {
    const x0 = -20, x1 = -8.5, hw = 2.5, ch = 3.2;
    addFloorPlane(root, x0, x1, -hw, hw, 0, corrFloorMat);
    addCeilPlane(root, x0, x1, -hw, hw, ch, corrCeilMat);
    addFlatSurface(surfaces, x0, x1, -hw, hw, 0, { tag: 'west-corridor', checkpoint: true });
    for (const sz of [-1, 1]) {
      addDecorWall(root, colliders, x0, x1, 0, ch, sz * hw, sz * (hw + 0.45), M.concrete, {
        bandMat: bandWarm, bandHeight: 1.25, face: sz < 0 ? '+z' : '-z', tag: 'west-corr-wall',
      });
    }
    addAdPoster(root, ['ПРОКАЧКИ', 'СКОРОСТЬ', 'СИЛА', 'УДАЧА'], -12.3, 1.9, 2.455, 0.86, 1.1, Math.PI, { paper: '#e7dcef', accent: '#6a3a9e' });
    addAdPoster(root, ['ХОЧЕШЬ', 'НА 6 ЭТАЖ?', 'качай', 'силу'], -16.7, 1.9, -2.455, 0.86, 1.1, 0, { paper: '#e9dfc8', accent: '#a45c15' });
    for (const [x, phase] of [[-11.2, 0.6], [-14.5, 2.2], [-17.8, 3.9]]) {
      const bulb = createHangingBulb({ x, yTop: ch, z: 0, wireLength: 0.55, color: 0xe4c7ff, light: x > -13, intensity: 15, distance: 8, flicker: false, phase, glowScale: 1.3 });
      root.add(bulb.group); bulbs.push(bulb);
    }
  }

  // South corridor (hub -> field): x[-3,3], z[8.5,20], h 3.2, open exit to sky
  {
    const z0 = 8.5, z1 = 20, hw = 3.0, ch = 3.2;
    addFloorPlane(root, -hw, hw, z0, z1, 0, corrFloorMat);
    addCeilPlane(root, -hw, hw, z0, z1, ch, corrCeilMat);
    addFlatSurface(surfaces, -hw, hw, z0, z1, 0, { tag: 'south-corridor', checkpoint: true });
    for (const sx of [-1, 1]) {
      addDecorWall(root, colliders, sx * hw, sx * (hw + 0.45), 0, ch, z0, z1, M.concrete, {
        bandMat: bandGreen, bandHeight: 1.25, face: sx < 0 ? '+x' : '-x', tag: 'south-corr-wall',
      });
    }
    addAdPoster(root, ['ВЫХОД', 'НА ПОЛЕ', 'возьми коробку', 'и беги назад'], -2.955, 1.9, 11.6, 0.9, 1.14, Math.PI / 2, { paper: '#e9e2c8', accent: '#1d7b4d' });
    addAdPoster(root, ['0 IQ', 'MONSTER', 'спит', 'в каждой зоне'], 2.955, 1.9, 15.8, 0.9, 1.14, -Math.PI / 2, { paper: '#e8d9c0', accent: '#a13325' });
    for (const [z, phase] of [[10.8, 0.4], [14.6, 1.9], [18.2, 3.3]]) {
      const bulb = createHangingBulb({ x: 0, yTop: ch, z, wireLength: 0.5, color: 0xffe0a0, light: z < 13, intensity: 15, distance: 8, flicker: z > 17, phase, glowScale: 1.3 });
      root.add(bulb.group); bulbs.push(bulb);
    }
  }

  // ------------------------------------------------------- ENTRANCE ROOM
  {
    const E = WORLD.entrance; const h = 3.6; const thick = 0.45;
    // floor & ceiling
    addFloorPlane(root, E.x0, E.x1, E.z0, E.z1, 0, makeFloorMat('#5e6a77', '#2f3842', 41, 5, 5, 4));
    addCeilPlane(root, E.x0, E.x1, E.z0, E.z1, h, makeCeilMat(44, 4, 4));
    addFlatSurface(surfaces, E.x0, E.x1, E.z0, E.z1, 0, { tag: 'entrance', checkpoint: true });
    // west wall with corridor opening z[-2.5,2.5]
    addBox(root, E.x0 - thick, E.x0, 0, h, E.z0 - thick, -2.5, M.concrete, { colliders, collide: true, tag: 'entr-w' });
    addBox(root, E.x0 - thick, E.x0, 0, h, 2.5, E.z1 + thick, M.concrete, { colliders, collide: true, tag: 'entr-w' });
    addBox(root, E.x0 - thick, E.x0, 3.0, h, -2.5, 2.5, M.concrete, { colliders, collide: true, tag: 'entr-w-lintel' });
    // north/south/east walls
    addBox(root, E.x0, E.x1 + thick, 0, h, E.z0 - thick, E.z0, M.concrete, { colliders, collide: true, tag: 'entr-n' });
    addBox(root, E.x0, E.x1 + thick, 0, h, E.z1, E.z1 + thick, M.concrete, { colliders, collide: true, tag: 'entr-s' });
    addBox(root, E.x1, E.x1 + thick, 0, h, E.z0, E.z1, M.concrete, { colliders, collide: true, tag: 'entr-e' });
    // painted bands on inner faces
    addBox(root, E.x0, E.x1, 0, 1.25, E.z0 + 0.005, E.z0 + 0.045, bandBlue);
    addBox(root, E.x0, E.x1, 0, 1.25, E.z1 - 0.045, E.z1 - 0.005, bandBlue);
    addBox(root, E.x1 - 0.045, E.x1 - 0.005, 0, 1.25, E.z0 + 0.02, E.z1 - 0.02, M.paintedDark);
    addBox(root, E.x0 - 0.045, E.x0 - 0.005, 0, 1.25, E.z0 + 0.02, -2.52, bandBlue);
    addBox(root, E.x0 - 0.045, E.x0 - 0.005, 0, 1.25, 2.52, E.z1 - 0.02, bandBlue);
    // bulkhead sign over entrance inside
    addWallSign(root, { title: 'ЗОНА ВХОДА', subtitle: 'проверь документ · сверь фото · следи за поведением', accent: '#50b5ff', x: E.x0 + 0.04, y: 3.05, z: 0, w: 4.2, h: 0.72, rotY: Math.PI / 2 });
    // inner corridor-side sign
    addSignPlane(root, signTexture({ title: 'КОНТРОЛЬ', subtitle: 'смена · 15 человек', accent: '#50b5ff', width: 768, height: 192 }), 19.96, 2.55, 0, 2.4, 0.6, -Math.PI / 2);
    // Camera-only blocker for both doorway signs: keeps the orbit camera inside
    // the room instead of parking behind the signs looking through their backs.
    colliders.push({
      minX: 19.84, maxX: 20.14, minY: 2.2, maxY: 3.45, minZ: -2.2, maxZ: 2.2,
      cameraOnly: true, tag: 'entr-door-sign-cam',
    });
    // flooring guide strip to window
    addBox(root, 20.2, 24.8, 0.004, 0.012, -0.06, 0.06, M.bluePaint);
    // waiting area benches along west wall
    for (const z of [-6.2, 5.4]) {
      const b = createBench(); b.position.set(E.x0 + 0.95, 0, z); b.rotation.y = Math.PI / 2; root.add(b);
      addBox(root, E.x0, E.x0 + 1.35, 0, 0.95, z - 1.1, z + 1.1, M.darkMetal, { colliders, collide: true, tag: 'entr-bench' });
    }
    // plants corners
    const ep = createPottedPlant(1.0); ep.position.set(E.x0 + 0.9, 0, -7.1); root.add(ep);
    const ep2 = createPottedPlant(1.0); ep2.position.set(E.x1 - 0.9, 0, -7.1); root.add(ep2);
    addBox(root, E.x0 + 0.4, E.x0 + 1.4, 0, 0.8, -7.6, -6.6, M.paintedWarm, { colliders, collide: true, tag: 'entr-plant' });
    // clerk-side counter cabinet below desk (player side front)
    const deskMat = M.woodDesk;
    addBox(root, 25.0, 26.55, 0, 0.86, -1.0, 1.0, deskMat, { colliders, collide: true, tag: 'desk-base' });
    addBox(root, 24.8, 26.72, 0.86, 0.98, -2.35, 2.35, deskMat, { colliders, collide: true, tag: 'desk-top' });
    // The desktop is a real standable surface: jumping onto it must land on
    // the wood instead of falling into the narrow slot between the desk
    // collider and the glass wall.
    addFlatSurface(surfaces, 24.8, 26.72, -2.35, 2.35, 0.98, { tag: 'desk-top', checkpoint: false });
    // desk side drawers visual seams
    for (const sx of [25.45, 26.1]) {
      addBox(root, sx - 0.008, sx + 0.008, 0.05, 0.82, 0.995, 1.006, M.darkMetal);
    }
    // desk trinkets: monitor, lamp, stamp, telephone
    const monitor = new THREE.Group();
    const monScreen = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.48, 0.05), new THREE.MeshStandardMaterial({ color: 0x0c1118, roughness: 0.35 }));
    monScreen.position.y = 0.24; monitor.add(monScreen);
    const monGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.4), new THREE.MeshBasicMaterial({ map: signTexture({ title: 'СМЕНА', subtitle: 'проверка документов', accent: '#50b5ff', width: 512, height: 256, height2: 0 }), toneMapped: false }));
    monGlow.position.set(0, 0.24, -0.028); monGlow.rotation.y = Math.PI; monitor.add(monGlow);
    const monStand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.1), M.darkMetal); monStand.position.y = -0.09; monitor.add(monStand);
    const monBase = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 0.22), M.darkMetal); monBase.position.y = -0.18; monitor.add(monBase);
    monitor.position.set(26.24, 1.28, 2.0); monitor.rotation.y = Math.PI - 0.55; root.add(monitor);

    // desk lamp
    const lampG = new THREE.Group();
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.04, 12), M.darkMetal); lampG.add(lampBase);
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.52, 6), M.darkMetal); lampPole.position.y = 0.27; lampG.add(lampPole);
    const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.19, 14, 1, true), new THREE.MeshStandardMaterial({ color: 0x2b4f76, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide }));
    lampShade.position.set(0.1, 0.55, 0); lampShade.rotation.z = -0.6; lampG.add(lampShade);
    const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe6b0, toneMapped: false }));
    lampBulb.position.set(0.21, 0.47, 0); lampG.add(lampBulb);
    const lampGlow = createHangingBulb; // (not used)
    const lp = new THREE.PointLight(0xffd29a, 12, 7, 1.8); lp.position.set(0.22, 0.42, 0); lampG.add(lp);
    lampG.position.set(25.15, 0.98, 1.85); lampG.rotation.y = 0.5; root.add(lampG);

    // desk buttons (3D clickable-ish): green & red big buttons near front edge
    function makeDeskButton(color, x, z, label) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.08, 18), M.darkMetal); base.position.y = 0.04; g.add(base);
      const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, roughness: 0.35 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.17, 0.11, 18), mat); cap.position.y = 0.12; g.add(cap);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.02, 6, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.09; g.add(ring);
      g.position.set(x, 0.98, z);
      root.add(g);
      return { group: g, cap, mat };
    }
    const btnGreen = makeDeskButton(0x24d17a, 25.2, -1.72, 'green');
    const btnRed = makeDeskButton(0xff3f55, 25.2, -1.18, 'red');
    deskButtons = { green: btnGreen, red: btnRed };
    // labels on desk
    const labelG = signTexture({ title: '✓ ДОПУСТИТЬ', accent: '#24d17a', width: 384, height: 96, titlePx: 36, bg: '#0d1411', stripe: false });
    const labelR = signTexture({ title: '✕ АНОМАЛИЯ', accent: '#ff3f55', width: 384, height: 96, titlePx: 36, bg: '#160d10', stripe: false });
    // Flat labels on the desktop, oriented to read from the player's side (-X).
    const labelGMesh = addSignPlane(root, labelG, 25.2, 0.992, -2.14, 0.54, 0.135, 0, {});
    labelGMesh.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    const labelRMesh = addSignPlane(root, labelR, 25.2, 0.992, -0.72, 0.54, 0.135, 0, {});
    labelRMesh.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);

    // telephone
    const phone = new THREE.Group();
    const pBase = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.32), M.darkMetal); phone.add(pBase);
    const pHandle = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.26, 4, 8), M.black); pHandle.rotation.z = Math.PI / 2; pHandle.position.y = 0.09; phone.add(pHandle);
    phone.position.set(25.25, 1.02, 0.9); phone.rotation.y = 0.3; root.add(phone);

    // paper stacks + stamp
    // (the dynamic desk list sheet is added by the entrance system on top of this pad)

    // Glass partition wall (x = E.glassX = 27.05), with metal frames and blue-ish glass
    {
      const gx = E.glassX;
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0x9fd6ff, transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0.1,
        transmission: 0.0, side: THREE.DoubleSide, depthWrite: false,
      });
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(E.z1 - E.z0 - 0.4, 2.9), glassMat);
      glass.rotation.y = Math.PI / 2; glass.position.set(gx, 1.55, 0); root.add(glass);
      // Collision wall: a single thick solid slab covering the whole partition
      // from floor to ceiling. It overlaps the desktop edge (24.8..26.72) so
      // there is no slot to squeeze through, and it cannot be jumped over
      // (players jump ~1.2 m; the slab is 3.6 m tall).
      colliders.push({ minX: 26.72, maxX: gx + 0.25, minY: 0, maxY: h, minZ: E.z0, maxZ: E.z1, tag: 'glass-wall' });
      // vertical frames
      for (const z of [E.z0 + 0.1, -4.3, -1.45, 1.45, 4.3, E.z1 - 0.1]) {
        addBox(root, gx - 0.06, gx + 0.06, 0, h, z - 0.055, z + 0.055, M.steel);
      }
      // horizontal bars: counter sill, top, mid
      addBox(root, gx - 0.12, gx + 0.12, 0, 0.98, E.z0, E.z1, M.steel);
      addBox(root, gx - 0.14, gx + 0.14, 0.96, 1.05, E.z0, E.z1, M.chrome);
      addBox(root, gx - 0.08, gx + 0.08, 2.82, 3.0, E.z0, E.z1, M.steel);
      addBox(root, gx - 0.06, gx + 0.06, 2.05, 2.15, E.z0, E.z1, M.steel);
      // frosted lower strip on glass for privacy (player can still see above it)
      addBox(root, gx - 0.01, gx + 0.01, 1.05, 1.42, E.z0 + 0.2, -1.55, new THREE.MeshStandardMaterial({ color: 0xaac7da, transparent: true, opacity: 0.42, roughness: 0.8 }));
      addBox(root, gx - 0.01, gx + 0.01, 1.05, 1.42, 1.55, E.z1 - 0.2, new THREE.MeshStandardMaterial({ color: 0xaac7da, transparent: true, opacity: 0.42, roughness: 0.8 }));
      // sign above glass inside
      // Bulkhead above the glass: closes the strip between glass top (y=3.0) and ceiling.
      addBox(root, gx - 0.09, gx + 0.09, 3.0, h, E.z0, E.z1, M.concrete);
      addSignPlane(root, signTexture({ title: 'ПРОВЕРКА ДОКУМЕНТОВ', subtitle: 'сверь имя · кабинет · фото · поведение', accent: '#50b5ff', width: 1024, height: 200 }), gx - 0.105, 3.05, 0, 5.2, 1.0, -Math.PI / 2);
      // speaker grille near window
      addBox(root, gx - 0.08, gx - 0.02, 1.55, 1.85, 2.5, 3.0, M.darkMetal);
      // queue stanchions
      for (const z of [-0.9, 0.9]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.95, 8), M.chrome); post.position.set(26.82, 0.475, 1.25 * Math.sign(z) + 0.1); root.add(post); // decorative only
        void z;
      }
      // camera domes
      for (const [cx, cz] of [[22.5, -6.5], [31.5, 5.8]]) {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.3, metalness: 0.5 }));
        dome.rotation.x = Math.PI; dome.position.set(cx, h - 0.02, cz); root.add(dome);
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff3344, toneMapped: false }));
        led.position.set(cx + 0.1, h - 0.14, cz + 0.08); root.add(led);
      }
    }

    // ---- Workers' hall (behind glass) x[27.2, 34], z[-8,8]
    // vertical wall panels, back wall, floor, ceiling
    addFloorPlane(root, 27.2, E.x1, E.z0, E.z1, 0.0, makeFloorMat('#4e5864', '#282f38', 43, 4, 5, 4));
    addCeilPlane(root, 27.2, E.x1, E.z0, E.z1, h, makeCeilMat(46, 3, 4));
    addFlatSurface(surfaces, 27.2, E.x1, E.z0, E.z1, 0, { tag: 'entrance-hall' });
    // corridor path visual (workers walk in Z direction from south +6.8 to window, then left -Z or right +Z)
    const hallFloorStripe = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.1), new THREE.MeshBasicMaterial({ color: 0x4b7ba6, transparent: true, opacity: 0.55 }));
    hallFloorStripe.rotation.x = -Math.PI / 2; hallFloorStripe.position.set(29.3, 0.01, 0.2); hallFloorStripe.rotation.z = Math.PI / 2; hallFloorStripe.scale.y = 125; root.add(hallFloorStripe);
    // hall back wall: lockers, numbered doors, clock, posters
    const lockerMat = new THREE.MeshStandardMaterial({ color: 0x5c7388, roughness: 0.52, metalness: 0.42 });
    for (let iz = 0; iz < 6; iz++) {
      const locker = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.9, 0.72), lockerMat);
      locker.position.set(E.x1 - 0.36, 1.0, -6.2 + iz * 0.8); root.add(locker);
      for (let k = 0; k < 3; k++) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.025, 0.32), M.darkMetal);
        vent.position.set(E.x1 - 0.545, 1.65 - k * 0.06, -6.2 + iz * 0.8); root.add(vent);
      }
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.035), M.chrome);
      handle.position.set(E.x1 - 0.55, 1.08, -5.92 + iz * 0.8); root.add(handle);
    }
    // second locker row south
    for (let iz = 0; iz < 6; iz++) {
      const locker = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.9, 0.72), lockerMat);
      locker.position.set(E.x1 - 0.36, 1.0, 1.7 + iz * 0.8); root.add(locker);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.035), M.chrome);
      handle.position.set(E.x1 - 0.55, 1.08, 2.0 + iz * 0.8); root.add(handle);
    }
    // doors north and south in worker hall
    for (const [dz, title] of [[-6.6, 'ВЫХОД ←'], [6.6, 'ВХОД']]) {
      addBox(root, 28.3, 30.3, 0, 2.3, dz - 0.06, dz + 0.06, dz < 0 ? M.paintedDark : M.bluePaint);
      addBox(root, 30.3, 30.42, 0.95, 1.15, dz - 0.11, dz + 0.1, M.chrome);
      addSignPlane(root, signTexture({ title, accent: dz < 0 ? '#ff6b7a' : '#6fd3ff', width: 384, height: 120, titlePx: 54, stripe: false }), 29.3, 2.62, dz - (dz < 0 ? -0.07 : 0.07), 1.7, 0.5, dz < 0 ? 0 : Math.PI);
    }
    // posters in hall
    addAdPoster(root, ['ПРАВИЛА', 'СМЕНЫ', '1. Документ', '2. Список', '3. Не паниковать'], E.x1 - 0.045, 1.95, -1.4, 0.84, 1.1, -Math.PI / 2, { paper: '#e8dfc8', accent: '#265086' });
    addAdPoster(root, ['ОНИ', 'СРЕДИ НАС?', 'смотри', 'в глаза'], E.x1 - 0.045, 1.95, 1.0, 0.84, 1.1, -Math.PI / 2, { paper: '#e2d8c5', accent: '#8e2a26' });
    // wall clock
    const clockC = document.createElement('canvas'); clockC.width = 256; clockC.height = 256;
    const cctx = clockC.getContext('2d');
    cctx.fillStyle = '#f2eee3'; cctx.beginPath(); cctx.arc(128, 128, 118, 0, 7); cctx.fill();
    cctx.strokeStyle = '#22262c'; cctx.lineWidth = 14; cctx.stroke();
    cctx.strokeStyle = '#22262c'; cctx.lineWidth = 6;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; cctx.beginPath(); cctx.moveTo(128 + Math.cos(a) * 88, 128 + Math.sin(a) * 88); cctx.lineTo(128 + Math.cos(a) * 104, 128 + Math.sin(a) * 104); cctx.stroke(); }
    cctx.lineWidth = 10; cctx.beginPath(); cctx.moveTo(128, 128); cctx.lineTo(128 + 40, 128 - 42); cctx.stroke();
    cctx.lineWidth = 7; cctx.beginPath(); cctx.moveTo(128, 128); cctx.lineTo(128 - 18, 128 - 80); cctx.stroke();
    cctx.fillStyle = '#b1322a'; cctx.beginPath(); cctx.arc(128, 128, 9, 0, 7); cctx.fill();
    const clockTex = new THREE.CanvasTexture(clockC); clockTex.colorSpace = THREE.SRGBColorSpace;
    addSignPlane(root, clockTex, E.x1 - 0.045, 2.7, -3.6, 0.62, 0.62, -Math.PI / 2);
    // hall lights: cool fluorescent boxes
    for (const z of [-4.5, 0, 4.5]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 2.6), new THREE.MeshBasicMaterial({ color: 0xd7efff, toneMapped: false }));
      panel.position.set(30.6, h - 0.08, z); root.add(panel);
    }
    const hallLight = new THREE.PointLight(0xcfe9ff, 20, 15, 1.5); hallLight.position.set(30.4, 3.1, 0); root.add(hallLight);
    // player-side lights
    const pl1 = new THREE.PointLight(0xffd49a, 24, 14, 1.7); pl1.position.set(22.3, 3.0, 0); root.add(pl1);
    const pl2 = new THREE.PointLight(0xbfdcff, 12, 10, 1.7); pl2.position.set(26.2, 2.8, -4.6); root.add(pl2);
    for (const [x, z, phase, light] of [[22.4, -4.2, 0.4, false], [22.4, 4.2, 1.7, false], [25.8, -4.8, 2.8, true]]) {
      const bulb = createHangingBulb({ x, yTop: h, z, wireLength: 0.65, color: 0xffd49a, light, intensity: 14, distance: 7, flicker: z < -3, phase, glowScale: 1.3 });
      root.add(bulb.group); bulbs.push(bulb);
    }
    // noticeboard on north wall of player room
    addWallSign(root, { title: 'СПИСОК НА СТОЛЕ', subtitle: 'имя и кабинет — из списка · фото — из документа', accent: '#ffcf4a', width: 900, height: 170, x: 23.2, y: 2.6, z: E.z0 + 0.035, w: 4.2, h: 0.8, rotY: 0 });
    addAdPoster(root, ['ПАМЯТКА', 'АНОМАЛИЯ —', 'это красная', 'кнопка'], 22.0, 1.85, E.z0 + 0.045, 0.95, 1.2, 0, { paper: '#e9dec6', accent: '#a4322c' });
    addAdPoster(root, ['ВЕРНО', '+5 МОНЕТ', 'ОШИБКА', '−10 МОНЕТ'], 24.2, 1.85, E.z0 + 0.045, 0.95, 1.2, 0, { paper: '#e6e3ce', accent: '#24744b' });
    // desk 3D list paper (rendered by entrance system too but static placeholder here)
    const staticPaper = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.015, 0.46), M.paper);
    staticPaper.position.set(25.56, 0.986, 0.44); root.add(staticPaper);
    void RARITIES; void PLAYER; void retex; void addWallSign;
  }

  // ------------------------------------------------------- UPGRADES ROOM
  {
    const U = WORLD.upgrades; const h = 3.6; const thick = 0.45;
    addFloorPlane(root, U.x0, U.x1, U.z0, U.z1, 0, makeFloorMat('#585d69', '#2c2f38', 51, 5, 5, 4));
    addCeilPlane(root, U.x0, U.x1, U.z0, U.z1, h, makeCeilMat(54, 4, 4));
    addFlatSurface(surfaces, U.x0, U.x1, U.z0, U.z1, 0, { tag: 'upgrades', checkpoint: true });
    // east wall with opening z[-2.5,2.5]
    addBox(root, U.x1, U.x1 + thick, 0, h, U.z0 - thick, -2.5, M.concrete, { colliders, collide: true, tag: 'upgr-e' });
    addBox(root, U.x1, U.x1 + thick, 0, h, 2.5, U.z1 + thick, M.concrete, { colliders, collide: true, tag: 'upgr-e' });
    addBox(root, U.x1, U.x1 + thick, 3.0, h, -2.5, 2.5, M.concrete, { colliders, collide: true, tag: 'upgr-e-lintel' });
    addBox(root, U.x0 - thick, U.x0, 0, h, U.z0 - thick, U.z1 + thick, M.concrete, { colliders, collide: true, tag: 'upgr-w' });
    addBox(root, U.x0, U.x1, 0, h, U.z0 - thick, U.z0, M.concrete, { colliders, collide: true, tag: 'upgr-n' });
    addBox(root, U.x0, U.x1, 0, h, U.z1, U.z1 + thick, M.concrete, { colliders, collide: true, tag: 'upgr-s' });
    addBox(root, U.x0 + 0.02, U.x1 - 0.02, 0, 1.25, U.z0 + 0.005, U.z0 + 0.045, M.paintedWarm);
    addBox(root, U.x0 + 0.02, U.x1 - 0.02, 0, 1.25, U.z1 - 0.045, U.z1 - 0.005, M.paintedWarm);
    addBox(root, U.x0 + 0.005, U.x0 + 0.045, 0, 1.25, U.z0 + 0.02, U.z1 - 0.02, bandWarm);
    addBox(root, U.x1 - 0.045, U.x1 - 0.005, 0, 1.25, U.z0 + 0.02, -2.52, bandWarm);
    addBox(root, U.x1 - 0.045, U.x1 - 0.005, 0, 1.25, 2.52, U.z1 - 0.02, bandWarm);
    // entry inner sign
    addWallSign(root, { title: 'ПРОКАЧКИ', subtitle: 'скорость · сила · удача — трать монеты с умом', accent: '#b386ff', x: U.x1 - 0.04, y: 3.05, z: 0, w: 4.2, h: 0.72, rotY: -Math.PI / 2 });
    // corridor-side sign
    addSignPlane(root, signTexture({ title: 'ПРОКАЧКИ', subtitle: '3 киоска · нажми E', accent: '#b386ff', width: 768, height: 192 }), -19.96, 2.55, 0, 2.4, 0.6, Math.PI / 2);
    colliders.push({
      minX: -20.14, maxX: -19.84, minY: 2.2, maxY: 3.45, minZ: -2.2, maxZ: 2.2,
      cameraOnly: true, tag: 'upgr-door-sign-cam',
    });
    // floor lane lights
    addBox(root, -31.8, -20.4, 0.004, 0.012, -0.06, 0.06, M.paintedWarm);
    // rugs under kiosks
    for (const z of [-4.8, 0, 4.8]) {
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.2), new THREE.MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.95 }));
      rug.rotation.x = -Math.PI / 2; rug.position.set(-30.2, 0.011, z); root.add(rug);
    }
    // wall posters
    addAdPoster(root, ['СКОРОСТЬ', '+0.36 к бегу', 'за уровень', 'качай ⚡'], U.x0 + 0.045, 2.05, -5.9, 1.0, 1.32, Math.PI / 2, { paper: '#dfe9f2', accent: '#1e6b9d' });
    addAdPoster(root, ['СИЛА', 'открывает', 'этажи', 'и коробки'], U.x0 + 0.045, 2.05, 0, 1.0, 1.32, Math.PI / 2, { paper: '#f0e2d2', accent: '#a2581b' });
    addAdPoster(root, ['УДАЧА', '+5% к цене', 'редкие коробки', 'и смена'], U.x0 + 0.045, 2.05, 5.9, 1.32, 1.32, Math.PI / 2, { paper: '#dcecdc', accent: '#1f7a47' });
    addWallSign(root, { title: 'ЗОНА ПРОКАЧКИ', subtitle: 'монеты → характеристики → больше монет', accent: '#b386ff', width: 1024, height: 200, x: U.x0 + 0.04, y: 3.02, z: 0, w: 5.2, h: 1.0, rotY: Math.PI / 2 });
    // ceiling neon strips
    for (const [x, color] of [[-22.5, 0xb386ff], [-31.0, 0xffcf4a]]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 9.5), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      strip.position.set(x, h - 0.1, 0); root.add(strip);
    }
    const ul1 = new THREE.PointLight(0xc9a2ff, 28, 16, 1.6); ul1.position.set(-26.5, 3.1, 0); root.add(ul1);
    const ul2 = new THREE.PointLight(0xffd08a, 18, 11, 1.8); ul2.position.set(-31.2, 2.9, -4.8); root.add(ul2);
    for (const [x, z, phase, light] of [[-23.6, -5.6, 0.4, false], [-23.6, 5.6, 1.8, false], [-23.2, 0, 3.0, true], [-30.8, 4.8, 2.3, true]]) {
      const bulb = createHangingBulb({ x, yTop: h, z, wireLength: 0.72, color: 0xe2c4ff, light, intensity: 16, distance: 8, flicker: z > 4, phase, glowScale: 1.35 });
      root.add(bulb.group); bulbs.push(bulb);
    }
  }

  // Sky/ambient/basic global lights
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4b4237, 0.66);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xaab4c4, 0.42);
  scene.add(ambient);

  return {
    root, colliders, surfaces, bulbs, materials: M, deskButtons,
    hubFloorMat, corrFloorMat,
    update(time) {
      for (const b of bulbs) b.update(time);
    },
  };
}
