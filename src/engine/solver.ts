// Backtracking solver that counts the distinct valid layouts of a level.
// Used by tests to keep puzzles tight (few solutions) and by level authors as a design aid.
//
// Search order and pruning:
// - Tiles of one type are interchangeable, so copies go into strictly increasing cells.
// - Rotation is branched only for tiles that are the subject of a 'facing' or 'faces_direction'
//   rule; every other rotation is irrelevant to the rules and is fixed at 0.
// - Monotone rules (they can only get worse as tiles are added) are checked after every
//   placement: not_adjacent_to, max side of adjacent_to and row_or_col_count, faces_direction,
//   clear_view.
// - Every other rule is checked exactly as soon as all tile types it depends on are placed.
import { DIRS, TILE_DEFS } from './types';
import type { Cell, Grid, Level, Placement, Rotation, Rule, Selector, TileType } from './types';
import { canStandOn, gridForLevel, neighbors } from './grid';
import { evaluateRule, isSolved, matches } from './ruleEvaluator';

export interface SolveResult {
  /** Number of solutions found, at most `cap`. */
  count: number;
  /** true when the search stopped at `cap` (there may be more). */
  capped: boolean;
  /** true when the search ran out of time (count is then a lower bound). */
  timedOut: boolean;
  /** The first few solutions found, for debugging level design. */
  examples: Placement[][];
}

const ALL_TYPES = Object.keys(TILE_DEFS) as TileType[];

function typesMatching(sel: Selector): TileType[] {
  return ALL_TYPES.filter((t) => matches({ type: t, rotation: 0, locked: false }, sel));
}

/** Tile types whose placement can change this rule's result. */
function ruleDeps(rule: Rule): Set<TileType> {
  const out = new Set<TileType>();
  const addSel = (s: Selector) => typesMatching(s).forEach((t) => out.add(t));
  const walk = (r: Rule) => {
    switch (r.kind) {
      case 'compound_and':
        r.conditions.forEach(walk);
        break;
      case 'row_or_col_count':
        addSel(r.target);
        break;
      case 'faces_direction':
        addSel(r.subject);
        break;
      case 'clear_view':
        addSel(r.subject);
        addSel(r.blockers);
        break;
      case 'connected_by_path':
        addSel(r.subject);
        addSel(r.target);
        ALL_TYPES.filter((t) => TILE_DEFS[t].walkable).forEach((t) => out.add(t));
        break;
      default:
        addSel(r.subject);
        addSel(r.target);
    }
  };
  walk(rule);
  return out;
}

/** Selectors whose tiles care about rotation. */
function rotationSubjects(rule: Rule, out: Selector[] = []): Selector[] {
  if (rule.kind === 'compound_and') rule.conditions.forEach((c) => rotationSubjects(c, out));
  else if (rule.kind === 'facing' || rule.kind === 'faces_direction') out.push(rule.subject);
  return out;
}

/** True when the rule is already broken in a way that adding more tiles can never repair. */
function monotoneViolated(grid: Grid, rule: Rule): boolean {
  switch (rule.kind) {
    case 'not_adjacent_to':
    case 'faces_direction':
    case 'clear_view': {
      const r = evaluateRule(grid, rule);
      return r.relevant && !r.passed;
    }
    case 'adjacent_to': {
      if (rule.max === undefined) return false;
      const diag = rule.diagonal ?? false;
      for (let row = 0; row < grid.size; row++) {
        for (let col = 0; col < grid.size; col++) {
          if (!matches(grid.cells[row][col], rule.subject)) continue;
          let n = 0;
          for (const nb of neighbors(grid, { row, col }, diag)) if (matches(grid.cells[nb.row][nb.col], rule.target)) n++;
          if (n > rule.max) return true;
        }
      }
      return false;
    }
    case 'row_or_col_count': {
      if (rule.max === undefined) return false;
      const rows = new Array<number>(grid.size).fill(0);
      const cols = new Array<number>(grid.size).fill(0);
      for (let row = 0; row < grid.size; row++) {
        for (let col = 0; col < grid.size; col++) {
          if (matches(grid.cells[row][col], rule.target)) {
            rows[row]++;
            cols[col]++;
          }
        }
      }
      if (rule.axis !== 'col' && rows.some((n) => n > rule.max!)) return true;
      if (rule.axis !== 'row' && cols.some((n) => n > rule.max!)) return true;
      return false;
    }
    case 'compound_and':
      return rule.conditions.some((c) => monotoneViolated(grid, c));
    default:
      return false;
  }
}

/**
 * Fewest empty cells that must become paths so `from` connects to a `target` tile, treating
 * existing walkable tiles as free and empty cells (of a terrain with paths left) as cost 1.
 * Infinity when impossible. Mirrors reachesTarget in ruleEvaluator.ts.
 */
