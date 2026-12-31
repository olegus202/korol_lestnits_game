// Biology classroom maze on floor 6: 9 x 9 cell grid occupying the whole
// 17 m wide top room of the tower (x -8.5..8.5, z -59.5..-38).
//
// The layout is regenerated every time the player ascends to floor 6: the
// maze is carved from a random spanning tree, extra loops are opened, and a
// set of passages ("elements") is randomly turned on/off (walls added/removed)
// while a connectivity check guarantees an entrance -> exit path and that all
// cells stay reachable.
import { WORLD } from './constants.js';

const T = WORLD.tower;

export const MAZE = {
  cols: 9,
  rows: 9,
  x0: T.x0,          // -8.5
  x1: T.x1,          // 8.5
  zEntry: -39.6,     // front face of the maze (entrance hall is z -38..-39.6)
  zEnd: -57.2,       // back face of the maze (sale door hall is z -57.2..-59.5)
  cellW: (T.x1 - T.x0) / 9,
  cellL: (-39.6 - (-57.2)) / 9,
  wallThickness: 0.22,
  entryCol: 4,
  exitCol: 4,
};

/** Start point in the safe hall in front of the maze entrance. */
export const MAZE_START = { x: 0, z: (MAZE.zEntry + (-38)) / 2 };

// Live layout (reassigned by generateMazeLayout on every ascent).
export let openH = [];
export let openV = [];
let layoutVersion = 0;
let layoutInfo = null;
let cachedSegments = [];

// The entrance -> exit route is never a trivial straight dash: the generator
// keeps walling off shortcuts on the route while an alternate path exists.
const MIN_ENTRY_EXIT_PATH = 15;

function buildRandomMaze(rng) {
  const { cols, rows, entryCol, exitCol } = MAZE;
  const h = Array.from({ length: rows }, () => Array(Math.max(0, cols - 1)).fill(false));
  const v = Array.from({ length: Math.max(0, rows - 1) }, () => Array(cols).fill(false));

  // --- randomized DFS spanning tree (all cells connected) ---
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
  const dirs = [
    [0, 1, 'h'], [0, -1, 'h'],
    [1, 0, 'v'], [-1, 0, 'v'],
  ];
  const stack = [[0, entryCol]];
  visited[0][entryCol] = true;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const opts = [];
    for (const [dr, dc, kind] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || visited[nr][nc]) continue;
      opts.push([nr, nc, kind]);
    }
    if (!opts.length) { stack.pop(); continue; }
    const [nr, nc, kind] = opts[Math.floor(rng() * opts.length)];
    if (kind === 'h') h[r][Math.min(c, nc)] = true;
    else v[Math.min(r, nr)][c] = true;
    visited[nr][nc] = true;
    stack.push([nr, nc]);
  }

  // --- extra loops so the maze has multiple routes and the teacher can circle ---
  const loopTarget = Math.max(6, Math.round(cols * rows * 0.14));
  let loopsOpened = 0;
  for (let guard = 0; guard < 400 && loopsOpened < loopTarget; guard++) {
    if (rng() < 0.5) {
      const r = Math.floor(rng() * rows);
      const c = Math.floor(rng() * Math.max(1, cols - 1));
      if (cols > 1 && !h[r][c]) { h[r][c] = true; loopsOpened++; }
    } else {
      const r = Math.floor(rng() * Math.max(1, rows - 1));
      const c = Math.floor(rng() * cols);
      if (rows > 1 && !v[r][c]) { v[r][c] = true; loopsOpened++; }
    }
  }

  const canReachAll = () => {
    const seen = Array.from({ length: rows }, () => Array(cols).fill(false));
    const queue = [[0, entryCol]];
    seen[0][entryCol] = true;
    let count = 1;
    let head = 0;
    while (head < queue.length) {
      const [r, c] = queue[head++];
      const tryPush = (nr, nc) => {
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || seen[nr][nc]) return;
        seen[nr][nc] = true; count++; queue.push([nr, nc]);
      };
      if (c > 0 && h[r][c - 1]) tryPush(r, c - 1);
      if (c < cols - 1 && h[r][c]) tryPush(r, c + 1);
      if (r > 0 && v[r - 1][c]) tryPush(r - 1, c);
      if (r < rows - 1 && v[r][c]) tryPush(r + 1, c);
    }
    return count >= rows * cols;
  };

  // --- randomly toggle some passages (wall off / open) while keeping the maze passable ---
  const candidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) if (h[r][c]) candidates.push({ kind: 'h', r, c });
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) if (v[r][c]) candidates.push({ kind: 'v', r, c });
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = candidates[i]; candidates[i] = candidates[j]; candidates[j] = tmp;
  }
  const toggleCount = Math.min(candidates.length, Math.max(10, Math.round(cols * rows * 0.2)));
  const toggles = [];
  let togglesClosed = 0;
  for (let i = 0; i < toggleCount; i++) {
    const cand = candidates[i];
    let wall = false;
    if (rng() < 0.55) {
      if (cand.kind === 'h') h[cand.r][cand.c] = false;
      else v[cand.r][cand.c] = false;
      if (canReachAll()) {
        wall = true;
        togglesClosed++;
      } else if (cand.kind === 'h') {
        h[cand.r][cand.c] = true;
      } else {
        v[cand.r][cand.c] = true;
      }
    }
    toggles.push({ ...cand, wall });
  }

  // --- keep the entrance -> exit route long enough to be an actual maze ---
  const bfsPath = (from, to) => {
    const prev = new Map();
    const key = (r, c) => r * cols + c;
    prev.set(key(from.r, from.c), null);
    const queue = [from];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur.r === to.r && cur.c === to.c) {
        const out = [];
        let at = cur;
        while (at) { out.push(at); at = prev.get(key(at.r, at.c)); }
        out.reverse();
        return out;
      }
      const nb = [];
      if (cur.c > 0 && h[cur.r][cur.c - 1]) nb.push({ r: cur.r, c: cur.c - 1 });
      if (cur.c < cols - 1 && h[cur.r][cur.c]) nb.push({ r: cur.r, c: cur.c + 1 });
      if (cur.r > 0 && v[cur.r - 1][cur.c]) nb.push({ r: cur.r - 1, c: cur.c });
      if (cur.r < rows - 1 && v[cur.r][cur.c]) nb.push({ r: cur.r + 1, c: cur.c });
      for (const n of nb) {
        const k = key(n.r, n.c);
        if (prev.has(k)) continue;
        prev.set(k, { r: cur.r, c: cur.c });
        queue.push(n);
      }
    }
    return [];
  };
  const entry = { r: 0, c: entryCol };
  const exit = { r: rows - 1, c: exitCol };
  let route = bfsPath(entry, exit);
  for (let guard = 0; guard < 60 && route.length < MIN_ENTRY_EXIT_PATH; guard++) {
    const edges = [];
    for (let i = 0; i < route.length - 1; i++) {
      const a = route[i], b = route[i + 1];
      if (a.r === b.r) edges.push({ kind: 'h', r: a.r, c: Math.min(a.c, b.c) });
      else edges.push({ kind: 'v', r: Math.min(a.r, b.r), c: a.c });
    }
    // try edges in random order, preferring nothing in particular
    for (let i = edges.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = edges[i]; edges[i] = edges[j]; edges[j] = tmp;
    }
    let closedOne = false;
    for (const e of edges) {
      const store = e.kind === 'h' ? h : v;
      if (!store[e.r][e.c]) continue;
      store[e.r][e.c] = false;
      if (canReachAll()) {
        toggles.push({ kind: e.kind, r: e.r, c: e.c, wall: true });
        togglesClosed++;
        closedOne = true;
        break;
      }
      store[e.r][e.c] = true;
    }
    if (!closedOne) break;
    route = bfsPath(entry, exit);
  }

  return { h, v, toggles, togglesClosed };
}

