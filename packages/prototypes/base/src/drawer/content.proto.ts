import { defineAsHook, definePrototype, tw, type DefHandle, type RunHandle } from '@proto.ui/core';
import {
  asAccessible,
  asBoundary,
  asFocusScope,
  asOverlay,
  asScrollSurface,
} from '@proto.ui/hooks';
import { asTransition } from '../tools';
import { setupDrawerSnap } from './snap';
import { observeDrawerSide } from './side-observation';
import {
  DRAWER_CONTEXT,
  DRAWER_PRESENTATION_CONTEXT,
  DRAWER_CONTENT_CONTEXT,
  DRAWER_FAMILY,
  createDrawerPartId,
  requestDrawerOpen,
  type DrawerContextValue,
  type DrawerOpenFocusReason,
} from './shared';
import type {
  DrawerContentAsHookContract,
  DrawerContentExposes,
  DrawerContentHandles,
  DrawerContentProps,
} from './types';

function projectDrawerContentHandle(
  result: import('@proto.ui/core').AsHookResult<DrawerContentProps, DrawerContentAsHookContract>
): DrawerContentHandles {
  // C-AS-HOOK-0009-E, C-AS-HOOK-0009-F: selectively re-export Transition's
  // stable child handle without flattening its state into Drawer Content.
  const side = result.getState?.('drawerSide');
  if (!side) throw new Error('[as-drawer-content] missing accepted side handle.');
  const open = result.getState?.('open');
  const asTransition = result.getAsHookHandle?.('asTransition');
  if (!open || !asTransition) {
    throw new Error('[as-drawer-content] missing captured Drawer or Transition handles.');
  }
  const snapPoint = result.getState?.('snapPoint');
  const dragging = result.getState?.('dragging');
  const dragProgress = result.getState?.('dragProgress');
  const offsetPercentage = result.getState?.('offsetPercentage');
  const extentValid = result.getState?.('extentValid');
  if (!snapPoint || !dragging || !dragProgress || !offsetPercentage || !extentValid)
    throw new Error('[as-drawer-content] missing snap handles.');
  return {
    acceptedSide: observeDrawerSide(side),
    stateHandles: { open, snapPoint, dragging, dragProgress, offsetPercentage, extentValid },
    asTransition,
  };
}

