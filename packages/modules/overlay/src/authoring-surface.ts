import {
  delay,
  type AnatomyPartView,
  type DelayTask,
  type FocusEntryHandle,
  type FocusRequestOptions,
  type FocusScopeHandle,
  type OverlayModuleHandle,
  type OverlayPositionPatch,
} from '@proto.ui/core';
import type {
  FocusScopeOptions,
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceOwnerHandle,
  PresenceSample,
} from '@proto.ui/core/authoring';
import { snapshotPresencePresentation } from '@proto.ui/core';
import type {
  CompletionRequest,
  PresentationOutcome,
  PresentationOwnerFrame,
  PresentationReceipt,
} from '@proto.ui/core';
import { getActiveRuntimeDelayContext } from '@proto.ui/core/internal';
import type {
  AuthoringLayer,
  AuthoringLayerHost,
  AuthoringLayerInput as InputVal,
  AuthoringLayerOptions as Options,
} from '@proto.ui/core/internal';
import type { PropsBaseType } from '@proto.ui/types';
import type { OverlayPort } from './types';

type OverlayHost = AuthoringLayerHost & {
  overlay: OverlayModuleHandle<PropsBaseType>;
  port: Pick<
    OverlayPort,
    'setViewActive' | 'markPresenceBound' | 'reconcileViewResourcesAfterCallback'
  >;
};

const defined = <T extends object>(patch: T): T =>
  Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as T;

/**
 * One layer of one prototype instance: what `def.view.overlay`, `positioning`, `boundary`,
 * `focusScope` and `presence` declare together. The owner of `open` decides. A dismissal is a
 * request, and the layer stays open until `open` changes.
 */
