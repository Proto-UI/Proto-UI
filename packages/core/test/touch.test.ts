import { describe, expect, it } from 'vitest';
import { touchPull, touchStrength, touchWhite } from '../src/touch';

// Pulls by 100 px in the recording of Apple's buttons, in pt: way of the finger on one axis, side
// at rest, longest side, side while held, and how far the middle moved.
const PULLS = [
  [99, 73.7, 73.7, 89.6, 1.92],
  [-99, 50.3, 73.7, 61.2, -1.52],
  [69, 73.7, 73.7, 89.6, 1.08],
  [-69, 50.3, 73.7, 61.2, -0.93],
  [99, 82, 82, 98, 2.05],
  [-99, 50.3, 82, 60.1, -1.54],
] as const;

describe('the answer to a finger', () => {
  it('is close to the recorded pulls and none before the finger moves', () => {
    for (const [way, side, longest, held, measured] of PULLS)
      expect(Math.abs(touchPull(way, side, held, longest) - measured)).toBeLessThan(0.1);
    expect(touchPull(0, 80, 96, 80)).toBe(0);
    expect(touchPull(20, 0, 0, 0)).toBe(0);
  });

  it('is weaker on a wide shape and fades away from the finger', () => {
    expect([60, 82, 154, 300].map((side) => touchStrength(side).toFixed(3))).toEqual([
      '1.000',
      '1.000',
      '0.300',
      '0.300',
    ]);
    expect(touchWhite(0, 1, 1)).toBeCloseTo(0.45, 2);
    expect(touchWhite(1, 1, 1)).toBeCloseTo(0.34, 2);
  });
});
