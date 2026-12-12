import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createRuntimeSession } from '@proto.ui/runtime';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { toastRoot, toastViewport, type ToastRootProps } from '../src/toast';

let sequence = 0;
const mounted: HTMLElement[] = [];

async function flush() {
  for (let tick = 0; tick < 6; tick++) await Promise.resolve();
}

async function fixture(controlled: boolean) {
  const prefix = `toast-chronology-${++sequence}`;
  const Viewport = AdaptToWebComponent(toastViewport, { registerAs: `${prefix}-viewport` });
  const Root = AdaptToWebComponent(toastRoot, { registerAs: `${prefix}-root` });
  const viewport = new Viewport();
  document.body.append(viewport);
  mounted.push(viewport);
  const roots: InstanceType<typeof Root>[] = [];
  for (let index = 0; index < 4; index++) {
    const root = new Root();
    setElementProps(root, controlled ? { open: true, duration: 0 } : { duration: 0 });
    viewport.append(root);
    roots.push(root);
    await flush();
  }
  return { roots, tiers: () => roots.map((root) => root.getExposes().stackTier.get()) };
}

afterEach(() => {
  for (const element of mounted.splice(0)) element.remove();
});

describe('Toast opening chronology', () => {
  it.each([
    ['type', { type: 'success' }],
    ['duration', { duration: 10_000 }],
    ['paused', { paused: true }],
    ['politeness', { politeness: 'assertive' }],
  ] satisfies Array<[string, Partial<ToastRootProps>]>)(
    'keeps an older controlled Toast in place when only %s changes',
    async (_property, patch) => {
      const { roots, tiers } = await fixture(true);
      expect(tiers()).toEqual(['overflow', 'third', 'second', 'front']);

      setElementProps(roots[0], { open: true, duration: 0, ...patch });
      await flush();

      expect(roots.every((root) => root.getExposes().open.get())).toBe(true);
      expect(tiers()).toEqual(['overflow', 'third', 'second', 'front']);
    }
  );

  it('gives a controlled Toast a new position only after it closes and reopens', async () => {
    const { roots, tiers } = await fixture(true);
    expect(tiers()).toEqual(['overflow', 'third', 'second', 'front']);

    setElementProps(roots[0], { open: false, duration: 0 });
    await flush();
    expect(roots[0].getExposes().open.get()).toBe(false);
    expect(tiers().slice(1)).toEqual(['third', 'second', 'front']);

    setElementProps(roots[0], { open: true, duration: 0 });
    await flush();
    expect(tiers()).toEqual(['front', 'overflow', 'third', 'second']);
  });

  it('keeps openToast idempotent while an uncontrolled Toast is already open', async () => {
    const { roots, tiers } = await fixture(false);
    const requests: unknown[] = [];
    roots[0].addEventListener('openChange', (event) =>
      requests.push((event as CustomEvent).detail)
    );

    roots[0].getExposes().openToast();
    await flush();
    expect(tiers()).toEqual(['overflow', 'third', 'second', 'front']);
    expect(requests).toEqual([]);

    roots[0].getExposes().close();
    await flush();
    roots[0].getExposes().openToast();
    await flush();
    expect(tiers()).toEqual(['front', 'overflow', 'third', 'second']);
    expect(requests).toEqual([
      { open: false, reason: 'programmatic' },
      { open: true, reason: 'programmatic' },
    ]);
  });

  it('syncs open and viewport stack state before firing beforeLeave on controlled close', async () => {
    const prefix = `toast-chronology-${++sequence}`;
    const Viewport = AdaptToWebComponent(toastViewport, { registerAs: `${prefix}-viewport` });
    const Root = AdaptToWebComponent(toastRoot, { registerAs: `${prefix}-root` });
    const viewport = new Viewport();
    const root = new Root();
    setElementProps(root, { open: true, duration: 0 });
    viewport.append(root);
    document.body.append(viewport);
    mounted.push(viewport);
    await flush();

    expect(root.getExposes().open.get()).toBe(true);
    expect(root.getExposes().stackIndex.get()).toBe(0);
    expect(viewport.getExposes().hasOpen.get()).toBe(true);

    const observations: Array<{ open: boolean; stackIndex: number; hasOpen: boolean }> = [];
    root.addEventListener('beforeLeave', () => {
      observations.push({
        open: root.getExposes().open.get(),
        stackIndex: root.getExposes().stackIndex.get(),
        hasOpen: viewport.getExposes().hasOpen.get(),
      });
    });

    setElementProps(root, { open: false, duration: 0 });
    await flush();

    expect(observations).toEqual([{ open: false, stackIndex: -1, hasOpen: false }]);
    expect(root.getExposes().open.get()).toBe(false);
    expect(root.getExposes().stackIndex.get()).toBe(-1);
    expect(viewport.getExposes().hasOpen.get()).toBe(false);
  });

  it('syncs open and viewport stack state before firing beforeEnter and avoids mount-leave-unmount bounce on controlled open', async () => {
    const prefix = `toast-chronology-${++sequence}`;
    const lifecycleLog: string[] = [];
    const Viewport = AdaptToWebComponent(toastViewport, { registerAs: `${prefix}-viewport` });
    const Root = AdaptToWebComponent(toastRoot, {
      registerAs: `${prefix}-root`,
      diagnostics: {
        onLifecycleEvent(event) {
          if (event.type === 'mount.phase' && event.phase === 'mounted')
            lifecycleLog.push('mounted');
          if (event.type === 'unmount.done') lifecycleLog.push('unmounted');
        },
      },
    });
    const viewport = new Viewport();
    const root = new Root();
    setElementProps(root, { open: false, duration: 0, enterDuration: 0, leaveDuration: 0 });
    viewport.append(root);
    document.body.append(viewport);
    mounted.push(viewport);
    await flush();

    expect(root.getExposes().open.get()).toBe(false);
    expect(root.getExposes().isPresent.get()).toBe(false);

    const lifecycleEvents: string[] = [];
    const enterObservations: Array<{ open: boolean; stackIndex: number; hasOpen: boolean }> = [];
    for (const type of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      root.addEventListener(type, () => {
        lifecycleEvents.push(type);
        if (type === 'beforeEnter') {
          enterObservations.push({
            open: root.getExposes().open.get(),
            stackIndex: root.getExposes().stackIndex.get(),
            hasOpen: viewport.getExposes().hasOpen.get(),
          });
        }
      });
    }

    setElementProps(root, { open: true, duration: 0, enterDuration: 0, leaveDuration: 0 });
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flush();

    expect(enterObservations).toEqual([{ open: true, stackIndex: 0, hasOpen: true }]);
    expect(lifecycleEvents).toEqual(['beforeEnter', 'afterEnter']);
    expect(lifecycleLog).toEqual(['mounted']);
    expect(root.getExposes().open.get()).toBe(true);
    expect(root.getExposes().isPresent.get()).toBe(true);
    expect(root.getExposes().stackIndex.get()).toBe(0);
    expect(viewport.getExposes().hasOpen.get()).toBe(true);
  });

  it('does not bounce mount -> beforeLeave -> unmount on synchronous presence hosts when controlled open flips false to true', async () => {
    const token = new EventTarget();
    const globalTarget = new EventTarget();
    let rawProps: ToastRootProps = { open: false, duration: 0, enterDuration: 0, leaveDuration: 0 };
    let exposes: Record<string, any> = {};
    const emitted: string[] = [];
    const presenceOps: string[] = [];
    let session!: ReturnType<typeof createRuntimeSession>;
    session = createRuntimeSession(toastRoot, {
      prototypeName: toastRoot.name,
      getRawProps: () => rawProps,
      schedule: (task) => task(),
      scheduleDelay: (_ms, task) => {
        const id = setTimeout(task, 0);
        return { cancel: () => clearTimeout(id) };
      },
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, () => null],
          [ANATOMY_GET_PROTO_CAP, () => toastRoot],
          [ANATOMY_ROOT_TARGET_CAP, () => token],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, () => null],
        ]);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => token],
          [EVENT_GLOBAL_TARGET_CAP, () => globalTarget],
        ]);
        wiring.attach('expose-state', [
          [EXPOSES_RECORD_SINK_CAP, (next: Record<string, any>) => (exposes = next)],
        ]);
        wiring.attach('expose-event', [
          [EXPOSE_EVENT_SINK_CAP, (name: string) => emitted.push(name)],
        ]);
      },
    });
    const unsubscribe = session.viewIntent.subscribe((snapshot) => {
      if (snapshot.present) {
        presenceOps.push('mount');
        void session.mount();
      } else {
        presenceOps.push('unmount');
        void session.unmount();
      }
    });

    try {
      expect(exposes.open.get()).toBe(false);
      expect(presenceOps).toEqual([]);

      rawProps = { open: true, duration: 0, enterDuration: 0, leaveDuration: 0 };
      session.controller.applyRawProps(rawProps);
      await flush();

      expect(presenceOps).toEqual(['mount']);
      expect(emitted).not.toContain('beforeLeave');
      expect(emitted).not.toContain('afterLeave');
      expect(exposes.open.get()).toBe(true);
      expect(exposes.isPresent.get()).toBe(true);
    } finally {
      unsubscribe();
      await session.dispose();
    }
  });
});
