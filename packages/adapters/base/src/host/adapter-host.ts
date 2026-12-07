import type { InstanceAssociations, Prototype } from '@proto.ui/core';
import type { PropsBaseType } from '@proto.ui/types';
import {
  createRuntimeSession,
  type CommitSignal,
  type RuntimeCheckpoint,
  type RuntimeHost,
  type RuntimeLifecycleEvent,
  type RuntimeSession,
} from '@proto.ui/runtime';
import type { createHostWiring } from '../wiring/host-wiring';

export type AdapterHostHooks<P extends PropsBaseType> = {
  onRuntimeReady?: RuntimeHost<P>['onRuntimeReady'];
  onUnmountBegin?: RuntimeHost<P>['onUnmountBegin'];
  afterUnmount?: () => void;
};

export type AdapterHostInput<P extends PropsBaseType> = Pick<
  RuntimeHost<P>,
  | 'commit'
  | 'schedule'
  | 'scheduleDelay'
  | 'getRawProps'
  | 'getInstanceAssociations'
  | 'onLifecycleCheckpoint'
  | 'onLifecycleEvent'
  | 'presenceLifecycle'
  | 'viewOperations'
>;

export type AdapterHostOptions = {
  /** Existing adapters stay eager; detached owners opt into manual first mount. */
  initialMount?: 'eager' | 'manual';
};

export type AdapterHostSession<P extends PropsBaseType> = {
  controller: RuntimeSession<P>['controller'];
  mount(): Promise<void>;
  unmount(): Promise<void>;
  dispose(): Promise<void>;
  viewIntent: RuntimeSession<P>['viewIntent'];
  caps: RuntimeSession<P>['caps'];
  invokeInCallbackScope: RuntimeSession<P>['invokeInCallbackScope'];
  kernel: RuntimeSession<P>['kernel'];
};

export function createAdapterHost<P extends PropsBaseType>(
  proto: Prototype<P>,
  host: AdapterHostInput<P>,
  hooks: AdapterHostHooks<P> = {},
  options: AdapterHostOptions = {}
): AdapterHostSession<P> {
  let disposePromise: Promise<void> | null = null;
  let afterUnmountDone = false;

  const finishAfterUnmount = () => {
    if (afterUnmountDone) return;
    afterUnmountDone = true;
    hooks.afterUnmount?.();
  };

  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: host.getRawProps,
    getInstanceAssociations: host.getInstanceAssociations,
    commit: host.commit,
    schedule: host.schedule,
    scheduleDelay: host.scheduleDelay ?? defaultScheduleDelay,
    onLifecycleCheckpoint: host.onLifecycleCheckpoint,
    onLifecycleEvent: host.onLifecycleEvent,
    presenceLifecycle: host.presenceLifecycle,
    viewOperations: host.viewOperations,
    onRuntimeReady: hooks.onRuntimeReady,
    onUnmountBegin: hooks.onUnmountBegin,
  });
  if (options.initialMount !== 'manual') void session.mount();

  return {
    controller: session.controller,
    viewIntent: session.viewIntent,
    caps: session.caps,
    invokeInCallbackScope: session.invokeInCallbackScope,
    kernel: session.kernel,
    mount: () => session.mount(),
    unmount: () => session.unmount(),
    dispose() {
      if (disposePromise) return disposePromise;
      let resolveDispose!: () => void;
      let rejectDispose!: (error: unknown) => void;
      // Publish the sole completion before Runtime or Adapter cleanup can
      // synchronously reenter. Returning a fresh resolved Promise here would
      // falsely report success before the original disposal has completed.
      disposePromise = new Promise<void>((resolve, reject) => {
        resolveDispose = resolve;
        rejectDispose = reject;
      });
      try {
        const runtimeDispose = Promise.resolve(session.dispose());

        // RuntimeSession deliberately completes the terminal transition
        // synchronously when no unmount callback pass remains outstanding. Keep
        // adapter resource disposal in that same turn so DOM listeners do not
        // outlive their host/test environment by an extra microtask.
        if (session.instancePhase === 'disposed') {
          let afterUnmountFailed = false;
          let afterUnmountError: unknown;
          try {
            finishAfterUnmount();
          } catch (error) {
            afterUnmountFailed = true;
            afterUnmountError = error;
          }
          void runtimeDispose.then(() => {
            if (afterUnmountFailed) rejectDispose(afterUnmountError);
            else resolveDispose();
          }, rejectDispose);
        } else {
          void runtimeDispose.then(
            () => {
              try {
                finishAfterUnmount();
                resolveDispose();
              } catch (error) {
                rejectDispose(error);
              }
            },
            (runtimeError) => {
              try {
                finishAfterUnmount();
              } catch {
                // As in the synchronous terminal path, the initiating Runtime
                // failure remains primary after adapter cleanup was attempted.
              }
              rejectDispose(runtimeError);
            }
          );
        }
      } catch (error) {
        rejectDispose(error);
      }
      return disposePromise;
    },
  };
}

