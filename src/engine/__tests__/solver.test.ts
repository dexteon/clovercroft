// Solver and sun-rule tests on small hand-made boards.
import { describe, expect, it } from 'vitest';
import { countSolutions } from '../solver';
import { evaluateRule, cellsForRule } from '../ruleEvaluator';
import { applyPlacements, emptyGrid } from '../grid';
import type { Clue, Level, Placement, Rule, TileType } from '../types';

function lvl(size: 4 | 5 | 6, inventory: Partial<Record<TileType, number>>, rules: Rule[], extra: Partial<Level> = {}): Level {
  const clues: Clue[] = rules.map((rule, i) => ({ id: `t${i}`, speaker: 'Test', icon: 'x', text: 'test', rule }));
  return { id: 99, name: 'Test', world: 1, biome: 'clover_meadow', size, river: [], preplaced: [], inventory, clues, solution: [], ...extra };
}

describe('countSolutions', () => {
  it('counts interchangeable copies once', () => {
    // 4x4, two identical cottages, no rules: C(16, 2) = 120 layouts.
    const res = countSolutions(lvl(4, { blue_cottage: 2 }, []), 1000);
    expect(res.count).toBe(120);
    expect(res.capped).toBe(false);
  });

  it('finds exactly one layout for a tight puzzle', () => {
    // Fountain locked in the corner; cottage must face it from the south and its door must face north.
    const level = lvl(4, { blue_cottage: 1 }, [
      { kind: 'facing', subject: { type: 'blue_cottage' }, target: { type: 'fountain' } },
      { kind: 'faces_direction', subject: { type: 'blue_cottage' }, dir: 0 },
    ], { preplaced: [{ cell: { row: 0, col: 0 }, type: 'fountain', rotation: 0 }] });
    const res = countSolutions(level);
    expect(res.count).toBe(1);
    expect(res.examples[0][0]).toEqual({ cell: { row: 1, col: 0 }, type: 'blue_cottage', rotation: 0 });
  });

  it('branches rotation only for rotation-rule subjects', () => {
    // Facing the fountain from any side: 2 cells x 1 correct rotation each.
    const level = lvl(4, { red_cottage: 1 }, [{ kind: 'facing', subject: { type: 'red_cottage' }, target: { type: 'fountain' } }], {
      preplaced: [{ cell: { row: 0, col: 0 }, type: 'fountain', rotation: 0 }],
    });
    expect(countSolutions(level).count).toBe(2);
  });

  it('prunes with clear_view and respects the river', () => {
    // 4x4 with a river column; cottage must see the sunrise (east) with no tree in the way.
    const river = [0, 1, 2, 3].map((row) => ({ row, col: 2 }));
    const level = lvl(4, { blue_cottage: 1, wooden_bridge: 1 }, [
      { kind: 'clear_view', subject: { type: 'blue_cottage' }, dir: 1, blockers: { tag: 'tree' } },
      { kind: 'adjacent_to', subject: { type: 'blue_cottage' }, target: { type: 'wooden_bridge' } },
    ], { river, preplaced: [{ cell: { row: 1, col: 3 }, type: 'oak_tree', rotation: 0 }] });
    const res = countSolutions(level, 100);
    // Bridge in col 2 (4 rows), cottage beside it in col 1 or 3: 8, minus the tree cell (1,3) and (1,1) whose view it blocks.
    for (const sol of res.examples) {
      const b = sol.find((p) => p.type === 'wooden_bridge')!;
      expect(b.cell.col).toBe(2);
    }
    expect(res.count).toBe(6);
  });

  it('stops at the time limit', () => {
    const res = countSolutions(lvl(6, { stone_path: 8 }, []), 1e9, 30);
    expect(res.timedOut).toBe(true);
  });
});

describe('sun rules', () => {
  const g = (ps: Placement[]) => applyPlacements(emptyGrid(5), ps);

  it('faces_direction checks the door way', () => {
    const rule: Rule = { kind: 'faces_direction', subject: { tag: 'house' }, dir: 3 };
    expect(evaluateRule(g([]), rule)).toEqual({ passed: false, relevant: false });
    expect(evaluateRule(g([{ cell: { row: 1, col: 1 }, type: 'blue_cottage', rotation: 3 }]), rule)).toEqual({ passed: true, relevant: true });
    expect(
      evaluateRule(g([
        { cell: { row: 1, col: 1 }, type: 'blue_cottage', rotation: 3 },
        { cell: { row: 3, col: 3 }, type: 'red_cottage', rotation: 1 },
      ]), rule).passed,
    ).toBe(false);
  });

  it('clear_view looks along the whole line', () => {
    const rule: Rule = { kind: 'clear_view', subject: { type: 'blue_cottage' }, dir: 3, blockers: { tag: 'tree' } };
    const house: Placement = { cell: { row: 2, col: 3 }, type: 'blue_cottage', rotation: 0 };
    expect(evaluateRule(g([house]), rule).passed).toBe(true);
    expect(evaluateRule(g([house, { cell: { row: 2, col: 0 }, type: 'pine_tree', rotation: 0 }]), rule).passed).toBe(false);
    // A tree east of the house does not block a west view.
    expect(evaluateRule(g([house, { cell: { row: 2, col: 4 }, type: 'pine_tree', rotation: 0 }]), rule).passed).toBe(true);
    // Highlight: the house plus the 3 cells to its west.
    expect(cellsForRule(g([house]), rule)).toHaveLength(4);
  });
});

describe('hills and roads', () => {
  it('only hill-friendly tiles stand on hills, and paths route around them', () => {
    // 4x4: road locked at (0,0); hill wall in col 1 rows 0-2; cottage must reach the road.
    const hills = [0, 1, 2].map((row) => ({ row, col: 1 }));
    const level = lvl(4, { blue_cottage: 1, stone_path: 2 }, [
      { kind: 'connected_by_path', subject: { tag: 'house' }, target: { type: 'road' } },
    ], { hills, preplaced: [{ cell: { row: 0, col: 0 }, type: 'road', rotation: 0 }] });
    const res = countSolutions(level, 1000);
    for (const sol of res.examples) for (const p of sol) expect(p.cell.col === 1 && p.cell.row < 3).toBe(false);
    expect(res.count).toBeGreaterThan(0);
    // Pine trees may stand on a hill.
    expect(countSolutions(lvl(4, { pine_tree: 1 }, [], { hills }), 100).count).toBe(16);
    expect(countSolutions(lvl(4, { blue_cottage: 1 }, [], { hills }), 100).count).toBe(13);
  });
});
