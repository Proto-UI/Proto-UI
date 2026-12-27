import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipGroup } from '@proto.ui/prototypes-base/tooltip/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const tooltipGroup = definePrototype({
  name: 'shadcn-tooltip-group',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  setup(def) {
    asTooltipGroup();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('inline-flex') });
    return (r) => r.slot();
  },
});

export default tooltipGroup;
