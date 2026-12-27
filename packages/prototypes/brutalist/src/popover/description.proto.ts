import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';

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
  name: 'brutalist-popover-description',
  setup(def) {
    asPopoverDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium text-sm text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default popoverDescription;
