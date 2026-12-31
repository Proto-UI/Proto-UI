import {
  defineAsHook,
  definePrototype,
  delay,
  tw,
  type DefHandle,
  type RunHandle,
  type DelayTask,
} from '@proto.ui/core';
import { asAccessible, asAxisInput } from '@proto.ui/hooks';
import { asTransition, coast } from '../tools';
import {
  TOAST_CONTEXT,
  TOAST_FAMILY,
  TOAST_POSITIONS,
  TOAST_STACK_TIERS,
  TOAST_TYPES,
  TOAST_VIEWPORT_CONTEXT,
  createToastId,
  resolveToastGap,
  type ToastViewportContextValue,
} from './shared';
import { measureToastElement } from './measure';
import type {
  ToastPosition,
  ToastStackTier,
  ToastSwipeDirection,
  ToastType,
  ToastRootProps,
  ToastRootExposes,
  ToastRootAsHookContract,
} from './types';

const USER_DISMISS_REASONS = ['close', 'escape', 'swipe'] as const;

function resolveType(raw: unknown): ToastType {
  return typeof raw === 'string' && (TOAST_TYPES as readonly string[]).includes(raw)
    ? (raw as ToastType)
    : 'default';
}

function resolvePosition(raw: unknown, fallback: ToastPosition): ToastPosition {
  return typeof raw === 'string' && (TOAST_POSITIONS as readonly string[]).includes(raw)
    ? (raw as ToastPosition)
    : fallback;
}

