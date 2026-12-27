import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipRoot } from '@proto.ui/prototypes-base/tooltip/root/proto';

const tooltipRoot = definePrototype({
  name: 'liquid-glass-tooltip-root',
  setup(def) {
    asTooltipRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipRoot;
