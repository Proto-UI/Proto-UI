import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleContent } from '@proto.ui/prototypes-base/collapsible';

// P-DUOSTRAP-COLLAPSIBLE-CONTENT-BASE-INHERITANCE: Base is the only semantic owner.
const collapsibleContent = definePrototype({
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
  name: 'duostrap-collapsible-content',
  setup(def) {
    def.rule({ when: () => true, style: tw('border-t border-inherit px-[15px] py-[9px]') });
    asCollapsibleContent();
    const colorScheme = def.meta.preference('preference.colorScheme');
    // P-DUOSTRAP-COLLAPSIBLE-CONTENT-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 max-w-full text-foreground wrap-anywhere text-[14px] leading-[20px] border-[#e5e5e5]'
      ),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark',
      style: tw('border-border'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleContent;
