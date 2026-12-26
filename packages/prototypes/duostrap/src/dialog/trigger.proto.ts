import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

// Passive family Button paint; the inherited Dialog command keeps sole open-request ownership.
export default definePrototype({
  name: 'duostrap-dialog-trigger',
  setup(def) {
    const { disabled, hovered, pressed, focused, focusVisible } = asDialogTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] text-[14px] font-normal leading-[20px] select-none cursor-pointer min-w-0 max-w-full whitespace-normal wrap-anywhere text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({ when: () => true, style: tw(duostrapButtonRaised) });
    const engaged = def.derive(
      'duostrapDialogTriggerEngaged',
      (read) => read.get(hovered) || read.get(focused)
    );
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && !read.get(engaged),
      style: tw(duostrapButtonRestFill.default),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && read.get(engaged),
      style: tw(duostrapButtonInteractiveFill.default),
    });
    def.rule({
      when: (read) => read.get(disabled) || (read.get(pressed) && !read.get(engaged)),
      style: tw(duostrapButtonFlatFill.default),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed) && read.get(engaged),
      style: tw(duostrapButtonPressedFill.default),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 pointer-events-none cursor-default shadow-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
