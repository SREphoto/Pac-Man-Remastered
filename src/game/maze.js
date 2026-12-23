/**
 * Exact 17x19 grid extracted from pac-man_remaster.glb.
 * World cell (ix, iz) has world center (ix + 0.5, iz + 0.5).
 * ix in [-8..8] -> col in [0..16] (col = ix + 8)
 * iz in [-8..10] -> row in [0..18] (row = iz + 8)
 */

export const MIN_IX = -8;
export const MAX_IX = 8;
export const MIN_IZ = -8;
export const MAX_IZ = 10;
export const COLS = 17;
export const ROWS = 19;
export const TUNNEL_IZ = 0;
export const TUNNEL_ROW = 8;

const GRID_STRINGS = [
  '........#........', // z = -8
  '.##.###.#.###.##.', // z = -7
  '.................', // z = -6
  '.##.#.#####.#.##.', // z = -5
  '....#...#...#....', // z = -4
  '###.#.#.#.#.#.###', // z = -3
  '###.#.......#.###', // z = -2
  '###.#.##.##.#.###', // z = -1  (x=0 is ghost gate)
  '......#...#......', // z =  0  (warp tunnel row, ghost house -1..1)
  '###.#.#####.#.###', // z =  1
  '###.#.......#.###', // z =  2
  '###.#.#####.#.###', // z =  3
  '........#........', // z =  4
  '.##.###.#.###.##.', // z =  5
  '..#...........#..', // z =  6
  '#.#.#.#.#.#.#.#.#', // z =  7
  '....#...#...#....', // z =  8
  '.######.#.######.', // z =  9
  '.................', // z = 10
];

// Ghost house interior & gate cells (excluded from pellets & Pac-Man entry)
export const GHOST_HOUSE_CELLS = new Set([
  '-1,0',
  '0,0',
  '1,0',
]);
export const GHOST_GATE_CELL = { ix: 0, iz: -1 };
export const GHOST_EXIT_TARGET = { ix: 0, iz: -2 };
export const GHOST_HOME_CENTER = { ix: 0, iz: 0 };

// Exact world (ix, iz) coordinates of the 12 Power Batteries in pac-man_remaster.glb
export const BATTERY_CELLS = [
  { name: 'battery_551', ix: 2, iz: 6 },
  { name: 'battery.001_554', ix: 4, iz: 6 },
  { name: 'battery.002_552', ix: 7, iz: 6 },
  { name: 'battery.003_553', ix: 7, iz: 4 },
  { name: 'battery.004_555', ix: 5, iz: 0 },
  { name: 'battery.005_556', ix: 5, iz: -4 },
  { name: 'battery.006_557', ix: 5, iz: -6 },
  { name: 'battery.007_558', ix: -5, iz: -6 },
  { name: 'battery.008_559', ix: -5, iz: -8 },
  { name: 'battery.009_560', ix: -5, iz: 0 },
  { name: 'battery.010_561', ix: -5, iz: 6 },
  { name: 'battery.011_562', ix: 0, iz: -2 },
];

export const BATTERY_CELL_KEYS = new Set(BATTERY_CELLS.map((b) => `${b.ix},${b.iz}`));

export const DIRS = {
  NONE: { dx: 0, dz: 0, name: 'NONE' },
  UP: { dx: 0, dz: -1, name: 'UP' },
  DOWN: { dx: 0, dz: 1, name: 'DOWN' },
  LEFT: { dx: -1, dz: 0, name: 'LEFT' },
  RIGHT: { dx: 1, dz: 0, name: 'RIGHT' },
};

export const DIR_LIST = [DIRS.UP, DIRS.LEFT, DIRS.DOWN, DIRS.RIGHT];

export function cellKey(ix, iz) {
  return `${ix},${iz}`;
}

export function worldToCell(x, z) {
  return {
    ix: Math.floor(x),
    iz: Math.floor(z),
  };
}

export function cellToWorld(ix, iz) {
  return {
    x: ix + 0.5,
    z: iz + 0.5,
  };
}

