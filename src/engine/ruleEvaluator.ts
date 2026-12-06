// Rule evaluation. Pure and deterministic; never mutates the grid.
import { TILE_DEFS } from './types';
import type { Cell, Clue, Grid, PlacedTile, Rotation, Rule, RuleResult, RuleStatus, Selector } from './types';
import { allTiles, cellKey, neighbors, tileAt } from './grid';

/** True when the tile matches the selector (type and/or tag; both must hold when both are set). */
export function matches(tile: PlacedTile | null, sel: Selector): boolean {
  if (!tile) return false;
  if (sel.type !== undefined && tile.type !== sel.type) return false;
  if (sel.tag !== undefined && !TILE_DEFS[tile.type].tags.includes(sel.tag)) return false;
  return true;
}

/** Every cell holding a tile that matches the selector. */
export function cellsMatching(grid: Grid, sel: Selector): Cell[] {
  const out: Cell[] = [];
  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size; col++) {
      if (matches(grid.cells[row][col], sel)) out.push({ row, col });
    }
  }
  return out;
}

function countNeighbors(grid: Grid, cell: Cell, sel: Selector, diagonal: boolean): number {
  let n = 0;
  for (const nb of neighbors(grid, cell, diagonal)) {
    if (matches(tileAt(grid, nb), sel)) n++;
  }
  return n;
}

function reachesTarget(grid: Grid, subject: Cell, target: Selector): boolean {
  const seen = new Set<string>([cellKey(subject)]);
  const queue: Cell[] = [];
  for (const nb of neighbors(grid, subject)) {
    const t = tileAt(grid, nb);
    if (matches(t, target)) return true;
    if (t && TILE_DEFS[t.type].walkable) {
      seen.add(cellKey(nb));
      queue.push(nb);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const nb of neighbors(grid, cur)) {
      const key = cellKey(nb);
      if (seen.has(key)) continue;
      const t = tileAt(grid, nb);
      if (matches(t, target)) return true;
      if (t && TILE_DEFS[t.type].walkable) {
        seen.add(key);
        queue.push(nb);
      }
    }
  }
  return false;
}

export function evaluateRule(grid: Grid, rule: Rule): RuleResult {
  switch (rule.kind) {
    case 'adjacent_to': {
      const subjects = cellsMatching(grid, rule.subject);
      if (subjects.length === 0) return { passed: false, relevant: false };
      const min = rule.min ?? 1;
      const max = rule.max ?? Infinity;
      const passed = subjects.every((c) => {
        const n = countNeighbors(grid, c, rule.target, rule.diagonal ?? false);
        return n >= min && n <= max;
      });
      return { passed, relevant: true };
    }
    case 'not_adjacent_to': {
      const subjects = cellsMatching(grid, rule.subject);
      if (subjects.length === 0) return { passed: false, relevant: false };
      const passed = subjects.every((c) => countNeighbors(grid, c, rule.target, rule.diagonal ?? false) === 0);
      return { passed, relevant: true };
    }
    case 'connected_by_path': {
      const subjects = cellsMatching(grid, rule.subject);
      if (subjects.length === 0) return { passed: false, relevant: false };
      return { passed: subjects.every((c) => reachesTarget(grid, c, rule.target)), relevant: true };
    }
    case 'row_or_col_count': {
      const targets = cellsMatching(grid, rule.target);
      if (targets.length === 0) return { passed: false, relevant: false };
      const min = rule.min ?? 0;
      const max = rule.max ?? Infinity;
      const rows = new Array<number>(grid.size).fill(0);
      const cols = new Array<number>(grid.size).fill(0);
      for (const c of targets) {
        rows[c.row]++;
        cols[c.col]++;
      }
      const ok = (n: number) => n >= min && n <= max;
      const rowsOk = rule.axis === 'col' || rows.every(ok);
      const colsOk = rule.axis === 'row' || cols.every(ok);
      return { passed: rowsOk && colsOk, relevant: true };
    }
    case 'facing': {
      const subjects = allTiles(grid).filter((t) => matches(t.tile, rule.subject));
      if (subjects.length === 0) return { passed: false, relevant: false };
      const passed = subjects.every(({ cell, tile }) => {
        const d = DIRS_LOCAL[tile.rotation];
        return matches(tileAt(grid, { row: cell.row + d[0], col: cell.col + d[1] }), rule.target);
      });
      return { passed, relevant: true };
    }
    case 'distance_within': {
      const subjects = cellsMatching(grid, rule.subject);
      const targets = cellsMatching(grid, rule.target);
      if (subjects.length === 0 || targets.length === 0) return { passed: false, relevant: false };
      const passed = subjects.every((s) =>
        targets.some((t) => Math.abs(s.row - t.row) + Math.abs(s.col - t.col) <= rule.maxDistance),
      );
      return { passed, relevant: true };
    }
    case 'compound_and': {
      const results = rule.conditions.map((r) => evaluateRule(grid, r));
      return { passed: results.every((r) => r.passed), relevant: results.some((r) => r.relevant) };
    }
    case 'faces_direction': {
      const subjects = allTiles(grid).filter((t) => matches(t.tile, rule.subject));
      if (subjects.length === 0) return { passed: false, relevant: false };
      return { passed: subjects.every(({ tile }) => tile.rotation === rule.dir), relevant: true };
    }
    case 'clear_view': {
      const subjects = cellsMatching(grid, rule.subject);
      if (subjects.length === 0) return { passed: false, relevant: false };
      const passed = subjects.every((c) => lineOfSight(grid, c, rule.dir).every((l) => !matches(tileAt(grid, l), rule.blockers)));
      return { passed, relevant: true };
    }
  }
}

