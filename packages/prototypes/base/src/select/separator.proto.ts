import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY } from './authoring';

export const asSelectSeparator: AsHook<void> = defineAsHook({
  name: 'as-select-separator',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'separator' });
    asAccessible().tree({ hidden: true });
  },
  projectHandle() {
    return { render: () => null } as unknown as void;
  },
});

const selectSeparator = definePrototype({
  name: 'base-select-separator',
  setup() {
    asSelectSeparator();
    return () => null;
  },
});

export default selectSeparator;
