import { describe, expect, it } from 'vitest';
import type {
  ModuleFacade,
  RunHandle,
  ScrollAxisSnapshot,
  ScrollSurfaceRequest,
  ScrollSurfaceSnapshot,
} from '@proto.ui/core';
import type { AuthoringScroll } from '@proto.ui/core/internal';
import { CapsVault, SYS_CAP, type ModuleDeps, type SystemCaps } from '@proto.ui/module-base';
import type { AnatomyPort } from '@proto.ui/module-anatomy';
import type { ContextPort } from '@proto.ui/module-context';
import { createStateModule, type StatePort } from '@proto.ui/module-state';
import {
  SCROLL_SURFACE_HOST_CAP,
  createScrollModule,
  type ScrollSurfaceHost,
  type ScrollSurfaceHostAttachment,
} from '../src';

type TestSystemCaps = SystemCaps & {
  phase: 'setup' | 'callback';
};

function createSystemCaps(): TestSystemCaps {
  let phase: 'setup' | 'callback' = 'setup';
  const run = { update() {} } as RunHandle<Record<string, unknown>>;
  return {
    execPhase: () => phase,
    domain: () => (phase === 'setup' ? 'setup' : 'runtime'),
    protoPhase: () => 'mounted',
    instancePhase: () => 'alive',
    mountPhase: () => 'mounted',
    isDisposed: () => false,
    ensureNotDisposed() {},
    ensureExecPhase(_operation, expected) {
      const values = Array.isArray(expected) ? expected : [expected];
      if (!values.includes(phase)) throw new Error('illegal phase');
    },
    ensureSetup() {
      if (phase !== 'setup') throw new Error('illegal phase');
    },
    ensureRuntime() {
      if (phase === 'setup') throw new Error('illegal phase');
    },
    ensureCallback() {
      if (phase !== 'callback') throw new Error('illegal phase');
    },
    getCallbackCtx: () => (phase === 'callback' ? run : undefined),
    deferAfterCallback: (task) => task(),
    get phase() {
      return phase;
    },
    set phase(value: 'setup' | 'callback') {
      phase = value;
    },
  } as TestSystemCaps;
}

const AT_START: ScrollAxisSnapshot = Object.freeze({
  position: 0,
  visibleRatio: 0.25,
  canScrollBefore: false,
  canScrollAfter: true,
  atEnd: false,
});

const AT_END: ScrollAxisSnapshot = Object.freeze({
  position: 1,
  visibleRatio: 0.25,
  canScrollBefore: true,
  canScrollAfter: false,
  atEnd: true,
});

function snapshot(
  state: ScrollSurfaceSnapshot['endFollow']['state'],
  requestStatus: ScrollSurfaceSnapshot['endFollow']['requestStatus']
): ScrollSurfaceSnapshot {
  return Object.freeze({
    axes: 'vertical',
    horizontal: Object.freeze({ ...AT_START, visibleRatio: 1, canScrollAfter: false, atEnd: true }),
    vertical: state === 'following' ? AT_END : AT_START,
    scrolling: false,
    projection: 'system',
    endFollow: Object.freeze({ state, requestStatus }),
  });
}

