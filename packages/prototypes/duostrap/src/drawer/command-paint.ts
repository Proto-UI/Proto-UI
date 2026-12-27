import { tw, type Definition } from '@proto.ui/core/authoring';
import type { DrawerCommand } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

/** Passive default .btn visual for Drawer commands; Base retains sole command ownership. */
export function setupDrawerCommandPaint(def: Definition, command: DrawerCommand): void {
  const { disabled, hovered, focused, focusVisible, pressed } = command;
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-center align-middle whitespace-nowrap select-none cursor-pointer',
      'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]',
      duostrapButtonRaised
    ),
  });
  def.rule({
    when: (read) =>
      !read.get(disabled) && !read.get(pressed) && !read.get(hovered) && !read.get(focused),
    style: tw(duostrapButtonRestFill.default),
  });
  def.rule({
    when: (read) =>
      !read.get(disabled) && !read.get(pressed) && (read.get(hovered) || read.get(focused)),
    style: tw(duostrapButtonInteractiveFill.default),
  });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw(duostrapButtonFlatFill.default),
  });
  def.rule({
    when: (read) =>
      !read.get(disabled) && read.get(pressed) && !read.get(hovered) && !read.get(focused),
    style: tw(duostrapButtonFlatFill.default),
  });
  def.rule({
    when: (read) =>
      !read.get(disabled) && read.get(pressed) && (read.get(hovered) || read.get(focused)),
    style: tw(duostrapButtonPressedFill.default),
  });
  def.rule({
    when: (read) => read.get(pressed) && !read.get(disabled),
    style: tw(duostrapButtonPressed),
  });
  def.rule({
    when: (read) => read.get(focusVisible),
    style: tw(
      'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
    ),
  });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw('opacity-65 cursor-default shadow-none'),
  });
}
