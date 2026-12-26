import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipGroup } from '@proto.ui/prototypes-base/tooltip/group/proto';

/**
 * Transparent design-language entry: Base owns timing, context, and same-domain
 * intent aggregation. Brutalist owns only the cataloged draft package identity and adds
 * no props, state, events, accessibility, or visual surface.
 */
export const BrutalistTooltipGroup = definePrototype({
  name: 'brutalist-tooltip-group',
  setup() {
    // P-BRUTALIST-TOOLTIP-GROUP-BASE-INHERITANCE
    // P-BRUTALIST-TOOLTIP-GROUP-ZERO-DELTA
    asTooltipGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default BrutalistTooltipGroup;
