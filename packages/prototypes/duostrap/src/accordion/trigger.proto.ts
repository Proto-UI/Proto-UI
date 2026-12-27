import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionTrigger } from '@proto.ui/prototypes-base/accordion';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-accordion-trigger',
  setup(def) {
    const { disabled, collapseBlocked, hovered, focusVisible } = asAccordionTrigger();
    const scheme = def.meta.preference('preference.colorScheme');
    const pointed = def.derive(
      'pointed',
      (read) => read.get(hovered) && !read.get(disabled) && !read.get(collapseBlocked)
    );
    def.rule({
      when: () => true,
      style: tw(
        'block w-full min-w-0 px-[15px] py-[8px] text-start text-[14px] font-normal leading-[20px] text-[#08c] whitespace-normal break-words cursor-pointer select-none outline-none'
      ),
    });
    def.rule({ when: (read) => read.get(scheme) === 'dark', style: tw('text-ring') });
    def.rule({ when: (read) => read.get(pointed), style: tw('underline') });
    def.rule({
      when: (read) => read.get(pointed) && read.get(scheme) !== 'dark',
      style: tw('text-[#005580]'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-2 outline-offset-2 outline-ring forced-colors-focus-outline'),
    });
    def.rule({ when: (read) => read.get(collapseBlocked), style: tw('cursor-not-allowed') });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-65 cursor-not-allowed') });
    return (r) => r.slot();
  },
});
