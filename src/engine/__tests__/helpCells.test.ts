import { describe, it, expect } from 'vitest';
import { computeHelp } from '../helpCells';
import { applyPlacements, cellKey, emptyGrid, gridForLevel } from '../grid';
import { LEVELS } from '../../levels';
import type { Clue, Level, TileType } from '../types';

const clue = (rule: Clue['rule']): Clue => ({ id: 'c', speaker: 'A', icon: 'x', text: 't', rule });

function tinyLevel(clues: Clue[], inventory: Level['inventory'], size: 4 = 4): Level {
  return { id: 99, name: 't', world: 1, biome: 'clover_meadow', size, river: [], preplaced: [], inventory, clues, solution: [] };
}

describe('computeHelp', () => {
  it('marks cells next to a pond red for a not_adjacent_to clue and the rest green', () => {
    const clues = [clue({ kind: 'not_adjacent_to', subject: { type: 'bakery' }, target: { type: 'pond' } })];
    const level = { ...tinyLevel(clues, { bakery: 1 }), preplaced: [{ cell: { row: 0, col: 0 }, type: 'pond' as const, rotation: 0 as const }] };
    const grid = gridForLevel(level);
    const r = computeHelp(level, grid, clues, 'bakery', { bakery: 1 });
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.bad.map(cellKey).sort()).toEqual(['0,1', '1,0']);
    expect(r.ok).toHaveLength(13);
    expect(r.unknown).toHaveLength(0);
  });

  it('reports stuck when the board cannot be completed', () => {
    const clues = [clue({ kind: 'not_adjacent_to', subject: { type: 'bakery' }, target: { type: 'pond' } })];
    const level = tinyLevel(clues, { pond: 1 });
    const grid = applyPlacements(emptyGrid(4), [
      { cell: { row: 1, col: 1 }, type: 'bakery', rotation: 0 },
    ]);
    const r = computeHelp(level, grid, clues, 'pond', { pond: 1 });
    // pond can still go far away, so the board is fine
    expect(r.status).toBe('ok');
    const level2 = { ...tinyLevel(clues, { pond: 1 }, 4) };
    const g2 = applyPlacements(emptyGrid(4), [
      { cell: { row: 0, col: 0 }, type: 'bakery', rotation: 0 },
      { cell: { row: 0, col: 1 }, type: 'pond', rotation: 0 },
    ]);
    expect(computeHelp(level2, g2, clues, 'pond', { pond: 1 }).status).toBe('stuck');
  });

  it('green means some rotation works', () => {
    const clues = [clue({ kind: 'faces_direction', subject: { type: 'bakery' }, dir: 1 })];
    const level = tinyLevel(clues, { bakery: 1 });
    const r = computeHelp(level, gridForLevel(level), clues, 'bakery', { bakery: 1 });
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.ok).toHaveLength(16);
    expect(r.bad).toHaveLength(0);
  });
});

describe('computeHelp on level boards (measurement)', () => {
  for (const world of [4, 5]) {
    it(`first level of world ${world}`, { timeout: 60000 }, () => {
      const level = LEVELS.find((l) => l.world === world)!;
      expect(level).toBeDefined();
      const empty = gridForLevel(level);

      const first = level.solution[0];
      const t0 = Date.now();
      const r = computeHelp(level, empty, level.clues, first.type, level.inventory);
      const ms = Date.now() - t0;
      if (r.status !== 'ok') throw new Error('empty board should not be stuck');
      console.log(`MEASURE world ${world} "${level.name}" EMPTY ${first.type}: ok=${r.ok.length} bad=${r.bad.length} unknown=${r.unknown.length} ms=${ms}`);
      const okKeys = new Set(r.ok.map(cellKey));
      for (const p of level.solution.filter((p) => p.type === first.type)) expect(okKeys.has(cellKey(p.cell))).toBe(true);

      const removed = level.solution.slice(-2);
      const inv: Partial<Record<TileType, number>> = {};
      for (const p of removed) inv[p.type] = (inv[p.type] ?? 0) + 1;
      const board = applyPlacements(empty, level.solution.slice(0, -2));
      const t1 = Date.now();
      const n = computeHelp(level, board, level.clues, removed[0].type, inv);
      const ms2 = Date.now() - t1;
      if (n.status !== 'ok') throw new Error('minus-2 board should not be stuck');
      console.log(`MEASURE world ${world} "${level.name}" MINUS-2 ${removed[0].type}: ok=${n.ok.length} bad=${n.bad.length} unknown=${n.unknown.length} ms=${ms2}`);
      const nk = new Set(n.ok.map(cellKey));
      for (const p of removed.filter((p) => p.type === removed[0].type)) expect(nk.has(cellKey(p.cell))).toBe(true);
    });
  }
});
