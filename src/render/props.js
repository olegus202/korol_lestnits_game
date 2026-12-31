// Reusable 3D props: hanging bulbs, glowing sprites, boxes, radiators, plants.
import * as THREE from 'three';
import { glowTexture, cardboardTexture, woodTexture, metalPlateTexture, hexToRgb } from './textures.js';
import { RARITIES } from '../core/constants.js';

export function glowSprite(color = 0xffcf4a, size = 1, opacity = 0.8) {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(color),
    color: 0xffffff,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.setScalar(size);
  return sprite;
}

export function createHangingBulb({
  x, yTop, z, wireLength = 1.0, color = 0xffd08a, light = false, intensity = 26, distance = 12,
  flicker = false, phase = 0, glowScale = 1.05, wireColor = 0x1a1b1e,
}) {
  const group = new THREE.Group();
  group.position.set(x, yTop, z);
  const wireMat = new THREE.MeshStandardMaterial({ color: wireColor, roughness: 0.8, metalness: 0.2 });
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, wireLength, 6), wireMat);
  wire.position.y = -wireLength / 2;
  group.add(wire);
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.15, 10), new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: 0.7, metalness: 0.4 }));
  socket.position.y = -wireLength + 0.03;
  group.add(socket);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffedc6, toneMapped: false });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), bulbMat);
  bulb.scale.y = 1.18;
  bulb.position.y = -wireLength - 0.075;
  group.add(bulb);
  const glow = glowSprite(color, glowScale);
  glow.position.y = -wireLength - 0.06;
  group.add(glow);
  let pointLight = null;
  if (light) {
    pointLight = new THREE.PointLight(color, intensity, distance, 1.7);
    pointLight.position.y = -wireLength - 0.12;
    group.add(pointLight);
  }
  const baseGlow = glow.material.opacity;
  const baseColor = new THREE.Color(color);
  const bulbBase = new THREE.Color(0xffedc6);
  const flickerBase = flicker ? 0.72 : 0.86;
  const update = (t) => {
    group.rotation.z = Math.sin(t * 0.72 + phase) * 0.055;
    group.rotation.x = Math.cos(t * 0.54 + phase * 1.7) * 0.035;
    let f = flickerBase + 0.1 * Math.sin(t * 2.1 + phase) + 0.04 * Math.sin(t * 7.3 + phase * 2.0);
    if (flicker) {
      const dip = Math.sin(t * 1.3 + phase * 4.1) * 0.5 + 0.5;
      if (dip > 0.93) f *= 0.35;
    }
    f = Math.max(0.25, Math.min(1, f));
    glow.material.opacity = baseGlow * (f / 0.86);
    bulbMat.color.copy(bulbBase).multiplyScalar(0.72 + 0.28 * f);
    if (pointLight) pointLight.intensity = intensity * (f / 0.86);
    glow.material.color.copy(new THREE.Color(1, 1, 1));
    void baseColor;
  };
  return { group, bulb, glow, pointLight, update, baseIntensity: intensity };
}

// ---------------------------------------------------------------------------
// Cardboard boxes
// ---------------------------------------------------------------------------
let _cardboardMat = null;
let _cardboardTopMat = null;
export function getCardboardMaterial() {
  if (!_cardboardMat) {
    _cardboardMat = new THREE.MeshStandardMaterial({ map: cardboardTexture(), roughness: 0.84, metalness: 0.02 });
  }
  return _cardboardMat;
}
function getCardboardTopMaterial() {
  if (!_cardboardTopMat) {
    _cardboardTopMat = new THREE.MeshStandardMaterial({
      map: cardboardTexture(5, { tape: false }), roughness: 0.84, metalness: 0.02,
    });
  }
  return _cardboardTopMat;
}

