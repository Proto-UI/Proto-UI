import { tw, type DefHandle, type State } from '@proto.ui/core';
import type { SwitchRootStateHandles } from '@proto.ui/prototypes-base/switch';
import { FIELD_INVALID } from '../content-surface';
import { COMMAND_FOCUS } from '../interactive-surface';
import {
  SHOWN_ON,
  TRACK,
  TRACK_OFF,
  TRACK_OFF_STRONG,
  TRACK_ON,
  TRACK_ON_DISABLED,
  TRACK_ON_STRONG,
} from './paint';
import type { LiquidGlassSwitchRootProps } from './types';

/**
 * The track of the Field switch. It paints what root.proto.ts paints; Base and Field own
 * the value, the focus and `invalid`.
 */
export function setupLiquidSwitchRootVisual(
  def: DefHandle<LiquidGlassSwitchRootProps>,
  state: SwitchRootStateHandles,
  invalid: State<boolean>
) {
  const { disabled, focusVisible, percentage } = state;
  def.feedback.style.use(tw(TRACK, TRACK_OFF));
  def.rule({
    when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
    intent: (i) => i.feedback.style.use(tw('transition-none')),
  });
  def.rule({
    when: (w) => w.state(percentage).gte(SHOWN_ON),
    intent: (i) => i.feedback.style.use(tw(TRACK_ON)),
  });
  def.rule({
    when: (w) =>
      w.all(w.not(w.state(percentage).gte(SHOWN_ON)), w.meta('preference.contrast').eq('more')),
    intent: (i) => i.feedback.style.use(tw(TRACK_OFF_STRONG)),
  });
  def.rule({
    when: (w) => w.all(w.state(percentage).gte(SHOWN_ON), w.meta('preference.contrast').eq('more')),
    intent: (i) => i.feedback.style.use(tw(TRACK_ON_STRONG)),
  });
  def.rule({
    when: (w) => w.state(invalid).eq(true),
    intent: (i) => i.feedback.style.use(tw(FIELD_INVALID)),
  });
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('cursor-not-allowed')),
  });
  def.rule({
    when: (w) => w.all(w.state(disabled).eq(true), w.state(percentage).gte(SHOWN_ON)),
    intent: (i) => i.feedback.style.use(tw(TRACK_ON_DISABLED)),
  });
}
