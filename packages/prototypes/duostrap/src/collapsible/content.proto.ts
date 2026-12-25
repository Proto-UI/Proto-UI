import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleContent } from '@proto.ui/prototypes-base/collapsible';

// P-DUOSTRAP-COLLAPSIBLE-CONTENT-BASE-INHERITANCE: Base is the only semantic owner.
const collapsibleContent = definePrototype({
  name: 'duostrap-collapsible-content',
  setup(def) {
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
    return (r) =>
      r.el(
        'div',
        {
          // Only color inherits; the presence host keeps zero border width and padding.
          style: tw('border-t border-inherit px-[15px] py-[9px]'),
        },
        [r.slot()]
      );
  },
});

export default collapsibleContent;
