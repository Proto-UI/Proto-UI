import { setupMenuContent } from '../menu-primitives/menu-content';
import { defineMenuPart } from '../menu-primitives/parts';
import { dropdownMenu } from './command';
import type {
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles,
} from './types';

const content = defineMenuPart<
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles
>(
  'as-dropdown-content',
  'base-dropdown-content',
  (def) => setupMenuContent(def, dropdownMenu),
  'panel'
);
export const asDropdownContent = content.hook;
export default content.prototype;
