import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipGroup } from '@proto.ui/prototypes-base/tooltip/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const tooltipGroup = definePrototype({
  name: 'shadcn-tooltip-group',
  setup(def) {
    asTooltipGroup();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('inline-flex') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipGroup;
