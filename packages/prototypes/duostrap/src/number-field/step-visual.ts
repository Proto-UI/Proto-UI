import { tw, type Definition } from '@proto.ui/core/authoring';
import type { NumberFieldStepHookResult } from '@proto.ui/prototypes-base/number-field/increment/proto';
import {
  duostrapButtonRestFill,
  duostrapButtonRaised,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
} from '../button/paint';

/** Passive step-button paint; Base Number Field retains activation and availability. */
export function setupNumberFieldStepVisual(def: Definition, state: NumberFieldStepHookResult) {
  const { hovered, pressed } = state;
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-center align-middle whitespace-nowrap select-none cursor-pointer',
      'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]',
      duostrapButtonRestFill.default,
      duostrapButtonRaised
    ),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw(duostrapButtonInteractiveFill.default),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw(
      'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
    ),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw(duostrapButtonFlatFill.default, 'opacity-65 cursor-default shadow-none'),
  });
  def.rule({ when: () => true, style: tw('h-[30px] min-w-[30px] px-[10px] py-[4px]') });
  def.rule({
    when: (read) =>
      read.get(state.disabled) === false &&
      read.get(hovered) === true &&
      read.get(pressed) === false,
    style: tw('bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]'),
  });
  def.rule({
    when: (read) => read.get(state.disabled) === false && read.get(pressed) === true,
    style: tw(
      'bg-[#e6e6e6_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
    ),
  });
}