export function createBoxModel(tier, { scale = 1, carried = false } = {}) {
  const rarity = RARITIES[tier];
  const group = new THREE.Group();
  const s = scale * (0.94 + tier * 0.022);
  const baseGeo = new THREE.BoxGeometry(0.84, 0.62, 0.72);
  // BoxGeometry face order: +x, -x, +y (top), -y, +z, -z. The top face uses a
  // plain cardboard material without the parcel tape strip.
  const sideMat = getCardboardMaterial();
  const base = new THREE.Mesh(baseGeo, [
    sideMat, sideMat, getCardboardTopMaterial(), sideMat, sideMat, sideMat,
  ]);
  base.position.y = 0.31;
  group.add(base);
  // top flaps slightly open
  const flapMat = new THREE.MeshStandardMaterial({ color: 0xc6935a, roughness: 0.85 });
  const flapGeo = new THREE.BoxGeometry(0.4, 0.025, 0.7);
  for (const side of [-1, 1]) {
    const flap = new THREE.Mesh(flapGeo, flapMat);
    flap.position.set(side * 0.23, 0.635, 0);
    flap.rotation.z = side * 0.42;
    group.add(flap);
  }
  // rarity bands on the front/back (no tape strip across the top)
  const bandMat = new THREE.MeshStandardMaterial({
    color: rarity.hex, roughness: 0.38, metalness: tier >= 7 ? 0.55 : 0.18,
    emissive: rarity.hex, emissiveIntensity: 0.42 + tier * 0.035,
  });
  const bandFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.64, 0.025), bandMat);
  bandFront.position.set(0, 0.31, 0.365);
  group.add(bandFront);
  const bandBack = bandFront.clone();
  bandBack.position.z = -0.365;
  group.add(bandBack);
  // corner studs for high tiers
  if (tier >= 5) {
    const studMat = new THREE.MeshStandardMaterial({ color: rarity.hex, emissive: rarity.hex, emissiveIntensity: 0.9, metalness: 0.8, roughness: 0.25 });
    const studGeo = new THREE.OctahedronGeometry(0.075 - Math.min(0.02, (tier - 5) * 0.005));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const stud = new THREE.Mesh(studGeo, studMat);
      stud.position.set(sx * 0.36, 0.67, sz * 0.3);
      group.add(stud);
    }
  }
  // subtle glow underneath for rare+
  if (tier >= 2 && !carried) {
    const glow = glowSprite(rarity.hex, 2.2 + tier * 0.06, 0.24 + tier * 0.018);
    glow.position.y = 0.34;
    group.add(glow);
    group.userData.glow = glow;
  }
  group.scale.setScalar(s);
  group.userData.tier = tier;
  group.userData.bandMat = bandMat;
  return group;
}

// ---------------------------------------------------------------------------
// Podъезд props
// ---------------------------------------------------------------------------
let _radMat = null;
export function createRadiator(width = 1.5) {
  const g = new THREE.Group();
  if (!_radMat) _radMat = new THREE.MeshStandardMaterial({ color: 0xc8cbc9, roughness: 0.55, metalness: 0.35 });
  const n = Math.max(5, Math.round(width / 0.11));
  const ribGeo = new THREE.BoxGeometry(width / n * 0.62, 0.58, 0.09);
  for (let i = 0; i < n; i++) {
    const rib = new THREE.Mesh(ribGeo, _radMat);
    rib.position.set(-width / 2 + (i + 0.5) * (width / n), 0, 0);
    g.add(rib);
  }
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, width, 8), _radMat);
  top.rotation.z = Math.PI / 2; top.position.y = 0.26; g.add(top);
  const bot = top.clone(); bot.position.y = -0.26; g.add(bot);
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x8a8f92, roughness: 0.5, metalness: 0.5 });
  for (const sx of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 8), pipeMat);
    pipe.position.set(sx * (width / 2 + 0.02), -0.1, 0.04); g.add(pipe);
  }
  return g;
}

export function createMailboxes() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x5f6f7c, roughness: 0.55, metalness: 0.45 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x70838f, roughness: 0.45, metalness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x22282e, roughness: 0.7, metalness: 0.3 });
  const cols = 4, rows = 4;
  const w = 0.32, h = 0.24, d = 0.22;
  const backing = new THREE.Mesh(new THREE.BoxGeometry(cols * w + 0.1, rows * h + 0.1, 0.05), darkMat);
  backing.position.z = -0.11; g.add(backing);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = -((cols - 1) * w) / 2 + c * w;
    const y = -((rows - 1) * h) / 2 + r * h;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w - 0.025, h - 0.03, d), bodyMat);
    box.position.set(x, y, 0.02); g.add(box);
    const door = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, h - 0.07, 0.02), doorMat);
    door.position.set(x, y, 0.14); g.add(door);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, 0.018, 0.01), darkMat);
    slot.position.set(x, y + 0.035, 0.155); g.add(slot);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.02), darkMat);
    lock.position.set(x + w * 0.25, y - 0.04, 0.155); g.add(lock);
  }
  return g;
}

export function createBench() {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTexture('#7a563a'), roughness: 0.8 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.45, metalness: 0.7 });
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.045, 0.12), woodMat);
    slat.position.set(0, 0.46, -0.14 + i * 0.14); g.add(slat);
  }
  for (let i = 0; i < 2; i++) {
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.13, 0.04), woodMat);
    back.position.set(0, 0.74 + i * 0.16, -0.23); back.rotation.x = -0.12; g.add(back);
  }
  for (const sx of [-0.75, 0.75]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.42), metalMat);
    leg.position.set(sx, 0.23, 0); g.add(leg);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 0.05), metalMat);
    back.position.set(sx, 0.7, -0.24); back.rotation.x = -0.1; g.add(back);
  }
  return g;
}

export function createPottedPlant(scale = 1) {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.38, 12), new THREE.MeshStandardMaterial({ color: 0x8d5d42, roughness: 0.85 }));
  pot.position.y = 0.19; g.add(pot);
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 12), new THREE.MeshStandardMaterial({ color: 0x33261c, roughness: 1 }));
  soil.position.y = 0.38; g.add(soil);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.9, 7), new THREE.MeshStandardMaterial({ color: 0x4b6a35, roughness: 0.9 }));
  stem.position.y = 0.82; g.add(stem);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3d8b53, roughness: 0.85 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x56a866, roughness: 0.85 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), i % 2 ? leafMat : leafMat2);
    leaf.scale.set(1.35, 0.42, 0.72);
    leaf.position.set(Math.cos(a) * 0.28, 1.05 + (i % 3) * 0.13, Math.sin(a) * 0.28);
    leaf.rotation.y = -a; leaf.rotation.z = 0.38;
    g.add(leaf);
  }
  const topLeaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), leafMat2);
  topLeaf.scale.set(0.9, 1.4, 0.9); topLeaf.position.y = 1.42; g.add(topLeaf);
  g.scale.setScalar(scale);
  return g;
}

