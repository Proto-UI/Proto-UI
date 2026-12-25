import { tw, type Definition } from '@proto.ui/core/authoring';
import type { OverlayCommand } from '@proto.ui/prototypes-base/popover/trigger/proto';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';

/** Raised control: it moves into its shadow only while pressed, not on hover. */
export function setupPopoverCommandPaint(def: Definition, command: OverlayCommand): void {
  const { disabled, focusVisible, pressed } = command;
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(reducedMotion) === 'no-preference',
    style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) !== 'no-preference',
    style: tw('transition-none'),
  });
  def.rule({
    when: (read) => read.get(pressed) && !read.get(disabled),
    style: tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
  });
  def.rule({
    when: (read) => read.get(focusVisible),
    style: tw(BRUTALIST_FOCUS_TOKENS),
  });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw(BRUTALIST_DISABLED_TOKENS, 'cursor-not-allowed'),
  });
}
