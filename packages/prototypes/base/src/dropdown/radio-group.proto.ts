import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuRadioGroup } from '../menu-primitives/selection-items-setup';
import type {
  MenuRadioGroupAsHookContract,
  MenuRadioGroupExposes,
  MenuRadioGroupProps,
} from '../menu-primitives/extensions-types';
import { dropdownRows } from './command';

export const asDropdownRadioGroup = defineAsHook({
  name: 'as-dropdown-radio-group',
  setup: (def) => setupMenuRadioGroup(def, dropdownRows),
}) as unknown as AsHookCaller<
  MenuRadioGroupProps,
  MenuRadioGroupExposes,
  MenuRadioGroupAsHookContract
>;

const dropdownRadioGroup = definePrototype({
  name: 'base-dropdown-radio-group',
  setup() {
    asDropdownRadioGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuRadioGroupProps, MenuRadioGroupExposes>;

export default dropdownRadioGroup;
