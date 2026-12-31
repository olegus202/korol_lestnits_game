// Player character (black boots, black trousers, white long-sleeve shirt with no
// buttons, round glasses) and procedural workers for the Entrance Zone.
import * as THREE from 'three';
import { SKINS, HAIR_COLORS, SHIRTS, HOODIES } from '../core/rules.js';
import { glowTexture } from './textures.js';

function shadowTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(0.55, 'rgba(0,0,0,0.24)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
let _shadowTex = null;
function blobShadow(scale = 1) {
  if (!_shadowTex) _shadowTex = shadowTexture();
  const mat = new THREE.MeshBasicMaterial({ map: _shadowTex, transparent: true, depthWrite: false, opacity: 0.85, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1 * scale, 1.1 * scale), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.018;
  return mesh;
}
function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02, ...opts });
}

// ---------------------------------------------------------------------------
// Round glasses helper
// ---------------------------------------------------------------------------
function addRoundGlasses(head, y, z, mat, lensMat, spread = 0.068, radius = 0.06, scale = 1) {
  const g = new THREE.Group();
  for (const sx of [-1, 1]) {
    const frame = new THREE.Mesh(new THREE.TorusGeometry(radius * scale, 0.012 * scale, 7, 22), mat);
    frame.position.set(sx * spread, 0, 0);
    g.add(frame);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(radius * scale - 0.006, 20), lensMat);
    lens.position.set(sx * spread, 0, -0.004);
    g.add(lens);
    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.012 * scale, 0.012 * scale, 0.18 * scale), mat);
    temple.position.set(sx * spread + sx * (radius * scale + 0.01), 0.008, -0.09 * scale);
    g.add(temple);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(spread * 2 - radius * 2 * scale + 0.02, 0.013 * scale, 0.016 * scale), mat);
  bridge.position.set(0, 0.015, 0);
  g.add(bridge);
  g.position.set(0, y, z);
  head.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Player: Korol Lestnits
