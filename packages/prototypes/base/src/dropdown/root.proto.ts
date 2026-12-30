import { setupMenuRoot } from '../menu-primitives/action-menu';
import { menuPart } from '../menu-primitives/parts';
import { dropdownMenu } from './command';
import type { DropdownRootProps, DropdownRootExposes, DropdownRootAsHookContract } from './types';

// P-BASE-DROPDOWN-MENU-ROOT-OWNER, P-BASE-DROPDOWN-MENU-REQUESTS
const root = menuPart<DropdownRootProps, DropdownRootExposes, DropdownRootAsHookContract>(
  'dropdown-root',
  (def) => setupMenuRoot(def, dropdownMenu)
);
export const asDropdownRoot = root.hook;
export default root.prototype;