/** Cells in a straight line from `from` (exclusive) toward DIRS[dir], up to the board edge. */
export function lineOfSight(grid: Grid, from: Cell, dir: Rotation): Cell[] {
  const d = DIRS_LOCAL[dir];
  const out: Cell[] = [];
  let row = from.row + d[0];
  let col = from.col + d[1];
  while (row >= 0 && col >= 0 && row < grid.size && col < grid.size) {
    out.push({ row, col });
    row += d[0];
    col += d[1];
  }
  return out;
}

// N, E, S, W as [row, col]; matches DIRS in types.ts.
const DIRS_LOCAL: readonly (readonly [number, number])[] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

function statusFor(r: RuleResult): RuleStatus {
  if (!r.relevant) return 'pending';
  return r.passed ? 'satisfied' : 'violated';
}

/** Status per clue, same order as `clues`. */
export function evaluateClues(grid: Grid, clues: Clue[]): RuleStatus[] {
  return clues.map((c) => statusFor(evaluateRule(grid, c.rule)));
}

/** Solved = no tiles left to place AND every clue passed. */
export function isSolved(grid: Grid, clues: Clue[], tilesLeft: number): boolean {
  if (tilesLeft !== 0) return false;
  return clues.every((c) => evaluateRule(grid, c.rule).passed);
}

/** Cells to highlight when a clue card is hovered: all subject and target matches (recursing into compound_and). */
export function cellsForRule(grid: Grid, rule: Rule): Cell[] {
  const out: Cell[] = [];
  const seen = new Set<string>();
  const add = (cells: Cell[]) => {
    for (const c of cells) {
      const k = cellKey(c);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(c);
      }
    }
  };
  const walk = (r: Rule) => {
    if (r.kind === 'compound_and') {
      r.conditions.forEach(walk);
      return;
    }
    if (r.kind === 'faces_direction') {
      add(cellsMatching(grid, r.subject));
      return;
    }
    if (r.kind === 'clear_view') {
      const subjects = cellsMatching(grid, r.subject);
      add(subjects);
      for (const c of subjects) add(lineOfSight(grid, c, r.dir));
      return;
    }
    if (r.kind !== 'row_or_col_count') add(cellsMatching(grid, r.subject));
    add(cellsMatching(grid, r.target));
  };
  walk(rule);
  return out;
}