// ---------------------------------------------------------------------------
export function createPlayerCharacter() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skinMat = std(0xf0c39d, { roughness: 0.72 });
  const shirtMat = std(0xf5f2ea, { roughness: 0.82 });
  const shirtShade = std(0xe5e1d6, { roughness: 0.85 });
  const pantsMat = std(0x17181c, { roughness: 0.82 });
  const bootMat = std(0x0e0f12, { roughness: 0.42, metalness: 0.14 });
  const soleMat = std(0x1d1f24, { roughness: 0.65 });
  const hairMat = std(0x1b1511, { roughness: 0.9 });
  const darkMat = std(0x15161a, { roughness: 0.5, metalness: 0.2 });
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false });

  // --- legs & boots ---
  const pantsAccidentMatFront = new THREE.MeshStandardMaterial({ color: 0xe9c52c, roughness: 0.55, side: THREE.DoubleSide });
  const pantsAccidentMatBack = new THREE.MeshStandardMaterial({ color: 0x6e4423, roughness: 0.65, side: THREE.DoubleSide });
  const pantsOverlays = [];
  function buildLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.108, 0.9, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.076, 0.72, 9), pantsMat);
    leg.position.y = -0.37;
    pivot.add(leg);
    // cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.086, 0.1, 9), pantsMat);
    cuff.position.y = -0.72; pivot.add(cuff);
    // "accident" overlays: yellow front half, brown back half (hidden normally)
    const frontHalf = new THREE.Mesh(
      new THREE.CylinderGeometry(0.098, 0.091, 0.76, 10, 1, true, -Math.PI / 2, Math.PI),
      pantsAccidentMatFront,
    );
    frontHalf.position.y = -0.375; frontHalf.visible = false; pivot.add(frontHalf); pantsOverlays.push(frontHalf);
    const backHalf = new THREE.Mesh(
      new THREE.CylinderGeometry(0.098, 0.091, 0.76, 10, 1, true, Math.PI / 2, Math.PI),
      pantsAccidentMatBack,
    );
    backHalf.position.y = -0.375; backHalf.visible = false; pivot.add(backHalf); pantsOverlays.push(backHalf);
    // boot: shaft, toe, sole, laces
    const boot = new THREE.Group();
    boot.position.set(0, -0.82, 0.02);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.086, 0.17, 9), bootMat);
    shaft.position.y = 0.07; boot.add(shaft);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.115, 0.31), bootMat);
    foot.position.set(0, -0.015, 0.075); boot.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 7), bootMat);
    toe.scale.set(1, 0.72, 1.05); toe.position.set(0, -0.028, 0.225); boot.add(toe);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.045, 0.34), soleMat);
    sole.position.set(0, -0.082, 0.078); boot.add(sole);
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.055, 0.1), soleMat);
    heel.position.set(0, -0.105, -0.02); boot.add(heel);
    // subtle lace stripes
    for (let i = 0; i < 3; i++) {
      const lace = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.012, 0.022), soleMat);
      lace.position.set(0, 0.06 - i * 0.035, 0.155 + i * 0.025);
      lace.rotation.x = 0.45; boot.add(lace);
    }
    pivot.add(boot);
    body.add(pivot);
    return pivot;
  }
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // --- torso (white shirt, no buttons) ---
  const torso = new THREE.Group();
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.205, 0.56, 12), shirtMat);
  chest.scale.z = 0.66; chest.position.y = 1.18; torso.add(chest);
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.29, 6, 12), shirtMat);
  shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 1.42; shoulders.scale.z = 1.18; torso.add(shoulders);
  // shirt hem
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.212, 0.22, 0.11, 12), shirtShade);
  hem.scale.z = 0.67; hem.position.y = 0.93; torso.add(hem);
  // collar (no buttons, just folded collar and open neck)
  for (const sx of [-1, 1]) {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.16, 0.035), shirtMat);
    collar.position.set(sx * 0.07, 1.45, 0.155);
    collar.rotation.z = sx * 0.48; collar.rotation.x = -0.15;
    torso.add(collar);
  }
  // neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.14, 9), skinMat);
  neck.position.y = 1.52; torso.add(neck);

  // --- hoodie layer (hidden on the host / outside multiplayer) ---
  const hoodieGroup = new THREE.Group();
  hoodieGroup.visible = false;
  torso.add(hoodieGroup);
  // hood bunched behind the neck
  const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), shirtShade);
  hoodBack.scale.set(1.28, 0.72, 0.82);
  hoodBack.position.set(0, 1.41, -0.145);
  hoodieGroup.add(hoodBack);
  // hood collar ring around the neck
  const hoodCollar = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.058, 8, 18), shirtMat);
  hoodCollar.rotation.x = Math.PI / 2;
  hoodCollar.scale.set(1.12, 1.0, 0.92);
  hoodCollar.position.set(0, 1.46, -0.01);
  hoodieGroup.add(hoodCollar);
  // kangaroo pocket on the front
  const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.15, 0.045), shirtShade);
  pocket.position.set(0, 1.01, 0.137);
  hoodieGroup.add(pocket);
  // two drawstrings hanging from the collar
  const stringMat = std(0xf1eee4, { roughness: 0.8 });
  for (const sx of [-1, 1]) {
    const string = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.19, 0.015), stringMat);
    string.position.set(sx * 0.052, 1.32, 0.158);
    string.rotation.z = sx * 0.06;
    hoodieGroup.add(string);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.035, 0.022), stringMat);
    tip.position.set(sx * 0.058, 1.215, 0.158);
    hoodieGroup.add(tip);
  }

  // --- arms: long white sleeves down to wrists ---
  function buildArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.275, 1.405, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.46, 5, 9), shirtMat);
    sleeve.position.y = -0.3; pivot.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.09, 9), shirtShade);
    cuff.position.y = -0.6; pivot.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 9, 7), skinMat);
    hand.scale.set(0.9, 1.1, 0.82); hand.position.y = -0.68; pivot.add(hand);
    body.add(pivot);
    return pivot;
  }
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // --- head ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.57, 0);
  body.add(headGroup);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.168, 18, 14), skinMat);
  face.scale.set(0.94, 1.08, 0.96); face.position.y = 0.135; headGroup.add(face);
  // jaw/chin subtle
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), skinMat);
  chin.scale.set(1.05, 0.8, 0.9); chin.position.set(0, 0.055, 0.062); headGroup.add(chin);
  // ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), skinMat);
    ear.scale.set(0.55, 1, 0.8); ear.position.set(sx * 0.16, 0.13, 0.0); headGroup.add(ear);
  }
  // hair: dark cap with fringe
  const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.176, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hairTop.scale.set(1.0, 1.04, 1.0); hairTop.position.set(0, 0.155, -0.004); headGroup.add(hairTop);
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.172, 14, 10), hairMat);
  hairBack.scale.set(0.98, 0.9, 0.6); hairBack.position.set(0, 0.14, -0.1); headGroup.add(hairBack);
  const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.065, 0.075), hairMat);
  fringe.position.set(-0.018, 0.273, 0.112); fringe.rotation.z = -0.1; fringe.rotation.x = 0.22; headGroup.add(fringe);
  for (const sx of [-1, 1]) {
    const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.11, 0.075), hairMat);
    sideburn.position.set(sx * 0.151, 0.175, 0.015); headGroup.add(sideburn);
  }
  // eyes, eyebrows, nose, mouth
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 8, 6), darkMat);
    eye.scale.set(1, 1.1, 0.55); eye.position.set(sx * 0.066, 0.158, 0.151); headGroup.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.014, 0.025), hairMat);
    brow.position.set(sx * 0.068, 0.205, 0.152); brow.rotation.z = sx * -0.12; headGroup.add(brow);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.033, 8, 6), skinMat);
  nose.scale.set(0.85, 1.1, 1.25); nose.position.set(0, 0.11, 0.168); headGroup.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.018), std(0x914c44));
  mouth.position.set(0, 0.035, 0.157); headGroup.add(mouth);
  // signature round glasses
  addRoundGlasses(headGroup, 0.158, 0.168, darkMat, lensMat, 0.069, 0.062, 1);

  // carry anchor + carried box
  const carryAnchor = new THREE.Group();
  carryAnchor.position.set(0, 0.9, 0.44);
  body.add(carryAnchor);

  // Coloured drips for the pants accident (yellow in front, brown behind).
  const dripGroup = new THREE.Group();
  dripGroup.visible = false;
  body.add(dripGroup);
  const drips = [];
  const dripMatY = new THREE.MeshBasicMaterial({ color: 0xf2cf35, toneMapped: false });
  const dripMatB = new THREE.MeshBasicMaterial({ color: 0x6b3f1e, toneMapped: false });
  {
    const geo = new THREE.SphereGeometry(0.021, 7, 5);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        // yellow drops down the front of each trouser leg
        const dy = new THREE.Mesh(geo, dripMatY);
        dy.scale.set(1, 1.7, 1);
        const recY = { mesh: dy, x: side * (0.085 + k * 0.022), z: 0.118, phase: (k * 0.29 + (side > 0 ? 0.11 : 0)) % 1, dropH: 0.46 };
        dripGroup.add(dy); drips.push(recY);
        // brown drops behind
        const db = new THREE.Mesh(geo, dripMatB);
        db.scale.set(1, 1.7, 1);
        const recB = { mesh: db, x: side * (0.085 + k * 0.022), z: -0.105, phase: (k * 0.33 + (side > 0 ? 0.17 : 0.42)) % 1, dropH: 0.44 };
        dripGroup.add(db); drips.push(recB);
      }
    }
  }

  const shadow = blobShadow(0.95);
  shadow.position.y = 0.022;
  root.add(shadow);

  let carryGroup = null;
  let phase = 0;
  let runBlend = 0;
  let carryBlend = 0;
  let pantsAccident = false;
  let accidentT = 0;
  const state = { carrying: false };

  const player = {
    root, body, carryAnchor, headGroup, legL, legR, armL, armR, shadow,
    setPantsAccident(on) {
      pantsAccident = Boolean(on);
      for (const m of pantsOverlays) m.visible = pantsAccident;
      dripGroup.visible = pantsAccident;
      if (pantsAccident) accidentT = 0;
    },
    get pantsAccident() { return pantsAccident; },
    /** null = ordinary white shirt (host), key from HOODIES = coloured hoodie (guest). */
    setHoodie(key) {
      const def = key && HOODIES[key] ? HOODIES[key] : null;
      if (def) {
        const color = new THREE.Color(def.three);
        shirtMat.color.copy(color);
        shirtShade.color.copy(color).multiplyScalar(0.76);
        hoodieGroup.visible = true;
      } else {
        shirtMat.color.setHex(0xf5f2ea);
        shirtShade.color.setHex(0xe5e1d6);
        hoodieGroup.visible = false;
      }
    },
    setCarrying(on, boxGroup = null) {
      state.carrying = on;
      if (carryGroup) { carryAnchor.remove(carryGroup); carryGroup = null; }
      if (on && boxGroup) {
        carryGroup = boxGroup;
        carryGroup.position.set(0, 0, 0);
        carryAnchor.add(carryGroup);
      }
    },
    update(dt, { speed = 0, grounded = true, hasCarry = false } = {}) {
      const speedRatio = Math.min(1.4, speed / 7.5);
      const moving = speed > 0.3 && grounded;
      runBlend += ((moving ? Math.min(1.05, speedRatio) : 0) - runBlend) * Math.min(1, dt * 10);
      carryBlend += ((hasCarry ? 1 : 0) - carryBlend) * Math.min(1, dt * 12);
      phase += dt * (4.2 + speed * 1.25);
      const s = Math.sin(phase);
      const runAmp = runBlend;
      // legs
      legL.rotation.x = s * 0.72 * runAmp;
      legR.rotation.x = -s * 0.72 * runAmp;
      // arms: running swing, blended with carry pose
      const swingL = -s * 0.62 * runAmp;
      const swingR = s * 0.62 * runAmp;
      const carryRot = -1.22;
      const carrySpread = 0.2;
      armL.rotation.x = swingL * (1 - carryBlend) + (carryRot + 0.05 * s * runAmp) * carryBlend;
      armR.rotation.x = swingR * (1 - carryBlend) + (carryRot - 0.05 * s * runAmp) * carryBlend;
      armL.rotation.z = -0.08 - carrySpread * carryBlend;
      armR.rotation.z = 0.08 + carrySpread * carryBlend;
      // body bob & lean
      const bob = grounded ? Math.abs(Math.sin(phase)) * 0.045 * runAmp + Math.sin(phase * 0.5) * 0.008 : 0;
      body.position.y = bob;
      body.rotation.x = 0.09 * runAmp + 0.035 * carryBlend;
      body.rotation.z = Math.sin(phase) * 0.02 * runAmp;
      headGroup.rotation.x = -0.06 * runAmp - 0.03 * carryBlend;
      headGroup.rotation.y = Math.sin(phase * 0.5) * 0.035 * (1 - runAmp);
      if (!grounded) {
        legL.rotation.x = 0.22; legR.rotation.x = -0.3;
        armL.rotation.x = -0.4; armR.rotation.x = -0.4;
      }
      // carried box follows body sway
      carryAnchor.position.y = 0.92 + Math.sin(phase) * 0.015 * carryBlend;
      carryAnchor.rotation.x = -0.07 * carryBlend + body.rotation.x * 0.4;
      // dripping coloured drops while the pants accident is active
      if (pantsAccident) {
        accidentT += dt;
        for (const d of drips) {
          const k = (accidentT * 1.35 + d.phase) % 1;
          d.mesh.position.set(d.x, 0.42 - k * d.dropH, d.z);
          const sc = 0.65 + Math.sin(k * Math.PI) * 0.75;
          d.mesh.scale.set(sc, sc * 1.9, sc);
        }
      }
    },
  };
  player.update(0, {});
  return player;
}

