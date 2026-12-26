import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipRoot } from '@proto.ui/prototypes-base/tooltip/root/proto';

export const BrutalistTooltipRoot = definePrototype({
  name: 'brutalist-tooltip-root',
  setup() {
    asTooltipRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default BrutalistTooltipRoot;
