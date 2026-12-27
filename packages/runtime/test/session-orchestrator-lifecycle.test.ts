import { describe, expect, it } from 'vitest';
import { createAnatomyFamily, defineAsHook, definePrototype } from '@proto.ui/core';
import { getActiveAsHookContext } from '@proto.ui/core/internal';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
  type AnatomyPort,
} from '@proto.ui/module-anatomy';
import { SYS_CAP } from '@proto.ui/module-base';
import {
  PRESENCE_HOST_BRIDGE_CAP,
  type PresenceFacade,
  type PresenceHandle,
  type PresencePort,
} from '@proto.ui/module-presence';
import { createRuntimeInstance, createRuntimeSession } from '../src';
import { createAsHookStateProjector } from '../src/kernel/as-hook';
import { RuntimeModuleOrchestrator } from '../src/orchestrator/module-orchestrator';

describe('Runtime session orchestrator and as-hook lifecycle', () => {
  it('does not leak unhandled promise rejections on presenceLifecycle=session leave -> enter -> dispose', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    let releaseLeave!: () => void;
    let handle!: PresenceHandle;
    const bindPresence = defineAsHook({
      name: 'rt-test-bind-presence',
      setup() {
        const { facades } = getActiveAsHookContext('rt-test-bind-presence');
        handle = (facades.presence as PresenceFacade).createHandle();
      },
    });
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'rt-presence-leave-enter-dispose',
      setup(def) {
        bindPresence();
        def.lifecycle.onMounted(() => {});
        return (r) => ['ok'];
      },
    });

    try {
      const session = createRuntimeSession(proto, {
        prototypeName: proto.name,
        presenceLifecycle: 'session',
        getRawProps: () => ({}),
        schedule: (fn) => queueMicrotask(fn),
        commit: (_children, signal) => signal?.done(),
        onRuntimeReady: (wiring) => {
          wiring.attach('presence', [
            [
              PRESENCE_HOST_BRIDGE_CAP,
              {
                mount: () => {},
                unmount: () =>
                  new Promise<void>((resolve) => {
                    releaseLeave = resolve;
                  }),
              },
            ],
          ]);
        },
      });

      handle.setIntent('enter');
      await new Promise((r) => setTimeout(r, 0));
      expect(session.mountPhase).toBe('mounted');

      // Start leaving (two-stage deferred leave), reverse with enter (chaining mount onto unmountPending), then dispose.
      handle.setIntent('leave');
      handle.setIntent('leave');
      expect(session.mountPhase).toBe('unmounting');
      handle.setIntent('enter');
      const disposing = session.dispose();
      releaseLeave?.();
      await disposing;
      await new Promise((r) => setTimeout(r, 0));

      expect(session.instancePhase).toBe('disposed');
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('recovers mountPhase to detached when presencePort.awaitUnmount rejects or throws synchronously', async () => {
    for (const mode of ['reject', 'sync-throw'] as const) {
      let unmountBeginCalls = 0;
      let unmountedCalls = 0;
      const proto = definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: `rt-presence-unmount-fail-${mode}`,
        setup(def) {
          def.lifecycle.onUnmounted(() => {
            unmountedCalls += 1;
          });
          return (r) => ['ok'];
        },
      });

      const session = createRuntimeSession(proto, {
        prototypeName: proto.name,
        getRawProps: () => ({}),
        schedule: (fn) => fn(),
        commit: (_children, signal) => signal?.done(),
        onUnmountBegin: () => {
          unmountBeginCalls += 1;
        },
      });

      await session.mount();
      const presencePort = session.caps.getPort<PresencePort>('presence')!;
      presencePort.awaitUnmount = () => {
        if (mode === 'sync-throw') throw new Error('sync-presence-boom');
        return Promise.reject(new Error('async-presence-boom'));
      };

      await expect(session.unmount()).rejects.toThrow(
        mode === 'sync-throw' ? 'sync-presence-boom' : 'async-presence-boom'
      );
      expect(session.mountPhase).toBe('detached');
      expect(unmountBeginCalls).toBe(1);
      expect(unmountedCalls).toBe(1);

      // Session must remain usable and remount cleanly.
      await session.mount();
      expect(session.mountPhase).toBe('mounted');
      await session.dispose();
    }
  });

  it('waits for lifecycle.mounted when concurrent session.mount() arrives during scheduled finishMount', async () => {
    const scheduled: Array<() => void> = [];
    let mountedRan = false;
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'rt-concurrent-mount-schedule',
      setup(def) {
        def.lifecycle.onMounted(() => {
          mountedRan = true;
        });
        return (r) => ['ok'];
      },
    });

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      schedule: (fn) => scheduled.push(fn),
      commit: (_children, signal) => signal?.done(),
    });

    const p1 = session.mount();
    // mountPhase is already 'mounted', but finishMount is still queued in scheduled[].
    expect(session.mountPhase).toBe('mounted');
    expect(mountedRan).toBe(false);

    let p2Settled = false;
    const p2 = session.mount().then(() => {
      p2Settled = true;
    });
    await Promise.resolve();
    expect(p2Settled).toBe(false);
    expect(mountedRan).toBe(false);

    while (scheduled.length) scheduled.shift()!();
    await Promise.all([p1, p2]);
    expect(mountedRan).toBe(true);
    expect(p2Settled).toBe(true);
    await session.dispose();
  });

  it('skips remaining deferred after-callback tasks once orchestrator is disposed', () => {
    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'rt-orchestrator-defer-dispose', getPhase: () => 'callback' },
      []
    );
    const ran: string[] = [];
    let sysRef: any;

    const hubWithProbe = new RuntimeModuleOrchestrator(
      { prototypeName: 'rt-orchestrator-defer-dispose-probe', getPhase: () => 'callback' },
      [
        {
          name: 'probe',
          deps: [],
          create: (ctx: any) => {
            sysRef = ctx.caps.get(SYS_CAP);
            return { hooks: {} };
          },
        } as any,
      ]
    );
    // Access deferAfterCallback via a minimal module receiving SYS_CAP.
    hub.dispose();
    expect(sysRef).toBeDefined();

    hubWithProbe.__setCallbackCtx({}, 1);
    sysRef.deferAfterCallback(() => {
      ran.push('T1');
      hubWithProbe.dispose();
    });
    sysRef.deferAfterCallback(() => {
      ran.push('T2');
    });
    hubWithProbe.__setCallbackCtx(undefined, -1);
    hubWithProbe.__flushAfterCallbackTasks();

    // Post-dispose deferAfterCallback must also be ignored.
    sysRef.deferAfterCallback(() => {
      ran.push('T3');
    });

    expect(ran).toEqual(['T1']);
  });

  it('aggregates beforeDispose errors with unmount errors during session.dispose()', async () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'rt-dispose-error-aggregation',
      setup(def) {
        def.lifecycle.onUnmounted(() => {
          throw new Error('unmount-err');
        });
        def.lifecycle.onBeforeDispose(() => {
          throw new Error('before-dispose-err');
        });
        return (r) => ['ok'];
      },
    });

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      schedule: (fn) => fn(),
      commit: (_children, signal) => signal?.done(),
    });

    await session.mount();
    let caught: unknown;
    try {
      await session.dispose();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AggregateError);
    const messages = (caught as AggregateError).errors.map((e: any) => e?.message);
    expect(messages).toContain('unmount-err');
    expect(messages).toContain('before-dispose-err');
  });

  it('exposes readonly __asHooks trace on frozen prototypes for anatomy required-hook checks and handles cyclic/class state values', async () => {
    const asSample = defineAsHook({
      name: 'as-frozen-sample',
      setup() {},
    });
    const family = createAnatomyFamily('rt-frozen-hook-req', {
      roles: {
        root: {
          cardinality: { min: 1, max: 1 },
          requires: [{ kind: 'hook', name: 'as-frozen-sample' }],
        },
      },
    });
    const frozenProto = Object.freeze(
      definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'rt-frozen-proto',
        setup(def) {
          asSample();
          def.anatomy.claim(family, { role: 'root' });
          return (r) => ['frozen'];
        },
      })
    );
    const frozenMissingHook = Object.freeze(
      definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'rt-frozen-proto-missing',
        setup(def) {
          def.anatomy.claim(family, { role: 'root' });
          return (r) => ['missing'];
        },
      })
    );

    expect(Object.isExtensible(frozenProto)).toBe(false);
    expect(Object.hasOwn(frozenProto, '__asHooks')).toBe(true);

    const mountWithAnatomy = async (proto: typeof frozenProto) => {
      const token = {};
      const session = createRuntimeSession(proto, {
        prototypeName: proto.name,
        getRawProps: () => ({}),
        schedule: (fn) => fn(),
        commit: (_children, signal) => signal?.done(),
        onRuntimeReady: (wiring) => {
          wiring.attach('anatomy', [
            [ANATOMY_INSTANCE_TOKEN_CAP, token],
            [ANATOMY_PARENT_CAP, () => null],
            [ANATOMY_GET_PROTO_CAP, () => proto],
            [ANATOMY_ROOT_TARGET_CAP, () => null],
          ]);
        },
      });
      await session.mount();
      const diags = session.caps.getPort<AnatomyPort>('anatomy')!.getDiagnostics();
      await session.dispose();
      return diags;
    };

    const withHookDiags = await mountWithAnatomy(frozenProto);
    const trace = (frozenProto as any).__asHooks;
    expect(Object.isFrozen(trace)).toBe(true);
    expect(trace).toEqual([
      { name: 'as-frozen-sample', order: 0, privileged: false, mode: 'once' },
    ]);
    const desc = Object.getOwnPropertyDescriptor(frozenProto, '__asHooks');
    expect(desc?.enumerable).toBe(false);
    expect(desc?.configurable).toBe(false);
    expect(desc?.set).toBeUndefined();
    expect(withHookDiags.some((d) => d.code === 'ANATOMY_FAMILY_HOOK_REQUIRED')).toBe(false);

    const missingHookDiags = await mountWithAnatomy(frozenMissingHook);
    expect(missingHookDiags.some((d) => d.code === 'ANATOMY_FAMILY_HOOK_REQUIRED')).toBe(true);

    // Raw frozen literal bypassing definePrototype must still not throw during setup.
    const rawFrozen = Object.freeze({
      name: 'rt-raw-frozen-proto',
      setup() {
        asSample();
        return (r: any) => r.el('div', {}, ['raw']);
      },
    });
    expect(() => {
      const inst = createRuntimeInstance(rawFrozen);
      inst.dispose();
    }).not.toThrow();

    class CustomBox {
      constructor(public readonly label: string) {}
      greet() {
        return `hi:${this.label}`;
      }
    }

    const fakePort: any = {
      createBorrowedHandle: (h: any) => ({
        get: h.get,
        set: h.set,
        setDefault: h.setDefault,
        watch: () => () => {},
      }),
    };
    const project = createAsHookStateProjector(fakePort);

    const cyclic: any = {
      handle: {
        __stateId: 's1',
        get: () => 1,
        set: () => {},
        setDefault: () => {},
      },
      box: new CustomBox('alpha'),
    };
    cyclic.self = cyclic;

    const projected = project(cyclic);
    expect(projected.self).toBe(projected);
    expect(projected.box).toBeInstanceOf(CustomBox);
    expect(projected.box.greet()).toBe('hi:alpha');
    expect(typeof projected.handle.watch).toBe('function');
  });
});
