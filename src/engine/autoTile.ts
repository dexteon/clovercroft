import { DIRS, DIR_BITS, TILE_DEFS } from './types';
import type { Cell, Grid } from './types';
import { frontCell, inBounds, sameCell, tileAt } from './grid';

function at(cell: Cell, i: number): Cell {
  return { row: cell.row + DIRS[i].row, col: cell.col + DIRS[i].col };
}

/**
 * 4-neighbor bitmask (N=1, E=2, S=4, W=8) for a walkable tile: a bit is set when that neighbor is
 * walkable, or is a rotatable building whose front door faces this cell. 0 for non-walkable cells.
 */
export function pathMask(grid: Grid, cell: Cell): number {
  const self = tileAt(grid, cell);
  if (!self || !TILE_DEFS[self.type].walkable) return 0;
  let mask = 0;
  for (let i = 0; i < 4; i++) {
    const nc = at(cell, i);
    const t = tileAt(grid, nc);
    if (!t) continue;
    const def = TILE_DEFS[t.type];
    if (def.walkable || (def.rotatable && sameCell(frontCell(nc, t.rotation), cell))) mask |= DIR_BITS[i];
  }
  return mask;
}

/** 4-neighbor bitmask of neighboring pond tiles, for merging pond edges. 0 when the cell is not a pond. */
export function pondMask(grid: Grid, cell: Cell): number {
  if (tileAt(grid, cell)?.type !== 'pond') return 0;
  let mask = 0;
  for (let i = 0; i < 4; i++) {
    if (tileAt(grid, at(cell, i))?.type === 'pond') mask |= DIR_BITS[i];
  }
  return mask;
}

/** 4-neighbor bitmask of neighboring river terrain cells, for drawing river banks. */
export function riverMask(grid: Grid, cell: Cell): number {
  let mask = 0;
  for (let i = 0; i < 4; i++) {
    const n = at(cell, i);
    if (inBounds(grid, n) && grid.terrain[n.row][n.col] === 'river') mask |= DIR_BITS[i];
  }
  return mask;
}
