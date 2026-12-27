import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionItem, ACCORDION_FAMILY } from '@proto.ui/prototypes-base/accordion';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-accordion-item',
  setup(def) {
    const { open } = asAccordionItem();
    const style = setupShadcnStyleSelection04(def, 'nova');
    const followed = def.state.define<boolean>('followed', { initialize: () => false });
    def.anatomy.subscribeParts(ACCORDION_FAMILY, 'item', (run, items) => {
      // An Item that left its Root has no place in the order.
      const last = items.length - 1;
      run.set(followed, last > 0 && run.anatomy.order.indexOfSelf(ACCORDION_FAMILY) < last);
    });
    def.rule({ when: () => true, style: tw('block min-w-0 border-border') });
    def.rule({ when: (read) => read.get(followed), style: tw('border-b') });
    def.rule({
      when: (read) =>
        read.get(open) &&
        (read.get(style) === 'maia' ||
          read.get(style) === 'mira' ||
          read.get(style) === 'luma' ||
          read.get(style) === 'rhea'),
      style: tw('bg-muted/50'),
    });
    return (r) => r.slot();
  },
});
