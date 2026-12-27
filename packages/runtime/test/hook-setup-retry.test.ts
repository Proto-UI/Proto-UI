import { describe, expect, it } from 'vitest';
import { defineAsHook, defineHook, definePrototype } from '@proto.ui/core';
import { createRuntimeSession } from '../src/instance/session';

const makeImmediateHost = (name: string) => ({
  prototypeName: name,
  getRawProps: () => ({}),
  commit: (_children: unknown, signal?: { done(): void }) => signal?.done(),
  schedule: (fn: () => void) => fn(),
});

describe('defineAsHook and defineHook recovery after failed initial setup()', () => {
  it('retries setup() after a caught failure and reuses the completed state thereafter', async () => {
    let failAsHookOnce = true;
    let asHookSetups = 0;
    const useRecoverableAsHook = defineAsHook({
      name: 'recoverable-ashook',
      setup(def) {
        asHookSetups += 1;
        if (failAsHookOnce) {
          failAsHookOnce = false;
          throw new Error('transient-ashook');
        }
        def.state.bool('ok', true);
      },
      projectHandle(res: any) {
        return { ok: res.getState('ok').get() };
      },
    });

    let failConfigOnce = true;
    let configSetups = 0;
    let configCalls = 0;
    let configuredWithoutSetup = false;
    const useRecoverableConfigHook = defineHook<any, Record<string, unknown>, {}, { tag: string }>({
      name: 'recoverable-config-hook',
      mode: 'configurable',
      setup(_def, _opts, api) {
        configSetups += 1;
        if (failConfigOnce) {
          failConfigOnce = false;
          throw new Error('transient-config');
        }
        api.store.ready = true;
        api.store.tags = [];
      },
      configure(api, opts) {
        configCalls += 1;
        if (!api.store.ready) {
          configuredWithoutSetup = true;
          return;
        }
        (api.store.tags as string[]).push(opts.tag);
      },
    });

    let firstSuccessHandle: unknown;
    let reusedHandle: unknown;
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'hook-retry-recovery',
      setup() {
        expect(() => useRecoverableAsHook()).toThrow('transient-ashook');
        firstSuccessHandle = useRecoverableAsHook();
        reusedHandle = useRecoverableAsHook();

        expect(() => useRecoverableConfigHook({ tag: 'bad' })).toThrow('transient-config');
        useRecoverableConfigHook({ tag: 'first' });
        useRecoverableConfigHook({ tag: 'second' });
        return (r) => 'ok';
      },
    });

    const session = createRuntimeSession(proto, makeImmediateHost(proto.name));
    await session.mount();
    try {
      expect(asHookSetups).toBe(2);
      expect(firstSuccessHandle).toEqual({ ok: true });
      expect(reusedHandle).toEqual({ ok: true });

      expect(configSetups).toBe(2);
      expect(configCalls).toBe(2);
      expect(configuredWithoutSetup).toBe(false);
    } finally {
      await session.dispose();
    }
  });

  it('retries projection after a caught failure without caching the incomplete handle', async () => {
    let projections = 0;
    let setups = 0;
    const useProjected = defineAsHook({
      name: 'recoverable-ashook-projection',
      setup(def) {
        setups++;
        def.state.bool('ok', true);
      },
      projectHandle(result: any) {
        projections++;
        if (projections === 1) throw new Error('transient-projection');
        return { ok: result.getState('ok').get() };
      },
    });
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'hook-projection-retry-recovery',
      setup() {
        expect(() => useProjected()).toThrow('transient-projection');
        expect(useProjected()).toEqual({ ok: true });
        expect(useProjected()).toEqual({ ok: true });
        return (r) => 'ok';
      },
    });
    const session = createRuntimeSession(proto, makeImmediateHost(proto.name));
    await session.mount();
    try {
      expect(setups).toBe(2);
      expect(projections).toBe(2);
    } finally {
      await session.dispose();
    }
  });
});
