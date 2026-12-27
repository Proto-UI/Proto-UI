import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTitle } from '@proto.ui/prototypes-base/popover/title/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const popoverTitle = definePrototype({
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
  name: 'shadcn-popover-title',
  setup(def) {
    asPopoverTitle();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'new-york-v4',
      style: tw('font-medium'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'maia' || read.get(style) === 'luma' || read.get(style) === 'rhea',
      style: tw('text-base font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('text-sm font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-xs font-semibold uppercase'),
    });
    return (r) => r.slot();
  },
});

export default popoverTitle;
