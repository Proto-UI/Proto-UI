import { describe, it, expect, vi } from 'vitest';
import { PresenceModuleImpl } from '../src/impl';
import { PRESENCE_HOST_BRIDGE_CAP } from '../src/caps';

describe('PresenceModuleImpl', () => {
  const createImpl = (bridge?: {
    mount?: () => void | Promise<void>;
    unmount?: (options?: { immediate?: boolean }) => void | Promise<void>;
  }) => {
    const caps = {
      has: (cap: any) => cap === PRESENCE_HOST_BRIDGE_CAP,
      get: (cap: any) => {
        if (cap === PRESENCE_HOST_BRIDGE_CAP) {
          return { mount: () => {}, unmount: () => {}, ...bridge };
        }
        return undefined;
      },
      onChange: () => () => {},
    };
    return new PresenceModuleImpl(caps as any);
  };

  it('starts as absent', () => {
    const impl = createImpl();
    expect(impl.createHandle().getPhase()).toBe('absent');
  });

  it('enter transitions absent -> mounting -> present', async () => {
    const mount = vi.fn();
    const impl = createImpl({ mount });
    const handle = impl.createHandle();

    const p = impl.awaitMount();
    await handle.setIntent('enter');
    await p;

    expect(mount).toHaveBeenCalledOnce();
    expect(handle.getPhase()).toBe('present');
  });

  it('leave transitions present -> unmounting, confirmed -> absent', async () => {
    const unmount = vi.fn();
    const impl = createImpl({ unmount });
    const handle = impl.createHandle();

    await handle.setIntent('enter');
    expect(handle.getPhase()).toBe('present');

    const p = impl.awaitUnmount();
    handle.setIntent('leave');
    expect(handle.getPhase()).toBe('unmounting');

    await handle.setIntent('leave');
    await p;

    expect(unmount).toHaveBeenCalledOnce();
    expect(handle.getPhase()).toBe('absent');
  });

  it('rapid interrupt unmounting -> enter cancels unmount', async () => {
    const mount = vi.fn();
    const unmount = vi.fn();
    const impl = createImpl({ mount, unmount });
    const handle = impl.createHandle();

    await handle.setIntent('enter');
    handle.setIntent('leave');
    expect(handle.getPhase()).toBe('unmounting');

    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('present');
    expect(unmount).not.toHaveBeenCalled();
    // Stage-1 unmounting reversal must not issue an extra mount.
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it('ignores stale unmount completion after enter cancels pending unmount', async () => {
    const resolveUnmountRef: { current?: () => void } = {};
    const mount = vi.fn();
    const unmount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveUnmountRef.current = resolve;
        })
    );
    const impl = createImpl({ mount, unmount });
    const handle = impl.createHandle();

    await handle.setIntent('enter');
    handle.setIntent('leave');
    const unmountGate = impl.awaitUnmount();
    handle.setIntent('leave');

    expect(handle.getPhase()).toBe('unmounting');
    expect(unmount).toHaveBeenCalledOnce();

    // Reverse while unmount promise is pending.
    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('present');
    await unmountGate;

    // Initial enter + reverse-enter while pending unmount.
    expect(mount).toHaveBeenCalledTimes(2);

    // Late completion of the canceled unmount must be ignored.
    resolveUnmountRef.current?.();
    await Promise.resolve();
    expect(handle.getPhase()).toBe('present');
  });

  it('leave from absent resolves any pending mount and subsequent awaitMount returns undefined', async () => {
    const impl = createImpl();
    const handle = impl.createHandle();

    const p = impl.awaitMount();
    expect(p).toBeInstanceOf(Promise);

    await handle.setIntent('leave');
    await p;

    // Subsequent awaitMount should not block since mount was already resolved
    expect(impl.awaitMount()).toBeUndefined();
    expect(handle.getPhase()).toBe('absent');
  });

  it('immediate policy detaches from absent and completes present -> absent in one intent', async () => {
    const unmount = vi.fn();
    const impl = createImpl({ unmount });
    const handle = impl.createHandle({ mode: 'immediate' });

    handle.setIntent('leave');
    expect(unmount).toHaveBeenLastCalledWith({ immediate: true });

    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('present');
    handle.setIntent('leave');

    expect(handle.getPhase()).toBe('absent');
    expect(unmount).toHaveBeenCalledTimes(2);
    expect(unmount).toHaveBeenLastCalledWith({ immediate: true });
  });

  it('handles async mounting -> leave -> enter reversal without dropping enter or clobbering phase', async () => {
    const mountResolvers: Array<() => void> = [];
    const unmountResolvers: Array<() => void> = [];
    const mount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          mountResolvers.push(resolve);
        })
    );
    const unmount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          unmountResolvers.push(resolve);
        })
    );
    const impl = createImpl({ mount, unmount });
    const handle = impl.createHandle();

    const mountGate = impl.awaitMount();
    let mountGateSettled = false;
    mountGate?.then(() => {
      mountGateSettled = true;
    });

    // 1. Start async mount (M1)
    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('mounting');
    expect(mount).toHaveBeenCalledTimes(1);

    // 2. Reverse to leave before M1 settles -> starts async unmount (U1)
    handle.setIntent('leave');
    expect(handle.getPhase()).toBe('unmounting');
    expect(unmount).toHaveBeenCalledTimes(1);

    // 3. Reverse back to enter before U1 settles -> starts async mount (M2)
    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('mounting');
    expect(mount).toHaveBeenCalledTimes(2);

    // Stale M1 and U1 settling must not clobber mounting phase or resolve mountGate early.
    mountResolvers[0]!();
    unmountResolvers[0]!();
    await Promise.resolve();
    await Promise.resolve();
    expect(handle.getPhase()).toBe('mounting');
    expect(mountGateSettled).toBe(false);

    // Active M2 settling completes transition to present and resolves mountGate.
    mountResolvers[1]!();
    await mountGate;
    expect(mountGateSettled).toBe(true);
    expect(handle.getPhase()).toBe('present');
  });

  it('handles symmetric async unmounting -> enter -> leave reversal cleanly', async () => {
    const mountResolvers: Array<() => void> = [];
    const unmountResolvers: Array<() => void> = [];
    let asyncMount = false;
    const mount = vi.fn(() => {
      if (!asyncMount) return;
      return new Promise<void>((resolve) => {
        mountResolvers.push(resolve);
      });
    });
    const unmount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          unmountResolvers.push(resolve);
        })
    );
    const impl = createImpl({ mount, unmount });
    const handle = impl.createHandle();

    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('present');

    // Stage 1 + Stage 2 leave -> pending U1
    handle.setIntent('leave');
    handle.setIntent('leave');
    expect(handle.getPhase()).toBe('unmounting');
    expect(unmount).toHaveBeenCalledTimes(1);

    // Reverse to async enter (M1) while U1 is pending
    asyncMount = true;
    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('mounting');
    expect(mount).toHaveBeenCalledTimes(2);

    // Duplicate enter while M1 is pending must not prematurely flip to present.
    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('mounting');
    expect(mount).toHaveBeenCalledTimes(2);

    // Reverse back to leave (U2) before M1 settles
    handle.setIntent('leave');
    expect(handle.getPhase()).toBe('unmounting');
    expect(unmount).toHaveBeenCalledTimes(2);

    // Stale U1 and M1 settling must not clobber unmounting phase.
    unmountResolvers[0]!();
    mountResolvers[0]!();
    await Promise.resolve();
    await Promise.resolve();
    expect(handle.getPhase()).toBe('unmounting');

    // Active U2 settling transitions to absent and resets mountResolved.
    unmountResolvers[1]!();
    await Promise.resolve();
    await Promise.resolve();
    expect(handle.getPhase()).toBe('absent');
    expect(impl.awaitMount()).toBeInstanceOf(Promise);
  });

  it('forceUnmount resets mountResolved so subsequent awaitMount waits for the next enter', async () => {
    const impl = createImpl();
    const handle = impl.createHandle();

    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('present');

    impl.forceUnmount();
    expect(handle.getPhase()).toBe('absent');

    const nextMount = impl.awaitMount();
    expect(nextMount).toBeInstanceOf(Promise);

    let resolved = false;
    nextMount!.then(() => {
      resolved = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);

    handle.setIntent('enter');
    await nextMount;
    expect(resolved).toBe(true);
    expect(handle.getPhase()).toBe('present');
  });

  it('leave during mounting notifies lifecycleDriver.requestUnmount and beforeUnmounts', () => {
    let resolveMount: (() => void) | undefined;
    const mount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveMount = resolve;
        })
    );
    const unmount = vi.fn();
    const driver = { requestMount: vi.fn(), requestUnmount: vi.fn() };
    const impl = createImpl({ mount, unmount });
    impl.setLifecycleDriver(driver);
    const handle = impl.createHandle();

    const onBeforeUnmount = vi.fn();
    handle.onBeforeUnmount(onBeforeUnmount);

    handle.setIntent('enter');
    expect(handle.getPhase()).toBe('mounting');
    expect(driver.requestMount).toHaveBeenCalledTimes(1);

    handle.setIntent('leave');
    expect(onBeforeUnmount).toHaveBeenCalledTimes(1);
    expect(driver.requestUnmount).toHaveBeenCalledTimes(1);
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(handle.getPhase()).toBe('absent');

    resolveMount?.();
  });

  it('snapshots beforeMount/beforeUnmount callbacks and tolerates non-Promise thenables', async () => {
    const impl = createImpl();
    const handle = impl.createHandle();
    const order: string[] = [];

    let offFirst: (() => void) | undefined;
    offFirst = handle.onBeforeMount(() => {
      order.push('first');
      offFirst?.();
      return {
        then: (_onFulfilled?: () => void, onRejected?: (reason: unknown) => void) => {
          onRejected?.(new Error('non-promise thenable rejection'));
        },
      } as unknown as Promise<void>;
    });
    handle.onBeforeMount(() => {
      order.push('second');
    });

    expect(() => handle.setIntent('enter')).not.toThrow();
    await Promise.resolve();
    expect(order).toEqual(['first', 'second']);
  });
});
