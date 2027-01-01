import type {
  Definition,
  DerivedHandle,
  PresenceInterrupt,
  PresencePath,
  PresenceSample,
  PropHandle,
  StateHandle,
} from '@proto.ui/core/authoring';
import type { TransitionState } from '../transition/types';

/** How long a layer enters and leaves, in milliseconds, or as long as its `def.view.motion`. */
export type OverlayTiming = (OverlayDurations | HurriedDurations | { until: 'motion' }) & {
  /** Whether a layer mounted already open enters. An explicit appear prop takes precedence. */
  appear?: boolean;
};

export type OverlayDurations = {
  enterDuration: number;
  leaveDuration: number;
  /** Where the layer comes from and goes to. A change of mind turns back from where it is. */
  path?: PresencePath;
};
/** While `hurry.when` is true the layer leaves in at most `hurry.leaveDuration`. */
type HurriedDurations = OverlayDurations & {
  hurry: { when: DerivedHandle<boolean>; leaveDuration: number };
};

export type OverlayPresence = {
  transitionState: DerivedHandle<TransitionState> | StateHandle<TransitionState>;
  /** The view is there, and has not left yet. */
  isPresent: DerivedHandle<boolean>;
};

function hurried(
  def: Definition,
  leaveDuration: PropHandle<number>,
  { hurry }: HurriedDurations
): DerivedHandle<number> {
  const most = hurry.leaveDuration;
  return def.derive<number>('hurriedLeaveDuration', (read) => {
    const ms = read.get(leaveDuration);
    return read.get(hurry.when) && ms > most ? most : ms;
  });
}

/**
 * Keeps the view of an overlay while it leaves, and tells its host how far it is.
 *
 * With `zeroLengthPhases` a length of 0 still has its phase, for one turn of the host. A click on a
 * part of the view then still has its target. Without it, the view comes and goes at once.
 */
export function setupOverlayPresence(
  def: Definition,
  open: DerivedHandle<boolean> | StateHandle<boolean>,
  timing: OverlayTiming,
  interrupt: PresenceInterrupt | PropHandle<PresenceInterrupt> = 'reverse',
  zeroLengthPhases: boolean = false
): OverlayPresence {
  const props = def.props.define({
    appear: { type: 'boolean', default: timing.appear ?? false, empty: 'fallback' },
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
  const transitionState = def.state.define<TransitionState>('transitionState', {
    // Seed a literal so bridge inference classifies the exposed state as a string
    // state; the initializer dry-run cannot resolve the context-derived `open`, and
    // a failed dry-run falls back to a boolean bridge state (publishing an empty
    // data-transition-state attribute on Web Components).
    initialize: () => 'closed',
  });
  const syncInitialPhase = def.action('syncInitialPhase', (run) => {
    if (run.get(open) && !run.get(props.appear)) run.set(transitionState, 'entered');
  });
  def.lifecycle.onCreated(syncInitialPhase);
  const sample = def.action<[PresenceSample], void>('phaseChanged', (run, sampleArg) => {
    const phase = sampleArg.phase;
    // `absent` is a real terminal transition: an initially-open part closed before
    // its first mount must clear the latch and settle closed instead of returning.
    if (run.get(still) && phase !== 'unmounting' && phase !== 'absent') {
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
    if (run.get(transitionState) === next) return;
    run.set(transitionState, next);
    if (phase === 'mounting') run.emit(events.beforeEnter, undefined);
    if (phase === 'present') run.emit(events.afterEnter, undefined);
    if (phase === 'unmounting') run.emit(events.beforeLeave, undefined);
    if (phase === 'absent') run.emit(events.afterLeave, undefined);
  });
  const resetOnUnmount = def.action('resetOnUnmount', (run) => {
    run.set(still, false);
    if (run.get(transitionState) !== 'closed') run.set(transitionState, 'closed');
  });
  if ('until' in timing) {
    def.lifecycle.onUnmounted(resetOnUnmount);
    def.view.presence({ present: open, mode: 'transition', until: 'motion', onSample: sample });
  } else {
    const lengths = def.props.define({
      enterDuration: { type: 'number', default: timing.enterDuration, empty: 'fallback' },
      leaveDuration: { type: 'number', default: timing.leaveDuration, empty: 'fallback' },
    });
    const leaves =
      'hurry' in timing ? hurried(def, lengths.leaveDuration, timing) : lengths.leaveDuration;
    const duration = zeroLengthPhases
      ? def.derive<number>('phaseDuration', (read) => {
          if (read.get(still)) return -1;
          return read.get(open) ? read.get(lengths.enterDuration) : read.get(leaves);
        })
      : def.derive<number>('phaseDuration', (read) => {
          if (read.get(still)) return -1;
          const ms = read.get(open) ? read.get(lengths.enterDuration) : read.get(leaves);
          return ms <= 0 ? -1 : ms;
        });
    def.lifecycle.onUnmounted(resetOnUnmount);
    def.view.presence({
      present: open,
      mode: 'transition',
      duration,
      ...timing.path,
      interrupt,
      onSample: sample,
    });
  }
  const isPresent = def.derive<boolean>(
    'isPresent',
    (read) => read.get(transitionState) !== 'closed'
  );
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
  const transitionState = def.state.define<TransitionState>('transitionState', {
    // See setupOverlayPresence: a literal seed classifies the bridge as a string
    // state so Web Components project `data-transition-state="<phase>"`.
    initialize: () => 'closed',
  });
  const syncInitialPhase = def.action('syncInitialPhase', (run) => {
    if (run.get(open) && !run.get(props.appear)) run.set(transitionState, 'entered');
  });
  def.lifecycle.onCreated(syncInitialPhase);
  const sample = def.action<[PresenceSample], void>('phaseChanged', (run, sampleArg) => {
    const phase = sampleArg.phase;
    // See setupOverlayPresence: pre-mount close arrives as `absent` and must clear
    // the initial-open latch, settle closed, and keep future opens observable.
    if (run.get(still) && phase !== 'unmounting' && phase !== 'absent') {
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
    if (run.get(transitionState) === next) return;
    run.set(transitionState, next);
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
    if (read.get(still)) return -1;
    if (read.get(instant)) return -1;
    if (read.get(reducedMotion) === 'reduce') return 0;
    const ms = read.get(open) ? read.get(lengths.enterDuration) : read.get(lengths.leaveDuration);
    return ms <= 0 ? -1 : ms;
  });
  const resetOnUnmount = def.action('resetOnUnmount', (run) => {
    run.set(still, false);
    if (run.get(transitionState) !== 'closed') run.set(transitionState, 'closed');
  });
  def.lifecycle.onUnmounted(resetOnUnmount);
  def.view.presence({ present: open, mode: 'transition', duration, onSample: sample });
  const isPresent = def.derive<boolean>(
    'isPresent',
    (read) => read.get(transitionState) !== 'closed'
  );
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);
  return { transitionState, isPresent };
}
