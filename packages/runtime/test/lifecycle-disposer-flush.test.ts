import { describe, expect, it, vi } from 'vitest';
import {
  defineAsHook,
  definePrototype,
  HOST_ELEMENT_CAP,
  type OverlayHandle,
  type Prototype,
} from '@proto.ui/core';
import { asAccessible, asOverlay } from '@proto.ui/hooks';
import { defineModule, SYS_CAP, type SystemCaps } from '@proto.ui/module-base';
import { A11Y_PROJECT_CAP } from '@proto.ui/module-a11y';
import type { EventPort } from '@proto.ui/module-event';
import { OVERLAY_GLOBAL_MOUNT_CAP } from '@proto.ui/module-overlay';
import { RULE_META_COLOR_SCHEME_SOURCE_CAP, RULE_META_GET_CAP } from '@proto.ui/module-rule-meta';
import type { PropsBaseType } from '@proto.ui/types';
import { createRuntimeSession, type RuntimeHost } from '../src';
import { CallbackScope } from '../src/instance/execute/callback-scope';
import { RuntimeModuleOrchestrator } from '../src/orchestrator/module-orchestrator';

function createSyncHost<P extends PropsBaseType = PropsBaseType>(
  prototypeName: string,
  extra?: Partial<RuntimeHost<P>>
): RuntimeHost<P> {
  return {
    prototypeName,
    getRawProps: () => ({}) as any,
    commit(_children, signal) {
      signal?.done();
    },
    schedule(task) {
      task();
    },
    ...extra,
  };
}

