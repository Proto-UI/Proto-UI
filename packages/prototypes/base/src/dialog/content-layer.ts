import {
  defineHook,
  tw,
  type AvailableLayoutBinding,
  type createContextKey,
  type DefHandle,
  type OwnedStateHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asBoundary, asFocusable, asFocusScope, asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../transition/as-transition.proto';
import type { TransitionHandles } from '../transition/types';
import {
  DIALOG_CONTEXT,
  requestDialogClose,
  type DialogContextValue,
  type DialogOpenFocusReason,
} from './shared';
import type {
  DialogContentAsHookContract,
  DialogContentExposes,
  DialogContentProps,
} from './types';

type LayerOptions<P extends DialogContentProps, C extends DialogContextValue> = {
  context: ReturnType<typeof createContextKey<C>>;
  layerRole: 'dialog-content' | 'drawer-content';
  layout?: AvailableLayoutBinding;
  contentEntry?: boolean;
  active: (owner: C) => boolean;
  dismiss: (
    run: RunHandle<P>,
    reason: string,
    source: DialogOpenFocusReason,
    rootId: string
  ) => boolean;
};

// 真实的 Overlay 和 Transition 共享同步的 open。焦点激活只能发生在挂载后，
// 而 Escape 请求必须能跨过零时长离场导致的同步卸载，直到实例被销毁。
export function bindContentLayer<P extends DialogContentProps, E, C extends DialogContextValue>(
  def: DefHandle<P, E>,
  open: OwnedStateHandle<boolean>,
  transition: TransitionHandles,
  options: LayerOptions<P, C>
) {
  const { context, active, dismiss, layerRole } = options;
  const overlay = asOverlay<P>();
  overlay.configure({
    closeOnEscape: true,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    restore: 'trigger',
    entry: 'content',
    availableSpace: true,
    portal: true,
    modal: false,
    layerRole,
    ...(options.layout && { availableLayout: options.layout }),
  });
  const boundary = asBoundary();
  boundary.observe('pointer.press');
  const scope = asFocusScope<P>();
  scope.configure({ trap: true, loop: true });
  const target = options.contentEntry ? asFocusable<P>() : undefined;
  target?.configure({ disabled: true, navParticipation: 'none' });

  let live: RunHandle<P> | undefined;
  let mounted: RunHandle<P> | undefined;
  let owner: C | undefined;
  let revision = 0;
  let entry: { rootId: string } | undefined;
  const retire = () => {
    if (!entry) return;
    // 失焦回调可同步激活新实例，先撤销本次入口。
    entry = undefined;
    target?.setDisabled(true);
  };
  const sync = (next: C) => {
    const previous = open.get();
    const nextOpen = active(next);
    if (previous !== nextOpen || owner?.rootId !== next.rootId) revision++;
    owner = next;
    const run = live;
    let version = revision;
    const current = () =>
      version === revision &&
      live === run &&
      owner?.rootId === next.rootId &&
      owner.open === next.open &&
      open.get() === nextOpen;
    const reason = (nextOpen ? next.openFocusReason : next.returnFocusReason) ?? 'programmatic';
    open.set(nextOpen, 'reason: content context sync');
    if (!current()) return;
    if (!nextOpen) {
      retire();
      if (!current()) return;
      overlay.close('content.close');
      if (previous && run && current() && !overlay.isOpen()) scope.deactivate({ reason });
      return;
    }
    if (entry && entry.rootId !== next.rootId) {
      retire();
      if (!current()) return;
      scope.deactivate({ reason: 'programmatic' });
      if (!current()) return;
    }
    overlay.openOverlay('content.open');
    if (!current() || !mounted || (previous && scope.isActive())) return;
    version = ++revision;
    const view = mounted;
    const entering = () => current() && mounted === view && overlay.isOpen();
    if (entry) {
      retire();
      if (!entering()) return;
      scope.deactivate({ reason: 'programmatic' });
      if (!entering()) return;
    }
    // 每次激活只采样一次策略。运行中改变 focusEntry 不会重新抢焦点。
    const policy = target && view.props.get().focusEntry;
    if (target && policy === 'content') {
      const activation = { rootId: next.rootId };
      entry = activation;
      scope.activate({ reason, entry: 'manual' });
      if (!entering() || entry !== activation || !scope.isActive()) return;
      target.setDisabled(false);
      if (!entering() || entry !== activation || !scope.isActive()) return;
      target.focusSelf({ reason, preventScroll: true });
    } else if (policy === 'manual') scope.activate({ reason, entry: 'manual' });
    else scope.activate({ reason });
  };

  // 与 Mask 按同一祖先订阅顺序激活，确保 Content 拥有外部点击。
  def.context.trySubscribeAncestor(context, (_run, next) => {
    if (next) sync(next);
  });
  def.lifecycle.onCreated((run) => {
    live = run;
    sync(run.context.read(context));
  });
  // C-LIFECYCLE-0002-I 要求初始目标先于首次 leave 生效。
  overlay.bindPresence({
    enter: transition.controls.enter,
    leave: transition.controls.leave,
    present: transition.isPresent,
  });
  def.lifecycle.onMounted((run) => {
    mounted = run;
    sync(run.context.read(context));
  });
  def.lifecycle.onUnmounted(() => {
    mounted = undefined;
  });
  def.lifecycle.onBeforeDispose(() => {
    revision++;
    live = mounted = undefined;
    owner = entry = undefined;
  });
  overlay.open.watch((_run, event) => {
    if (event.type !== 'next' || event.next || event.reason !== 'escape') return;
    const run = live;
    const id = owner?.rootId;
    if (!run || !id || !open.get() || overlay.isOpen()) return;
    const previous = run.context.tryReadProvider(context);
    if (!previous?.open || previous.rootId !== id) return;
    if (!dismiss(run, 'escape', 'keyboard', id) || live !== run) return;
    const latest = run.context.tryReadProvider(context);
    if (latest?.rootId === id && latest.controlled && active(latest) && open.get())
      overlay.openOverlay('controlled.sync');
  });
  boundary.subscribeOutside(() => {
    if (!overlay.isOpen() || !mounted || !owner?.open || owner.alert) return;
    dismiss(mounted, 'outside.press', 'pointer', owner.rootId);
  });
  def.rule({
    // Drawer 首次进入时需要在 isPresent 发布前测量自然高度。
    when: (w) =>
      options.layout
        ? w.all(w.state(open).eq(false), w.state(transition.isPresent).eq(false))
        : w.state(transition.isPresent).eq(false),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
  return (next = owner) => {
    if (next) sync(next);
  };
}

export const useDialogLayer = defineHook<
  DialogContentProps,
  DialogContentExposes,
  DialogContentAsHookContract
>({
  name: 'useDialogLayer',
  setup(def) {
    const open = def.state.bool('open', false);
    def.expose.state('open', open);
    // 同实例提供 Context 的组合没有祖先 Root，仅在这种情况下处理自身通知。
    def.context.subscribe(DIALOG_CONTEXT, (run, next) => {
      if (!run.context.tryReadAncestor(DIALOG_CONTEXT)) sync(next);
    });
    const sync = bindContentLayer(def, open, asTransition(), {
      context: DIALOG_CONTEXT,
      layerRole: 'dialog-content',
      contentEntry: true,
      active: (owner) => owner.open,
      dismiss: requestDialogClose,
    });
  },
});
