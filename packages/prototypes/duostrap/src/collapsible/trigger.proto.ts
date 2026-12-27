import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleTrigger } from '@proto.ui/prototypes-base/collapsible';

// P-DUOSTRAP-COLLAPSIBLE-TRIGGER-BASE-INHERITANCE: Base is the only semantic owner.
const collapsibleTrigger = definePrototype({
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
  name: 'duostrap-collapsible-trigger',
  setup(def) {
    const { hovered, pressed, focusVisible, disabled } = asCollapsibleTrigger();
    const colorScheme = def.meta.preference('preference.colorScheme');
    // P-DUOSTRAP-COLLAPSIBLE-TRIGGER-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw(
        'block w-full min-w-0 max-w-full wrap-anywhere whitespace-break-spaces text-left cursor-pointer select-none px-[15px] py-[8px] text-[14px] leading-[20px] font-normal'
      ),
    });
    def.rule({
      when: (read) => read.get(colorScheme) !== 'dark' && !read.get(hovered) && !read.get(pressed),
      style: tw('text-[#08c]'),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark' && !read.get(hovered) && !read.get(pressed),
      style: tw('text-ring'),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) &&
        (read.get(hovered) || read.get(pressed)) &&
        read.get(colorScheme) !== 'dark',
      style: tw('text-[#005580] underline'),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) &&
        (read.get(hovered) || read.get(pressed)) &&
        read.get(colorScheme) === 'dark',
      style: tw('text-foreground underline'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw('bg-muted/50'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 pointer-events-none cursor-default'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleTrigger;
