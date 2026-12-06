import { describe, it, expect } from 'vitest';
import { emptyGrid } from '../grid';
import type { Grid, Rotation, TileType, Cell, Rule } from '../types';
import { cellsForRule, cellsMatching, evaluateClues, evaluateRule, isSolved, matches } from '../ruleEvaluator';
import { computeVictoryRoute, findPath } from '../pathfinder';
import { pathMask, pondMask, riverMask } from '../autoTile';

function put(g: Grid, row: number, col: number, type: TileType, rotation: Rotation = 0): void {
  g.cells[row][col] = { type, rotation, locked: false };
}

const st = (r: Rule, g: Grid) => evaluateRule(g, r);

describe('matches / cellsMatching', () => {
  it('matches by type, tag, both', () => {
    const t = { type: 'bakery' as const, rotation: 0 as Rotation, locked: false };
    expect(matches(t, { type: 'bakery' })).toBe(true);
    expect(matches(t, { tag: 'noisy' })).toBe(true);
    expect(matches(t, { type: 'bakery', tag: 'house' })).toBe(false);
    expect(matches(null, { tag: 'noisy' })).toBe(false);
  });
  it('lists cells', () => {
    const g = emptyGrid(4);
    put(g, 1, 2, 'oak_tree');
    put(g, 3, 0, 'pine_tree');
    expect(cellsMatching(g, { tag: 'tree' })).toEqual([{ row: 1, col: 2 }, { row: 3, col: 0 }]);
  });
});

describe('adjacent_to', () => {
  const rule: Rule = { kind: 'adjacent_to', subject: { type: 'blue_cottage' }, target: { type: 'pond' } };
  it('pending with no subject', () => {
    expect(st(rule, emptyGrid(4))).toEqual({ passed: false, relevant: false });
  });
  it('passes and fails', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    expect(st(rule, g)).toEqual({ passed: false, relevant: true });
    put(g, 1, 2, 'pond');
    expect(st(rule, g)).toEqual({ passed: true, relevant: true });
  });
  it('requires every subject', () => {
    const g = emptyGrid(5);
    put(g, 1, 1, 'blue_cottage');
    put(g, 1, 2, 'pond');
    put(g, 4, 4, 'blue_cottage');
    expect(st(rule, g).passed).toBe(false);
  });
  it('diagonal option', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    put(g, 2, 2, 'pond');
    expect(st(rule, g).passed).toBe(false);
    expect(st({ ...rule, diagonal: true } as Rule, g).passed).toBe(true);
  });
  it('min and max', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    put(g, 1, 2, 'pond');
    const two: Rule = { ...rule, min: 2 } as Rule;
    expect(st(two, g).passed).toBe(false);
    put(g, 0, 1, 'pond');
    expect(st(two, g).passed).toBe(true);
    expect(st({ ...rule, max: 1 } as Rule, g).passed).toBe(false);
    expect(st({ ...rule, max: 2 } as Rule, g).passed).toBe(true);
  });
});

describe('not_adjacent_to', () => {
  const rule: Rule = { kind: 'not_adjacent_to', subject: { type: 'blue_cottage' }, target: { tag: 'noisy' } };
  it('pending, pass, fail, diagonal', () => {
    const g = emptyGrid(4);
    expect(st(rule, g).relevant).toBe(false);
    put(g, 1, 1, 'blue_cottage');
    expect(st(rule, g)).toEqual({ passed: true, relevant: true });
    put(g, 2, 2, 'bakery');
    expect(st(rule, g).passed).toBe(true);
    expect(st({ ...rule, diagonal: true } as Rule, g).passed).toBe(false);
    put(g, 1, 2, 'bakery');
    expect(st(rule, g).passed).toBe(false);
  });
});

