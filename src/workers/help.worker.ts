// Runs the Help solver pass off the main thread. See src/engine/helpCells.ts.
import { computeHelp, type HelpResult } from '../engine/helpCells';
import type { Clue, Grid, Level, TileType } from '../engine/types';

export interface HelpRequest {
  level: Level;
  grid: Grid;
  clues: Clue[];
  type: TileType;
  inventory: Partial<Record<TileType, number>>;
}

self.onmessage = (e: MessageEvent<HelpRequest>) => {
  const { level, grid, clues, type, inventory } = e.data;
  let result: HelpResult;
  try {
    result = computeHelp(level, grid, clues, type, inventory);
  } catch {
    result = { status: 'ok', ok: [], bad: [], unknown: [] };
  }
  (self as unknown as { postMessage(m: HelpResult): void }).postMessage(result);
};