function createHarness(
  withHost = true,
  initialFacts?: ScrollSurfaceSnapshot,
  onDispose?: () => void
) {
  const sys = createSystemCaps();
  const vault = new CapsVault();
  const connections: ScrollSurfaceHostAttachment[] = [];
  const requests: ScrollSurfaceRequest[] = [];
  let disposed = 0;
  vault.attachBase([[SYS_CAP, sys]]);
  const host: ScrollSurfaceHost = {
    support: Object.freeze({ system: true, composed: false }),
    attach(connection) {
      connections.push(connection);
      let current = connection;
      initialFacts && connection.onFacts(initialFacts);
      return {
        update(next) {
          current = next;
          connections.push(current);
        },
        request(request) {
          requests.push(request);
        },
        dispose() {
          disposed += 1;
          onDispose?.();
        },
      };
    },
  };
  if (withHost) vault.attach([[SCROLL_SURFACE_HOST_CAP, host]]);

  const emptyDeps: ModuleDeps = {
    requireFacade() {
      throw new Error('unused');
    },
    requirePort() {
      throw new Error('unused');
    },
    tryFacade: () => undefined,
    tryPort: () => undefined,
  };
  const state = createStateModule({
    init: { prototypeName: 'x-scroll-fake-host', declarations: [] },
    caps: vault,
    deps: emptyDeps,
  });
  // createModule returns the privilege-bearing port, which StateModule intentionally omits publicly.
  const statePort = (state as unknown as { readonly port: StatePort }).port;
  const facades: Record<string, ModuleFacade> = { state: state.facade };
  const ports: Record<string, unknown> = {
    state: statePort,
    anatomy: {} as AnatomyPort,
    context: {} as ContextPort,
  };
  const deps: ModuleDeps = {
    requireFacade<T extends ModuleFacade>(name: string): T {
      const facade = facades[name];
      if (!facade) throw new Error(`missing facade ${name}`);
      return facade as T;
    },
    requirePort<T>(name: string): T {
      if (!(name in ports)) throw new Error(`missing port ${name}`);
      return ports[name] as T;
    },
    tryFacade<T extends ModuleFacade>(name: string): T | undefined {
      return facades[name] as T | undefined;
    },
    tryPort<T>(name: string): T | undefined {
      return ports[name] as T | undefined;
    },
  };
  const module = createScrollModule({
    init: { prototypeName: 'x-scroll-fake-host', declarations: [] },
    caps: vault,
    deps,
  });
  const surface = module.facade.getSurface();
  surface.configure({
    axes: 'vertical',
    projection: 'system',
    endFollow: { mode: 'while-at-end', axis: 'vertical' },
  });
  return { sys, vault, module, surface, connections, requests, getDisposed: () => disposed };
}

