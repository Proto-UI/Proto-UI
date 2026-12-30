import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asDropdownItem } from '@proto.ui/prototypes-base/dropdown';
import type { ShadcnDropdownItemExposes, ShadcnDropdownItemProps } from './types';
import { setupMenuItemPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const dropdownItem = definePrototype({
  name: 'shadcn-dropdown-item',
  setup(def) {
    const itemState = asDropdownItem().stateHandles;
    if (!itemState) {
      throw new Error('[shadcn-dropdown-item] Dropdown Item must project command states.');
    }
    useAuthoringCompat((raw) => {
      setupMenuItemPaint(raw, itemState, 'dropdown');
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnDropdownItemProps, ShadcnDropdownItemExposes>;
dropdownItem.modules = asDropdownItem.modules;

/** P-SHADCN-DROPDOWN-MENU-ITEM-DIRECT-ENTRY; parity is bounded by P-SHADCN-DROPDOWN-MENU-ITEM-COMPATIBILITY-SUBSET. */

export default dropdownItem;
