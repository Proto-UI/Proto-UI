import { type DefHandle, tw } from '@proto.ui/core';
import { BRUTALIST_ACTION_MOTION_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from './style';

/** Raised controls. Call it before the rules that carry the engage timing. */
export function setupBrutalistActionMotion<P extends object, E>(def: DefHandle<P, E>): void {
  def.rule({
    when: (w) => w.meta('preference.reducedMotion').eq('no-preference'),
    intent: (i) => i.feedback.style.use(tw(BRUTALIST_ACTION_MOTION_TOKENS)),
  });
}

/** Flat controls. Menu and list options stay immediate and do not use it. */
export function setupBrutalistFlatMotion<P extends object, E>(def: DefHandle<P, E>): void {
  def.rule({
    when: (w) => w.meta('preference.reducedMotion').eq('no-preference'),
    intent: (i) => i.feedback.style.use(tw(BRUTALIST_FLAT_MOTION_TOKENS)),
  });
}
