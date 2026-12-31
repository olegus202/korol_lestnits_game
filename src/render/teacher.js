// Biology teacher for the 6th floor maze: tall, thin woman in a white blouse,
// dark-grey skirt below the knees, black low boots, no headwear, blonde hair
// just below the ears with ends swept slightly back.
import * as THREE from 'three';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02, ...opts });
}

export function createBiologyTeacher() {
  const root = new THREE.Group();
  root.name = 'biology-teacher';
  const body = new THREE.Group();
  root.add(body);

  // She is a strict, no-longer-young teacher: slightly duller skin, tired
  // shadows around the eyes and nasolabial folds / thin lips give an older face.
  const skinMat = std(0xe6bc99, { roughness: 0.8 });
  const skinDark = std(0xcf9d7e, { roughness: 0.86 });
  const skinLine = std(0xad7c62, { roughness: 0.9 });
  const shirtMat = std(0xf6f3ec, { roughness: 0.84 });
  const shirtShade = std(0xe6e2d7, { roughness: 0.86 });
  const skirtMat = std(0x3c4048, { roughness: 0.86 });
  const skirtShade = std(0x30343b, { roughness: 0.9 });
  const bootMat = std(0x101114, { roughness: 0.42, metalness: 0.12 });
  const soleMat = std(0x1d1f24, { roughness: 0.65 });
  const hairMat = std(0xe0bd64, { roughness: 0.88 });
  const hairShade = std(0xc29d47, { roughness: 0.9 });
  const hairGray = std(0xd7d0bd, { roughness: 0.92 });
  const darkMat = std(0x15161a, { roughness: 0.5, metalness: 0.2 });
  const lipMat = std(0x855751, { roughness: 0.82 });

  // Clearly taller than the player (player model is ~1.9 m including hair).
  root.scale.setScalar(1.1);

  // --- boots + legs (low black boots; thin legs hidden under the long skirt) ---
  function buildBoot(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.095, 0.86, 0);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.5, 9), std(0x2b2e35, { roughness: 0.85 }));
    shin.position.y = -0.34; pivot.add(shin);
    const boot = new THREE.Group();
    boot.position.set(0, -0.68, 0.01);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.26, 9), bootMat);
    shaft.position.y = 0.11; boot.add(shaft);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.095, 0.27), bootMat);
    foot.position.set(0, -0.005, 0.06); boot.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.063, 10, 7), bootMat);
    toe.scale.set(1, 0.72, 1.05); toe.position.set(0, -0.02, 0.19); boot.add(toe);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.038, 0.30), soleMat);
    sole.position.set(0, -0.062, 0.062); boot.add(sole);
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.09), soleMat);
    heel.position.set(0, -0.085, -0.03); boot.add(heel);
    pivot.add(boot);
    body.add(pivot);
    return pivot;
  }
  const bootL = buildBoot(-1);
  const bootR = buildBoot(1);

  // --- long dark-grey skirt below the knees ---
  const skirtGroup = new THREE.Group();
  skirtGroup.position.y = 1.16;
  body.add(skirtGroup);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.275, 0.88, 16, 1, false), skirtMat);
  skirt.scale.z = 0.82; skirt.position.y = -0.44; skirtGroup.add(skirt);
  const skirtHem = new THREE.Mesh(new THREE.CylinderGeometry(0.272, 0.282, 0.07, 16), skirtShade);
  skirtHem.scale.z = 0.82; skirtHem.position.y = -0.855; skirtGroup.add(skirtHem);
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.168, 0.09, 14), skirtShade);
  waist.scale.z = 0.8; waist.position.y = 0.02; skirtGroup.add(waist);
  // subtle vertical pleats
  for (const sx of [-0.12, 0, 0.12]) {
    const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.82, 0.02), skirtShade);
    pleat.position.set(sx, -0.44, 0.21); pleat.rotation.x = 0.06; skirtGroup.add(pleat);
  }

  // --- white blouse, thin torso ---
  const torso = new THREE.Group();
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.15, 0.5, 12), shirtMat);
  chest.scale.z = 0.7; chest.position.y = 1.4; torso.add(chest);
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.23, 6, 12), shirtMat);
  shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 1.62; shoulders.scale.z = 1.15; torso.add(shoulders);
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.165, 0.07, 12), shirtShade);
  hem.scale.z = 0.72; hem.position.y = 1.16; torso.add(hem);
  // collar
  for (const sx of [-1, 1]) {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.028), shirtMat);
    collar.position.set(sx * 0.055, 1.655, 0.115);
    collar.rotation.z = sx * 0.45; collar.rotation.x = -0.12;
    torso.add(collar);
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.13, 9), skinMat);
  neck.position.y = 1.7; torso.add(neck);

  // --- thin arms with long white sleeves ---
  function buildArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.215, 1.6, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.44, 5, 9), shirtMat);
    sleeve.position.y = -0.28; pivot.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.07, 9), shirtShade);
    cuff.position.y = -0.55; pivot.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 9, 7), skinMat);
    hand.scale.set(0.85, 1.15, 0.8); hand.position.y = -0.62; pivot.add(hand);
    body.add(pivot);
    return pivot;
  }
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // --- head with blonde hair just below the ears, ends swept back ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.77, 0);
  body.add(headGroup);
  // Longer, narrower, more mature face.
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.148, 18, 14), skinMat);
  face.scale.set(0.86, 1.17, 0.93); face.position.y = 0.12; headGroup.add(face);
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), skinMat);
  chin.scale.set(0.92, 0.9, 0.84); chin.position.set(0, 0.032, 0.05); headGroup.add(chin);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), skinMat);
    ear.scale.set(0.5, 1, 0.75); ear.position.set(sx * 0.134, 0.108, 0.0); headGroup.add(ear);
    // gaunt, sunken cheeks (older, thin face)
    const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), skinDark);
    hollow.scale.set(0.62, 1.2, 0.32); hollow.position.set(sx * 0.078, 0.078, 0.093); headGroup.add(hollow);
    // cheekbone highlight
    const cheekbone = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), skinMat);
    cheekbone.scale.set(0.9, 0.55, 0.55); cheekbone.position.set(sx * 0.09, 0.132, 0.092); headGroup.add(cheekbone);
  }
  // nasolabial folds from the nose to the corners of the mouth
  for (const sx of [-1, 1]) {
    const fold = new THREE.Mesh(new THREE.BoxGeometry(0.0075, 0.07, 0.012), skinLine);
    fold.position.set(sx * 0.036, 0.068, 0.121); fold.rotation.z = sx * -0.34; fold.rotation.x = -0.12; headGroup.add(fold);
  }
  // forehead wrinkles (subtle)
  for (const [wy, ww] of [[0.238, 0.095], [0.217, 0.078]]) {
    const wr = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.0045, 0.01), skinDark);
    wr.position.set(0, wy, 0.113 - (wy - 0.217) * 0.35); wr.rotation.x = -0.22; headGroup.add(wr);
  }
  // hair cap (no hat)
  const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.157, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
  hairTop.scale.set(0.97, 1.06, 1.0); hairTop.position.set(0, 0.14, -0.006); headGroup.add(hairTop);
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.152, 14, 10), hairShade);
  hairBack.scale.set(0.92, 0.92, 0.62); hairBack.position.set(0, 0.1, -0.085); headGroup.add(hairBack);
  // side strands: reach just below the ears, the ends sweep slightly backwards
  for (const sx of [-1, 1]) {
    const lock = new THREE.Group();
    lock.position.set(sx * 0.135, 0.115, -0.01);
    lock.rotation.x = 0.22; // bottom goes towards -Z (back)
    const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.16, 5, 8), hairMat);
    strand.scale.set(0.72, 1, 1.25);
    strand.position.y = -0.085;
    lock.add(strand);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), hairShade);
    tip.scale.set(0.7, 0.9, 1.3);
    tip.position.set(0, -0.18, -0.004);
    lock.add(tip);
    headGroup.add(lock);
  }
  // side-parted fringe + a couple of grey strands at the temples
  const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.055, 0.07), hairMat);
  fringe.position.set(0.035, 0.245, 0.098); fringe.rotation.z = 0.16; fringe.rotation.x = 0.2; headGroup.add(fringe);
  for (const sx of [-1, 1]) {
    const grey = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.024), hairGray);
    grey.position.set(sx * 0.137, 0.185, 0.042); grey.rotation.x = 0.12; headGroup.add(grey);
  }
  // tired, stern face: narrow eyes with shadows, thin lowered brows, stern mouth
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 6), darkMat);
    eye.scale.set(1.05, 0.82, 0.5); eye.position.set(sx * 0.054, 0.14, 0.129); headGroup.add(eye);
    // eye bag / tired shadow under the eye
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.0085, 0.012), skinDark);
    bag.position.set(sx * 0.054, 0.113, 0.131); bag.rotation.z = sx * -0.06; headGroup.add(bag);
    // crow's feet at the outer corner
    for (const k of [-1, 1]) {
      const crow = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.0035, 0.008), skinLine);
      crow.position.set(sx * 0.086, 0.14 + k * 0.009, 0.106); crow.rotation.z = sx * k * 0.42; headGroup.add(crow);
    }
    // thin stern eyebrow (inner end lower)
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.009, 0.018), hairShade);
    brow.position.set(sx * 0.055, 0.172, 0.13); brow.rotation.z = sx * 0.17; headGroup.add(brow);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), skinMat);
  nose.scale.set(0.78, 1.18, 1.22); nose.position.set(0, 0.095, 0.143); headGroup.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.014), lipMat);
  mouth.position.set(0, 0.03, 0.131); headGroup.add(mouth);
  for (const sx of [-1, 1]) {
    // corners of the mouth turned slightly down (strict expression)
    const corner = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.009, 0.012), lipMat);
    corner.position.set(sx * 0.032, 0.025, 0.128); corner.rotation.z = sx * 0.55; headGroup.add(corner);
  }

  // blob shadow
  const shadowCanvas = document.createElement('canvas'); shadowCanvas.width = 64; shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d');
  const grad = sctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.45)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = grad; sctx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas); shadowTex.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85, toneMapped: false }),
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; root.add(shadow);

  let phase = 0;
  let moveBlend = 0;
  let lookBlend = 0;

  const teacher = {
    root,
    body,
    // Exposed so the Field facade can show a bust of the teacher in a 6th-floor window.
    parts: { bootL, bootR, skirtGroup, torso, armL, armR, headGroup, shadow },
    update(dt, { speed = 0, look = 0 } = {}) {
      const step = Math.max(0, Math.min(0.1, dt || 0));
      const moving = speed > 0.25;
      moveBlend += ((moving ? Math.min(1.15, speed / 2.2) : 0) - moveBlend) * Math.min(1, step * 8);
      phase += step * (3.4 + speed * 1.6);
      const s = Math.sin(phase);
      const amp = moveBlend;
      // boots step under the skirt
      bootL.rotation.x = s * 0.5 * amp;
      bootR.rotation.x = -s * 0.5 * amp;
      // arms swing calmly, hands relaxed
      armL.rotation.x = -s * 0.38 * amp;
      armR.rotation.x = s * 0.38 * amp;
      armL.rotation.z = -0.06;
      armR.rotation.z = 0.06;
      // skirt sways, body bobs slightly (she is tall and thin)
      skirtGroup.rotation.x = 0.035 * amp + Math.sin(phase * 2) * 0.012 * amp;
      body.position.y = Math.abs(Math.sin(phase)) * 0.028 * amp + Math.sin(phase * 0.5) * 0.006;
      body.rotation.z = s * 0.018 * amp;
      body.rotation.x = 0.03 * amp;
      // Looking around while inspecting is done with the head only, so the
      // body never spins in place.
      lookBlend += ((Number(look) || 0) - lookBlend) * Math.min(1, step * 12);
      headGroup.rotation.y = lookBlend + Math.sin(phase * 0.5) * 0.06 * (1 - amp * 0.6);
      headGroup.rotation.x = -0.02 * amp;
    },
  };
  teacher.update(0, {});
  return teacher;
}
