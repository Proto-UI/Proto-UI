import { setupMenuItem } from '../menu-primitives/action-menu';
import { menuPart } from '../menu-primitives/parts';
import { dropdownMenu } from './command';
import type { DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract } from './types';

const item = menuPart<DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract>(
  'dropdown-item',
  (def) => setupMenuItem(def, dropdownMenu)
);
export const asDropdownItem = item.hook;
export default item.prototype;
