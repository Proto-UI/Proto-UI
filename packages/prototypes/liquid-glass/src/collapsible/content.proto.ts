import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleContent } from '@proto.ui/prototypes-base/collapsible';

// P-LIQUID-GLASS-COLLAPSIBLE-CONTENT-BASE-INHERITANCE: Base is the only semantic owner.
// Reading content stays opaque so glass is never stacked on glass.
const collapsibleContent = definePrototype({
  name: 'liquid-glass-collapsible-content',
  setup(def) {
    asCollapsibleContent();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    // P-LIQUID-GLASS-COLLAPSIBLE-CONTENT-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full text-foreground wrap-anywhere rounded-xl border border-border bg-secondary p-4 text-sm shadow-sm'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 duration-150'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleContent;
