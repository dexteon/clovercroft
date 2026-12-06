import { describe, expect, it } from 'vitest';
import { WORLD4 } from '../world4';
import { applyPlacements, gridForLevel, cellKey } from '../../engine/grid';
import { evaluateRule, isSolved } from '../../engine/ruleEvaluator';
import { computeVictoryRoute } from '../../engine/pathfinder';
import { countSolutions } from '../../engine/solver';
import { TILE_DEFS } from '../../engine/types';
import type { Rule, TileType } from '../../engine/types';

/** Allowed inventory size per level (World 4 is meant to be harder than World 3). */
const INVENTORY_RANGE: Record<number, [number, number]> = {
  13: [9, 11], 14: [9, 11], 15: [11, 13], 16: [11, 13], 17: [11, 13], 18: [13, 15],
};

function sunDirs(rule: Rule): number[] {
  if (rule.kind === 'compound_and') return rule.conditions.flatMap(sunDirs);
  if (rule.kind === 'faces_direction' || rule.kind === 'clear_view') return [rule.dir];
  return [];
}

describe('world 4: Frost Hollow', () => {
  it('has levels 13..18, sizes 6 then 7', () => {
    expect(WORLD4.map((l) => l.id)).toEqual([13, 14, 15, 16, 17, 18]);
    for (const l of WORLD4) {
      expect(l.size).toBe(l.id === 18 ? 7 : 6);
      expect(l.world).toBe(4);
      expect(l.biome).toBe('frost_hollow');
    }
  });

  for (const level of WORLD4) {
    describe(`level ${level.id} ${level.name}`, () => {
      it('solution counts equal inventory', () => {
        const counts: Partial<Record<TileType, number>> = {};
        for (const p of level.solution) counts[p.type] = (counts[p.type] ?? 0) + 1;
        expect(counts).toEqual(level.inventory);
      });

      it('has 5-6 clues, a matching sun clue, retriever and dog park, no dashes', () => {
        expect(level.clues.length).toBeGreaterThanOrEqual(5);
        expect(level.clues.length).toBeLessThanOrEqual(6);
        const [lo, hi] = INVENTORY_RANGE[level.id];
        expect(level.solution.length).toBeGreaterThanOrEqual(lo);
        expect(level.solution.length).toBeLessThanOrEqual(hi);
        const locked = level.id === 16 ? level.preplaced.filter((p) => p.type !== 'road') : level.preplaced;
        expect(locked.length).toBeLessThanOrEqual(level.size === 7 ? 5 : 3);
        expect(level.preplaced.length).toBeLessThanOrEqual(level.size === 7 ? 5 : level.id === 16 ? 5 : 3);
        const hills = level.hills ?? [];
        expect(hills.length).toBeGreaterThanOrEqual(3);
        expect(hills.length).toBeLessThanOrEqual(8);
        const all = [...level.solution.map((p) => p.type), ...level.preplaced.map((p) => p.type)];
        expect(all).toContain('retriever_house');
        expect(all).toContain('dog_park');
        const text = level.name + level.clues.map((c) => c.text + c.speaker).join('');
        expect(text).not.toMatch(/[\u2013\u2014]/);
        for (const c of level.clues) expect(c.text.length, c.id).toBeLessThanOrEqual(95);
        const want = level.sky === 'sunrise' ? 1 : 3;
        expect(['sunrise', 'sunset']).toContain(level.sky);
        const dirs = level.clues.flatMap((c) => sunDirs(c.rule));
        expect(dirs.length).toBeGreaterThan(0);
        for (const d of dirs) expect(d).toBe(want);
      });

      it('solution cells are unique, empty, on right terrain', () => {
        const seen = new Set(level.preplaced.map((p) => cellKey(p.cell)));
        const river = new Set(level.river.map(cellKey));
        const hills = new Set((level.hills ?? []).map(cellKey));
        for (const p of level.preplaced) {
          const k = cellKey(p.cell);
          expect(river.has(k), `preplaced ${k}`).toBe(false);
          if (hills.has(k)) expect(TILE_DEFS[p.type].hillOk, `preplaced ${k}`).toBe(true);
        }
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

      it('victory route exists for the solved grid', () => {
        const grid = applyPlacements(gridForLevel(level), level.solution);
        const route = computeVictoryRoute(grid);
        expect(route).not.toBeNull();
      });

      it('empty starting grid is not solved', () => {
        expect(isSolved(gridForLevel(level), level.clues, Object.values(level.inventory).reduce((a, b) => a + (b ?? 0), 0))).toBe(false);
        expect(isSolved(gridForLevel(level), level.clues, 0)).toBe(false);
      });

      it('has 1 to 3 solutions within the time limit', () => {
        const t = Date.now();
        const res = countSolutions(level, 4, 20000);
        console.log(`level ${level.id} ${level.name}: ${res.count} solutions in ${Date.now() - t} ms`);
        expect(res.timedOut).toBe(false);
        expect(res.count).toBeGreaterThanOrEqual(1);
        expect(res.count).toBeLessThanOrEqual(3);
      }, 30000);
    });
  }
});