export function createOverlaySurface(host: OverlayHost): AuthoringLayer {
  const { def, overlay, port } = host;
  let layered = false;
  let open = false;
  let mounted = false;
  let entered = false;
  let scope: FocusScopeHandle | undefined;
  let entry: FocusEntryHandle | undefined;
  let scopeOptions: FocusScopeOptions | undefined;
  let presence: ReturnType<typeof createPresence> | undefined;
  let presenceOwner: PresenceOwnerHandle | undefined;
  let presenceConfig: {
    duration?: Options<'presence'>['duration'];
    enterDuration?: Options<'presence'>['duration'];
    leaveDuration?: Options<'presence'>['duration'];
    interrupt?: Options<'presence'>['interrupt'];
  } = {};
  const requirePresence = (op: string) => {
    if (!presence) throw new TypeError(`[Authoring] presence.${op} requires view.presence`);
    return presence;
  };

  /** What a module takes in setup as it is, or else through `apply` whenever the handle changes. */
  const given = (input: InputVal<boolean> | undefined, apply: (value: boolean) => void) => {
    if (input === undefined || typeof input === 'boolean') return input;
    host.sync(
      (read) => Boolean(host.resolve(read, input)),
      (next) => apply(next as boolean)
    );
    return undefined;
  };
  const show = (shown: boolean) => {
    if (layered) {
      port.setViewActive(shown);
      if (shown) port.reconcileViewResourcesAfterCallback();
    }
    host.run()?.lifecycle?.setPresent?.(shown);
  };
  const reason = (): FocusRequestOptions['reason'] =>
    scopeOptions?.reason === undefined
      ? 'programmatic'
      : host.resolve(host.read(), scopeOptions.reason);
  /** Moves the focus in once for each opening, as soon as the opened view is mounted. */
  const enter = () => {
    if (!open || !mounted || entered || !scope) return;
    entered = true;
    scope.activate({ reason: reason(), preventScroll: true });
  };
  const joinScope = () => {
    if (!layered || !scopeOptions || !host.focus) return;
    scope = host.focus.getScope();
    if (scopeOptions.entry === 'manual' || scopeOptions.entry === 'container') return;
    // `first` is the first control inside, or the layer itself when it has none.
    // A layer with only plain controls inside still holds the focus.
    scope.configure({ entryFallback: 'entry', emptyPolicy: 'container' });
    entry = host.focus.getEntry();
    entry.configure({ strategy: 'descendant-first', fallback: 'self', disabled: true });
  };
  const setOpen = (next: boolean) => {
    if (open === next) return;
    open = next;
    if (!next) {
      host.withdrawAlignment();
      entered = false;
      entry?.setDisabled(true);
      // The scope hands the focus back before the closing view goes away.
      scope?.deactivate({ reason: reason() });
      overlay.close('controlled.sync');
    } else {
      entry?.setDisabled(false);
      overlay.openOverlay('controlled.sync');
    }
    if (!presence) show(next);
    if (next) enter();
  };

  return {
    overlay(options: Options<'overlay'>) {
      layered = true;
      const portal = given(options.portal, (next) => overlay.setPortal(next)) ?? true;
      overlay.configure({ portal, restore: 'none', entry: 'manual' });
      if (presence) port.markPresenceBound();
      const { family } = options;
      const role = options.anchor ?? options.trigger;
      if (role !== undefined) {
        if (!family || !host.hasRole(family, role))
          throw new TypeError(`[Authoring] view.overlay unknown anatomy role ${String(role)}`);
        const anchor = (part: AnatomyPartView | undefined) =>
          part ? overlay.registerAnchorPart(part) : overlay.registerAnchor(null);
        def.anatomy?.subscribeParts(family, role, (_run, parts) => anchor(parts[0]));
        def.lifecycle.onMounted?.((run) => anchor(run.anatomy.partsOf(family, role)[0]));
      }
      def.lifecycle.onMounted?.((run) => {
        const target = (run as { host?: { get?(): unknown } }).host?.get?.();
        if (target) overlay.registerContent(target);
        mounted = true;
        enter();
      });
      def.lifecycle.onUnmounted(() => {
        mounted = false;
        host.withdrawAlignment();
      });
      joinScope();
      host.sync(
        (read) => Boolean(host.resolve(read, options.open)),
        (next) => setOpen(next as boolean)
      );
    },
    get alignmentHost() {
      return open && mounted ? overlay : undefined;
    },
    positioning(options: Options<'positioning'>) {
      overlay.configure({
        anchored: true,
        strategy: options.strategy ?? 'fixed',
        collisionBoundary: 'clippingAncestors',
      });
      const names = [
        'placement',
        'align',
        'sideOffset',
        'alignOffset',
        'avoidCollisions',
        'collisionPadding',
      ] as const;
      host.sync(
        (read) =>
          Object.fromEntries(
            names
              .filter((name) => options[name] !== undefined)
              .map((name) => [name, host.resolve(read, options[name]!)])
          ),
        (patch) => overlay.updatePosition(patch as OverlayPositionPatch)
      );
    },
    boundary(options: Options<'boundary'>) {
      const inputs = {
        escape: options.closeOnEscape,
        'outside.press': options.closeOnOutsidePress,
        'focus.outside': options.closeOnFocusOutside,
      };
      overlay.requestDismiss((reason) => {
        if (!open || !host.resolve(host.read(), inputs[reason] ?? false)) return;
        // The person went elsewhere, so a focus entry that still waits for this layer ends.
        if (reason !== 'escape' && scope && !scopeOptions?.trap) {
          entered = true;
          scope.deactivate({ reason: reason === 'outside.press' ? 'pointer' : 'programmatic' });
        }
        host.deliver(options.onDismiss, reason);
      });
      overlay.configure({
        closeOnEscape: Boolean(options.closeOnEscape),
        closeOnOutsidePress: Boolean(options.closeOnOutsidePress),
        closeOnFocusOutside: Boolean(options.closeOnFocusOutside),
      });
    },
    focusScope(options: FocusScopeOptions) {
      scopeOptions = options;
      host.focus?.getScope().configure(
        defined({
          entry: options.entry,
          restore: options.restore,
          trap: given(options.trap, (trap) => host.focus?.getScope().setTrap(trap)),
          loop: given(options.loop, (loop) => host.focus?.getScope().setLoop(loop)),
        })
      );
      joinScope();
    },
    presence(options: Options<'presence'>) {
      const reducedMotion = host.preference?.('preference.reducedMotion');
      const declaration = def.feedback?.presence?.owner?.();
      if (declaration) {
        if (options.closed && options.entered) {
          def.feedback?.style?.presence?.(
            snapshotPresencePresentation({
              owner: declaration.ref,
              closed: options.closed,
              entered: options.entered,
              easing: options.easing ?? [0.2, 0, 0, 1],
            })
          );
        }
        const owner = declaration;
        presenceOwner = Object.freeze({
          ref: owner.ref,
          onCompletionRequest(callback: (request: CompletionRequest) => void) {
            owner.onCompletionRequest((_run, request) => callback(request));
          },
          publish(frame: Omit<PresentationOwnerFrame, 'owner'>) {
            const run = host.run();
            if (!run) throw new Error('[Authoring] presence owner requires a live runtime');
            run.feedback.presence.publish(owner.writer, { ...frame, owner: owner.ref });
          },
          settle(outcome: PresentationOutcome) {
            const run = host.run();
            if (run) run.feedback.presence.settle(owner.writer, outcome);
          },
          isCurrent(receipt: PresentationReceipt) {
            const run = host.run();
            return Boolean(run && run.feedback.presence.isCurrent(owner.writer, receipt));
          },
        });
      }
      presenceConfig = {
        ...(options.duration !== undefined ? { duration: options.duration } : {}),
        ...(options.interrupt !== undefined ? { interrupt: options.interrupt } : {}),
      };
      const current = (presence = createPresence(
        options.mode === 'immediate',
        show,
        (phase) =>
          options.onSample && host.deliver(options.onSample, { generation: 0, revision: 0, phase }),
        options.until === 'motion' ? host.motionSettled : undefined
      ));
      if (layered) port.markPresenceBound();
      def.lifecycle.onMounted?.(() => current.mounted(true));
      def.lifecycle.onUnmounted(() => current.mounted(false));
      host.sync(
        (read) => {
          const reduced =
            reducedMotion !== undefined && host.resolve(read, reducedMotion) === 'reduce';
          const durationOf = (input: Options<'presence'>['duration']) => {
            if (input === undefined) return 0;
            const raw = host.resolve(read, input);
            return raw < 0 ? raw : reduced ? 0 : raw;
          };
          const enterDuration = durationOf(presenceConfig.enterDuration ?? presenceConfig.duration);
          const leaveDuration = durationOf(presenceConfig.leaveDuration ?? presenceConfig.duration);
          const interrupt = (
            presenceConfig.interrupt === undefined
              ? 'reverse'
              : host.resolve(read, presenceConfig.interrupt)
          ) as PresenceInterrupt;
          return {
            present: Boolean(host.resolve(read, options.present)),
            enterDuration,
            leaveDuration,
            interrupt,
          };
        },
        (next) => {
          const { present, enterDuration, leaveDuration, interrupt } = next as {
            present: boolean;
            enterDuration: number;
            leaveDuration: number;
            interrupt: PresenceInterrupt;
          };
          current.configure({ enterDuration, leaveDuration, interrupt });
          current.set(present, present ? enterDuration : leaveDuration);
        }
      );
      def.lifecycle.onBeforeDispose(() => current.dispose());
    },
    presenceControl(action) {
      const current = requirePresence(action);
      if (action === 'enter') current.setTarget(true);
      else if (action === 'leave') current.setTarget(false);
      else current.complete();
    },
    presenceConfigure(patch: PresenceConfigurePatch) {
      const current = requirePresence('configure');
      if (patch.duration !== undefined) presenceConfig.duration = patch.duration;
      if (patch.enterDuration !== undefined) presenceConfig.enterDuration = patch.enterDuration;
      if (patch.leaveDuration !== undefined) presenceConfig.leaveDuration = patch.leaveDuration;
      if (patch.interrupt !== undefined) presenceConfig.interrupt = patch.interrupt;
      if (
        typeof patch.duration === 'number' ||
        typeof patch.enterDuration === 'number' ||
        typeof patch.leaveDuration === 'number'
      )
        current.configure({
          ...(typeof patch.duration === 'number'
            ? { enterDuration: patch.duration, leaveDuration: patch.duration }
            : {}),
          ...(typeof patch.enterDuration === 'number'
            ? { enterDuration: patch.enterDuration }
            : {}),
          ...(typeof patch.leaveDuration === 'number'
            ? { leaveDuration: patch.leaveDuration }
            : {}),
        });
      if (typeof patch.interrupt === 'string') current.configure({ interrupt: patch.interrupt });
    },
    presenceInterrupt(mode) {
      const current = requirePresence('interrupt');
      presenceConfig.interrupt = mode;
      if (typeof mode === 'string') current.configure({ interrupt: mode });
    },
    presenceOwner() {
      return presenceOwner;
    },
  };
}

