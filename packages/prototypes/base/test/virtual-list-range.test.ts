import { describe, expect, it } from 'vitest';
import { windowRange } from '../../../modules/scroll/src/web';
import { createWindowedCollection } from '../src/virtual-list/model';

type RangeCase = [
  number,
  number,
  number,
  number,
  number,
  { start: number; end: number } | undefined,
];
const rangeCases: RangeCase[] = [
  [0, 0, 0, 2, 8, { start: 0, end: 0 }],
  [100, 10, 14, 2, 8, { start: 8, end: 16 }],
  [100, 10, 14, 10, 8, { start: 8, end: 16 }],
  [100, 98, 100, 10, 8, { start: 95, end: 100 }],
  [100, 0, 2, 10, 8, { start: 0, end: 8 }],
  [100, 5, 10, 1, 5, { start: 5, end: 10 }],
  [100, 10, 13, 10, 8, { start: 8, end: 16 }],
  [100, 5, 8, 0, 1, undefined],
  [100, -1, 2, 2, 8, undefined],
  [100, 10, 9, 2, 8, undefined],
  [100, 99, 101, 2, 8, undefined],
  [100, 0.5, 2, 2, 8, undefined],
  [100, 0, Infinity, 2, 8, undefined],
];

describe('logical window ranges in adapter and compiled Web host', () => {
  it.each(rangeCases)(
    'count=%s visible=[%s,%s) overscan=%s limit=%s',
    (count, start, end, overscan, limit, expected) => {
      const keys = Array.from({ length: count }, (_, i) => `key-${i}`);
      const collection = createWindowedCollection({
        overscanItems: overscan,
        maxMaterializedItems: limit,
      });
      collection.setItems(keys);
      expect(windowRange(count, start, end, overscan, limit)).toEqual(expected);
      const request = collection.propose(start, end);
      if (!expected) {
        expect(request).toBeNull();
        expect(collection.snapshot().status).toBe('unavailable');
        return;
      }
      expect(request).toMatchObject({
        ...expected,
        keys: keys.slice(expected.start, expected.end),
      });
      expect(collection.commit(request!, request!.keys)).toBe(true);
      expect(collection.snapshot().committed).toEqual(expected);
    }
  );

  it.each([
    [-1, 8],
    [1.5, 8],
    [2, 0],
    [2, 10001],
    [2, NaN],
  ])(
    'preserves the original policy failure boundaries (overscan %s, limit %s)',
    (overscan, limit) => {
      expect(windowRange(100, 10, 14, overscan, limit)).toBeUndefined();
      expect(() =>
        createWindowedCollection({ overscanItems: overscan, maxMaterializedItems: limit })
      ).toThrow('Window policy requires bounded item counts');
    }
  );
});
