import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTitle } from '@proto.ui/prototypes-base/popover/title/proto';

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
  name: 'brutalist-popover-title',
  setup(def) {
    asPopoverTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading font-bold leading-none'),
    });
    return (r) => r.slot();
  },
});

export default popoverTitle;