function minPathCost(grid: Grid, from: Cell, target: Selector, grassOk: boolean, riverOk: boolean): number {
  const n = grid.size;
  const dist = new Array<number>(n * n).fill(Infinity);
  const deque: number[] = [];
  const push = (row: number, col: number, d: number, front: boolean) => {
    const k = row * n + col;
    if (d >= dist[k]) return;
    dist[k] = d;
    if (front) deque.unshift(k);
    else deque.push(k);
  };
  const stepCost = (row: number, col: number): number => {
    const t = grid.cells[row][col];
    if (t) return TILE_DEFS[t.type].walkable ? 0 : Infinity;
    const terrain = grid.terrain[row][col];
    if (terrain === 'hill') return Infinity;
    return (terrain === 'river' ? riverOk : grassOk) ? 1 : Infinity;
  };
  const expand = (row: number, col: number, d: number): number => {
    let best = Infinity;
    for (const nb of neighbors(grid, { row, col })) {
      if (matches(grid.cells[nb.row][nb.col], target)) best = Math.min(best, d);
      const c = stepCost(nb.row, nb.col);
      if (c !== Infinity) push(nb.row, nb.col, d + c, c === 0);
    }
    return best;
  };
  let best = expand(from.row, from.col, 0);
  while (deque.length) {
    const k = deque.shift()!;
    const row = Math.floor(k / n);
    const col = k % n;
    const d = dist[k];
    if (d >= best) continue;
    best = Math.min(best, expand(row, col, d));
  }
  return best;
}

