import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { BRUTALIST_FOCUS_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

export function setupThumbPaint(
  def: Definition,
  disabled: ReadHandle<boolean>,
  active: ReadHandle<boolean>,
  focusVisible: ReadHandle<boolean>
) {
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(motion) === 'no-preference',
    style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
  });
  def.rule({
    when: (read) => !read.get(disabled) && !read.get(active),
    style: tw('bg-secondary-background shadow-[2px_2px_0_0_#000] cursor-pointer'),
  });
  def.rule({
    when: (read) => !read.get(disabled) && read.get(active),
    style: tw('bg-primary shadow-none cursor-pointer'),
  });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw('bg-secondary-background opacity-50 cursor-not-allowed shadow-none'),
  });
  def.rule({
    when: (read) => read.get(focusVisible),
    style: tw(BRUTALIST_FOCUS_TOKENS),
  });
}
