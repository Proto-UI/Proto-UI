import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipRoot } from '@proto.ui/prototypes-base/tooltip/root/proto';

export const BrutalistTooltipRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'brutalist-tooltip-root',
  setup() {
    asTooltipRoot();
    return (r) => r.slot();
  },
});

export default BrutalistTooltipRoot;
