// Player controller: input-relative movement, ramps/platforms, circle-vs-AABB
// collisions, checkpoints, fall respawn, orbit camera outside the biology maze
// and a first-person camera while inside the floor 6 maze.
import * as THREE from 'three';
import { PLAYER, FIELD, WORLD, STAIRS, FLOORS, BIOLOGY_CLASS } from '../core/constants.js';
import { getPlayerSpeed, getCarrySpeedFactor } from '../core/rules.js';
import { isInsideMaze } from '../core/biologyMaze.js';

const STEP_UP = 0.46;
const STEP_DOWN = 0.62;
const FALL_RESET_DROP = 1.35;
const SUPPORT_EDGE = 0.07;
const SUBSTEP = 0.17;
const FLOOR_H = 3.4;
const CAM_PAD = 0.14;
const FIRST_PERSON_EYE = 1.62;
const FIRST_PERSON_MIN_PITCH = -1.15; // look up
const FIRST_PERSON_MAX_PITCH = 1.15;  // look down

/** Coarse world region used for HUD, ambience and scene visibility. */
export function getLocation(x, z) {
  if (z <= -20.95 && z >= -59.6 && Math.abs(x) <= WORLD.tower.x1 + 0.3) return 'stairs';
  if (z >= FIELD.startZ - 0.01 && z <= FIELD.endZ + 1.2 && Math.abs(x) <= FIELD.halfWidth + 2.0) return 'field';
  if (x > WORLD.entrance.x0 && x <= WORLD.entrance.x1 + 0.5 && Math.abs(z) <= WORLD.entrance.z1 + 0.5) return 'entrance';
  if (x < WORLD.upgrades.x1 && x >= WORLD.upgrades.x0 - 0.5 && Math.abs(z) <= WORLD.upgrades.z1 + 0.5) return 'upgrades';
  if (Math.abs(x) <= WORLD.hubHalf && Math.abs(z) <= WORLD.hubHalf) return 'hub';
  if (z > WORLD.hubHalf && z < FIELD.startZ) return 'south_corridor';
  if (z < -WORLD.hubHalf && z > -21) return 'north_corridor';
  if (x > WORLD.hubHalf && x <= WORLD.entrance.x0 && Math.abs(z) <= 3.2) return 'east_corridor';
  if (x < -WORLD.hubHalf && x >= WORLD.upgrades.x1 && Math.abs(z) <= 3.2) return 'west_corridor';
  if (x >= WORLD.entrance.x0) return 'entrance';
  if (x <= WORLD.upgrades.x1) return 'upgrades';
  return 'hub';
}

/** Camera ceiling clamp for the region around the player. */
export function getCameraCeiling(x, y, z, loc) {
  if (loc === 'field') return null;
  if (loc === 'hub') return WORLD.hubCeil;
  if (loc === 'south_corridor' || loc === 'north_corridor' || loc === 'east_corridor' || loc === 'west_corridor') {
    return WORLD.corridorH;
  }
  if (loc === 'entrance' || loc === 'upgrades') return 3.6;
  if (loc === 'stairs') {
    // Corridors on floors 1..5 have their own low ceiling; the shaft itself is tall.
    // Floor 6 (biology classroom) is a full-width room with the same low ceiling.
    if (z < -37.9 && y > 1.7) {
      const f = Math.max(1, Math.min(FLOORS.length, Math.round(y / FLOOR_H)));
      if (Math.abs(y - f * FLOOR_H) < 1.7) {
        if (f === FLOORS.length || Math.abs(x) <= STAIRS.flightX + 0.45) return f * FLOOR_H + 3.05;
      }
    }
    if (z > STAIRS.firstFlightZLow - 0.5 && y < 1.8) return 3.1; // ground lobby in front of the first flight
    return STAIRS.shaftRoof;
  }
  return 4.4;
}

