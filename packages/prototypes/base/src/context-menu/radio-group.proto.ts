import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuRadioGroup } from '../menu-primitives/selection-items-setup';
import type {
  MenuRadioGroupAsHookContract,
  MenuRadioGroupExposes,
  MenuRadioGroupProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuRadioGroup = defineAsHook({
  name: 'as-context-menu-radio-group',
  setup: (def) => setupMenuRadioGroup(def, contextMenuRows),
}) as unknown as AsHookCaller<
  MenuRadioGroupProps,
  MenuRadioGroupExposes,
  MenuRadioGroupAsHookContract
>;

const contextMenuRadioGroup = definePrototype({
  name: 'base-context-menu-radio-group',
  setup() {
    asContextMenuRadioGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuRadioGroupProps, MenuRadioGroupExposes>;

export default contextMenuRadioGroup;
