// Grid helpers. Owned by the lead. Pure functions; never mutate their inputs.
import { DIRS, TILE_DEFS } from './types';
import type { Cell, Grid, Level, Placement, PlacedTile, Rotation, Terrain, TileType } from './types';

export function inBounds(grid: Grid, cell: Cell): boolean {
  return cell.row >= 0 && cell.col >= 0 && cell.row < grid.size && cell.col < grid.size;
}

export function tileAt(grid: Grid, cell: Cell): PlacedTile | null {
  return inBounds(grid, cell) ? grid.cells[cell.row][cell.col] : null;
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.row === b.row && a.col === b.col;
}

export function cellKey(c: Cell): string {
  return `${c.row},${c.col}`;
}

export function neighbors(grid: Grid, cell: Cell, diagonal = false): Cell[] {
  const out: Cell[] = [];
  for (const d of DIRS) {
    const n = { row: cell.row + d.row, col: cell.col + d.col };
    if (inBounds(grid, n)) out.push(n);
  }
  if (diagonal) {
    for (const dr of [-1, 1]) {
      for (const dc of [-1, 1]) {
        const n = { row: cell.row + dr, col: cell.col + dc };
        if (inBounds(grid, n)) out.push(n);
      }
    }
  }
  return out;
}

export function frontCell(cell: Cell, rotation: Rotation): Cell {
  const d = DIRS[rotation];
  return { row: cell.row + d.row, col: cell.col + d.col };
}

export function emptyGrid(size: number, river: Cell[] = [], hills: Cell[] = []): Grid {
  const cells: (PlacedTile | null)[][] = [];
  const terrain: Terrain[][] = [];
  for (let r = 0; r < size; r++) {
    cells.push(new Array<PlacedTile | null>(size).fill(null));
    terrain.push(new Array<Terrain>(size).fill('grass'));
  }
  for (const c of river) terrain[c.row][c.col] = 'river';
  for (const c of hills) terrain[c.row][c.col] = 'hill';
  return { size, cells, terrain };
}

export function cloneGrid(grid: Grid): Grid {
  return {
    size: grid.size,
    cells: grid.cells.map((row) => row.map((t) => (t ? { ...t } : null))),
    terrain: grid.terrain.map((row) => [...row]),
  };
}

/** Fresh grid for a level with its locked anchors placed. */
export function gridForLevel(level: Level): Grid {
  const g = emptyGrid(level.size, level.river, level.hills ?? []);
  for (const p of level.preplaced) {
    g.cells[p.cell.row][p.cell.col] = { type: p.type, rotation: p.rotation, locked: true };
  }
  return g;
}

/** True when a tile type may stand on this terrain. */
export function canStandOn(type: TileType, terrain: Terrain): boolean {
  const def = TILE_DEFS[type];
  return terrain === def.terrain || (terrain === 'hill' && def.hillOk === true);
}

/** Why a tile cannot go on a cell, or null when it can. */
export function placementError(grid: Grid, cell: Cell, type: TileType): string | null {
  if (!inBounds(grid, cell)) return 'out of bounds';
  if (grid.cells[cell.row][cell.col]) return 'occupied';
  const terrain = grid.terrain[cell.row][cell.col];
  if (!canStandOn(type, terrain)) {
    if (TILE_DEFS[type].terrain === 'river') return 'bridges go on the river';
    return terrain === 'hill' ? 'only trees, snowmen and lighthouses fit on a hill' : 'cannot build on the river';
  }
  return null;
}

/** Returns a new grid with the placement applied (unlocked). Throws when invalid. */
export function place(grid: Grid, p: Placement): Grid {
  const err = placementError(grid, p.cell, p.type);
  if (err) throw new Error(`cannot place ${p.type} at ${cellKey(p.cell)}: ${err}`);
  const g = cloneGrid(grid);
  g.cells[p.cell.row][p.cell.col] = { type: p.type, rotation: TILE_DEFS[p.type].rotatable ? p.rotation : 0, locked: false };
  return g;
}

export function applyPlacements(grid: Grid, ps: Placement[]): Grid {
  return ps.reduce((g, p) => place(g, p), grid);
}

export function allTiles(grid: Grid): { cell: Cell; tile: PlacedTile }[] {
  const out: { cell: Cell; tile: PlacedTile }[] = [];
  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size; col++) {
      const tile = grid.cells[row][col];
      if (tile) out.push({ cell: { row, col }, tile });
    }
  }
  return out;
}

export function inventoryCount(inv: Partial<Record<TileType, number>>): number {
  return Object.values(inv).reduce((a, b) => a + (b ?? 0), 0);
}
