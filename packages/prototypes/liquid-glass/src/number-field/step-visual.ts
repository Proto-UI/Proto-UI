import { tw, type Definition } from '@proto.ui/core/authoring';
import type { NumberFieldStepHookResult } from '@proto.ui/prototypes-base/number-field/increment/proto';
import { FIELD_FOCUS } from '../content-surface';
import { TYPE_BODY } from '../type-scale';

/**
 * One half of Apple's stepper. Decrement followed by Increment is one capsule of 94 x 32
 * with a line of 1 x 24 between them. Number Field owns the value, activation and focus.
 */
export function setupNumberFieldStepVisual(
  def: Definition,
  state: NumberFieldStepHookResult,
  side: 'start' | 'end'
) {
  const { pressed } = state;
  def.rule({
    when: () => true,
    style: tw(
      'relative inline-flex h-8 w-[47px] shrink-0 items-center justify-center bg-stepper font-sans text-foreground select-none outline-none',
      side === 'start' ? 'ms-2 rounded-s-full' : 'rounded-e-full',
      TYPE_BODY
    ),
  });
  def.rule({
    when: (read) => read.get(state.disabled) === false,
    style: tw('cursor-pointer'),
  });
  def.rule({
    when: (read) => read.get(state.disabled) === false && read.get(pressed) === true,
    style: tw('bg-border'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible) === true,
    style: tw(FIELD_FOCUS, 'z-10'),
  });
  def.rule({
    when: (read) => read.get(state.disabled) === true,
    style: tw('text-disabled-fill-foreground cursor-not-allowed'),
  });
}