export function isWalkable(ix, iz, allowGhostHouse = false) {
  if (iz === TUNNEL_IZ && (ix < MIN_IX || ix > MAX_IX)) {
    return true;
  }
  const col = ix - MIN_IX;
  const row = iz - MIN_IZ;
  if (row < 0 || row >= ROWS || col < 0 || col >= COLS) {
    return false;
  }
  if (GRID_STRINGS[row][col] !== '.') {
    return false;
  }
  if (!allowGhostHouse) {
    if (GHOST_HOUSE_CELLS.has(cellKey(ix, iz))) return false;
    if (ix === GHOST_GATE_CELL.ix && iz === GHOST_GATE_CELL.iz) return false;
  }
  return true;
}

export function wrapHorizontalX(x) {
  const minX = MIN_IX;
  const maxX = MAX_IX + 1;
  const width = maxX - minX; // 17
  if (x < minX) return x + width;
  if (x >= maxX) return x - width;
  return x;
}

export function wrapCellIx(ix) {
  if (ix < MIN_IX) return MAX_IX;
  if (ix > MAX_IX) return MIN_IX;
  return ix;
}

export function getPelletCells() {
  const pellets = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (GRID_STRINGS[row][col] !== '.') continue;
      const ix = col + MIN_IX;
      const iz = row + MIN_IZ;
      const key = cellKey(ix, iz);
      // Exclude ghost house, gate, Pac-Man start, warp tunnel edges, and battery cells
      if (GHOST_HOUSE_CELLS.has(key)) continue;
      if (ix === GHOST_GATE_CELL.ix && iz === GHOST_GATE_CELL.iz) continue;
      if (ix === 0 && iz === 6) continue; // Pac-Man spawn
      if (iz === TUNNEL_IZ && (ix <= -7 || ix >= 7)) continue; // Tunnel ends
      if (BATTERY_CELL_KEYS.has(key)) continue;
      pellets.push({ ix, iz, key });
    }
  }
  return pellets;
}

export function oppositeDir(dir) {
  if (dir === DIRS.UP) return DIRS.DOWN;
  if (dir === DIRS.DOWN) return DIRS.UP;
  if (dir === DIRS.LEFT) return DIRS.RIGHT;
  if (dir === DIRS.RIGHT) return DIRS.LEFT;
  return DIRS.NONE;
}

export function getAvailableDirs(ix, iz, currentDir, allowGhostHouse = false, allowReverse = false) {
  const opp = oppositeDir(currentDir);
  const options = [];
  for (const d of DIR_LIST) {
    if (!allowReverse && d === opp) continue;
    let nx = ix + d.dx;
    const nz = iz + d.dz;
    if (nz === TUNNEL_IZ && (nx < MIN_IX || nx > MAX_IX)) {
      nx = wrapCellIx(nx);
    }
    if (isWalkable(nx, nz, allowGhostHouse)) {
      options.push(d);
    }
  }
  if (options.length === 0 && currentDir !== DIRS.NONE) {
    let rx = ix + opp.dx;
    const rz = iz + opp.dz;
    if (rz === TUNNEL_IZ && (rx < MIN_IX || rx > MAX_IX)) {
      rx = wrapCellIx(rx);
    }
    if (isWalkable(rx, rz, allowGhostHouse)) {
      options.push(opp);
    }
  }
  return options;
}

export function chooseBestDirToward(ix, iz, targetIx, targetIz, currentDir, allowGhostHouse = false, allowReverse = false) {
  const options = getAvailableDirs(ix, iz, currentDir, allowGhostHouse, allowReverse);
  if (options.length === 0) return DIRS.NONE;
  let best = options[0];
  let bestDist = Infinity;
  for (const d of options) {
    let nx = ix + d.dx;
    const nz = iz + d.dz;
    if (nz === TUNNEL_IZ && (nx < MIN_IX || nx > MAX_IX)) {
      nx = wrapCellIx(nx);
    }
    const dx = nx - targetIx;
    const dz = nz - targetIz;
    const dist = dx * dx + dz * dz;
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

/**
 * Zone lookup for HUD telemetry and ambient feedback
 */
export function getZoneName(ix, iz) {
  if (iz <= -3) return 'BIO-LABS & GARDEN';
  if (iz >= 3) return ix <= 0 ? 'TOXIC CONTAINMENT' : 'RBMK REACTOR HALL';
  return 'CENTRAL HUB';
}
