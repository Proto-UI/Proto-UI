import type { AnatomyFamily, AnatomyPartView } from './anatomy';
import type {
  DismissReason,
  FocusScopeOptions,
  PresenceSample,
  ReadContext,
  ReadHandle,
  ViewDefinition,
} from './authoring-types.ts';
import { delay, type DelayTask } from './delay.ts';
import { getActiveRuntimeDelayContext } from './internal.ts';
import type { FocusEntryHandle, FocusRequestOptions, FocusScopeHandle } from './focus';
import type { DefHandle, RunHandle } from './handles';
import type { OverlayModuleHandle, OverlayPositionPatch } from './overlay';
import type { PropsBaseType } from '@proto.ui/types';

type InputVal<T> = T | ReadHandle<T>;
type Def = DefHandle<PropsBaseType>;
type Run = RunHandle<PropsBaseType>;
type OverlayPort = {
  setViewActive(active: boolean): void;
  /** The host keeps the closed view in its place, out of sight, instead of taking it away. */
  markPresenceBound(): void;
  reconcileViewResourcesAfterCallback(): void;
};
type Options<K extends 'overlay' | 'positioning' | 'boundary' | 'presence'> = Parameters<
  ViewDefinition[K]
>[0];
export type OverlayHost = {
  def: Def;
  overlay?: OverlayModuleHandle<PropsBaseType>;
  port?: OverlayPort;
  /** Calls back when the motion of this part has come to rest. */
  motionSettled?(done: () => void): () => void;
  focus?: { scope(): FocusScopeHandle; entry(): FocusEntryHandle };
  hasRole(family: AnatomyFamily, role: string): boolean;
  isHandle(value: unknown): boolean;
  resolve<T extends string | number | boolean>(read: ReadContext, input: InputVal<T>): T;
  read(): ReadContext;
  sync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void;
  run(): Run | undefined;
  dismissed(options: Options<'boundary'>, reason: DismissReason): void;
  sampled(options: Options<'presence'>, sample: PresenceSample): void;
};

const defined = <T extends object>(patch: T): T =>
  Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as T;

/**
 * One layer of one prototype instance: what `def.view.overlay`, `positioning`, `boundary`,
 * `focusScope` and `presence` declare together. The owner of `open` decides. A dismissal is a
 * request, and the layer stays open until `open` changes.
 */
