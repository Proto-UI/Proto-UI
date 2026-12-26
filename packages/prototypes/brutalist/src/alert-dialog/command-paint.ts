import { tw, type Definition, type StyleTokens } from '@proto.ui/core/authoring';
import type { AlertDialogCommand } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import {
  BRUTALIST_STRUCTURE_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
} from '../style';

export function setupAlertDialogPaint(
  def: Definition,
  { hovered, pressed, disabled, focusVisible }: AlertDialogCommand,
  fill: StyleTokens
) {
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center gap-2 select-none font-sans font-medium min-h-10 px-4 py-2 text-sm min-w-0 max-w-full whitespace-normal wrap-anywhere cursor-pointer',
      BRUTALIST_STRUCTURE_TOKENS
    ),
  });
  def.rule({ when: () => true, style: fill });
  def.rule({
    when: (read) => read.get(motion) === 'no-preference',
    style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({ when: (read) => read.get(motion) !== 'no-preference', style: tw('transition-none') });
  def.rule({
    when: (read) => read.get(hovered) && !read.get(disabled),
    style: tw(BRUTALIST_HOVER_LIFT_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
  });
  def.rule({
    when: (read) => read.get(pressed) && !read.get(disabled),
    style: tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
  });
  def.rule({ when: (read) => read.get(focusVisible), style: tw(BRUTALIST_FOCUS_TOKENS) });
  def.rule({ when: (read) => read.get(disabled), style: tw(BRUTALIST_DISABLED_TOKENS) });
}
