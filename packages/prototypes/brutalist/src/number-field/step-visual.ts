import { tw, type Definition } from '@proto.ui/core/authoring';
import type { NumberFieldStepHookResult } from '@proto.ui/prototypes-base/number-field/increment/proto';
import { BRUTALIST_FOCUS_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

/** Paint only; the inherited Number Field owns activation and effective availability. */
export function setupNumberFieldStepVisual(def: Definition, state: NumberFieldStepHookResult) {
  const { hovered, pressed } = state;
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-base border-2 border-border bg-secondary-background shadow-[2px_2px_0_0_var(--pui-border)] p-2 font-sans text-sm font-medium text-foreground select-none cursor-pointer outline-none'
    ),
  });
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(motion) === 'no-preference',
    style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
  });
  def.rule({
    when: (read) =>
      read.get(state.disabled) === false &&
      read.get(hovered) === true &&
      read.get(pressed) === false,
    style: tw('bg-main text-main-foreground'),
  });
  def.rule({
    when: (read) => read.get(state.disabled) === false && read.get(pressed) === true,
    style: tw('bg-main/80 text-main-foreground'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible) === true,
    style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) => read.get(state.disabled) === true,
    style: tw('opacity-50 cursor-not-allowed shadow-none'),
  });
}