type Phase = PresenceSample['phase'];

/** The host answers outside any callback, so the answer enters one the way a delay does. */
function whenSettled(settled: (done: () => void) => () => void, end: () => void) {
  const context = getActiveRuntimeDelayContext();
  if (!context) throw new Error('[Authoring] a presence phase needs a runtime callback');
  let task: DelayTask | undefined;
  const stop = settled(() => {
    task = context.scheduleDelay(0, end);
  });
  return {
    cancel() {
      stop();
      task?.cancel();
    },
  };
}

/**
 * Keeps a view while it leaves. The view is there before it enters, and it goes `duration`
 * milliseconds after `present` turned false, or when the motion has settled. A new target replaces
 * the one under way.
 */
function createPresence(
  immediate: boolean,
  show: (shown: boolean) => void,
  report: (phase: Phase) => void,
  settled?: (done: () => void) => () => void
) {
  let phase: Phase | undefined;
  let present = false;
  let duration = 0;
  let enterDuration = 0;
  let leaveDuration = 0;
  let interrupt: PresenceInterrupt = 'reverse';
  let pendingWait: { next: boolean; milliseconds: number } | undefined;
  let isMounted = false;
  let unmountQuiet = false;
  let timer: Pick<DelayTask, 'cancel'> | undefined;
  let applying = false;
  let deferredSet: { next: boolean; milliseconds: number } | undefined;
  const cancel = () => {
    timer?.cancel();
    timer = undefined;
  };
  const enterPhase = (next: Phase) => {
    if (phase === next) return;
    phase = next;
    report(next);
  };
  const settle = () => {
    cancel();
    enterPhase(present ? 'present' : 'absent');
    if (!present && !unmountQuiet) show(false);
    if (pendingWait) {
      deferredSet = pendingWait;
      pendingWait = undefined;
    }
  };
  const move = () => {
    cancel();
    if (immediate || !Number.isFinite(duration) || duration < 0) return settle();
    enterPhase(present ? 'mounting' : 'unmounting');
    if (settled) timer = whenSettled(settled, () => guard(settle));
    else timer = delay(duration, () => guard(settle));
  };
  const applySet = (next: boolean, milliseconds: number) => {
    duration = milliseconds;
    if (phase !== undefined && next === present) {
      pendingWait = undefined;
      // A replacement (or a shortened exit) can settle an exit that is under way.
      if (!next && milliseconds <= 0 && phase !== 'absent') {
        cancel();
        settle();
      }
      return;
    }
    if (phase !== undefined && next !== present) {
      if (interrupt === 'wait' && (phase === 'mounting' || phase === 'unmounting')) {
        pendingWait = { next, milliseconds };
        return;
      }
      if (interrupt === 'immediate') {
        cancel();
        pendingWait = undefined;
        present = next;
        if (next && !unmountQuiet) show(true);
        enterPhase(next ? 'present' : 'absent');
        if (!next && !unmountQuiet) show(false);
        return;
      }
    }
    const first = phase === undefined;
    present = next;
    if (next && !unmountQuiet) show(true);
    // Nothing can be seen to leave before its first view, and it enters when it has one.
    if (immediate || (first && !next)) settle();
    else if (isMounted) move();
    else if (!next) settle();
  };
  const drainDeferredSet = () => {
    while (deferredSet !== undefined) {
      const pending = deferredSet;
      deferredSet = undefined;
      applying = true;
      try {
        applySet(pending.next, pending.milliseconds);
      } finally {
        applying = false;
      }
    }
  };
  const guard = (work: () => void) => {
    if (applying) {
      work();
      return;
    }
    applying = true;
    try {
      work();
    } finally {
      applying = false;
    }
    drainDeferredSet();
  };
  return {
    set(next: boolean, milliseconds: number) {
      if (applying) {
        // A phase callback can change the target synchronously. Finish settling the
        // current phase before applying the replacement so its events stay ordered.
        deferredSet = { next, milliseconds };
        return;
      }
      guard(() => applySet(next, milliseconds));
    },
    setTarget(next: boolean) {
      guard(() => applySet(next, next ? enterDuration : leaveDuration));
    },
    complete() {
      guard(() => {
        pendingWait = undefined;
        settle();
      });
    },
    configure(patch: {
      enterDuration?: number;
      leaveDuration?: number;
      interrupt?: PresenceInterrupt;
    }) {
      if (typeof patch.enterDuration === 'number') enterDuration = patch.enterDuration;
      if (typeof patch.leaveDuration === 'number') leaveDuration = patch.leaveDuration;
      if (patch.interrupt !== undefined) interrupt = patch.interrupt;
    },
    mounted(next: boolean) {
      guard(() => {
        isMounted = next;
        if (!next) {
          // A teardown hook may re-sync a target; keep that update quiet because the
          // host must not change view presence after unmount or terminal disposal begins.
          unmountQuiet = true;
          queueMicrotask(() => {
            unmountQuiet = false;
          });
          cancel();
          pendingWait = undefined;
          // Unmount invalidates the active phase instead of completing it.
          if (phase !== undefined && phase !== 'absent') enterPhase('absent');
        } else {
          unmountQuiet = false;
          if (!present) show(false);
          else if (phase !== 'present') {
            show(true);
            move();
          }
        }
      });
    },
    dispose() {
      cancel();
      pendingWait = undefined;
    },
  };
}