function segmentAABB(ox, oy, oz, dx, dy, dz, c, pad) {
  let tmin = 0;
  let tmax = Infinity;
  const axes = [
    [ox, dx, c.minX - pad, c.maxX + pad],
    [oy, dy, c.minY - pad, c.maxY + pad],
    [oz, dz, c.minZ - pad, c.maxZ + pad],
  ];
  for (const [o, d, mn, mx] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < mn || o > mx) return null;
    } else {
      let t1 = (mn - o) / d;
      let t2 = (mx - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0) return null;
  return tmin;
}

export class PlayerController {
  constructor({ hubWorld, fieldScene, stairsScene, audio, character, state }) {
    this.hubColliders = hubWorld.colliders;
    this.fieldColliders = fieldScene.colliders;
    this.stairsColliders = stairsScene.colliders;
    this.staticSurfaces = [...hubWorld.surfaces, ...fieldScene.surfaces, ...stairsScene.surfaces];
    this.dynamicSurfaceFn = () => stairsScene.getDynamicSurfaces();
    this._dyn = [];
    this.audio = audio;
    this.character = character;
    this.state = state;
    this.camera = null;
    this.getCarry = null;
    this.onFall = null;

    this.camPitch = PLAYER.camera.defaultPitch;
    this.camDistance = PLAYER.camera.distance;
    this.camSnap = true;
    this.cameraTarget = new THREE.Vector3();
    this.shakeAmt = 0;
    this._shakeT = 0;
    this._firstPerson = false;
    this._fpBobPhase = 0;
    this._fpBobAmt = 0;

    this.x = PLAYER.spawn.x;
    this.y = PLAYER.spawn.y;
    this.z = PLAYER.spawn.z;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.kbx = 0; this.kbz = 0;
    this.yaw = PLAYER.spawn.yaw;
    this.camYaw = PLAYER.spawn.camYaw;
    this.grounded = true;
    this.support = null;
    this.standingPlatformId = null;
    this.fallStartY = this.y;
    this.checkpoint = { x: PLAYER.spawn.x, y: PLAYER.spawn.y, z: PLAYER.spawn.z };
    this.speedNow = 0;
    this.maxSpeed = PLAYER.walkSpeed;
    this.stepTimer = 0;
    this.lastFallAt = -10;
    this._landEvent = false;
    this._jumpEvent = false;
    this.facingLock = false;
  }

  resetToSpawn() {
    this.x = PLAYER.spawn.x; this.y = PLAYER.spawn.y; this.z = PLAYER.spawn.z;
    this.yaw = PLAYER.spawn.yaw;
    this.camYaw = PLAYER.spawn.camYaw;
    this.camPitch = PLAYER.camera.defaultPitch;
    this.checkpoint = { x: PLAYER.spawn.x, y: PLAYER.spawn.y, z: PLAYER.spawn.z };
    this._resetMotion();
    this.grounded = true;
    this.support = null;
    this.standingPlatformId = null;
    this.fallStartY = this.y;
    this.camSnap = true;
    this.shakeAmt = 0;
  }

  teleport(x, y, z, { checkpoint = true, camYaw = null, yaw = null } = {}) {
    this.x = x; this.y = y; this.z = z;
    this._resetMotion();
    this.grounded = true;
    this.support = null;
    this.standingPlatformId = null;
    this.fallStartY = y;
    if (checkpoint) this.checkpoint = { x, y, z };
    if (camYaw != null) this.camYaw = camYaw;
    if (yaw != null) this.yaw = yaw;
    this.camSnap = true;
  }

  _resetMotion() {
    this.vx = 0; this.vz = 0; this.vy = 0; this.kbx = 0; this.kbz = 0;
  }

  /** Called by stair hazards. Adds an impulse that decays quickly. */
  applyKnockback(dx, dz) {
    this.kbx += dx;
    this.kbz += dz;
  }

  /** Called by FieldSystem to attach the carried box to the character. */
  setCarrying(on, boxGroup = null) {
    this.character.setCarrying(on, boxGroup);
  }

  shake(amount) {
    this.shakeAmt = Math.max(this.shakeAmt || 0, amount);
  }

