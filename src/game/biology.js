// Sixth floor — Biology classroom maze.
// The biology teacher patrols the maze following the current grid passages.
// She only notices and chases the player when she can actually see him: he is
// in front of her (≈140° field-of-view cone, never behind her back), a
// straight line does not cross any maze wall, and he is not in a safe zone
// (the hall before the maze entrance or the hall at the sale door).
//
// If she loses sight of the player, she does not simply forget him: she goes
// to the last place where she saw him, inspects it, then predicts where he
// could have fled (using his last movement direction and the maze layout) and
// checks those cells before returning to patrol.
//
// If she catches the player (and the player has not mastered all 100
// questions), she asks a random unanswered biology question with 4 options:
//   correct -> +50 coins and a 30-second "kindness" timer (she does not chase
//              or catch the player during it);
//   wrong   -> pants turn yellow in front / brown behind with drips for a
//              while, the player is sent back to the start of the maze;
//   all 100 answered correctly -> the teacher stops bothering the player;
//   all 100 answered with mistakes -> the question list resets.
import { FLOORS, BIOLOGY_CLASS } from '../core/constants.js';
import { BIOLOGY_QUESTIONS } from '../core/biologyQuestions.js';
import {
  MAZE, MAZE_START, findMazePath, mazeCellCenter, mazeCellAt,
  hasMazeLineOfSight, isSafeZone, isInsideMaze, getMazeVersion,
} from '../core/biologyMaze.js';
import { createBiologyTeacher } from '../render/teacher.js';

const TEACHER_PATROL_SPEED = 1.8; // m/s — slow patrol speed
const TEACHER_CHASE_SPEED = 2.35; // m/s — still much slower than the player (7.5)
const TEACHER_SEARCH_SPEED = 2.0; // m/s — going to the last seen spot / predicted cells
const CATCH_RADIUS = 0.82;
const RE_CATCH_COOLDOWN = 3.2;    // seconds after a quiz closes
const PANTS_DURATION = 20;        // seconds the ruined trousers stay visible
const KINDNESS_DURATION = 30;     // seconds the teacher ignores the player after a correct answer
const INSPECT_TIME = 1.5;         // seconds she looks around at the last seen spot
const SEARCH_LOOK_TIME = 1.0;     // seconds she checks each predicted cell
const PREDICT_MAX_STEPS = 5;      // how far ahead (in maze cells) she predicts the escape
const PREDICT_TARGETS = 2;        // how many likely escape cells she checks
const TEACHER_FOV_HALF_ANGLE = (70 * Math.PI) / 180; // ~140° front cone; she cannot see behind her back
// Must stay well below one movement step (speed * dt, min dt is 0.0001 s in
// the main loop → ≥ 0.00018 m). A larger tolerance made the teacher snap back
// to the cell center right after taking the first step, so at ~60 FPS she
// could stay at one cell forever, turning toward waypoints and "spinning".
const AT_CENTER_EPS = 0.0001;

export class BiologySystem {
  constructor({ stairsRoot, state, audio, bus, player, callbacks = {} }) {
    this.stairsRoot = stairsRoot;
    this.state = state;
    this.audio = audio;
    this.bus = bus;
    this.player = player;
    this.callbacks = callbacks;

    this.floorDef = FLOORS[BIOLOGY_CLASS.floor - 1];
    this.floorY = this.floorDef.y;

    this.quizOpen = false;
    this.quizAnswered = false;
    this.quizIndex = -1;
    this.cooldown = 1.2;
    this.pantsTimer = 0;
    this.kindnessTimer = 0;

    this.teacher = createBiologyTeacher();
    this.teacher.root.rotation.y = Math.PI;
    stairsRoot.add(this.teacher.root);

    this._cell = { r: 0, c: 0 };
    this._path = [];
    this._patrolTarget = null;
    this._mode = 'patrol'; // 'patrol' | 'chase' | 'investigate' | 'search'
    this._seek = false;
    this._seesPlayer = false;
    this._desiredYaw = Math.PI;
    this._layoutVersion = -1;
    this._time = 0;

    // Last sighting + investigation/prediction state.
    this._lastSeen = null;       // { x, z, cell, dirX, dirZ, time }
    this._investigateCell = null;
    this._approachSpot = null;   // exact last seen point inside the cell
    this._pauseTimer = 0;
    this._pauseKind = null;      // 'investigate' | 'search'
    this._pauseElapsed = 0;
    this._pauseBaseYaw = Math.PI;
    this._pauseLook = 0;         // head-only look-around while inspecting
    this._searchQueue = [];      // predicted cells still to check
    this._predicted = [];        // last prediction (for debug/tests)

    this._resetTeacherForLayout();

    this.bus?.on?.('stateReset', () => this._onStateReset());
  }

