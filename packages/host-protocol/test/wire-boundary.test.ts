import { describe, expect, it } from 'vitest';

import { WireBoundaryError, assertWireValue } from '../src';

describe('wire boundary', () => {
  it('accepts bounded data', () => {
    const value = {
      protocolVersion: 0,
      ids: ['a', 'b'],
      nested: { flag: true, count: 3, none: null },
    };
    expect(assertWireValue(value)).toBe(value);
    expect(assertWireValue(null)).toBeNull();
    expect(assertWireValue('text')).toBe('text');
  });

  it('rejects functions, symbols, undefined, bigint and non-finite numbers with a path', () => {
    const cases: readonly [unknown, string, RegExp][] = [
      [{ callback: () => undefined }, 'callback', /functions/],
      [{ token: Symbol('token') }, 'token', /symbols/],
      [{ nested: [1, undefined] }, 'nested[1]', /undefined/],
      [{ big: 1n }, 'big', /bigint/],
      [{ size: Number.NaN }, 'size', /non-finite/],
      [{ size: Number.POSITIVE_INFINITY }, 'size', /non-finite/],
    ];
    for (const [value, path, message] of cases) {
      let caught: unknown;
      try {
        assertWireValue(value);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WireBoundaryError);
      expect((caught as WireBoundaryError).path).toBe(path);
      expect((caught as WireBoundaryError).message).toMatch(message);
    }
  });

  it('rejects object identity carriers: class instances, symbol keys and cycles', () => {
    class Handle {
      readonly id = 'handle';
    }
    expect(() => assertWireValue({ handle: new Handle() })).toThrow(/object identity/);
    expect(() => assertWireValue({ [Symbol('secret')]: 1 })).toThrow(/symbol keys/);

    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => assertWireValue(cyclic)).toThrow(/cyclic/);

    const shared = { ok: true };
    expect(() => assertWireValue({ first: shared, second: shared })).not.toThrow();
  });
});

describe('wire boundary: sparse arrays', () => {
  it('rejects a hole with its exact path instead of skipping it', () => {
    const sparse: unknown[] = new Array(2);
    sparse[1] = 'present';
    let caught: unknown;
    try {
      assertWireValue({ registrations: sparse });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(WireBoundaryError);
    expect((caught as WireBoundaryError).path).toBe('registrations[0]');
    expect((caught as WireBoundaryError).message).toMatch(/sparse array holes/);

    // A deleted slot is the same defect reached a different way.
    const deleted = ['a', 'b'];
    delete (deleted as Record<number, unknown>)[0];
    expect(() => assertWireValue(deleted)).toThrow(/sparse array holes/);

    // A dense array with the same values stays valid.
    expect(() => assertWireValue([undefined])).toThrow(/undefined/);
    expect(assertWireValue(['a', 'b'])).toEqual(['a', 'b']);
  });

  it('rejects Array subclasses, symbol keys on arrays, and extra non-index properties', () => {
    class TaggedArray extends Array<string> {}
    const sub = new TaggedArray();
    sub.push('a');
    expect(() => assertWireValue({ items: sub })).toThrow(/object identity/);

    const withSymbol = ['a'] as string[] & { [key: symbol]: number };
    withSymbol[Symbol('meta')] = 1;
    expect(() => assertWireValue({ items: withSymbol })).toThrow(/symbol keys/);

    const withExtra = ['a'] as string[] & { extra?: number };
    withExtra.extra = 42;
    expect(() => assertWireValue({ items: withExtra })).toThrow(/non-index properties/);
  });

  it('rejects non-enumerable and accessor descriptors on arrays and records without invoking getters', () => {
    const captureError = (input: unknown): WireBoundaryError => {
      try {
        assertWireValue(input);
      } catch (error) {
        expect(error).toBeInstanceOf(WireBoundaryError);
        return error as WireBoundaryError;
      }
      throw new Error('expected WireBoundaryError');
    };

    // Non-enumerable array index diverges from enumerable traversal/copying.
    const hiddenIndex: unknown[] = [];
    Object.defineProperty(hiddenIndex, 0, { value: 'present', enumerable: false });
    expect(Object.keys(hiddenIndex)).toEqual([]);
    expect(JSON.stringify(Object.assign([], hiddenIndex))).toBe('[]');
    const hiddenRootErr = captureError(hiddenIndex);
    expect(hiddenRootErr.path).toBe('[0]');
    expect(hiddenRootErr.message).toMatch(/non-enumerable/);
    const hiddenNestedErr = captureError({ items: hiddenIndex });
    expect(hiddenNestedErr.path).toBe('items[0]');
    expect(hiddenNestedErr.message).toMatch(/non-enumerable/);

    // Accessor array index can diverge across reads (e.g. validation vs JSON.stringify -> [null])
    // and must be rejected without invoking the getter.
    let arrayGetterCalls = 0;
    const getterArray: unknown[] = [];
    Object.defineProperty(getterArray, 0, {
      enumerable: true,
      get() {
        arrayGetterCalls += 1;
        return arrayGetterCalls === 1 ? 'present' : undefined;
      },
    });
    const getterArrayErr = captureError({ items: getterArray });
    expect(getterArrayErr.path).toBe('items[0]');
    expect(getterArrayErr.message).toMatch(/accessor/);
    expect(arrayGetterCalls).toBe(0);

    const setterOnlyArray: unknown[] = [];
    Object.defineProperty(setterOnlyArray, 0, {
      enumerable: true,
      set() {},
    });
    expect(JSON.stringify(setterOnlyArray)).toBe('[null]');
    const setterArrayErr = captureError({ items: setterOnlyArray });
    expect(setterArrayErr.path).toBe('items[0]');
    expect(setterArrayErr.message).toMatch(/accessor/);

    // Non-enumerable plain-object properties silently disappear or hijack JSON.stringify.
    const hiddenField: Record<string, unknown> = {};
    Object.defineProperty(hiddenField, 'hidden', { value: 'present', enumerable: false });
    expect(JSON.stringify(hiddenField)).toBe('{}');
    const hiddenFieldErr = captureError({ record: hiddenField });
    expect(hiddenFieldErr.path).toBe('record.hidden');
    expect(hiddenFieldErr.message).toMatch(/non-enumerable/);

    const hiddenToJson: Record<string, unknown> = {};
    Object.defineProperty(hiddenToJson, 'toJSON', {
      value: () => 'hijacked',
      enumerable: false,
    });
    expect(JSON.stringify(hiddenToJson)).toBe('"hijacked"');
    const hiddenToJsonErr = captureError({ record: hiddenToJson });
    expect(hiddenToJsonErr.path).toBe('record.toJSON');
    expect(hiddenToJsonErr.message).toMatch(/non-enumerable/);

    // Accessor properties on plain records are also rejected without invoking getters.
    let objectGetterCalls = 0;
    const getterRecord: Record<string, unknown> = {};
    Object.defineProperty(getterRecord, 'computed', {
      enumerable: true,
      get() {
        objectGetterCalls += 1;
        return 'dynamic';
      },
    });
    const getterRecordErr = captureError({ record: getterRecord });
    expect(getterRecordErr.path).toBe('record.computed');
    expect(getterRecordErr.message).toMatch(/accessor/);
    expect(objectGetterCalls).toBe(0);

    // Frozen plain arrays/records and null-prototype records remain valid wire values.
    const frozen = Object.freeze({
      items: Object.freeze(['a', 'b']),
      dict: Object.assign(Object.create(null), { ok: true }),
    });
    expect(assertWireValue(frozen)).toBe(frozen);
  });
});
