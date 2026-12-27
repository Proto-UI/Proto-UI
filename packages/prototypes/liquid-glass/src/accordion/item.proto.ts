import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionItem } from '@proto.ui/prototypes-base/accordion';
import { ROW_LINE } from '../disclosure-row';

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
  name: 'liquid-glass-accordion-item',
  setup(def) {
    asAccordionItem();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw('block min-w-0') });
    return (r) => [
      r.el('div', { style: r.get(profile) === 'fine' ? tw('hidden') : tw(ROW_LINE) }, []),
      r.slot(),
    ];
  },
});
