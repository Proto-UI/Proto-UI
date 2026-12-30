import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeToggle } from '@proto.ui/prototypes-base/tree';
import {
  duostrapButtonFlatFill,
  duostrapButtonInteractiveFill,
  duostrapButtonPressed,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonRestFill,
} from '../button/paint';

export default definePrototype({
  name: 'duostrap-tree-toggle',
  setup(def) {
    const { disabled, hovered, pressed, focused, focusVisible } = asTreeToggle();
    const lit = def.derive('lit', (read) => read.get(hovered) || read.get(focused));
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center rounded-[3px] border px-[6px] py-[0px] text-[10.5px] font-normal leading-[20px] select-none cursor-pointer text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]',
        duostrapButtonRaised
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && !read.get(lit),
      style: tw(duostrapButtonRestFill.default),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && read.get(lit),
      style: tw(duostrapButtonInteractiveFill.default),
    });
    def.rule({
      when: (read) => read.get(disabled) || (read.get(pressed) && !read.get(lit)),
      style: tw(duostrapButtonFlatFill.default),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed) && read.get(lit),
      style: tw(duostrapButtonPressedFill.default),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 cursor-default shadow-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
