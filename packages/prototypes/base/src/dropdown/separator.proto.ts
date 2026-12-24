import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DROPDOWN_AUTHORING_CONTEXT, DROPDOWN_FAMILY } from './authoring';

export const asDropdownSeparator: AsHook<void> = defineAsHook({
  name: 'as-dropdown-separator',
  setup(def) {
    def.context.consume(DROPDOWN_AUTHORING_CONTEXT);
    def.anatomy.claim(DROPDOWN_FAMILY, { role: 'separator' });
    const orientation = def.state.define<'horizontal' | 'vertical'>('separatorOrientation', {
      initialize: () => 'horizontal',
    });
    const a11y = asAccessible();
    a11y.role('separator');
    a11y.state('orientation', orientation);
  },
  projectHandle() {
    return { render: () => null } as unknown as void;
  },
});

const dropdownSeparator = definePrototype({
  name: 'base-dropdown-separator',
  setup() {
    asDropdownSeparator();
    return () => null;
  },
});

export default dropdownSeparator;
