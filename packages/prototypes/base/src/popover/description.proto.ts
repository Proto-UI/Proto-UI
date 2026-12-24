import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { POPOVER_FAMILY } from './authoring';

export const asPopoverDescription: AsHook<void> = defineAsHook({
  name: 'as-popover-description',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'description' });
    asAccessible().part(POPOVER_FAMILY, { key: 'description' });
  },
});

const popoverDescription = definePrototype({
  name: 'base-popover-description',
  setup() {
    asPopoverDescription();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverDescription;