  _cellCenterDist() {
    const ctr = mazeCellCenter(this._cell.r, this._cell.c);
    return Math.hypot(this.teacherX - ctr.x, this.teacherZ - ctr.z);
  }

  _snapToCellCenter() {
    const ctr = mazeCellCenter(this._cell.r, this._cell.c);
    this.teacherX = ctr.x;
    this.teacherZ = ctr.z;
  }

  _setTeacherCell(cell) {
    this._cell = { r: cell.r, c: cell.c };
    const ctr = mazeCellCenter(cell.r, cell.c);
    this.teacherX = ctr.x;
    this.teacherZ = ctr.z;
    this.teacher.root.position.set(this.teacherX, this.floorY, this.teacherZ);
  }

  /** Pick a cell deep inside the maze (farthest from the entrance by BFS). */
  _pickSpawnCell() {
    const entry = { r: 0, c: MAZE.entryCol };
    let best = { r: Math.floor(MAZE.rows / 2), c: Math.floor(MAZE.cols / 2) };
    let bestLen = -1;
    for (let r = 0; r < MAZE.rows; r++) {
      for (let c = 0; c < MAZE.cols; c++) {
        const path = findMazePath(entry, { r, c });
        if (path.length > bestLen) {
          bestLen = path.length;
          best = { r, c };
        }
      }
    }
    return best;
  }

  /** Reset teacher position and patrol state for the current maze layout. */
  _resetTeacherForLayout() {
    this._layoutVersion = getMazeVersion();
    this._path = [];
    this._patrolTarget = null;
    this._mode = 'patrol';
    this._seek = false;
    this._seesPlayer = false;
    this._lastSeen = null;
    this._investigateCell = null;
    this._approachSpot = null;
    this._pauseTimer = 0;
    this._pauseKind = null;
    this._pauseElapsed = 0;
    this._pauseLook = 0;
    this._searchQueue = [];
    this._predicted = [];
    this._setTeacherCell(this._pickSpawnCell());
    this._desiredYaw = Math.PI;
    this.teacher.root.rotation.y = Math.PI;
    this._pickTarget();
  }

  /** Called after the maze layout was regenerated on a new ascent to floor 6. */
  onMazeLayoutChanged() {
    this._resetTeacherForLayout();
  }

  _pickTarget() {
    const { rows, cols } = MAZE;
    for (let attempt = 0; attempt < 24; attempt++) {
      const r = Math.floor(Math.random() * rows);
      const c = Math.floor(Math.random() * cols);
      if (r === this._cell.r && c === this._cell.c) continue;
      const path = findMazePath(this._cell, { r, c });
      if (path.length > 1) {
        this._path = path.slice(1);
        this._patrolTarget = { r, c };
        return;
      }
    }
    this._path = [];
    this._patrolTarget = null;
  }

  isQuizOpen() { return this.quizOpen; }
  isAnswered() { return this.quizAnswered; }

  _onStateReset() {
    this.quizOpen = false;
    this.quizAnswered = false;
    this.quizIndex = -1;
    this.cooldown = 1.2;
    this.kindnessTimer = 0;
    if (this.pantsTimer > 0) {
      this.pantsTimer = 0;
      this.callbacks.onPantsAccident?.(false);
    }
    this._resetTeacherForLayout();
  }

  _playerOnBiologyFloor() {
    return Math.abs(this.player.y - this.floorY) <= 1.25;
  }

  _playerInMaze() {
    if (!this._playerOnBiologyFloor()) return false;
    return isInsideMaze(this.player.x, this.player.z);
  }

