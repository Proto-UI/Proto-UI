import { describe, it, expect, beforeEach } from 'vitest';
import { createContextKey } from '@proto.ui/core';
import { ContextModuleImpl } from '../../src/impl';
import { CONTEXT_CENTER } from '../../src/center';
import { makeCaps, createSysCaps } from '../utils/fake-caps';

const KEY = createContextKey<{ value: number }>('ctx');

function resetCenter() {
  const subs = CONTEXT_CENTER.dumpSubscriptions();
  const prov = CONTEXT_CENTER.dumpProviders();
  const seen = new Set<any>();
  for (const s of subs) seen.add(s.instance);
  for (const p of prov) seen.add(p.instance);
  for (const inst of seen) CONTEXT_CENTER.removeInstance(inst);
}

describe('context-module: contract v0 (with-tree)', () => {
  beforeEach(() => {
    resetCenter();
  });

  it('CTX-MOD-V0-1000: subscribe requires provider at setup', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const sys = createSysCaps();
    sys.__setExecPhase('setup');

    const consumerToken = { id: 'consumer' };
    const caps = makeCaps({ sys, instanceToken: consumerToken, getParent });
    const consumer = new ContextModuleImpl(caps as any, 'proto-consumer');

    expect(() => consumer.subscribe(KEY, () => {})).toThrow(/provider/i);
  });

  it('CTX-MOD-V0-1100: provide + subscribe + update triggers callback', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const providerToken = { id: 'provider' };
    const consumerToken = { id: 'consumer' };
    parentMap.set(consumerToken, providerToken);

    const sysProvider = createSysCaps();
    const sysConsumer = createSysCaps();
    sysProvider.__setExecPhase('setup');
    sysConsumer.__setExecPhase('setup');

    const provider = new ContextModuleImpl(
      makeCaps({
        sys: sysProvider,
        instanceToken: providerToken,
        getParent,
      }) as any,
      'proto-provider'
    );

    const consumer = new ContextModuleImpl(
      makeCaps({
        sys: sysConsumer,
        instanceToken: consumerToken,
        getParent,
      }) as any,
      'proto-consumer'
    );

    const provided = provider.provide(KEY, { value: 0 });
    expect(provided).toBeUndefined();

    const seen: Array<[number, number, boolean]> = [];
    consumer.subscribe(KEY, (ctx, next, prev) => {
      seen.push([prev.value, next.value, !!ctx]);
    });

    sysConsumer.__setExecPhase('callback');
    sysConsumer.__setCallbackCtx({ run: true });

    consumer.update(KEY, { value: 1 });

    expect(seen.length).toBe(1);
    expect(seen[0]).toEqual([0, 1, true]);
  });

  it('CTX-MOD-V0-1120: provider can update its provided context without subscribing', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const providerToken = { id: 'provider' };
    const consumerToken = { id: 'consumer' };
    parentMap.set(consumerToken, providerToken);

    const sysProvider = createSysCaps();
    const sysConsumer = createSysCaps();
    sysProvider.__setExecPhase('setup');
    sysConsumer.__setExecPhase('setup');

    const provider = new ContextModuleImpl(
      makeCaps({
        sys: sysProvider,
        instanceToken: providerToken,
        getParent,
      }) as any,
      'proto-provider'
    );

    const consumer = new ContextModuleImpl(
      makeCaps({
        sys: sysConsumer,
        instanceToken: consumerToken,
        getParent,
      }) as any,
      'proto-consumer'
    );

    provider.provide(KEY, { value: 0 });

    const seen: Array<[number, number, boolean]> = [];
    consumer.subscribe(KEY, (ctx, next, prev) => {
      seen.push([prev.value, next.value, !!ctx]);
    });

    sysProvider.__setExecPhase('callback');
    sysProvider.__setCallbackCtx({ run: true });

    provider.update(KEY, { value: 1 });

    expect(seen.length).toBe(1);
    expect(seen[0]).toEqual([0, 1, true]);
  });

  it('CTX-MOD-V0-1150: subscribe returns unsubscribe that deactivates callback', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const providerToken = { id: 'provider' };
    const consumerToken = { id: 'consumer' };
    parentMap.set(consumerToken, providerToken);

    const sysProvider = createSysCaps();
    const sysConsumer = createSysCaps();
    sysProvider.__setExecPhase('setup');
    sysConsumer.__setExecPhase('setup');

    const provider = new ContextModuleImpl(
      makeCaps({ sys: sysProvider, instanceToken: providerToken, getParent }) as any,
      'proto-provider'
    );
    const consumer = new ContextModuleImpl(
      makeCaps({ sys: sysConsumer, instanceToken: consumerToken, getParent }) as any,
      'proto-consumer'
    );

    provider.provide(KEY, { value: 0 });
    const seen: number[] = [];
    const off = consumer.subscribe(KEY, (_ctx, next) => {
      seen.push(next.value);
    });

    sysConsumer.__setExecPhase('callback');
    sysConsumer.__setCallbackCtx({ run: true });

    consumer.update(KEY, { value: 1 });
    off();
    consumer.update(KEY, { value: 2 });

    expect(seen).toEqual([1]);
  });

  it('CTX-MOD-V0-1200: update requires prior subscription', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const providerToken = { id: 'provider' };
    const consumerToken = { id: 'consumer' };
    parentMap.set(consumerToken, providerToken);

    const sysProvider = createSysCaps();
    const sysConsumer = createSysCaps();
    sysProvider.__setExecPhase('setup');
    sysConsumer.__setExecPhase('setup');

    const provider = new ContextModuleImpl(
      makeCaps({ sys: sysProvider, instanceToken: providerToken, getParent }) as any,
      'proto-provider'
    );
    const consumer = new ContextModuleImpl(
      makeCaps({ sys: sysConsumer, instanceToken: consumerToken, getParent }) as any,
      'proto-consumer'
    );

    provider.provide(KEY, { value: 0 });

    sysConsumer.__setExecPhase('callback');

    expect(() => consumer.update(KEY, { value: 1 })).toThrow(/subscription/i);
  });

  it('CTX-MOD-V0-1300: tryUpdate returns false when provider missing', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const consumerToken = { id: 'consumer' };

    const sysConsumer = createSysCaps();
    sysConsumer.__setExecPhase('setup');

    const consumer = new ContextModuleImpl(
      makeCaps({ sys: sysConsumer, instanceToken: consumerToken, getParent }) as any,
      'proto-consumer'
    );

    consumer.trySubscribe(KEY);

    sysConsumer.__setExecPhase('callback');

    const ok = consumer.tryUpdate(KEY, { value: 1 });
    expect(ok).toBe(false);
  });

  it('CTX-MOD-V0-1400: T-CONTEXT-0001-CASE-PROVIDE-VALUE rejects invalid context values', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const sys = createSysCaps();
    sys.__setExecPhase('setup');

    const providerToken = { id: 'provider' };
    const provider = new ContextModuleImpl(
      makeCaps({ sys, instanceToken: providerToken, getParent }) as any,
      'proto-provider'
    );

    expect(() => provider.provide(KEY, null as any)).toThrow(/null/i);
    expect(() => provider.provide(KEY, [] as any)).toThrow(/plain JSON object/i);
    expect(() => provider.provide(KEY, new Date() as any)).toThrow(/json/i);
    expect(() => provider.provide(KEY, { value: () => 1 } as any)).toThrow(/illegal value/i);

    provider.provide(KEY, { value: 0 });
    provider.subscribe(KEY);
    sys.__setExecPhase('callback');
    expect(() => provider.update(KEY, { value: 1, invalid: Symbol('x') } as any)).toThrow(
      /illegal value/i
    );
  });

  it('CTX-MOD-V0-1401: rejects non-finite numbers, symbol keys, array subclasses, non-enumerable properties, accessors, and sparse/extra-prop arrays', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;
    const sys = createSysCaps();
    sys.__setExecPhase('setup');

    const providerToken = { id: 'provider-json-boundary' };
    const provider = new ContextModuleImpl(
      makeCaps({ sys, instanceToken: providerToken, getParent }) as any,
      'proto-provider-json-boundary'
    );

    const expectInvalidValue = (fn: () => void) => {
      let caught: any;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught?.code).toBe('CONTEXT_VALUE_INVALID');
    };

    class SubArray extends Array<number> {}
    const symbolKey = Symbol('leak');
    const symbolArray = Object.assign([1], { [symbolKey]: () => {} });
    const extraPropArray = Object.assign([1], { extra: () => {} });
    const sparseArray: unknown[] = [];
    sparseArray[1] = 1;
    const sparsePlusExtra = Object.assign([1, , 3], { extra: 2 });
    const hiddenFnObj = Object.defineProperty({ value: 1 }, 'secret', {
      value: () => {},
      enumerable: false,
    });
    const hiddenDataObj = Object.defineProperty({ value: 1 }, 'hidden', {
      value: 2,
      enumerable: false,
    });
    let getterCalls = 0;
    const objAccessor = Object.defineProperty({ value: 1 }, 'computed', {
      get: () => {
        getterCalls += 1;
        return 1;
      },
      enumerable: true,
    });
    const arrEnumAccessor = Object.defineProperty([0], 0, {
      get: () => {
        getterCalls += 1;
        return 1;
      },
      enumerable: true,
    });
    const arrHiddenAccessor = Object.defineProperty([0], 0, {
      get: () => {
        getterCalls += 1;
        return 1;
      },
      enumerable: false,
    });
    const arrHiddenIndex = Object.defineProperty([1], 0, { value: 1, enumerable: false });

    expectInvalidValue(() => provider.provide(KEY, { value: Number.NaN }));
    expectInvalidValue(() => provider.provide(KEY, { value: Number.POSITIVE_INFINITY }));
    expectInvalidValue(() => provider.provide(KEY, { value: Number.NEGATIVE_INFINITY }));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, [symbolKey]: () => {} } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: new SubArray(1, 2) } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: symbolArray } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: extraPropArray } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: sparseArray } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: sparsePlusExtra } as any));
    expectInvalidValue(() => provider.provide(KEY, hiddenFnObj as any));
    expectInvalidValue(() => provider.provide(KEY, hiddenDataObj as any));
    expectInvalidValue(() => provider.provide(KEY, objAccessor as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: arrEnumAccessor } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: arrHiddenAccessor } as any));
    expectInvalidValue(() => provider.provide(KEY, { value: 1, items: arrHiddenIndex } as any));
    expect(getterCalls).toBe(0);

    // Valid finite numbers, plain arrays, and nested records still succeed.
    provider.provide(KEY, { value: 0, list: [1, -0, 3.14, null, 'ok', { nested: true }] } as any);
    provider.subscribe(KEY);
    sys.__setExecPhase('callback');

    expectInvalidValue(() => provider.update(KEY, { value: Number.NaN }));
    expectInvalidValue(() =>
      provider.update(KEY, { value: 1, list: [Number.POSITIVE_INFINITY] } as any)
    );
    expectInvalidValue(() => provider.update(KEY, { value: 1, [symbolKey]: 'hidden' } as any));
    expectInvalidValue(() => provider.update(KEY, { value: 1, list: new SubArray(1) } as any));
    expectInvalidValue(() => provider.update(KEY, hiddenFnObj as any));
    expectInvalidValue(() => provider.update(KEY, objAccessor as any));
    expectInvalidValue(() => provider.update(KEY, { value: 1, list: arrEnumAccessor } as any));
    expect(getterCalls).toBe(0);

    provider.dispose();
  });

  it('CTX-MOD-V0-1500: consumer can rebind to a new provider via tree change', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const providerAToken = { id: 'provider-A' };
    const providerBToken = { id: 'provider-B' };
    const consumerToken = { id: 'consumer' };

    parentMap.set(consumerToken, providerAToken);

    const sysA = createSysCaps();
    const sysB = createSysCaps();
    const sysC = createSysCaps();
    sysA.__setExecPhase('setup');
    sysB.__setExecPhase('setup');
    sysC.__setExecPhase('setup');

    const providerA = new ContextModuleImpl(
      makeCaps({ sys: sysA, instanceToken: providerAToken, getParent }) as any,
      'proto-provider-A'
    );
    const providerB = new ContextModuleImpl(
      makeCaps({ sys: sysB, instanceToken: providerBToken, getParent }) as any,
      'proto-provider-B'
    );
    const consumer = new ContextModuleImpl(
      makeCaps({ sys: sysC, instanceToken: consumerToken, getParent }) as any,
      'proto-consumer'
    );

    providerA.provide(KEY, { value: 1 });
    providerB.provide(KEY, { value: 10 });

    consumer.subscribe(KEY);

    // runtime read from provider A
    sysC.__setExecPhase('callback');
    expect(consumer.read(KEY).value).toBe(1);

    // rebind to provider B
    parentMap.set(consumerToken, providerBToken);
    expect(consumer.read(KEY).value).toBe(10);
  });

  it('CTX-MOD-V0-1520: internal scope resolution returns nearest provider identity', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;
    const outerToken = { id: 'outer' };
    const innerToken = { id: 'inner' };
    const consumerToken = { id: 'consumer' };
    parentMap.set(innerToken, outerToken);
    parentMap.set(consumerToken, innerToken);

    const outer = new ContextModuleImpl(
      makeCaps({ instanceToken: outerToken, getParent }) as any,
      'proto-outer'
    );
    const inner = new ContextModuleImpl(
      makeCaps({ instanceToken: innerToken, getParent }) as any,
      'proto-inner'
    );
    const consumer = new ContextModuleImpl(
      makeCaps({ instanceToken: consumerToken, getParent }) as any,
      'proto-consumer'
    );
    outer.provide(KEY, { value: 1 });
    inner.provide(KEY, { value: 2 });

    expect(consumer.resolveScope(KEY)).toBe(innerToken);
    expect(consumer.resolveScope(KEY, innerToken)).toBe(innerToken);
    expect(consumer.resolveScope(KEY)).not.toEqual({ value: 2 });
  });

  it('CTX-MOD-V0-1600: provider removal leads to disconnected reads', () => {
    const parentMap = new Map<any, any>();
    const getParent = (i: unknown) => parentMap.get(i) ?? null;

    const providerToken = { id: 'provider' };
    const consumerToken = { id: 'consumer' };
    const optionalToken = { id: 'consumer-optional' };
    parentMap.set(consumerToken, providerToken);
    parentMap.set(optionalToken, providerToken);

    const sysP = createSysCaps();
    const sysC = createSysCaps();
    sysP.__setExecPhase('setup');
    sysC.__setExecPhase('setup');

    const provider = new ContextModuleImpl(
      makeCaps({ sys: sysP, instanceToken: providerToken, getParent }) as any,
      'proto-provider'
    );
    const consumer = new ContextModuleImpl(
      makeCaps({ sys: sysC, instanceToken: consumerToken, getParent }) as any,
      'proto-consumer'
    );
    const consumerOptional = new ContextModuleImpl(
      makeCaps({ sys: sysC, instanceToken: optionalToken, getParent }) as any,
      'proto-consumer-optional'
    );

    provider.provide(KEY, { value: 1 });
    consumer.subscribe(KEY);
    consumerOptional.trySubscribe(KEY);

    sysC.__setExecPhase('callback');
    expect(consumer.read(KEY).value).toBe(1);

    // detach: no provider in ancestry
    parentMap.set(consumerToken, null);
    parentMap.set(optionalToken, null);

    expect(() => consumer.read(KEY)).toThrow(/provider/i);

    expect(consumerOptional.tryRead(KEY)).toBe(null);
  });
});