  // ------------------------------------------------------------ surfaces
  _heightOf(s, z) {
    if (s.type === 'ramp') {
      const dz = s.zLow - s.zHigh;
      const k = dz !== 0 ? Math.max(0, Math.min(1, (s.zLow - z) / dz)) : 0;
      return s.yLow + (s.yHigh - s.yLow) * k;
    }
    return s.y;
  }

  _inBounds(s, x, z) {
    return x >= s.minX - SUPPORT_EDGE && x <= s.maxX + SUPPORT_EDGE
      && z >= s.minZ - SUPPORT_EDGE && z <= s.maxZ + SUPPORT_EDGE;
  }

  _findSupport(refY, up, down) {
    let best = null;
    const consider = (s) => {
      if (!this._inBounds(s, this.x, this.z)) return;
      const h = this._heightOf(s, this.z);
      if (h > refY + up || h < refY - down) return;
      if (!best || h > best.h + 1e-5) best = { h, s };
    };
    for (const s of this.staticSurfaces) consider(s);
    for (const s of this._dyn) consider(s);
    return best;
  }

  _findLanding(prevY, newY, stepXZ = 0) {
    let best = null;
    // On an ascending ramp the surface under the new position is higher than
    // at the previous one, so allow for the ramp rise over this frame's move.
    // Without it jumps up a staircase ramp can slip through at low FPS.
    const tol = 0.06 + 0.45 * stepXZ;
    const consider = (s) => {
      if (!this._inBounds(s, this.x, this.z)) return;
      const h = this._heightOf(s, this.z);
      if (h > prevY + tol + 1e-6) return;
      if (h < newY - 1e-6) return;
      if (!best || h > best.h + 1e-5) best = { h, s };
    };
    for (const s of this.staticSurfaces) consider(s);
    for (const s of this._dyn) consider(s);
    return best;
  }

  _maybeCheckpoint(s) {
    if (!s || !s.checkpoint) return;
    const dx = s.maxX - s.minX;
    const dz = s.maxZ - s.minZ;
    const mx = Math.min(0.65, dx * 0.28);
    const mz = Math.min(0.65, dz * 0.28);
    if (this.x >= s.minX + mx && this.x <= s.maxX - mx && this.z >= s.minZ + mz && this.z <= s.maxZ - mz) {
      this.checkpoint.x = this.x;
      this.checkpoint.y = this.y;
      this.checkpoint.z = this.z;
    }
  }

  _fallRespawn() {
    // Any failure on the staircase tower (falling into a pit, off a flight,
    // through a gap or off a platform) sends the player to the very bottom
    // lobby in front of the first flight, not to a checkpoint on the floor.
    const tw = WORLD.tower;
    const inTower = this.x >= tw.x0 - 0.6 && this.x <= tw.x1 + 0.6
      && this.z >= tw.z0 - 0.6 && this.z <= tw.z1 + 0.8;
    if (inTower) {
      this.x = STAIRS.bottomSpawn.x;
      this.y = STAIRS.bottomSpawn.y;
      this.z = STAIRS.bottomSpawn.z;
    } else {
      this.x = this.checkpoint.x;
      this.y = this.checkpoint.y;
      this.z = this.checkpoint.z;
    }
    this._resetMotion();
    this.grounded = true;
    this.support = null;
    this.standingPlatformId = null;
    this.fallStartY = this.y;
    this.camSnap = true;
    this.lastFallAt = performance.now();
    if (this.audio) this.audio.play('fall');
    this.onFall?.();
  }

  // ------------------------------------------------------------ collisions
  _forColliders(cb) {
    for (const list of [this.hubColliders, this.fieldColliders, this.stairsColliders]) {
      for (const c of list) {
        if (c.enabled === false) continue;
        cb(c);
      }
    }
  }

