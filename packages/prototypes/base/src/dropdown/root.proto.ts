import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuRoot } from '../menu-primitives/action-menu';
import { dropdownMenu } from './command';
import type { DropdownRootProps, DropdownRootExposes, DropdownRootAsHookContract } from './types';

// P-BASE-DROPDOWN-MENU-ROOT-OWNER, P-BASE-DROPDOWN-MENU-REQUESTS
export const asDropdownRoot = defineAsHook({
  name: 'as-dropdown-root',
  setup: (def) => setupMenuRoot(def, dropdownMenu),
}) as unknown as AsHookCaller<DropdownRootProps, DropdownRootExposes, DropdownRootAsHookContract>;

const dropdownRoot = definePrototype({
  name: 'base-dropdown-root',
  setup() {
    asDropdownRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DropdownRootProps, DropdownRootExposes>;

export default dropdownRoot;
