import type { Definition, DerivedHandle, PresenceSample } from '@proto.ui/core/authoring';
import type { TransitionState } from '../transition/types';

/** How long a layer enters and leaves, in milliseconds, or as long as its `def.view.motion`. */
export type OverlayTiming = { enterDuration: number; leaveDuration: number } | { until: 'motion' };

export type OverlayPresence = {
  transitionState: DerivedHandle<TransitionState>;
  /** The view is there, and has not left yet. */
  isPresent: DerivedHandle<boolean>;
};

/** Keeps the view of an overlay while it leaves, and tells its host how far it is. */
export function setupOverlayPresence(
  def: Definition,
  open: DerivedHandle<boolean>,
  timing: OverlayTiming
): OverlayPresence {
  const props = def.props.define({
    appear: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const events = {
    beforeEnter: def.expose.event<void>('beforeEnter'),
    afterEnter: def.expose.event<void>('afterEnter'),
    beforeLeave: def.expose.event<void>('beforeLeave'),
    afterLeave: def.expose.event<void>('afterLeave'),
  };
  // What is open from the start is there, and does not enter, unless `appear` asks for it.
  const still = def.state.define<boolean>('openFromStart', {
    initialize: (read) => read.get(open) && !read.get(props.appear),
  });
  const state = def.state.define<TransitionState>('phase', {
    initialize: (read) => (read.get(open) && !read.get(props.appear) ? 'entered' : 'closed'),
  });
  const sample = def.action<[PresenceSample], void>('phaseChanged', (run, sampleArg) => {
    const phase = sampleArg.phase;
    if (run.get(still) && phase !== 'unmounting') {
      if (phase === 'present') run.set(still, false);
      return;
    }
    run.set(still, false);
    const next: TransitionState =
      phase === 'mounting'
        ? 'entering'
        : phase === 'present'
          ? 'entered'
          : phase === 'unmounting'
            ? 'leaving'
            : 'closed';
    if (run.get(state) === next) return;
    run.set(state, next);
    if (phase === 'mounting') run.emit(events.beforeEnter, undefined);
    if (phase === 'present') run.emit(events.afterEnter, undefined);
    if (phase === 'unmounting') run.emit(events.beforeLeave, undefined);
    if (phase === 'absent') run.emit(events.afterLeave, undefined);
  });
  const resetOnUnmount = def.action('resetOnUnmount', (run) => {
    run.set(still, false);
    if (run.get(state) !== 'closed') run.set(state, 'closed');
  });
  if ('until' in timing) {
    def.lifecycle.onUnmounted(resetOnUnmount);
    def.view.presence({ present: open, mode: 'transition', until: 'motion', onSample: sample });
  } else {
    const lengths = def.props.define({
      enterDuration: { type: 'number', default: timing.enterDuration, empty: 'fallback' },
      leaveDuration: { type: 'number', default: timing.leaveDuration, empty: 'fallback' },
    });
    const duration = def.derive<number>('phaseDuration', (read) => {
      if (read.get(still)) return 0;
      return read.get(open) ? read.get(lengths.enterDuration) : read.get(lengths.leaveDuration);
    });
    def.lifecycle.onUnmounted(resetOnUnmount);
    def.view.presence({ present: open, mode: 'transition', duration, onSample: sample });
  }
  const transitionState = def.derive<TransitionState>('transitionState', (read) => read.get(state));
  const isPresent = def.derive<boolean>('isPresent', (read) => read.get(state) !== 'closed');
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);
  return { transitionState, isPresent };
}

/**
 * Like `setupOverlayPresence`, with a replacement handoff that settles a leaving
 * view at once and the reduced-motion preference that removes transition waits.
 */
export function setupOverlayPresenceWithInstant(
  def: Definition,
  open: DerivedHandle<boolean>,
  timing: { enterDuration: number; leaveDuration: number },
  instant: DerivedHandle<boolean>
): OverlayPresence {
  const props = def.props.define({
    appear: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const events = {
    beforeEnter: def.expose.event<void>('beforeEnter'),
    afterEnter: def.expose.event<void>('afterEnter'),
    beforeLeave: def.expose.event<void>('beforeLeave'),
    afterLeave: def.expose.event<void>('afterLeave'),
  };
  const still = def.state.define<boolean>('openFromStart', {
    initialize: (read) => read.get(open) && !read.get(props.appear),
  });
  const state = def.state.define<TransitionState>('phase', {
    initialize: (read) => (read.get(open) && !read.get(props.appear) ? 'entered' : 'closed'),
  });
  const sample = def.action<[PresenceSample], void>('phaseChanged', (run, sampleArg) => {
    const phase = sampleArg.phase;
    if (run.get(still) && phase !== 'unmounting') {
      if (phase === 'present') run.set(still, false);
      return;
    }
    run.set(still, false);
    const next: TransitionState =
      phase === 'mounting'
        ? 'entering'
        : phase === 'present'
          ? 'entered'
          : phase === 'unmounting'
            ? 'leaving'
            : 'closed';
    if (run.get(state) === next) return;
    run.set(state, next);
    if (phase === 'mounting') run.emit(events.beforeEnter, undefined);
    if (phase === 'present') run.emit(events.afterEnter, undefined);
    if (phase === 'unmounting') run.emit(events.beforeLeave, undefined);
    if (phase === 'absent') run.emit(events.afterLeave, undefined);
  });
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const lengths = def.props.define({
    enterDuration: { type: 'number', default: timing.enterDuration, empty: 'fallback' },
    leaveDuration: { type: 'number', default: timing.leaveDuration, empty: 'fallback' },
  });
  const duration = def.derive<number>('phaseDuration', (read) => {
    if (read.get(still)) return 0;
    if (read.get(instant)) return 0;
    if (read.get(reducedMotion) === 'reduce') return 0;
    return read.get(open) ? read.get(lengths.enterDuration) : read.get(lengths.leaveDuration);
  });
  def.view.presence({ present: open, mode: 'transition', duration, onSample: sample });
  const transitionState = def.derive<TransitionState>('transitionState', (read) => read.get(state));
  const isPresent = def.derive<boolean>('isPresent', (read) => read.get(state) !== 'closed');
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);
  return { transitionState, isPresent };
}
