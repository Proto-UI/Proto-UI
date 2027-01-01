import { describe, expect, it } from 'vitest';
import { clamp, quantize } from '../src/progress/range';
import {
  constrainSlot,
  isStepKey,
  keyValue,
  sameValues,
  sortedValues,
} from '../src/slider/values-numeric';

type Policy = {
  min: number;
  max: number;
  step: number;
  largeStep?: number;
  minStepsBetweenValues?: number;
};
const policy: Policy = { min: 0, max: 100, step: 1 };
const limits = (p: Policy) => ({
  min: p.min,
  max: p.max,
  step: p.step,
  gap: p.step * (p.minStepsBetweenValues ?? 0),
});
const constrain = (values: readonly number[], index: number, next: number, p: Policy) => {
  const answer = constrainSlot(values, index, next, limits(p));
  return answer.problem === ''
    ? { ok: true, values: answer.values }
    : { ok: false, reason: answer.problem };
};
const press = (
  values: readonly number[],
  index: number,
  key: string,
  p: Policy,
  direction = 'ltr',
  shift = false
) => {
  const amount = shift || !isStepKey(key) ? (p.largeStep ?? 10) : p.step;
  const next = keyValue(values, index, key, amount, direction === 'rtl', limits(p));
  return key === 'Home' || key === 'End' ? next : clamp(next, p.min, p.max);
};

it('sorts a copy and compares lists in the order they have', () => {
  const given = Object.freeze([80, 20, 20, -3]);
  expect(sortedValues(given)).toEqual([-3, 20, 20, 80]);
  expect(given).toEqual([80, 20, 20, -3]);
  expect(sortedValues([])).toEqual([]);
  expect(sameValues([20, 80], [80, 20])).toBe(false);
  expect(sameValues([20], [20, 80])).toBe(false);
  expect(sameValues([20, 80], [20, 80])).toBe(true);
});

describe('Slider operational Number policy and requests', () => {
  it('allows fractional minimum steps', () => {
    expect(
      constrain([10, 20], 0, 19, {
        ...policy,
        step: 2,
        minStepsBetweenValues: 0.5,
      })
    ).toEqual({ ok: true, values: [19, 20] });
  });

  it('clamps Root first, then neighbors, without quantization or pushing', () => {
    const input = Object.freeze([10, 20, 30]);
    expect(constrain(input, 1, 29.5, { ...policy, step: 3 })).toEqual({
      ok: true,
      values: [10, 29.5, 30],
    });
    expect(constrain(input, 1, 1000, policy)).toEqual({
      ok: true,
      values: [10, 30, 30],
    });
    expect(constrain(input, 1, -1000, policy)).toEqual({
      ok: true,
      values: [10, 10, 30],
    });
    expect(input).toEqual([10, 20, 30]);
  });

  it('preserves upstream ordering when owner neighbors are outside Root bounds', () => {
    expect(constrain([-20, -10], 0, 50, policy)).toEqual({
      ok: true,
      values: [-10, -10],
    });
    expect(constrain([110, 120], 1, 50, policy)).toEqual({
      ok: true,
      values: [110, 110],
    });
  });

  it('rejects a gap violation instead of sliding to the gap edge or pushing', () => {
    const input = [10, 20, 30];
    expect(
      constrain(input, 0, 19, {
        ...policy,
        minStepsBetweenValues: 2,
      })
    ).toEqual({ ok: false, reason: 'minimum-distance' });
    expect(input).toEqual([10, 20, 30]);
  });

  it('validates the whole final vector, including untouched invalid owner gaps', () => {
    expect(
      constrain([10, 10, 50], 2, 51, {
        ...policy,
        minStepsBetweenValues: 1,
      })
    ).toEqual({ ok: false, reason: 'minimum-distance' });
    expect(
      constrain([10, 10, 50], 0, 9, {
        ...policy,
        minStepsBetweenValues: 1,
      })
    ).toEqual({ ok: true, values: [9, 10, 50] });
  });

  it('uses Number distance without an epsilon or implicit decimal oracle', () => {
    expect(
      constrain([0.1, 0.3], 1, 0.3, {
        min: 0,
        max: 1,
        step: 0.2,
        minStepsBetweenValues: 1,
      })
    ).toEqual({ ok: false, reason: 'minimum-distance' });
  });

  it.each([-1, 0.5, 3, NaN, Infinity])('rejects invalid request index %s', (index) => {
    expect(constrain([10, 20, 30], index, 25, policy)).toEqual({
      ok: false,
      reason: 'invalid-index',
    });
  });

  it('rejects an empty list', () => {
    expect(constrain([], 0, 10, policy)).toEqual({
      ok: false,
      reason: 'invalid-index',
    });
  });

  it('diagnoses nonfinite inputs and unsupported finite-span subtraction', () => {
    expect(constrain([10], 0, Infinity, policy)).toEqual({
      ok: false,
      reason: 'nonfinite-request',
    });
    expect(
      constrain([-Number.MAX_VALUE, Number.MAX_VALUE], 0, -Number.MAX_VALUE, {
        min: -Number.MAX_VALUE,
        max: Number.MAX_VALUE,
        step: 1,
      })
    ).toEqual({ ok: false, reason: 'nonfinite-intermediate' });
  });
});

