import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asDropdownItem } from '@proto.ui/prototypes-base/dropdown/item/proto';
import { paintMenuItem04 } from './menu-item-authoring';
import type { ShadcnDropdownItemExposes, ShadcnDropdownItemProps } from './types';

const item = definePrototype({
  name: 'shadcn-dropdown-item',
  setup(def) {
    const { active, disabled, focused, focusVisible, pressed } = asDropdownItem();
    paintMenuItem04(def, 'dropdown', active, disabled, focused, focusVisible, pressed);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnDropdownItemProps, ShadcnDropdownItemExposes>;

/** P-SHADCN-DROPDOWN-MENU-ITEM-DIRECT-ENTRY; Base owns selection, keyboard navigation and exposed state. */
export default item;
