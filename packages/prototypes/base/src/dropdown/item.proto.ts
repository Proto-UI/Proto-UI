import { setupMenuItem } from '../menu-primitives/action-menu';
import { defineMenuPart } from '../menu-primitives/parts';
import { dropdownMenu } from './command';
import type { DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract } from './types';

const item = defineMenuPart<DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract>(
  'as-dropdown-item',
  'base-dropdown-item',
  (def) => setupMenuItem(def, dropdownMenu)
);
export const asDropdownItem = item.hook;
export default item.prototype;
