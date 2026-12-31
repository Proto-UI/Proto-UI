import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuRadioItem } from '../menu-primitives/selection-items-setup';
import type {
  MenuRadioItemAsHookContract,
  MenuRadioItemExposes,
  MenuRadioItemProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuRadioItem = defineAsHook({
  name: 'as-context-menu-radio-item',
  setup: (def) => setupMenuRadioItem(def, contextMenuRows),
}) as unknown as AsHookCaller<
  MenuRadioItemProps,
  MenuRadioItemExposes,
  MenuRadioItemAsHookContract
>;

const contextMenuRadioItem = definePrototype({
  name: 'base-context-menu-radio-item',
  setup() {
    asContextMenuRadioItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<MenuRadioItemProps, MenuRadioItemExposes>;

export default contextMenuRadioItem;
