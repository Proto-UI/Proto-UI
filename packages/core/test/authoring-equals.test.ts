import { describe, expect, it } from 'vitest';
import {
  createAnatomyFamily,
  createContextKey,
  createFocusScopeKey,
  moduleDeclaration,
} from '@proto.ui/core';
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

  it('treats __brand as ordinary record data, never as handle identity', () => {
    const plainKey = (debugName: string) => ({ __brand: 'ContextKey', debugName });
    const plainFamily = (debugName: string) => ({ __brand: 'AnatomyFamily', debugName });
    for (const brand of ['ContextKey', 'AnatomyFamily', 'OrdinaryData']) {
      expect(equals({ __brand: brand, x: 1 }, { __brand: brand, x: 1 })).toBe(true);
      expect(equals({ __brand: brand, x: 1 }, { __brand: brand, x: 2 })).toBe(false);
    }
    expect(equals(plainKey('same'), plainKey('same'))).toBe(true);
    expect(equals(plainKey('same'), plainKey('other'))).toBe(false);
    expect(equals(plainFamily('card'), plainFamily('card'))).toBe(true);
    expect(equals(plainKey('card') as unknown, plainFamily('card') as unknown)).toBe(false);
    expect(equals(Object.freeze(plainKey('same')), plainKey('same'))).toBe(true);
    expect(equals({ inner: [plainKey('a')] }, { inner: [plainKey('a')] })).toBe(true);
    expect(equals({ inner: [plainKey('a')] }, { inner: [plainKey('b')] })).toBe(false);

    const key = createContextKey<{ value: number }>('same');
    expect(Object.keys(key)).toEqual(['__brand', 'debugName']);
    expect(equals({ key, data: plainKey('same') }, { key, data: plainKey('same') })).toBe(true);
    expect(equals({ key, data: plainKey('same') }, { key, data: plainKey('other') })).toBe(false);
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

    // Core handle constructors attach a non-enumerable symbol marker, so these compare by identity.
    const k1 = createContextKey<{ value: number }>('same');
    const k2 = createContextKey<{ value: number }>('same');
    expect(equals(k1, k1)).toBe(true);
    expect(equals(k1, k2)).toBe(false);
    expect(equals({ k: k1 }, { k: k1 })).toBe(true);
    expect(equals({ k: k1 }, { k: k2 })).toBe(false);
    expect(equals(k1, { __brand: 'ContextKey', debugName: 'same' } as unknown as typeof k1)).toBe(
      false
    );

    const fam1 = createAnatomyFamily('card', {
      roles: { root: { cardinality: { min: 1, max: 1 } } },
    });
    const fam2 = createAnatomyFamily('card', {
      roles: { root: { cardinality: { min: 1, max: 1 } } },
    });
    expect(equals(fam1, fam1)).toBe(true);
    expect(equals(fam1, fam2)).toBe(false);
    expect(equals({ fam: fam1 }, { fam: fam2 })).toBe(false);

    const mod1 = moduleDeclaration('m');
    const mod2 = moduleDeclaration('m');
    expect(equals(mod1, mod1)).toBe(true);
    expect(equals(mod1, mod2)).toBe(false);

    const scope1 = createFocusScopeKey({ debugLabel: 'dialog' });
    const scope2 = createFocusScopeKey({ debugLabel: 'dialog' });
    expect(equals(scope1, scope1)).toBe(true);
    expect(equals(scope1, scope2)).toBe(false);
  });
});