  /** Teacher sees the player only in front of her, outside safe zones and with clear line of sight. */
  _canSeePlayer() {
    if (this.kindnessTimer > 0) return false;
    if (this.state.data.bio?.master) return false;
    const p = this.player;
    if (!this._playerOnBiologyFloor()) return false;
    if (isSafeZone(p.x, p.z)) return false;
    if (!this._playerInMaze()) return false;
    const dx = p.x - this.teacherX;
    const dz = p.z - this.teacherZ;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-4) {
      // The teacher has eyes in front, not on the back of her head: check a
      // forward field-of-view cone based on the direction she is facing.
      // During an inspection pause she looks around with her head only, so
      // the cone follows her gaze (still never reaching behind her back:
      // 70° half-angle + 0.8 rad head turn ≈ 116° < 180°).
      const headYaw = this._pauseTimer > 0 ? this._pauseLook : 0;
      const yaw = this.teacher.root.rotation.y + headYaw;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const facingDot = (dx * fx + dz * fz) / dist;
      if (facingDot < Math.cos(TEACHER_FOV_HALF_ANGLE)) return false;
    }
    return hasMazeLineOfSight(this.teacherX, this.teacherZ, p.x, p.z);
  }

  /** Remember where the player was last seen and which way he was moving. */
  _recordSighting() {
    const p = this.player;
    const cell = mazeCellAt(p.x, p.z) || this._cell;
    const vx = Number(p.vx) || 0;
    const vz = Number(p.vz) || 0;
    const speed = Math.hypot(vx, vz);
    let dirX = 0, dirZ = 0;
    if (speed > 0.35) {
      dirX = vx / speed;
      dirZ = vz / speed;
    } else {
      // Standing still: assume he would run away from the teacher.
      const ax = p.x - this.teacherX;
      const az = p.z - this.teacherZ;
      const al = Math.hypot(ax, az);
      if (al > 1e-4) { dirX = ax / al; dirZ = az / al; }
    }
    this._lastSeen = {
      x: p.x, z: p.z,
      cell: { r: cell.r, c: cell.c },
      dirX, dirZ,
      time: this._time,
    };
  }

  /** Correct answer: the teacher ignores the player for 30 seconds and patrols. */
  _startKindness() {
    this.kindnessTimer = KINDNESS_DURATION;
    this._seesPlayer = false;
    this._mode = 'patrol';
    this._seek = false;
    this._lastSeen = null;
    this._investigateCell = null;
    this._approachSpot = null;
    this._pauseTimer = 0;
    this._pauseKind = null;
    this._pauseElapsed = 0;
    this._pauseLook = 0;
    this._searchQueue = [];
    this._predicted = [];
    this._patrolTarget = null;
    this._path = [];
    if (this._cellCenterDist() > AT_CENTER_EPS) this._path = [{ ...this._cell }];
  }

  /**
   * Route toward `targetCell` without turning around needlessly. If the
   * teacher is already walking from her current cell toward the right
   * neighbouring cell, keep going and just re-plan the rest of the path;
   * otherwise return to her own cell center first (safe corner-free route).
   * Without this, switching chase <-> investigate while turning toward a
   * visible player reset the path back to the cell center every time, so she
   * reversed direction at the center and spun in place.
   */
  _routeToCell(targetCell, atCenter = this._cellCenterDist() <= AT_CENTER_EPS) {
    if (!targetCell) {
      this._path = atCenter ? [] : [{ ...this._cell }];
      return;
    }
    const nextPath = findMazePath(this._cell, targetCell);
    const first = nextPath.length > 1 ? nextPath[1] : null;
    const cur = this._path[0];
    if (!atCenter && first && cur && cur.r === first.r && cur.c === first.c) {
      this._path = nextPath.slice(1);
    } else if (!atCenter) {
      this._path = [{ ...this._cell }];
    } else {
      this._path = nextPath.length > 1 ? nextPath.slice(1) : [];
    }
  }

  /** Switch to chase mode when the player is visible. */
  _enterChase(atCenter) {
    this._mode = 'chase';
    this._seek = false;
    this._approachSpot = null;
    this._pauseTimer = 0;
    this._pauseKind = null;
    this._pauseElapsed = 0;
    this._pauseLook = 0;
    this._searchQueue = [];
    this._investigateCell = null;
    this._patrolTarget = null;
    const pCell = mazeCellAt(this.player.x, this.player.z) || this._cell;
    if (pCell.r === this._cell.r && pCell.c === this._cell.c) {
      // The player is in the same cell: it is convex and wall-free inside, so
      // she can walk straight at him from wherever she currently is.
      this._seek = true;
      this._path = [];
      return;
    }
    this._routeToCell(pCell, atCenter);
  }

  /** Lost sight of the player: go and check the last place he was seen. */
  _beginInvestigation() {
    this._mode = 'investigate';
    this._seek = false;
    this._approachSpot = null;
    this._pauseTimer = 0;
    this._pauseKind = null;
    this._pauseElapsed = 0;
    this._pauseLook = 0;
    this._searchQueue = [];
    this._predicted = [];
    this._patrolTarget = null;
    this._path = [];
    this._investigateCell = this._lastSeen ? { ...this._lastSeen.cell } : null;
    if (!this._investigateCell) {
      this._toPatrol();
      return;
    }
    this._routeToCell(this._investigateCell);
  }

  _teacherSpeed() {
    if (this._mode === 'chase') return TEACHER_CHASE_SPEED;
    if (this._mode === 'investigate' || this._mode === 'search') return TEACHER_SEARCH_SPEED;
    return TEACHER_PATROL_SPEED;
  }

  _toPatrol() {
    this._mode = 'patrol';
    this._seek = false;
    this._approachSpot = null;
    this._pauseTimer = 0;
    this._pauseKind = null;
    this._pauseElapsed = 0;
    this._pauseLook = 0;
    this._searchQueue = [];
    this._investigateCell = null;
    this._patrolTarget = null;
    this._path = [];
    if (this._cellCenterDist() > AT_CENTER_EPS) this._path = [{ ...this._cell }];
  }

  _startPause(kind, duration) {
    this._pauseKind = kind;
    this._pauseTimer = duration;
    this._pauseElapsed = 0;
    this._pauseLook = 0;
    this._pauseBaseYaw = this.teacher.root.rotation.y;
    this._desiredYaw = this._pauseBaseYaw;
    this._path = [];
    this._approachSpot = null;
    this._seek = false;
  }

  _endPause() {
    const kind = this._pauseKind;
    this._pauseKind = null;
    this._pauseTimer = 0;
    this._pauseLook = 0;
    if (kind === 'investigate') {
      this._beginPredictionSearch();
    } else if (kind === 'search') {
      if (this._searchQueue.length) this._searchQueue.shift();
      if (!this._searchQueue.length) {
        this._toPatrol();
      } else if (this._cellCenterDist() > AT_CENTER_EPS) {
        this._path = [{ ...this._cell }];
      }
    }
  }

  /**
   * Guess where the player could have run after the last sighting:
   * cells in the direction he was moving, within a few maze steps, with a bit
   * of randomness so the teacher does not always pick the same route.
   */
  _predictEscapeCells() {
    const seen = this._lastSeen;
    if (!seen) return [];
    const origin = seen.cell;
    const originCtr = mazeCellCenter(origin.r, origin.c);

    let dirX = seen.dirX;
    let dirZ = seen.dirZ;
    let dl = Math.hypot(dirX, dirZ);
    if (dl < 0.2) {
      // No remembered movement direction: run away from where the teacher is now.
      const ax = seen.x - this.teacherX;
      const az = seen.z - this.teacherZ;
      const al = Math.hypot(ax, az);
      if (al > 1e-4) { dirX = ax / al; dirZ = az / al; }
      else { dirX = 0; dirZ = 0; }
    } else {
      dirX /= dl;
      dirZ /= dl;
    }

    const candidates = [];
    for (let r = 0; r < MAZE.rows; r++) {
      for (let c = 0; c < MAZE.cols; c++) {
        if (r === origin.r && c === origin.c) continue;
        const path = findMazePath(origin, { r, c });
        const steps = path.length - 1;
        if (steps < 1 || steps > PREDICT_MAX_STEPS) continue;
        const ctr = mazeCellCenter(r, c);
        const vx = ctr.x - originCtr.x;
        const vz = ctr.z - originCtr.z;
        const vl = Math.hypot(vx, vz);
        const align = vl > 1e-4 ? (vx * dirX + vz * dirZ) / vl : 0;
        let score = align * 3.2 - (steps - 1) * 0.35 + (Math.random() - 0.5) * 0.8;
        if (align < -0.25) score -= 1.2; // unlikely he ran straight back past her
        candidates.push({ r, c, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const picked = [];
    for (const cand of candidates) {
      if (picked.length >= PREDICT_TARGETS) break;
      picked.push({ r: cand.r, c: cand.c });
    }
    return picked;
  }

  _beginPredictionSearch() {
    const targets = this._predictEscapeCells();
    this._predicted = targets.map((t) => ({ ...t }));
    this._searchQueue = targets.map((t) => ({ ...t }));
    this._investigateCell = null;
    this._approachSpot = null;
    if (!this._searchQueue.length) {
      this._toPatrol();
      return;
    }
    this._mode = 'search';
    this._seek = false;
    this._patrolTarget = null;
    this._path = this._cellCenterDist() > AT_CENTER_EPS ? [{ ...this._cell }] : [];
  }

  _decideAtCenter(sees) {
    // Drop stale waypoints pointing at the cell we are already standing in;
    // otherwise the teacher can "reach" her own center and turn on the spot.
    while (this._path.length) {
      const p = this._path[0];
      if (p.r === this._cell.r && p.c === this._cell.c) this._path.shift();
      else break;
    }
    if (this._mode === 'chase') {
      if (!sees) return;
      const pCell = mazeCellAt(this.player.x, this.player.z) || this._cell;
      if (pCell.r === this._cell.r && pCell.c === this._cell.c) {
        this._seek = true;
        this._path = [];
      } else {
        const path = findMazePath(this._cell, pCell);
        this._path = path.length > 1 ? path.slice(1) : [];
      }
      return;
    }

    if (this._mode === 'investigate') {
      const target = this._investigateCell;
      if (!target) { this._toPatrol(); return; }
      if (target.r === this._cell.r && target.c === this._cell.c) {
        const spot = this._lastSeen;
        if (spot) {
          const d = Math.hypot(spot.x - this.teacherX, spot.z - this.teacherZ);
          if (d > 0.14) {
            this._approachSpot = { x: spot.x, z: spot.z };
            return;
          }
        }
        this._startPause('investigate', INSPECT_TIME);
        return;
      }
      const path = findMazePath(this._cell, target);
      if (path.length > 1) this._path = path.slice(1);
      else this._toPatrol();
      return;
    }

    if (this._mode === 'search') {
      while (this._searchQueue.length) {
        const target = this._searchQueue[0];
        if (target.r === this._cell.r && target.c === this._cell.c) {
          this._startPause('search', SEARCH_LOOK_TIME);
          return;
        }
        const path = findMazePath(this._cell, target);
        if (path.length > 1) {
          this._path = path.slice(1);
          return;
        }
        this._searchQueue.shift();
      }
      this._toPatrol();
      return;
    }

    if (this._path.length === 0) this._pickTarget();
  }

  _updateTeacher(dt) {
    const teacher = this.teacher;
    const sees = this._canSeePlayer();
    this._seesPlayer = sees;
    let moving = false;
    const atCenter = this._cellCenterDist() <= AT_CENTER_EPS;

    if (sees) {
      this._recordSighting();
      if (this._mode !== 'chase') {
        this._enterChase(atCenter);
      }
    } else if (this._mode === 'chase') {
      // Lost sight of the player: check the last seen place and predict
      // where he could have run.
      this._beginInvestigation();
    }

    const speed = this._teacherSpeed();
    const step = speed * dt;

    if (this._pauseTimer > 0) {
      // Inspecting the last seen spot / a predicted cell: keep the body facing
      // forward and look around with the head only (no spinning on the spot).
      this._pauseTimer -= dt;
      this._pauseElapsed += dt;
      this._desiredYaw = this._pauseBaseYaw;
      this._pauseLook = Math.sin(this._pauseElapsed * 2.8) * 0.8;
      if (this._pauseTimer <= 0) {
        this._pauseTimer = 0;
        this._endPause();
      }
    } else if (this._approachSpot) {
      // Walk from the cell center to the exact last seen point (same cell, no walls inside).
      const spot = this._approachSpot;
      const dx = spot.x - this.teacherX;
      const dz = spot.z - this.teacherZ;
      const dist = Math.hypot(dx, dz);
      if (dist <= Math.max(step, 0.06)) {
        this.teacherX = spot.x;
        this.teacherZ = spot.z;
        this._approachSpot = null;
        this._startPause('investigate', INSPECT_TIME);
      } else {
        this.teacherX += (dx / dist) * step;
        this.teacherZ += (dz / dist) * step;
        this._desiredYaw = Math.atan2(dx, dz);
        moving = true;
      }
    } else {
      // If we were walking straight toward the player inside his cell and he
      // stepped into another cell (or out of sight), return to the cell center
      // first so we never cut a corner through a wall.
      if (this._mode === 'chase' && this._seek) {
        const pCell = mazeCellAt(this.player.x, this.player.z);
        const sameCell = pCell && pCell.r === this._cell.r && pCell.c === this._cell.c;
        if (!sees || !sameCell) {
          this._seek = false;
          this._path = this._cellCenterDist() > AT_CENTER_EPS ? [{ ...this._cell }] : [];
        }
      }

      const centerNow = this._cellCenterDist() <= AT_CENTER_EPS;
      if (centerNow && !this._seek) {
        this._snapToCellCenter();
        this._decideAtCenter(sees);
      }

      if (this._seek && this._mode === 'chase' && sees) {
        // Same cell as the player: the cell is convex and wall-free inside, so
        // walking straight toward him is safe.
        const dx = this.player.x - this.teacherX;
        const dz = this.player.z - this.teacherZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-4) {
          const move = Math.min(dist, step);
          this.teacherX += (dx / dist) * move;
          this.teacherZ += (dz / dist) * move;
          this._desiredYaw = Math.atan2(dx, dz);
          moving = true;
        }
      } else if (this._path.length) {
        const next = this._path[0];
        const ctr = mazeCellCenter(next.r, next.c);
        const dx = ctr.x - this.teacherX;
        const dz = ctr.z - this.teacherZ;
        const dist = Math.hypot(dx, dz);
        if (dist <= step || dist <= 1e-4) {
          this.teacherX = ctr.x;
          this.teacherZ = ctr.z;
          this._cell = { r: next.r, c: next.c };
          this._path.shift();
          moving = true;
        } else {
          this.teacherX += (dx / dist) * step;
          this.teacherZ += (dz / dist) * step;
          this._desiredYaw = Math.atan2(dx, dz);
          moving = true;
        }
      }
    }

    teacher.root.position.set(this.teacherX, this.floorY, this.teacherZ);
    if (this._desiredYaw == null) this._desiredYaw = teacher.root.rotation.y;
    let dy = this._desiredYaw - teacher.root.rotation.y;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    teacher.root.rotation.y += dy * Math.min(1, dt * 7);
    teacher.update(dt, { speed: moving ? speed : 0, look: this._pauseTimer > 0 ? this._pauseLook : 0 });
  }

  _catch() {
    const bio = this.state.data.bio;
    const total = BIOLOGY_QUESTIONS.length;
    let pool = [];
    for (let i = 0; i < total; i++) if (!bio.answered.includes(i)) pool.push(i);
    if (!pool.length) {
      if (bio.master) return;
      bio.answered = [];
      bio.wrong = 0;
      this.state.save();
      for (let i = 0; i < total; i++) pool.push(i);
    }
    const idx = pool[Math.floor(Math.random() * pool.length)];
    this.quizOpen = true;
    this.quizAnswered = false;
    this.quizIndex = idx;
    this.audio?.play?.('wake');
    this.callbacks.onQuizShow?.({
      index: idx,
      question: BIOLOGY_QUESTIONS[idx],
      number: bio.answered.length + 1,
      total,
    });
  }

  /** Answer the currently shown question (0..3). Returns the result or null. */
  answer(optionIndex) {
    if (!this.quizOpen || this.quizAnswered) return null;
    const idx = this.quizIndex;
    const q = BIOLOGY_QUESTIONS[idx];
    if (!q) return null;
    const chosen = Number(optionIndex);
    if (!Number.isInteger(chosen) || chosen < 0 || chosen >= q.options.length) return null;
    const correct = chosen === q.correct;
    this.quizAnswered = true;
    let outcome;
    let coins = 0;
    if (correct) {
      coins = this.state.addCoins(BIOLOGY_CLASS.reward, 'bio');
      this.audio?.play?.('correct');
      outcome = this.state.answerBioQuestion(idx, true);
      this._startKindness();
    } else {
      this.audio?.play?.('wrong');
      this._startPantsAccident();
      this.callbacks.onWrongTeleport?.();
      outcome = this.state.answerBioQuestion(idx, false);
    }
    const total = BIOLOGY_QUESTIONS.length;
    let message;
    if (outcome.master) {
      message = 'Ты ответил верно на все 100 вопросов! Учительница больше не будет к тебе приставать.';
    } else if (outcome.reset) {
      message = `Ты ответил на все 100 вопросов, но были ошибки — список вопросов обнулён. Учительница подобрела на ${KINDNESS_DURATION} секунд, а потом снова начнёт спрашивать.`;
    } else if (correct) {
      message = `Верно! +${BIOLOGY_CLASS.reward} монет. Учительница подобрела на ${KINDNESS_DURATION} секунд и не будет приставать. Отвечено вопросов: ${outcome.answeredCount} из ${total}.`;
    } else {
      message = `Неверно. Правильный ответ: «${q.options[q.correct]}». Штаны… теперь жёлто-коричневые, и тебя вернуло к началу лабиринта. Отвечено: ${outcome.answeredCount} из ${total}.`;
    }
    const result = {
      index: idx, correct, chosen, correctIndex: q.correct, coins,
      outcome, message,
    };
    this.callbacks.onQuizResult?.(result);
    return result;
  }

  _startPantsAccident() {
    this.pantsTimer = PANTS_DURATION;
    this.callbacks.onPantsAccident?.(true);
  }

  /** Close the quiz modal after the answer has been read. */
  closeQuiz() {
    if (!this.quizOpen) return;
    this.quizOpen = false;
    this.quizAnswered = false;
    this.cooldown = RE_CATCH_COOLDOWN;
    this.callbacks.onQuizClose?.();
  }

  /** Called every active frame from the main loop. */
  update(dt, t, inStairs) {
    this._time += dt;
    if (getMazeVersion() !== this._layoutVersion) this._resetTeacherForLayout();
    if (this.kindnessTimer > 0) {
      this.kindnessTimer -= dt;
      if (this.kindnessTimer < 0) this.kindnessTimer = 0;
    }
    if (this.pantsTimer > 0) {
      this.pantsTimer -= dt;
      if (this.pantsTimer <= 0) {
        this.pantsTimer = 0;
        this.callbacks.onPantsAccident?.(false);
      }
    }
    if (this.cooldown > 0) this.cooldown -= dt;
    if (!inStairs) {
      this._seesPlayer = false;
      return;
    }
    this._updateTeacher(dt);
    if (this.quizOpen || this.cooldown > 0) return;
    if (this.state.data.bio?.master) return;
    if (this.kindnessTimer > 0) return;
    if (!this._seesPlayer) return;
    if (!this._playerInMaze() || isSafeZone(this.player.x, this.player.z)) return;
    const d = Math.hypot(this.player.x - this.teacherX, this.player.z - this.teacherZ);
    if (d <= CATCH_RADIUS) this._catch();
  }

  debugState() {
    const bio = this.state.data.bio || {};
    const p = this.player;
    return {
      open: this.quizOpen,
      answered: this.quizAnswered,
      quizIndex: this.quizIndex,
      cooldown: +Math.max(0, this.cooldown).toFixed(2),
      pantsTimer: +Math.max(0, this.pantsTimer).toFixed(2),
      kindnessTimer: +Math.max(0, this.kindnessTimer).toFixed(2),
      kindnessMax: KINDNESS_DURATION,
      teacher: {
        x: +this.teacherX.toFixed(2), y: this.floorY, z: +this.teacherZ.toFixed(2),
        cell: { ...this._cell }, pathLeft: this._path.length,
        mode: this._mode, seesPlayer: this._seesPlayer, chasing: this._mode === 'chase',
        investigating: this._mode === 'investigate',
        searching: this._mode === 'search',
        speed: this._teacherSpeed(),
        lastSeen: this._lastSeen ? {
          x: +this._lastSeen.x.toFixed(2),
          z: +this._lastSeen.z.toFixed(2),
          cell: { ...this._lastSeen.cell },
          dirX: +this._lastSeen.dirX.toFixed(2),
          dirZ: +this._lastSeen.dirZ.toFixed(2),
        } : null,
        predicted: this._predicted.map((c) => ({ ...c })),
        searchQueue: this._searchQueue.map((c) => ({ ...c })),
        path: this._path.map((c) => ({ ...c })),
        yaw: +this.teacher.root.rotation.y.toFixed(2),
        fovDeg: Math.round((TEACHER_FOV_HALF_ANGLE * 180) / Math.PI) * 2,
        inspectTimer: +Math.max(0, this._pauseTimer).toFixed(2),
        inspectKind: this._pauseKind,
      },
      playerSafe: isSafeZone(p.x, p.z),
      playerInMaze: this._playerInMaze(),
      layoutVersion: getMazeVersion(),
      start: { ...MAZE_START },
      bio: {
        answered: bio.answered ? bio.answered.length : 0,
        wrong: bio.wrong || 0,
        master: Boolean(bio.master),
        total: BIOLOGY_QUESTIONS.length,
      },
    };
  }
}
