import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipGroup } from '@proto.ui/prototypes-base/tooltip/group/proto';

// Semantic-only warm-delay owner: no upstream visual surface, so the sole paint is the
// shared grouping layout. Group cold/warm delay and skip-delay stay on the Base hook.
const tooltipGroup = definePrototype({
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
  name: 'duostrap-tooltip-group',
  setup(def) {
    asTooltipGroup();
    def.rule({ when: () => true, style: tw('inline-flex') });
    return (r) => r.slot();
  },
});

export default tooltipGroup;