export function createOverlaySurface(host: OverlayHost) {
  const { def, overlay, port } = host;
  let layered = false;
  let open = false;
  let mounted = false;
  let entered = false;
  let scope: FocusScopeHandle | undefined;
  let entry: FocusEntryHandle | undefined;
  let scopeOptions: FocusScopeOptions | undefined;
  let presence: ReturnType<typeof createPresence> | undefined;

  /** What a module takes in setup as it is, or else through `apply` whenever the handle changes. */
  const given = (input: InputVal<boolean> | undefined, apply: (value: boolean) => void) => {
    if (input === undefined || !host.isHandle(input)) return input as boolean | undefined;
    host.sync(
      (read) => Boolean(host.resolve(read, input)),
      (next) => apply(next as boolean)
    );
    return undefined;
  };
  const show = (shown: boolean) => {
    if (layered) {
      port?.setViewActive(shown);
      if (shown) port?.reconcileViewResourcesAfterCallback();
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
    scope = host.focus.scope();
    if (scopeOptions.entry === 'manual' || scopeOptions.entry === 'container') return;
    // `first` is the first control inside, or the layer itself when it has none.
    // A layer with only plain controls inside still holds the focus.
    scope.configure({ entryFallback: 'entry', emptyPolicy: 'container' });
    entry = host.focus.entry();
    entry.configure({ strategy: 'descendant-first', fallback: 'self', disabled: true });
  };
  const setOpen = (next: boolean) => {
    if (open === next) return;
    open = next;
    if (!next) {
      entered = false;
      entry?.setDisabled(true);
      // The scope hands the focus back before the closing view goes away.
      scope?.deactivate({ reason: reason() });
      overlay?.close('controlled.sync');
    } else {
      entry?.setDisabled(false);
      overlay?.openOverlay('controlled.sync');
    }
    if (!presence) show(next);
    if (next) enter();
  };

  return {
    overlay(options: Options<'overlay'>) {
      layered = true;
      const portal = given(options.portal, (next) => overlay?.setPortal(next)) ?? true;
      overlay?.configure({ portal, restore: 'none', entry: 'manual' });
      if (presence) port?.markPresenceBound();
      const { family } = options;
      const role = options.anchor ?? options.trigger;
      if (role !== undefined) {
        if (!family || !host.hasRole(family, role))
          throw new TypeError(`[Authoring] view.overlay unknown anatomy role ${String(role)}`);
        const anchor = (part: AnatomyPartView | undefined) =>
          part ? overlay?.registerAnchorPart(part) : overlay?.registerAnchor(null);
        def.anatomy?.subscribeParts(family, role, (_run, parts) => anchor(parts[0]));
        def.lifecycle.onMounted?.((run) => anchor(run.anatomy.partsOf(family, role)[0]));
      }
      def.lifecycle.onMounted?.((run) => {
        const target = (run as { host?: { get?(): unknown } }).host?.get?.();
        if (target) overlay?.registerContent(target);
        mounted = true;
        enter();
      });
      def.lifecycle.onUnmounted(() => {
        mounted = false;
      });
      joinScope();
      host.sync(
        (read) => Boolean(host.resolve(read, options.open)),
        (next) => setOpen(next as boolean)
      );
    },
    positioning(options: Options<'positioning'>) {
      overlay?.configure({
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
        (patch) => overlay?.updatePosition(patch as OverlayPositionPatch)
      );
    },
    boundary(options: Options<'boundary'>) {
      const inputs = {
        escape: options.closeOnEscape,
        'outside.press': options.closeOnOutsidePress,
        'focus.outside': options.closeOnFocusOutside,
      };
      overlay?.requestDismiss((reason) => {
        if (!open || !host.resolve(host.read(), inputs[reason] ?? false)) return;
        // The person went elsewhere, so a focus entry that still waits for this layer ends.
        if (reason !== 'escape' && scope && !scopeOptions?.trap) {
          entered = true;
          scope.deactivate({ reason: reason === 'outside.press' ? 'pointer' : 'programmatic' });
        }
        host.dismissed(options, reason);
      });
      overlay?.configure({
        closeOnEscape: Boolean(options.closeOnEscape),
        closeOnOutsidePress: Boolean(options.closeOnOutsidePress),
        closeOnFocusOutside: Boolean(options.closeOnFocusOutside),
      });
    },
    focusScope(options: FocusScopeOptions) {
      scopeOptions = options;
      host.focus?.scope().configure(
        defined({
          entry: options.entry,
          restore: options.restore,
          trap: given(options.trap, (trap) => host.focus?.scope().setTrap(trap)),
          loop: given(options.loop, (loop) => host.focus?.scope().setLoop(loop)),
        })
      );
      joinScope();
    },
    presence(options: Options<'presence'>) {
      const current = (presence = createPresence(
        options.mode === 'immediate',
        show,
        (phase) => host.sampled(options, { generation: 0, revision: 0, phase }),
        options.until === 'motion' ? host.motionSettled : undefined
      ));
      if (layered) port?.markPresenceBound();
      def.lifecycle.onMounted?.(() => current.mounted(true));
      def.lifecycle.onUnmounted(() => current.mounted(false));
      host.sync(
        (read) => ({
          present: Boolean(host.resolve(read, options.present)),
          duration: options.duration === undefined ? 0 : host.resolve(read, options.duration),
        }),
        (next) => {
          const { present, duration } = next as { present: boolean; duration: number };
          current.set(present, duration);
        }
      );
      def.lifecycle.onBeforeDispose(() => current.dispose());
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
  let isMounted = false;
  let timer: Pick<DelayTask, 'cancel'> | undefined;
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
    if (!present) show(false);
  };
  const move = () => {
    cancel();
    if (immediate || !Number.isFinite(duration)) return settle();
    enterPhase(present ? 'mounting' : 'unmounting');
    if (settled) timer = whenSettled(settled, settle);
    else if (duration > 0) timer = delay(duration, settle);
    else settle();
  };
  return {
    set(next: boolean, milliseconds: number) {
      duration = milliseconds;
      if (phase !== undefined && next === present) return;
      const first = phase === undefined;
      present = next;
      if (next) show(true);
      // Nothing can be seen to leave before its first view, and it enters when it has one.
      if (immediate || (first && !next)) settle();
      else if (isMounted) move();
      else if (!next) settle();
    },
    mounted(next: boolean) {
      isMounted = next;
      if (!next) {
        if (!timer) return;
        // The part may be going away for good, so only a later view hears that it is not wanted.
        cancel();
        enterPhase(present ? 'present' : 'absent');
      } else if (!present) show(false);
      else if (phase !== 'present') move();
    },
    dispose: cancel,
  };
}
