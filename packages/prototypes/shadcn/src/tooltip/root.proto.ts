import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipRoot } from '@proto.ui/prototypes-base/tooltip/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const tooltipRoot = definePrototype({
  name: 'shadcn-tooltip-root',
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  setup(def) {
    asTooltipRoot();
    setupShadcnStyleScope04(def);
    return (r) => r.slot();
  },
});

export default tooltipRoot;