function defaultScheduleDelay(durationMs: number, task: () => void): { cancel(): void } {
  const timer = setTimeout(task, durationMs);
  return {
    cancel() {
      clearTimeout(timer);
    },
  };
}

export function createWebHostSession<Props extends PropsBaseType>(args: {
  proto: Prototype<Props>;
  schedule: (task: () => void) => void;
  rawPropsSource: { get(): Record<string, any> };
  getInstanceAssociations?: () => InstanceAssociations;
  viewOperations?: RuntimeHost<Props>['viewOperations'];
  wiring: ReturnType<typeof createHostWiring>;
  eventGate: {
    disable(): void;
    dispose(): void;
  };
  router: {
    dispose(): void;
  };
  onLifecycleCheckpoint?: (cp: RuntimeCheckpoint) => void;
  onLifecycleEvent?: (event: RuntimeLifecycleEvent) => void;
  onCommit: (
    children: any,
    signal: CommitSignal | null,
    caps: AdapterHostSession<Props>['caps']
  ) => void;
  onAfterUnmount?: () => void;
  initialMount?: 'eager' | 'manual';
}) {
  const {
    proto,
    schedule,
    rawPropsSource,
    wiring,
    eventGate,
    router,
    onLifecycleCheckpoint,
    onLifecycleEvent,
    onCommit,
    onAfterUnmount,
    initialMount,
  } = args;

  let caps: AdapterHostSession<Props>['caps'];
  const session = createAdapterHost(
    proto,
    {
      getRawProps: () => rawPropsSource.get() as Readonly<Props & PropsBaseType>,
      getInstanceAssociations: args.getInstanceAssociations,
      viewOperations: args.viewOperations,
      schedule,
      onLifecycleCheckpoint,
      onLifecycleEvent,
      commit: (children, signal) => {
        eventGate.disable();
        onCommit(children, signal ?? null, caps);
      },
    },
    {
      onRuntimeReady: (wiringApi) => {
        wiring.onRuntimeReady(wiringApi);
      },
      onUnmountBegin: () => {
        eventGate.disable();
      },
      afterUnmount: () => {
        wiring.afterUnmount();
        eventGate.dispose();
        router.dispose();
        onAfterUnmount?.();
      },
    },
    { initialMount: 'manual' }
  );
  caps = session.caps;
  if (initialMount !== 'manual') void session.mount();
  return session;
}

export type WebOverlayLayerOptions<Scheduler> = Readonly<{
  baseZIndex?: number;
  step?: number;
  roleOffsets?: Readonly<Record<string, number>>;
  scheduler?: Scheduler;
}>;

export function resolveOverlayLayerScheduler<Scheduler>(
  overlayLayer: WebOverlayLayerOptions<Scheduler> | undefined,
  createScheduler: (options: {
    baseZIndex?: number;
    step?: number;
    roleOffsets?: Readonly<Record<string, number>>;
  }) => Scheduler,
  sharedScheduler: Scheduler
): Scheduler {
  if (overlayLayer?.scheduler != null) return overlayLayer.scheduler;
  if (
    overlayLayer &&
    (overlayLayer.baseZIndex !== undefined ||
      overlayLayer.step !== undefined ||
      overlayLayer.roleOffsets !== undefined)
  ) {
    return createScheduler({
      baseZIndex: overlayLayer.baseZIndex,
      step: overlayLayer.step,
      roleOffsets: overlayLayer.roleOffsets,
    });
  }
  return sharedScheduler;
}
