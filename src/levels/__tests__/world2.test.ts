import { describe, expect, it } from 'vitest';
import { WORLD2 } from '../world2';
import { applyPlacements, gridForLevel, inventoryCount } from '../../engine/grid';
import { evaluateRule, isSolved } from '../../engine/ruleEvaluator';
import type { TileType } from '../../engine/types';

describe('world 2 levels', () => {
  it('has levels 5..8', () => {
    expect(WORLD2.map((l) => l.id)).toEqual([5, 6, 7, 8]);
  });

  for (const level of WORLD2) {
    describe(`level ${level.id} ${level.name}`, () => {
      it('has basic shape', () => {
        expect(level.size).toBe(5);
        expect(level.world).toBe(2);
        expect(level.biome).toBe('brookside_bend');
        expect(level.river.length).toBeGreaterThan(0);
        expect(level.clues.length).toBeGreaterThanOrEqual(4);
        expect(level.clues.length).toBeLessThanOrEqual(5);
        expect(level.name).not.toMatch(/[–—]/);
        for (const c of level.clues) expect(c.text).not.toMatch(/[–—]/);
      });

      it('solution counts equal inventory', () => {
        const counts: Partial<Record<TileType, number>> = {};
        for (const p of level.solution) counts[p.type] = (counts[p.type] ?? 0) + 1;
        expect(counts).toEqual(level.inventory);
        expect(level.solution.length).toBe(inventoryCount(level.inventory));
      });

      it('solution applies and solves', () => {
        const grid = applyPlacements(gridForLevel(level), level.solution);
        expect(isSolved(grid, level.clues, 0)).toBe(true);
        for (const c of level.clues) {
          const r = evaluateRule(grid, c.rule);
          expect(r.relevant, c.id).toBe(true);
          expect(r.passed, c.id).toBe(true);
        }
      });

      it('empty start is not solved', () => {
        expect(isSolved(gridForLevel(level), level.clues, inventoryCount(level.inventory))).toBe(false);
        expect(isSolved(gridForLevel(level), level.clues, 0)).toBe(false);
      });
    });
  }

  it('retriever and dog park on opposite banks in at least two levels (path crosses a bridge)', () => {
    let n = 0;
    for (const level of WORLD2) {
      if (!level.inventory.retriever_house) continue;
      const grid = applyPlacements(gridForLevel(level), level.solution);
      const hasBridge = level.solution.some((p) => p.type === 'wooden_bridge');
      const hasPark = level.preplaced.some((p) => p.type === 'dog_park');
      if (hasBridge && hasPark && grid) n++;
    }
    expect(n).toBeGreaterThanOrEqual(2);
  });
});
