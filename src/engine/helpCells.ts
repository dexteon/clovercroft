// Help overlay, solver backed: for the selected tile type, which empty cells still allow a full
// solution (green), which allow none (red), and which could not be decided in time (unknown).
// Pure and synchronous; src/workers/help.worker.ts runs it off the main thread.
import { allTiles, placementError } from './grid';
import { countSolutions } from './solver';
import { TILE_DEFS } from './types';
import type { Cell, Clue, Grid, Level, Placement, Rotation, Rule, TileType } from './types';

export type HelpResult =
  | { status: 'ok'; ok: Cell[]; bad: Cell[]; unknown: Cell[] }
  /** The tiles already on the board cannot be completed into a solution. */
  | { status: 'stuck' };

export interface HelpOptions {
  /** Time limit for one solver call. */
  perCheckMs?: number;
  /** Time limit for the whole pass; cells left over are unknown. */
  totalMs?: number;
}

export const HELP_PER_CHECK_MS = 300;
export const HELP_TOTAL_MS = 5000;

const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];

function hasRotationRule(rule: Rule): boolean {
  if (rule.kind === 'compound_and') return rule.conditions.some(hasRotationRule);
  return rule.kind === 'facing' || rule.kind === 'faces_direction';
}

/** The level as the solver should see it: every tile now on the board is a locked anchor. */
function withBoard(level: Level, grid: Grid, extra: Placement[], inventory: Partial<Record<TileType, number>>): Level {
  const onBoard: Placement[] = allTiles(grid).map(({ cell, tile }) => ({ cell, type: tile.type, rotation: tile.rotation }));
  return { ...level, preplaced: [...onBoard, ...extra], inventory, solution: [] };
}

export function computeHelp(
  level: Level,
  grid: Grid,
  clues: Clue[],
  type: TileType,
  inventory: Partial<Record<TileType, number>>,
  opts: HelpOptions = {},
): HelpResult {
  const perCheckMs = opts.perCheckMs ?? HELP_PER_CHECK_MS;
  const totalMs = opts.totalMs ?? HELP_TOTAL_MS;
  const start = Date.now();

  const board = countSolutions(withBoard(level, grid, [], inventory), 1, perCheckMs);
  if (board.count === 0 && !board.timedOut) return { status: 'stuck' };

  const left: Partial<Record<TileType, number>> = { ...inventory, [type]: Math.max(0, (inventory[type] ?? 0) - 1) };
  const rotatable = TILE_DEFS[type].rotatable && clues.some((c) => hasRotationRule(c.rule));
  const rotations = rotatable ? ROTATIONS : ROTATIONS.slice(0, 1);

  const ok: Cell[] = [];
  const bad: Cell[] = [];
  const unknown: Cell[] = [];
  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size; col++) {
      const cell = { row, col };
      if (placementError(grid, cell, type) !== null) continue;
      if (Date.now() - start > totalMs) {
        unknown.push(cell);
        continue;
      }
      let green = false;
      let undecided = false;
      for (const rotation of rotations) {
        const r = countSolutions(withBoard(level, grid, [{ cell, type, rotation }], left), 1, perCheckMs);
        if (r.count >= 1) {
          green = true;
          break;
        }
        if (r.timedOut) undecided = true;
      }
      (green ? ok : undecided ? unknown : bad).push(cell);
    }
  }
  return { status: 'ok', ok, bad, unknown };
}
