import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMessageScrollerJump } from '@proto.ui/prototypes-base/message-scroller/jump/proto';
import {
  duostrapButtonFlatFill,
  duostrapButtonInteractiveFill,
  duostrapButtonPressed,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonRestFill,
} from '../button/paint';

const messageScrollerJump = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-message-scroller-jump',
  setup(def) {
    const behavior = asMessageScrollerJump();
    const { disabled, focused, focusVisible, hovered, pressed } = behavior;
    // Shared Duostrap Button visual, default variant.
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
    def.rule({
      when: (read) => read.get(hovered) || read.get(focused),
      style: tw(duostrapButtonInteractiveFill.default),
    });
    // The shared Button recipe paints press without a disabled guard.
    def.rule({
      when: (read) => read.get(pressed),
      style: tw(duostrapButtonFlatFill.default, duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(pressed) && (read.get(hovered) || read.get(focused)),
      style: tw(duostrapButtonPressedFill.default),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(duostrapButtonFlatFill.default, 'opacity-65 cursor-default shadow-none'),
    });
    def.rule({
      when: () => true,
      style: tw('absolute bottom-3 right-4 z-10'),
    });
    return (r) => r.slot();
  },
});

export { messageScrollerJump, messageScrollerJump as duostrapMessageScrollerJump };
export default messageScrollerJump;
