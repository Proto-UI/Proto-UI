import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuCheckboxItem } from '../menu-primitives/selection-items-setup';
import type {
  MenuCheckboxItemAsHookContract,
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuCheckboxItem = defineAsHook({
  name: 'as-context-menu-checkbox-item',
  setup: (def) => setupMenuCheckboxItem(def, contextMenuRows),
}) as unknown as AsHookCaller<
  MenuCheckboxItemProps,
  MenuCheckboxItemExposes,
  MenuCheckboxItemAsHookContract
>;

const contextMenuCheckboxItem = definePrototype({
  name: 'base-context-menu-checkbox-item',
  setup() {
    asContextMenuCheckboxItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuCheckboxItemProps, MenuCheckboxItemExposes>;

export default contextMenuCheckboxItem;
