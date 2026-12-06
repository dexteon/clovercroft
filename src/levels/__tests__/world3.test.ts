import { describe, expect, it } from 'vitest';
import { WORLD3 } from '../world3';
import { applyPlacements, gridForLevel, cellKey } from '../../engine/grid';
import { evaluateRule, isSolved } from '../../engine/ruleEvaluator';
import { TILE_DEFS } from '../../engine/types';
import type { TileType } from '../../engine/types';

describe('world 3: Maple Heights', () => {
  it('has levels 9..12 at size 6', () => {
    expect(WORLD3.map((l) => l.id)).toEqual([9, 10, 11, 12]);
    for (const l of WORLD3) {
      expect(l.size).toBe(6);
      expect(l.world).toBe(3);
      expect(l.biome).toBe('maple_heights');
    }
  });

  for (const level of WORLD3) {
    describe(`level ${level.id} ${level.name}`, () => {
      it('solution counts equal inventory', () => {
        const counts: Partial<Record<TileType, number>> = {};
        for (const p of level.solution) counts[p.type] = (counts[p.type] ?? 0) + 1;
        expect(counts).toEqual(level.inventory);
      });

      it('has 5-6 clues, 9-14 tiles, retriever and dog park, no dashes', () => {
        expect(level.clues.length).toBeGreaterThanOrEqual(5);
        expect(level.clues.length).toBeLessThanOrEqual(6);
        expect(level.solution.length).toBeGreaterThanOrEqual(9);
        expect(level.solution.length).toBeLessThanOrEqual(14);
        const all = [...level.solution.map((p) => p.type), ...level.preplaced.map((p) => p.type)];
        expect(all).toContain('retriever_house');
        expect(all).toContain('dog_park');
        const text = level.name + level.clues.map((c) => c.text + c.speaker).join('');
        expect(text).not.toMatch(/[–—]/);
      });

      it('solution cells are unique, empty, on right terrain', () => {
        const seen = new Set(level.preplaced.map((p) => cellKey(p.cell)));
        const river = new Set(level.river.map(cellKey));
        for (const p of level.solution) {
          const k = cellKey(p.cell);
          expect(seen.has(k)).toBe(false);
          seen.add(k);
          expect(river.has(k)).toBe(TILE_DEFS[p.type].terrain === 'river');
          expect([0, 1, 2, 3]).toContain(p.rotation);
        }
      });

      it('solution solves the level; every clue relevant and passed', () => {
        const grid = applyPlacements(gridForLevel(level), level.solution);
        for (const clue of level.clues) {
          const r = evaluateRule(grid, clue.rule);
          expect(r.relevant, clue.id).toBe(true);
          expect(r.passed, clue.id).toBe(true);
        }
        expect(isSolved(grid, level.clues, 0)).toBe(true);
      });

      it('empty starting grid is not solved', () => {
        expect(isSolved(gridForLevel(level), level.clues, Object.values(level.inventory).reduce((a, b) => a + (b ?? 0), 0))).toBe(false);
        expect(isSolved(gridForLevel(level), level.clues, 0)).toBe(false);
      });
    });
  }
});