function setup(def: DefHandle<ToastRootProps, ToastRootExposes>) {
  def.anatomy.claim(TOAST_FAMILY, { role: 'root' });
  // Reconcile retained facts and controlled open props before Transition starts or leaves.
  def.lifecycle.onMounted((run) => {
    currentRun = run;
    const view = viewEpoch,
      next = open.get();
    if (run.context.read(TOAST_CONTEXT).open !== next) {
      run.context.update(TOAST_CONTEXT, {
        id,
        open: next,
        type: toastType.get(),
        dismissible: dismissible.get(),
      });
    }
    if (currentRun !== run || viewEpoch !== view) return;
    if (next) transition.controls.enter();
    else transition.controls.leave();
  });
  def.props.define({
    open: { type: 'boolean', empty: 'fallback' },
    duration: { type: 'number', empty: 'fallback' },
    paused: { type: 'boolean', empty: 'fallback' },
    politeness: { type: 'enum', empty: 'fallback', options: ['polite', 'assertive'] },
    type: { type: 'enum', empty: 'fallback', options: [...TOAST_TYPES] },
    dismissible: { type: 'boolean', empty: 'fallback' },
    position: { type: 'enum', empty: 'fallback', options: [...TOAST_POSITIONS] },
    hideOverflow: { type: 'boolean', empty: 'fallback' },
  });
  def.props.watch(
    ['open', 'duration', 'paused', 'politeness', 'type', 'dismissible', 'position', 'hideOverflow'],
    (run, next, prev) => onPropsChange(run, next, prev)
  );
  const transition = asTransition();
  transition.configure({ enterDuration: 0, leaveDuration: 0 });
  def.props.setDefaults({
    defaultOpen: true,
    paused: false,
    type: 'default',
    dismissible: true,
    hideOverflow: true,
  });

  const open = def.state.bool('open', true),
    paused = def.state.bool('paused', false),
    toastType = def.state.enum('type', 'default', { options: TOAST_TYPES }),
    dismissible = def.state.bool('dismissible', true),
    position = def.state.enum('position', 'bottom-right', {
      options: TOAST_POSITIONS,
    }),
    expanded = def.state.bool('expanded', false),
    stackTier = def.state.enum('stackTier', 'front', { options: TOAST_STACK_TIERS }),
    stackIndex = def.state.numberDiscrete('stackIndex', 0),
    stackOffset = def.state.numberRange('stackOffset', 0, {
      min: 0,
      max: 1_000_000,
      clamp: true,
    }),
    frontHeight = def.state.numberRange('frontHeight', 0, {
      min: 0,
      max: 1_000_000,
      clamp: true,
    }),
    cardHeight = def.state.numberRange('cardHeight', 0, {
      min: 0,
      max: 1_000_000,
      clamp: true,
    }),
    swipeOffset = def.state.numberRange('swipeOffset', 0, {
      min: -1_000_000,
      max: 1_000_000,
      clamp: true,
    }),
    swipingState = def.state.bool('swiping', false),
    limited = def.state.bool('limited', false),
    role = def.state.string('role', 'status'),
    live = def.state.string('live', 'polite'),
    atomic = def.state.bool('atomic', true);

  const a11y = asAccessible();
  a11y.role(role);
  a11y.state('live', live);
  a11y.state('atomic', atomic);
  a11y.tree({ hidden: limited });

  const swipeInput = asAxisInput<ToastRootProps>();
  swipeInput.configure({ anatomy: TOAST_FAMILY, inputRole: 'root', geometryRole: 'root' });

  const id = createToastId();
  def.context.provide(TOAST_CONTEXT, { id, open: true, type: 'default', dismissible: true });
  def.context.subscribe(TOAST_CONTEXT);

  a11y.relation('labelledBy', {
    target: { kind: 'part', family: TOAST_FAMILY, role: 'title', key: 'title' },
  });
  a11y.relation('describedBy', {
    target: { kind: 'part', family: TOAST_FAMILY, role: 'description', key: 'description' },
  });

  def.expose.state('open', open);
  def.expose.state('paused', paused);
  def.expose.state('type', toastType);
  def.expose.state('dismissible', dismissible);
  def.expose.state('position', position);
  def.expose.state('expanded', expanded);
  def.expose.state('stackTier', stackTier);
  def.expose.state('stackIndex', stackIndex);
  def.expose.state('stackOffset', stackOffset);
  def.expose.state('frontHeight', frontHeight);
  def.expose.state('cardHeight', cardHeight);
  def.expose.state('swipeOffset', swipeOffset);
  def.expose.state('swiping', swipingState);
  def.expose.state('limited', limited);
  def.expose.event('openChange', { payload: 'json' });

  let currentRun: RunHandle<ToastRootProps> | null = null,
    task: DelayTask | null = null,
    started = 0,
    remaining = 5000,
    mounted = false,
    hovered = false,
    swiping = false,
    manualPause = false,
    viewportPaused = false,
    viewportDuration: number | null = null,
    swipeDirection: ToastSwipeDirection = 'right',
    seenDismissEpoch = 0,
    expired = false;
  let epoch = 0;
  let viewEpoch = 0;
  let measuredWidth = 0;
  let measuredHeight = 0;
  let observedHost: Element | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let measurementRetryScheduled = false;
  let measurementRetries = 0;
  const focusedItems = new Set<string>();

  const duration = () => {
    const run = currentRun;
    if (!run) return 5000;
    if (run.props.isProvided('duration')) {
      const n = run.props.get().duration;
      return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 5000;
    }
    if (toastType.get() === 'loading') return 0;
    if (viewportDuration !== null) return viewportDuration;
    return 5000;
  };

  const syncPoliteness = (run: RunHandle<ToastRootProps>) => {
    const p = run.props.get();
    const resolved = run.props.isProvided('politeness')
      ? (p.politeness ?? 'polite')
      : toastType.get() === 'error'
        ? 'assertive'
        : 'polite';
    live.set(resolved, 'reason: toast live priority');
    role.set(resolved === 'assertive' ? 'alert' : 'status', 'reason: toast role');
  };

  const cancel = (preserve = false) => {
    if (task && preserve) remaining = Math.max(0, remaining - Math.max(0, Date.now() - started));
    task?.cancel();
    task = null;
    epoch++;
  };

  const request = (
    next: boolean,
    reason: string,
    options: { preserveSwipeOffset?: boolean } = {}
  ) => {
    const run = currentRun;
    if (!run || open.get() === next) return;
    if (!next && !dismissible.get() && (USER_DISMISS_REASONS as readonly string[]).includes(reason))
      return;
    const view = viewEpoch;
    if (!run.props.isProvided('open')) apply(next, options);
    if (currentRun !== run || viewEpoch !== view) return;
    run.expose.emit('openChange', { open: next, reason });
  };

  const schedule = () => {
    cancel();
    if (!mounted || !open.get() || paused.get() || expired || duration() === 0) return;
    const generation = epoch;
    started = Date.now();
    task = delay(remaining, () => {
      if (generation !== epoch || !mounted || !open.get() || paused.get()) return;
      task = null;
      expired = true;
      request(false, 'timeout');
    });
  };

  const syncViewportMembership = (run: RunHandle<ToastRootProps> | null, isOpen: boolean) => {
    if (!run) return;
    const vp = run.context.tryRead(TOAST_VIEWPORT_CONTEXT);
    if (!vp) return;
    if (isOpen) {
      // Membership synchronization is not a new opening. In particular,
      // controlled prop updates must preserve the existing notification order.
      if (vp.openIds.includes(id)) return;
      run.context.tryUpdate(TOAST_VIEWPORT_CONTEXT, (prev) =>
        prev.openIds.includes(id) ? prev : { ...prev, openIds: [id, ...prev.openIds] }
      );
      return;
    }
    const inOpen = vp.openIds.includes(id);
    const hasHeight = Object.prototype.hasOwnProperty.call(vp.heights, id);
    const hasHover = vp.hoveredIds.includes(id);
    if (!inOpen && !hasHeight && !hasHover) return;
    run.context.tryUpdate(TOAST_VIEWPORT_CONTEXT, (prev) => {
      const nextInOpen = prev.openIds.includes(id);
      const nextHasHeight = Object.prototype.hasOwnProperty.call(prev.heights, id);
      const nextHasHover = prev.hoveredIds.includes(id);
      if (!nextInOpen && !nextHasHeight && !nextHasHover) return prev;
      let heights = prev.heights;
      if (nextHasHeight) {
        heights = { ...prev.heights };
        delete heights[id];
      }
      return {
        ...prev,
        openIds: nextInOpen ? prev.openIds.filter((item) => item !== id) : prev.openIds,
        heights,
        hoveredIds: nextHasHover ? prev.hoveredIds.filter((item) => item !== id) : prev.hoveredIds,
      };
    });
  };

  const applyStackMetrics = (vp: ToastViewportContextValue | null, idxOverride?: number) => {
    const openNow = open.get();
    const openIds = vp?.openIds ?? [];
    const heights = vp?.heights ?? {};
    const gap = resolveToastGap(vp?.gap);
    const idx = typeof idxOverride === 'number' ? idxOverride : vp ? openIds.indexOf(id) : 0;
    const ownHeight = openNow ? (vp ? (heights[id] ?? measuredHeight) : measuredHeight) : 0;
    const front = vp
      ? openIds.length > 0
        ? (heights[openIds[0]] ?? 0)
        : 0
      : openNow
        ? measuredHeight
        : 0;
    cardHeight.set(ownHeight, 'reason: toast measured card height');
    frontHeight.set(front, 'reason: toast measured front height');
    let offset = 0;
    if (vp && openNow && idx > 0) {
      for (let index = 0; index < idx; index++) {
        offset += (heights[openIds[index]] ?? 0) + gap;
      }
    }
    stackOffset.set(offset, 'reason: toast cumulative stack offset');
  };

  const unregisterHeight = (run: RunHandle<ToastRootProps> | null) => {
    if (!run) return;
    run.context.tryUpdate(TOAST_VIEWPORT_CONTEXT, (prev) => {
      const prevHeights = prev.heights ?? {};
      if (!Object.prototype.hasOwnProperty.call(prevHeights, id)) return prev;
      const heights = { ...prevHeights };
      delete heights[id];
      return { ...prev, heights };
    });
  };

  const registerHeight = (run: RunHandle<ToastRootProps> | null, height: number) => {
    if (!run) return;
    run.context.tryUpdate(TOAST_VIEWPORT_CONTEXT, (prev) => {
      const prevHeights = prev.heights ?? {};
      if (prevHeights[id] === height) return prev;
      return { ...prev, heights: { ...prevHeights, [id]: height } };
    });
  };

  const syncHoveredRegistration = (run: RunHandle<ToastRootProps> | null, present: boolean) => {
    if (!run) return;
    run.context.tryUpdate(TOAST_VIEWPORT_CONTEXT, (prev) => {
      const prevHovered = prev.hoveredIds ?? [];
      const has = prevHovered.includes(id);
      if (present === has) return prev;
      return present
        ? { ...prev, hoveredIds: [...prevHovered, id] }
        : { ...prev, hoveredIds: prevHovered.filter((item) => item !== id) };
    });
  };

  const readHostElement = (run: RunHandle<ToastRootProps> | null): Element | null => {
    if (!run) return null;
    let raw: unknown;
    try {
      raw = run.host?.get?.();
    } catch {
      return null;
    }
    if (!raw || typeof raw !== 'object') return null;
    if (typeof (raw as Element).getBoundingClientRect !== 'function') return null;
    return raw as Element;
  };

  const detachMeasurement = () => {
    try {
      resizeObserver?.disconnect?.();
    } catch {
      /* observer may already be torn down by its owner */
    }
    resizeObserver = null;
    observedHost = null;
  };

  const requestMeasurement = (run: RunHandle<ToastRootProps> | null) => {
    // ResizeObserver and microtask callbacks run outside an owner update phase.
    // Re-entering through run.update() lets onUpdated publish measurements in a
    // legal state/context phase instead of mutating from an external callback.
    if (!mounted || !run) return;
    try {
      run.update();
    } catch {
      /* the owner may already be retiring */
    }
  };

  const ensureSizeObserver = (host: Element) => {
    if (observedHost === host) return;
    detachMeasurement();
    observedHost = host;
    const view = host.ownerDocument?.defaultView as
      | (Window & { ResizeObserver?: typeof ResizeObserver })
      | null
      | undefined;
    const Observer = typeof ResizeObserver !== 'undefined' ? ResizeObserver : view?.ResizeObserver;
    if (typeof Observer !== 'function') return;
    try {
      const observer = new Observer(() => {
        requestMeasurement(currentRun);
      });
      observer.observe(host);
      resizeObserver = observer;
    } catch {
      resizeObserver = null;
    }
  };

  const measureNow = (run: RunHandle<ToastRootProps> | null) => {
    if (!mounted || !run) return;
    const host = readHostElement(run);
    if (!host) return;
    ensureSizeObserver(host);
    const size = measureToastElement(host);
    measuredWidth = size.width;
    // Collapsed back cards may be height-clamped to the front card by styled
    // libraries. Keep the previously measured natural height so expanded
    // offsets and viewport extents still reflect the real card.
    const canMeasureHeight = expanded.get() || stackIndex.get() === 0 || measuredHeight === 0;
    if (canMeasureHeight) {
      measuredHeight = size.height;
      if (open.get()) registerHeight(run, measuredHeight);
    }
    applyStackMetrics(run.context.tryRead(TOAST_VIEWPORT_CONTEXT));
  };

  const retryAttachMeasurement = (run: RunHandle<ToastRootProps> | null) => {
    if (!mounted || !run) return;
    if (readHostElement(run)) {
      measurementRetries = 0;
      measureNow(run);
      return;
    }
    if (measurementRetryScheduled || measurementRetries >= 2) return;
    measurementRetries++;
    measurementRetryScheduled = true;
    queueMicrotask(() => {
      measurementRetryScheduled = false;
      if (!mounted) return;
      const active = currentRun ?? run;
      if (!active) return;
      if (readHostElement(active)) {
        measurementRetries = 0;
        requestMeasurement(active);
      } else {
        retryAttachMeasurement(active);
      }
    });
  };

  const setSwiping = (next: boolean) => {
    swiping = next;
    swipingState.set(next, 'reason: toast swipe active');
  };

  transition.transitionState.watch((_run, event) => {
    if (event.type === 'next' && event.next === 'closed') {
      swipeOffset.set(0, 'reason: toast swipe offset');
    }
  });

  const apply = (next: boolean, options: { preserveSwipeOffset?: boolean } = {}) => {
    const run = currentRun,
      view = viewEpoch;
    const changed = open.get() !== next;
    open.set(next, 'reason: toast open owner');
    if (currentRun !== run || viewEpoch !== view) return;
    currentRun?.context.update(TOAST_CONTEXT, {
      id,
      open: next,
      type: toastType.get(),
      dismissible: dismissible.get(),
    });
    if (currentRun !== run || viewEpoch !== view) return;
    syncViewportMembership(currentRun, next);
    if (currentRun !== run || viewEpoch !== view) return;
    if (next) {
      swipeOffset.set(0, 'reason: toast swipe offset');
      if (changed) {
        remaining = duration();
        expired = false;
      }
      transition.controls.enter();
      if (changed && currentRun === run && viewEpoch === view) {
        schedule();
      }
      retryAttachMeasurement(currentRun);
    } else {
      cancel();
      hovered = false;
      setSwiping(false);
      if (!options.preserveSwipeOffset) {
        swipeOffset.set(0, 'reason: toast swipe offset');
      }
      syncHoveredRegistration(currentRun, false);
      unregisterHeight(currentRun);
      focusedItems.clear();
      syncPaused();
      if (currentRun !== run || viewEpoch !== view) return;
      transition.controls.leave();
    }
    if (run && currentRun === run && viewEpoch === view) {
      applyStackMetrics(run.context.tryRead(TOAST_VIEWPORT_CONTEXT));
    }
    syncSwipeInput();
  };

  const syncSwipeInput = () => {
    const enabled = mounted && open.get() && dismissible.get() && swipeDirection !== 'none';
    const horizontal = swipeDirection === 'left' || swipeDirection === 'right';
    swipeInput.sync({
      // A tap belongs to nested Action/Close controls until a directional drag wins.
      activation: 'directional',
      axis: horizontal ? 'horizontal' : 'vertical',
      direction: 'ltr',
      disabled: !enabled,
      readOnly: false,
      reverse: swipeDirection === 'left' || swipeDirection === 'up',
    });
  };

  const syncPaused = () => {
    const next =
      manualPause ||
      hovered ||
      swiping ||
      viewportPaused ||
      focusedItems.size > 0 ||
      !!currentRun?.props.get().paused;
    if (next === paused.get()) return;
    const run = currentRun,
      view = viewEpoch;
    paused.set(next, 'reason: toast interaction pause');
    if (currentRun !== run || viewEpoch !== view) return;
    if (next) cancel(true);
    else schedule();
  };

  const syncViewport = (run: RunHandle<ToastRootProps>) => {
    const view = viewEpoch;
    const previousDuration = duration();
    const vp = run.context.tryRead(TOAST_VIEWPORT_CONTEXT);
    const vpPos = vp?.position ?? 'bottom-right';
    const nextPos = run.props.isProvided('position')
      ? resolvePosition(run.props.get().position, vpPos)
      : vpPos;
    position.set(nextPos, 'reason: toast position');
    expanded.set(!!vp?.expanded, 'reason: toast viewport expanded');
    const idx = vp ? vp.openIds.indexOf(id) : 0;
    const limit = vp?.visibleToasts ?? 3;
    stackIndex.set(idx, 'reason: toast opening chronology');
    limited.set(idx >= limit, 'reason: toast visible window');
    const nextTier: ToastStackTier =
      idx <= 0
        ? 'front'
        : idx >= limit
          ? 'overflow'
          : idx === 1
            ? 'second'
            : idx === 2
              ? 'third'
              : 'back';
    stackTier.set(nextTier, 'reason: toast stack tier');
    applyStackMetrics(vp, idx);
    viewportPaused = !!vp?.paused;
    viewportDuration = vp?.duration ?? null;
    const nextDuration = duration();
    const durationChanged = nextDuration !== previousDuration;
    if (durationChanged) {
      cancel();
      remaining = nextDuration;
      expired = false;
    }
    swipeDirection = vp?.swipeDirection ?? 'right';
    syncSwipeInput();
    syncPaused();
    if (currentRun !== run || viewEpoch !== view) return;
    if (durationChanged && !task) schedule();
    if (vp && vp.dismissEpoch > seenDismissEpoch) {
      seenDismissEpoch = vp.dismissEpoch;
      if (open.get()) request(false, vp.dismissReason || 'viewport-dismiss');
    }
  };

  def.context.trySubscribe(TOAST_VIEWPORT_CONTEXT, (run) => {
    currentRun = run;
    syncViewport(run);
  });

  def.expose.method('openToast', () => request(true, 'programmatic'));
  def.expose.method('close', (reason = 'programmatic') => request(false, reason));
  def.expose.method('pause', () => {
    manualPause = true;
    syncPaused();
  });
  def.expose.method('resume', () => {
    manualPause = false;
    syncPaused();
  });

  def.lifecycle.onCreated((run) => {
    currentRun = run;
    const p = run.props.get();
    const vp = run.context.tryRead(TOAST_VIEWPORT_CONTEXT);
    seenDismissEpoch = vp?.dismissEpoch ?? 0;
    toastType.set(resolveType(p.type), 'reason: toast semantic type');
    dismissible.set(p.dismissible !== false, 'reason: toast dismissible');
    syncViewport(run);
    remaining = duration();
    syncPoliteness(run);
    apply(run.props.isProvided('open') ? !!p.open : p.defaultOpen !== false);
    syncPaused();
  });

  def.lifecycle.onMounted((run) => {
    currentRun = run;
    mounted = true;
    if (open.get()) syncViewportMembership(run, true);
    syncViewport(run);
    syncPaused();
    schedule();
    retryAttachMeasurement(run);
  });

  def.lifecycle.onUpdated((run) => {
    currentRun = run;
    if (mounted && open.get()) measureNow(run);
  });

  def.lifecycle.onUnmounted((run) => {
    syncViewportMembership(run, false);
    unregisterHeight(run);
    syncHoveredRegistration(run, false);
    detachMeasurement();
    measuredWidth = 0;
    measuredHeight = 0;
    measurementRetries = 0;
    measurementRetryScheduled = false;
    viewEpoch++;
    mounted = false;
    hovered = false;
    setSwiping(false);
    swipeOffset.set(0, 'reason: toast swipe offset');
    cardHeight.set(0, 'reason: toast measured card height');
    frontHeight.set(0, 'reason: toast measured front height');
    stackOffset.set(0, 'reason: toast cumulative stack offset');
    viewportPaused = false;
    focusedItems.clear();
    syncSwipeInput();
    syncPaused();
    cancel();
  });

  def.lifecycle.onBeforeDispose(() => {
    detachMeasurement();
    currentRun = null;
  });

  const onPropsChange = (
    run: RunHandle<ToastRootProps>,
    next: Readonly<ToastRootProps>,
    prev: Readonly<ToastRootProps>
  ) => {
    currentRun = run;
    const view = viewEpoch;
    const nextType = resolveType(next.type);
    const nextDismissible = next.dismissible !== false;
    const typeChanged = toastType.get() !== nextType;
    toastType.set(nextType, 'reason: toast semantic type');
    dismissible.set(nextDismissible, 'reason: toast dismissible');
    syncPoliteness(run);
    if (!run.props.isProvided('open')) {
      run.context.update(TOAST_CONTEXT, {
        id,
        open: open.get(),
        type: nextType,
        dismissible: nextDismissible,
      });
    }
    syncViewport(run);
    if (run.props.isProvided('open'))
      apply(!!next.open, {
        preserveSwipeOffset: !next.open && !swiping && swipeOffset.get() !== 0,
      });
    if (currentRun !== run || viewEpoch !== view) return;
    if (next.duration !== prev.duration || typeChanged) {
      remaining = duration();
      expired = false;
      schedule();
    }
    syncSwipeInput();
    syncPaused();
  };

  def.expose.method('__setFocused', (itemId, focused) => {
    if (!mounted || !open.get()) return;
    if (focused) focusedItems.add(itemId);
    else focusedItems.delete(itemId);
    syncPaused();
  });

  swipeInput.on((run, sample) => {
    currentRun = run;
    if (!mounted || !open.get()) return;
    if (sample.phase === 'start') {
      swiped = true;
      setSwiping(true);
      swipeOffset.set(0, 'reason: toast swipe offset');
      syncPaused();
      return;
    }
    if (sample.phase === 'cancel') {
      setSwiping(false);
      swipeOffset.set(0, 'reason: toast swipe offset');
      syncPaused();
      return;
    }
    if (sample.phase === 'move') {
      setSwiping(true);
      const directionSign = swipeDirection === 'left' || swipeDirection === 'up' ? -1 : 1;
      const horizontal = swipeDirection === 'left' || swipeDirection === 'right';
      const extent = horizontal ? measuredWidth : measuredHeight;
      const delta = sample.totalDelta;
      const offset = extent > 0 && Number.isFinite(delta) ? delta * extent * directionSign : 0;
      swipeOffset.set(Object.is(offset, -0) ? 0 : offset, 'reason: toast swipe offset');
      return;
    }
    if (sample.phase === 'end') {
      const active = swiping;
      const { totalDelta, velocity } = sample;
      // Far enough, or thrown so that it would come to rest past its middle. A throw back stays.
      const away = totalDelta >= 0.3 && !(velocity! < 0);
      const dismiss = active && currentRun === run && (away || coast(totalDelta, velocity) >= 0.5);
      setSwiping(false);
      if (!dismiss) swipeOffset.set(0, 'reason: toast swipe offset');
      syncPaused();
      if (dismiss) {
        const view = viewEpoch;
        request(false, 'swipe', { preserveSwipeOffset: true });
        if (currentRun === run && viewEpoch === view && open.get() && !swiping)
          swipeOffset.set(0, 'reason: toast swipe dismissal refused');
      }
    }
  });

  def.event.on('pointer.enter', (_run, event) => {
    if (!open.get()) return;
    hovered = true;
    syncPaused();
    // A finger only comes to press or swipe.
    if (event.pointerType === 'touch') return;
    syncHoveredRegistration(currentRun, true);
  });
  let swiped = false;
  def.event.on('pointer.up', (run, event) => {
    const taps = event.pointerType === 'touch' && !swiped;
    swiped = false;
    if (!taps || !open.get() || expanded.get()) return;
    run.context.tryUpdate(TOAST_VIEWPORT_CONTEXT, (prev) =>
      prev.tapped || prev.openIds.length < 2 ? prev : { ...prev, tapped: true }
    );
  });
  def.event.on('pointer.leave', () => {
    hovered = false;
    syncPaused();
    syncHoveredRegistration(currentRun, false);
  });
  def.event.on('pointer.cancel', () => {
    swiped = false;
    hovered = false;
    syncPaused();
    syncHoveredRegistration(currentRun, false);
  });
  def.event.onGlobal('key.down', (_run, event) => {
    if (event.key === 'Escape' && (focusedItems.size > 0 || hovered) && open.get()) {
      request(false, 'escape');
    }
  });
  def.rule({
    when: (w) => w.state(transition.isPresent).eq(false),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
  def.rule({
    when: (w) => w.all(w.state(limited).eq(true), w.prop('hideOverflow').eq(true)),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
}

export const asToastRoot = defineAsHook<ToastRootProps, ToastRootExposes, ToastRootAsHookContract>({
  name: 'as-toast-root',
  setup,
});
export default definePrototype({ name: 'base-toast-root', setup });
