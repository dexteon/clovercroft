/// <reference types="node" />
// Writes the levels that are not frozen yet (not in shipped.json) to JSON for the autopilot's
// Claude clue review (scripts/clue_review.py). Does nothing unless CLOVER_DUMP names an output file.
// The autopilot must not edit this file: scripts/gate.sh only allows world6+ files and their tests.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../index';
import type { Level } from '../../engine/types';

const SNAP = fileURLToPath(new URL('./shipped.json', import.meta.url));
const OUT = process.env.CLOVER_DUMP;

/** Solution drawn as text rows: row 0 is north, '~' river, '^' hill, '.' empty, '*' a locked
 *  preplaced tile, else type@facing (N, E, S, W). */
function board(l: Level): string[] {
  const codes = new Map<string, string>();
  for (const p of l.preplaced) codes.set(`${p.cell.row},${p.cell.col}`, `*${p.type}@${'NESW'[p.rotation]}`);
  for (const p of l.solution) codes.set(`${p.cell.row},${p.cell.col}`, `${p.type}@${'NESW'[p.rotation]}`);
  const river = new Set((l.river ?? []).map((c) => `${c.row},${c.col}`));
  const hills = new Set((l.hills ?? []).map((c) => `${c.row},${c.col}`));
  const rows: string[] = [];
  for (let r = 0; r < l.size; r++) {
    const row: string[] = [];
    for (let c = 0; c < l.size; c++) {
      const k = `${r},${c}`;
      row.push(codes.get(k) ?? (river.has(k) ? '~' : hills.has(k) ? '^' : '.'));
    }
    rows.push(row.join(' | '));
  }
  return rows;
}

describe.skipIf(!OUT)('dump unshipped levels', () => {
  it('writes them', () => {
    const shipped = JSON.parse(readFileSync(SNAP, 'utf8')) as Record<string, string>;
    const fresh = LEVELS.filter((l) => !(String(l.id) in shipped)).map((l) => ({
      id: l.id,
      name: l.name,
      world: l.world,
      worldName: l.worldName ?? null,
      size: l.size,
      sky: l.sky ?? 'day',
      inventory: l.inventory,
      clues: l.clues.map((c) => ({ text: c.text, rule: c.rule })),
      solutionBoard: board(l),
    }));
    writeFileSync(OUT as string, JSON.stringify({ levels: fresh }, null, 1), 'utf8');
    expect(Array.isArray(fresh)).toBe(true);
  });
});
