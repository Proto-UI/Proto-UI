import { describe, expect, it } from 'vitest';
import { equals } from '@proto.ui/core/authoring';

describe('@proto.ui/core/authoring equals', () => {
  it('uses IEEE numeric equality for scalars and inside composites', () => {
    expect(equals(+0, -0)).toBe(true);
    expect(equals(NaN, NaN)).toBe(false);
    expect(equals(1, 1)).toBe(true);
    expect(equals(1, 2)).toBe(false);
    expect(equals('alpha', 'alpha')).toBe(true);
    expect(equals(true, false)).toBe(false);

    const nanRecord = { value: NaN };
    expect(equals(nanRecord, nanRecord)).toBe(false);
    expect(equals({ value: +0 }, { value: -0 })).toBe(true);

    const nanList = [NaN];
    expect(equals(nanList, nanList)).toBe(false);
    expect(equals([+0, 1], [-0, 1])).toBe(true);
  });

  it('compares records, lists, Presence and tagged Result values structurally', () => {
    expect(equals({ left: 'a', right: { count: 2 } }, { left: 'a', right: { count: 2 } })).toBe(
      true
    );
    expect(equals({ left: 'a', right: { count: 2 } }, { left: 'a', right: { count: 3 } })).toBe(
      false
    );
    expect(
      equals(Object.freeze({ left: 'a' }), Object.assign(Object.create(null), { left: 'a' }))
    ).toBe(true);
    expect(equals({ a: undefined }, {})).toBe(false);
    expect(equals({ a: undefined }, { b: undefined })).toBe(false);

    expect(equals([1, { tag: 'x' }], [1, { tag: 'x' }])).toBe(true);
    expect(equals([1, 2], [1])).toBe(false);
    expect(equals([1] as unknown, { 0: 1 } as unknown)).toBe(false);

    expect(equals({ kind: 'omitted' }, { kind: 'omitted' })).toBe(true);
    expect(equals({ kind: 'present', value: 'ok' }, { kind: 'present', value: 'ok' })).toBe(true);
    expect(
      equals({ kind: 'omitted' } as unknown, { kind: 'present', value: 'ok' } as unknown)
    ).toBe(false);
    expect(equals({ kind: 'ok', value: { id: 1 } }, { kind: 'ok', value: { id: 1 } })).toBe(true);
    expect(equals({ kind: 'ok', value: 1 } as unknown, { kind: 'err', error: 1 } as unknown)).toBe(
      false
    );
  });

  it('compares handles and non-plain objects by identity, not structure', () => {
    const kindBrand = Symbol('kind');
    const firstHandle = { [kindBrand]: 'state', name: 'count' };
    const secondHandle = { [kindBrand]: 'state', name: 'count' };
    expect(equals(firstHandle, firstHandle)).toBe(true);
    expect(equals(firstHandle, secondHandle)).toBe(false);
    expect(equals({ handle: firstHandle }, { handle: firstHandle })).toBe(true);
    expect(equals({ handle: firstHandle }, { handle: secondHandle })).toBe(false);

    class HandleBox {
      readonly name = 'same';
    }
    const boxA = new HandleBox();
    const boxB = new HandleBox();
    expect(equals(boxA, boxA)).toBe(true);
    expect(equals(boxA, boxB)).toBe(false);
  });
});
