import { describe, expect, it } from 'vitest';
import { skyLook } from '../SunSky';

function elevationDeg([x, y, z]: [number, number, number]): number {
  return (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;
}

describe('skyLook', () => {
  it('puts the sunrise light east and the sunset light west', () => {
    expect(skyLook('sunrise').light[0]).toBeGreaterThan(0);
    expect(skyLook('sunset').light[0]).toBeLessThan(0);
    expect(skyLook('day').discSide).toBe(0);
  });
  it('keeps every sun at least 25 degrees up', () => {
    for (const s of ['sunrise', 'day', 'sunset'] as const) {
      expect(elevationDeg(skyLook(s).light)).toBeGreaterThanOrEqual(25);
    }
  });
});
