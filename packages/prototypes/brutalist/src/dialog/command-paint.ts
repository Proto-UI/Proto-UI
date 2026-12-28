import { tw, type Definition, type ReadHandle, type StyleTokens } from '@proto.ui/core/authoring';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
} from '../style';

export function setupDialogCommandPaint(
  def: Definition,
  {
    hovered,
    pressed,
    focusVisible,
    disabled,
  }: {
    hovered: ReadHandle<boolean>;
    pressed: ReadHandle<boolean>;
    focusVisible: ReadHandle<boolean>;
    disabled: ReadHandle<boolean>;
  },
  hover: StyleTokens,
  press: StyleTokens
) {
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(motion) === 'no-preference',
    style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({ when: (read) => read.get(motion) !== 'no-preference', style: tw('transition-none') });
  def.rule({ when: (read) => read.get(hovered), style: hover });
  def.rule({ when: (read) => read.get(pressed), style: press });
  def.rule({ when: (read) => read.get(focusVisible), style: tw(BRUTALIST_FOCUS_TOKENS) });
  def.rule({ when: (read) => read.get(disabled), style: tw(BRUTALIST_DISABLED_TOKENS) });
}
