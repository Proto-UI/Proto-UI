import { expect, it } from 'vitest';
import { drawerExtent, type DrawerExtentRequest } from '../../src/drawer/extent';
import type { DrawerExtentLength } from '../../src/drawer';

const NONE = { kind: 'omitted' } as const;
const given = <T>(value: T | undefined) =>
  value === undefined ? NONE : ({ kind: 'present', value } as const);
type Raw = {
  side?: string;
  snapPoints?: number[];
  snapPoint?: number;
  defaultSnapPoint?: number;
  minExtent?: { unit: string; value: number };
  maxExtent?: { unit: string; value: number };
};
const extent = (raw: Raw, maximum: DrawerExtentLength = { unit: 'available', value: 1 }) =>
  drawerExtent(
    {
      side: raw.side ?? 'bottom',
      snapPoints: given(raw.snapPoints),
      snapPoint: given(raw.snapPoint),
      defaultSnapPoint: given(raw.defaultSnapPoint),
      minExtent: given(raw.minExtent),
      maxExtent: given(raw.maxExtent),
    } satisfies DrawerExtentRequest,
    maximum
  );

it.each([{}, { snapPoints: [] }, { snapPoint: 0.5 }, { defaultSnapPoint: 0.5 }])(
  'takes the size of its content at the top and the bottom without points: %j',
  (raw) => {
    for (const side of ['top', 'bottom'])
      expect(extent({ ...raw, side })).toMatchObject({
        valid: true,
        side,
        intrinsic: true,
        points: [1],
        controlled: false,
        minimumUnit: 'logical',
        minimumValue: 0,
        maximumUnit: 'available',
        maximumValue: 1,
      });
  }
);
it('sorts points, keeps each once, and selects the nearest, the larger one of two', () => {
  expect(extent({ snapPoints: [1, 0.5, 0.25, 0.5], snapPoint: 0.75 })).toMatchObject({
    valid: true,
    intrinsic: false,
    points: [0.25, 0.5, 1],
    selection: 1,
    controlled: true,
  });
  expect(extent({ snapPoints: [0.5, 1], defaultSnapPoint: 0.5 })).toMatchObject({
    controlled: false,
    selection: 0.5,
  });
  expect(extent({ snapPoints: [0.5, 0.8] }).selection).toBe(0.8);
});
it.each([[0], [-1], [1.5], [0.5, 2]])('refuses a point outside of the panel: %j', (...points) => {
  expect(extent({ snapPoints: points }).valid).toBe(false);
});
it.each(['left', 'right'])('rests at its full width at the %s side', (side) => {
  expect(extent({ side }, { unit: 'available-minus-root-text', value: 6 })).toMatchObject({
    valid: true,
    intrinsic: false,
    points: [1],
    selection: 1,
    maximumUnit: 'root-text',
    maximumValue: 20,
  });
});
it.each(['logical', 'root-text', 'available', 'available-minus-root-text'])(
  'hands %s lengths to the host as they are',
  (unit) => {
    expect(
      extent({ minExtent: { unit, value: 0.5 }, maxExtent: { unit, value: 1 } })
    ).toMatchObject({
      valid: true,
      minimumUnit: unit,
      minimumValue: 0.5,
      maximumUnit: unit,
      maximumValue: 1,
    });
  }
);
it.each([
  { unit: 'px', value: 1 },
  { unit: 'logical', value: -1 },
  { unit: 'available', value: 2 },
])('refuses a length that no layout can take: %j', (length) => {
  expect(extent({ minExtent: length }).valid).toBe(false);
  expect(extent({ maxExtent: length }).valid).toBe(false);
  expect(extent({ snapPoints: [1], minExtent: length }).valid).toBe(false);
});
it('refuses a side that is none, and has no smallest size between points', () => {
  expect(extent({ side: 'diagonal' }).valid).toBe(false);
  expect(
    extent({ snapPoints: [0.5, 1], minExtent: { unit: 'logical', value: 900 } })
  ).toMatchObject({ valid: true, minimumUnit: 'logical', minimumValue: 0 });
});
