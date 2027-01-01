import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import type { Prototype } from '@proto.ui/core';
import { setupMenuItem } from '../menu-primitives/action-menu';
import { DROPDOWN_ITEM_CONTEXT } from './authoring';
import { dropdownMenu } from './command';
import type { DropdownItemProps, DropdownItemExposes } from './types';

export const asDropdownItem: AsHook<ReturnType<typeof setupMenuItem>> = defineAsHook({
  name: 'as-dropdown-item',
  setup(def) {
    const item = setupMenuItem(def, dropdownMenu);
    def.context.provide(DROPDOWN_ITEM_CONTEXT, (read) => ({
      active: read.get(item.active),
      disabled: read.get(item.disabled),
    }));
    return item;
  },
});

const dropdownItem = definePrototype({
  name: 'base-dropdown-item',
  setup() {
    asDropdownItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DropdownItemProps, DropdownItemExposes>;

export default dropdownItem;
