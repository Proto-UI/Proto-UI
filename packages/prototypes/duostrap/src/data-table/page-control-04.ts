import { tw, type Definition } from '@proto.ui/core/authoring';
import type { DataTablePageControlHookResult } from '@proto.ui/prototypes-base/data-table/previous/proto';
import {
  duostrapButtonFlatFill,
  duostrapButtonInteractiveFill,
  duostrapButtonPressed,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonRestFill,
} from '../button/paint';

export function setupDuostrapDataTablePageControl04(
  def: Definition,
  state: DataTablePageControlHookResult
): void {
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] text-[14px] font-normal leading-[20px] select-none min-w-0 max-w-full whitespace-normal wrap-anywhere text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]',
      duostrapButtonRaised
    ),
  });
  def.rule({
    when: (read) => !read.get(state.disabled),
    style: tw('cursor-pointer'),
  });
  def.rule({
    when: (read) =>
      !read.get(state.disabled) &&
      !read.get(state.pressed) &&
      !read.get(state.hovered) &&
      !read.get(state.focused),
    style: tw(duostrapButtonRestFill.default),
  });
  def.rule({
    when: (read) =>
      !read.get(state.disabled) &&
      !read.get(state.pressed) &&
      (read.get(state.hovered) || read.get(state.focused)),
    style: tw(duostrapButtonInteractiveFill.default),
  });
  def.rule({
    when: (read) =>
      read.get(state.disabled) ||
      (read.get(state.pressed) && !read.get(state.hovered) && !read.get(state.focused)),
    style: tw(duostrapButtonFlatFill.default),
  });
  def.rule({
    when: (read) =>
      !read.get(state.disabled) &&
      read.get(state.pressed) &&
      (read.get(state.hovered) || read.get(state.focused)),
    style: tw(duostrapButtonPressedFill.default),
  });
  def.rule({
    when: (read) => read.get(state.pressed) && !read.get(state.disabled),
    style: tw(duostrapButtonPressed),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('outline-none ring-2 ring-ring forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('opacity-65 cursor-default shadow-none'),
  });
}
