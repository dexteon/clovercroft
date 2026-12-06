import { TILE_DEFS } from './types';
import type { Cell, Grid, VictoryRoute } from './types';
import { allTiles, cellKey, neighbors, sameCell, tileAt } from './grid';

/**
 * Shortest route from one tile's cell to another's, walking only on walkable tiles in between.
 * Returns [from, ...walkable cells..., to], [from, to] when they are orthogonally adjacent, or null.
 */
export function findPath(grid: Grid, from: Cell, to: Cell): Cell[] | null {
  if (sameCell(from, to)) return [from];
  const prev = new Map<string, Cell>();
  const seen = new Set<string>([cellKey(from)]);
  const queue: Cell[] = [from];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const nb of neighbors(grid, cur)) {
      const key = cellKey(nb);
      if (seen.has(key)) continue;
      if (sameCell(nb, to)) {
        const path: Cell[] = [to, cur];
        let back = cur;
        while (!sameCell(back, from)) {
          back = prev.get(cellKey(back)) as Cell;
          path.push(back);
        }
        return path.reverse();
      }
      const t = tileAt(grid, nb);
      if (t && TILE_DEFS[t.type].walkable) {
        seen.add(key);
        prev.set(key, cur);
        queue.push(nb);
      }
    }
  }
  return null;
}

/**
 * Victory lap: start at the retriever_house, visit every other 'house'-tagged tile reachable by
 * path (nearest first), end at the dog_park when reachable. Unreachable houses are skipped.
 * Returns null when there is no retriever_house.
 */
export function computeVictoryRoute(grid: Grid): VictoryRoute | null {
  const tiles = allTiles(grid);
  const start = tiles.find((t) => t.tile.type === 'retriever_house');
  if (!start) return null;
  const houses = tiles
    .filter((t) => t.tile.type !== 'retriever_house' && TILE_DEFS[t.tile.type].tags.includes('house'))
    .map((t) => t.cell);
  const parkTile = tiles.find((t) => t.tile.type === 'dog_park');

  const cells: Cell[] = [start.cell];
  const pauses: number[] = [];
  let current = start.cell;
  const remaining = [...houses];

  while (remaining.length > 0) {
    let bestIdx = -1;
    let bestPath: Cell[] | null = null;
    for (let i = 0; i < remaining.length; i++) {
      const p = findPath(grid, current, remaining[i]);
      if (p && (!bestPath || p.length < bestPath.length)) {
        bestPath = p;
        bestIdx = i;
      }
    }
    if (!bestPath) break;
    cells.push(...bestPath.slice(1));
    pauses.push(cells.length - 1);
    current = remaining[bestIdx];
    remaining.splice(bestIdx, 1);
  }

  let park: Cell | null = null;
  if (parkTile) {
    const p = findPath(grid, current, parkTile.cell);
    if (p) {
      cells.push(...p.slice(1));
      park = parkTile.cell;
    }
  }
  return { cells, pauses, park };
}
