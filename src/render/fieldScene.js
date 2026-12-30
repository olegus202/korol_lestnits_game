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
  const facadeMat = new THREE.MeshStandardMaterial({ color: 0x9a9d9b, roughness: 0.9 });
  const facadeBrickMat = new THREE.MeshStandardMaterial({ color: 0x8a6a58, roughness: 0.92 });
  const segHalf = halfW + 0.6 - 3.0;
  const segCenter = (halfW + 0.6 + 3.0) / 2;
  for (const sx of [-1, 1]) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(segHalf, 4.8, 0.55), facadeBrickMat);
    seg.position.set(sx * segCenter, 2.4, zStart + 0.02);
    root.add(seg);
    // windows on facade (decorative, dark with warm glints)
    const winOffs = [-4.4, -1.5, 1.5, 4.4];
    for (const wy of [2.2]) for (const off of winOffs) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.1), facadeMat);
      frame.position.set(sx * segCenter + off, wy, zStart + 0.31); root.add(frame);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.04), new THREE.MeshStandardMaterial({ color: 0x243247, roughness: 0.15, metalness: 0.5, emissive: 0xffc36a, emissiveIntensity: 0.16 }));
      pane.position.set(sx * segCenter + off, wy, zStart + 0.37); root.add(pane);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.04, 0.03), facadeMat); bar.position.set(sx * segCenter + off, wy, zStart + 0.39); root.add(bar);
    }
    colliders.push({ minX: sx > 0 ? 3 : -(halfW + 0.8), maxX: sx > 0 ? halfW + 0.8 : -3, minY: 0, maxY: 8, minZ: zStart - 0.3, maxZ: zStart + 0.4, tag: 'field-facade' });
  }
  // lintel above opening
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.8, 0.58), facadeBrickMat);
  lintel.position.set(0, 3.9, zStart + 0.02);
  root.add(lintel);
  colliders.push({ minX: -3.2, maxX: 3.2, minY: 3.0, maxY: 8, minZ: zStart - 0.3, maxZ: zStart + 0.4, tag: 'field-facade-lintel' });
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
    root.add(tree);
  }
  // bushes near strip
  for (let i = 0; i < 56; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rng.range(0.45, 0.95), 1), new THREE.MeshStandardMaterial({ color: rng.pick([0x3e9a62, 0x57b06e, 0x2f8759]), roughness: 0.95, flatShading: true }));
    b.position.set(side * rng.range(halfW + 1.6, halfW + 5.2), 0.3, rng.range(zStart + 1, zEnd + 15));
    b.scale.y = 0.75; root.add(b);
  }
  // flowers dots
  for (let i = 0; i < 170; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const f = new THREE.Mesh(new THREE.SphereGeometry(rng.range(0.05, 0.1), 5, 4), new THREE.MeshBasicMaterial({ color: rng.pick([0xffe27a, 0xff9bb5, 0xffffff, 0xb6a2ff, 0xffa25c]), toneMapped: false }));
    f.position.set(side * rng.range(halfW + 0.8, halfW + 15), 0.14, rng.range(zStart, zEnd + 10)); root.add(f);
  }
  // crystals in the outer meadow, rarer zones get bigger gems further out
  for (let i = 0; i < 20; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tier = i % 10;
    const color = RARITIES[tier].hex;
    const c = createCrystal(color, rng.range(0.8, 1.7));
    const zoneStart = zStart + tier * FIELD.zoneLength;
    c.position.set(side * rng.range(halfW + 2.5, halfW + 13), 0, zoneStart + FIELD.zoneLength * 0.5 + rng.range(-10, 10));
    c.rotation.y = rng.range(0, 6); root.add(c);
  }
  // rocks
  for (let i = 0; i < 46; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(rng.range(0.25, 0.7), 0), new THREE.MeshStandardMaterial({ color: rng.pick([0x7f8994, 0x8e8a82, 0x6f7b86]), roughness: 0.95, flatShading: true }));
    r.position.set(side * rng.range(halfW + 1.5, halfW + 20), 0.1, rng.range(zStart, zEnd + 15)); r.scale.y = 0.55; r.rotation.y = rng.range(0, 6); root.add(r);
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
    hill.rotation.y = rng.range(0, 6); root.add(hill);
  }
  // hills at far end behind gate
  for (let i = 0; i < 9; i++) {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(rng.range(30, 54), rng.range(18, 36), 7, 1), i % 2 ? hillMat : hillMat2);
    hill.position.set(-88 + i * 22, 8, zEnd + rng.range(48, 82)); root.add(hill);
  }

  // clouds
  const clouds = [];
  for (let i = 0; i < 26; i++) {
    const c = createCloud(rng.range(1.8, 4.2));
    c.position.set(rng.range(-100, 100), rng.range(26, 64), rng.range(40, zEnd + 90));
    c.rotation.y = rng.range(-0.5, 0.5);
    c.userData.speed = rng.range(0.4, 1.2);
    root.add(c); clouds.push(c);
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

  return {
    root, colliders, surfaces, sky, sun, sunSprite, clouds,
    update(dt, t) {
      for (const c of clouds) {
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 85) c.position.x = -85;
      }
      sunSprite.material.opacity = 0.88 + Math.sin(t * 0.7) * 0.05;
    },
  };
}
