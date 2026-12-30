import { contentPart } from '../menu-primitives/menu-content';
import { dropdownMenu } from './command';
import type {
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles,
} from './types';

const content = contentPart<
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles
>('dropdown', dropdownMenu);
export const asDropdownContent = content.hook;
export default content.prototype;
