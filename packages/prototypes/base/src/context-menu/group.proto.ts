import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuGroup } from '../menu-primitives/selection-items-setup';
import type {
  MenuGroupAsHookContract,
  MenuGroupExposes,
  MenuGroupProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuGroup = defineAsHook({
  name: 'as-context-menu-group',
  setup: (def) => setupMenuGroup(def, contextMenuRows),
}) as unknown as AsHookCaller<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>;

const contextMenuGroup = definePrototype({
  name: 'base-context-menu-group',
  setup() {
    asContextMenuGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuGroupProps, MenuGroupExposes>;

export default contextMenuGroup;
