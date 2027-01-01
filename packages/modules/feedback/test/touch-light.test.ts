import { expect, it } from 'vitest';
import { touchLook } from '@proto.ui/core';
import { createTouchLight } from '../src/web/touch-light';

it('makes a black label as pale as Apple does, by the length of the shape and the way of the finger', () => {
  // Longest side in pt, level of the held label from 0 to 255, and with the finger 100 pt away.
  for (const [longest, held, far] of [
    [82, 97, 50],
    [240, 36, 19],
  ] as const) {
    const light = createTouchLight();
    light.look = touchLook(false, false);
    const level = () => {
      const { solid, white } = light.label;
      return 255 * (white * solid + 1 - solid);
    };
    expect(level()).toBe(0);
    light.press(1, longest);
    light.advance(1);
    expect(Math.abs(level() - held)).toBeLessThan(9);
    light.reach(100);
    light.advance(2);
    expect(Math.abs(level() - far)).toBeLessThan(9);
    light.release();
    light.advance(2);
    expect(level()).toBe(0);
  }
});
