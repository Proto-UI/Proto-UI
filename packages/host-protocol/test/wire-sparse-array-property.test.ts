import { describe, expect, it } from 'vitest';

import { WireBoundaryError, assertWireValue } from '../src';

type ArrayContext = {
  readonly name: string;
  readonly wrap: (array: unknown[]) => unknown;
  readonly path: (index: number) => string;
};

const contexts: readonly ArrayContext[] = [
  { name: 'root', wrap: (array) => array, path: (index) => `[${index}]` },
  { name: 'record', wrap: (array) => ({ items: array }), path: (index) => `items[${index}]` },
  { name: 'array', wrap: (array) => [array], path: (index) => `[0][${index}]` },
];

function arrayWithMask(length: number, mask: number): unknown[] {
  const array = new Array<unknown>(length);
  for (let index = 0; index < length; index += 1) {
    if ((mask & (1 << index)) !== 0) array[index] = index;
  }
  return array;
}

function firstHole(mask: number, length: number): number | null {
  for (let index = 0; index < length; index += 1) {
    if ((mask & (1 << index)) === 0) return index;
  }
  return null;
}

describe('wire boundary: sparse array mask property', () => {
  for (const context of contexts) {
    it(`rejects the first hole at its exact ${context.name} path for every mask`, () => {
      for (let length = 0; length <= 4; length += 1) {
        const denseMask = (1 << length) - 1;
        for (let mask = 0; mask <= denseMask; mask += 1) {
          const array = arrayWithMask(length, mask);
          const value = context.wrap(array);
          const hole = firstHole(mask, length);
          if (hole === null) {
            expect(assertWireValue(value), `${context.name} length=${length} mask=${mask}`).toBe(value);
            expect(array).toHaveLength(length);
            for (let index = 0; index < length; index += 1) expect(array[index]).toBe(index);
            continue;
          }

          let caught: unknown;
          try {
            assertWireValue(value);
          } catch (error) {
            caught = error;
          }
          expect(caught, `${context.name} length=${length} mask=${mask}`).toBeInstanceOf(WireBoundaryError);
          expect((caught as WireBoundaryError).path).toBe(context.path(hole));
          expect((caught as WireBoundaryError).message).toMatch(/sparse array holes/);
        }
      }
    });
  }

  it('treats deleted slots as holes at every position', () => {
    for (let length = 1; length <= 4; length += 1) {
      for (let deleted = 0; deleted < length; deleted += 1) {
        const array = Array.from({ length }, (_, index) => index);
        delete (array as Record<number, unknown>)[deleted];
        let caught: unknown;
        try {
          assertWireValue({ rows: [array] });
        } catch (error) {
          caught = error;
        }
        expect(caught, `length=${length} deleted=${deleted}`).toBeInstanceOf(WireBoundaryError);
        expect((caught as WireBoundaryError).path).toBe(`rows[0][${deleted}]`);
        expect((caught as WireBoundaryError).message).toMatch(/sparse array holes/);
      }
    }
  });

  it('does not substitute JSON null coercion for a missing wire index', () => {
    const sparse = new Array<unknown>(1);
    expect(JSON.parse(JSON.stringify(sparse))).toEqual([null]);
    expect(() => assertWireValue(sparse)).toThrow(/sparse array holes/);
  });

  it('accepts dense JSON-equivalent arrays unchanged at depth', () => {
    const value = { rows: [[1, 'two', true, null], [], { nested: ['ok'] }] };
    expect(assertWireValue(value)).toBe(value);
  });
});
