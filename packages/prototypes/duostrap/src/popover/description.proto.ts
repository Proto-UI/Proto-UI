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
  name: 'duostrap-popover-description',
  setup(def) {
    asPopoverDescription();
    // Body copy maps to .popover-content; Title keeps its independent inset.
    def.rule({
      when: () => true,
      style: tw('px-[14px] py-[9px] text-[14px] leading-[20px] text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default popoverDescription;
