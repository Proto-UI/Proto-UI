import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuCheckboxItem } from '../menu-primitives/selection-items-setup';
import type {
  MenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
} from '../menu-primitives/extensions-types';
import { dropdownRows } from './command';

export const asDropdownCheckboxItem = defineAsHook({
  name: 'as-dropdown-checkbox-item',
  setup: (def) => setupMenuCheckboxItem(def, dropdownRows),
}) as unknown as AsHookCaller<
  MenuCheckboxItemProps,
  MenuCheckboxItemExposes,
  MenuCheckboxItemAsHookContract
>;

const dropdownCheckboxItem = definePrototype({
  name: 'base-dropdown-checkbox-item',
  setup() {
    asDropdownCheckboxItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuCheckboxItemProps, MenuCheckboxItemExposes>;

export default dropdownCheckboxItem;
