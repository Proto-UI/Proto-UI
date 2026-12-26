import { definePrototype } from '@proto.ui/core/authoring';
import { asTooltipTrigger } from '@proto.ui/prototypes-base/tooltip/trigger/proto';

export const BrutalistTooltipTrigger = definePrototype({
  name: 'brutalist-tooltip-trigger',
  setup() {
    asTooltipTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default BrutalistTooltipTrigger;
