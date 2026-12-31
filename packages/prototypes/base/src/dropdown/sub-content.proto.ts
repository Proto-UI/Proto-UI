import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSubContent } from '../menu-primitives/submenu-setup';
import type {
  MenuSubContentAsHookContract,
  MenuSubContentExposes,
  MenuSubContentProps,
} from '../menu-primitives/extensions-types';
import { dropdownRows } from './command';

export const asDropdownSubContent = defineAsHook({
  name: 'as-dropdown-sub-content',
  setup: (def) => setupMenuSubContent(def, dropdownRows),
}) as unknown as AsHookCaller<
  MenuSubContentProps,
  MenuSubContentExposes,
  MenuSubContentAsHookContract
>;

const dropdownSubContent = definePrototype({
  name: 'base-dropdown-sub-content',
  setup() {
    asDropdownSubContent();
    return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
  },
}) as Prototype<MenuSubContentProps, MenuSubContentExposes>;

export default dropdownSubContent;
