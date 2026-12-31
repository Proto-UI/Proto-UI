import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuRadioItem } from '../menu-primitives/selection-items-setup';
import type {
  MenuRadioItemAsHookContract,
  MenuRadioItemExposes,
  MenuRadioItemProps,
} from '../menu-primitives/extensions-types';
import { dropdownRows } from './command';

export const asDropdownRadioItem = defineAsHook({
  name: 'as-dropdown-radio-item',
  setup: (def) => setupMenuRadioItem(def, dropdownRows),
}) as unknown as AsHookCaller<
  MenuRadioItemProps,
  MenuRadioItemExposes,
  MenuRadioItemAsHookContract
>;

const dropdownRadioItem = definePrototype({
  name: 'base-dropdown-radio-item',
  setup() {
    asDropdownRadioItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<MenuRadioItemProps, MenuRadioItemExposes>;

export default dropdownRadioItem;
