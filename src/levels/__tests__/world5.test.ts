import { describe, expect, it } from 'vitest';
import { WORLD5 } from '../world5';
import { applyPlacements, gridForLevel, cellKey } from '../../engine/grid';
import { evaluateRule, isSolved } from '../../engine/ruleEvaluator';
import { computeVictoryRoute } from '../../engine/pathfinder';
import { countSolutions } from '../../engine/solver';
import { TILE_DEFS } from '../../engine/types';
import type { Rule, TileType } from '../../engine/types';

/** Every leaf rule of a (possibly compound) rule. */
function leaves(rule: Rule): Rule[] {
  return rule.kind === 'compound_and' ? rule.conditions.flatMap(leaves) : [rule];
}

/** Inventory size bounds per level (preplaced tiles are capped at 4 on 6x6 and 6 on 7x7). */
const INVENTORY_RANGE: Record<number, [number, number]> = {
  19: [11, 13], 20: [11, 13], 21: [11, 13], 22: [13, 15], 23: [13, 15], 24: [15, 17],
};

describe('world 5: Saltwind Cove', () => {
  it('has levels 19..24, sizes 6,6,6,7,7,7', () => {
    expect(WORLD5.map((l) => l.id)).toEqual([19, 20, 21, 22, 23, 24]);
    expect(WORLD5.map((l) => l.size)).toEqual([6, 6, 6, 7, 7, 7]);
    for (const l of WORLD5) {
      expect(l.world).toBe(5);
      expect(l.biome).toBe('saltwind_cove');
      expect(['sunrise', 'sunset']).toContain(l.sky);
    }
    expect(WORLD5[5].sky).toBe('sunset');
  });

  for (const level of WORLD5) {
    describe(`level ${level.id} ${level.name}`, () => {
      it('solution counts equal inventory', () => {
        const counts: Partial<Record<TileType, number>> = {};
        for (const p of level.solution) counts[p.type] = (counts[p.type] ?? 0) + 1;
        expect(counts).toEqual(level.inventory);
      });

      it('has 5-6 clues, a sun clue matching the sky, retriever and dog park, no dashes', () => {
        expect(level.clues.length).toBeGreaterThanOrEqual(5);
        expect(level.clues.length).toBeLessThanOrEqual(6);
        const [lo, hi] = INVENTORY_RANGE[level.id];
        expect(level.solution.length).toBeGreaterThanOrEqual(lo);
        expect(level.solution.length).toBeLessThanOrEqual(hi);
        expect(level.preplaced.length).toBeLessThanOrEqual(level.size === 6 ? 4 : 6);
        const all = [...level.solution.map((p) => p.type), ...level.preplaced.map((p) => p.type)];
        expect(all).toContain('retriever_house');
        expect(all).toContain('dog_park');
        const sunDir = level.sky === 'sunrise' ? 1 : 3;
        const sun = level.clues.flatMap((c) => leaves(c.rule)).filter(
          (r) => (r.kind === 'faces_direction' || r.kind === 'clear_view') && r.dir === sunDir,
        );
        expect(sun.length).toBeGreaterThan(0);
        const text = level.name + level.clues.map((c) => c.text + c.speaker).join('');
        expect(text).not.toMatch(/[\u2013\u2014]/);
        for (const c of level.clues) expect(c.text.length, c.id).toBeLessThanOrEqual(90);
      });

      it('solution cells are unique, empty, on right terrain', () => {
        const seen = new Set(level.preplaced.map((p) => cellKey(p.cell)));
        const river = new Set(level.river.map(cellKey));
        const hills = new Set((level.hills ?? []).map(cellKey));
        for (const p of level.solution) {
          const k = cellKey(p.cell);
          expect(seen.has(k)).toBe(false);
          seen.add(k);
          expect(river.has(k)).toBe(TILE_DEFS[p.type].terrain === 'river');
          if (hills.has(k)) expect(TILE_DEFS[p.type].hillOk).toBe(true);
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

      it('victory route exists', () => {
        const grid = applyPlacements(gridForLevel(level), level.solution);
        const route = computeVictoryRoute(grid);
        expect(route).not.toBeNull();
        expect(route!.cells.length).toBeGreaterThan(1);
      });

      it('has 1 to 3 solutions and the solver does not time out', () => {
        const res = countSolutions(level, 4, 20000);
        expect(res.timedOut).toBe(false);
        expect(res.count).toBeGreaterThanOrEqual(1);
        expect(res.count).toBeLessThanOrEqual(3);
      }, 30000);
    });
  }
});