export function countSolutions(level: Level, cap = 20, timeLimitMs = 20000): SolveResult {
  const start = Date.now();
  const grid = gridForLevel(level);
  const rules = level.clues.map((c) => c.rule);
  const deps = rules.map(ruleDeps);
  const rotSel = rules.flatMap((r) => rotationSubjects(r));

  // Inventory groups. Greedy order: non-walkable tiles first, each time picking the type that
  // completes the most rules (so they can be checked early); walkable tiles last.
  const pool = (Object.entries(level.inventory) as [TileType, number][])
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([type, qty]) => ({
      type,
      qty,
      refs: deps.filter((d) => d.has(type)).length,
      rotations: (TILE_DEFS[type].rotatable && rotSel.some((s) => matches({ type, rotation: 0, locked: false }, s))
        ? [0, 1, 2, 3]
        : [0]) as Rotation[],
    }));
  const invTypes = new Set(pool.map((g) => g.type));
  const groups: typeof pool = [];
  const chosen = new Set<TileType>();
  // Path endpoints (subjects and targets of connected_by_path) gate the walkable tiles: once all
  // of them are placed, paths go next, and tiles no path rule cares about fill in afterwards
  // (adding a non-walkable tile can never break or make a path connection).
  const pathEnds = new Set<TileType>();
  const collectEnds = (r: Rule) => {
    if (r.kind === 'compound_and') r.conditions.forEach(collectEnds);
    else if (r.kind === 'connected_by_path') [...typesMatching(r.subject), ...typesMatching(r.target)].forEach((t) => pathEnds.add(t));
  };
  rules.forEach(collectEnds);
  while (pool.length) {
    const solid = pool.filter((g) => !TILE_DEFS[g.type].walkable);
    const walk = pool.filter((g) => TILE_DEFS[g.type].walkable);
    const endsDone = solid.every((g) => !pathEnds.has(g.type));
    const options = walk.length && (endsDone || !solid.length) ? walk : solid;
    const completes = (t: TileType) =>
      deps.filter((d) => d.has(t) && [...d].every((x) => x === t || chosen.has(x) || !invTypes.has(x))).length;
    options.sort((a, b) => completes(b.type) - completes(a.type) || b.refs - a.refs || a.qty - b.qty);
    const pick = options[0];
    groups.push(pick);
    chosen.add(pick.type);
    pool.splice(pool.indexOf(pick), 1);
  }
  const groupOf = new Map(groups.map((g, i) => [g.type, i]));
  const remaining = new Map(groups.map((g) => [g.type, g.qty]));

  // Path rules get an optimistic feasibility check once their endpoints are all placed:
  // empty cells count as future paths, and the cheapest route must fit the paths still in hand.
  const pathRules = rules
    .filter((r): r is Extract<Rule, { kind: 'connected_by_path' }> => r.kind === 'connected_by_path')
    .map((rule) => {
      const ends = [...typesMatching(rule.subject), ...typesMatching(rule.target)].filter((t) => invTypes.has(t));
      return { rule, readyAt: ends.length ? Math.max(...ends.map((t) => groupOf.get(t)!)) + 1 : 0 };
    });
  const walkLeft = (terrain: 'grass' | 'river') => {
    let n = 0;
    for (const [t, q] of remaining) if (TILE_DEFS[t].walkable && TILE_DEFS[t].terrain === terrain) n += q;
    return n;
  };
  // Facing rules: a subject's front cell must be on the board and either hold a target tile already
  // or be empty with a matching target tile (of that terrain) still in hand.
  const facingRules: Extract<Rule, { kind: 'facing' }>[] = [];
  const collectFacing = (r: Rule) => {
    if (r.kind === 'compound_and') r.conditions.forEach(collectFacing);
    else if (r.kind === 'facing') facingRules.push(r);
  };
  rules.forEach(collectFacing);
  function facingPossible(): boolean {
    for (const rule of facingRules) {
      for (let row = 0; row < grid.size; row++) {
        for (let col = 0; col < grid.size; col++) {
          const t = grid.cells[row][col];
          if (!t || !matches(t, rule.subject)) continue;
          const d = DIRS[t.rotation];
          const fr = row + d.row;
          const fc = col + d.col;
          if (fr < 0 || fc < 0 || fr >= grid.size || fc >= grid.size) return false;
          const f = grid.cells[fr][fc];
          if (f) {
            if (!matches(f, rule.target)) return false;
            continue;
          }
          let ok = false;
          for (const [type, q] of remaining) {
            if (q > 0 && canStandOn(type, grid.terrain[fr][fc]) && matches({ type, rotation: 0, locked: false }, rule.target)) ok = true;
          }
          if (!ok) return false;
        }
      }
    }
    return true;
  }

  function pathFeasible(nextGroup: number): boolean {
    const grassLeft = walkLeft('grass');
    const riverLeft = walkLeft('river');
    const budget = grassLeft + riverLeft;
    for (const { rule, readyAt } of pathRules) {
      if (readyAt > nextGroup) continue;
      for (let row = 0; row < grid.size; row++) {
        for (let col = 0; col < grid.size; col++) {
          if (!matches(grid.cells[row][col], rule.subject)) continue;
          if (minPathCost(grid, { row, col }, rule.target, grassLeft > 0, riverLeft > 0) > budget) return false;
        }
      }
    }
    return true;
  }

  // Rules that become fully decided once groups[0..i] are placed. Index -1 = decided from the start.
  const decidedAfter: number[][] = groups.map(() => []);
  const decidedAtStart: number[] = [];
  rules.forEach((_, ri) => {
    let last = -1;
    groups.forEach((g, gi) => {
      if (deps[ri].has(g.type)) last = gi;
    });
    if (last === -1) decidedAtStart.push(ri);
    else decidedAfter[last].push(ri);
  });
  const monotone = rules.filter((r) => r.kind !== 'connected_by_path' && r.kind !== 'distance_within' && r.kind !== 'facing');

  // Candidate cells per terrain, row-major.
  const cellsFor = (type: TileType): Cell[] => {
    const out: Cell[] = [];
    for (let row = 0; row < grid.size; row++) {
      for (let col = 0; col < grid.size; col++) {
        if (!grid.cells[row][col] && canStandOn(type, grid.terrain[row][col])) out.push({ row, col });
      }
    }
    return out;
  };
  const candidates = groups.map((g) => cellsFor(g.type));

  let count = 0;
  let timedOut = false;
  let nodes = 0;
  const examples: Placement[][] = [];
  const placed: Placement[] = [];

  const stop = () => timedOut || count >= cap;

  const decidedOk = (list: number[]) => list.every((ri) => evaluateRule(grid, rules[ri]).passed);

  function placeGroup(gi: number): void {
    if (stop()) return;
    if (gi === groups.length) {
      if (isSolved(grid, level.clues, 0)) {
        count++;
        if (examples.length < 5) examples.push(placed.map((p) => ({ ...p, cell: { ...p.cell } })));
      }
      return;
    }
    placeCopy(gi, groups[gi].qty, 0);
  }

  function placeCopy(gi: number, left: number, from: number): void {
    if (stop()) return;
    if (left === 0) {
      if (decidedOk(decidedAfter[gi]) && pathFeasible(gi + 1)) placeGroup(gi + 1);
      return;
    }
    const g = groups[gi];
    const cells = candidates[gi];
    for (let i = from; i <= cells.length - left; i++) {
      const cell = cells[i];
      if (grid.cells[cell.row][cell.col]) continue;
      for (const rotation of g.rotations) {
        if (++nodes % 2048 === 0 && Date.now() - start > timeLimitMs) {
          timedOut = true;
          return;
        }
        grid.cells[cell.row][cell.col] = { type: g.type, rotation, locked: false };
        remaining.set(g.type, remaining.get(g.type)! - 1);
        if (!monotone.some((r) => monotoneViolated(grid, r)) && facingPossible() && (!TILE_DEFS[g.type].walkable || pathFeasible(gi))) {
          placed.push({ cell, type: g.type, rotation });
          placeCopy(gi, left - 1, i + 1);
          placed.pop();
        }
        remaining.set(g.type, remaining.get(g.type)! + 1);
        grid.cells[cell.row][cell.col] = null;
        if (stop()) return;
      }
    }
  }

  if (decidedOk(decidedAtStart) && pathFeasible(0) && !monotone.some((r) => monotoneViolated(grid, r))) placeGroup(0);

  return { count: Math.min(count, cap), capped: count >= cap, timedOut, examples };
}
