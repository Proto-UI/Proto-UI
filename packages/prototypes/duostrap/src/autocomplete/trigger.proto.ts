import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteTrigger } from '@proto.ui/prototypes-base/autocomplete/trigger/proto';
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
  name: 'duostrap-autocomplete-trigger',
  setup(def) {
    const { disabled, focused, focusVisible, pressed, hovered } = asAutocompleteTrigger();

    def.rule({
      when: () => true,
      style: tw(
        'h-[30px] box-border inline-flex shrink-0 items-center justify-center gap-[4px] rounded-[4px] border px-[12px] py-[4px] text-[14px] font-normal leading-[20px] text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)] whitespace-nowrap select-none cursor-pointer'
      ),
    });
    def.rule({ when: () => true, style: tw(duostrapButtonRaised) });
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
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw(duostrapButtonPressedFill.default, duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(
        `${duostrapButtonFlatFill.default} opacity-65 pointer-events-none cursor-default shadow-none`
      ),
    });

    return (renderer) =>
      renderer.el('div', {}, [
        renderer.slot(),
        renderer.el(
          'span',
          { style: tw('pointer-events-none flex size-3.5 shrink-0 items-center justify-center') },
          [
            renderer.svg.root(
              {
                viewBox: '0 0 24 24',
                'aria-hidden': 'true',
                width: 12,
                height: 12,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2.5,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              renderer.svg.path({ d: 'm6 9 6 6 6-6' })
            ),
          ]
        ),
      ]);
  },
});