function buildSegments(h, v) {
  const { cols, rows, x0, zEntry, zEnd, cellW, cellL, wallThickness: t, entryCol, exitCol } = MAZE;
  const segs = [];
  // Interior horizontal walls between rows r and r+1.
  for (let r = 0; r < rows - 1; r++) {
    const z = zEntry - (r + 1) * cellL;
    for (let c = 0; c < cols; c++) {
      if (v[r][c]) continue;
      segs.push({
        minX: x0 + c * cellW,
        maxX: x0 + (c + 1) * cellW,
        minZ: z - t / 2, maxZ: z + t / 2,
        tag: `maze-h-${r}-${c}`,
      });
    }
  }
  // Interior vertical walls between columns c and c+1.
  for (let c = 0; c < cols - 1; c++) {
    const x = x0 + (c + 1) * cellW;
    for (let r = 0; r < rows; r++) {
      if (h[r][c]) continue;
      const zTop = zEntry - r * cellL;
      const zBot = zEntry - (r + 1) * cellL;
      segs.push({
        minX: x - t / 2, maxX: x + t / 2,
        minZ: zBot, maxZ: zTop,
        tag: `maze-v-${r}-${c}`,
      });
    }
  }
  // Front boundary wall (one entrance opening in the middle column).
  for (let c = 0; c < cols; c++) {
    if (c === entryCol) continue;
    segs.push({
      minX: x0 + c * cellW,
      maxX: x0 + (c + 1) * cellW,
      minZ: zEntry - t / 2, maxZ: zEntry + t / 2,
      tag: `maze-front-${c}`,
    });
  }
  // Back boundary wall (one exit opening in the middle column, toward the sale door).
  for (let c = 0; c < cols; c++) {
    if (c === exitCol) continue;
    segs.push({
      minX: x0 + c * cellW,
      maxX: x0 + (c + 1) * cellW,
      minZ: zEnd - t / 2, maxZ: zEnd + t / 2,
      tag: `maze-back-${c}`,
    });
  }
  return segs;
}

