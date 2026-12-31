// The Field: bright open-sky strip of 10 rarity zones, facade with exit from
// the hub, decorative meadow, trees, crystals, clouds and segment gates.
import * as THREE from 'three';
import { FIELD, ZONES, RARITIES } from '../core/constants.js';
import { RNG } from '../core/rng.js';
import {
  fieldSectionTexture, skyGradientTexture, drawZoneArchSign, finishTexture, makeCanvas, glowTexture,
  meadowTexture,
} from './textures.js';
import { createLowPolyTree, createCrystal, createCloud, glowSprite } from './props.js';
import { createBiologyTeacher } from './teacher.js';
import { addFlatSurface } from './buildUtils.js';

export function buildFieldScene(scene) {
  const root = new THREE.Group();
  root.name = 'field-scene';
  root.visible = false;
  scene.add(root);

  const colliders = [];
  const surfaces = [];
  const rng = new RNG(424242);
  const zStart = FIELD.startZ; // 20
  const zEnd = FIELD.endZ;     // 420
  const halfW = FIELD.halfWidth; // 14

  // Decoration groups for the manual "Графика" setting (high/medium/out):
  // all objects are always built (high = full picture); medium/low only hide
  // the extra decorative layers. Core decorations always stay visible.
  const decorMid = new THREE.Group();
  const decorHigh = new THREE.Group();
  const windowBars = new THREE.Group();
  decorMid.name = 'decor-mid';
  decorHigh.name = 'decor-high';
  windowBars.name = 'window-bars';
  root.add(decorMid, decorHigh, windowBars);
  const placeDecor = (obj, i, coreCount, midCount) => {
    if (i < coreCount) root.add(obj);
    else if (i < midCount) decorMid.add(obj);
    else decorHigh.add(obj);
  };

  // --------------------------------------------------------------- ground
  const zMid = (zStart + zEnd) / 2;
  const fieldLen = zEnd - zStart;
  const meadowMat = new THREE.MeshStandardMaterial({ map: meadowTexture(), roughness: 0.96 });
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2 + 190, fieldLen + 150), meadowMat);
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(0, -0.06, zMid + 10);
  root.add(meadow);

  // Main strip base (under zone tiles)
  const stripBase = new THREE.Mesh(
    new THREE.BoxGeometry(halfW * 2 + 0.5, 0.3, zEnd - zStart + 0.5),
    new THREE.MeshStandardMaterial({ color: 0xe9eef5, roughness: 0.8 }),
  );
  stripBase.position.set(0, -0.16, (zStart + zEnd) / 2);
  root.add(stripBase);

  // Per-zone colored tiles
  for (const zone of ZONES) {
    const rarity = RARITIES[zone.tier];
    const tex = fieldSectionTexture(zone.tier);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.62, metalness: 0.08,
      color: zone.number % 2 === 0 ? 0xffffff : 0xf2f5ff,
      emissive: rarity.hex, emissiveIntensity: 0.045,
    });
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, FIELD.zoneLength - 0.08), mat);
    tile.rotation.x = -Math.PI / 2;
    tile.position.set(0, 0.012, zone.centerZ);
    root.add(tile);

    // narrow glowing separator strip at the start of the zone
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(halfW * 2 - 0.5, 0.12),
      new THREE.MeshBasicMaterial({ color: rarity.hex, toneMapped: false }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.026, zone.startZ + 0.07);
    root.add(strip);

    // side gem posts / pylons marking the zone
    for (const sx of [-1, 1]) {
      const post = new THREE.Group();
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.22, 0.95, 6),
        new THREE.MeshStandardMaterial({ color: 0x3c4654, roughness: 0.5, metalness: 0.4 }),
      );
      pillar.position.y = 0.48; post.add(pillar);
      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.27, 0),
        new THREE.MeshStandardMaterial({ color: rarity.hex, emissive: rarity.hex, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.4 }),
      );
      gem.position.y = 1.22; post.add(gem);
      const g = glowSprite(rarity.hex, 1.5, 0.55); g.position.y = 1.22; post.add(g);
      post.position.set(sx * (halfW - 0.28), 0, zone.centerZ + 1.8);
      root.add(post);
    }

    // Gate + sign at the zone border (skip duplicate arch at far end)
    if (zone.index > 0 || true) {
      const signC = makeCanvas(768, 160);
      drawZoneArchSign(signC.canvas, zone, rarity);
      const signTex = finishTexture(signC.canvas, { wrap: false });
      const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: false, side: THREE.DoubleSide });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.5), signMat);
      sign.position.set(0, 5.1, zone.startZ + 0.12);
      sign.rotation.y = Math.PI;
      root.add(sign);
      // back side visible when looking back toward hub (sign plane double-sided shows mirrored text; add correct facing)
      const signBack = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.5), new THREE.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: false }));
      signBack.position.set(0, 5.1, zone.startZ + 0.1);
      root.add(signBack);
      // arch posts
      for (const sx of [-1, 1]) {
        const col = new THREE.Mesh(
          new THREE.BoxGeometry(0.34, 5.9, 0.34),
          new THREE.MeshStandardMaterial({ color: 0x5a6470, roughness: 0.55, metalness: 0.35 }),
        );
        col.position.set(sx * (halfW + 0.35), 2.95, zone.startZ + 0.12);
        root.add(col);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.46), new THREE.MeshStandardMaterial({ color: rarity.hex, emissive: rarity.hex, emissiveIntensity: 0.6, roughness: 0.35 }));
        cap.position.set(sx * (halfW + 0.35), 6.0, zone.startZ + 0.12);
        root.add(cap);
      }
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(halfW * 2 + 0.9, 0.24, 0.3),
        new THREE.MeshStandardMaterial({ color: rarity.hex, emissive: rarity.hex, emissiveIntensity: 0.38, roughness: 0.4, metalness: 0.3 }),
      );
      beam.position.set(0, 5.95, zone.startZ + 0.12);
      root.add(beam);
    }
  }

  // -------------------------------------------------- hub facade at z = 20
  // A tall, wide outer wall hides all inner building walls (hub rooms, side
  // wings and the stair tower behind it) from every point of the Field.
  const facadeMat = new THREE.MeshStandardMaterial({ color: 0x9a9d9b, roughness: 0.9 });
  const facadeBrickMat = new THREE.MeshStandardMaterial({ color: 0x8a6a58, roughness: 0.92 });
  const facadeH = 26;
  const facadeHalf = 38;
  const doorHalf = 3.0;
  const segHalf = facadeHalf - doorHalf;
  const segCenter = (facadeHalf + doorHalf) / 2;
  const winFrameGeo = new THREE.BoxGeometry(0.95, 1.25, 0.1);
  const winPaneGeo = new THREE.PlaneGeometry(0.76, 1.04);
  const winBarGeo = new THREE.BoxGeometry(0.04, 1.04, 0.03);
  const winPaneMat = new THREE.MeshStandardMaterial({
    color: 0x243247, roughness: 0.15, metalness: 0.5, emissive: 0xffc36a, emissiveIntensity: 0.16,
  });
  const winDarkMat = new THREE.MeshBasicMaterial({ color: 0x070b11 });
  const winWoodMat = new THREE.MeshStandardMaterial({ color: 0x7b5a36, roughness: 0.92 });
  const winWoodDarkMat = new THREE.MeshStandardMaterial({ color: 0x5c4227, roughness: 0.95 });
  const winShardMat = new THREE.MeshStandardMaterial({
    color: 0xb9dcf2, roughness: 0.1, metalness: 0.12, transparent: true, opacity: 0.42,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const plankGeo = new THREE.BoxGeometry(1.08, 0.15, 0.045);
  const shardGeo = (points) => {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  };
  const shardGeos = [
    shardGeo([[-0.38, -0.52], [-0.13, -0.52], [-0.35, -0.17]]),
    shardGeo([[0.38, -0.52], [0.17, -0.52], [0.31, -0.11], [0.38, -0.27]]),
    shardGeo([[0.38, 0.52], [0.15, 0.52], [0.37, 0.07]]),
  ];

  // One bust of the biology teacher looking out of a 6th-floor window.
  let facadeTeacher = null;
  const addTeacherBust = (x, y, zBase) => {
    if (facadeTeacher) return;
    const t = createBiologyTeacher();
    const parts = t.parts || {};
    // Bust only: remove boots, skirt and the blob shadow; keep blouse, arms, head.
    for (const key of ['bootL', 'bootR', 'skirtGroup', 'shadow']) {
      const part = parts[key];
      if (part && part.parent) part.parent.remove(part);
    }
    if (parts.headGroup) {
      parts.headGroup.rotation.x = 0.1; // looking slightly down at the Field
      parts.headGroup.rotation.y = 0.08;
    }
    // Flatten front-to-back so she leans out of the window plane without
    // sticking too far into the facade.
    t.root.scale.z *= 0.55;
    t.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(t.root);
    const size = box.getSize(new THREE.Vector3());
    const k = Math.min(0.98 / Math.max(0.01, size.y), 0.66 / Math.max(0.01, size.x));
    t.root.scale.multiplyScalar(k);
    t.root.updateMatrixWorld(true);
    box.setFromObject(t.root);
    const c = box.getCenter(new THREE.Vector3());
    t.root.position.x += x - c.x;
    t.root.position.y += (y - 0.04) - c.y;
    t.root.position.z += (zBase + 0.36) - box.min.z;
    root.add(t.root);
    facadeTeacher = t;
  };

  const addFacadeWindow = (x, y, zBase, style = 'normal') => {
    const frame = new THREE.Mesh(winFrameGeo, facadeMat);
    frame.position.set(x, y, zBase + 0.29); root.add(frame);
    if (style === 'teacher') {
      // Dark interior behind the open window, a sill, and the teacher looking out.
      const back = new THREE.Mesh(winPaneGeo, winDarkMat);
      back.scale.set(1.04, 1.06, 1);
      back.position.set(x, y, zBase + 0.35); root.add(back);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.07, 0.18), facadeMat);
      sill.position.set(x, y - 0.69, zBase + 0.34); root.add(sill);
      addTeacherBust(x, y, zBase);
      return;
    }
    if (style === 'broken') {
      const pane = new THREE.Mesh(winPaneGeo, winDarkMat);
      pane.position.set(x, y, zBase + 0.35); root.add(pane);
      for (let i = 0; i < shardGeos.length; i++) {
        const shard = new THREE.Mesh(shardGeos[i], winShardMat);
        shard.position.set(x, y, zBase + 0.356);
        shard.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.05;
        root.add(shard);
      }
      return;
    }
    if (style === 'boarded') {
      const pane = new THREE.Mesh(winPaneGeo, winDarkMat);
      pane.position.set(x, y, zBase + 0.35); root.add(pane);
      const planks = [
        { dy: 0.27, rot: -0.42, len: 1.0, mat: winWoodMat },
        { dy: -0.05, rot: 0.34, len: 1.12, mat: winWoodDarkMat },
        { dy: -0.33, rot: -0.2, len: 0.96, mat: winWoodMat },
      ];
      for (const p of planks) {
        const plank = new THREE.Mesh(plankGeo, p.mat);
        plank.position.set(x, y + p.dy, zBase + 0.382);
        plank.rotation.z = p.rot;
        plank.scale.x = p.len / 1.08;
        root.add(plank);
      }
      return;
    }
    const pane = new THREE.Mesh(winPaneGeo, winPaneMat);
    pane.position.set(x, y, zBase + 0.35); root.add(pane);
    const bar = new THREE.Mesh(winBarGeo, facadeMat);
    bar.position.set(x, y, zBase + 0.37); windowBars.add(bar);
  };

  const winRows = [2.2, 5.9, 9.6, 13.3, 17.0, 20.7, 24.4].filter((y) => y + 0.66 < facadeH);
  const winStep = 4.1;
  const winMargin = 2.0;
  const winCols = Math.max(1, Math.floor((segHalf - winMargin * 2) / winStep) + 1);
  const winStart = -((winCols - 1) * winStep) / 2;
  const zBase = zStart + 0.02;
  // Hand-picked visible windows (teacher on the 6th row = 6th floor, right side
  // just next to the central exit; the rest are mixed deterministically).
  const forcedWindowStyles = new Map([
    ['1|5|1', 'teacher'],
    ['-1|0|6', 'broken'],
    ['1|1|0', 'broken'],
    ['-1|3|7', 'broken'],
    ['1|0|1', 'boarded'],
    ['-1|2|6', 'boarded'],
    ['1|4|0', 'boarded'],
    ['-1|5|5', 'boarded'],
  ]);
  const windowStyle = (sx, ri, ci) => {
    const key = `${sx}|${ri}|${ci}`;
    if (forcedWindowStyles.has(key)) return forcedWindowStyles.get(key);
    const h = (Math.imul(ri + 11, 73856093) ^ Math.imul(ci + 7, 19349663)
      ^ (sx > 0 ? 83492791 : 2654435761)) >>> 0;
    const v = (h % 1000) / 1000;
    if (v < 0.09) return 'broken';
    if (v < 0.18) return 'boarded';
    return 'normal';
  };
  for (const sx of [-1, 1]) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(segHalf, facadeH, 0.55), facadeBrickMat);
    seg.position.set(sx * segCenter, facadeH / 2, zBase);
    root.add(seg);
    for (let ri = 0; ri < winRows.length; ri++) {
      const wy = winRows[ri];
      for (let c = 0; c < winCols; c++) {
        const wx = sx * segCenter + winStart + c * winStep;
        addFacadeWindow(wx, wy, zBase, windowStyle(sx, ri, c));
      }
    }
    colliders.push({
      minX: sx > 0 ? doorHalf : -(facadeHalf + 0.4), maxX: sx > 0 ? facadeHalf + 0.4 : -doorHalf,
      minY: 0, maxY: facadeH, minZ: zStart - 0.3, maxZ: zStart + 0.4, tag: 'field-facade',
    });
  }
  // upper wall above the field exit (with its own column of windows)
  const lintelH = facadeH - 3.0;
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorHalf * 2, lintelH, 0.58), facadeBrickMat);
  lintel.position.set(0, 3.0 + lintelH / 2, zBase);
  root.add(lintel);
  for (let ri = 1; ri < winRows.length; ri++) {
    addFacadeWindow(0, winRows[ri], zBase, windowStyle(0, ri, 0));
  }
  colliders.push({ minX: -3.2, maxX: 3.2, minY: 3.0, maxY: facadeH, minZ: zStart - 0.3, maxZ: zStart + 0.4, tag: 'field-facade-lintel' });
  // big sign on the facade over exit
  {
    const { canvas, ctx } = makeCanvas(1024, 220);
    ctx.fillStyle = '#10151d'; ctx.fillRect(0, 0, 1024, 220);
    const g = ctx.createLinearGradient(0, 0, 1024, 220); g.addColorStop(0, 'rgba(90,230,150,0.25)'); g.addColorStop(1, 'rgba(80,180,255,0.16)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 220);
    ctx.strokeStyle = '#4ee18b'; ctx.lineWidth = 10; ctx.strokeRect(8, 8, 1008, 204);
    ctx.fillStyle = '#f4fff7'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '400 88px "Russo One", sans-serif'; ctx.fillText('ПОЛЕ КОРОБОК', 512, 88);
    ctx.font = '700 30px "Manrope", sans-serif'; ctx.fillStyle = '#9ee8bd';
    ctx.fillText('10 ЗОН  ·  10 РЕДКОСТЕЙ  ·  НА КАЖДОЙ СПИТ 0 IQ MONSTER', 512, 168);
    const tex = finishTexture(canvas, { wrap: false });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.76), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    sign.position.set(0, 4.1, zStart + 0.34); root.add(sign);
  }

  // ---------------------------------------------------- boundaries/colliders
  const railMat = new THREE.MeshStandardMaterial({ color: 0x5e6a78, roughness: 0.6, metalness: 0.35 });
  for (const sx of [-1, 1]) {
    colliders.push({ minX: sx * halfW + (sx > 0 ? -0.05 : -0.35), maxX: sx * halfW + (sx > 0 ? 0.35 : 0.05), minY: 0, maxY: 4, minZ: zStart + 0.3, maxZ: zEnd + 0.6, tag: 'field-edge' });
    // low curb + fence posts outside playing strip
    for (let z = zStart + 1.5; z <= zEnd; z += 6) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.1, 0.18), railMat);
      post.position.set(sx * (halfW + 0.42), 0.55, z); root.add(post);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, zEnd - zStart), railMat);
    rail.position.set(sx * (halfW + 0.42), 0.98, (zStart + zEnd) / 2); root.add(rail);
    const rail2 = rail.clone(); rail2.position.y = 0.55; root.add(rail2);
  }
  // far end barrier (invisible + visual ceremonial gate)
  colliders.push({ minX: -9, maxX: 9, minY: 0, maxY: 9, minZ: zEnd + 0.05, maxZ: zEnd + 0.7, tag: 'field-end' });
  {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.7, 4.4, 0.5), new THREE.MeshStandardMaterial({ color: 0xd9b443, roughness: 0.55, metalness: 0.25 }));
    wall.position.set(0, 2.2, zEnd + 0.42); root.add(wall);
    const signC = makeCanvas(1024, 256);
    const ctx = signC.ctx;
    ctx.fillStyle = '#191307'; ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 14; ctx.strokeRect(8, 8, 1008, 240);
    ctx.fillStyle = '#ffe27a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '400 92px "Russo One", sans-serif'; ctx.fillText('КОНЕЦ ПОЛЯ', 512, 100);
    ctx.font = '700 34px "Manrope", sans-serif'; ctx.fillStyle = '#fff0bd';
    ctx.fillText('дальше — только легенды · Королевская зона', 512, 190);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 1.88), new THREE.MeshBasicMaterial({ map: finishTexture(signC.canvas, { wrap: false }), toneMapped: false }));
    s.position.set(0, 4.9, zEnd + 0.2); s.rotation.y = Math.PI; root.add(s);
    const sBack = s.clone(); sBack.rotation.y = 0; sBack.position.z = zEnd + 0.72; root.add(sBack);
    for (const sx of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.5, 0.9), new THREE.MeshStandardMaterial({ color: 0xc79f35, roughness: 0.5, metalness: 0.35 }));
      tower.position.set(sx * 7.6, 4.25, zEnd + 0.5); root.add(tower);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), new THREE.MeshStandardMaterial({ color: 0xffe04d, emissive: 0xffcf4a, emissiveIntensity: 1.2, roughness: 0.2 }));
      orb.position.set(sx * 7.6, 9.0, zEnd + 0.5); root.add(orb);
      const gl = glowSprite(0xffd24a, 3, 0.8); gl.position.copy(orb.position); root.add(gl);
    }
  }

  // ---------------------------------------------------- decorative outside
  // Trees and bushes on both sides, denser away from the strip
  const treeColors = [0x3c9a62, 0x2f8a5b, 0x4aa85d, 0x2e7f6e, 0x5aa64d];
  for (let i = 0; i < 84; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const dist = rng.range(halfW + 5.5, halfW + 30);
    const z = rng.range(zStart + 2, zEnd + 20);
    const scale = rng.range(0.85, 1.85);
    const tree = createLowPolyTree(rng.pick(treeColors), scale, i);
    tree.position.set(side * dist, 0, z);
    tree.rotation.y = rng.range(0, Math.PI * 2);
    placeDecor(tree, i, 34, 60);
  }
  // bushes near strip
  for (let i = 0; i < 56; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rng.range(0.45, 0.95), 1), new THREE.MeshStandardMaterial({ color: rng.pick([0x3e9a62, 0x57b06e, 0x2f8759]), roughness: 0.95, flatShading: true }));
    b.position.set(side * rng.range(halfW + 1.6, halfW + 5.2), 0.3, rng.range(zStart + 1, zEnd + 15));
    b.scale.y = 0.75; placeDecor(b, i, 18, 36);
  }
  // flowers dots
  for (let i = 0; i < 170; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const f = new THREE.Mesh(new THREE.SphereGeometry(rng.range(0.05, 0.1), 5, 4), new THREE.MeshBasicMaterial({ color: rng.pick([0xffe27a, 0xff9bb5, 0xffffff, 0xb6a2ff, 0xffa25c]), toneMapped: false }));
    f.position.set(side * rng.range(halfW + 0.8, halfW + 15), 0.14, rng.range(zStart, zEnd + 10)); placeDecor(f, i, 48, 100);
  }
  // crystals in the outer meadow, rarer zones get bigger gems further out
  for (let i = 0; i < 20; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tier = i % 10;
    const color = RARITIES[tier].hex;
    const c = createCrystal(color, rng.range(0.8, 1.7));
    const zoneStart = zStart + tier * FIELD.zoneLength;
    c.position.set(side * rng.range(halfW + 2.5, halfW + 13), 0, zoneStart + FIELD.zoneLength * 0.5 + rng.range(-10, 10));
    c.rotation.y = rng.range(0, 6); placeDecor(c, i, 10, 15);
  }
  // rocks
  for (let i = 0; i < 46; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(rng.range(0.25, 0.7), 0), new THREE.MeshStandardMaterial({ color: rng.pick([0x7f8994, 0x8e8a82, 0x6f7b86]), roughness: 0.95, flatShading: true }));
    r.position.set(side * rng.range(halfW + 1.5, halfW + 20), 0.1, rng.range(zStart, zEnd + 15)); r.scale.y = 0.55; r.rotation.y = rng.range(0, 6); placeDecor(r, i, 14, 28);
  }
  // colorful banners along strip just outside fence
  for (const sx of [-1, 1]) {
    for (let i = 0; i < ZONES.length; i++) {
      const tier = ZONES[i].tier;
      const rar = RARITIES[tier];
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 6.2, 6), railMat);
      const z = zStart + 8 + i * FIELD.zoneLength;
      pole.position.set(sx * (halfW + 1.25), 3.1, z); root.add(pole);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.6), new THREE.MeshStandardMaterial({ color: rar.hex, emissive: rar.hex, emissiveIntensity: 0.22, roughness: 0.8, side: THREE.DoubleSide }));
      cloth.position.set(sx * (halfW + 1.25) + sx * 0.72, 4.7, z); cloth.rotation.y = Math.PI / 2; root.add(cloth);
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.3), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      stripe.position.set(sx * (halfW + 1.26) + sx * 0.72, 4.7, z); stripe.rotation.y = Math.PI / 2; root.add(stripe);
    }
  }
  // distant hills ring (low poly, beyond meadow)
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x4e8a70, flatShading: true, fog: false });
  const hillMat2 = new THREE.MeshLambertMaterial({ color: 0x5d9a7b, flatShading: true, fog: false });
  for (let i = 0; i < 28; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(rng.range(26, 48), rng.range(14, 30), 7, 1), i % 3 ? hillMat : hillMat2);
    hill.position.set(side * rng.range(halfW + 46, halfW + 88), 5, 10 + i * 15 + rng.range(-10, 10));
    hill.rotation.y = rng.range(0, 6); placeDecor(hill, i, 14, 20);
  }
  // hills at far end behind gate
  for (let i = 0; i < 9; i++) {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(rng.range(30, 54), rng.range(18, 36), 7, 1), i % 2 ? hillMat : hillMat2);
    hill.position.set(-88 + i * 22, 8, zEnd + rng.range(48, 82)); placeDecor(hill, i, 5, 7);
  }

  // clouds
  const clouds = [];
  for (let i = 0; i < 26; i++) {
    const c = createCloud(rng.range(1.8, 4.2));
    c.position.set(rng.range(-100, 100), rng.range(26, 64), rng.range(40, zEnd + 90));
    c.rotation.y = rng.range(-0.5, 0.5);
    c.userData.speed = rng.range(0.4, 1.2);
    placeDecor(c, i, 10, 18); clouds.push(c);
  }

  // sky dome + sun
  const skyTex = skyGradientTexture();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(560, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }),
  );
  sky.position.set(0, -30, zMid + 20);
  root.add(sky);

  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(0xffe8a8), color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
  sunSprite.scale.set(64, 64, 1);
  sunSprite.position.set(95, 120, zEnd + 150);
  root.add(sunSprite);
  const sunCore = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: 0xfff6d6, fog: false, toneMapped: false }));
  sunCore.position.set(95, 120, zEnd + 149); sunCore.lookAt(0, 2, zMid); root.add(sunCore);

  // lights
  const sun = new THREE.DirectionalLight(0xfff0cf, 2.35);
  sun.position.set(28, 55, 28);
  sun.target.position.set(0, 0, zMid);
  root.add(sun.target);
  root.add(sun);
  const hemiField = new THREE.HemisphereLight(0xbfe0ff, 0x67945c, 0.85);
  root.add(hemiField);
  const fill = new THREE.DirectionalLight(0x9fc8ff, 0.38);
  fill.position.set(-30, 20, zMid + 20); fill.target.position.set(0, 0, zMid - 10); root.add(fill.target); root.add(fill);

  // world surface + colliders for field floor (flat, always active)
  addFlatSurface(surfaces, -halfW, halfW, zStart, zEnd, 0, { tag: 'field', checkpoint: false });

  let graphicsLevel = 'high';
  const setGraphicsLevel = (level) => {
    const lvl = level === 'low' ? 'low' : level === 'medium' ? 'medium' : 'high';
    graphicsLevel = lvl;
    decorMid.visible = lvl !== 'low';
    decorHigh.visible = lvl === 'high';
    windowBars.visible = lvl !== 'low';
  };
  setGraphicsLevel('high');

  return {
    root, colliders, surfaces, sky, sun, sunSprite, clouds,
    get graphicsLevel() { return graphicsLevel; },
    setGraphicsLevel,
    update(dt, t) {
      for (const c of clouds) {
        if (c.parent && !c.parent.visible) continue;
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 85) c.position.x = -85;
      }
      sunSprite.material.opacity = 0.88 + Math.sin(t * 0.7) * 0.05;
    },
  };
}
