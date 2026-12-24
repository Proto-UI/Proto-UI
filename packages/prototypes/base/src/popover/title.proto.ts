import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { POPOVER_FAMILY } from './authoring';

export const asPopoverTitle: AsHook<void> = defineAsHook({
  name: 'as-popover-title',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'title' });
    const accessible = asAccessible();
    accessible.part(POPOVER_FAMILY, { key: 'title' });
    accessible.nameFromContent();
  },
});

const popoverTitle = definePrototype({
  name: 'base-popover-title',
  setup() {
    asPopoverTitle();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverTitle;
