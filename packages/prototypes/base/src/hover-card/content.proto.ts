import {
  defineAsHook,
  definePrototype,
  tw,
  type ActionContext,
  type AsHook,
  type Definition,
  type DerivedHandle,
  type PresenceSample,
} from '@proto.ui/core/authoring';
import { HOVER_CARD_CONTEXT, HOVER_CARD_FAMILY } from './shared';
import type { TransitionState } from '../transition/types';
import type { HoverCardAlign, HoverCardSide } from './types';

export type HoverCardContentDefaults = {
  side?: HoverCardSide;
  align?: HoverCardAlign;
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;
  enterDuration?: number;
  leaveDuration?: number;
};

export type HoverCardContentBehavior = {
  open: DerivedHandle<boolean>;
  transitionState: DerivedHandle<TransitionState>;
  isPresent: DerivedHandle<boolean>;
  side: DerivedHandle<HoverCardSide>;
};

const DEFAULT_ENTER_DURATION = 300;
const DEFAULT_LEAVE_DURATION = 200;

function durationValue(value: number, fallback: number): number {
  return value === value && value >= 0 && value !== Infinity ? value : fallback;
}

/** Shared by every Hover Card Content surface; a family sets its own defaults and paint. */
export function setupHoverCardContent(
  def: Definition,
  defaults: HoverCardContentDefaults = {}
): HoverCardContentBehavior {
  const defaultSide = defaults.side ?? 'bottom';
  const defaultAlign = defaults.align ?? 'center';
  const defaultSideOffset = defaults.sideOffset ?? 4;
  const defaultAlignOffset = defaults.alignOffset ?? 0;
  const defaultAvoidCollisions = defaults.avoidCollisions ?? true;
  const defaultCollisionPadding = defaults.collisionPadding ?? 0;
  const defaultEnterDuration = defaults.enterDuration ?? DEFAULT_ENTER_DURATION;
  const defaultLeaveDuration = defaults.leaveDuration ?? DEFAULT_LEAVE_DURATION;

  // P-BASE-HOVER-CARD-CONTENT-SURFACE
  def.anatomy.claim(HOVER_CARD_FAMILY, { role: 'content' });
  const props = def.props.define({
    side: {
      type: 'enum',
      options: ['top', 'right', 'bottom', 'left'],
      default: defaultSide,
      empty: 'fallback',
    },
    align: {
      type: 'enum',
      options: ['start', 'center', 'end'],
      default: defaultAlign,
      empty: 'fallback',
    },
    sideOffset: { type: 'number', default: defaultSideOffset, empty: 'fallback' },
    alignOffset: { type: 'number', default: defaultAlignOffset, empty: 'fallback' },
    avoidCollisions: { type: 'boolean', default: defaultAvoidCollisions, empty: 'fallback' },
    collisionPadding: { type: 'number', default: defaultCollisionPadding, empty: 'fallback' },
    // Legacy standalone Transition inputs remain accepted for host compatibility; the
    // canonical Hover Card open owner is Root context.
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
    appear: { type: 'boolean', default: false, empty: 'fallback' },
    enterDuration: { type: 'number', default: defaultEnterDuration, empty: 'fallback' },
    leaveDuration: { type: 'number', default: defaultLeaveDuration, empty: 'fallback' },
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      default: 'reverse',
      empty: 'fallback',
    },
  });

  const rootContext = def.context.consumeOptional(HOVER_CARD_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(rootContext);
    return facts.kind === 'some' && facts.value.open;
  });
  const contentDisabled = def.derive<boolean>('contentDisabled', (read) => {
    const facts = read.get(rootContext);
    return facts.kind === 'some' && facts.value.disabled;
  });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const partId = def.state.define<string>('interactionPartId', { initialize: () => '' });
  const rootPartId = def.state.define<string>('rootPartId', { initialize: () => '' });
  def.expose.state('open', open);

  // P-BASE-HOVER-CARD-CONTENT-OVERLAY, P-BASE-HOVER-CARD-CONTENT-ANCHOR,
  // P-BASE-HOVER-CARD-CONTENT-PORTAL
  def.view.overlay({ open, family: HOVER_CARD_FAMILY, trigger: 'trigger', portal: true });
  // P-BASE-HOVER-CARD-CONTENT-POSITION, P-BASE-HOVER-CARD-CONTENT-COLLISION
  def.view.positioning({
    placement: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: props.alignOffset,
    avoidCollisions: props.avoidCollisions,
    collisionPadding: props.collisionPadding,
    strategy: 'fixed',
  });

  // P-BASE-HOVER-CARD-CONTENT-PRESENCE
  const events = {
    beforeEnter: def.expose.event<void>('beforeEnter'),
    afterEnter: def.expose.event<void>('afterEnter'),
    beforeLeave: def.expose.event<void>('beforeLeave'),
    afterLeave: def.expose.event<void>('afterLeave'),
  };
  const still = def.state.define<boolean>('openFromStart', {
    initialize: (read) => read.get(open) && !read.get(props.appear),
  });
  const phase = def.state.define<TransitionState>('phase', {
    initialize: (read) => (read.get(open) && !read.get(props.appear) ? 'entered' : 'closed'),
  });
  const presenceTarget = def.state.define<boolean>('presenceTarget', {
    initialize: (read) => read.get(open),
  });
  const hasQueuedPresence = def.state.define<boolean>('hasQueuedPresence', {
    initialize: () => false,
  });
  const queuedPresence = def.state.define<boolean>('queuedPresence', {
    initialize: () => false,
  });
  const sample = def.action<[PresenceSample], void>('phaseChanged', (run, sampleArg) => {
    const nextPhase = sampleArg.phase;
    if (run.get(still) && nextPhase !== 'unmounting') {
      if (nextPhase === 'present') run.set(still, false);
      else if (nextPhase === 'absent') {
        run.set(still, false);
        run.set(phase, 'closed');
      }
      return;
    }
    run.set(still, false);
    const next: TransitionState =
      nextPhase === 'mounting'
        ? 'entering'
        : nextPhase === 'present'
          ? 'entered'
          : nextPhase === 'unmounting'
            ? 'leaving'
            : 'closed';
    if (run.get(phase) !== next) {
      run.set(phase, next);
      if (nextPhase === 'mounting') run.emit(events.beforeEnter, undefined);
      if (nextPhase === 'present') run.emit(events.afterEnter, undefined);
      if (nextPhase === 'unmounting') run.emit(events.beforeLeave, undefined);
      if (nextPhase === 'absent') run.emit(events.afterLeave, undefined);
    }
    if ((nextPhase === 'present' || nextPhase === 'absent') && run.get(hasQueuedPresence)) {
      const queued = run.get(queuedPresence);
      run.set(hasQueuedPresence, false);
      if (run.get(presenceTarget) !== queued) run.set(presenceTarget, queued);
    }
  });
  const openChanged = def.action<[], void>('openChanged', (run) => {
    const next = run.get(open);
    const target = run.get(presenceTarget);
    if (next === target) {
      if (run.get(hasQueuedPresence)) run.set(hasQueuedPresence, false);
      return;
    }
    const current = run.get(phase);
    const active = current === 'entering' || current === 'leaving';
    if (!active) {
      if (run.get(hasQueuedPresence)) run.set(hasQueuedPresence, false);
      run.set(presenceTarget, next);
      return;
    }
    const interrupt = run.get(props.interrupt);
    if (interrupt === 'wait') {
      run.set(queuedPresence, next);
      run.set(hasQueuedPresence, true);
      return;
    }
    if (interrupt === 'immediate') {
      if (run.get(hasQueuedPresence)) run.set(hasQueuedPresence, false);
      if (current === 'entering') {
        run.set(phase, 'entered');
        run.emit(events.afterEnter, undefined);
      } else {
        run.set(phase, 'closed');
        run.emit(events.afterLeave, undefined);
      }
      run.set(presenceTarget, next);
      return;
    }
    if (run.get(hasQueuedPresence)) run.set(hasQueuedPresence, false);
    run.set(presenceTarget, next);
  });
  def.observe(open, openChanged);
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const duration = def.derive<number>('phaseDuration', (read) => {
    if (read.get(still)) return 0;
    if (read.get(reducedMotion) === 'reduce') return 0;
    const raw = read.get(open) ? read.get(props.enterDuration) : read.get(props.leaveDuration);
    return durationValue(raw, read.get(open) ? defaultEnterDuration : defaultLeaveDuration);
  });
  const resetOnUnmount = def.action('resetOnUnmount', (run) => {
    run.set(still, false);
    run.set(hasQueuedPresence, false);
    run.set(queuedPresence, false);
    if (run.get(phase) !== 'closed') run.set(phase, 'closed');
  });
  def.lifecycle.onUnmounted(resetOnUnmount);
  def.view.presence({
    present: presenceTarget,
    mode: 'transition',
    duration,
    onSample: sample,
  });
  const reconcileTargetOnUnmount = def.action('reconcileTargetOnUnmount', (run) => {
    const target = run.get(open);
    if (run.get(presenceTarget) !== target) run.set(presenceTarget, target);
  });
  def.lifecycle.onUnmounted(reconcileTargetOnUnmount);
  const transitionState = def.derive<TransitionState>('transitionState', (read) => read.get(phase));
  const isPresent = def.derive<boolean>('isPresent', (read) => read.get(phase) !== 'closed');
  const side = def.derive<HoverCardSide>('side', (read) => read.get(props.side));
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);

  const markRootContentHover = (run: ActionContext, flag: boolean): void => {
    const roots = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'root');
    if (roots.length === 0) return;
    const root = roots.at(0);
    const rootId = root.id();
    if (run.get(rootPartId) !== rootId) run.set(rootPartId, rootId);
    root.call('__markContentHover', run.get(partId), flag);
  };
  const withdrawRootContent = (run: ActionContext): void => {
    const known = run.get(rootPartId);
    if (known === '') return;
    const roots = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'root');
    if (roots.length === 0) return;
    const root = roots.at(0);
    if (root.id() !== known) return;
    root.call('__withdrawContent', run.get(partId));
  };

  const claimIdentity = def.action('claimIdentity', (run) => {
    const pid = run.anatomy.order.idOfSelf(HOVER_CARD_FAMILY);
    run.set(partId, pid);
  });
  def.lifecycle.onCreated(claimIdentity);

  const syncDisabled = def.action('syncDisabled', (run) => {
    if (!run.get(contentDisabled)) return;
    run.set(hovered, false);
    const facts = run.get(rootContext);
    if (facts.kind === 'some' && facts.value.contentHovered) {
      markRootContentHover(run, false);
    }
  });
  def.observe(rootContext, syncDisabled);

  // P-BASE-HOVER-CARD-CONTENT-HOVER-BRIDGE
  def.event.on(
    'pointer.enter',
    def.action('pointerEnter', (run) => {
      if (run.get(contentDisabled)) return;
      run.set(hovered, true);
      markRootContentHover(run, true);
    })
  );
  def.event.on(
    'pointer.leave',
    def.action('pointerLeave', (run) => {
      if (run.get(contentDisabled)) return;
      run.set(hovered, false);
      markRootContentHover(run, false);
    })
  );

  const release = def.action('releaseInteraction', (run) => {
    run.set(hovered, false);
    withdrawRootContent(run);
  });
  def.lifecycle.onUnmounted(release);

  def.rule({
    // P-BASE-HOVER-CARD-CONTENT-PRESENCE
    when: (read) => !read.get(isPresent),
    style: tw('hidden'),
  });

  return { open, transitionState, isPresent, side };
}

export const asHoverCardContent: AsHook<HoverCardContentBehavior> =
  defineAsHook<HoverCardContentBehavior>({
    name: 'as-hover-card-content',
    setup: (def) => setupHoverCardContent(def),
  });

/*
 * P-BASE-HOVER-CARD-CONTENT-NON-MODAL: no focus scope, outside dismissal,
 * Escape dismissal, or dialog semantics are authored by Content.
 * P-BASE-HOVER-CARD-CONTENT-DEFERRED-EXTENSIONS: Arrow, forceMount, custom
 * collision boundary elements, sticky positioning, and detached-anchor hiding remain extensions.
 */

// P-BASE-HOVER-CARD-CONTENT-AUTHORING-ENTRIES
const hoverCardContent = definePrototype({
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
  name: 'base-hover-card-content',
  setup(def) {
    setupHoverCardContent(def);
    def.rule({ when: () => true, style: tw('absolute z-40') });
    return (r) => r.slot();
  },
});

export default hoverCardContent;
