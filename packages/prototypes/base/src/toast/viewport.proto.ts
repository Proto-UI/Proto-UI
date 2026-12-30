import {
  defineAsHook,
  definePrototype,
  delay,
  type DefHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asAccessible, asFocusRoving, asOverlay } from '@proto.ui/hooks';
import {
  TOAST_DEFAULT_GAP,
  TOAST_POSITIONS,
  TOAST_SWIPE_DIRECTIONS,
  TOAST_VIEWPORT_CONTEXT,
  resolveToastGap,
  type ToastViewportContextValue,
} from './shared';
import type {
  ToastPosition,
  ToastSwipeDirection,
  ToastViewportProps,
  ToastViewportExposes,
  ToastViewportAsHookContract,
} from './types';

function resolvePosition(raw: unknown): ToastPosition {
  return typeof raw === 'string' && (TOAST_POSITIONS as readonly string[]).includes(raw)
    ? (raw as ToastPosition)
    : 'bottom-right';
}

function resolveSwipeDirection(raw: unknown): ToastSwipeDirection {
  return typeof raw === 'string' && (TOAST_SWIPE_DIRECTIONS as readonly string[]).includes(raw)
    ? (raw as ToastSwipeDirection)
    : 'right';
}

function resolveVisibleToasts(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 3;
}

function resolveViewportDuration(raw: unknown, provided: boolean): number | null {
  if (!provided) return null;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null;
}