describe('connected_by_path', () => {
  const rule: Rule = { kind: 'connected_by_path', subject: { type: 'blue_cottage' }, target: { type: 'bakery' } };
  it('pending without subject', () => {
    expect(st(rule, emptyGrid(4)).relevant).toBe(false);
  });
  it('direct adjacency passes', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'bakery');
    expect(st(rule, g).passed).toBe(true);
  });
  it('chain of paths passes, gap fails', () => {
    const g = emptyGrid(5);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'stone_path');
    put(g, 0, 2, 'stone_path');
    put(g, 0, 4, 'bakery');
    expect(st(rule, g).passed).toBe(false);
    put(g, 0, 3, 'stone_path');
    expect(st(rule, g).passed).toBe(true);
  });
  it('non-walkable blocks', () => {
    const g = emptyGrid(5);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'stone_path');
    put(g, 0, 2, 'oak_tree');
    put(g, 0, 3, 'stone_path');
    put(g, 0, 4, 'bakery');
    expect(st(rule, g).passed).toBe(false);
  });
  it('bridge counts as walkable', () => {
    const g = emptyGrid(4, [{ row: 0, col: 1 }]);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'wooden_bridge');
    put(g, 0, 2, 'bakery');
    expect(st(rule, g).passed).toBe(true);
  });
});

describe('row_or_col_count', () => {
  const base = { kind: 'row_or_col_count', target: { tag: 'tree' } } as const;
  it('pending without targets', () => {
    expect(st({ ...base, axis: 'row', max: 1 }, emptyGrid(4)).relevant).toBe(false);
  });
  it('row axis max', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'oak_tree');
    put(g, 0, 1, 'pine_tree');
    expect(st({ ...base, axis: 'row', max: 1 }, g).passed).toBe(false);
    expect(st({ ...base, axis: 'col', max: 1 }, g).passed).toBe(true);
    expect(st({ ...base, axis: 'both', max: 1 }, g).passed).toBe(false);
  });
  it('min applies to every line', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'oak_tree');
    expect(st({ ...base, axis: 'row', min: 1 }, g)).toEqual({ passed: false, relevant: true });
    for (let r = 1; r < 4; r++) put(g, r, 0, 'oak_tree');
    expect(st({ ...base, axis: 'row', min: 1 }, g).passed).toBe(true);
    expect(st({ ...base, axis: 'col', min: 1 }, g).passed).toBe(false);
  });
});

describe('facing', () => {
  const rule: Rule = { kind: 'facing', subject: { type: 'blue_cottage' }, target: { type: 'fountain' } };
  const fronts: [Rotation, Cell][] = [
    [0, { row: 1, col: 2 }],
    [1, { row: 2, col: 3 }],
    [2, { row: 3, col: 2 }],
    [3, { row: 2, col: 1 }],
  ];
  for (const [rot, front] of fronts) {
    it(`rotation ${rot}`, () => {
      const g = emptyGrid(5);
      put(g, 2, 2, 'blue_cottage', rot);
      expect(st(rule, g)).toEqual({ passed: false, relevant: true });
      put(g, front.row, front.col, 'fountain');
      expect(st(rule, g).passed).toBe(true);
    });
  }
  it('front off grid fails', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'blue_cottage', 0);
    expect(st(rule, g)).toEqual({ passed: false, relevant: true });
  });
  it('pending without subject', () => {
    expect(st(rule, emptyGrid(4)).relevant).toBe(false);
  });
});

describe('distance_within', () => {
  const rule: Rule = { kind: 'distance_within', subject: { type: 'blue_cottage' }, target: { type: 'fountain' }, maxDistance: 2 };
  it('pending needs both', () => {
    const g = emptyGrid(5);
    put(g, 0, 0, 'blue_cottage');
    expect(st(rule, g).relevant).toBe(false);
  });
  it('pass and fail', () => {
    const g = emptyGrid(5);
    put(g, 0, 0, 'blue_cottage');
    put(g, 2, 1, 'fountain');
    expect(st(rule, g)).toEqual({ passed: false, relevant: true });
    put(g, 1, 1, 'fountain');
    expect(st(rule, g).passed).toBe(true);
  });
});

