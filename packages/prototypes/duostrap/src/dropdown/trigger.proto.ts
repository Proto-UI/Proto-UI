import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownTrigger } from '@proto.ui/prototypes-base/dropdown/trigger/proto';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

export default definePrototype({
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
  name: 'duostrap-dropdown-trigger',
  setup(def) {
    const { disabled, hovered, focused, focusVisible, pressed } = asDropdownTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 items-center justify-center gap-[8px] rounded-[4px] border px-[12px] py-[4px] text-[14px] font-normal leading-[20px] text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)] whitespace-nowrap select-none cursor-pointer',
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
      style: tw('ring-2 ring-ring ring-inset'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${duostrapButtonFlatFill.default} opacity-65 cursor-default shadow-none`),
    });
    // BS2 `.dropdown-toggle` requires a caret glyph; reuse the Select recipe.
    return (renderer) =>
      renderer.el('div', {}, [
        renderer.slot(),
        renderer.el(
          'span',
          {
            style: tw(
              'pointer-events-none inline-flex w-[8px] h-[4px] shrink-0 items-center justify-center text-black'
            ),
          },
          [
            renderer.svg.root(
              {
                viewBox: '0 0 8 4',
                'aria-hidden': 'true',
                width: 8,
                height: 4,
                fill: 'currentColor',
              },
              [renderer.svg.path({ d: 'M0 0h8L4 4z' })]
            ),
          ]
        ),
      ]);
  },
});