describe('module-scroll: fake host contract', () => {
  it('keeps a single-axis projection preference across axis changes and resolves it on the host', () => {
    for (const projection of [undefined, 'auto', 'system', 'composed'] as const) {
      const h = createHarness();
      const api = h.module.facade as unknown as AuthoringScroll;
      // This test observes the host attachment rather than reading authoring fact tokens.
      const wrapFact: Parameters<AuthoringScroll['declare']>[1] = () => ({}) as never;
      api.declare({ mode: 'horizontal', projection }, wrapFact, () => undefined);
      h.module.hooks.onMountPhase?.('mounted', 1);
      expect(h.connections.at(-1)).toMatchObject({
        config: { axes: 'horizontal', projection: projection ?? 'system' },
        projection: 'system',
      });
      api.follow('vertical', false);
      expect(h.connections.at(-1)).toMatchObject({
        config: { axes: 'vertical', projection: projection ?? 'system' },
        projection: 'system',
      });
      h.module.hooks.dispose?.();
    }
  });

  it('queues semantic pause in attachment order and rejects absent or retired host support', () => {
    const h = createHarness(false);
    expect(h.surface.pauseFollowing()).toEqual({ kind: 'rejected', reason: 'not-mounted' });
    const commands: string[] = [];
    h.vault.attach([
      [
        SCROLL_SURFACE_HOST_CAP,
        {
          support: { system: true, composed: false },
          attach(connection) {
            connection.onFacts(snapshot('pending', 'pending'));
            return {
              update() {},
              dispose() {},
              request(request) {
                commands.push(request.kind);
              },
              pauseFollowing() {
                commands.push('pause');
                connection.onFacts(snapshot('paused', 'rejected'));
                return true;
              },
            };
          },
        } satisfies ScrollSurfaceHost,
      ],
    ]);
    h.surface.endFollow.state.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'pending') return;
      expect(h.surface.request({ kind: 'to-end', axis: 'vertical' })).toEqual({ kind: 'queued' });
      expect(h.surface.pauseFollowing()).toEqual({ kind: 'queued' });
    });
    h.module.hooks.onMountPhase?.('mounted', 1);
    expect(commands).toEqual(['to-end', 'pause']);
    expect(h.surface.endFollow.state.get()).toBe('paused');
    h.sys.phase = 'callback';
    h.surface.sync({ axes: 'horizontal' });
    expect(h.surface.pauseFollowing()).toEqual({ kind: 'rejected', reason: 'unavailable' });
    expect(commands).toEqual(['to-end', 'pause']);
    h.module.hooks.onMountPhase?.('detached', 1);
    expect(h.surface.pauseFollowing()).toEqual({ kind: 'rejected', reason: 'not-mounted' });
    expect(commands).toEqual(['to-end', 'pause']);
    const unsupported = createHarness();
    unsupported.module.hooks.onMountPhase?.('mounted', 1);
    expect(unsupported.surface.pauseFollowing()).toEqual({
      kind: 'rejected',
      reason: 'unavailable',
    });
  });

  it('synchronizes only axes in a live callback and leaves observed facts to the host', () => {
    const h = createHarness();
    expect(() => h.surface.sync({ axes: 'horizontal' })).toThrow(/illegal phase/);
    h.module.hooks.onMountPhase?.('mounted', 1);
    h.sys.phase = 'callback';
    expect(() => h.surface.configure({ axes: 'horizontal' })).toThrow(/illegal phase/);
    h.surface.sync({ axes: 'horizontal' });
    expect(h.connections).toHaveLength(2);
    expect(h.connections[1].config).toEqual({
      axes: 'horizontal',
      projection: 'system',
      requireProjection: undefined,
      endFollow: { mode: 'while-at-end', axis: 'vertical' },
      anchor: { mode: 'off' },
    });
    expect(h.surface.axes.get()).toBe('vertical');
    h.connections[1].onFacts({ ...snapshot('off', 'idle'), axes: 'horizontal' });
    expect(h.surface.axes.get()).toBe('horizontal');
    h.surface.sync({});
    h.surface.sync({ axes: 'horizontal' });
    expect(h.connections).toHaveLength(2);
    expect(() => h.surface.sync({ axes: 'diagonal' as any })).toThrow(/sync axes/);
  });

  it('records detached axis changes without updating retired leases or accepting stale facts', () => {
    const h = createHarness();
    h.module.hooks.onMountPhase?.('mounted', 1);
    h.sys.phase = 'callback';
    h.module.hooks.onMountPhase?.('detached', 1);
    h.surface.sync({ axes: 'horizontal' });
    expect(h.connections).toHaveLength(1);
    h.connections[0].onFacts(snapshot('following', 'applied'));
    expect(h.surface.projection.get()).toBe('unresolved');
    h.module.hooks.onMountPhase?.('mounted', 2);
    expect(h.connections[1].config.axes).toBe('horizontal');
    expect(h.getDisposed()).toBe(1);
  });

  it('retains an axis change made synchronously while initial host facts are delivered', () => {
    const h = createHarness(true, snapshot('following', 'applied'));
    h.surface.vertical.position.watch((_run, event) => {
      if (event.type === 'next') h.surface.sync({ axes: 'horizontal' });
    });
    h.sys.phase = 'callback';
    h.module.hooks.onMountPhase?.('mounted', 1);
    expect(h.connections.map((connection) => connection.config.axes)).toEqual([
      'vertical',
      'horizontal',
    ]);
    expect(h.getDisposed()).toBe(0);
  });

  it('projects fake-host facts and routes the semantic request without host geometry', () => {
    const harness = createHarness();
    harness.module.hooks.onMountPhase?.('mounted', 1);
    const connection = harness.connections[0];
    expect(connection.config.endFollow).toEqual({ mode: 'while-at-end', axis: 'vertical' });

    harness.sys.phase = 'callback';
    connection.onFacts(snapshot('following', 'applied'));

    expect(harness.surface.vertical.atEnd.get()).toBe(true);
    expect(harness.surface.endFollow.state.get()).toBe('following');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('applied');
    expect(Object.keys(harness.surface)).not.toEqual(
      expect.arrayContaining(['target', 'controller', 'offset', 'extent'])
    );

    harness.surface.request({ kind: 'to-end', axis: 'vertical' });
    expect(harness.requests).toEqual([{ kind: 'to-end', axis: 'vertical' }]);
  });

  it('ignores stale fake-host facts after replacement and disposes the old lease', () => {
    const harness = createHarness();
    harness.module.hooks.onMountPhase?.('mounted', 1);
    const first = harness.connections[0];
    harness.module.hooks.onMountPhase?.('detached', 1);
    harness.module.hooks.onMountPhase?.('mounted', 2);
    const replacement = harness.connections[1];
    expect(harness.getDisposed()).toBe(1);

    harness.sys.phase = 'callback';
    replacement.onFacts(snapshot('following', 'applied'));
    first.onFacts(snapshot('paused', 'rejected'));

    expect(harness.surface.endFollow.state.get()).toBe('following');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('applied');
    expect(harness.surface.vertical.atEnd.get()).toBe(true);
  });

  it('invalidates an in-progress snapshot when its watcher replaces the host capability', () => {
    const harness = createHarness();
    harness.module.hooks.onMountPhase?.('mounted', 1);
    const connection = harness.connections[0];
    const replacementHost: ScrollSurfaceHost = {
      support: Object.freeze({ system: true, composed: false }),
      attach() {
        return {
          update() {},
          request() {},
          dispose() {},
        };
      },
    };
    let replaced = false;
    harness.surface.endFollow.state.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'pending' || replaced) return;
      replaced = true;
      harness.vault.resetAttached();
      harness.vault.attach([[SCROLL_SURFACE_HOST_CAP, replacementHost]]);
    });
    harness.sys.phase = 'callback';

    connection.onFacts(snapshot('pending', 'pending'));

    expect(harness.getDisposed()).toBe(1);
    expect(harness.surface.projection.get()).toBe('system');
    expect(harness.surface.endFollow.state.get()).toBe('off');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('idle');
  });

  it('preserves the latest nested host outcome during snapshot application', () => {
    const harness = createHarness();
    harness.module.hooks.onMountPhase?.('mounted', 1);
    const connection = harness.connections[0];
    let interrupted = false;
    harness.surface.endFollow.state.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'pending' || interrupted) return;
      interrupted = true;
      harness.surface.request({ kind: 'by', axis: 'vertical', delta: -0.1 });
      connection.onFacts(snapshot('paused', 'rejected'));
    });
    harness.sys.phase = 'callback';

    connection.onFacts(snapshot('pending', 'pending'));

    expect(harness.surface.endFollow.state.get()).toBe('paused');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('rejected');
  });

  it('invalidates an in-progress snapshot when its watcher detaches the surface', () => {
    const harness = createHarness();
    harness.module.hooks.onMountPhase?.('mounted', 1);
    const connection = harness.connections[0];
    let detached = false;
    harness.surface.endFollow.state.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'pending' || detached) return;
      detached = true;
      harness.module.hooks.onMountPhase?.('detached', 1);
    });
    harness.sys.phase = 'callback';

    connection.onFacts(snapshot('pending', 'pending'));

    expect(harness.surface.projection.get()).toBe('unresolved');
    expect(harness.surface.endFollow.state.get()).toBe('off');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('idle');
  });

  it('replays a request emitted by an initial fact watcher after the host lease attaches', () => {
    const harness = createHarness(true, snapshot('pending', 'pending'));
    let requested = false;
    harness.surface.endFollow.state.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'pending' || requested) return;
      requested = true;
      harness.surface.request({ kind: 'by', axis: 'vertical', delta: -0.1 });
    });

    harness.module.hooks.onMountPhase?.('mounted', 1);

    expect(harness.requests).toEqual([{ kind: 'by', axis: 'vertical', delta: -0.1 }]);
  });

  it('queues a projection watcher to-end request before attaching an off-policy host', () => {
    const harness = createHarness(true, snapshot('off', 'idle'));
    harness.surface.configure({ endFollow: { mode: 'off' } });
    harness.surface.projection.watch((_run, event) => {
      if (event.type === 'next' && event.next === 'system') {
        harness.surface.request({ kind: 'to-end', axis: 'vertical' });
      }
    });

    harness.module.hooks.onMountPhase?.('mounted', 1);

    expect(harness.requests).toEqual([{ kind: 'to-end', axis: 'vertical' }]);
    expect(harness.connections).toHaveLength(1);
  });

  it('drains reentrant attach requests in order within the same lease epoch', () => {
    const harness = createHarness(false);
    const requests: ScrollSurfaceRequest[] = [];
    const host: ScrollSurfaceHost = {
      support: Object.freeze({ system: true, composed: false }),
      attach() {
        return {
          update() {},
          dispose() {},
          request(request) {
            requests.push(request);
            if (request.kind === 'to-end') {
              harness.surface.request({ kind: 'page', axis: 'vertical', direction: 'before' });
            }
          },
        };
      },
    };
    harness.vault.attach([[SCROLL_SURFACE_HOST_CAP, host]]);
    harness.surface.projection.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'system') return;
      harness.surface.request({ kind: 'to-end', axis: 'vertical' });
      harness.surface.request({ kind: 'by', axis: 'vertical', delta: -10 });
    });

    harness.module.hooks.onMountPhase?.('mounted', 1);

    expect(requests.map((request) => request.kind)).toEqual(['to-end', 'by', 'page']);
  });

  it('rejects to-end when no current host lease can apply it', () => {
    const harness = createHarness(false);
    harness.module.hooks.onMountPhase?.('mounted', 1);
    harness.sys.phase = 'callback';

    harness.surface.request({ kind: 'to-end', axis: 'vertical' });

    expect(harness.surface.endFollow.requestStatus.get()).toBe('rejected');
  });
  it('does not overwrite replacement facts from a stale no-host reset', () => {
    const harness = createHarness();
    harness.module.hooks.onMountPhase?.('mounted', 1);
    const replacementHost: ScrollSurfaceHost = {
      support: Object.freeze({ system: true, composed: false }),
      attach(connection) {
        connection.onFacts(snapshot('following', 'applied'));
        return {
          update() {},
          request() {},
          dispose() {},
        };
      },
    };
    let replaced = false;
    harness.surface.projection.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'unresolved' || replaced) return;
      replaced = true;
      harness.vault.attach([[SCROLL_SURFACE_HOST_CAP, replacementHost]]);
    });
    harness.sys.phase = 'callback';

    harness.vault.resetAttached();

    expect(harness.surface.projection.get()).toBe('system');
    expect(harness.surface.endFollow.state.get()).toBe('following');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('applied');
  });

  it('does not attach a host after a projection watcher detaches the surface', () => {
    const harness = createHarness();
    harness.surface.projection.watch((_run, event) => {
      if (event.type === 'next' && event.next === 'system') {
        harness.module.hooks.onMountPhase?.('detached', 1);
      }
    });

    harness.module.hooks.onMountPhase?.('mounted', 1);

    expect(harness.connections).toHaveLength(0);
    expect(harness.surface.projection.get()).toBe('unresolved');
    expect(harness.surface.endFollow.state.get()).toBe('off');
  });

  it('does not attach twice when disposing an old lease installs a replacement host', () => {
    let replaced = false;
    let replacementAttachments = 0;
    const replacementHost: ScrollSurfaceHost = {
      support: Object.freeze({ system: true, composed: false }),
      attach(connection) {
        replacementAttachments++;
        connection.onFacts(snapshot('following', 'applied'));
        return { update() {}, request() {}, dispose() {} };
      },
    };
    const harness = createHarness(true, snapshot('following', 'applied'), () => {
      if (replaced) return;
      replaced = true;
      harness.vault.attach([[SCROLL_SURFACE_HOST_CAP, replacementHost]]);
    });
    harness.module.hooks.onMountPhase?.('mounted', 1);

    harness.vault.resetAttached();

    expect(harness.getDisposed()).toBe(1);
    expect(replacementAttachments).toBe(1);
    expect(harness.surface.endFollow.state.get()).toBe('following');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('applied');
  });

  it('does not overwrite new lease facts when a disconnect watcher remounts the surface', () => {
    const harness = createHarness(true, snapshot('following', 'applied'));
    harness.module.hooks.onMountPhase?.('mounted', 1);
    let remounted = false;
    harness.surface.projection.watch((_run, event) => {
      if (event.type !== 'next' || event.next !== 'unresolved' || remounted) return;
      remounted = true;
      harness.module.hooks.onMountPhase?.('mounted', 2);
    });

    harness.module.hooks.onMountPhase?.('detached', 1);

    expect(harness.connections).toHaveLength(2);
    expect(harness.getDisposed()).toBe(1);
    expect(harness.surface.projection.get()).toBe('system');
    expect(harness.surface.endFollow.state.get()).toBe('following');
    expect(harness.surface.endFollow.requestStatus.get()).toBe('applied');
  });
});
