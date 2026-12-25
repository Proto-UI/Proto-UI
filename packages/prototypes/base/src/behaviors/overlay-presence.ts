import type { Definition, DerivedHandle, PresenceSample } from '@proto.ui/core/authoring';
import type { TransitionState } from '../transition/types';

/** How a layer enters and leaves, in milliseconds. */
export type OverlayTiming = { enterDuration: number; leaveDuration: number };

export type OverlayPresence = {
  transitionState: DerivedHandle<TransitionState>;
  /** The view is there: open, or still leaving. */
  isPresent: DerivedHandle<boolean>;
};

const STATE_OF = {
  absent: 'closed',
  mounting: 'entering',
  present: 'entered',
  unmounting: 'leaving',
} as const;

/** Keeps the view of an overlay while it leaves, and tells its host how far it is. */
export function setupOverlayPresence(
  def: Definition,
  open: DerivedHandle<boolean>,
  timing: OverlayTiming
): OverlayPresence {
  const props = def.props.define({
    appear: { type: 'boolean', default: false, empty: 'fallback' },
    enterDuration: { type: 'number', default: timing.enterDuration, empty: 'fallback' },
    leaveDuration: { type: 'number', default: timing.leaveDuration, empty: 'fallback' },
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
  const duration = def.derive<number>('phaseDuration', (read) => {
    if (read.get(still)) return 0;
    return read.get(open) ? read.get(props.enterDuration) : read.get(props.leaveDuration);
  });
  const sample = def.action<[PresenceSample], void>('phaseChanged', (run, { phase }) => {
    if (run.get(still) && phase !== 'unmounting') {
      if (phase === 'present') run.set(still, false);
      return;
    }
    run.set(still, false);
    const next = STATE_OF[phase];
    if (run.get(state) === next) return;
    run.set(state, next);
    if (phase === 'mounting') run.emit(events.beforeEnter, undefined);
    if (phase === 'present') run.emit(events.afterEnter, undefined);
    if (phase === 'unmounting') run.emit(events.beforeLeave, undefined);
    if (phase === 'absent') run.emit(events.afterLeave, undefined);
  });
  def.view.presence({ present: open, mode: 'transition', duration, onSample: sample });
  const transitionState = def.derive<TransitionState>('transitionState', (read) => read.get(state));
  const isPresent = def.derive<boolean>(
    'isPresent',
    (read) => read.get(open) || read.get(state) !== 'closed'
  );
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);
  return { transitionState, isPresent };
}
