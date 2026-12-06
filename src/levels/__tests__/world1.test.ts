import { describe, expect, it } from 'vitest';
import { WORLD1 } from '../world1';
import { applyPlacements, gridForLevel, sameCell } from '../../engine/grid';
import { evaluateRule, isSolved } from '../../engine/ruleEvaluator';

describe('world 1', () => {
  it('has levels 1..4 on a 4x4 meadow', () => {
    expect(WORLD1.map((l) => l.id)).toEqual([1, 2, 3, 4]);
    for (const l of WORLD1) {
      expect(l.size).toBe(4);
      expect(l.world).toBe(1);
      expect(l.biome).toBe('clover_meadow');
    }
  });

  for (const level of WORLD1) {
    describe(`level ${level.id} ${level.name}`, () => {
      it('solution matches inventory exactly', () => {
        const counts: Record<string, number> = {};
        for (const s of level.solution) counts[s.type] = (counts[s.type] ?? 0) + 1;
        const inv: Record<string, number> = {};
        for (const [k, v] of Object.entries(level.inventory)) if (v) inv[k] = v;
        expect(counts).toEqual(inv);
      });

      it('solution avoids locked cells and duplicates', () => {
        for (const s of level.solution) {
          expect(level.preplaced.some((q) => sameCell(q.cell, s.cell))).toBe(false);
          expect([0, 1, 2, 3]).toContain(s.rotation);
        }
        const keys = level.solution.map((s) => `${s.cell.row},${s.cell.col}`);
        expect(new Set(keys).size).toBe(keys.length);
      });

      it('solution solves it, every clue relevant and passed', () => {
        const grid = applyPlacements(gridForLevel(level), level.solution);
        for (const c of level.clues) {
          const r = evaluateRule(grid, c.rule);
          expect(r.relevant, c.id).toBe(true);
          expect(r.passed, c.id).toBe(true);
        }
        expect(isSolved(grid, level.clues, 0)).toBe(true);
      });

      it('empty start is not solved', () => {
        expect(isSolved(gridForLevel(level), level.clues, level.solution.length)).toBe(false);
        expect(isSolved(gridForLevel(level), level.clues, 0)).toBe(false);
      });

      it('clue text has no dashes', () => {
        for (const c of level.clues) expect(c.text).not.toMatch(/[–—]/);
      });
    });
  }
});
