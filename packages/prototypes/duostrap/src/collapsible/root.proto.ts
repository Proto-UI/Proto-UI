import { definePrototype, tw } from '@proto.ui/core';
import { asCollapsibleRoot } from '@proto.ui/prototypes-base/collapsible';
import type { DuostrapCollapsibleRootProps, DuostrapCollapsibleRootExposes } from './types';

// P-DUOSTRAP-COLLAPSIBLE-BASE-INHERITANCE: Base is the only semantic owner.
const collapsibleRoot = definePrototype<
  DuostrapCollapsibleRootProps,
  DuostrapCollapsibleRootExposes
>({
  name: 'duostrap-collapsible-root',
  modules: asCollapsibleRoot.modules,
  setup(def) {
    const inherited = asCollapsibleRoot();
    // P-DUOSTRAP-COLLAPSIBLE-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.feedback.style.use(
      tw(
        'min-w-0 max-w-full bg-background text-foreground text-[14px] leading-[20px] block mb-[2px] rounded-[4px] border border-[#e5e5e5]'
      )
    );
    def.rule({
      when: (w) => w.meta('colorScheme').eq('dark'),
      intent: (i) => i.feedback.style.use(tw('border-border')),
    });
    return inherited.render;
  },
});

export default collapsibleRoot;
