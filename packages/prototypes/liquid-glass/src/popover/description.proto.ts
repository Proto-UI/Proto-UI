import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';
import { TYPE_SUBHEAD } from '../type-scale';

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
  name: 'liquid-glass-popover-description',
  setup(def) {
    asPopoverDescription();
    def.rule({
      when: () => true,
      style: tw(TYPE_SUBHEAD, 'font-sans text-secondary-foreground'),
    });
    return (r) => r.slot();
  },
});

export default popoverDescription;
