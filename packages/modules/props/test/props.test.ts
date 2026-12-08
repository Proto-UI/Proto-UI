import { describe, it, expect } from 'vitest';
import { PropsKernel } from '../src/kernel/kernel';

describe('@proto.ui/module-props PropsKernel (EmptyBehavior)', () => {
  it('PROP-0001: get only returns declared keys, getRaw returns all', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', default: 1 } });
    pm.applyRaw({ a: 2, x: 9 });

    expect(pm.get()).toEqual({ a: 2 });
    expect(pm.getRaw()).toEqual({ a: 2, x: 9 });
  });

  it('PROP-0002: isProvided uses own property; provided undefined is empty', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', default: 1 } });

    pm.applyRaw({});
    expect(pm.isProvided('a')).toBe(false);
    expect((pm.get() as any).a).toBe(1);

    pm.applyRaw({ a: undefined });
    expect(pm.isProvided('a')).toBe(true);
    // empty => fallback to default (empty default is fallback)
    expect((pm.get() as any).a).toBe(1);
  });

  it('PROP-0003: setDefaults latest-first wins', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number' } });
    pm.setDefaults({ a: 1 });
    pm.setDefaults({ a: 2 });

    pm.applyRaw({});
    expect((pm.get() as any).a).toBe(2);
  });

  it('PROP-0012: type conflict errors', () => {
    const pm = new PropsKernel<any>();
    pm.define({ disabled: { type: 'boolean' } });

    expect(() => pm.define({ disabled: { type: 'string' } as any })).toThrow();
  });

  it('PROP-0013/0014: enum options widen allowed (warning), tighten error', () => {
    const pm = new PropsKernel<any>();
    pm.define({ mode: { type: 'enum', options: ['a', 'b'] } });

    pm.define({ mode: { type: 'enum', options: ['a', 'b', 'c'] } });
    expect(pm.getDiagnostics().some((d: any) => d.level === 'warning')).toBe(true);

    // tightening from current superset to subset would be an error:
    const pm2 = new PropsKernel<any>();
    pm2.define({ mode: { type: 'enum', options: ['a', 'b', 'c'] } });
    expect(() => pm2.define({ mode: { type: 'enum', options: ['a', 'b'] } })).toThrow();
  });

  it('PROP-0015: enum options validate string values', () => {
    const pm = new PropsKernel<any>();
    pm.define({ mode: { type: 'enum', options: ['a', 'b'], default: 'a' } });

    pm.applyRaw({ mode: 'b' });
    expect((pm.get() as any).mode).toBe('b');

    pm.applyRaw({ mode: 'c' });
    expect((pm.get() as any).mode).toBe('b');
  });

  it('PROP-0020/0021: validator invalid falls back previous-valid > default', () => {
    const pm = new PropsKernel<any>();
    pm.define({
      a: { type: 'number', default: 1, validator: (v: number) => v > 0 },
    });

    pm.applyRaw({ a: -1 });
    expect((pm.get() as any).a).toBe(1);

    pm.applyRaw({ a: 2 });
    expect((pm.get() as any).a).toBe(2);

    pm.applyRaw({ a: -1 });
    expect((pm.get() as any).a).toBe(2);
  });

  it('PROP-0040: get returns readonly snapshot (shallow)', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', default: 1 } });
    pm.applyRaw({ a: 2 });

    const snap: any = pm.get();
    expect(() => {
      snap.a = 3;
    }).toThrow();
  });

  it('PROP-0100: empty="accept" only accepts PROVIDED empty; missing still uses fallback/default', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', default: 1, empty: 'accept' } });

    // missing => fallback/default (NOT null)
    pm.applyRaw({});
    expect((pm.get() as any).a).toBe(1);

    // provided empty => accept => null
    pm.applyRaw({ a: null });
    expect((pm.get() as any).a).toBe(null);

    // provided undefined is treated as provided empty
    pm.applyRaw({ a: undefined });
    expect((pm.get() as any).a).toBe(null);

    // provided non-empty => normal
    pm.applyRaw({ a: 2 });
    expect((pm.get() as any).a).toBe(2);
  });

  it('PROP-0101: empty="accept" does NOT accept invalid non-empty; invalid falls back', () => {
    const pm = new PropsKernel<any>();
    pm.define({
      a: { type: 'number', default: 1, empty: 'accept', range: { min: 0 } },
    });

    pm.applyRaw({ a: 2 });
    expect((pm.get() as any).a).toBe(2);

    // invalid non-empty => fallback to prevValid (2), NOT null
    pm.applyRaw({ a: -1 as any });
    expect((pm.get() as any).a).toBe(2);
  });

  it('PROP-0110: empty="error" missing throws if no non-empty fallback exists', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', empty: 'error' } });

    expect(() => pm.applyRaw({})).toThrow();
  });

  it('PROP-0111: empty="error" provided empty throws if no non-empty fallback exists', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', empty: 'error' } });

    expect(() => pm.applyRaw({ a: null })).toThrow();
    expect(() => pm.applyRaw({ a: undefined })).toThrow();
  });

  it('PROP-0112: empty="error" invalid non-empty throws if no non-empty fallback exists', () => {
    const pm = new PropsKernel<any>();
    pm.define({ a: { type: 'number', empty: 'error', range: { min: 0 } } });

    expect(() => pm.applyRaw({ a: -1 as any })).toThrow();
  });

  it('PROP-0113: empty="error" falls back to prevValid when available (empty + invalid)', () => {
    const pm = new PropsKernel<any>();
    pm.define({
      a: { type: 'number', empty: 'error', range: { min: 0 } },
    });

    pm.applyRaw({ a: 2 });
    expect((pm.get() as any).a).toBe(2);

    // empty => must fallback to non-empty prevValid
    pm.applyRaw({ a: null as any });
    expect((pm.get() as any).a).toBe(2);

    // invalid non-empty => must fallback to non-empty prevValid
    pm.applyRaw({ a: -1 as any });
    expect((pm.get() as any).a).toBe(2);
  });

  it('PROP-0120: merge empty behavior stricter errors; looser warns; omit does nothing', () => {
    // baseline: fallback
    const pm = new PropsKernel<any>();
    pm.define({ x: { type: 'number' } }); // empty defaults to fallback

    // stricter: fallback -> error => error
    expect(() => pm.define({ x: { type: 'number', empty: 'error' } })).toThrow();

    // looser: fallback -> accept => warning
    const pm2 = new PropsKernel<any>();
    pm2.define({ x: { type: 'number' } });
    pm2.define({ x: { type: 'number', empty: 'accept' } });

    expect(
      pm2
        .getDiagnostics()
        .some(
          (d: any) =>
            d.level === 'warning' &&
            d.key === 'x' &&
            String(d.message).includes('empty behavior becomes looser')
        )
    ).toBe(true);

    // omit empty => no warning
    const pm3 = new PropsKernel<any>();
    pm3.define({ x: { type: 'number', empty: 'error' } });
    pm3.define({ x: { type: 'number' } }); // omit empty
    expect(pm3.getDiagnostics().some((d: any) => d.key === 'x')).toBe(false);
  });

  it('handles Object.prototype prop names without type conflicts, prototype mutation, or broken diffs', () => {
    const pm = new PropsKernel<any>();
    const decl = Object.create(null);
    decl.constructor = { type: 'string', default: 'c' };
    decl.toString = { type: 'string', default: 's' };
    decl['__proto__'] = { type: 'string', default: 'p' };
    expect(() => pm.define(decl)).not.toThrow();

    const firstRaw = Object.create(null);
    firstRaw.constructor = 'custom-c';
    firstRaw.toString = 'custom-s';
    firstRaw['__proto__'] = 'custom-p';
    pm.applyRaw(firstRaw);
    expect(pm.get().constructor).toBe('custom-c');
    expect(pm.get().toString).toBe('custom-s');
    expect(Object.getOwnPropertyDescriptor(pm.get(), '__proto__')?.value).toBe('custom-p');
    expect(Object.getPrototypeOf(pm.get())).toBe(Object.prototype);

    const { report } = pm.applyRaw({});
    expect(report?.changedAllResolved).toEqual(['constructor', 'toString', '__proto__']);
    expect(report?.changedAllRaw).toEqual(['constructor', 'toString', '__proto__']);
    expect(pm.get().constructor).toBe('c');
  });

  it('keeps raw and prevValid atomic when empty="error" throws, and clears prevValid when omitted', () => {
    const pm = new PropsKernel<any>();
    pm.define({
      a: { type: 'string', default: 'd', empty: 'fallback' },
      b: { type: 'string', empty: 'error' },
    });
    pm.applyRaw({ a: 'v1', b: 'ok' });
    // Omitting `b` skips prevValid and throws on empty="error" without a default.
    expect(() => pm.applyRaw({ a: 'v2' })).toThrow(/empty="error"/);
    expect(pm.getRaw().a).toBe('v1');
    expect(pm.get().a).toBe('v1');

    // Invalid value on `a` must fall back to committed 'v1', not aborted 'v2'.
    pm.applyRaw({ a: 123, b: 'ok' });
    expect(pm.get().a).toBe('v1');

    // Omitting `a` releases prevValid so a subsequent null uses default 'd', not 'v1'.
    pm.applyRaw({ b: 'ok' });
    expect(pm.get().a).toBe('d');
    pm.applyRaw({ a: null, b: 'ok' });
    expect(pm.get().a).toBe('d');
  });

  it('guards PropsModuleImpl against post-dispose caps/sync and throwing or reentrant subscribe()', async () => {
    const { CapsVault } = await import('@proto.ui/module-base');
    const { PropsModuleImpl } = await import('../src/impl');
    const { RAW_PROPS_SOURCE_CAP } = await import('../src/caps');

    const vault = new CapsVault();
    const impl = new PropsModuleImpl(vault, 'props-reentry');
    let calls = 0;
    const unsub = () => {
      unsubCalls += 1;
    };
    let unsubCalls = 0;
    let shouldThrow = true;
    let disposeDuringSubscribe = false;
    const source = {
      get: () => ({}),
      subscribe: () => {
        calls += 1;
        if (shouldThrow) throw new Error('transient subscribe failure');
        if (disposeDuringSubscribe) impl.dispose();
        return unsub;
      },
    };

    expect(() => vault.attach([[RAW_PROPS_SOURCE_CAP, source]])).toThrow(
      'transient subscribe failure'
    );
    // Retry with same source must NOT be skipped after a failed subscribe().
    shouldThrow = false;
    disposeDuringSubscribe = true;
    impl.syncFromHost();
    expect(calls).toBe(2);
    // Returned unsub must be immediately invoked when subscribe() reentrantly disposed impl.
    expect(unsubCalls).toBe(1);

    // Post-dispose caps epoch / sync must not re-subscribe.
    vault.resetAttached();
    vault.attach([[RAW_PROPS_SOURCE_CAP, source]]);
    impl.syncFromHost();
    expect(calls).toBe(2);
  });

  it('disposes stale RawPropsSource subscription when subscribe() reentrantly replaces or resets caps', async () => {
    const { CapsVault } = await import('@proto.ui/module-base');
    const { PropsModuleImpl } = await import('../src/impl');
    const { RAW_PROPS_SOURCE_CAP } = await import('../src/caps');

    // Case 1: source A synchronously attaches source B inside A.subscribe().
    {
      const vault = new CapsVault();
      const impl = new PropsModuleImpl<any>(vault, 'props-reentry-replace');
      impl.define({ label: { type: 'string', default: 'init' } });

      let aSubCalls = 0;
      let aUnsubCalls = 0;
      const aNotifiers: Array<() => void> = [];
      let bSubCalls = 0;
      let bUnsubCalls = 0;
      const bNotifiers: Array<() => void> = [];
      let bValue = 'from-B-1';

      const sourceB = {
        get: () => ({ label: bValue }),
        subscribe: (cb: () => void) => {
          bSubCalls += 1;
          bNotifiers.push(cb);
          return () => {
            bUnsubCalls += 1;
          };
        },
      };
      const sourceA = {
        get: () => ({ label: 'from-A' }),
        subscribe: (cb: () => void) => {
          aSubCalls += 1;
          aNotifiers.push(cb);
          vault.attach([[RAW_PROPS_SOURCE_CAP, sourceB]]);
          return () => {
            aUnsubCalls += 1;
          };
        },
      };

      vault.attach([[RAW_PROPS_SOURCE_CAP, sourceA]]);
      expect(aSubCalls).toBe(1);
      expect(bSubCalls).toBe(1);
      expect(aUnsubCalls).toBe(1);
      expect(bUnsubCalls).toBe(0);

      impl.syncFromHost();
      expect(impl.get().label).toBe('from-B-1');

      // Stale notification from A must not dirty props; live notification from B must update.
      bValue = 'from-B-2';
      aNotifiers[0]?.();
      impl.syncFromHost();
      expect(impl.get().label).toBe('from-B-1');

      bNotifiers[0]?.();
      impl.syncFromHost();
      expect(impl.get().label).toBe('from-B-2');

      impl.dispose();
      expect(bUnsubCalls).toBe(1);
    }

    // Case 2: source A synchronously resets attached caps inside A.subscribe().
    {
      const vault = new CapsVault();
      const impl = new PropsModuleImpl<any>(vault, 'props-reentry-reset');
      let aUnsubCalls = 0;
      const sourceA = {
        get: () => ({}),
        subscribe: () => {
          vault.resetAttached();
          return () => {
            aUnsubCalls += 1;
          };
        },
      };

      vault.attach([[RAW_PROPS_SOURCE_CAP, sourceA]]);
      expect(aUnsubCalls).toBe(1);
      impl.dispose();
      expect(aUnsubCalls).toBe(1);
    }
  });

  it('syncFromHost reads from a pre-attached RawPropsSource even after applyRaw runs before first subscription', async () => {
    const { CapsVault } = await import('@proto.ui/module-base');
    const { PropsModuleImpl } = await import('../src/impl');
    const { RAW_PROPS_SOURCE_CAP } = await import('../src/caps');

    let current = { value: 1 };
    let getCalls = 0;
    const listeners = new Set<() => void>();
    const src = {
      debugName: 'pre-attached',
      get: () => {
        getCalls += 1;
        return current;
      },
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };

    const vault = new CapsVault();
    vault.attachBase([[RAW_PROPS_SOURCE_CAP, src]]);

    const impl = new PropsModuleImpl<{ value: number }>(vault, 'pre-attached-proto');
    impl.define({ value: { type: 'number', default: 0 } });
    // Simulates initial raw seed before first host sync / subscription.
    impl.applyRaw({ value: 1 });

    // Host updates before PropsModuleImpl ever subscribed to src.
    current = { value: 2 };
    for (const cb of listeners) cb();

    // First syncFromHost attaches the subscription and must pull the latest host snapshot.
    impl.syncFromHost();
    expect(impl.get().value).toBe(2);
    expect(getCalls).toBe(1);

    // Subsequent syncFromHost without host invalidation stays clean and avoids redundant reads.
    impl.syncFromHost();
    expect(getCalls).toBe(1);

    // Host notification marks dirty and pulls the updated value.
    current = { value: 3 };
    for (const cb of listeners) cb();
    impl.syncFromHost();
    expect(impl.get().value).toBe(3);
    expect(getCalls).toBe(2);

    impl.dispose();
  });
});