/** Rebuild the random maze layout. Called on every ascent to floor 6. */
export function generateMazeLayout(rng = Math.random) {
  const built = buildRandomMaze(rng);
  openH = built.h;
  openV = built.v;
  layoutVersion += 1;
  cachedSegments = buildSegments(openH, openV);
  const entryExitPath = findMazePath(
    { r: 0, c: MAZE.entryCol },
    { r: MAZE.rows - 1, c: MAZE.exitCol },
  );
  layoutInfo = {
    version: layoutVersion,
    cols: MAZE.cols,
    rows: MAZE.rows,
    entryCol: MAZE.entryCol,
    exitCol: MAZE.exitCol,
    toggles: built.toggles,
    togglesClosed: built.togglesClosed,
    togglesOpen: built.toggles.length - built.togglesClosed,
    passages: openH.flat().filter(Boolean).length + openV.flat().filter(Boolean).length,
    walls: cachedSegments.length,
    entryExitPathLength: entryExitPath.length,
    passable: entryExitPath.length > 0,
  };
  return layoutInfo;
}

export function getMazeLayout() { return layoutInfo; }
export function getMazeVersion() { return layoutVersion; }

export function mazeCellCenter(r, c) {
  return {
    x: MAZE.x0 + (c + 0.5) * MAZE.cellW,
    z: MAZE.zEntry - (r + 0.5) * MAZE.cellL,
  };
}

/** Cell under a position inside the maze rectangle, or null when outside. */
export function mazeCellAt(x, z) {
  if (x < MAZE.x0 || x > MAZE.x1 || z > MAZE.zEntry || z < MAZE.zEnd) return null;
  const c = Math.max(0, Math.min(MAZE.cols - 1, Math.floor((x - MAZE.x0) / MAZE.cellW)));
  const r = Math.max(0, Math.min(MAZE.rows - 1, Math.floor((MAZE.zEntry - z) / MAZE.cellL)));
  return { r, c };
}

export function mazeNeighbors(r, c) {
  const out = [];
  if (c > 0 && openH[r]?.[c - 1]) out.push({ r, c: c - 1 });
  if (c < MAZE.cols - 1 && openH[r]?.[c]) out.push({ r, c: c + 1 });
  if (r > 0 && openV[r - 1]?.[c]) out.push({ r: r - 1, c });
  if (r < MAZE.rows - 1 && openV[r]?.[c]) out.push({ r: r + 1, c });
  return out;
}

/** BFS path (list of cells, including both ends) or [] when unreachable. */
export function findMazePath(from, to) {
  if (!from || !to) return [];
  if (from.r < 0 || from.r >= MAZE.rows || from.c < 0 || from.c >= MAZE.cols) return [];
  if (to.r < 0 || to.r >= MAZE.rows || to.c < 0 || to.c >= MAZE.cols) return [];
  const key = (r, c) => r * MAZE.cols + c;
  const startKey = key(from.r, from.c);
  const goalKey = key(to.r, to.c);
  if (startKey === goalKey) return [{ r: from.r, c: from.c }];
  const prev = new Map();
  prev.set(startKey, null);
  const queue = [{ r: from.r, c: from.c }];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const nb of mazeNeighbors(cur.r, cur.c)) {
      const k = key(nb.r, nb.c);
      if (prev.has(k)) continue;
      prev.set(k, { r: cur.r, c: cur.c });
      if (k === goalKey) {
        const path = [];
        let at = nb;
        while (at) { path.push(at); at = prev.get(key(at.r, at.c)); }
        path.reverse();
        return path;
      }
      queue.push(nb);
    }
  }
  return [];
}

/** Axis-aligned wall boxes (world coordinates) for the current maze layout. */
export function getMazeWallSegments() {
  return cachedSegments;
}

/** True when (x, z) is inside the maze rectangle (slightly inset from the entry/exit edges). */
export function isInsideMaze(x, z) {
  return x >= MAZE.x0 - 0.15 && x <= MAZE.x1 + 0.15
    && z <= MAZE.zEntry - 0.05 && z >= MAZE.zEnd + 0.05;
}

/** Safe zones: in front of the maze entrance and in front of the sale door. */
export function isSafeZone(x, z) {
  return z >= MAZE.zEntry || z <= MAZE.zEnd;
}

function segmentIntersectsAABB(x1, z1, x2, z2, s) {
  const dx = x2 - x1, dz = z2 - z1;
  let tmin = 0, tmax = 1;
  const axes = [
    [x1, dx, s.minX, s.maxX],
    [z1, dz, s.minZ, s.maxZ],
  ];
  for (const [o, d, mn, mx] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < mn || o > mx) return false;
    } else {
      let t1 = (mn - o) / d;
      let t2 = (mx - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
  }
  return tmax >= 0 && tmin <= 1;
}

/**
 * True when a straight line from (x1, z1) to (x2, z2) does not cross any maze
 * wall — the teacher cannot see the player through walls.
 */
export function hasMazeLineOfSight(x1, z1, x2, z2) {
  for (let i = 0; i < cachedSegments.length; i++) {
    if (segmentIntersectsAABB(x1, z1, x2, z2, cachedSegments[i])) return false;
  }
  return true;
}

// Initial layout for the scene build; it is regenerated on the first ascent.
generateMazeLayout();
