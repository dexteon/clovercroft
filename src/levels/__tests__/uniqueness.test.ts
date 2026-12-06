// Puzzle tightness. Levels 13+ must have at most 3 solutions, found within the time limit.
// Levels 1-12 shipped before the solver existed: their counts are reported, not enforced
// (the Hint button already copes with several valid layouts).
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../index';
import { countSolutions } from '../../engine/solver';

const STRICT_FROM = 13;

describe('puzzle uniqueness', () => {
  for (const level of LEVELS) {
    const strict = level.id >= STRICT_FROM;
    it(`level ${level.id} ${level.name}${strict ? ' has <= 3 solutions' : ' (report only)'}`, () => {
      const res = countSolutions(level, strict ? 4 : 50, strict ? 20000 : 3000);
      console.log(`level ${level.id} ${level.name}: ${res.count}${res.capped ? '+' : ''} solutions${res.timedOut ? ' (timed out)' : ''}`);
      if (!strict) return;
      expect(res.timedOut).toBe(false);
      expect(res.count).toBeGreaterThanOrEqual(1);
      expect(res.count).toBeLessThanOrEqual(3);
    }, 30000);
  }
});
