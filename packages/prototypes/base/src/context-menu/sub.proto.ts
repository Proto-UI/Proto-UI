import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSub } from '../menu-primitives/submenu-setup';
import type {
  MenuSubAsHookContract,
  MenuSubExposes,
  MenuSubProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuSub = defineAsHook({
  name: 'as-context-menu-sub',
  setup: (def) => setupMenuSub(def, contextMenuRows),
}) as unknown as AsHookCaller<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>;

const contextMenuSub = definePrototype({
  name: 'base-context-menu-sub',
  setup() {
    asContextMenuSub();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuSubProps, MenuSubExposes>;

export default contextMenuSub;
