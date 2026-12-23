import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleRoot } from '@proto.ui/prototypes-base/collapsible';

// P-DUOSTRAP-COLLAPSIBLE-BASE-INHERITANCE: Base is the only semantic owner.
const collapsibleRoot = definePrototype({
  name: 'duostrap-collapsible-root',
  setup(def) {
    asCollapsibleRoot();
    const colorScheme = def.meta.preference('preference.colorScheme');
    // P-DUOSTRAP-COLLAPSIBLE-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full bg-background text-foreground text-[14px] leading-[20px] block mb-[2px] rounded-[4px] border border-[#e5e5e5]'
      ),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark',
      style: tw('border-border'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleRoot;
