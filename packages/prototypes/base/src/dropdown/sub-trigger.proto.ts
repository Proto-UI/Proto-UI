import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSubTrigger } from '../menu-primitives/submenu-setup';
import type {
  MenuSubTriggerAsHookContract,
  MenuSubTriggerExposes,
  MenuSubTriggerProps,
} from '../menu-primitives/extensions-types';
import { dropdownRows } from './command';

export const asDropdownSubTrigger = defineAsHook({
  name: 'as-dropdown-sub-trigger',
  setup: (def) => setupMenuSubTrigger(def, dropdownRows),
}) as unknown as AsHookCaller<
  MenuSubTriggerProps,
  MenuSubTriggerExposes,
  MenuSubTriggerAsHookContract
>;

const dropdownSubTrigger = definePrototype({
  name: 'base-dropdown-sub-trigger',
  setup() {
    asDropdownSubTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuSubTriggerProps, MenuSubTriggerExposes>;

export default dropdownSubTrigger;