describe('runtime lifecycle, disposer, and flush invariants (R1-R4)', () => {
  it('R1: asHook event disposers remove root and global registrations from EventKernel', async () => {
    const onRoot = vi.fn();
    const onGlobal = vi.fn();
    let disposedCount = 0;

    const asEvents = defineAsHook({
      name: 'asDisposedEvents',
      setup(def) {
        def.event.on('pointer.enter', onRoot);
        def.event.onGlobal('key.down', onGlobal);
      },
    });

    const P: Prototype = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'x-r1-ashook-event-disposers',
      setup() {
        const res = asEvents();
        const eventDisposers = res.disposers?.event ?? [];
        disposedCount = eventDisposers.length;
        for (const dispose of eventDisposers) dispose();
        // Idempotent re-disposal during setup must also succeed.
        for (const dispose of eventDisposers) dispose();
        return (r) => 'ok';
      },
    });

    // Deliberately omit EVENT_ROOT_TARGET_CAP and EVENT_GLOBAL_TARGET_CAP:
    // if global registration leaked into EventKernel, mount() throws
    // "[Event] global target unavailable during bind()."
    const session = createRuntimeSession(P, createSyncHost(P.name));
    const eventPort = session.caps.getPort<EventPort>('event')!;

    expect(disposedCount).toBe(2);
    expect(eventPort.getDiagnostics?.()).toEqual([]);
    await expect(session.mount()).resolves.toBeUndefined();
    await session.dispose();
  });

  it('R2a: sys.deferAfterCallback outside callback scope runs immediately and drains nested tasks', () => {
    let sys!: SystemCaps;
    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'r2a-outside-callback', getPhase: () => 'unknown' },
      [
        defineModule({
          name: 'probe',
          resourceOwnership: 'instance',
          create: ({ caps }) => {
            sys = caps.get(SYS_CAP);
            return { name: 'probe', scope: 'instance', facade: {}, hooks: {} };
          },
        }),
      ]
    );

    const log: string[] = [];
    sys.deferAfterCallback!(() => {
      log.push('first:start');
      sys.deferAfterCallback!(() => {
        log.push('nested');
      });
      log.push('first:end');
    });

    expect(log).toEqual(['first:start', 'first:end', 'nested']);
    hub.dispose();
  });

  it('R2a: re-wiring OVERLAY_GLOBAL_MOUNT_CAP outside callback reconciles immediately', async () => {
    let overlay!: OverlayHandle<PropsBaseType>;
    const content = document.createElement('div');
    const mountA = { mount: vi.fn(), unmount: vi.fn() };
    const mountB = { mount: vi.fn(), unmount: vi.fn() };

    const P = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'x-r2a-overlay-rewire',
      setup(def) {
        overlay = asOverlay<PropsBaseType>();
        overlay.configure({ defaultOpen: true, portal: true, closeOnEscape: false });
        def.lifecycle.onMounted(() => {
          overlay.registerContent(content);
        });
        return (r) => 'ok';
      },
    });

    const session = createRuntimeSession(
      P,
      createSyncHost(P.name, {
        onRuntimeReady(wiring) {
          wiring.attach('overlay', [
            [HOST_ELEMENT_CAP, content],
            [OVERLAY_GLOBAL_MOUNT_CAP, mountA],
          ]);
        },
      })
    );

    await session.mount();
    expect(mountA.mount).toHaveBeenCalledTimes(1);
    expect(mountB.mount).toHaveBeenCalledTimes(0);

    // Re-wire outside any callback scope: must unmount A and mount B immediately,
    // without stranding reconciliation until a future invokeInCallbackScope.
    session.caps.getWiring().attach('overlay', [
      [HOST_ELEMENT_CAP, content],
      [OVERLAY_GLOBAL_MOUNT_CAP, mountB],
    ]);

    expect(mountA.unmount).toHaveBeenCalledTimes(1);
    expect(mountB.mount).toHaveBeenCalledTimes(1);
    await session.dispose();
  });

  it('R2b: __flushAfterCallbackTasks isolates per-task errors and runs remaining sibling and nested tasks', () => {
    let sys!: SystemCaps;
    let phase: 'setup' | 'render' | 'callback' | 'unknown' = 'unknown';
    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'r2b-sibling-isolation', getPhase: () => phase },
      [
        defineModule({
          name: 'probe',
          resourceOwnership: 'instance',
          create: ({ caps }) => {
            sys = caps.get(SYS_CAP);
            return { name: 'probe', scope: 'instance', facade: {}, hooks: {} };
          },
        }),
      ]
    );
    const scope = new CallbackScope(
      () => phase,
      (next) => {
        phase = next;
      },
      hub
    );

    const firstError = new Error('deferred-0-failed');
    const log: string[] = [];

    expect(() =>
      scope.runNoSync({} as any, () => {
        sys.deferAfterCallback!(() => {
          log.push('task-0');
          throw firstError;
        });
        sys.deferAfterCallback!(() => {
          log.push('task-1');
          sys.deferAfterCallback!(() => {
            log.push('task-2-nested');
          });
        });
        sys.deferAfterCallback!(() => {
          log.push('task-3');
          throw new Error('deferred-3-failed');
        });
      })
    ).toThrow(firstError);

    expect(log).toEqual(['task-0', 'task-1', 'task-3', 'task-2-nested']);

    // Also preserve falsy first errors (e.g. null).
    const falsyLog: string[] = [];
    let caught: unknown = Symbol('unset');
    try {
      scope.runNoSync({} as any, () => {
        sys.deferAfterCallback!(() => {
          falsyLog.push('falsy-0');
          throw null;
        });
        sys.deferAfterCallback!(() => {
          falsyLog.push('falsy-1');
          throw new Error('later');
        });
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeNull();
    expect(falsyLog).toEqual(['falsy-0', 'falsy-1']);
    hub.dispose();
  });

  it('R2c: CallbackScope preserves primary callback error when deferred flush also throws, while still running sibling deferred tasks', () => {
    let sys!: SystemCaps;
    let phase: 'setup' | 'render' | 'callback' | 'unknown' = 'unknown';
    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'r2c-primary-error-preserved', getPhase: () => phase },
      [
        defineModule({
          name: 'probe',
          resourceOwnership: 'instance',
          create: ({ caps }) => {
            sys = caps.get(SYS_CAP);
            return { name: 'probe', scope: 'instance', facade: {}, hooks: {} };
          },
        }),
      ]
    );
    const scope = new CallbackScope(
      () => phase,
      (next) => {
        phase = next;
      },
      hub
    );

    const authorError = new Error('author-error');
    const deferredError = new Error('deferred-error');
    const siblingRan = vi.fn();

    expect(() =>
      scope.runNoSync({} as any, () => {
        sys.deferAfterCallback!(() => {
          throw deferredError;
        });
        sys.deferAfterCallback!(siblingRan);
        throw authorError;
      })
    ).toThrow(authorError);
    expect(siblingRan).toHaveBeenCalledTimes(1);

    // Also preserve falsy primary callback errors (e.g. null).
    const falsySibling = vi.fn();
    let caught: unknown = Symbol('unset');
    try {
      scope.runNoSync({} as any, () => {
        sys.deferAfterCallback!(() => {
          throw deferredError;
        });
        sys.deferAfterCallback!(falsySibling);
        throw null;
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeNull();
    expect(falsySibling).toHaveBeenCalledTimes(1);
    hub.dispose();
  });

  it('R3: setProtoPhase and setInstancePhase notify remaining modules when an earlier module throws', async () => {
    const protoErr = new Error('proto-unmounted-fail');
    const instanceErr = new Error('instance-disposing-fail');
    const laterProto = vi.fn();
    const laterInstance = vi.fn();

    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'r3-phase-isolation', getPhase: () => 'unknown' },
      [
        defineModule({
          name: 'a',
          resourceOwnership: 'instance',
          create: () => ({
            name: 'a',
            scope: 'instance',
            facade: {},
            hooks: {
              onProtoPhase(phase) {
                if (phase === 'unmounted') throw protoErr;
              },
              onInstancePhase(phase) {
                if (phase === 'disposing') throw instanceErr;
              },
            },
          }),
        }),
        defineModule({
          name: 'b',
          deps: ['a'],
          resourceOwnership: 'instance',
          create: () => ({
            name: 'b',
            scope: 'instance',
            facade: {},
            hooks: {
              onProtoPhase: laterProto,
              onInstancePhase: laterInstance,
            },
          }),
        }),
      ]
    );

    expect(() => hub.setInstancePhase('disposing')).toThrow(instanceErr);
    expect(laterInstance).toHaveBeenCalledWith('disposing');

    expect(() => hub.setProtoPhase('unmounted')).toThrow(protoErr);
    expect(laterProto).toHaveBeenCalledWith('unmounted');
    hub.dispose();

    // Integration check via session.dispose(): rule-meta throws in onInstancePhase('disposing'),
    // yet later module (a11y) still receives onInstancePhase('disposing') and disposes its projector
    // before onBeforeDispose runs.
    const metaUnsubErr = new Error('rule-meta-unsubscribe-failed');
    const projectorDispose = vi.fn();
    let projectorDisposedBeforeHook = false;
    const getter = (key: string) => (key === 'colorScheme' ? 'dark' : undefined);

    const P = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'button' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'inline-block',
            vue3: 'inline-block',
            vue2: 'inline-block',
            'web-components': 'inline-block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'x-r3-session-dispose-phase-isolation',
      setup(def) {
        asAccessible().role('button');
        def.rule({
          when: (w: any) => w.meta('colorScheme').eq('dark'),
          intent: (i: any) => i.feedback.style.use({ kind: 'tw', tokens: ['bg-black'] }),
        });
        def.lifecycle.onBeforeDispose(() => {
          projectorDisposedBeforeHook = projectorDispose.mock.calls.length === 1;
        });
        return (r) => 'ok';
      },
    });

    const session = createRuntimeSession(
      P,
      createSyncHost(P.name, {
        onRuntimeReady(wiring) {
          wiring.attach('rule-meta', [
            [RULE_META_GET_CAP, getter],
            [
              RULE_META_COLOR_SCHEME_SOURCE_CAP,
              {
                getter,
                subscribe: () => () => {
                  throw metaUnsubErr;
                },
              },
            ],
          ]);
          wiring.attach('a11y', [
            [
              A11Y_PROJECT_CAP,
              Object.assign(() => {}, {
                dispose: projectorDispose,
              }),
            ],
          ]);
        },
      })
    );

    await session.mount();
    await expect(session.dispose()).rejects.toBe(metaUnsubErr);
    expect(projectorDispose).toHaveBeenCalledTimes(1);
    expect(projectorDisposedBeforeHook).toBe(true);
  });

  it('R4: controller.applyRawProps is a no-op during instancePhase === disposing', async () => {
    const watched = vi.fn();
    let session!: ReturnType<typeof createRuntimeSession<{ count: number }>>;
    let propsDuringBeforeDispose: number | undefined;

    const P = definePrototype<{ count: number }>({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-r4-apply-raw-props-disposing',
      setup(def) {
        def.props.define({ count: { type: 'number', default: 1 } });
        def.props.watch(['count'], (_run, next) => {
          watched(next.count);
        });
        def.lifecycle.onBeforeDispose((run) => {
          expect(session.instancePhase).toBe('disposing');
          session.controller.applyRawProps({ count: 99 });
          propsDuringBeforeDispose = run.props.get().count;
        });
        return (r) => 'ok';
      },
    });

    session = createRuntimeSession(
      P,
      createSyncHost(P.name, { getRawProps: () => ({ count: 1 }) })
    );
    await session.mount();
    expect(watched).not.toHaveBeenCalled();

    await session.dispose();
    expect(watched).not.toHaveBeenCalled();
    expect(propsDuringBeforeDispose).toBe(1);
  });
});