  /** Would a player circle at (x, z, y) overlap any solid collider? */
  _overlapsAny(x, z, py) {
    const r = PLAYER.radius;
    const footY = py + 0.12;
    const headY = py + 1.66;
    let hit = false;
    this._forColliders((c) => {
      if (hit || c.cameraOnly) return;
      if (footY >= c.maxY || headY <= c.minY) return;
      const nx = Math.max(c.minX, Math.min(c.maxX, x));
      const nz = Math.max(c.minZ, Math.min(c.maxZ, z));
      const dx = x - nx;
      const dz = z - nz;
      if (dx * dx + dz * dz < r * r - 1e-9) hit = true;
    });
    return hit;
  }

  _resolveHorizontal(px, pz, py, fromX = px, fromZ = pz) {
    let x = px, z = pz;
    const r = PLAYER.radius;
    const footY = py + 0.12;
    const headY = py + 1.66;
    for (let pass = 0; pass < 2; pass++) {
      this._forColliders((c) => {
        if (c.cameraOnly) return;
        if (footY >= c.maxY || headY <= c.minY) return;
        const nx = Math.max(c.minX, Math.min(c.maxX, x));
        const nz = Math.max(c.minZ, Math.min(c.maxZ, z));
        const dx = x - nx;
        const dz = z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) return;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const push = r - d;
          x += (dx / d) * push;
          z += (dz / d) * push;
        } else {
          // Center is inside the box. Push out toward the side the player came
          // from (never to the far side of a thin wall), falling back to the
          // nearest face only when there is no usable "from" side.
          if (fromX <= c.minX) x = c.minX - r;
          else if (fromX >= c.maxX) x = c.maxX + r;
          else if (fromZ <= c.minZ) z = c.minZ - r;
          else if (fromZ >= c.maxZ) z = c.maxZ + r;
          else {
            const dl = x - c.minX, dr = c.maxX - x, df = z - c.minZ, db = c.maxZ - z;
            const m = Math.min(dl, dr, df, db);
            if (m === dl) x = c.minX - r;
            else if (m === dr) x = c.maxX + r;
            else if (m === df) z = c.minZ - r;
            else z = c.maxZ + r;
          }
        }
      });
    }
    // Final safety net: if the result still overlaps something (e.g. squeezed
    // between two colliders), stay at the last valid position for this step.
    if (this._overlapsAny(x, z, py) && !this._overlapsAny(fromX, fromZ, py)) {
      return { x: fromX, z: fromZ };
    }
    return { x, z };
  }

  // ------------------------------------------------------------ simulation
  update(dt, input = {}) {
    dt = Math.max(0, Math.min(dt, 0.05));
    if (dt === 0) return;
    this._dyn = this.dynamicSurfaceFn ? this.dynamicSurfaceFn() : [];

    // Ride a moving platform (floor 5).
    if (this.grounded && this.standingPlatformId) {
      const pf = this._dyn.find((p) => p.platformId === this.standingPlatformId);
      if (pf) this.z += pf.dz;
      else this.standingPlatformId = null;
    }

    const data = this.state.data;
    const carry = this.getCarry ? this.getCarry() : null;
    // Inside the biology maze the player always moves at the starting speed;
    // the upgraded speed returns as soon as he leaves the maze rectangle.
    const inBiologyMaze = this._inBiologyMaze();
    let maxSpeed = inBiologyMaze ? PLAYER.walkSpeed : getPlayerSpeed(data);
    if (carry) maxSpeed *= getCarrySpeedFactor(data, carry.tier);
    this.maxSpeed = maxSpeed;

    const inF = input.forward || 0;
    const inR = input.right || 0;
    const hasInput = inF !== 0 || inR !== 0;
    let dirX = 0, dirZ = 0;
    if (hasInput) {
      const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
      const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
      dirX = fx * inF + rx * inR;
      dirZ = fz * inF + rz * inR;
      const len = Math.hypot(dirX, dirZ);
      if (len > 1e-4) { dirX /= len; dirZ /= len; }
    }

    // Velocity smoothing (snappy on the ground, limited air control).
    const tvx = hasInput ? dirX * maxSpeed : 0;
    const tvz = hasInput ? dirZ * maxSpeed : 0;
    const dvx = tvx - this.vx;
    const dvz = tvz - this.vz;
    const dvl = Math.hypot(dvx, dvz);
    const maxDelta = (this.grounded ? (hasInput ? 58 : 46) : (hasInput ? 19 : 5)) * dt;
    if (dvl > 1e-5) {
      if (dvl <= maxDelta) { this.vx = tvx; this.vz = tvz; }
      else { this.vx += (dvx / dvl) * maxDelta; this.vz += (dvz / dvl) * maxDelta; }
    }

    // Horizontal motion in substeps so we never tunnel through thin gates.
    let mdx = (this.vx + this.kbx) * dt;
    let mdz = (this.vz + this.kbz) * dt;
    const ml = Math.hypot(mdx, mdz);
    if (ml > 0.9) { mdx *= 0.9 / ml; mdz *= 0.9 / ml; }
    const steps = Math.max(1, Math.ceil(Math.hypot(mdx, mdz) / SUBSTEP));
    for (let i = 0; i < steps; i++) {
      const fromX = this.x, fromZ = this.z;
      const res = this._resolveHorizontal(fromX + mdx / steps, fromZ + mdz / steps, this.y, fromX, fromZ);
      this.x = res.x; this.z = res.z;
    }
    const kbDecay = Math.exp(-5.2 * dt);
    this.kbx *= kbDecay;
    this.kbz *= kbDecay;

    // Face movement direction.
    if (hasInput && !this.facingLock) {
      const targetYaw = Math.atan2(dirX, dirZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 14);
    }

    // Jump.
    let jumpedNow = false;
    if (input.jump && this.grounded) {
      this.vy = PLAYER.jumpSpeed;
      this.grounded = false;
      this.support = null;
      this.standingPlatformId = null;
      this.fallStartY = this.y;
      jumpedNow = true;
      this._jumpEvent = true;
    }

    // Grounded: follow the surface under our feet, or walk off an edge.
    if (this.grounded) {
      const sup = this._findSupport(this.y, STEP_UP, STEP_DOWN);
      if (sup) {
        this.y = sup.h;
        this.vy = 0;
        this.support = sup.s;
        this.standingPlatformId = sup.s.dynamic ? sup.s.platformId : null;
        this._maybeCheckpoint(sup.s);
      } else {
        this.grounded = false;
        this.vy = 0;
        this.support = null;
        this.standingPlatformId = null;
        this.fallStartY = this.y;
      }
    }

    // Airborne: gravity, landing and fall-to-checkpoint.
    if (!this.grounded) {
      this.vy -= PLAYER.gravity * dt;
      const prevY = this.y;
      const newY = prevY + this.vy * dt;
      if (this.vy <= 0) {
        const land = this._findLanding(prevY, newY, Math.hypot(mdx, mdz));
        if (land) {
          const drop = this.fallStartY - land.h;
          if (drop > FALL_RESET_DROP) {
            this._fallRespawn();
          } else {
            const impact = -this.vy;
            this.y = land.h;
            this.vy = 0;
            this.grounded = true;
            this.support = land.s;
            this.standingPlatformId = land.s.dynamic ? land.s.platformId : null;
            this._maybeCheckpoint(land.s);
            if (impact > 2.6) this._landEvent = true;
          }
        } else {
          this.y = newY;
          if (this.y < this.fallStartY - FALL_RESET_DROP || this.y < -9) this._fallRespawn();
        }
      } else {
        this.y = newY;
      }
    }

    const planar = Math.hypot(this.vx, this.vz);
    this.speedNow = planar;

    // Footsteps + jump/landing sounds.
    if (this.grounded && planar > 1.2) {
      this.stepTimer -= dt * (planar / 4.8);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.36;
        const soft = this.support && (this.support.tag === 'field' || this.support.tag === 'hub');
        this.audio?.step(soft ? 'soft' : 'hard');
      }
    } else if (this.grounded) {
      this.stepTimer = Math.min(this.stepTimer, 0.14);
    }
    if (this._jumpEvent) { this._jumpEvent = false; this.audio?.play('jump'); }
    if (this._landEvent) { this._landEvent = false; this.audio?.play('land'); }
    void jumpedNow;

    // Sync the character model.
    const ch = this.character;
    ch.root.position.set(this.x, this.y, this.z);
    ch.root.rotation.y = this.yaw;
    ch.update(dt, { speed: planar, grounded: this.grounded, hasCarry: Boolean(carry) });
  }

  // ------------------------------------------------------------ camera
  /** True when a point sits inside the thickness of a walkable surface. */
  _surfaceBlocksAt(x, y, z) {
    const test = (s) => {
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) return false;
      const h = this._heightOf(s, z);
      return y >= h - 0.3 && y <= h + 0.12;
    };
    for (let i = 0; i < this.staticSurfaces.length; i++) if (test(this.staticSurfaces[i])) return true;
    for (let i = 0; i < this._dyn.length; i++) if (test(this._dyn[i])) return true;
    return false;
  }

  _surfaceOcclusion(tx, ty, tz, dx, dy, dz, maxDist) {
    const step = 0.2;
    for (let t = 0.5; t <= maxDist + 1e-6; t += step) {
      if (this._surfaceBlocksAt(tx + dx * t, ty + dy * t, tz + dz * t)) {
        return Math.max(0.3, t - step * 0.5);
      }
    }
    if (maxDist > 0.5 && this._surfaceBlocksAt(tx + dx * maxDist, ty + dy * maxDist, tz + dz * maxDist)) {
      return Math.max(0.3, maxDist - step);
    }
    return null;
  }

  _orbitConstrained(dt) {
    const pitch = this.camPitch;
    const yaw = this.camYaw;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const tx = this.x;
    const ty = this.y + PLAYER.camera.height;
    const tz = this.z;
    const dx = Math.sin(yaw) * cp;
    const dy = sp;
    const dz = Math.cos(yaw) * cp;

    let desired = PLAYER.camera.distance;
    const loc = getLocation(this.x, this.z);
    const ceil = getCameraCeiling(this.x, this.y, this.z, loc);
    if (ceil != null && sp > 1e-4) {
      desired = Math.min(desired, Math.max(0.4, (ceil - CAM_PAD - ty) / sp));
    }
    // Looking up (negative pitch) lowers the camera below the player. Keep it
    // above the floor the player stands on so upward views never clip through
    // the ground; the view direction (lookAt target) still reaches -camPitch.
    if (sp < -1e-4) {
      const minY = this.y + 0.24;
      const maxT = (minY - ty) / sp;
      if (Number.isFinite(maxT) && maxT > 0) desired = Math.min(desired, maxT);
    }
    desired = Math.max(0.3, desired);

    let hitT = desired;
    this._forColliders((c) => {
      const t = segmentAABB(tx, ty, tz, dx, dy, dz, c, CAM_PAD);
      if (t != null && t > 0.001 && t < hitT) hitT = t;
    });
    // Floors / ramps / platforms cutting through the view (e.g. the next
    // flight above the player on the staircase) pull the camera in front.
    const surfHit = this._surfaceOcclusion(tx, ty, tz, dx, dy, dz, hitT);
    if (surfHit != null && surfHit < hitT) hitT = surfHit;
    const allowed = Math.max(0.22, Math.min(desired, hitT));

    if (this.camSnap) {
      this.camDistance = allowed;
      this.camSnap = false;
    } else if (allowed < this.camDistance) {
      this.camDistance = allowed;
    } else {
      this.camDistance += (allowed - this.camDistance) * Math.min(1, dt * 5.5);
    }

    // Screen shake (hits, catches, falls).
    this.shakeAmt = Math.max(0, (this.shakeAmt || 0) - dt * 2.6);
    let sx = 0, sy = 0, sz = 0;
    if (this.shakeAmt > 0) {
      this._shakeT = (this._shakeT || 0) + dt * 41;
      const a = this.shakeAmt * 0.22;
      sx = Math.sin(this._shakeT * 1.13) * a;
      sy = Math.cos(this._shakeT * 1.71) * a;
      sz = Math.sin(this._shakeT * 0.87) * a;
    }

    return {
      x: tx + dx * this.camDistance + sx,
      y: ty + dy * this.camDistance + sy,
      z: tz + dz * this.camDistance + sz,
      tx: tx + sx * 0.4, ty: ty + sy * 0.4, tz: tz + sz * 0.4,
    };
  }

  /** True while the player is inside the floor 6 biology maze (first-person mode). */
  _inBiologyMaze() {
    if (Math.abs(this.y - FLOORS[BIOLOGY_CLASS.floor - 1].y) > 1.25) return false;
    return isInsideMaze(this.x, this.z);
  }

  isFirstPerson() { return this._firstPerson; }

  _firstPersonCamera(dt) {
    const pitch = this.camPitch;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const fx = -Math.sin(this.camYaw) * cp;
    const fy = -sp;
    const fz = -Math.cos(this.camYaw) * cp;

    // Subtle head bob while walking.
    const moving = this.grounded && this.speedNow > 1.2;
    this._fpBobAmt += ((moving ? 1 : 0) - this._fpBobAmt) * Math.min(1, dt * 8);
    if (moving) this._fpBobPhase += dt * (5.2 + this.speedNow * 0.55);
    const bob = Math.sin(this._fpBobPhase * 2) * 0.018 * this._fpBobAmt;

    // Screen shake (hits, catches, falls).
    this.shakeAmt = Math.max(0, (this.shakeAmt || 0) - dt * 2.6);
    let sx = 0, sy = 0, sz = 0;
    if (this.shakeAmt > 0) {
      this._shakeT = (this._shakeT || 0) + dt * 41;
      const a = this.shakeAmt * 0.22;
      sx = Math.sin(this._shakeT * 1.13) * a;
      sy = Math.cos(this._shakeT * 1.71) * a;
      sz = Math.sin(this._shakeT * 0.87) * a;
    }

    const ex = this.x + sx * 0.5;
    const ey = this.y + FIRST_PERSON_EYE + bob + sy * 0.5;
    const ez = this.z + sz * 0.5;
    return {
      x: ex, y: ey, z: ez,
      tx: ex + fx, ty: ey + fy, tz: ez + fz,
    };
  }

  updateCamera(dt) {
    if (!this.camera) return;
    const firstPerson = this._inBiologyMaze();
    if (firstPerson !== this._firstPerson) {
      this._firstPerson = firstPerson;
      this.camSnap = true;
      if (!firstPerson) {
        this.camPitch = Math.max(PLAYER.camera.minPitch, Math.min(PLAYER.camera.maxPitch, this.camPitch));
      }
    }
    const c = firstPerson ? this._firstPersonCamera(dt) : this._orbitConstrained(dt);
    this.camera.position.set(c.x, c.y, c.z);
    this.camera.lookAt(c.tx, c.ty, c.tz);
    this.cameraTarget.set(c.tx, c.ty, c.tz);
    if (this.character) {
      // In the maze the whole game is first-person, so the model is hidden.
      this.character.root.visible = !firstPerson && this.camDistance > 0.72;
    }
  }

  /** Space / arrows orbit (third-person) or turn the view (first-person). */
  rotateCamera(dYaw, dPitch) {
    this.camYaw += dYaw;
    const minP = this._firstPerson ? FIRST_PERSON_MIN_PITCH : PLAYER.camera.minPitch;
    const maxP = this._firstPerson ? FIRST_PERSON_MAX_PITCH : PLAYER.camera.maxPitch;
    this.camPitch = Math.max(minP, Math.min(maxP, this.camPitch + dPitch));
    // keep yaw bounded
    if (this.camYaw > Math.PI * 4) this.camYaw -= Math.PI * 4;
    if (this.camYaw < -Math.PI * 4) this.camYaw += Math.PI * 4;
  }
}
