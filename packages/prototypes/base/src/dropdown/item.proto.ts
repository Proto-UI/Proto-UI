import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuItem } from '../menu-primitives/action-menu';
import { dropdownMenu } from './command';
import type { DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract } from './types';

export const asDropdownItem = defineAsHook({
  name: 'as-dropdown-item',
  setup: (def) => setupMenuItem(def, dropdownMenu),
}) as unknown as AsHookCaller<DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract>;

const dropdownItem = definePrototype({
  name: 'base-dropdown-item',
  setup() {
    asDropdownItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DropdownItemProps, DropdownItemExposes>;

export default dropdownItem;
