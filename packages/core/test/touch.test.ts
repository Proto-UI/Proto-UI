import { describe, expect, it } from 'vitest';
import {
  TOUCH,
  touchBack,
  touchGive,
  touchLook,
  touchPull,
  touchSpot,
  touchStrength,
  touchWhite,
} from '../src/touch';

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
      expect(
        Math.abs(touchPull(way, side, held, touchGive(longest, 50), 0) - measured)
      ).toBeLessThan(0.1);
    expect(touchPull(0, 80, 96, 1, 0)).toBe(0);
    expect(touchPull(20, 0, 0, 0, 0)).toBe(0);
  });

  it('gives way by its shape', () => {
    // Shape at rest and the measured share.
    for (const [width, height, share] of [
      [74, 50, 0.99],
      [82, 50, 1.04],
      [56, 56, 0.93],
      [240, 50, 0.335],
      [44, 160, 0.37],
    ] as const)
      expect(Math.abs(touchGive(width, height) - share)).toBeLessThan(0.05);
    expect([touchBack(82).damping, touchBack(160).damping]).toEqual([0.36, 0.6]);
  });

  it('pulls harder from where the finger crosses the edge of the held shape', () => {
    const slope = (way: number, from: number) =>
      touchPull(way + 1, 80, 96, 1, from) - touchPull(way, 80, 96, 1, from);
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
  });

  it('reaches the measured colours under the finger, each channel by its own share', () => {
    // Look, colour at rest and at the finger over grey, from the recordings.
    for (const [dark, rest, lit] of [
      [false, 202, 230],
      [true, 87, 160],
    ] as const) {
      const { color, opacity } = touchWhite(touchLook(dark, false, [rest, rest, rest]), 0, 1, 1);
      expect(Math.abs(rest + opacity * (color[0] - rest) - lit)).toBeLessThan(1);
    }
    // A blue button over white: at rest, held with the light gone, and at the finger.
    const blue = touchLook(false, true, [0, 135, 252]);
    [0, 152, 254].forEach((level, i) => expect(Math.abs(blue.base[i]! - level)).toBeLessThan(1.5));
    const { color, opacity } = touchWhite(blue, 0, 1, 1);
    [93, 188, 254].forEach((level, i) => {
      const seen = blue.base[i]! + opacity * (color[i]! - blue.base[i]!);
      expect(Math.abs(seen - level)).toBeLessThan(4);
    });
    // A weak spot leaves the even white of the shape as it is.
    expect(touchWhite(touchLook(false, false), 9, 0.3, 1).opacity).toBeCloseTo(0.265, 3);
  });
});