function setupDrawerContent(def: DefHandle<DrawerContentProps, DrawerContentExposes>): void {
  const accessible = asAccessible();

  def.anatomy.claim(DRAWER_FAMILY, { role: 'content' });

  const alertProp = def.state.bool('alert', false);
  const role = def.state.string('drawerRole', 'dialog', {
    options: ['dialog', 'alertdialog'],
  });
  const modal = def.state.bool('drawerModal', true);
  const contentId = def.state.string('drawerContentId', '');
  const accessibleLabel = def.state.string('drawerAccessibleLabel', '');

  accessible.id(contentId);
  accessible.role(role);
  accessible.name(accessibleLabel);
  accessible.state('modal', modal);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: DRAWER_FAMILY, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: DRAWER_FAMILY, role: 'description', key: 'description' },
  });

  const overlay = asOverlay<DrawerContentProps>();
  overlay.configure({
    closeOnEscape: true,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    restore: 'trigger',
    entry: 'content',
    availableSpace: true,
    portal: true,
    modal: false,
    layerRole: 'drawer-content',
  });

  const boundary = asBoundary();
  boundary.observe('pointer.press');

  const focusScope = asFocusScope<DrawerContentProps>();
  focusScope.configure({ trap: true, loop: true });

  const transition = asTransition();

  def.props.define({ side: { type: 'string', empty: 'fallback' } });
  def.props.setDefaults({ side: 'bottom' });
  const side = def.state.enum('drawerSide', 'bottom', {
    options: ['top', 'right', 'bottom', 'left'],
  });
  // Initial model admission precedes this Content's open/focus lifecycle callbacks.
  const sizing = setupDrawerSnap(def, side, (admitted) => {
    updateOpen(
      admitted && !!currentContext?.open && !!currentContext?.contentAdmitted,
      'reason: drawer declaration admission changed'
    );
  });
  overlay.configure({ availableLayout: sizing.layout });
  transition.isPresent.watch((_run, event) => {
    if (event.type === 'next' && !event.next) sizing.settleDismissal();
  });
  transition.transitionState.watch((_run, event) => {
    if (event.type === 'next' && event.next === 'entered') sizing.settleDismissal();
  });
  // 只在稳定打开时过渡布局。拖动直接跟手，进出场由各族的 presence 独占。
  def.rule({
    when: (w) =>
      w.all(
        w.state(transition.transitionState).eq('entered'),
        w.state(sizing.dragging).eq(false),
        w.state(sizing.settleLayout).eq(true),
        w.meta('preference.reducedMotion').eq('no-preference')
      ),
    intent: (i) =>
      i.feedback.style.use(
        tw('transition-[translate,width,height] duration-380 ease-[cubic-bezier(0.32,0.72,0,1)]')
      ),
  });
  def.context.provide(DRAWER_PRESENTATION_CONTEXT, { rootId: '', side: '' });
  const publishAcceptedSide = (run: import('@proto.ui/core').RunHandle<DrawerContentProps>) => {
    const root = readLiveContext(run);
    if (!root) return;
    run.context.update(DRAWER_PRESENTATION_CONTEXT, {
      rootId: root.rootId,
      side: sizing.hasAccepted() && sizing.admitted.get() ? side.get() : '',
    });
  };
  // The existing accepted model publishes this local provider after admission.
  // Its side prop is never used as presentation authority.
  def.context.subscribe(DRAWER_CONTENT_CONTEXT, publishAcceptedSide);
  def.lifecycle.onCreated(publishAcceptedSide);
  def.lifecycle.onMounted(publishAcceptedSide);
  const scroll = asScrollSurface<DrawerContentProps>();
  scroll.configure({ axes: 'vertical', projection: 'system' });
  def.feedback.style.use(tw('fixed min-w-0 min-h-0 content-start wrap-anywhere'));
  const open = def.state.bool('open', false);
  def.expose.state('open', open);

  // Semantic dismissal belongs to the retained instance, not its physical view.
  let logicalRun: import('@proto.ui/core').RunHandle<DrawerContentProps> | null = null;
  let mountedRun: RunHandle<DrawerContentProps> | null = null;
  let currentContext: DrawerContextValue | null = null;
  let warnedMissingAlertDescription = false;

  const hasLivePart = (
    run: RunHandle<DrawerContentProps>,
    role: 'title' | 'description'
  ): boolean => {
    try {
      return run.anatomy.has(DRAWER_FAMILY, role);
    } catch (error) {
      if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
      throw error;
    }
  };

  const syncA11yRelations = (run: RunHandle<DrawerContentProps>, ctx: DrawerContextValue) => {
    const hasTitle = hasLivePart(run, 'title');
    const hasDescription = hasLivePart(run, 'description');
    accessibleLabel.set(
      hasTitle ? '' : ctx.a11yLabel,
      'reason: drawer accessible label fallback sync'
    );

    if (!mountedRun || !ctx.alert || hasDescription) {
      warnedMissingAlertDescription = false;
      return;
    }
    if (warnedMissingAlertDescription) return;
    warnedMissingAlertDescription = true;
    console.warn(
      '[base-drawer-content] Alert Drawer requires a Drawer Description containing its primary message.'
    );
  };

  def.anatomy.subscribeParts(DRAWER_FAMILY, 'title', (run) => {
    if (currentContext) syncA11yRelations(run, currentContext);
  });
  def.anatomy.subscribeParts(DRAWER_FAMILY, 'description', (run) => {
    if (currentContext) syncA11yRelations(run, currentContext);
  });

  const updateOpen = (
    nextOpen: boolean,
    reason?: string,
    options?: { focusReason?: DrawerOpenFocusReason | null }
  ) => {
    if (nextOpen && (!sizing.hasAccepted() || !sizing.admitted.get())) return;
    const prevOpen = open.get();
    open.set(nextOpen, reason ?? 'reason: drawer content sync => open');
    if (!nextOpen) {
      overlay.close(reason ?? 'drawer.close');
      // Accepted close retires the logical scope even if zero-duration
      // Presence detached it; a newer activation owns its own restoration.
      if (prevOpen && logicalRun && !open.get() && !overlay.isOpen()) {
        focusScope.deactivate({ reason: options?.focusReason ?? 'programmatic' });
      }
      return;
    }
    overlay.openOverlay(reason ?? 'drawer.open');
    // Context remains live while the L1 view is detached. Structural intent
    // is driven by Transition below, but focus entry requires a mounted view
    // and must not be consumed early by the retained instance.
    if (!mountedRun) return;
    if (!prevOpen || !focusScope.isActive()) {
      focusScope.activate({ reason: options?.focusReason ?? 'programmatic' });
    }
  };

  const syncIdentity = (ctx: DrawerContextValue) => {
    contentId.set(createDrawerPartId(ctx.rootId, 'content'), 'reason: drawer content id sync');
  };

  const syncAlert = (ctx: DrawerContextValue) => {
    const alert = ctx.alert;
    alertProp.set(alert, 'reason: drawer alert sync');
    role.set(alert ? 'alertdialog' : 'dialog', 'reason: drawer semantic role sync');
  };

  def.context.subscribe(DRAWER_CONTEXT, (run, next) => {
    currentContext = next;
    syncIdentity(next);
    syncAlert(next);
    syncA11yRelations(run, next);
    updateOpen(next.open && next.contentAdmitted, 'reason: drawer context sync => content', {
      focusReason: next.open ? next.openFocusReason : next.returnFocusReason,
    });
  });

  def.lifecycle.onCreated((run) => {
    logicalRun = run;
    const ctx = run.context.read(DRAWER_CONTEXT);
    currentContext = ctx;
    syncIdentity(ctx);
    syncAlert(ctx);
    syncA11yRelations(run, ctx);
    updateOpen(
      ctx.open && ctx.contentAdmitted,
      'reason: lifecycle.onCreated => drawer content open sync',
      {
        focusReason: ctx.open ? ctx.openFocusReason : ctx.returnFocusReason,
      }
    );
  });

  // C-LIFECYCLE-0002-I: bind presence after onCreated has synced initial open
  // from DRAWER_CONTEXT so initially open transitions do not receive a spurious
  // initial leave() before opening.
  overlay.bindPresence({
    enter: transition.controls.enter,
    leave: transition.controls.leave,
    present: transition.isPresent,
  });

  def.lifecycle.onMounted((run) => {
    mountedRun = run;
    const ctx = run.context.read(DRAWER_CONTEXT);
    currentContext = ctx;
    syncIdentity(ctx);
    syncAlert(ctx);
    syncA11yRelations(run, ctx);
    updateOpen(
      ctx.open && ctx.contentAdmitted,
      'reason: lifecycle.onMounted => drawer content open sync',
      {
        focusReason: ctx.open ? ctx.openFocusReason : ctx.returnFocusReason,
      }
    );
  });

  def.lifecycle.onUnmounted(() => {
    mountedRun = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    logicalRun = null;
    currentContext = null;
  });
  const readLiveContext = (run: import('@proto.ui/core').RunHandle<DrawerContentProps>) => {
    try {
      return run.context.read(DRAWER_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };

  overlay.open.watch((_ctx, event) => {
    if (event.type !== 'next' || event.next || event.reason !== 'escape') return;
    // A prior presence watcher may already have synchronously detached the view.
    // A reentrant reopen, disposal or Context rebind must not reuse that close.
    const run = logicalRun;
    const expectedRootId = currentContext?.rootId;
    if (!run || !expectedRootId || !open.get() || overlay.isOpen()) return;
    const ctx = readLiveContext(run);
    if (!ctx?.open || ctx.rootId !== expectedRootId) return;
    if (!requestDrawerOpen(run, false, 'escape', 'keyboard', expectedRootId)) return;
    // Request delivery can dispose, reparent or replace the controlled input.
    if (logicalRun !== run) return;
    const current = readLiveContext(run);
    if (
      current?.rootId === expectedRootId &&
      current.controlled &&
      current.open &&
      current.contentAdmitted &&
      open.get() &&
      sizing.hasAccepted() &&
      sizing.admitted.get()
    )
      overlay.openOverlay('controlled.sync');
  });

  boundary.subscribeOutside(() => {
    if (!overlay.isOpen()) return;
    const returnFocusReason: DrawerOpenFocusReason = 'pointer';
    const run = mountedRun;
    if (!run) return;
    const ctx = currentContext;
    if (!ctx) return;
    if (!ctx.open) return;
    if (alertProp.get()) return;

    requestDrawerOpen(run, false, 'outside.press', returnFocusReason);
  });

  def.rule({
    // 首次进入时 open 先于 isPresent 发布，投影器此时已经需要测量自然高度。
    when: (w) => w.all(w.state(open).eq(false), w.state(transition.isPresent).eq(false)),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
}

export const asDrawerContent = defineAsHook<
  DrawerContentProps,
  DrawerContentExposes,
  DrawerContentAsHookContract,
  DrawerContentHandles
>({
  name: 'as-drawer-content',
  setup: setupDrawerContent,
  projectHandle: projectDrawerContentHandle,
});

const drawerContent = definePrototype({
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
  name: 'base-drawer-content',
  setup(def) {
    setupDrawerContent(def);
  },
});

export default drawerContent;
