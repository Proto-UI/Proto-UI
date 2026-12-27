import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipGroup } from '@proto.ui/prototypes-base/tooltip/group/proto';

// Semantic-only projection: Tooltip Group is an independent delay coordinator
// shared by sibling Tooltip Roots, not an anatomy part or painted surface.
const tooltipGroup = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'liquid-glass-tooltip-group',
  setup() {
    asTooltipGroup();
    return (r) => r.slot();
  },
});

export default tooltipGroup;