function setup(def: DefHandle<ToastViewportProps, ToastViewportExposes>) {
  def.props.define({
    a11yLabel: { type: 'string', empty: 'fallback' },
    hotkey: { type: 'string', empty: 'fallback' },
    position: { type: 'enum', empty: 'fallback', options: [...TOAST_POSITIONS] },
    expand: { type: 'boolean', empty: 'fallback' },
    visibleToasts: { type: 'number', empty: 'fallback' },
    duration: { type: 'number', empty: 'fallback' },
    swipeDirection: { type: 'enum', empty: 'fallback', options: [...TOAST_SWIPE_DIRECTIONS] },
    gap: { type: 'number', empty: 'fallback' },
  });
  def.props.setDefaults({
    a11yLabel: 'Notifications',
    hotkey: 'F8',
    position: 'bottom-right',
    expand: false,
    visibleToasts: 3,
    swipeDirection: 'right',
    gap: TOAST_DEFAULT_GAP,
  });

  const label = def.state.string('label', 'Notifications');
  const position = def.state.enum('position', 'bottom-right', {
    options: TOAST_POSITIONS,
  });
  const expanded = def.state.bool('expanded', false);
  const paused = def.state.bool('paused', false);
  const hasOpen = def.state.bool('hasOpen', false);
  const frontHeight = def.state.numberRange('frontHeight', 0, {
    min: 0,
    max: 1_000_000,
    clamp: true,
  });
  const stackHeight = def.state.numberRange('stackHeight', 0, {
    min: 0,
    max: 1_000_000,
    clamp: true,
  });

  const overlay = asOverlay<ToastViewportProps>();
  overlay.configure({
    defaultOpen: true,
    portal: true,
    boundaryStack: false,
    modal: false,
    entry: 'manual',
    restore: 'none',
    closeOnEscape: false,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    closeOnAnchorPress: false,
    closeOnTriggerPress: false,
  });

  const a11y = asAccessible();
  a11y.role('region');
  a11y.name(label);

  const focus = asFocusRoving<ToastViewportProps>();
  focus.configure({ navigation: 'none', loop: false, entry: 'first' });

  const initialContext: ToastViewportContextValue = {
    position: 'bottom-right',
    expanded: false,
    paused: false,
    visibleToasts: 3,
    duration: null,
    swipeDirection: 'right',
    dismissEpoch: 0,
    dismissReason: 'viewport-dismiss',
    openIds: [],
    heights: {},
    gap: TOAST_DEFAULT_GAP,
    hoveredIds: [],
    tapped: false,
  };
  def.context.provide(TOAST_VIEWPORT_CONTEXT, initialContext);

  let currentRun: RunHandle<ToastViewportProps> | null = null;
  let hovered = false;
  let pressInside = false;
  let manualExpanded: boolean | null = null;
  let manualPause = false;
  let dismissEpoch = 0;
  let dismissReason = 'viewport-dismiss';
  let publishing = false;
  let previousHoveredIds: string[] = [];

  const sameStringList = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((value, index) => value === b[index]);

  const sameHeights = (a: Record<string, number>, b: Record<string, number>) => {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && a[key] === b[key]);
  };

  const sameContext = (prev: ToastViewportContextValue, next: ToastViewportContextValue) =>
    prev.position === next.position &&
    prev.expanded === next.expanded &&
    prev.paused === next.paused &&
    prev.visibleToasts === next.visibleToasts &&
    prev.duration === next.duration &&
    prev.swipeDirection === next.swipeDirection &&
    prev.dismissEpoch === next.dismissEpoch &&
    prev.dismissReason === next.dismissReason &&
    sameStringList(prev.openIds ?? [], next.openIds ?? []) &&
    sameHeights(prev.heights ?? {}, next.heights ?? {}) &&
    prev.gap === next.gap &&
    sameStringList(prev.hoveredIds ?? [], next.hoveredIds ?? []) &&
    prev.tapped === next.tapped;

  const derive = (run: RunHandle<ToastViewportProps>, ctx: ToastViewportContextValue) => {
    const p = run.props.get();
    const openIds = ctx.openIds ?? [];
    const hasOpenNow = openIds.length > 0;
    if (!hasOpenNow) {
      hovered = false;
      manualExpanded = null;
    }
    const tapped = ctx.tapped && openIds.length > 1;
    const heights = ctx.heights ?? {};
    const gap = resolveToastGap(p.gap);
    const visibleToasts = resolveVisibleToasts(p.visibleToasts);
    const nextPosition = resolvePosition(p.position);
    const cleanHoveredIds = hasOpenNow
      ? (ctx.hoveredIds ?? []).filter((item) => openIds.includes(item))
      : [];
    const nextExpanded =
      Boolean(p.expand) ||
      manualExpanded === true ||
      (manualExpanded === null && (hovered || tapped || cleanHoveredIds.length > 0));
    const nextPaused = manualPause || hovered || tapped || cleanHoveredIds.length > 0;
    const visibleIds = openIds.slice(0, visibleToasts);
    let visibleSum = 0;
    for (const visibleId of visibleIds) visibleSum += heights[visibleId] ?? 0;
    const nextFrontHeight = visibleIds.length > 0 ? (heights[visibleIds[0]] ?? 0) : 0;
    const nextStackHeight =
      visibleIds.length === 0
        ? 0
        : (nextExpanded ? visibleSum : nextFrontHeight) + Math.max(0, visibleIds.length - 1) * gap;
    const nextContext: ToastViewportContextValue = {
      position: nextPosition,
      expanded: nextExpanded,
      paused: nextPaused,
      visibleToasts,
      duration: resolveViewportDuration(p.duration, run.props.isProvided('duration')),
      swipeDirection: resolveSwipeDirection(p.swipeDirection),
      dismissEpoch,
      dismissReason,
      openIds,
      heights,
      gap,
      hoveredIds: cleanHoveredIds,
      tapped,
    };
    return {
      label: p.a11yLabel ?? 'Notifications',
      position: nextPosition,
      expanded: nextExpanded,
      paused: nextPaused,
      hasOpen: hasOpenNow,
      frontHeight: nextFrontHeight,
      stackHeight: nextStackHeight,
      context: nextContext,
    };
  };

  const publish = (run: RunHandle<ToastViewportProps> | null) => {
    if (!run) return;
    const ctx = run.context.read(TOAST_VIEWPORT_CONTEXT);
    const next = derive(run, ctx);
    previousHoveredIds = next.context.hoveredIds;
    label.set(next.label, 'reason: toast viewport name');
    position.set(next.position, 'reason: toast viewport position');
    expanded.set(next.expanded, 'reason: toast viewport expand');
    paused.set(next.paused, 'reason: toast viewport pause');
    hasOpen.set(next.hasOpen, 'reason: toast viewport open stack presence');
    frontHeight.set(next.frontHeight, 'reason: toast viewport front height');
    stackHeight.set(next.stackHeight, 'reason: toast viewport stack height');
    if (sameContext(ctx, next.context)) return;
    publishing = true;
    try {
      run.context.update(TOAST_VIEWPORT_CONTEXT, () => next.context);
    } finally {
      publishing = false;
    }
  };

  const untap = (run: RunHandle<ToastViewportProps> | null) =>
    run?.context.update(TOAST_VIEWPORT_CONTEXT, (prev) =>
      prev.tapped ? { ...prev, tapped: false } : prev
    );

  def.context.subscribe(TOAST_VIEWPORT_CONTEXT, (run, next) => {
    currentRun = run;
    if (publishing) return;
    const nextHovered = (next.hoveredIds ?? []).filter((item) =>
      (next.openIds ?? []).includes(item)
    );
    if (next.tapped && !expanded.get() && manualExpanded === false) manualExpanded = null;
    const gainedHover = nextHovered.some((item) => !previousHoveredIds.includes(item));
    previousHoveredIds = nextHovered;
    // A fresh pointer enter on a Toast expands again even after an explicit
    // collapse; mere height/context refreshes do not undo setExpanded(false).
    if (gainedHover && manualExpanded === false) manualExpanded = null;
    const nextHasOpen = next.openIds.length > 0;
    if (hasOpen.get() !== nextHasOpen) {
      hasOpen.set(nextHasOpen, 'reason: toast viewport open stack presence');
    }
    publish(run);
  });

  def.expose.state('position', position);
  def.expose.state('expanded', expanded);
  def.expose.state('paused', paused);
  def.expose.state('hasOpen', hasOpen);
  def.expose.state('frontHeight', frontHeight);
  def.expose.state('stackHeight', stackHeight);
  def.expose.method('focusFirst', () => focus.focusFirst());
  def.expose.method('setExpanded', (next: boolean) => {
    manualExpanded = next === true;
    if (!next) untap(currentRun);
    publish(currentRun);
  });
  def.expose.method('toggleExpanded', () => {
    const next = !expanded.get();
    manualExpanded = next;
    if (!next) {
      hovered = false;
      untap(currentRun);
    }
    publish(currentRun);
  });
  def.expose.method('pauseAll', () => {
    manualPause = true;
    publish(currentRun);
  });
  def.expose.method('resumeAll', () => {
    manualPause = false;
    publish(currentRun);
  });
  def.expose.method('dismissAll', (reason = 'viewport-dismiss') => {
    dismissEpoch++;
    dismissReason = reason;
    publish(currentRun);
  });

  const sync = (run: RunHandle<ToastViewportProps>) => {
    currentRun = run;
    publish(run);
  };
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUnmounted(() => {
    hovered = false;
    manualExpanded = null;
    const run = currentRun;
    if (run && (run.context.read(TOAST_VIEWPORT_CONTEXT).hoveredIds ?? []).length > 0) {
      run.context.update(TOAST_VIEWPORT_CONTEXT, (prev) => ({
        ...prev,
        hoveredIds: [],
      }));
    }
    publish(run);
  });
  def.lifecycle.onBeforeDispose(() => {
    currentRun = null;
  });
  def.props.watch(
    ['a11yLabel', 'position', 'expand', 'visibleToasts', 'duration', 'swipeDirection', 'gap'],
    sync
  );

  def.event.on('pointer.enter', (run, event) => {
    currentRun = run;
    if (event.pointerType === 'touch') return;
    if (run.context.read(TOAST_VIEWPORT_CONTEXT).openIds.length === 0) return;
    hovered = true;
    if (manualExpanded === false) manualExpanded = null;
    publish(run);
  });
  const releaseHover = (run: RunHandle<ToastViewportProps>) => {
    currentRun = run;
    hovered = false;
    const ctx = run.context.read(TOAST_VIEWPORT_CONTEXT);
    if ((ctx.hoveredIds ?? []).length > 0) {
      run.context.update(TOAST_VIEWPORT_CONTEXT, (prev) =>
        (prev.hoveredIds ?? []).length === 0 ? prev : { ...prev, hoveredIds: [] }
      );
    }
    publish(run);
  };
  // A press on a part belongs to that part alone, its release also comes here.
  def.event.on('pointer.up', () => {
    pressInside = true;
  });
  def.event.onGlobal('pointer.up', () => {
    // The release may reach this listener before the one above.
    delay(0, () => {
      const inside = pressInside;
      pressInside = false;
      if (!inside) untap(currentRun);
    });
  });
  def.event.on('pointer.leave', releaseHover);
  def.event.on('pointer.cancel', releaseHover);
  def.event.onGlobal('key.down', (run, event) => {
    if (event.key !== run.props.get().hotkey) return;
    event.control.requestDefaultActionPrevention({
      reason: 'toast.focus-hotkey',
      source: 'base-toast-viewport',
    });
    focus.focusFirst();
  });
}

export const asToastViewport = defineAsHook<
  ToastViewportProps,
  ToastViewportExposes,
  ToastViewportAsHookContract
>({ name: 'as-toast-viewport', setup });
export default definePrototype({ name: 'base-toast-viewport', setup });
