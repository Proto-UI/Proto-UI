import { describe, expect, it } from 'vitest';
import { TOUCH, touchLook, touchPull, touchSpot, touchStrength, touchWhite } from '../src/touch';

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
      expect(Math.abs(touchPull(way, side, held, longest, 0) - measured)).toBeLessThan(0.1);
    expect(touchPull(0, 80, 96, 80, 0)).toBe(0);
    expect(touchPull(20, 0, 0, 0, 0)).toBe(0);
  });

  it('pulls harder from where the finger crosses the edge of the held shape', () => {
    const slope = (way: number, from: number) =>
      touchPull(way + 1, 80, 96, 80, from) - touchPull(way, 80, 96, 80, from);
    const [weak, strong] = [80 * TOUCH.pullInside, 80 * TOUCH.pullOutside];
    // Pressed 30 to the right of the middle, 18 before the edge.
    expect(slope(16, 30)).toBeCloseTo(weak, 6);
    expect(slope(18, 30)).toBeCloseTo(strong, 6);
    expect(-slope(-78, 30)).toBeCloseTo(-weak, 6);
    expect(-slope(-80, 30)).toBeCloseTo(-strong, 6);
  });

  it('is weaker on a wide shape and fades away from the finger', () => {
    expect([50, 100, 300].map(touchSpot)).toEqual([75, 150, 160]);
    expect([60, 82, 154, 300].map((side) => touchStrength(side).toFixed(3))).toEqual([
      '1.000',
      '1.000',
      '0.300',
      '0.300',
    ]);
    // Grey 128 through glass at rest, at the light and 1.8 radii away, in both looks.
    for (const [look, rest, near, off] of [
      [touchLook(false, true), 202, 230, 220],
      [touchLook(true, false), 87, 160, 117],
    ] as const)
      for (const [r, seen] of [
        [0, near],
        [1.8, off],
      ] as const)
        expect(Math.abs(rest + (255 - rest) * touchWhite(look, r, 1, 1) - seen)).toBeLessThan(2);
    expect(touchLook(false, false)).toBe(TOUCH.looks.coloured);
  });
});
