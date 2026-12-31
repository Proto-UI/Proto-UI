import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSub } from '../menu-primitives/submenu-setup';
import type {
  MenuSubAsHookContract,
  MenuSubExposes,
  MenuSubProps,
} from '../menu-primitives/extensions-types';
import { dropdownRows } from './command';

export const asDropdownSub = defineAsHook({
  name: 'as-dropdown-sub',
  setup: (def) => setupMenuSub(def, dropdownRows),
}) as unknown as AsHookCaller<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>;

const dropdownSub = definePrototype({
  name: 'base-dropdown-sub',
  setup() {
    asDropdownSub();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuSubProps, MenuSubExposes>;

export default dropdownSub;