describe('compound_and', () => {
  const a: Rule = { kind: 'adjacent_to', subject: { type: 'blue_cottage' }, target: { type: 'pond' } };
  const b: Rule = { kind: 'not_adjacent_to', subject: { type: 'red_cottage' }, target: { tag: 'noisy' } };
  const rule: Rule = { kind: 'compound_and', conditions: [a, b] };
  it('pending when no child relevant', () => {
    expect(st(rule, emptyGrid(4)).relevant).toBe(false);
  });
  it('relevant when any child relevant, fails if a child pending', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    put(g, 1, 2, 'pond');
    expect(st(rule, g)).toEqual({ passed: false, relevant: true });
  });
  it('passes when all pass', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    put(g, 1, 2, 'pond');
    put(g, 3, 3, 'red_cottage');
    expect(st(rule, g)).toEqual({ passed: true, relevant: true });
    put(g, 3, 2, 'bakery');
    expect(st(rule, g).passed).toBe(false);
  });
});

describe('clues, solved, highlight', () => {
  const mk = (rule: Rule) => ({ id: 'x', speaker: 's', icon: 'i', text: 't', rule });
  const adj: Rule = { kind: 'adjacent_to', subject: { type: 'blue_cottage' }, target: { type: 'pond' } };
  it('statuses', () => {
    const g = emptyGrid(4);
    const clues = [mk(adj)];
    expect(evaluateClues(g, clues)).toEqual(['pending']);
    put(g, 1, 1, 'blue_cottage');
    expect(evaluateClues(g, clues)).toEqual(['violated']);
    put(g, 1, 2, 'pond');
    expect(evaluateClues(g, clues)).toEqual(['satisfied']);
  });
  it('isSolved', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    put(g, 1, 2, 'pond');
    expect(isSolved(g, [mk(adj)], 0)).toBe(true);
    expect(isSolved(g, [mk(adj)], 1)).toBe(false);
    expect(isSolved(emptyGrid(4), [mk(adj)], 0)).toBe(false);
  });
  it('cellsForRule dedupes and recurses', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'blue_cottage');
    put(g, 1, 2, 'pond');
    const rule: Rule = { kind: 'compound_and', conditions: [adj, adj] };
    expect(cellsForRule(g, rule)).toEqual([{ row: 1, col: 1 }, { row: 1, col: 2 }]);
    const rc: Rule = { kind: 'row_or_col_count', target: { type: 'pond' }, axis: 'row', max: 1 };
    expect(cellsForRule(g, rc)).toEqual([{ row: 1, col: 2 }]);
  });
  it('does not mutate and is fast', () => {
    const g = emptyGrid(6);
    put(g, 1, 1, 'blue_cottage');
    const snap = JSON.stringify(g);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) evaluateRule(g, adj);
    expect((performance.now() - t0) / 100).toBeLessThan(1);
    expect(JSON.stringify(g)).toBe(snap);
  });
});

describe('findPath', () => {
  it('adjacent', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'bakery');
    expect(findPath(g, { row: 0, col: 0 }, { row: 0, col: 1 })).toEqual([{ row: 0, col: 0 }, { row: 0, col: 1 }]);
  });
  it('found through paths', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'stone_path');
    put(g, 0, 2, 'stone_path');
    put(g, 0, 3, 'bakery');
    const p = findPath(g, { row: 0, col: 0 }, { row: 0, col: 3 });
    expect(p).toEqual([0, 1, 2, 3].map((col) => ({ row: 0, col })));
  });
  it('blocked', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'oak_tree');
    put(g, 0, 2, 'bakery');
    expect(findPath(g, { row: 0, col: 0 }, { row: 0, col: 2 })).toBeNull();
  });
  it('does not route through other buildings', () => {
    const g = emptyGrid(4);
    put(g, 0, 0, 'blue_cottage');
    put(g, 0, 1, 'red_cottage');
    put(g, 0, 2, 'bakery');
    expect(findPath(g, { row: 0, col: 0 }, { row: 0, col: 2 })).toBeNull();
  });
});

