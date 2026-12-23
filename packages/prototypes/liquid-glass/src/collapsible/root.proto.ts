import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleRoot } from '@proto.ui/prototypes-base/collapsible';

// P-LIQUID-GLASS-COLLAPSIBLE-BASE-INHERITANCE: Base is the only semantic owner.
// Opaque container only so glass is never stacked on glass.
const collapsibleRoot = definePrototype({
  name: 'liquid-glass-collapsible-root',
  setup(def) {
    asCollapsibleRoot();
    // P-LIQUID-GLASS-COLLAPSIBLE-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground w-full grid gap-3'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleRoot;
