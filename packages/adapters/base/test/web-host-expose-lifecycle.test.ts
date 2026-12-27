import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import {
  beginDirectionalClickContact,
  observeDirectionalPointerUp,
  suppressDirectionalClick,
} from '../src/gestures/web-move-click-arbitration';
import { createScopedExposesReader } from '../src/host/exposes';
import { createAdapterHost, createWebHostSession } from '../src/host/adapter-host';
import {
  createWebPointerContactWriter,
  observeWebPointerContact,
  type WebPointerContact,
} from '../src/events/pointer-contact';
import {
  KEYBOARD_PRESS_OWNER,
  retainNativeKeyboardReset,
} from '../src/events/keyboard-press-owner';

const disposers: Array<() => void> = [];

afterEach(() => {
  while (disposers.length) disposers.pop()!();
  vi.restoreAllMocks();
});

describe('web host events and expose lifecycle', () => {
  it('suppresses nested directional clicks across multiple targets without overwriting prior target consumption', () => {
    const outer = document.createElement('div');
    const inner = document.createElement('div');
    const unrelated = document.createElement('div');
    outer.append(inner);
    document.body.append(outer, unrelated);
    disposers.push(
      () => outer.remove(),
      () => unrelated.remove()
    );

    const down = new PointerEvent('pointerdown', {
      bubbles: true,
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
      isPrimary: true,
    });
    const up = new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
      isPrimary: true,
    });

    beginDirectionalClickContact(inner, down);
    beginDirectionalClickContact(outer, down);
    observeDirectionalPointerUp(inner, up);
    observeDirectionalPointerUp(outer, up);

    const click = new PointerEvent('click', {
      bubbles: true,
      detail: 1,
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
    });

    // Inner root route, outer root route, then inner global route all inspect the same click event.
    expect(suppressDirectionalClick(inner, click)).toBe(true);
    expect(suppressDirectionalClick(outer, click)).toBe(true);
    expect(suppressDirectionalClick(inner, click)).toBe(true);
    expect(suppressDirectionalClick(unrelated, click)).toBe(false);
  });

  it('keeps root receiver and callable identity when an exposed method returns this / registry record', () => {
    const invoke = vi.fn((fn: () => void) => fn());
    const reader = createScopedExposesReader(() => invoke);

    function getSelf(this: Record<string, unknown>) {
      return this;
    }
    function readTag(this: { tag: string }) {
      return this.tag;
    }

    const firstRaw = { tag: 'v1', getSelf, readTag };
    const firstSnap = reader.read(firstRaw) as typeof firstRaw;
    const returnedSelf = firstSnap.getSelf() as typeof firstRaw;

    expect(returnedSelf.readTag).toBe(firstSnap.readTag);
    expect(returnedSelf.readTag()).toBe('v1');

    const secondRaw = { tag: 'v2', getSelf, readTag };
    reader.read(secondRaw);

    // The held callable on the returned registry projection must still bind to the latest root snapshot.
    expect(returnedSelf.readTag()).toBe('v2');
  });

  it('projects and revokes cross-realm plain objects returned through exposes', () => {
    const invoke = vi.fn((fn: () => void) => fn());
    const reader = createScopedExposesReader(() => invoke);
    const foreign = vm.runInNewContext('({ ping: () => "pong", nested: { run: () => 42 } })') as {
      ping(): string;
      nested: { run(): number };
    };

    const snap = reader.read({ remote: foreign }) as { remote: typeof foreign };
    expect(snap.remote).not.toBe(foreign);
    expect(snap.remote.ping()).toBe('pong');
    expect(snap.remote.nested.run()).toBe(42);
    expect(invoke).toHaveBeenCalledTimes(2);

    reader.invalidate();
    expect(() => snap.remote.ping()).toThrow(/terminal disposal/);
    expect(() => snap.remote.nested.run()).toThrow(/terminal disposal/);
  });

  it('runs all createWebHostSession afterUnmount cleanup steps even when router.dispose throws', async () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-web-host-teardown',
      setup() {},
    });
    const routerError = new Error('router dispose failed');
    const calls: string[] = [];

    const session = createWebHostSession({
      proto,
      schedule: (task) => task(),
      rawPropsSource: { get: () => ({}) },
      wiring: {
        onRuntimeReady: () => {},
        afterUnmount: () => {
          calls.push('wiring');
        },
      } as any,
      eventGate: {
        disable: () => {},
        dispose: () => {
          calls.push('eventGate');
        },
      },
      router: {
        dispose: () => {
          calls.push('router');
          throw routerError;
        },
      },
      onCommit: (_children, signal) => signal?.done(),
      onAfterUnmount: () => {
        calls.push('onAfterUnmount');
      },
      initialMount: 'manual',
    });

    await expect(session.dispose()).rejects.toBe(routerError);
    expect(calls).toEqual(['wiring', 'eventGate', 'router', 'onAfterUnmount']);
  });

  it('runs afterUnmount when runtime session dispose fails synchronously via onUnmountBegin', async () => {
    const unmountError = new Error('sync unmount begin failure');
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-sync-dispose-cleanup',
      setup() {},
    });
    const afterUnmount = vi.fn();

    const host = createAdapterHost(
      proto,
      {
        getRawProps: () => ({}),
        schedule: (task) => task(),
        commit: (_children, signal) => signal?.done(),
      },
      {
        onUnmountBegin: () => {
          throw unmountError;
        },
        afterUnmount,
      },
      { initialMount: 'manual' }
    );

    await host.mount();
    await expect(host.dispose()).rejects.toBe(unmountError);
    expect(afterUnmount).toHaveBeenCalledOnce();
  });

  it('snapshots sample and listeners across reentrant pointer-contact publish', () => {
    const host = document.createElement('div');
    const writer = createWebPointerContactWriter(host);

    const seenB: WebPointerContact['reason'][] = [];
    const seenC: WebPointerContact['reason'][] = [];
    const seenD: WebPointerContact['reason'][] = [];

    const base: WebPointerContact = {
      active: true,
      session: 1,
      x: 0.5,
      y: 0.5,
      deltaX: 0,
      deltaY: 0,
      reason: 'down',
    };

    let subC!: { dispose(): void };
    let reentered = false;
    const subA = observeWebPointerContact(host, (sample) => {
      if (sample.reason === 'down' && !reentered) {
        reentered = true;
        subC.dispose();
        const subD = observeWebPointerContact(host, (s) => seenD.push(s.reason));
        disposers.push(() => subD.dispose());
        writer.publish({ ...base, reason: 'move' });
      }
    });
    const subB = observeWebPointerContact(host, (sample) => seenB.push(sample.reason));
    subC = observeWebPointerContact(host, (sample) => seenC.push(sample.reason));
    disposers.push(
      () => subA.dispose(),
      () => subB.dispose(),
      () => subC.dispose()
    );

    writer.publish(base);

    expect(seenB).toEqual(['move', 'down']);
    expect(seenC).toEqual([]);
    expect(seenD).toEqual(['move']);
  });

  it('stops stale outer pointer publication after reentrant writer replacement', () => {
    const host = document.createElement('div');
    const writer = createWebPointerContactWriter(host);
    const seenLater: WebPointerContact['reason'][] = [];
    const base: WebPointerContact = {
      active: true,
      session: 1,
      x: 0.5,
      y: 0.5,
      deltaX: 0,
      deltaY: 0,
      reason: 'down',
    };
    let replaced = false;
    const first = observeWebPointerContact(host, (sample) => {
      if (sample.reason === 'down' && !replaced) {
        replaced = true;
        createWebPointerContactWriter(host);
      }
    });
    const later = observeWebPointerContact(host, (sample) => seenLater.push(sample.reason));
    disposers.push(
      () => first.dispose(),
      () => later.dispose()
    );

    writer.publish(base);

    expect(seenLater).toEqual(['replaced']);
  });

  it('makes retainNativeKeyboardReset release idempotent so double release cannot drop another owner', () => {
    class FakeWindow extends EventTarget {
      EventTarget = EventTarget;
    }
    const fakeView = new FakeWindow() as unknown as Window;
    const el1 = { ownerDocument: { defaultView: fakeView } } as unknown as HTMLElement;
    const el2 = { ownerDocument: { defaultView: fakeView } } as unknown as HTMLElement;

    const release1 = retainNativeKeyboardReset(fakeView, el1);
    const release2 = retainNativeKeyboardReset(fakeView, el2);
    expect(release1).toBeDefined();
    expect(release2).toBeDefined();

    // Releasing the first handle twice must not decrement the second handle's refcount.
    release1!();
    release1!();

    const ev1 = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as KeyboardEvent & {
      [KEYBOARD_PRESS_OWNER]?: object;
    };
    ev1[KEYBOARD_PRESS_OWNER] = {};
    fakeView.dispatchEvent(ev1);
    expect(ev1[KEYBOARD_PRESS_OWNER]).toBeUndefined();

    release2!();

    const ev2 = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as KeyboardEvent & {
      [KEYBOARD_PRESS_OWNER]?: object;
    };
    const marker = {};
    ev2[KEYBOARD_PRESS_OWNER] = marker;
    fakeView.dispatchEvent(ev2);
    expect(ev2[KEYBOARD_PRESS_OWNER]).toBe(marker);
  });
});