// ---------------------------------------------------------------------------
// Worker model (used behind glass in Entrance Zone)
// ---------------------------------------------------------------------------
export function createWorkerModel(attrs) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = SKINS[attrs.skin] || SKINS.light;
  const hair = HAIR_COLORS[attrs.hairColor] || HAIR_COLORS.dark;
  const shirt = SHIRTS[attrs.shirt] || SHIRTS.blue;

  const skinMat = std(skin.three, { roughness: 0.72 });
  const hairMat = std(hair.three, { roughness: 0.9 });
  const shirtMat = std(shirt.three, { roughness: 0.85 });
  const shirtDark = std(new THREE.Color(shirt.three).multiplyScalar(0.72).getHex(), { roughness: 0.88 });
  const pantsMat = std(0x2a2e36, { roughness: 0.85 });
  const shoeMat = std(0x15161a, { roughness: 0.55 });
  const darkMat = std(0x17181c, { roughness: 0.5 });
  const whiteMat = std(0xf5f4ef, { roughness: 0.6 });
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false });

  // legs
  function buildLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.105, 0.86, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.078, 0.76, 8), pantsMat);
    leg.position.y = -0.4; pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.3), shoeMat);
    shoe.position.set(0, -0.82, 0.06); pivot.add(shoe);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.083, 8, 6), shoeMat);
    toe.scale.set(1, 0.7, 1); toe.position.set(0, -0.83, 0.2); pivot.add(toe);
    body.add(pivot);
    return pivot;
  }
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // torso
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.22, 0.62, 12), shirtMat);
  chest.scale.z = 0.68; chest.position.y = 1.15; body.add(chest);
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.31, 5, 10), shirtMat);
  shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 1.42; shoulders.scale.z = 1.15; body.add(shoulders);
  // collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.135, 0.08, 10), shirtDark);
  collar.position.y = 1.49; collar.scale.z = 0.85; body.add(collar);
  // lanyard + badge
  const lanyard = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.3, 0.02), std(0xf2b632, { roughness: 0.6 }));
  lanyard.position.set(0, 1.3, 0.165); body.add(lanyard);
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.022), whiteMat);
  badge.position.set(0, 1.13, 0.172); body.add(badge);
  const badgeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.025), std(0x3d8bff, { roughness: 0.6 }));
  badgeStripe.position.set(0, 1.195, 0.173); body.add(badgeStripe);
  // neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.074, 0.14, 9), skinMat);
  neck.position.y = 1.53; body.add(neck);

  // arms
  function buildArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.29, 1.4, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.46, 5, 8), shirtMat);
    sleeve.position.y = -0.31; pivot.add(sleeve);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.074, 9, 7), skinMat);
    hand.position.y = -0.66; pivot.add(hand);
    body.add(pivot);
    return pivot;
  }
  const armL = buildArm(-1);
  const armR = buildArm(1);
  armL.rotation.z = -0.06; armR.rotation.z = 0.06;

  // head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0);
  body.add(headGroup);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), skinMat);
  face.scale.set(0.95, 1.08, 0.97); face.position.y = 0.14; headGroup.add(face);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 6), skinMat);
    ear.scale.set(0.55, 1, 0.8); ear.position.set(sx * 0.162, 0.135, 0); headGroup.add(ear);
  }

  // hair styles
  if (attrs.hairStyle !== 'bald') {
    if (attrs.hairStyle === 'long') {
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), hairMat);
      back.scale.set(1.04, 1.32, 0.82); back.position.set(0, 0.04, -0.06); headGroup.add(back);
      for (const sx of [-1, 1]) {
        const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.3, 5, 8), hairMat);
        strand.position.set(sx * 0.165, 0.0, -0.02); headGroup.add(strand);
      }
    }
    if (attrs.hairStyle === 'curly') {
      const spots = [[0, 0.28, -0.01], [-0.1, 0.265, 0.06], [0.1, 0.265, 0.06], [-0.14, 0.2, -0.04], [0.14, 0.2, -0.04], [0, 0.27, -0.12], [-0.145, 0.14, 0.03], [0.145, 0.14, 0.03], [0.06, 0.28, -0.1], [-0.07, 0.28, -0.09]];
      for (const [x, y, z] of spots) {
        const curl = new THREE.Mesh(new THREE.SphereGeometry(0.085, 9, 7), hairMat);
        curl.position.set(x, y, z); headGroup.add(curl);
      }
    }
    if (attrs.hairStyle === 'short' || attrs.hairStyle === 'long') {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
      cap.scale.set(1.0, 1.04, 1.0); cap.position.set(0, 0.155, -0.006); headGroup.add(cap);
      const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.08), hairMat);
      fringe.position.set(0.012, 0.275, 0.11); fringe.rotation.x = 0.2; fringe.rotation.z = 0.06; headGroup.add(fringe);
    }
  } else {
    const side = new THREE.Mesh(new THREE.SphereGeometry(0.175, 12, 8), hairMat);
    side.scale.set(0.98, 0.38, 0.95); side.position.set(0, 0.105, -0.025); headGroup.add(side);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), std(0xfff5e8, { transparent: true, opacity: 0.14, roughness: 0.3 }));
    shine.scale.set(1.2, 0.35, 0.9); shine.position.set(-0.05, 0.265, 0.06); headGroup.add(shine);
  }

  // hats
  if (attrs.hat === 'cap') {
    const dom = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), std(0x2f5fa8, { roughness: 0.8 }));
    dom.scale.set(1.02, 0.8, 1.02); dom.position.y = 0.225; headGroup.add(dom);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.035, 0.22), std(0x244b87, { roughness: 0.8 }));
    brim.position.set(0, 0.235, 0.2); brim.rotation.x = 0.1; headGroup.add(brim);
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), std(0xffcf4a, { roughness: 0.5 }));
    button.position.y = 0.38; headGroup.add(button);
  } else if (attrs.hat === 'beanie') {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.188, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.58), std(0x8e3940, { roughness: 0.92 }));
    dome.scale.set(1.02, 1.08, 1.02); dome.position.y = 0.18; headGroup.add(dome);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.192, 0.196, 0.085, 16), std(0xb9545a, { roughness: 0.92 }));
    cuff.position.y = 0.255; headGroup.add(cuff);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), std(0xf2ede2, { roughness: 0.95 }));
    pom.position.y = 0.42; headGroup.add(pom);
  }

  // eyes
  for (const sx of [-1, 1]) {
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.035, 9, 7), whiteMat);
    white.scale.set(1.05, 0.8, 0.5); white.position.set(sx * 0.066, 0.162, 0.15); headGroup.add(white);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.018, 7, 6), darkMat);
    pupil.position.set(sx * 0.066, 0.162, 0.167); pupil.scale.z = 0.55; headGroup.add(pupil);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.018, 0.028), hairMat);
    brow.position.set(sx * 0.066, 0.213, 0.148); brow.rotation.z = sx * -0.1; headGroup.add(brow);
  }
  // nose & mouth
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 6), skinMat);
  nose.scale.set(0.82, 1.12, 1.28); nose.position.set(0, 0.11, 0.168); headGroup.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.017, 0.02), std(0x8d4a43, { roughness: 0.7 }));
  mouth.position.set(0, 0.043, 0.158); headGroup.add(mouth);

  // beard
  if (attrs.beard === 'full') {
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 9), hairMat);
    beard.scale.set(1.1, 0.88, 0.72); beard.position.set(0, 0.02, 0.085); headGroup.add(beard);
    const sideL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), hairMat);
    sideL.scale.set(0.7, 1.2, 0.75); sideL.position.set(-0.125, 0.08, 0.055); headGroup.add(sideL);
    const sideR = sideL.clone(); sideR.position.x = 0.125; headGroup.add(sideR);
    // mouth slit visible in beard
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.022, 0.03), std(0x3a231d));
    lip.position.set(0, 0.06, 0.172); headGroup.add(lip);
  }
  // glasses
  if (attrs.glasses) addRoundGlasses(headGroup, 0.162, 0.172, darkMat, lensMat, 0.069, 0.064, 1);

  // red stare overlay (used only for "stare" behavior anomaly)
  const stareGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(0xff2647), color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }));
  stareGlow.scale.set(0.38, 0.15, 1);
  stareGlow.position.set(0, 0.16, 0.21);
  stareGlow.visible = false;
  headGroup.add(stareGlow);

  root.add(blobShadow(0.85));
  // place feet at 0; body geometry already starts at 0
  const model = {
    root, body, headGroup, armL, armR, legL, legR, stareGlow, attrs,
    resetPose() {
      // NOTE: root.rotation.y is the facing direction and is owned by the
      // EntranceSystem (walk/turn logic), so it must not be reset here.
      root.position.y = 0; root.rotation.x = 0; root.rotation.z = 0;
      body.position.set(0, 0, 0); body.rotation.set(0, 0, 0);
      headGroup.rotation.set(0, 0, 0); headGroup.position.set(0, 1.56, 0);
      armL.rotation.set(0, 0, -0.06); armR.rotation.set(0, 0, 0.06);
      legL.rotation.set(0, 0, 0); legR.rotation.set(0, 0, 0);
      stareGlow.visible = false;
    },
    walk(time, speed = 1) {
      const p = time * (5 + speed * 1.8);
      const s = Math.sin(p);
      legL.rotation.x = s * 0.6; legR.rotation.x = -s * 0.6;
      armL.rotation.x = -s * 0.45; armR.rotation.x = s * 0.45;
      body.position.y = Math.abs(s) * 0.035;
      body.rotation.z = s * 0.018;
    },
    idle(time) {
      legL.rotation.x *= 0.85; legR.rotation.x *= 0.85;
      armL.rotation.x *= 0.85; armR.rotation.x *= 0.85;
      body.position.y = Math.sin(time * 1.8) * 0.012;
      body.rotation.z = Math.sin(time * 0.9) * 0.01;
      headGroup.rotation.y = Math.sin(time * 0.7) * 0.09;
      headGroup.rotation.z = Math.sin(time * 1.1) * 0.015;
    },
  };
  return model;
}
