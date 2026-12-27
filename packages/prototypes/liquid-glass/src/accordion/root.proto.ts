import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionRoot } from '@proto.ui/prototypes-base/accordion';
import { GROUP } from '../content-surface';

/** A card of disclosure rows. On macOS the rows stand on the page itself. */
export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-accordion-root',
  setup(def) {
    const { orientation, direction } = asAccordionRoot();
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 box-border overflow-hidden', GROUP),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('border-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('gap-1 rounded-none border-transparent bg-transparent text-foreground'),
    });
    def.rule({ when: (read) => read.get(orientation) === 'vertical', style: tw('flex-col') });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap'),
    });
    def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
    return (r) => r.slot();
  },
});