export function createTrashBin() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3f4850, roughness: 0.5, metalness: 0.55 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.55, 10, 1, true), mat);
  body.position.y = 0.275; body.material.side = THREE.DoubleSide; g.add(body);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 6, 14), mat);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.55; g.add(rim);
  return g;
}

export function createLowPolyTree(color = 0x3c9a62, scale = 1, seed = 0) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.4, 7), new THREE.MeshStandardMaterial({ color: 0x7b5237, roughness: 0.95 }));
  trunk.position.y = 1.2; g.add(trunk);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
  const mat2 = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.82), roughness: 0.9, flatShading: true });
  const blobs = [
    [0, 3.1, 1.85], [0.95, 2.55, 1.25], [-0.9, 2.65, 1.3], [0.25, 3.9, 1.15], [-0.35, 2.25, 1.05],
  ];
  blobs.forEach(([x, y, r], i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), i % 2 ? mat : mat2);
    m.position.set(x, y, ((seed + i * 37) % 5 - 2) * 0.14);
    m.rotation.set(i, i * 1.7, seed); g.add(m);
  });
  g.scale.setScalar(scale);
  return g;
}

export function createCrystal(color = 0x7df4ff, scale = 1) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.25, flatShading: true });
  const rock = new THREE.MeshStandardMaterial({ color: 0x747a88, roughness: 0.95, flatShading: true });
  const base = new THREE.Mesh(new THREE.DodecahedronGeometry(0.7, 0), rock);
  base.position.y = 0.3; base.scale.y = 0.55; g.add(base);
  const conf = [[0, 1.5, 0, 0.45, 2.6, 0, 0.05], [0.55, 0.95, 0.1, 0.28, 1.7, 0.25, 0.15], [-0.5, 0.85, -0.1, 0.26, 1.5, -0.35, -0.1], [0.1, 0.8, -0.5, 0.2, 1.2, 0.3, 0.3]];
  for (const [x, y, z, r, h, rz, rx] of conf) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), mat);
    c.position.set(x, y, z); c.rotation.z = rz; c.rotation.x = rx; g.add(c);
  }
  g.scale.setScalar(scale);
  return g;
}

export function createCloud(scale = 1) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.18, transparent: true, opacity: 0.94, fog: false });
  const parts = [[0, 0, 0, 2.7], [2.2, -0.2, 0.3, 2.0], [-2.3, -0.3, -0.2, 1.9], [0.9, 0.9, -0.2, 1.8], [-0.9, 0.7, 0.4, 1.6], [4.2, -0.45, 0, 1.2], [-4.1, -0.5, 0, 1.15]];
  for (const [x, y, z, r] of parts) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
    m.position.set(x, y, z); m.scale.z = 0.62; g.add(m);
  }
  g.scale.setScalar(scale);
  return g;
}

// 3D emblems for shop kiosks
export function createUpgradeEmblem(key, accent = 0xffcf4a) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.75, metalness: 0.5, roughness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.4, metalness: 0.6 });
  if (key === 'speed') {
    // three lightning-like chevrons
    for (let i = 0; i < 3; i++) {
      const chevron = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.12), mat);
      chevron.position.set(-0.18, 0.34 - i * 0.32, 0);
      chevron.rotation.z = -0.55; g.add(chevron);
      const chevron2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.12), mat);
      chevron2.position.set(0.14 + i * 0.06, 0.44 - i * 0.32, 0);
      chevron2.rotation.z = 0.65; g.add(chevron2);
    }
  } else if (key === 'strength') {
    // dumbbell
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.05, 10), dark);
    bar.rotation.z = Math.PI / 2; g.add(bar);
    for (const sx of [-1, 1]) {
      for (const [off, r, t] of [[0.42, 0.32, 0.2], [0.62, 0.25, 0.16]]) {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(r, r, t, 10), mat);
        plate.rotation.z = Math.PI / 2; plate.position.x = sx * off; g.add(plate);
      }
    }
  } else {
    // four-leaf clover
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 8), mat);
      leaf.scale.set(1.15, 0.52, 0.72);
      leaf.position.set(Math.cos(a) * 0.25, 0.22 + Math.sin(a) * 0.25, 0);
      leaf.rotation.z = a; g.add(leaf);
    }
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.55, 6), dark);
    stem.position.set(0.05, -0.42, 0); stem.rotation.z = 0.35; g.add(stem);
  }
  return g;
}

export function accentHexToNumber(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (r << 16) | (g << 8) | b;
}