describe('Slider keyboard numeric intent', () => {
  it('rounds the current value relative to min before incrementing', () => {
    expect(
      press([0.36], 0, 'ArrowUp', {
        min: 0.05,
        max: 1,
        step: 0.1,
      })
    ).toBe(0.45);
    expect(
      press([0.36], 0, 'ArrowDown', {
        min: 0.05,
        max: 1,
        step: 0.1,
      })
    ).toBe(0.25);
    expect(press([0.05], 0, 'ArrowUp', { min: 0, max: 1, step: 0.1 })).toBe(0.2);
  });

  it.each([
    ['ArrowUp', 'ltr', 51],
    ['ArrowUp', 'rtl', 51],
    ['ArrowDown', 'ltr', 49],
    ['ArrowDown', 'rtl', 49],
    ['ArrowRight', 'ltr', 51],
    ['ArrowRight', 'rtl', 49],
    ['ArrowLeft', 'ltr', 49],
    ['ArrowLeft', 'rtl', 51],
    ['PageUp', 'rtl', 60],
    ['PageDown', 'rtl', 40],
  ] as const)('%s/%s preserves logical keyboard direction', (key, direction, expected) => {
    expect(press([50], 0, key, policy, direction)).toBe(expected);
  });

  it('uses an absolute default largeStep of ten, not step times ten', () => {
    const byThree = { ...policy, step: 3 };
    expect(press([10], 0, 'PageUp', byThree)).toBe(19);
    expect(press([10], 0, 'ArrowUp', byThree, 'ltr', true)).toBe(19);
    expect(press([10], 0, 'ArrowLeft', { ...byThree, largeStep: 7 }, 'rtl', true)).toBe(16);
    expect(press([10], 0, 'PageUp', { ...policy, largeStep: 0 })).toBe(10);
  });

  it('cleans increment decimal places before root-bounding arrow/page results', () => {
    const decimal = { min: 0, max: 0.35, step: 0.1, largeStep: 0.2 };
    expect(press([0.2], 0, 'ArrowUp', decimal)).toBe(0.3);
    expect(press([0.2], 0, 'PageUp', decimal)).toBe(0.35);
    expect(press([0], 0, 'ArrowDown', decimal)).toBe(0);
  });

  it('Home/End keep exact endpoints and neighbor +/- fractional step gaps', () => {
    const min = -1.2345678901234567;
    const max = 1.2345678901234567;
    const exact = { min, max, step: 0.1, minStepsBetweenValues: 0.5 };
    expect(press([0], 0, 'Home', exact)).toBe(min);
    expect(press([0], 0, 'End', exact)).toBe(max);
    expect(press([0, 0.5, 1], 1, 'Home', exact)).toBe(0.05);
    expect(press([0, 0.5, 1], 1, 'End', exact)).toBe(0.95);
  });

  it('does not apply arrow decimal cleanup to Home/End neighbor arithmetic', () => {
    const decimal = { min: 0, max: 1, step: 0.2, minStepsBetweenValues: 1 };
    expect(press([0.1, 0.5], 1, 'Home', decimal)).toBe(0.30000000000000004);
  });

  it('does not gap-clamp arrows: Root subsequently rejects the proposal', () => {
    const spaced = { ...policy, minStepsBetweenValues: 2 };
    const candidate = press([18, 20], 0, 'ArrowUp', spaced);
    expect(candidate).toBe(19);
    expect(constrain([18, 20], 0, candidate, spaced)).toEqual({
      ok: false,
      reason: 'minimum-distance',
    });
  });

  it('stays finite and inside the bounds where the step is too small or too large to count', () => {
    const { MAX_VALUE, MIN_VALUE } = Number;
    const tiny = { min: 0, max: 1.2345678901234567, step: MIN_VALUE };
    expect(press([0], 0, 'Home', tiny)).toBe(0);
    expect(press([0], 0, 'End', tiny)).toBe(tiny.max);
    for (const [value, p] of [
      [0, tiny],
      [1, { min: 0, max: 100, step: MIN_VALUE }],
      [MAX_VALUE, { min: -MAX_VALUE, max: MAX_VALUE, step: 1 }],
      [MAX_VALUE, { min: 0, max: MAX_VALUE, step: MAX_VALUE }],
    ] as const) {
      const next = press([value], 0, 'ArrowUp', p);
      expect(Number.isFinite(next) && next >= p.min && next <= p.max).toBe(true);
    }
  });

  it('counts a pointer in steps from the lower bound', () => {
    expect(quantize(0.36, 0.05, 1, 0.1)).toBe(0.35);
    expect(quantize(99, 0, 100, 7)).toBe(98);
  });

  it('supports repeated owner-writeback without changing shape or other values', () => {
    const bounds = { min: 0, max: 1, step: 0.1 };
    let accepted = [0.3, 0.7];
    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'ArrowDown']) {
      const result = constrainSlot(accepted, 0, press(accepted, 0, key, bounds), limits(bounds));
      expect(result.problem).toBe('');
      expect(result.values[1]).toBe(0.7);
      expect(result.values.every(Number.isFinite)).toBe(true);
      accepted = result.values;
    }
  });
});
