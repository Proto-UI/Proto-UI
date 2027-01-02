import {
  asAccessible,
  defineAsHook,
  definePrototype,
  delay,
  list,
  tw,
  type AccessibleRoleValue,
  type AccessibleLiveValue,
  type ActionContext,
  type AxisSample,
  type Definition,
  type GeometrySample,
  type KeyFacts,
  type PointerFacts,
  type PresenceConfigurePatch,
} from '@proto.ui/core/authoring';
import { setupOverlayPresence } from '../behaviors/overlay-presence';
import { coast } from '../tools/coast';
import {
  TOAST_CONTEXT,
  TOAST_DEFAULT_DURATION,
  TOAST_FAMILY,
  TOAST_STACK_FAMILY,
  TOAST_VIEWPORT_CONTEXT,
} from './authoring';
import type { ToastPosition, ToastStackTier, ToastSwipeDirection, ToastType } from './types';

/** A library whose cards fade past the visible ones keeps them in the view: `hideOverflow: false`. */
export function setupToastRoot(def: Definition, { hideOverflow = true } = {}) {
  def.anatomy.claim(TOAST_FAMILY, { role: 'root' });
  def.anatomy.claim(TOAST_STACK_FAMILY, { role: 'toast' });
  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: true, empty: 'fallback' },
    duration: { type: 'number', optional: true, empty: 'fallback' },
    paused: { type: 'boolean', default: false, empty: 'fallback' },
    politeness: {
      type: 'enum',
      options: ['polite', 'assertive'],
      optional: true,
      empty: 'fallback',
    },
    type: {
      type: 'enum',
      options: ['default', 'success', 'info', 'warning', 'error', 'loading'],
      default: 'default',
      empty: 'fallback',
    },
    dismissible: { type: 'boolean', default: true, empty: 'fallback' },
    position: {
      type: 'enum',
      options: [
        'top-left',
        'top-center',
        'top-right',
        'bottom-left',
        'bottom-center',
        'bottom-right',
      ],
      optional: true,
      empty: 'fallback',
    },
    hideOverflow: { type: 'boolean', default: hideOverflow, empty: 'fallback' },
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      default: 'reverse',
      empty: 'fallback',
    },
  });
  const viewport = def.context.consumeOptional(TOAST_VIEWPORT_CONTEXT);

  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const owned = read.get(props.open);
      return owned.kind === 'present' ? owned.value : read.get(props.defaultOpen);
    },
  });
  const toastId = def.state.define<string>('toastId', { initialize: () => '' });
  const mounted = def.state.define<boolean>('mounted', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const manualPause = def.state.define<boolean>('manualPause', { initialize: () => false });
  const focusedItems = def.state.define<readonly string[]>('focusedItems', {
    initialize: () => [],
  });
  const swiping = def.state.define<boolean>('swiping', { initialize: () => false });
  // Whether the press that is ending was a swipe and not a tap.
  const swiped = def.state.define<boolean>('swiped', { initialize: () => false });
  const swipeOffset = def.state.define<number>('swipeOffset', { initialize: () => 0 });
  // Where a controlled toast was let go. Its owner may still accept the dismissal.
  const releasedAt = def.state.define<number>('releasedAt', { initialize: () => 0 });
  const measuredWidth = def.state.define<number>('measuredWidth', { initialize: () => 0 });
  const measuredHeight = def.state.define<number>('measuredHeight', { initialize: () => 0 });
  // A new view is measured again.
  const views = def.state.define<number>('views', { initialize: () => 0 });
  const seenDismissEpoch = def.state.define<number>('seenDismissEpoch', { initialize: () => 0 });
  const requests = def.state.define<number>('requests', { initialize: () => 0 });
  const askedOpen = def.state.define<boolean>('askedOpen', { initialize: () => false });
  const askedReason = def.state.define<string>('askedReason', { initialize: () => '' });
  const askedView = def.state.define<number>('askedView', { initialize: () => 0 });
  const openChange = def.expose.event<{ open: boolean; reason: string }>('openChange');

  const toastType = def.derive<ToastType>('type', (read) => read.get(props.type));
  const dismissible = def.derive<boolean>('dismissible', (read) => read.get(props.dismissible));
  const position = def.derive<ToastPosition>('position', (read) => {
    const own = read.get(props.position);
    if (own.kind === 'present') return own.value;
    const facts = read.get(viewport);
    return facts.kind === 'some' ? facts.value.position : 'bottom-right';
  });
  const expanded = def.derive<boolean>('expanded', (read) => {
    const facts = read.get(viewport);
    return facts.kind === 'some' && facts.value.expanded;
  });
  const swipeDirection = def.derive<ToastSwipeDirection>('swipeDirection', (read) => {
    const facts = read.get(viewport);
    return facts.kind === 'some' ? facts.value.swipeDirection : 'right';
  });
  // -1 while the toast is not in the pile. A toast without a viewport is its own pile.
  const stackIndex = def.derive<number>('stackIndex', (read) => {
    const facts = read.get(viewport);
    if (facts.kind === 'none') return 0;
    return read.get(open) ? list.indexOf(facts.value.openIds, read.get(toastId)) : -1;
  });
  const visibleToasts = def.derive<number>('visibleToasts', (read) => {
    const facts = read.get(viewport);
    return facts.kind === 'some' ? facts.value.visibleToasts : 1;
  });
  const limited = def.derive<boolean>(
    'limited',
    (read) => read.get(stackIndex) >= read.get(visibleToasts)
  );
  const stackTier = def.derive<ToastStackTier>('stackTier', (read) => {
    const index = read.get(stackIndex);
    if (index <= 0) return 'front';
    if (read.get(limited)) return 'overflow';
    return index === 1 ? 'second' : index === 2 ? 'third' : 'back';
  });
  const stackOffset = def.derive<number>('stackOffset', (read) => {
    const facts = read.get(viewport);
    const index = read.get(stackIndex);
    if (facts.kind === 'none' || index <= 0) return 0;
    return list.sum(facts.value.heights, index) + index * facts.value.gap;
  });
  const cardHeight = def.derive<number>('cardHeight', (read) =>
    read.get(open) ? read.get(measuredHeight) : 0
  );
  const frontHeight = def.derive<number>('frontHeight', (read) => {
    const facts = read.get(viewport);
    return facts.kind === 'some' ? list.at(facts.value.heights, 0, 0) : read.get(cardHeight);
  });

  const politeness = def.derive<AccessibleLiveValue>('politeness', (read) => {
    const own = read.get(props.politeness);
    if (own.kind === 'present') return own.value;
    return read.get(props.type) === 'error' ? 'assertive' : 'polite';
  });
  const role = def.derive<AccessibleRoleValue>('role', (read) =>
    read.get(politeness) === 'assertive' ? 'alert' : 'status'
  );
  const atomic = def.derive<boolean>('atomic', () => true);
  const accessible = asAccessible();
  accessible.role(role);
  accessible.state('live', politeness);
  accessible.state('atomic', atomic);
  accessible.tree({ hidden: limited });
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: TOAST_FAMILY, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: TOAST_FAMILY, role: 'description', key: 'description' },
  });

  def.context.provide(TOAST_CONTEXT, (read) => ({
    id: read.get(toastId),
    open: read.get(open),
    type: read.get(toastType),
    dismissible: read.get(dismissible),
  }));

  // How long the toast stays. A pause keeps what is left of it.
  const duration = def.derive<number>('duration', (read) => {
    const own = read.get(props.duration);
    if (own.kind === 'present')
      return own.value >= 0 && own.value < Infinity ? own.value : TOAST_DEFAULT_DURATION;
    if (read.get(props.type) === 'loading') return 0;
    const facts = read.get(viewport);
    return facts.kind === 'some' && facts.value.duration >= 0
      ? facts.value.duration
      : TOAST_DEFAULT_DURATION;
  });
  const paused = def.derive<boolean>('paused', (read) => {
    const facts = read.get(viewport);
    return (
      read.get(props.paused) ||
      read.get(manualPause) ||
      read.get(hovered) ||
      read.get(swiping) ||
      list.length(read.get(focusedItems)) > 0 ||
      (facts.kind === 'some' && facts.value.paused)
    );
  });
  const remaining = def.state.define<number>('remaining', {
    initialize: (read) => read.get(duration),
  });
  const startedAt = def.state.define<number>('startedAt', { initialize: () => 0 });
  const running = def.state.define<boolean>('running', { initialize: () => false });
  const timeouts = def.state.define<number>('timeouts', { initialize: () => 0 });
  const timer = def.task<[number], void>(
    'timer',
    { policy: 'latest', lifetime: 'view' },
    async (task, duration) => {
      const waited = await task.await(delay, duration);
      if (waited.kind === 'ok') task.set(timeouts, task.get(timeouts) + 1);
    }
  );
  const stopTimer = (run: ActionContext) => {
    run.cancel(timer);
    run.set(running, false);
  };
  const startTimer = (run: ActionContext) => {
    if (run.get(running) || !run.get(mounted) || !run.get(open) || run.get(paused)) return;
    if (run.get(duration) === 0) return;
    run.set(running, true);
    run.set(startedAt, run.now());
    run.start(timer, run.get(remaining));
  };
  const renewTimer = (run: ActionContext) => {
    stopTimer(run);
    run.set(remaining, run.get(duration));
    startTimer(run);
  };
  def.observe([duration, props.duration, toastType], def.action('durationChanged', renewTimer));
  def.observe(
    paused,
    def.action('pauseChanged', (run) => {
      if (!run.get(paused)) {
        startTimer(run);
        return;
      }
      if (!run.get(running)) return;
      const left = run.get(remaining) - (run.now() - run.get(startedAt));
      run.set(remaining, left > 0 ? left : 0);
      stopTimer(run);
    })
  );

  const joinStack = (run: ActionContext) => {
    if (run.get(viewport).kind === 'none') return;
    const viewports = run.anatomy.order.partsOf(TOAST_STACK_FAMILY, 'root');
    if (viewports.length > 0)
      viewports.at(0).call('__join', run.get(toastId), run.get(measuredHeight));
  };
  const leaveStack = (run: ActionContext) => {
    if (run.get(viewport).kind === 'none') return;
    const viewports = run.anatomy.order.partsOf(TOAST_STACK_FAMILY, 'root');
    if (viewports.length > 0) viewports.at(0).call('__leave', run.get(toastId));
  };
  const applyOpen = (run: ActionContext, next: boolean, keepOffset: boolean) => {
    const changed = run.get(open) !== next;
    run.set(open, next);
    if (!keepOffset) run.set(swipeOffset, 0);
    if (!changed) return;
    if (next) {
      joinStack(run);
      renewTimer(run);
      return;
    }
    stopTimer(run);
    run.set(hovered, false);
    run.set(swiping, false);
    run.set(focusedItems, []);
    leaveStack(run);
  };
  const request = (run: ActionContext, next: boolean, reason: string, keepOffset: boolean) => {
    if (run.get(open) === next) return;
    const byUser = reason === 'close' || reason === 'escape' || reason === 'swipe';
    if (!next && byUser && !run.get(dismissible)) return;
    if (run.get(props.open).kind === 'omitted') applyOpen(run, next, keepOffset);
    run.set(askedOpen, next);
    run.set(askedReason, reason);
    run.set(askedView, run.get(views));
    run.set(requests, run.get(requests) + 1);
  };
  // The owner hears of a request after the toast has followed it, unless its view is gone by then.
  def.observe(
    requests,
    def.action('reportRequest', (run) => {
      if (run.get(askedView) !== run.get(views)) return;
      run.emit(openChange, { open: run.get(askedOpen), reason: run.get(askedReason) });
    })
  );
  def.observe(
    timeouts,
    def.action('timedOut', (run) => {
      if (!run.get(running)) return;
      run.set(remaining, 0);
      if (run.get(open) && !run.get(paused)) request(run, false, 'timeout', false);
    })
  );
  def.observe(
    props.open,
    def.action('syncOpen', (run) => {
      const owned = run.get(props.open);
      if (owned.kind === 'omitted') return;
      const released = run.get(releasedAt);
      if (!owned.value && run.get(open) && released !== 0) {
        run.set(swipeOffset, released);
        run.set(releasedAt, 0);
        applyOpen(run, false, true);
        return;
      }
      applyOpen(run, owned.value, false);
    })
  );
  def.observe(
    viewport,
    def.action('viewportChanged', (run) => {
      const facts = run.get(viewport);
      if (facts.kind === 'none' || facts.value.dismissEpoch <= run.get(seenDismissEpoch)) return;
      run.set(seenDismissEpoch, facts.value.dismissEpoch);
      request(run, false, facts.value.dismissReason, false);
    })
  );

  const presence = setupOverlayPresence(
    def,
    open,
    { enterDuration: 0, leaveDuration: 0 },
    props.interrupt,
    true
  );
  def.observe(
    presence.transitionState,
    def.action('presenceChanged', (run) => {
      if (run.get(presence.transitionState) === 'closed') run.set(swipeOffset, 0);
    })
  );

  // Half-pixel steps, so that layout jitter does not animate.
  const toHalfPixels = (value: number) => {
    const steps = value * 2 + 0.5;
    return (steps - (steps % 1)) / 2;
  };
  def.view.geometry({
    revision: views,
    onSample: def.action<[GeometrySample], void>('measured', (run, sample) => {
      if (!sample.measurable) return;
      run.set(measuredWidth, toHalfPixels(sample.width));
      // A library may cut a card behind the front one to its height. What was measured before
      // stays, so that the open pile has the size of the real cards.
      const whole = run.get(expanded) || run.get(stackIndex) <= 0 || run.get(measuredHeight) === 0;
      if (!whole) return;
      run.set(measuredHeight, toHalfPixels(sample.height));
      if (run.get(open)) joinStack(run);
    }),
  });

  const horizontal = def.derive<boolean>(
    'horizontal',
    (read) => read.get(swipeDirection) === 'left' || read.get(swipeDirection) === 'right'
  );
  const backwards = def.derive<boolean>(
    'backwards',
    (read) => read.get(swipeDirection) === 'left' || read.get(swipeDirection) === 'up'
  );
  const swipeAxis = def.derive<'horizontal' | 'vertical'>('swipeAxis', (read) =>
    read.get(horizontal) ? 'horizontal' : 'vertical'
  );
  const swipeDisabled = def.derive<boolean>(
    'swipeDisabled',
    (read) => !read.get(open) || !read.get(dismissible) || read.get(swipeDirection) === 'none'
  );
  const forgetRelease = def.task<[], void>(
    'forgetRelease',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(releasedAt, 0);
    }
  );
  const swipe = def.action<[AxisSample], void>('swipe', (run, sample) => {
    if (!run.get(open)) return;
    if (sample.phase === 'start') {
      run.set(swiped, true);
      run.set(swiping, true);
      run.set(swipeOffset, 0);
      run.set(releasedAt, 0);
      return;
    }
    if (sample.phase === 'cancel') {
      run.set(swiping, false);
      run.set(swipeOffset, 0);
      return;
    }
    const across = run.get(horizontal);
    const total = across ? sample.totalX : sample.totalY;
    if (sample.phase === 'move') {
      const extent = across ? run.get(measuredWidth) : run.get(measuredHeight);
      const way = total * extent;
      run.set(swiping, true);
      run.set(swipeOffset, way === 0 ? 0 : run.get(backwards) ? -way : way);
      return;
    }
    const velocity = across ? sample.velocityX : sample.velocityY;
    // Far enough, or thrown so that it would come to rest past its middle. A throw back stays.
    const dismiss =
      run.get(swiping) && ((total >= 0.3 && velocity >= 0) || coast(total, velocity) >= 0.5);
    const offset = run.get(swipeOffset);
    run.set(swiping, false);
    if (!dismiss) {
      run.set(swipeOffset, 0);
      return;
    }
    if (run.get(props.open).kind === 'present') {
      run.set(releasedAt, offset);
      run.set(swipeOffset, 0);
      run.start(forgetRelease);
    }
    request(run, false, 'swipe', true);
  });
  def.view.axis({
    // A tap belongs to nested Action and Close controls until a drag along the axis wins.
    activation: 'directional',
    mode: swipeAxis,
    direction: 'ltr',
    disabled: swipeDisabled,
    reverse: backwards,
    family: TOAST_FAMILY,
    inputRole: 'root',
    geometryRole: 'root',
    onSample: swipe,
  });

  const reportHover = (run: ActionContext, present: boolean) => {
    if (run.get(viewport).kind === 'none') return;
    const viewports = run.anatomy.order.partsOf(TOAST_STACK_FAMILY, 'root');
    if (viewports.length > 0) viewports.at(0).call('__hover', run.get(toastId), present);
  };
  def.event.on(
    'pointer.enter',
    def.action<[PointerFacts], void>('pointerEntered', (run, event) => {
      if (!run.get(open)) return;
      run.set(hovered, true);
      // A finger only comes to press or swipe.
      if (event.pointerType !== 'touch') reportHover(run, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action<[PointerFacts], void>('pointerReleased', (run, event) => {
      const taps = event.pointerType === 'touch' && !run.get(swiped);
      run.set(swiped, false);
      if (!taps || !run.get(open) || run.get(expanded)) return;
      if (run.get(viewport).kind === 'none') return;
      const viewports = run.anatomy.order.partsOf(TOAST_STACK_FAMILY, 'root');
      if (viewports.length > 0) viewports.at(0).call('__tap');
    })
  );
  def.event.on(
    'pointer.leave',
    def.action('pointerLeft', (run) => {
      run.set(hovered, false);
      reportHover(run, false);
    })
  );
  def.event.on(
    'pointer.cancel',
    def.action('pointerCancelled', (run) => {
      run.set(swiped, false);
      run.set(hovered, false);
      reportHover(run, false);
    })
  );
  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('dismissOnEscape', (run, event) => {
      if (event.key !== 'Escape') return;
      if (run.get(hovered) || list.length(run.get(focusedItems)) > 0)
        request(run, false, 'escape', false);
    })
  );

  def.lifecycle.onCreated(
    def.action('toastCreated', (run) => {
      run.set(toastId, run.anatomy.order.idOfSelf(TOAST_FAMILY));
      const facts = run.get(viewport);
      if (facts.kind === 'some') run.set(seenDismissEpoch, facts.value.dismissEpoch);
      run.set(remaining, run.get(duration));
      if (run.get(open)) joinStack(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('toastMounted', (run) => {
      run.set(mounted, true);
      if (run.get(open)) joinStack(run);
      startTimer(run);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('toastUnmounted', (run) => {
      stopTimer(run);
      leaveStack(run);
      run.set(mounted, false);
      run.set(hovered, false);
      run.set(swiping, false);
      run.set(swiped, false);
      run.set(swipeOffset, 0);
      run.set(releasedAt, 0);
      run.set(focusedItems, []);
      run.set(views, run.get(views) + 1);
      run.set(measuredWidth, 0);
      run.set(measuredHeight, 0);
      run.set(remaining, run.get(duration));
    })
  );

  def.expose.state('toastId', toastId);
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
  def.expose.state('swiping', swiping);
  def.expose.state('limited', limited);
  def.expose.action(
    'openToast',
    def.action('openToast', (run) => request(run, true, 'programmatic', false))
  );
  def.expose.action(
    'close',
    def.action<[reason?: string], void>('close', (run, reason = 'programmatic') =>
      request(run, false, reason, false)
    )
  );
  def.expose.action(
    'pause',
    def.action('pause', (run) => run.set(manualPause, true))
  );
  def.expose.action(
    'resume',
    def.action('resume', (run) => run.set(manualPause, false))
  );
  def.expose.action(
    '__setFocused',
    def.action<[string, boolean], void>('__setFocused', (run, id, focused) => {
      if (!run.get(mounted) || !run.get(open)) return;
      const rest = list.without(run.get(focusedItems), id);
      run.set(focusedItems, focused ? list.append(rest, id) : rest);
    })
  );

  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  def.rule({
    when: (read) => read.get(limited) && read.get(props.hideOverflow),
    style: tw('hidden'),
  });

  return {
    open,
    paused,
    type: toastType,
    dismissible,
    position,
    expanded,
    stackTier,
    stackIndex,
    stackOffset,
    frontHeight,
    cardHeight,
    swipeOffset,
    swiping,
    limited,
    swipeAxis,
    transitionState: presence.transitionState,
    isPresent: presence.isPresent,
  };
}

export const asToastRoot = defineAsHook({
  name: 'as-toast-root',
  setup: setupToastRoot,
  projectHandle(captured, result, setPropDefaults) {
    const asTransition = {
      // Setup-time defaults. The props of a host take precedence.
      configure(config: PresenceConfigurePatch & { appear?: boolean }) {
        const { appear, enterDuration, leaveDuration, interrupt } = config;
        setPropDefaults({
          ...(typeof appear === 'boolean' ? { appear } : {}),
          ...(typeof enterDuration === 'number' ? { enterDuration } : {}),
          ...(typeof leaveDuration === 'number' ? { leaveDuration } : {}),
          ...(typeof interrupt === 'string' ? { interrupt } : {}),
        });
      },
      transitionState: captured.getState?.('transitionState'),
      isPresent: captured.getState?.('isPresent'),
    };
    return {
      ...result,
      getAsHookHandle: (name: string) =>
        name === 'asTransition' ? asTransition : captured.getAsHookHandle?.(name),
    };
  },
});

export default definePrototype({
  name: 'base-toast-root',
  setup() {
    asToastRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