describe('computeVictoryRoute', () => {
  it('null without retriever house', () => {
    expect(computeVictoryRoute(emptyGrid(4))).toBeNull();
  });
  it('visits nearest first, then park, pauses at houses', () => {
    const g = emptyGrid(6);
    put(g, 0, 0, 'retriever_house');
    put(g, 0, 1, 'stone_path');
    put(g, 0, 2, 'blue_cottage'); // 2 steps
    put(g, 1, 1, 'stone_path');
    put(g, 2, 1, 'stone_path');
    put(g, 3, 1, 'stone_path');
    put(g, 4, 1, 'red_cottage'); // farther
    put(g, 3, 2, 'dog_park');
    const r = computeVictoryRoute(g)!;
    expect(r.cells[0]).toEqual({ row: 0, col: 0 });
    expect(r.cells[r.pauses[0]]).toEqual({ row: 0, col: 2 });
    expect(r.cells[r.pauses[1]]).toEqual({ row: 4, col: 1 });
    expect(r.pauses).toHaveLength(2);
    expect(r.park).toEqual({ row: 3, col: 2 });
    expect(r.cells[r.cells.length - 1]).toEqual({ row: 3, col: 2 });
    // no duplicated joint cells
    for (let i = 1; i < r.cells.length; i++) expect(r.cells[i]).not.toEqual(r.cells[i - 1]);
  });
  it('skips unreachable houses, park null without park', () => {
    const g = emptyGrid(5);
    put(g, 0, 0, 'retriever_house');
    put(g, 0, 1, 'blue_cottage');
    put(g, 4, 4, 'red_cottage');
    const r = computeVictoryRoute(g)!;
    expect(r.pauses).toEqual([1]);
    expect(r.park).toBeNull();
  });
});

describe('bitmasks', () => {
  it('pathMask connects paths and doors', () => {
    const g = emptyGrid(4);
    put(g, 1, 1, 'stone_path');
    put(g, 0, 1, 'stone_path'); // N
    put(g, 1, 2, 'blue_cottage', 3); // E, faces W toward the path
    put(g, 2, 1, 'red_cottage', 0); // S, faces N toward the path
    put(g, 1, 0, 'bakery', 0); // W, faces away
    expect(pathMask(g, { row: 1, col: 1 })).toBe(1 | 2 | 4);
    expect(pathMask(g, { row: 2, col: 1 })).toBe(0);
  });
  it('pathMask counts bridges', () => {
    const g = emptyGrid(3, [{ row: 1, col: 1 }]);
    put(g, 1, 1, 'wooden_bridge');
    put(g, 1, 0, 'stone_path');
    put(g, 1, 2, 'stone_path');
    expect(pathMask(g, { row: 1, col: 1 })).toBe(2 | 8);
  });
  it('pondMask', () => {
    const g = emptyGrid(3);
    put(g, 1, 1, 'pond');
    put(g, 0, 1, 'pond');
    put(g, 1, 0, 'pond');
    expect(pondMask(g, { row: 1, col: 1 })).toBe(1 | 8);
    expect(pondMask(g, { row: 2, col: 2 })).toBe(0);
  });
  it('riverMask', () => {
    const g = emptyGrid(3, [{ row: 0, col: 1 }, { row: 1, col: 1 }, { row: 2, col: 1 }]);
    expect(riverMask(g, { row: 1, col: 1 })).toBe(1 | 4);
    expect(riverMask(g, { row: 1, col: 0 })).toBe(2);
    expect(riverMask(g, { row: 1, col: 2 })).toBe(8);
  });
});
