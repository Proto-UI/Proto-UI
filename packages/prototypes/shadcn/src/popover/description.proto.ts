import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const popoverDescription = definePrototype({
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
  name: 'shadcn-popover-description',
  setup(def) {
    asPopoverDescription();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'mira' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea' ||
        read.get(style) === 'new-york-v4',
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('text-muted-foreground text-xs leading-relaxed'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-muted-foreground text-sm leading-relaxed mt-0.5'),
    });
    return (r) => r.slot();
  },
});

export default popoverDescription;
