import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipRoot } from '@proto.ui/prototypes-base/tooltip/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const tooltipRoot = definePrototype({
  name: 'shadcn-tooltip-root',
  setup(def) {
    asTooltipRoot();
    setupShadcnStyleScope04(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipRoot;
