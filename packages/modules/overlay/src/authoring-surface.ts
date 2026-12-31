import {
  type AnatomyPartView,
  type AvailableLayoutFrame,
  type FocusEntryHandle,
  type FocusableHandle,
  type FocusRequestOptions,
  type FocusScopeHandle,
  type OverlayModuleHandle,
  type OverlayPositionPatch,
} from '@proto.ui/core';
import type {
  FocusScopeActivationOptions,
  FocusScopeOptions,
  FocusScopeViewHandle,
  OverlayViewHandle,
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceOwnerHandle,
  PresencePath,
} from '@proto.ui/core/authoring';
import { snapshotPresencePresentation } from '@proto.ui/core';
import {
  createFallbackPresenceOwner,
  createFeedbackPresenceOwner,
  createPresence,
  createPresencePathEnds,
  followPath,
  whenSettled,
} from '@proto.ui/core/internal';
import type {
  AuthoringLayer,
  AuthoringLayerHost,
  AuthoringLayerInput as InputVal,
  AuthoringLayerOptions as Options,
} from '@proto.ui/core/internal';
import type { PropsBaseType } from '@proto.ui/types';
import { readAvailableLayout } from '@proto.ui/module-positioning';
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
  let container: FocusableHandle | undefined;
  let scopeOptions: FocusScopeOptions | undefined;
  let presence: ReturnType<typeof createPresence> | undefined;
  let presenceOwner: PresenceOwnerHandle | undefined;
  let disposed = false;
  let lifecycleOwned = false;
  let active: boolean | undefined;
  let measuresTarget = false;
  let presenceShown = false;
  let kept = true;
  let styleDispose: (() => void) | undefined;
  let presenceConfig: {
    duration?: Options<'presence'>['duration'];
    enterDuration?: Options<'presence'>['duration'];
    leaveDuration?: Options<'presence'>['duration'];
    interrupt?: Options<'presence'>['interrupt'];
  } & Partial<PresencePath> = {};
  const requirePresence = (op: string) => {
    if (!presence) throw new TypeError(`[Authoring] presence.${op} requires view.presence`);
    return presence;
  };
  let declaration: Parameters<typeof createFeedbackPresenceOwner>[0] | undefined;
  const pathEnds = createPresencePathEnds(host);
  const applyStylePresence = () => {
    const style = def.feedback?.style?.presence;
    if (!declaration || !style) return;
    const { closed, entered } = presenceConfig;
    if (!closed || !entered) return;
    styleDispose?.();
    styleDispose = style(
      snapshotPresencePresentation({
        owner: declaration.ref,
        ...pathEnds({ closed, entered }),
        easing: presenceConfig.easing ?? [0.2, 0, 0, 1],
        ...(presenceConfig.channelEasing ? { channelEasing: presenceConfig.channelEasing } : {}),
      })
    );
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
    presenceShown = shown;
    // 对齐目标必须能在入场之前参与布局，离场结束后才释放视图。
    if (measuresTarget && open) shown = true;
    if (layered) {
      port.setViewActive(shown);
      if (shown) port.reconcileViewResourcesAfterCallback();
      active = shown;
      return keepView();
    }
    if (!lifecycleOwned) host.run()?.lifecycle?.setPresent?.(shown);
  };
  // Until the author takes it over with `setPresent`, the view of a closed layer goes once its
  // presence is over. An open layer keeps its view, whatever its presence says.
  const keepView = () => {
    const keep = active || open;
    if (lifecycleOwned || active === undefined || keep === kept) return;
    kept = keep;
    host.run()?.lifecycle?.setPresent?.(keep);
  };
  const reason = (): FocusRequestOptions['reason'] =>
    scopeOptions?.reason === undefined
      ? 'programmatic'
      : host.resolve(host.read(), scopeOptions.reason);
  /** Where the next activation puts the focus. A handle counts when the scope becomes active. */
  const entryPoint = (): 'first' | 'container' | 'manual' =>
    scopeOptions?.entry === undefined ? 'first' : host.resolve(host.read(), scopeOptions.entry);
  const activateScope = (options?: FocusScopeActivationOptions) => {
    const current = ensureScope();
    if (!current) return;
    if (options?.entry === 'manual' || entryPoint() === 'first') return current.activate(options);
    const self = entryPoint() === 'container' ? container : undefined;
    current.activate({ ...options, entry: 'manual' });
    // Each step can close the layer again before the focus gets there.
    if (!self || !current.isActive()) return;
    self.setDisabled(false);
    if (current.isActive())
      self.focusSelf({ reason: options?.reason, preventScroll: options?.preventScroll });
  };
  const deactivateScope = (options?: FocusRequestOptions) => {
    // The scope ends the requests of what is inside, not one of its own part.
    container?.setDisabled(true);
    ensureScope()?.deactivate(options);
  };
  /** Moves the focus in once for each opening, as soon as the opened view is mounted. */
  const enter = () => {
    if (!open || !mounted || entered || !scope) return;
    if (measuresTarget && presence && !presenceShown) return;
    entered = true;
    const activate = () => {
      if (!open || !mounted) return;
      activateScope({ reason: reason(), preventScroll: true });
    };
    // The portal/layer can relocate the view; focus it after that reconciliation so the
    // relocation does not restore focus a second time.
    if (layered && typeof overlay.afterViewReconciled === 'function')
      overlay.afterViewReconciled(activate);
    else activate();
  };
  const ensureScope = () => (scope ??= host.focus?.getScope());
  const applyScope = (options: FocusScopeOptions) => {
    ensureScope()?.update(
      defined({
        // The center of the focus moves it to the first control, or nowhere.
        entry: typeof options.entry === 'string' ? options.entry : options.entry && 'first',
        restore: options.restore,
        trap: given(options.trap, (trap) => host.focus?.getScope().setTrap(trap)),
        loop: given(options.loop, (loop) => host.focus?.getScope().setLoop(loop)),
      })
    );
  };
  const joinScope = () => {
    if (!scopeOptions || !host.focus) return;
    const { entry: at } = scopeOptions;
    if (at !== undefined && at !== 'first' && at !== 'manual' && !container) {
      // The focus can go to the part itself, but Tab does not stop there.
      container = host.focus.getFocusable();
      container.setNavParticipation('none');
      container.setDisabled(true);
    }
    if (!layered) return;
    scope = host.focus.getScope();
    if (at === 'manual' || at === 'container') return;
    // `first` is the first control inside, or the layer itself when it has none.
    // A layer with only plain controls inside still holds the focus.
    scope.update({ entryFallback: 'entry', emptyPolicy: 'container' });
    entry = host.focus.getEntry();
    entry.update({ strategy: 'descendant-first', fallback: 'self', disabled: true });
  };
  const setOpen = (next: boolean, why = 'controlled.sync') => {
    if (open === next) return;
    open = next;
    if (!next) {
      host.withdrawAlignment();
      entered = false;
      entry?.setDisabled(true);
      // The scope hands the focus back before the closing view goes away.
      if (scope) deactivateScope({ reason: reason() });
      overlay.close(why);
    } else {
      entry?.setDisabled(false);
      overlay.openOverlay(why);
    }
    if (!presence) show(next);
    else if (measuresTarget) show(presenceShown);
    keepView();
    if (next) enter();
  };
  let anchorById: ((id: string | null) => void) | undefined;
  const overlayHandle: OverlayViewHandle = Object.freeze({
    afterViewReconciled(callback: () => void) {
      return overlay.afterViewReconciled(callback);
    },
    registerInputAnchor(anchor: object | null) {
      overlay.registerInputAnchor(anchor as Parameters<typeof overlay.registerInputAnchor>[0]);
    },
    registerAnchorId(id: string | null) {
      anchorById?.(id);
    },
    openOverlay(reason = 'programmatic') {
      setOpen(true, reason);
    },
    close(reason = 'programmatic') {
      setOpen(false, reason);
    },
    toggle(reason = 'programmatic') {
      setOpen(!open, reason);
    },
    isOpen: () => open,
  });
  const focusScopeHandle: FocusScopeViewHandle = Object.freeze({
    activate(options?: FocusScopeActivationOptions) {
      activateScope(options);
    },
    deactivate(options?: FocusRequestOptions) {
      deactivateScope(options);
    },
    isActive() {
      return ensureScope()?.isActive() ?? false;
    },
    configure(patch: FocusScopeOptions) {
      if (!patch) throw new TypeError('[Authoring] focusScope.configure requires options');
      scopeOptions = { ...scopeOptions, ...patch };
      if (ensureScope()) applyScope(patch);
      joinScope();
    },
    focusFirst() {
      ensureScope()?.focusFirst();
    },
    focusLast() {
      ensureScope()?.focusLast();
    },
    focusNext() {
      ensureScope()?.focusNext();
    },
    focusPrev() {
      ensureScope()?.focusPrev();
    },
    focusSelected() {
      ensureScope()?.focusSelected();
    },
  });

  return {
    overlay(options: Options<'overlay'>) {
      layered = true;
      const portal = given(options.portal, (next) => overlay.setPortal(next)) ?? true;
      const { modal, layerRole, availableSpace, availableLayout, boundaryStack } = options;
      overlay.configure({
        portal,
        restore: 'none',
        entry: 'manual',
        ...defined({ modal, layerRole, availableSpace, boundaryStack }),
      });
      if (availableLayout) {
        const { edge, extent, minimum, maximum, inset, settle } = availableLayout;
        let shown = '';
        host.sync(
          (read) => {
            const of = <T extends string | number | boolean>(input: InputVal<T>) =>
              host.resolve(read, input);
            const length = (value: NonNullable<typeof minimum>) => ({
              unit: of(value.unit),
              value: of(value.value),
            });
            return readAvailableLayout({
              edge: of(edge),
              extent: of(extent),
              fraction: of(availableLayout.fraction ?? 1),
              displacement: of(availableLayout.displacement ?? 0),
              ...(minimum && { minimum: length(minimum) }),
              ...(maximum && { maximum: length(maximum) }),
              ...(inset && { inset: { size: of(inset.size), until: of(inset.until) } }),
              ...(settle && {
                settle: {
                  when: of(settle.when),
                  response: of(settle.response),
                  damping: of(settle.damping),
                },
              }),
            });
          },
          (next) => {
            // The frame is a new object each time.
            const key = JSON.stringify(next);
            if (key === shown) return;
            shown = key;
            overlay.setAvailableLayout(next as AvailableLayoutFrame);
          }
        );
      }
      if (presence) port.markPresenceBound();
      const { family } = options;
      const role = options.anchor ?? options.trigger;
      if (role !== undefined) {
        if (!family || !host.hasRole(family, role))
          throw new TypeError(`[Authoring] view.overlay unknown anatomy role ${String(role)}`);
        let selectedId: string | null | undefined;
        const anchor = (part: AnatomyPartView | undefined) =>
          part ? overlay.registerAnchorPart(part) : overlay.registerAnchor(null);
        let candidates: readonly AnatomyPartView[] = [];
        const pick = () =>
          anchor(
            selectedId === undefined
              ? candidates[0]
              : candidates.find((part) => part.id === selectedId)
          );
        const refresh = (parts: readonly AnatomyPartView[]) => {
          candidates = parts;
          pick();
        };
        anchorById = (id) => {
          selectedId = id;
          pick();
        };
        def.anatomy?.subscribeParts(family, role, (_run, parts) => refresh(parts));
        def.lifecycle.onMounted?.((run) =>
          refresh(run.anatomy.partsOf(family, role, { missing: 'empty' }))
        );
        def.lifecycle.onUnmounted(() => {
          candidates = [];
        });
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
      return overlayHandle;
    },
    get alignmentHost() {
      return open && mounted ? overlay : undefined;
    },
    positioning(options: Options<'positioning'>) {
      measuresTarget = options.targetAlignment !== undefined;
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
        'overAnchor',
        'excludeAnchorTranslation',
        'collisionPadding',
        'x',
        'y',
        'anchorWidth',
        'anchorHeight',
        'arrowWidth',
        'arrowHeight',
        'arrowRadius',
        'arrowPadding',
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
          deactivateScope({ reason: reason === 'outside.press' ? 'pointer' : 'programmatic' });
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
      if (ensureScope()) applyScope(options);
      joinScope();
      return focusScopeHandle;
    },
    presence(options: Options<'presence'>) {
      const reducedMotion = host.preference?.('preference.reducedMotion');
      declaration = def.feedback?.presence?.owner?.();
      presenceOwner = declaration
        ? createFeedbackPresenceOwner(declaration, () => host.run())
        : createFallbackPresenceOwner();
      presenceConfig = {
        ...(options.duration !== undefined ? { duration: options.duration } : {}),
        ...(options.interrupt !== undefined ? { interrupt: options.interrupt } : {}),
        ...(options.easing !== undefined ? { easing: options.easing } : {}),
        ...(options.closed !== undefined ? { closed: options.closed } : {}),
        ...(options.entered !== undefined ? { entered: options.entered } : {}),
        ...(options.channelEasing !== undefined ? { channelEasing: options.channelEasing } : {}),
      };
      applyStylePresence();
      const { motionSettled } = host;
      const path = options.closed && options.entered ? followPath(presenceOwner) : undefined;
      const current = (presence = createPresence(
        options.mode === 'immediate',
        show,
        (phase, durationMs) => {
          path?.enter(phase, durationMs);
          if (options.onSample)
            host.deliver(options.onSample, { generation: 0, revision: 0, phase });
        },
        options.until === 'motion' && motionSettled
          ? (end) => whenSettled(motionSettled, end)
          : path?.until
      ));
      if (layered) port.markPresenceBound();
      def.lifecycle.onMounted?.(() => current.mounted(true));
      def.lifecycle.onUnmounted(() => current.mounted(false));
      host.sync(
        (read) => {
          const reduced =
            reducedMotion !== undefined && host.resolve(read, reducedMotion) === 'reduce';
          const durationOf = (input: Options<'presence'>['duration'] | undefined) => {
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
          if (measuresTarget && present) enter();
        }
      );
      def.lifecycle.onBeforeDispose(() => {
        disposed = true;
        current.dispose();
      });
    },
    capturePreparation() {
      return requirePresence('capturePreparation').capturePreparation();
    },
    presenceControl(action) {
      const current = requirePresence(action);
      if (action === 'enter') current.setTarget(true);
      else if (action === 'leave') current.setTarget(false);
      else current.complete();
    },
    presenceConfigure(patch: PresenceConfigurePatch) {
      if (disposed) throw new Error('[Authoring] view.presence configure after dispose');
      const current = requirePresence('configure');
      if (patch.coldEntryPreparation !== undefined)
        current.configure({ coldEntryPreparation: patch.coldEntryPreparation });
      if (patch.duration !== undefined) presenceConfig.duration = patch.duration;
      if (patch.enterDuration !== undefined) presenceConfig.enterDuration = patch.enterDuration;
      if (patch.leaveDuration !== undefined) presenceConfig.leaveDuration = patch.leaveDuration;
      if (patch.interrupt !== undefined) presenceConfig.interrupt = patch.interrupt;
      if (patch.easing !== undefined) presenceConfig.easing = patch.easing;
      if (patch.closed !== undefined) presenceConfig.closed = patch.closed;
      if (patch.entered !== undefined) presenceConfig.entered = patch.entered;
      if (patch.channelEasing !== undefined) presenceConfig.channelEasing = patch.channelEasing;
      if (!host.run()) applyStylePresence();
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
    presenceSetPresent(shown) {
      lifecycleOwned = true;
      host.run()?.lifecycle?.setPresent?.(shown);
    },
    presenceOwner() {
      return presenceOwner;
    },
  };
}
