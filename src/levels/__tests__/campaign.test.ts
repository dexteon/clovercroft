/// <reference types="node" />
// Campaign-wide invariants plus the frozen record of merged levels.
// The autopilot must not edit this file or shipped.json: scripts/gate.sh rejects any branch that does.
// Saved progress stores level ids, so merged levels are frozen: same id, same content, forever.
// The autopilot wrapper refreshes shipped.json after each merge with CLOVER_SNAPSHOT=write.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../index';
import { BIOMES, TILE_DEFS } from '../../engine/types';
import type { Level, Rule, TileType } from '../../engine/types';
import { applyPlacements, cellKey, gridForLevel } from '../../engine/grid';
import { evaluateRule, isSolved } from '../../engine/ruleEvaluator';
import { computeVictoryRoute } from '../../engine/pathfinder';

const SNAP = fileURLToPath(new URL('./shipped.json', import.meta.url));
/** The save API keeps at most 200 completed ids per player (MAX_COMPLETED in server.py). */
const MAX_LEVELS = 200;
/** Levels a single autopilot run may add before they are merged and frozen. */
const MAX_UNSHIPPED = 3;
/** Levels from here on are autopilot levels and get the strict design checks. */
const NEW_FROM = 25;

const hashLevel = (l: Level) => createHash('sha256').update(JSON.stringify(l)).digest('hex').slice(0, 20);
const leaves = (r: Rule): Rule[] => (r.kind === 'compound_and' ? r.conditions.flatMap(leaves) : [r]);
const shipped: Record<string, string> = existsSync(SNAP) ? JSON.parse(readFileSync(SNAP, 'utf8')) : {};

describe('campaign', () => {
  if (process.env.CLOVER_SNAPSHOT === 'write') {
    it('writes shipped.json', () => {
      const out: Record<string, string> = {};
      for (const l of LEVELS) out[l.id] = hashLevel(l);
      writeFileSync(SNAP, JSON.stringify(out, null, 1) + '\n');
    });
    return;
  }

  it('ids run 1..N with no gaps, names are unique, N stays under the save cap', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(LEVELS.map((_, i) => i + 1));
    expect(new Set(LEVELS.map((l) => l.name.toLowerCase())).size).toBe(LEVELS.length);
    expect(LEVELS.length).toBeLessThanOrEqual(MAX_LEVELS);
  });

  it('every merged level is still present and unchanged', () => {
    expect(Object.keys(shipped).length).toBeGreaterThanOrEqual(24);
    for (const [id, hash] of Object.entries(shipped)) {
      const l = LEVELS.find((x) => x.id === Number(id));
      expect(l, `level ${id} was removed`).toBeDefined();
      expect(hashLevel(l!), `level ${id} ${l!.name} was changed after it shipped`).toBe(hash);
    }
  });

  it(`adds at most ${MAX_UNSHIPPED} levels per run`, () => {
    expect(LEVELS.length - Object.keys(shipped).length).toBeLessThanOrEqual(MAX_UNSHIPPED);
  });

  it('worlds are numbered 1..W in order, each a contiguous block of at most 8 levels', () => {
    let world = 1;
    let run = 0;
    for (const l of LEVELS) {
      if (l.world !== world) {
        expect(l.world, `level ${l.id}`).toBe(world + 1);
        world = l.world;
        run = 0;
      }
      run++;
      expect(run, `world ${world} is too long`).toBeLessThanOrEqual(8);
      expect(BIOMES[l.biome], `level ${l.id} biome`).toBeDefined();
    }
  });

  it('no two levels share the same clue set', () => {
    const sigs = LEVELS.map((l) => JSON.stringify(l.clues.map((c) => c.rule)));
    expect(new Set(sigs).size).toBe(LEVELS.length);
  });

  for (const level of LEVELS.filter((l) => l.id >= NEW_FROM)) {
    describe(`level ${level.id} ${level.name}`, () => {
      it('shape: size, tiles, counts, text', () => {
        expect([5, 6, 7]).toContain(level.size);
        const counts: Partial<Record<TileType, number>> = {};
        for (const p of level.solution) counts[p.type] = (counts[p.type] ?? 0) + 1;
        expect(counts).toEqual(level.inventory);
        const all = [...level.solution, ...level.preplaced].map((p) => p.type);
        for (const t of all) expect(TILE_DEFS[t], t).toBeDefined();
        expect(all).toContain('retriever_house');
        expect(all).toContain('dog_park');
        expect(level.clues.length).toBeGreaterThanOrEqual(4);
        expect(level.clues.length).toBeLessThanOrEqual(7);
        expect(new Set(level.clues.map((c) => c.id)).size).toBe(level.clues.length);
        const text = [level.name, level.worldName ?? '', ...level.clues.flatMap((c) => [c.text, c.speaker])].join(' ');
        expect(text).not.toMatch(new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']'));
        for (const c of level.clues) {
          expect(c.text.length, c.id).toBeLessThanOrEqual(90);
          expect(c.text.length, c.id).toBeGreaterThan(10);
        }
      });

      it('sun clue matches the sky', () => {
        expect(['sunrise', 'sunset']).toContain(level.sky);
        const dir = level.sky === 'sunrise' ? 1 : 3;
        const sun = level.clues
          .flatMap((c) => leaves(c.rule))
          .filter((r) => (r.kind === 'faces_direction' || r.kind === 'clear_view') && r.dir === dir);
        expect(sun.length).toBeGreaterThan(0);
      });

      it('solution cells are in bounds, unique, empty and on the right terrain', () => {
        const seen = new Set(level.preplaced.map((p) => cellKey(p.cell)));
        const river = new Set(level.river.map(cellKey));
        const hills = new Set((level.hills ?? []).map(cellKey));
        for (const p of level.solution) {
          const k = cellKey(p.cell);
          expect(p.cell.row >= 0 && p.cell.row < level.size && p.cell.col >= 0 && p.cell.col < level.size, k).toBe(true);
          expect(seen.has(k), k).toBe(false);
          seen.add(k);
          expect(river.has(k), k).toBe(TILE_DEFS[p.type].terrain === 'river');
          if (hills.has(k)) expect(TILE_DEFS[p.type].hillOk, k).toBe(true);
          expect([0, 1, 2, 3]).toContain(p.rotation);
        }
      });

      it('stored solution solves it, every clue relevant and passed; empty board is not solved', () => {
        const grid = applyPlacements(gridForLevel(level), level.solution);
        for (const clue of level.clues) {
          const r = evaluateRule(grid, clue.rule);
          expect(r.relevant, clue.id).toBe(true);
          expect(r.passed, clue.id).toBe(true);
        }
        expect(isSolved(grid, level.clues, 0)).toBe(true);
        expect(isSolved(gridForLevel(level), level.clues, 0)).toBe(false);
        const route = computeVictoryRoute(grid);
        expect(route).not.toBeNull();
        expect(route!.cells.length).toBeGreaterThan(1);
      });
    });
  }
});
