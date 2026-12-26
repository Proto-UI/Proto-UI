import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from './paint';

/** 0.4 default-variant equivalent of setupButtonVisual (no active state). */
export function setupButtonVisual04(
  def: Definition,
  state: {
    disabled: ReadHandle<boolean>;
    focusVisible: ReadHandle<boolean>;
    hovered: ReadHandle<boolean>;
    pressed: ReadHandle<boolean>;
    focused: ReadHandle<boolean>;
  }
): void {
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-center align-middle whitespace-nowrap select-none cursor-pointer'
    ),
  });
  def.rule({
    when: () => true,
    style: tw(
      'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
    ),
  });
  def.rule({
    when: () => true,
    style: tw(duostrapButtonRestFill.default, duostrapButtonRaised),
  });
  const engaged = def.derive(
    'buttonVisualEngaged',
    (read) => read.get(state.hovered) || read.get(state.focused)
  );
  def.rule({
    when: (read) => read.get(engaged),
    style: tw(duostrapButtonInteractiveFill.default),
  });
  def.rule({
    when: (read) => read.get(state.pressed),
    style: tw(duostrapButtonFlatFill.default, duostrapButtonPressed),
  });
  def.rule({
    when: (read) => read.get(state.pressed) && read.get(engaged),
    style: tw(duostrapButtonPressedFill.default),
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
}
